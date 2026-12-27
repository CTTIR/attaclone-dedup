const settings = __SETTINGS__;
function startup() {
  // Do not hold addon startup open while database notifications await the UI.
  setTimeout(() => runFixtureGate().catch(error => Zotero.logError(error)), 0);
}
// On a cold start uiReadyPromise can resolve before the collection tree
// replaces its placeholder. Row zero is a valid personal library.
async function selectFixtureLibrary(pane, libraryID) {
  for (let i = 0; i < 100; i++) {
    const tree = pane.collectionsView;
    if (typeof tree?.getRowIndexByID === "function" && typeof tree.selectLibrary === "function"
        && typeof pane.itemsView?.waitForLoad === "function") {
      const row = tree.getRowIndexByID("L" + libraryID);
      if (Number.isInteger(row) && row >= 0) {
        if (await tree.selectLibrary(libraryID) !== true) break;
        await pane.itemsView.waitForLoad();
        return;
      }
    }
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error("Synthetic library did not become selectable in the native UI");
}

async function runFixtureGate() {
  await Zotero.initializationPromise;
  await Zotero.uiReadyPromise;
  const evidence = {profile: Services.dirsvc.get('ProfD', Components.interfaces.nsIFile).path,
    data: Zotero.DataDirectory.dir, version: Zotero.version, locale: Zotero.locale, checks: [], passed: false};
  let addon;
  try {
    if (evidence.profile !== settings.profile || evidence.data !== settings.data) {
      throw new Error('Refusing fixture outside the expected disposable profile/data directory');
    }
    // Wait for bundled styles and translators before testing or closing the database.
    await Zotero.Schema.schemaUpdatePromise;
    const pane = Zotero.getMainWindow().ZoteroPane;
    const libraryID = Zotero.Libraries.userLibraryID;
    await selectFixtureLibrary(pane, libraryID);
    if (parseInt(Zotero.version, 10) >= 11) {
      const first = pane.libraryView;
      pane.newLibraryTab();
      for (let i = 0; i < 200 && (pane.libraryView === first || !pane.libraryView?.loaded); i++) {
        await new Promise(resolve => setTimeout(resolve, 50));
      }
      if (!pane.libraryView?.loaded || pane.libraryView === first) {
        throw new Error("Second library tab did not load");
      }
      await pane.itemsView.waitForLoad();
      evidence.checks.push("second library tab active before plugin installation");
    }
    const {AddonManager} = ChromeUtils.importESModule('resource://gre/modules/AddonManager.sys.mjs');
    const file = Components.classes['@mozilla.org/file/local;1'].createInstance(Components.interfaces.nsIFile);
    file.initWithPath(settings.artifact);
    addon = await AddonManager.installTemporaryAddon(file);
    evidence.pluginVersion = addon.version;
    if (addon.id !== settings.pluginID || addon.version !== settings.pluginVersion || !addon.isActive) {
      throw new Error('Expected addon version did not activate');
    }
    const scope = {};
    Services.scriptloader.loadSubScript(settings.fixture, scope);
    for (let i=0; i<100 && !scope.isReady(Zotero); i++) await new Promise(resolve => setTimeout(resolve, 100));
    if (!scope.isReady(Zotero)) throw new Error('Addon namespace did not become ready');
    evidence.checks.push('actual addon startup ready');
    await scope.runFixture(Zotero, IOUtils, settings.root, evidence.checks);
    await addon.uninstall();
    addon = null;
    for (let i=0; i<100 && !scope.isStopped(Zotero); i++) await new Promise(resolve => setTimeout(resolve, 100));
    await scope.checkShutdown(Zotero, evidence.checks);
    evidence.passed = true;
  } catch (error) {
    evidence.error = String(error);
    evidence.stack = error.stack;
    evidence.additionalErrors = error.additionalErrors || [];
  } finally {
    if (addon) { try { await addon.uninstall(); } catch(error) { evidence.cleanupError = String(error); } }
    await IOUtils.writeUTF8(settings.result + ".tmp", JSON.stringify(evidence, null, 2));
    await IOUtils.move(settings.result + ".tmp", settings.result, {noOverwrite:true});
    // Let Zotero flush the database and shut down its own services.
    if (evidence.profile === settings.profile && evidence.data === settings.data) {
      setTimeout(() => Services.startup.quit(Components.interfaces.nsIAppStartup.eAttemptQuit), 350);
    }
  }
}
function install() {}
function uninstall() {}
function shutdown() {}
