// Run from the temporary consumer directory with the release tarball installed.
const assert = require("node:assert/strict");
const express = require("express");
const { createServer } = require("node:http");
const { chromium } = require("playwright");
const RED = require("node-red");

async function smoke() {
  const app = express();
  const server = createServer(app);
  RED.init(server, {
    userDir: process.cwd(),
    httpAdminRoot: "/",
    httpNodeRoot: "/api",
    credentialSecret: false,
    safeMode: true,
    flowFile: "test-flows.json",
    logging: { console: { level: "error", metrics: false, audit: false } },
    telemetry: { enabled: false, updateNotification: false },
    editorTheme: { tours: false, projects: { enabled: false } },
    externalModules: {
      autoInstall: false,
      palette: { allowInstall: false },
      modules: { allowInstall: false },
    },
  });
  app.use("/", RED.httpAdmin);
  app.use("/api", RED.httpNode);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  await RED.start();
  const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN });
  try {
    const page = await browser.newPage();
    const origin = "http://127.0.0.1:" + server.address().port;
    await page.route("**/*", (route) =>
      route
        .request()
        .url()
        .startsWith(origin + "/")
        ? route.continue()
        : route.abort(),
    );
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(origin);
    await page.waitForFunction(
      () =>
        window.RED?.nodes?.getType?.("homie-ha-discovery") && window.RED?.workspaces?.active?.(),
    );
    const id = await page.evaluate(() => {
      const type = "homie-ha-discovery";
      const def = RED.nodes.getType(type);
      const n = {
        id: RED.nodes.id(),
        z: RED.workspaces.active(),
        type,
        x: 200,
        y: 120,
        outputs: def.outputs,
        inputs: def.inputs,
        wires: [],
      };
      for (const [key, property] of Object.entries(def.defaults))
        n[key] = structuredClone(property.value);
      n.enableV3 = n.enableV4 = false;
      delete n.enableV5;
      delete n.emitSubscriptions;
      delete n.includeStateSensor;
      delete n.includeAttributeDiagnostics;
      RED.nodes.import([n]);
      return n.id;
    });
    const open = async () => {
      await page.evaluate((id) => RED.editor.edit(RED.nodes.node(id)), id);
      await page.waitForSelector("#node-input-name");
      await page.evaluate(() =>
        document.querySelectorAll("#dialog-form details").forEach((d) => (d.open = true)),
      );
    };
    await open();
    const version = page.locator("#node-input-enableV5");
    const warning = page.locator("#node-input-version-warning");
    assert.equal(await version.isChecked(), true);
    await warning.waitFor({ state: "hidden" });
    await version.uncheck();
    await warning.waitFor({ state: "visible" });
    await page.locator("#node-input-enableV3").check();
    await warning.waitFor({ state: "hidden" });
    assert.equal(await version.evaluate((input) => input.classList.contains("input-error")), false);
    await page.locator("#node-input-enableV3").uncheck();
    await warning.waitFor({ state: "visible" });
    assert.equal(await version.evaluate((input) => input.classList.contains("input-error")), true);
    await page.locator("#node-dialog-cancel").evaluate((button) => button.click());
    await page.waitForSelector("#node-input-name", { state: "detached" });
    assert.equal(await page.evaluate((id) => RED.nodes.node(id).enableV5, id), undefined);
    await open();
    await warning.waitFor({ state: "hidden" });
    assert.equal(await version.evaluate((input) => input.classList.contains("input-error")), false);
    await page.locator("#node-dialog-ok").click();
    await page.waitForSelector("#node-input-name", { state: "detached" });
    const saved = await page.evaluate((id) => {
      const n = RED.nodes.node(id);
      return [
        n.valid,
        n.enableV3,
        n.enableV4,
        n.enableV5,
        n.emitSubscriptions,
        n.includeStateSensor,
        n.includeAttributeDiagnostics,
      ];
    }, id);
    assert.deepEqual(saved, [true, false, false, true, true, true, true]);
    assert.deepEqual(errors, []);
    console.log("Editor passed with Node-RED", require("node-red/package.json").version);
  } finally {
    await browser.close();
    await RED.stop();
    server.close();
  }
}
smoke().then(
  () => process.exit(0),
  (error) => {
    console.error(error);
    process.exit(1);
  },
);
