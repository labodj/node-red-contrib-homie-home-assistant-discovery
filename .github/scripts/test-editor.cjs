// Run from the temporary consumer directory with the release tarball installed.
const assert = require("node:assert/strict");
const express = require("express");
const { createServer } = require("node:http");
const { chromium } = require("playwright");
const RED = require("node-red");
const {
  buildSubscriptionMessages,
} = require("node-red-contrib-homie-home-assistant-discovery/dist/config");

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
    const domain = page.locator("#node-input-homieDomain");
    const legacy = page.locator("#node-input-legacyRoot");
    const example = page.locator("#node-input-homieExample");
    const hint = page.locator("#node-input-domainHint");
    const mode = page.locator("#node-input-filterMode");
    const filters = page.locator("#node-input-mqttFilters");
    const compareFilters = async () => {
      const settings = await page.evaluate(() => {
        const values = {};
        for (const field of [
          "homieDomain",
          "legacyRoot",
          "enableV3",
          "enableV4",
          "enableV5",
          "includeAttributeDiagnostics",
        ]) {
          const input = document.getElementById("node-input-" + field);
          values[field] = input.type === "checkbox" ? input.checked : input.value.trim();
        }
        return values;
      });
      const request = buildSubscriptionMessages(settings).find((m) => m.action === "subscribe");
      assert.deepEqual(
        (await filters.textContent()).split("\n").map((topic) => ({ topic, qos: 1 })),
        request.topic,
      );
    };
    assert.equal(await example.innerText(), "homie/5/kitchen/$description");
    assert.match(await mode.innerText(), /Output 4 requests/);
    await compareFilters();
    await domain.fill("homie/5");
    assert.equal(await example.innerText(), "homie/5/5/kitchen/$description");
    assert.match(await hint.innerText(), /second \/5/);
    await compareFilters();
    await page.locator("#node-input-enableV4").check();
    await compareFilters();
    assert.equal(await filters.textContent(), "homie/#");
    await legacy.fill("home");
    await compareFilters();
    await domain.fill("home2");
    await compareFilters();
    assert.equal(await hint.textContent(), "");
    await page.locator("#node-input-includeAttributeDiagnostics").uncheck();
    await compareFilters();
    await page.locator("#node-input-enableV4").uncheck();
    await compareFilters();
    await page.locator("#node-input-emitSubscriptions").uncheck();
    await compareFilters();
    assert.match(await mode.innerText(), /Output 4 is off.*mqtt in/);
    const overlap = page.locator("#node-input-filterOverlap");
    await page.locator("#node-input-enableV4").check();
    await domain.fill("homie");
    await legacy.fill("homie/5");
    await compareFilters();
    assert.equal(await filters.textContent(), "homie/5/#");
    await legacy.fill("homie/5/desk");
    await compareFilters();
    assert.equal(await overlap.isVisible(), true);
    await legacy.fill("homie/5/desk/relay");
    await compareFilters();
    assert.equal(await overlap.isVisible(), false);
    await page.locator("#node-input-includeAttributeDiagnostics").check();
    await compareFilters();
    assert.equal(await filters.textContent(), "homie/5/+/#");
    await page.locator("#node-input-emitSubscriptions").check();
    await compareFilters();
    await legacy.fill("homie/5");
    await compareFilters();
    assert.equal(await filters.textContent(), "homie/5/#");
    await page.locator("#node-input-enableV4").uncheck();
    await domain.fill("homie/5/");
    await domain.blur();
    assert.equal(await example.textContent(), "");
    assert.equal(await filters.textContent(), "");
    assert.match(await hint.innerText(), /trailing slash.*enter homie/);
    assert.equal(await domain.evaluate((input) => input.classList.contains("input-error")), true);
    await domain.fill("casa/5");
    await domain.blur();
    assert.equal(await domain.evaluate((input) => input.classList.contains("input-error")), false);
    assert.equal(await example.innerText(), "casa/5/5/kitchen/$description");
    await compareFilters();
    await version.uncheck();
    await warning.waitFor({ state: "visible" });
    assert.equal(await example.textContent(), "");
    assert.equal(await hint.textContent(), "");
    assert.equal(await filters.textContent(), "");
    await page.locator("#node-input-enableV3").check();
    await warning.waitFor({ state: "hidden" });
    await compareFilters();
    assert.equal(await version.evaluate((input) => input.classList.contains("input-error")), false);
    await page.locator("#node-input-enableV3").uncheck();
    await warning.waitFor({ state: "visible" });
    assert.equal(await version.evaluate((input) => input.classList.contains("input-error")), true);
    await page.locator("#node-dialog-cancel").evaluate((button) => button.click());
    await page.waitForSelector("#node-input-name", { state: "detached" });
    assert.equal(await page.evaluate((id) => RED.nodes.node(id).enableV5, id), undefined);
    await open();
    await warning.waitFor({ state: "hidden" });
    assert.equal(await example.innerText(), "homie/5/kitchen/$description");
    await compareFilters();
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
