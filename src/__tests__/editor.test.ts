import { readFileSync } from "node:fs";
import { join } from "node:path";
import { runInNewContext } from "node:vm";
import { parseDiscoveryOverridesJson } from "../config";

type Definition = { defaults: { overridesJson: { validate: (value: string) => boolean } } };
const source = readFileSync(join(__dirname, "..", "homie-ha-discovery.html"), "utf8");
const script = source.match(/<script type="text\/javascript">([\s\S]*?)<\/script>/u)?.[1];
if (!script) throw new Error("Missing editor script");
let editor: Definition;
runInNewContext(script, {
  RED: {
    nodes: {
      registerType: (_name: string, definition: Definition) => {
        editor = definition;
      },
    },
  },
});

it.each(["[]", "false", "null", "42", '"lamp"', "{"])(
  "rejects a non-object override %s before deploy",
  (value) => {
    expect(editor.defaults.overridesJson.validate(value)).toBe(false);
    expect(() => parseDiscoveryOverridesJson(value)).toThrow();
  },
);
it("leaves semantic checks to the runtime", () => {
  const validate = editor.defaults.overridesJson.validate;
  expect(validate("")).toBe(true);
  expect(validate("{}")).toBe(true);
  const unknown = '{"unexpected":true}';
  expect(validate(unknown)).toBe(true);
  expect(() => parseDiscoveryOverridesJson(unknown)).toThrow();
});
