<p align="center">
  <a href="https://homieiot.github.io/"><img width="147" height="45" alt="Works with MQTT Homie" src="https://homieiot.github.io/img/works-with-homie.svg"></a>
</p>

<h1 align="center">Homie Discovery for Node-RED</h1>

<p align="center">
  <a href="https://www.npmjs.com/package/node-red-contrib-homie-home-assistant-discovery"><img alt="npm" src="https://img.shields.io/npm/v/node-red-contrib-homie-home-assistant-discovery.svg"></a>
  <a href="https://flows.nodered.org/node/node-red-contrib-homie-home-assistant-discovery"><img alt="Node-RED Library" src="https://img.shields.io/badge/Node--RED-Library-8f0000.svg"></a>
  <a href="https://www.npmjs.com/package/node-red-contrib-homie-home-assistant-discovery"><img alt="npm downloads" src="https://img.shields.io/npm/dm/node-red-contrib-homie-home-assistant-discovery.svg"></a>
  <a href="https://github.com/labodj/node-red-contrib-homie-home-assistant-discovery/actions/workflows/ci.yaml"><img alt="CI" src="https://github.com/labodj/node-red-contrib-homie-home-assistant-discovery/actions/workflows/ci.yaml/badge.svg?branch=main"></a>
  <a href="https://www.npmjs.com/package/node-red-contrib-homie-home-assistant-discovery"><img alt="Node.js" src="https://img.shields.io/node/v/node-red-contrib-homie-home-assistant-discovery.svg"></a>
  <a href="https://github.com/labodj/node-red-contrib-homie-home-assistant-discovery/releases/latest"><img alt="Latest Release" src="https://img.shields.io/github/v/release/labodj/node-red-contrib-homie-home-assistant-discovery?display_name=tag&amp;sort=semver"></a>
  <a href="https://github.com/labodj/node-red-contrib-homie-home-assistant-discovery/blob/main/LICENSE"><img alt="License" src="https://img.shields.io/github/license/labodj/node-red-contrib-homie-home-assistant-discovery.svg"></a>
</p>

**Bring your Homie devices into Home Assistant with a Node-RED flow.**
A relay that accepts on/off commands can appear as a switch on your dashboard.

[Homie](https://homieiot.github.io/) lets devices describe themselves over MQTT.
Place this node between Node-RED’s MQTT input and output to translate Homie
3, 4 and 5 descriptions into Home Assistant discovery messages.

**[Import the example flow](#jump-quick-start)** ·
[Choose what to discover](#jump-basic-configuration) ·
[Customize an entity](#jump-practical-overrides)

![A Node-RED flow connecting MQTT input, Homie Discovery and MQTT output](https://raw.githubusercontent.com/labodj/node-red-contrib-homie-home-assistant-discovery/main/images/node-usage.webp)

<a id="jump-quick-start"></a>

## Quick Start

For a new installation, use [Node.js 24 with Node-RED](https://nodered.org/docs/faq/node-versions).
Node-RED 5 requires Node.js 22.9 or later.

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

<a id="jump-basic-configuration"></a>

## Basic Configuration

For most installations, start with the defaults:

- **Home Assistant prefix**: `homeassistant`
- **Homie v5 domain**: `homie`
- **Homie v3/v4**: `homie`
- **Versions**: v3, v4 and v5 enabled
- **Subscriptions**: enabled
- **Boolean mapping**: `Auto`

For `homie/5/kitchen/$description` enter `homie`. The node appends `/5/`.
Check the example next to the domain and the MQTT filters under **Subscriptions**.
A broad filter such as `homie/#` can receive messages even when the v5 domain is wrong.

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

<a id="jump-practical-overrides"></a>

## Practical Overrides

Start without overrides. Add them only when Home Assistant needs clearer names,
stable entity IDs, a different platform for one property or additional MQTT
discovery fields.

To map named boolean `state` properties to lights and one extractor to a fan,
paste the [shared kitchen example](https://github.com/labodj/homie-home-assistant-discovery#a-small-override-example) into **Overrides**.
The standalone CLI accepts the same JSON file.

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

## Verify a download

For an immutable [release](https://github.com/labodj/node-red-contrib-homie-home-assistant-discovery/releases),
follow **Verify the download** in its notes before using the file.
The commands verify the attached npm tarball against the release, tag,
public commit and publishing workflow. CI also checks the signature and
exact tarball served by npm.

## License

Apache-2.0. See
[LICENSE](https://github.com/labodj/node-red-contrib-homie-home-assistant-discovery/blob/main/LICENSE).
