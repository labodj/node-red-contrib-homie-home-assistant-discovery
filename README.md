# Node-RED Contrib Homie Home Assistant Discovery

[![npm](https://img.shields.io/npm/v/node-red-contrib-homie-home-assistant-discovery.svg)](https://www.npmjs.com/package/node-red-contrib-homie-home-assistant-discovery)
[![Node-RED Library](https://img.shields.io/badge/Node--RED-Library-8f0000.svg)](https://flows.nodered.org/node/node-red-contrib-homie-home-assistant-discovery)
[![npm downloads](https://img.shields.io/npm/dm/node-red-contrib-homie-home-assistant-discovery.svg)](https://www.npmjs.com/package/node-red-contrib-homie-home-assistant-discovery)
[![CI](https://github.com/labodj/node-red-contrib-homie-home-assistant-discovery/actions/workflows/ci.yaml/badge.svg?branch=main)](https://github.com/labodj/node-red-contrib-homie-home-assistant-discovery/actions/workflows/ci.yaml)
[![Node.js](https://img.shields.io/node/v/node-red-contrib-homie-home-assistant-discovery.svg)](https://www.npmjs.com/package/node-red-contrib-homie-home-assistant-discovery)
[![Latest Release](https://img.shields.io/github/v/release/labodj/node-red-contrib-homie-home-assistant-discovery?display_name=tag&sort=semver)](https://github.com/labodj/node-red-contrib-homie-home-assistant-discovery/releases/latest)
[![License](https://img.shields.io/github/license/labodj/node-red-contrib-homie-home-assistant-discovery.svg)](https://github.com/labodj/node-red-contrib-homie-home-assistant-discovery/blob/main/LICENSE)

[![works with MQTT Homie](https://homieiot.github.io/img/works-with-homie.svg "works with MQTT Homie")](https://homieiot.github.io/)

Use this Node-RED node to publish Home Assistant MQTT discovery for Homie MQTT
devices.

The node fits the normal Node-RED MQTT flow: put it between the built-in
`mqtt in` and `mqtt out` nodes. It reads Homie metadata from MQTT, emits
retained Home Assistant discovery messages, and can send subscription-control
messages back to the same `mqtt in` node.

It does not open its own broker connection. Node-RED's MQTT nodes already handle
credentials, TLS, reconnect behavior and broker configuration; this node focuses
on Homie parsing, Home Assistant mapping, diagnostics and editor configuration.

![Node-RED Homie Home Assistant Discovery flow](https://raw.githubusercontent.com/labodj/node-red-contrib-homie-home-assistant-discovery/main/images/node-usage.png)

## Quick Start

You need a running [Node-RED instance](https://nodered.org/docs/getting-started/) and an MQTT broker with a device publishing
Homie metadata. To see the resulting entities in Home Assistant, connect its [MQTT integration](https://www.home-assistant.io/integrations/mqtt/)
to that same broker and enable discovery.

1. In Node-RED, open **Manage palette → Install** and search for
   `node-red-contrib-homie-home-assistant-discovery`.
2. Open **Import → Examples**, choose this package's **basic-flow**, then import
   it. You can also download the
   [example flow](https://github.com/labodj/node-red-contrib-homie-home-assistant-discovery/blob/main/examples/basic-flow.json)
   and select the JSON file in the Import dialog.
3. Select your broker in both MQTT nodes. The example includes custom names for a
   sample kitchen device. Clear the **Overrides** field to use the default names.
4. Click **Deploy** and open the Debug sidebar. The **Subscriptions** output
   requests the Homie topics. When the broker delivers device metadata, the
   **Discovery** output shows a retained configuration message under
   `homeassistant/`. Look for the device in Home Assistant's MQTT integration.

For hand wiring, connect `mqtt in → homie-ha-discovery` and output 1 to
`mqtt out`. Choose one subscription mode:

- **Dynamic** (as in the example). Enable dynamic subscriptions on the MQTT
  input and the discovery node, leave the input topic empty, and wire output 4
  back to that input. This wire delivers the subscription requests.
- **Fixed topic.** Disable subscription messages in the discovery node and
  subscribe the MQTT input to `homie/#` for the default Homie root.

## Outputs

| Output | Name          | Connect it to                                          |
| ------ | ------------- | ------------------------------------------------------ |
| 1      | Discovery     | `mqtt out`, same broker, publishes retained discovery. |
| 2      | Diagnostics   | `debug`, useful warnings and lifecycle logs.           |
| 3      | Debug         | `debug`, original input passthrough for inspection.    |
| 4      | Subscriptions | the same `mqtt in`, for dynamic subscriptions.         |

Discovery messages already contain `topic`, `payload`, `qos` and `retain`, so
the `mqtt out` node can publish them directly.

## Basic Configuration

For most installations, start with the defaults:

- **Home Assistant prefix**: `homeassistant`
- **Homie v5**: `homie`
- **Homie v3/v4**: `homie`
- **Versions**: v3, v4 and v5 enabled
- **Subscriptions**: enabled
- **Boolean mapping**: `Auto`

Use `Auto` unless you want to force one fallback. It maps clear light and fan
names/types, then falls back to `switch` for generic commandable booleans.
Read-only booleans are always `binary_sensor`.

## What Gets Discovered

The mapper uses Homie metadata first:

- read-only booleans become `binary_sensor`;
- commandable booleans become `switch`, `light` or `fan`;
- commandable numbers become `number`;
- commandable enums become `select` when options are available;
- commandable strings and similar values become `text`;
- read-only values become `sensor`;
- Homie lifecycle and optional v5 attributes become diagnostic entities.

The mapper is conservative. It will not invent `climate`, `cover`, `lock`,
`vacuum`, alarm panels or other complex Home Assistant domains from generic
Homie metadata alone. Use overrides when you know the real device semantics.

## Practical Overrides

Start without overrides. Add them only when Home Assistant needs clearer names,
stable historical IDs, a different platform for one property or additional MQTT
discovery fields.

A common pattern is a device with many nodes, each exposing a boolean `state`
property. This example maps named `state` entities to lights, except one fan:

```json
{
  "deviceDefaults": {
    "objectId": "home_{deviceId}",
    "identifiers": ["homie:{baseTopic}"]
  },
  "namedNodeState": {
    "platform": "light",
    "objectId": "home_{deviceId}_{nodeId}"
  },
  "devices": {
    "homie/5/kitchen-board": {
      "name": "Kitchen board",
      "nodeNames": {
        "ceiling": "Ceiling light",
        "extractor": {
          "name": "Extractor fan",
          "platform": "fan",
          "icon": "mdi:fan"
        }
      }
    }
  }
}
```

Exact device, node and property overrides take precedence over broad rules. That
lets you set a shared default for a fleet, then make one entity a fan, switch,
renamed sensor or disabled diagnostic without changing the shared configuration.

## Documentation

The full documentation map is in
[DOCS.md](https://github.com/labodj/node-red-contrib-homie-home-assistant-discovery/blob/main/DOCS.md).
Start there for Node-RED wiring, dynamic subscriptions, entity mapping,
overrides and Homie compatibility.

## Core Package

This package wraps
[`homie-home-assistant-discovery`](https://github.com/labodj/homie-home-assistant-discovery).
The shared core provides Homie parsing and Home Assistant mapping. This Node-RED
package provides the editor UI, runtime status, diagnostics and Node-RED message
wiring.

## Local Development

```bash
npm ci
npm run check
```

The package check installs the wrapper with its declared npm dependency. To test
changes in both projects, build the matching sibling core and run
`npm run verify:package -- --with-local-core`.

## License

Apache-2.0. See
[LICENSE](https://github.com/labodj/node-red-contrib-homie-home-assistant-discovery/blob/main/LICENSE).
