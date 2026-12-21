// Run on stdin from the isolated installation of the tested tarball.
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const { createRequire } = require("node:module");

// Resolve from the installed node's entry point. npm may keep another version at the root.
const fromNode = createRequire(require.resolve("node-red-contrib-homie-home-assistant-discovery"));
const dependency = "homie-home-assistant-discovery";
const expected = fromNode("../package.json").dependencies[dependency];
const installed = createRequire(fromNode.resolve(dependency))("../package.json");
assert.equal(installed.name, dependency);
assert.match(expected, /^\d+\.\d+\.\d+(?:-[\w.-]+)?(?:\+[\w.-]+)?$/);
assert.equal(
  installed.version,
  expected,
  `Expected ${dependency}@${expected}, loaded ${installed.version}`,
);

const sent = [];
const node = Object.assign(new EventEmitter(), {
  send: (message) => sent.push(message),
  status() {},
  debug() {},
  warn() {},
  error: assert.fail,
});
let create;
const RED = {
  nodes: {
    createNode() {},
    registerType(_name, ctor) {
      create = ctor;
    },
  },
  util: { getMessageProperty: (message, key) => message[key] },
};
const input = {
  topic: "homie/5/panel/$description",
  payload: JSON.stringify({
    homie: "5.0",
    version: 1,
    name: "Panel",
    nodes: { relay: { properties: { state: { datatype: "boolean", settable: true } } } },
  }),
  retain: true,
};
require("node-red-contrib-homie-home-assistant-discovery")(RED);
create.call(node, {
  discoveryPrefix: "homeassistant",
  homieDomain: "homie",
  legacyRoot: "homie",
  emitSubscriptions: false,
});
node.emit("input", input, node.send, assert.ifError);
node.emit("close", () => {});
assert.ok(sent.some((outputs) => outputs[0]?.length === 2));
