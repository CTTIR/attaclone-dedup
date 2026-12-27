const test = require('node:test');
const assert = require('node:assert/strict');
const { fixture } = require('./helpers.cjs');

test('missing or malformed digests never authorize removal', async () => {
  for (const digest of [null, '', 'a'.repeat(32), 'invalid']) {
    const f = fixture({ dryRun: false });
    f.IOUtils.computeHexDigest = async () => digest;
    const summary = await f.plugin.processItems([f.parent], f.win);
    assert.equal(summary.duplicatesFound, 0);
    assert.equal(f.counts().saves, 0);
    assert.equal(summary.warnings, 2);
  }
});

test('file inspection failures and changes while hashing fail closed', async () => {
  for (const change of [
    f => { f.IOUtils.stat = async () => { throw Error('stat unavailable'); }; },
    f => { f.IOUtils.stat = async () => ({ type: 'regular', size: 0, lastModified: 1 }); },
    f => { let n = 0; f.IOUtils.stat = async () => ({ type: 'regular', size: 16, lastModified: ++n }); },
  ]) {
    const f = fixture({ dryRun: false });
    change(f);
    const summary = await f.plugin.processItems([f.parent], f.win);
    assert.equal(summary.autoResolved, 0);
    assert.equal(f.counts().saves, 0);
    assert.equal(summary.warnings, 2);
  }
});

test('automatic resolution requires matching PDF type and storage mode', async () => {
  for (const change of [
    f => { f.records.get(2).attachmentLinkMode = 2; },
    f => { f.records.get(2).attachmentContentType = ''; },
    f => { for (const id of [1, 2]) f.records.get(id).attachmentLinkMode = undefined; },
  ]) {
    const f = fixture({ dryRun: false });
    change(f);
    const [group] = await f.plugin._findDuplicateGroups(f.parent);
    assert.equal(f.plugin._canAutoResolve(group), false);
    f.win.openDialog = (_url, _name, _flags, params) => { params.result = { skip: true }; };
    const summary = await f.plugin.processItems([f.parent], f.win);
    assert.equal(summary.manualQueued, 1);
    assert.equal(f.counts().saves, 0);
  }
});

test('newest keeper strategy preserves the requested identity and never erases files', async () => {
  const f = fixture({ dryRun: false });
  f.prefs.keepStrategy = 'newest';
  const summary = await f.plugin.processItems([f.parent], f.win);
  assert.equal(summary.autoResolved, 1);
  assert.equal(f.records.get(1).deleted, true);
  assert.equal(f.records.get(2).deleted, false);
  assert.equal(f.counts().erases, 0);
  assert.equal(f.prefs.moveToTrash, false);
});

test('simultaneous scans cannot mutate concurrently and release their lock', async () => {
  const f = fixture();
  const running = f.plugin.processItems([f.parent], f.win);
  await assert.rejects(f.plugin.processItems([f.parent], f.win), /already running/);
  await running;
  const summary = await f.plugin.processItems([f.parent], f.win);
  assert.equal(summary.planned, 1);
  assert.equal(f.counts().saves, 0);
  assert.equal(f.plugin._running, false);
});

test('preference failures release the scan lock and a later preview can run', async () => {
  const f = fixture();
  const get = f.Zotero.Prefs.get;
  f.Zotero.Prefs.get = () => { throw Error('preferences unavailable'); };
  await assert.rejects(f.plugin.processItems([f.parent], f.win), /preferences unavailable/);
  assert.equal(f.plugin._running, false);
  assert.equal(f.counts().saves, 0);
  f.Zotero.Prefs.get = get;
  assert.equal((await f.plugin.processItems([f.parent], f.win)).planned, 1);
});

test('undefined dry-run preference stays nonmutating without initialization', async () => {
  const f = fixture();
  delete f.prefs.dryRun;
  const summary = await f.plugin.processItems([f.parent], f.win);
  assert.equal(summary.planned, 1);
  assert.equal(summary.autoResolved, 0);
  assert.deepEqual(f.counts(), { saves: 0, moves: 0, erases: 0, transactions: 0 });
});

test('distinct attachment titles, access dates and URLs require review even for identical PDFs', async () => {
  for (const field of ['title', 'url', 'accessDate']) {
    const f = fixture({ dryRun: false });
    f.records.get(2).getField = key => key === field ? 'reviewed value' : '';
    f.win.openDialog = (_url, _name, _flags, params) => {
      assert.equal(params.members[1][field], 'reviewed value');
      params.result = { skip: true };
    };
    const summary = await f.plugin.processItems([f.parent], f.win);
    assert.equal(summary.manualQueued, 1);
    assert.equal(summary.failed, 0);
    assert.equal(f.counts().saves, 0);
  }
});

test('matching titles, access dates and URLs allow preview while same-second edits invalidate it', async () => {
  for (const field of ['title', 'url', 'accessDate']) {
    const f = fixture({ dryRun: false });
    const data = {title: 'PDF', url: 'https://example.org/a.pdf', accessDate: '2026-12-01'};
    for (const a of f.records.values()) a.getField = key => data[key];
    const [group] = await f.plugin._findDuplicateGroups(f.parent);
    assert.ok(f.plugin._canAutoResolve(group));
    data[field] += ' changed';
    await assert.rejects(f.plugin._resolveGroup(f.parent, group,
      {keepIDs: [1], deleteIDs: [2]}), /changed/);
    assert.equal(f.counts().saves, 0);
  }
});

test('matching linked files and unknown storage modes always require review', async () => {
  for (const mode of [0, 1, 2, 4, 99]) {
    const f = fixture({ dryRun: false });
    for (const a of f.records.values()) a.attachmentLinkMode = mode;
    const stored = mode === 0 || mode === 1;
    f.win.openDialog = (_url, _name, _flags, params) => {
      assert.ok(params.members.every(m => !m.stored));
      params.result = { skip: true };
    };
    const summary = await f.plugin.processItems([f.parent], f.win);
    assert.equal(summary.manualQueued, stored ? 0 : 1);
    assert.equal(summary.autoResolved, stored ? 1 : 0);
    assert.equal(f.counts().saves, stored ? 1 : 0);
  }
});

test('one PDF per parent needs no attachment reads, note searches or hashes', async () => {
  const f = fixture();
  f.parent.getAttachments = () => [1];
  const loaded = [];
  f.Zotero.Items.loadDataTypes = async ([item], types) => loaded.push([item.id, ...types]);
  f.Zotero.DB.valueQueryAsync = f.IOUtils.computeHexDigest = async () => assert.fail('unexpected read');
  const results = await f.plugin.processItems([f.parent], f.win);
  assert.equal(results.warnings, 0);
  assert.equal(results.failed, 0);
  assert.deepEqual(loaded, [[10, 'childItems']]);
});

test('scanning never reloads pending parent or attachment edits', async () => {
  for (const id of [10, 1, 2]) {
    const f = fixture({ dryRun: false });
    const target = id === 10 ? f.parent : f.records.get(id);
    let dirty = true;
    target.hasChanged = () => dirty;
    target.loadAllData = async () => { dirty = false; };
    const summary = await f.plugin.processItems([f.parent], f.win);
    assert.equal(summary.failed, 1);
    assert.equal(dirty, true);
    assert.equal(f.counts().saves, 0);
    assert.match(f.plugin._scanWarnings[0], /pending edits/);
  }
});

test('a same-second change during the final digest invalidates the first attachment', async () => {
  for (const change of [
    a => { a.attachmentPath = 'storage:moved.pdf'; },
    a => { a.attachmentLinkMode = 2; },
    a => { a.attachmentContentType = 'text/html'; },
    a => { a.getNote = () => 'new note'; },
    a => { a.getTags = () => [{tag: 'new tag'}]; },
  ]) {
    const f = fixture({ dryRun: false });
    const [group] = await f.plugin._findDuplicateGroups(f.parent);
    const digest = f.IOUtils.computeHexDigest;
    f.IOUtils.computeHexDigest = async (...args) => {
      if (f.counts().transactions && args[0] === '/copy2') change(f.records.get(1));
      return digest(...args);
    };
    await assert.rejects(f.plugin._resolveGroup(f.parent, group,
      {keepIDs: [1], deleteIDs: [2]}), /changed after review/);
    assert.equal(f.counts().saves, 0);
  }
});

test('a silent partial or unpersisted transfer rolls back before trash', async () => {
  for (const simulate of [
    f => { f.Zotero.Items.moveChildItems = async () => {}; },
    f => { f.Zotero.DB.columnQueryAsync = async () => []; },
    f => { f.Zotero.DB.columnQueryAsync = async () => {
      f.annotationRecords.get(100).parentID = 2;
      return [100];
    }; },
  ]) {
    const f = fixture({dryRun: false, annotations: true});
    f.annotationRecords.get(100).deleted = true;
    simulate(f);
    const summary = await f.plugin.processItems([f.parent], f.win);
    assert.equal(summary.failed, 1);
    assert.equal(f.counts().saves, 0);
    assert.equal(f.records.get(2).deleted, false);
    assert.equal(f.annotationRecords.get(100).parentID, 2);
    assert.equal(f.annotationRecords.get(100).reloads, 1);
  }
});

test('an annotation missing from the source cache still blocks automatic trash', async () => {
  const f = fixture({dryRun: false, annotations: true});
  f.records.get(2).annotations = [];
  const summary = await f.plugin.processItems([f.parent], f.win);
  assert.equal(summary.failed, 1);
  assert.equal(f.counts().saves, 0);
  assert.equal(f.records.get(2).deleted, false);
  assert.match(f.plugin._scanWarnings[0], /annotation remains/);
});
