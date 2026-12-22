async function runFixture(Zotero, IOUtils, root, checks) {
  const ok = (condition, label) => { if (!condition) throw new Error(label); checks.push(label); };
  const item = async (title, doi) => {
    const value = new Zotero.Item('journalArticle');
    value.libraryID = Zotero.Libraries.userLibraryID;
    value.setField('title', title);
    if (doi) value.setField('DOI', doi);
    await value.saveTx();
    return value;
  };
  const stamp = Date.now();
    const D = Zotero.AttacloneDedup;
    const parent = await item('Synthetic duplicate attachment audit '+stamp);
    const pdf = width => {
      let value='%PDF-1.4\n'; const offsets=[0];
      const objects=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>','<< /Type /Page /Parent 2 0 R /MediaBox [0 0 '+width+' 200] /Resources << >> >>'];
      objects.forEach((body,i)=>{offsets.push(value.length);value+=(i+1)+' 0 obj\n'+body+'\nendobj\n';});
      const xref=value.length;value+='xref\n0 4\n0000000000 65535 f \n';
      for(const offset of offsets.slice(1)) value+=String(offset).padStart(10,'0')+' 00000 n \n';
      return value+'trailer\n<< /Size 4 /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF\n';
    };
    const attachments=[];
    for (let i=0;i<3;i++) {
      const file=root+'/synthetic-'+stamp+'-'+i+'.pdf';
      await IOUtils.writeUTF8(file,pdf(i===2?201:200));
      const a=await Zotero.Attachments.importFromFile({file,parentItemID:parent.id,contentType:'application/pdf'});attachments.push(a);
    }
    attachments[1].setField("title", "Reviewed PDF title");
    attachments[1].setField("url", "https://example.invalid/reviewed.pdf");
    await attachments[1].saveTx();
    const groups=await D._findDuplicateGroups(parent);
    ok(groups.length===1 && groups[0].members.length===2, 'real SHA256 groups identical bytes and excludes equal-size different bytes');
    ok(!D._canAutoResolve(groups[0]), "distinct PDF titles and source addresses require review");
    const keeper=attachments[0], duplicate=attachments[1];
    const selection={keepIDs:[keeper.id],deleteIDs:[duplicate.id]};
    const win = Zotero.getMainWindow();
    D._requireLibrary(win);
    await win.ZoteroPane.itemsView.selectItems([parent.id]);
    ok(win.ZoteroPane.getSelectedItems().some(row => row.id === parent.id), "active library tab selects parent");
    for (const id of ["item", "collection", "tools"]) {
      ok(win.document.getElementById("attaclone-dedup-" + id + "-menuitem"), id + " menu installed");
    }
    const params = { itemTitle: "Review", members: groups[0].members, dryRun: true, result: null };
    const dialog = win.openDialog("chrome://attaclone-dedup/content/manualResolve.xhtml",
      "fixture", "chrome,centerscreen,resizable=yes", params);
    try {
      const control = a => dialog.document.getElementById("keep-" + a.id);
      for (let i = 0; i < 100 && !control(duplicate); i++) await Zotero.Promise.delay(50);
      ok(control(keeper)?.checked && control(duplicate)?.checked, "real review dialog initially keeps both files");
      ok(dialog.Services?.prompt && dialog.document.getElementById("dup-intro").textContent.includes("Dry run"),
        "review dialog exposes validation and dry-run status");
      const text = dialog.document.getElementById("dup-list").textContent;
      ok(text.includes("Reviewed PDF title") && text.includes("https://example.invalid/reviewed.pdf"),
        "review dialog shows the title and source address");
      control(duplicate).checked = false;
      dialog.document.documentElement.acceptDialog();
      ok(params.result?.keepIDs.length === 1 && params.result.keepIDs[0] === keeper.id
        && params.result.deleteIDs.length === 1 && params.result.deleteIDs[0] === duplicate.id,
        "accept event returns only the reviewed selection");
    } finally {
      if (!dialog.closed) dialog.close();
    }
    const preview=await D._resolveGroup(parent,groups[0],params.result);
    ok(preview.changed===0 && preview.planned===1 && !duplicate.deleted, 'default preview preserves actual database');
    const duplicatePath=await duplicate.getFilePathAsync();
    Zotero.Prefs.set(D.prefBranch+'dryRun',false,true);
    const applied=await D._resolveGroup(parent,groups[0],selection);
    ok(applied.changed===1 && duplicate.deleted && !keeper.deleted && !attachments[2].deleted, 'explicit apply trashes only verified duplicate');
    ok(await IOUtils.exists(duplicatePath), 'Trash preserves attachment bytes');
    duplicate.deleted=false;await duplicate.saveTx();
    ok(!duplicate.deleted && await IOUtils.exists(duplicatePath), 'actual restore retains attachment identity and file');
    const annotation = await Zotero.Annotations.saveFromJSON(duplicate, {
      key: Zotero.DataObjectUtilities.generateKey(), type: "highlight", text: "Synthetic highlight",
      color: "#ffd400", sortIndex: "00000|000000|00000", pageLabel: "1", comment: "Retain me",
      position: { pageIndex: 0, rects: [[10, 10, 20, 20]] }
    });
    const [review] = await D._findDuplicateGroups(parent);
    const transfer = { ...selection, mergeAnnotations: true };
    const save = duplicate.save;
    duplicate.save = async () => { throw new Error("Synthetic rollback"); };
    let failed = false;
    try { await D._resolveGroup(parent, review, transfer); }
    catch (e) { failed = String(e).includes("Synthetic rollback"); }
    finally { duplicate.save = save; }
    ok(failed && !duplicate.hasChanged() && !duplicate.deleted && annotation.parentID === duplicate.id
      && duplicate.getAnnotations(true).some(a => a.id === annotation.id),
      "failed save rolls back native annotation transfer and restores caches");
    const [retry] = await D._findDuplicateGroups(parent);
    await D._resolveGroup(parent, retry, transfer);
    await annotation.reload(null, true);
    ok(duplicate.deleted && !keeper.deleted && annotation.parentID === keeper.id
      && annotation.annotationComment === "Retain me", "annotation identity and content survive transfer");
    Zotero.Prefs.set(D.prefBranch+'dryRun',true,true);
}
function isReady(Zotero) { return Boolean(Zotero.AttacloneDedup); }
function isStopped(Zotero) { return !Zotero.AttacloneDedup; }
function checkShutdown(Zotero, checks) { if (!isStopped(Zotero)) throw new Error("Addon namespace survived shutdown"); checks.push("actual addon shutdown removes namespace"); }
