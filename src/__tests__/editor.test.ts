import { readFileSync } from "node:fs";
import { join } from "node:path";
import { runInNewContext } from "node:vm";
import { parseDiscoveryOverridesJson } from "../config";

type Versions = Partial<Record<"enableV3" | "enableV4" | "enableV5", boolean>>;
type Definition = {
  defaults: {
    enableV5: { validate: (this: Versions) => boolean };
    homieDomain: { validate: (value: string) => boolean };
    overridesJson: { validate: (value: string) => boolean };
  };
};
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

it("keeps a domain ending in /5 valid and rejects trailing slashes", () => {
  const validate = editor.defaults.homieDomain.validate;
  expect(validate("homie")).toBe(true);
  expect(validate("casa/5")).toBe(true);
  expect(validate("homie/5/")).toBe(false);
  expect(validate("homie//5")).toBe(false);
});

it("requires a Homie version and applies defaults for unset flags", () => {
  const validate = editor.defaults.enableV5.validate;
  const disabled = { enableV3: false, enableV4: false, enableV5: false };
  expect(validate.call(disabled)).toBe(false);
  expect(validate.call({})).toBe(true);
  for (const key of Object.keys(disabled)) {
    expect(validate.call({ ...disabled, [key]: true })).toBe(true);
  }
});

it("uses the current selection only for the open node", () => {
  const validate = editor.defaults.enableV5.validate;
  const saved = { enableV3: false, enableV4: false, enableV5: false };
  let selection = "enableV3";
  const active = { ...saved, _homieVersionChecked: (key: string) => key === selection };
  expect(validate.call(active)).toBe(true);
  expect(validate.call(saved)).toBe(false);
  selection = "";
  expect(validate.call(active)).toBe(false);
  selection = "enableV5";
  expect(validate.call(active)).toBe(true);
});
