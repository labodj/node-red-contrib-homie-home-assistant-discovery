// Run on stdin from the isolated installation of the tested tarball.
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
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
