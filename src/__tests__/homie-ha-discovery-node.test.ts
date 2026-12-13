import { EventEmitter } from "node:events";
import { HomieHaDiscoveryBridge } from "homie-home-assistant-discovery";
import { HomieHaDiscoveryNode } from "../homie-ha-discovery";
import { Output } from "../types";
import type { HomieHaDiscoveryNodeDef } from "../types";

type InputListener = (
  msg: Record<string, unknown>,
  send: unknown,
  done: (error?: Error) => void,
) => void;

type CloseListener = (done: () => void) => void;

class FakeNode {
  public sent: unknown[] = [];
  public warnings: string[] = [];
  public logs: string[] = [];
  public debugMessages: string[] = [];
  public errors: string[] = [];
  public statuses: unknown[] = [];
  private inputListener: InputListener | null = null;
  private closeListener: CloseListener | null = null;

  public on(event: "input", listener: InputListener): void;
  public on(event: "close", listener: CloseListener): void;
  public on(event: "input" | "close", listener: InputListener | CloseListener): void {
    if (event === "input") {
      this.inputListener = listener as InputListener;
    } else {
      this.closeListener = listener as CloseListener;
    }
  }

  public send(message: unknown): void {
    this.sent.push(message);
  }

  public warn(message: string): void {
    this.warnings.push(message);
  }

  public log(message: string): void {
    this.logs.push(message);
  }

  public debug(message: string): void {
    this.debugMessages.push(message);
  }

  public error(message: string): void {
    this.errors.push(message);
  }

  public status(value: unknown): void {
    this.statuses.push(value);
  }

  public emitInput(msg: Record<string, unknown>): Error | undefined {
    let doneError: Error | undefined;
    this.inputListener?.(msg, undefined, (error) => {
      doneError = error;
    });
    return doneError;
  }

  public emitClose(): void {
    this.closeListener?.(() => undefined);
  }
}

const baseConfig: HomieHaDiscoveryNodeDef = {
  id: "node",
  type: "homie-ha-discovery",
  z: "flow",
  name: "",
  discoveryPrefix: "homeassistant",
  idPrefix: "homie",
  homieDomain: "homie",
  legacyRoot: "homie",
  enableV3: true,
  enableV4: true,
  enableV5: true,
  emitSubscriptions: false,
  includeStateSensor: true,
  includeAttributeDiagnostics: true,
  defaultCommandableBooleanPlatform: "auto",
  manufacturer: "Homie",
  model: "Homie MQTT Device",
  overridesJson: "",
};

const buildDescription = (): string =>
  JSON.stringify({
    homie: "5.0",
    version: 1,
    name: "Kitchen",
    nodes: {
      relay: {
        properties: {
          state: {
            datatype: "boolean",
            settable: true,
          },
        },
      },
    },
  });

const getLatestOutput = (node: FakeNode): unknown[] => node.sent.at(-1) as unknown[];

describe("HomieHaDiscoveryNode runtime", () => {
  it("registers with Node-RED and reports invalid editor configuration", () => {
    const registerNode: (red: unknown) => void = jest.requireActual("../homie-ha-discovery");
    let registeredConstructor:
      ((this: FakeNode, config: HomieHaDiscoveryNodeDef) => void) | undefined;
    const red = {
      nodes: {
        createNode: jest.fn(),
        registerType: jest.fn((_type: string, constructor: typeof registeredConstructor) => {
          registeredConstructor = constructor;
        }),
      },
    };
    registerNode(red);

    const node = new FakeNode();
    registeredConstructor?.call(node, {
      ...baseConfig,
      discoveryPrefix: "homeassistant/#",
    });

    expect(red.nodes.registerType).toHaveBeenCalledWith("homie-ha-discovery", expect.any(Function));
    expect(node.errors).toEqual([
      "Invalid node configuration: Discovery Prefix must not contain MQTT wildcards.",
    ]);
    expect(node.statuses.at(-1)).toEqual({
      fill: "red",
      shape: "ring",
      text: "config error",
    });
  });

  it("emits initial dynamic subscription messages when enabled", async () => {
    const node = new FakeNode();
    new HomieHaDiscoveryNode(node as never, {
      ...baseConfig,
      emitSubscriptions: true,
    });
    await new Promise((resolve) => setImmediate(resolve));

    expect(node.sent[0]).toEqual([
      null,
      null,
      null,
      [
        { action: "unsubscribe", topic: true },
        {
          action: "subscribe",
          topic: [{ topic: "homie/#", qos: 1 }],
        },
      ],
    ]);
  });

  it("replays subscriptions when a dynamic input is redeployed and detaches on close", () => {
    const events = new EventEmitter();
    const node = new FakeNode();
    new HomieHaDiscoveryNode(node as never, { ...baseConfig, emitSubscriptions: true }, events);
    expect(node.sent).toHaveLength(0);
    events.emit("flows:started");
    events.emit("flows:started");
    expect(node.sent).toHaveLength(2);
    expect(node.sent[1]).toEqual(node.sent[0]);
    node.emitClose();
    expect(events.listenerCount("flows:started")).toBe(0);
  });

  it("does not emit dynamic subscription messages when disabled", async () => {
    const node = new FakeNode();
    new HomieHaDiscoveryNode(node as never, baseConfig);
    await new Promise((resolve) => setImmediate(resolve));

    expect(node.sent).toEqual([]);
  });

  it("cancels scheduled dynamic subscriptions when the node closes immediately", async () => {
    const node = new FakeNode();
    new HomieHaDiscoveryNode(node as never, {
      ...baseConfig,
      emitSubscriptions: true,
    });

    node.emitClose();
    await new Promise((resolve) => setImmediate(resolve));

    expect(node.sent).toEqual([]);
  });

  it("reports rejected discovery on diagnostics without publishing it", () => {
    const node = new FakeNode();
    new HomieHaDiscoveryNode(node as never, baseConfig);
    const rejected = {
      messages: [],
      warnings: [],
      logs: [],
      validationErrors: ["invalid entity"],
    };
    const ingest = jest
      .spyOn(HomieHaDiscoveryBridge.prototype, "ingest")
      .mockReturnValueOnce(rejected);
    try {
      node.emitInput({ topic: "homie/5/kitchen/$description", payload: buildDescription() });
      expect(node.warnings).toEqual(rejected.validationErrors);
      const output = getLatestOutput(node);
      expect(output[Output.Discovery]).toBeNull();
      expect(output[Output.Diagnostics]).toEqual({
        payload: { warnings: rejected.validationErrors, logs: [] },
      });
    } finally {
      ingest.mockRestore();
      node.emitClose();
    }
  });

  it("converts Homie input messages into Home Assistant discovery outputs", () => {
    const node = new FakeNode();
    new HomieHaDiscoveryNode(node as never, baseConfig);

    const error = node.emitInput({
      topic: "homie/5/kitchen/$description",
      payload: buildDescription(),
      retain: true,
    });

    expect(error).toBeUndefined();
    const diagnosticsOutput = getLatestOutput(node);
    expect(diagnosticsOutput[Output.Discovery]).toBeNull();
    expect(diagnosticsOutput[Output.Diagnostics]).toEqual({
      payload: {
        warnings: [],
        logs: ["Generated Home Assistant discovery for 'kitchen'."],
      },
    });
    expect(node.logs).toEqual([]);
    expect(node.debugMessages).toEqual(["Generated Home Assistant discovery for 'kitchen'."]);
    expect(diagnosticsOutput[Output.Debug]).toEqual(
      expect.objectContaining({
        topic: "homie/5/kitchen/$description",
      }),
    );

    node.emitClose();
    const discoveryOutput = getLatestOutput(node);
    expect(discoveryOutput[Output.Discovery]).toEqual([
      expect.objectContaining({
        topic: "homeassistant/device/homie_homie_5_kitchen/config",
        retain: true,
      }),
      expect.objectContaining({
        topic: "homeassistant/sensor/homie_homie_5_kitchen_homie_state/config",
        retain: true,
      }),
    ]);
    expect(node.statuses.at(-1)).toEqual({ fill: "green", shape: "dot", text: "published 2" });
  });

  it("accepts auto-detected JSON object payloads from Node-RED MQTT input nodes", () => {
    const node = new FakeNode();
    new HomieHaDiscoveryNode(node as never, baseConfig);

    const error = node.emitInput({
      topic: "homie/5/kitchen/$description",
      payload: JSON.parse(buildDescription()),
      retain: true,
    });

    expect(error).toBeUndefined();
    node.emitClose();
    const output = getLatestOutput(node);
    expect(output[Output.Discovery]).toEqual([
      expect.objectContaining({
        topic: "homeassistant/device/homie_homie_5_kitchen/config",
      }),
      expect.objectContaining({
        topic: "homeassistant/sensor/homie_homie_5_kitchen_homie_state/config",
      }),
    ]);
  });

  it("handles ignored topics and scalar MQTT payloads without shifting outputs", () => {
    const node = new FakeNode();
    new HomieHaDiscoveryNode(node as never, {
      ...baseConfig,
      enableV5: false,
    });

    expect(node.emitInput({ payload: "missing topic" })).toBeUndefined();
    expect(node.warnings.at(-1)).toBe("Ignored message without a valid MQTT topic.");
    expect(node.sent.at(-1)).toEqual([
      null,
      {
        payload: {
          level: "warning",
          message: "Ignored message without a valid MQTT topic.",
        },
      },
      null,
      null,
    ]);

    expect(
      node.emitInput({
        topic: "homie/5/kitchen/$state",
        payload: true,
      }),
    ).toBeUndefined();
    expect(node.sent).toHaveLength(1);
  });

  it("ignores unrelated and disabled topics before converting their payloads", () => {
    const node = new FakeNode();
    new HomieHaDiscoveryNode(node as never, { ...baseConfig, enableV5: false });
    const toJSON = jest.fn(() => "unrelated");
    for (const topic of ["other/device/value", "homie/5/kitchen/$description"]) {
      expect(node.emitInput({ topic, payload: { toJSON } })).toBeUndefined();
      expect(node.emitInput({ topic, payload: null })).toBeUndefined();
    }
    expect(toJSON).not.toHaveBeenCalled();
    expect(node.sent).toEqual([]);
    expect(node.warnings).toEqual([]);
    expect(node.errors).toEqual([]);
    node.emitClose();
  });

  it("applies compact override JSON from the editor configuration", () => {
    const node = new FakeNode();
    new HomieHaDiscoveryNode(node as never, {
      ...baseConfig,
      idPrefix: "acme",
      overridesJson: JSON.stringify({
        deviceDefaults: {
          objectId: "acme_{deviceId}",
        },
        namedNodeState: {
          exclusive: true,
          platform: "light",
          objectId: "acme_{deviceId}_{nodeId}",
        },
        devices: {
          kitchen: {
            nodeNames: {
              relay: "Kitchen Ceiling",
              fan: {
                name: "Extractor Fan",
                platform: "fan",
              },
            },
          },
        },
      }),
    });

    const error = node.emitInput({
      topic: "homie/5/kitchen/$description",
      payload: JSON.stringify({
        homie: "5.0",
        version: 1,
        nodes: {
          relay: {
            properties: {
              state: { datatype: "boolean", settable: true },
            },
          },
          fan: {
            properties: {
              state: { datatype: "boolean", settable: true },
            },
          },
          spare: {
            properties: {
              state: { datatype: "boolean", settable: true },
            },
          },
        },
      }),
      retain: true,
    });

    expect(error).toBeUndefined();
    node.emitClose();
    const output = getLatestOutput(node);
    expect(output[Output.Discovery]).toEqual([
      expect.objectContaining({
        topic: "homeassistant/device/acme_kitchen/config",
        payload: expect.objectContaining({
          components: expect.objectContaining({
            acme_kitchen_relay: expect.objectContaining({
              platform: "light",
              name: "Kitchen Ceiling",
            }),
            acme_kitchen_fan: expect.objectContaining({
              platform: "fan",
              name: "Extractor Fan",
            }),
          }),
        }),
      }),
      expect.objectContaining({
        topic: "homeassistant/sensor/acme_kitchen_homie_state/config",
      }),
    ]);
    const discoveryPayload = (output[Output.Discovery] as Array<{ payload: unknown }>)[0]
      ?.payload as { components: Record<string, unknown> };
    expect(discoveryPayload.components).not.toHaveProperty("acme_kitchen_spare_state");
  });

  it("flushes within the first window during a continuous stream", () => {
    jest.useFakeTimers();
    const node = new FakeNode();
    try {
      new HomieHaDiscoveryNode(node as never, baseConfig);
      node.emitInput({ topic: "homie/5/kitchen/$description", payload: buildDescription() });
      for (let i = 1; i <= 3; i++) {
        jest.advanceTimersByTime(100);
        node.emitInput({ topic: "homie/5/kitchen/$fw/version", payload: "v" + i });
      }
      expect(node.sent.some((outputs) => (outputs as unknown[])[Output.Discovery])).toBe(true);
    } finally {
      node.emitClose();
      jest.useRealTimers();
    }
  });

  it("accepts version-like names on v4 and withdraws discovery after a change to disabled v3", () => {
    jest.useFakeTimers();
    const node = new FakeNode();
    try {
      new HomieHaDiscoveryNode(node as never, { ...baseConfig, enableV3: false });
      const send = (suffix: string, payload: string) =>
        node.emitInput({ topic: "homie/legacy/" + suffix, payload });
      for (const [suffix, payload] of [
        ["$homie", "4.0.0"],
        ["$name", "3.2 Kitchen"],
        ["$nodes", "relay"],
        ["relay/$properties", "power"],
        ["relay/power/$datatype", "boolean"],
      ] as const)
        send(suffix, payload);
      jest.advanceTimersByTime(250);
      const messages = () =>
        node.sent.flatMap(
          (output) =>
            ((output as unknown[])[Output.Discovery] ?? []) as Array<{ payload: unknown }>,
        );
      expect(messages()).toContainEqual(
        expect.objectContaining({
          payload: expect.objectContaining({
            device: expect.objectContaining({ name: "3.2 Kitchen" }),
          }),
        }),
      );
      send("$homie", "3.0.1");
      jest.advanceTimersByTime(250);
      expect(messages()).toContainEqual(expect.objectContaining({ payload: "" }));
    } finally {
      node.emitClose();
      jest.useRealTimers();
    }
  });

  it("keeps a legacy removal through late values and commands until metadata returns", () => {
    jest.useFakeTimers();
    const node = new FakeNode();
    try {
      new HomieHaDiscoveryNode(node as never, baseConfig);
      const send = (suffix: string, payload: string) =>
        node.emitInput({ topic: "homie/legacy/" + suffix, payload });
      const discovery = () =>
        node.sent.flatMap(
          (frame) => ((frame as unknown[])[Output.Discovery] ?? []) as Array<{ payload: unknown }>,
        );
      send("$homie", "4.0.0");
      send("relay/$properties", "power");
      send("relay/power/$datatype", "boolean");
      jest.advanceTimersByTime(250);
      expect(discovery()).toHaveLength(2);
      send("relay/$properties", "");
      send("relay/power", "true");
      send("relay/power/set", "false");
      jest.advanceTimersByTime(250);
      expect(discovery().map(({ payload }) => payload)).toEqual([
        expect.any(Object),
        expect.any(Object),
        "",
        "",
      ]);
      send("relay/$properties", "power");
      node.emitClose();
      expect(discovery()).toHaveLength(6);
      expect(discovery().at(-1)?.payload).toEqual(expect.any(Object));
      jest.advanceTimersByTime(250);
      expect(discovery()).toHaveLength(6);
    } finally {
      jest.useRealTimers();
    }
  });

  it("coalesces retained discovery bursts before publishing to Node-RED outputs", () => {
    const node = new FakeNode();
    new HomieHaDiscoveryNode(node as never, baseConfig);

    node.emitInput({
      topic: "homie/5/kitchen/$description",
      payload: buildDescription(),
      retain: true,
    });
    node.emitInput({
      topic: "homie/5/kitchen/$mac",
      payload: "AA:BB:CC:DD:EE:FF",
      retain: true,
    });
    node.emitInput({
      topic: "homie/5/kitchen/$fw/version",
      payload: "1.2.3",
      retain: true,
    });
    node.emitInput({
      topic: "homie/5/kitchen/$implementation/ota/enabled",
      payload: "true",
      retain: true,
    });

    expect(
      node.sent.flatMap((output) => ((output as unknown[])[Output.Discovery] ?? []) as unknown[]),
    ).toHaveLength(0);

    node.emitClose();
    const discoveryOutput = getLatestOutput(node);
    const discoveryMessages = discoveryOutput[Output.Discovery] as Array<{ payload: unknown }>;
    expect(discoveryMessages).toHaveLength(2);
    expect(discoveryMessages[0]?.payload).toEqual(
      expect.objectContaining({
        device: expect.objectContaining({
          connections: [["mac", "AA:BB:CC:DD:EE:FF"]],
          sw_version: "1.2.3",
        }),
        components: expect.objectContaining({
          homie_homie_5_kitchen_ota_enabled: expect.objectContaining({
            platform: "binary_sensor",
          }),
        }),
      }),
    );
  });

  it("keeps component removal transitions before their replacement configuration", () => {
    const node = new FakeNode();
    new HomieHaDiscoveryNode(node as never, baseConfig);

    node.emitInput({
      topic: "homie/5/kitchen/$description",
      payload: buildDescription(),
      retain: true,
    });
    node.emitInput({
      topic: "homie/5/kitchen/$description",
      payload: JSON.stringify({
        homie: "5.0",
        version: 2,
        name: "Kitchen",
        nodes: {
          relay: {
            properties: { state: { datatype: "boolean", settable: false } },
          },
        },
      }),
      retain: true,
    });
    node.emitClose();

    const output = getLatestOutput(node);
    const deviceMessages = (
      output[Output.Discovery] as Array<{
        topic: string;
        payload: { components: Record<string, unknown> };
      }>
    ).filter((message) => message.topic === "homeassistant/device/homie_homie_5_kitchen/config");

    expect(deviceMessages.at(-2)?.payload.components).toEqual(
      expect.objectContaining({
        homie_homie_5_kitchen_relay_state: { platform: "switch" },
      }),
    );
    expect(deviceMessages.at(-1)?.payload.components).toEqual(
      expect.objectContaining({
        homie_homie_5_kitchen_relay_state: expect.objectContaining({
          platform: "binary_sensor",
          unique_id: "homie_homie_5_kitchen_relay_state",
        }),
      }),
    );
  });

  it("emits diagnostics for invalid input payloads", () => {
    const node = new FakeNode();
    new HomieHaDiscoveryNode(node as never, baseConfig);

    node.emitInput({ topic: "homie/5/kitchen/$description", payload: null });

    expect(node.warnings).toEqual([
      "Ignored topic 'homie/5/kitchen/$description' because payload cannot be converted to MQTT text.",
    ]);
    const output = node.sent.at(-1) as unknown[];
    expect(output[Output.Diagnostics]).toEqual({
      payload: {
        level: "warning",
        message:
          "Ignored topic 'homie/5/kitchen/$description' because payload cannot be converted to MQTT text.",
      },
    });
  });

  it("forwards parser warnings from the core bridge", () => {
    const node = new FakeNode();
    new HomieHaDiscoveryNode(node as never, baseConfig);

    const error = node.emitInput({
      topic: "homie/5/kitchen/$description",
      payload: "{bad json",
      retain: true,
    });

    expect(error).toBeUndefined();
    expect(node.warnings[0]).toMatch(/not valid JSON/);
    const output = node.sent.at(-1) as unknown[];
    expect(output[Output.Diagnostics]).toEqual({
      payload: {
        warnings: [expect.stringMatching(/not valid JSON/)],
        logs: [],
      },
    });
    expect(output[Output.Debug]).toEqual(
      expect.objectContaining({
        topic: "homie/5/kitchen/$description",
      }),
    );
  });

  it("forwards custom availability settings to generated discovery payload", () => {
    const node = new FakeNode();
    new HomieHaDiscoveryNode(node as never, {
      ...baseConfig,
      availabilityTopic: "{baseTopic}/status",
      availabilityTemplate: "{{ 'active' if value == 'ready' else 'inactive' }}",
      availabilityPayloadAvailable: "active",
      availabilityPayloadNotAvailable: "inactive",
    });

    node.emitInput({
      topic: "homie/5/kitchen/$description",
      payload: buildDescription(),
      retain: true,
    });
    node.emitClose();

    const discoveryOutput = getLatestOutput(node);
    const discoveryMessages = discoveryOutput[Output.Discovery] as Array<{
      payload: {
        availability_topic?: string;
        availability_template?: string;
        payload_available?: string;
        payload_not_available?: string;
      };
    }>;
    const deviceMessage = discoveryMessages?.at(0);
    expect(deviceMessage?.payload).toEqual(
      expect.objectContaining({
        availability_topic: "homie/5/kitchen/status",
        availability_template: "{{ 'active' if value == 'ready' else 'inactive' }}",
        payload_available: "active",
        payload_not_available: "inactive",
      }),
    );
  });
});
