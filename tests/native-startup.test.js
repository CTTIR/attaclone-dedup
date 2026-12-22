const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

function start(onWait) {
  const scope = { __SETTINGS__: {}, setTimeout(resolve) { onWait(); resolve(); } };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, "native/bootstrap.js"), "utf8"), scope);
  return scope.selectFixtureLibrary;
}

test("cold startup waits for a real collection tree and accepts row zero", async () => {
  const pane = { collectionsView: {} };
  let waits = 0, loaded = false;
  const select = start(() => {
    waits++;
    pane.collectionsView = {
      getRowIndexByID: id => id === "L42" && waits === 2 ? 0 : false,
      selectLibrary: async id => id === 42,
    };
    pane.itemsView = { async waitForLoad() { loaded = true; } };
  });
  await select(pane, 42);
  assert.equal(waits, 2);
  assert.equal(loaded, true);
});

test("missing and unselectable libraries abort before installation", async () => {
  let waits = 0;
  const select = start(() => waits++);
  await assert.rejects(select({}, 1), /did not become selectable/);
  assert.equal(waits, 100);
  await assert.rejects(select({
    collectionsView: { getRowIndexByID: () => 0, selectLibrary: async () => false },
    itemsView: { waitForLoad() { assert.fail("unexpected item access"); } },
  }, 1), /did not become selectable/);
});
