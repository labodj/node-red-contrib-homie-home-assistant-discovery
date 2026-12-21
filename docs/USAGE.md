# Node-RED Usage

`node-red-contrib-homie-home-assistant-discovery` is the Node-RED wrapper around
the `homie-home-assistant-discovery` core package.

It receives MQTT messages from Node-RED's built-in `mqtt in` node and emits Home
Assistant discovery messages for Node-RED's built-in `mqtt out` node. The broker
connection, username, password, TLS certificates, MQTT v5 setting and reconnect
behavior remain in the MQTT broker configuration node.

## Recommended Flow

![Node-RED Homie Home Assistant Discovery flow](https://raw.githubusercontent.com/labodj/node-red-contrib-homie-home-assistant-discovery/main/images/node-usage.webp)

Select the broker used by Home Assistant in both MQTT nodes. Connect `mqtt in`
to `homie-ha-discovery` and output 1 to `mqtt out`. Choose one subscription mode:

- **Dynamic** (bundled flow): enable dynamic subscriptions on both the input and
  the discovery node, leave the input topic empty, and wire output 4 back to that input.
- **Fixed topic**: turn off dynamic subscriptions and set the input topic to
  `homie/#` for the default Homie root.

For the first test, clear the example's **Overrides** field to use default names.
Connect a Debug node to output 1 and deploy. Discovery messages are retained so
Home Assistant can read them after restarting.

## Input Messages

To try one device without hardware, add an Inject node wired directly to the
discovery node. Set `msg.topic` to the topic below and set `msg.payload` to
type **JSON**, copying just the payload object. Deploy and click Inject.
This is the complete input message:

```json
{
  "topic": "homie/5/kitchen-board/$description",
  "payload": {
    "homie": "5.0",
    "version": 1,
    "name": "Kitchen board",
    "nodes": {
      "ceiling": {
        "properties": {
          "state": { "datatype": "boolean", "settable": true }
        }
      }
    }
  },
  "retain": true
}
```

With the defaults, look for a retained
`homeassistant/device/homie_homie_5_kitchen_board/config` on output 1.
For a relay and a temperature sensor together, use the
[complete v5 description](https://github.com/labodj/homie-home-assistant-discovery/blob/main/examples/homie-v5-description.json)
as the payload. MQTT input nodes can also pass strings or buffers.

## Outputs

| Output | Name          | Payload                                          |
| ------ | ------------- | ------------------------------------------------ |
| 1      | Discovery     | Retained Home Assistant MQTT discovery messages. |
| 2      | Diagnostics   | Warnings and informational logs.                 |
| 3      | Debug         | Original input message passthrough.              |
| 4      | Subscriptions | Node-RED MQTT subscription control messages.     |

Discovery messages contain:

- `topic`
- `payload`
- `qos`
- `retain`

They can be wired directly into `mqtt out`.

## Dynamic Subscriptions

When dynamic subscriptions are enabled, the node tells `mqtt in` what Homie
topics to listen to. On deploy, it first clears the previous dynamic
subscriptions:

```json
{
  "action": "unsubscribe",
  "topic": true
}
```

Then it sends the subscriptions needed for the enabled Homie versions:

```json
{
  "action": "subscribe",
  "topic": [
    {
      "topic": "homie/#",
      "qos": 1
    }
  ]
}
```

The editor lists the MQTT filters requested on output 4. To subscribe manually,
turn off **emit subscriptions** and set the suggested filters on `mqtt in`.
Use a separate input for each fixed filter. The preview cannot confirm which
messages the broker delivers.

When one filter covers another, the node keeps only the broader filter.
For example, the legacy root `homie/5` and v5 domain `homie` need just
`homie/5/#`. With attribute diagnostics on, `homie/5/+/#` also covers a
legacy root such as `homie/5/desk`.

Turning off attribute diagnostics narrows the v5 filters to `$description`
and `$state`. The editor warns when those filters overlap part of the legacy
subtree. Keep both sets to receive all metadata. Some brokers can deliver
duplicates in this case. Use separate roots for new installations.

## Editor Configuration

For a device publishing `homie/5/kitchen/$description` enter `homie` in
**Homie v5 domain**. The editor adds the version to the example automatically.
Entering `homie/5` instead would expect `homie/5/5/kitchen/$description`.
This is valid if the device actually publishes there. A shared `homie/#`
subscription can deliver both paths, so check the example even when the MQTT
input receives messages.

| Field                 | Default                                     | Meaning                                               |
| --------------------- | ------------------------------------------- | ----------------------------------------------------- |
| Home Assistant prefix | `homeassistant`                             | Home Assistant MQTT discovery prefix.                 |
| ID prefix             | `homie`                                     | Prefix for generated discovery IDs and entity IDs.    |
| Homie v5 domain       | `homie`                                     | The node appends `/5/` to this domain.                |
| Homie v3/v4           | `homie`                                     | Homie legacy topic root.                              |
| Versions              | all enabled                                 | Homie versions to process.                            |
| Boolean mapping       | `auto`                                      | Boolean fallback: `auto`, `switch`, `light`, `fan`.   |
| Manufacturer          | `Homie`                                     | Default Home Assistant manufacturer.                  |
| Model                 | `Homie MQTT Device`                         | Default Home Assistant model.                         |
| emit subscriptions    | enabled                                     | Emit Node-RED MQTT subscription messages.             |
| state sensor          | enabled                                     | Publish diagnostic Homie State sensor.                |
| attribute diagnostics | enabled                                     | Publish observed v5 `$...` attributes as diagnostics. |
| Availability topic    | `{baseTopic}/$state`                        | Topic template used for device availability.          |
| Availability template | online for Homie `ready`, otherwise offline | Home Assistant value template for availability.       |
| Available payload     | `online`                                    | Result interpreted as available.                      |
| Unavailable payload   | `offline`                                   | Result interpreted as unavailable.                    |
| Overrides             | empty                                       | JSON discovery override configuration.                |

At least one Homie version must remain enabled. The editor accepts an empty
overrides field or a JSON object. The runtime checks the override rules on
deploy and reports unknown properties.

## Entity Mapping

The mapper uses Homie metadata first and falls back conservatively.

| Homie property                                                                             | Home Assistant entity                                                                |
| ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------ |
| non-settable `boolean`                                                                     | `binary_sensor`                                                                      |
| settable `boolean`                                                                         | `auto` semantic mapping, selected fallback, rule or override: `switch`/`light`/`fan` |
| settable `integer` / `float`                                                               | `number`                                                                             |
| settable `enum` with options                                                               | `select`                                                                             |
| settable `enum` without options                                                            | `text`                                                                               |
| settable `string`, `color`, `datetime`, `duration`, `json`                                 | `text`                                                                               |
| non-settable `integer`, `float`, `string`, `enum`, `color`, `datetime`, `duration`, `json` | `sensor`                                                                             |

Homie v3/v4 define `integer`, `float`, `boolean`, `string`, `enum` and
`color`. Homie v5 also defines `datetime`, `duration` and `json`. Homie v3
properties without `$datatype` are treated as `string`; Homie v4/v5 properties
need a datatype before discovery can be generated.

`Boolean mapping` is not an on/off toggle. The default `auto` mode maps common
Homie `light` and `fan` names/types to matching Home Assistant platforms and
uses `switch` when metadata is generic. Select `switch`, `light` or `fan` to
force that fallback globally.

## Practical Overrides

Open the [shared kitchen override example](https://github.com/labodj/homie-home-assistant-discovery#a-small-override-example), then paste the
JSON file's contents into **Overrides**. It assigns readable IDs to the
kitchen board, maps the ceiling to a light and the extractor to a fan.
Change the device key and node IDs to match your device.

For pattern-based mapping, use ordered rules. Later matching rules override
earlier matching rules, and exact device/node/property overrides take precedence
over all broad rules.

```json
{
  "rules": [
    {
      "match": {
        "datatype": "boolean",
        "settable": true
      },
      "platform": "switch"
    },
    {
      "match": {
        "path": "lights/*"
      },
      "platform": "light"
    }
  ],
  "devices": {
    "homie/5/garden-board": {
      "properties": {
        "pump/state": {
          "platform": "switch",
          "name": "Fountain pump"
        }
      }
    }
  }
}
```

## Attribute Diagnostics

Observed v5 attribute diagnostics use a synthetic `diagnostics` node in override
matching. For example:

- `$implementation/ota/enabled` matches
  `diagnostics/implementation-ota-enabled`;
- `$stats/uptime` matches `diagnostics/stats-uptime`.

Core operational v5 attributes such as `$state`, `$description`, `$log` and
`$alert` are not emitted as diagnostic entities. Command topics such as
`$implementation/reset`, `$implementation/ota/firmware/<checksum>` and `*/set`
are excluded as well.

## Additional Home Assistant Fields

When you need a Home Assistant MQTT discovery field that is not exposed as a
typed override, add it under `ha` with native Home Assistant keys. Managed
identity and routing keys such as `platform`, `unique_id`, `default_entity_id`,
`object_id`, `state_topic` and `command_topic` are rejected there; use the typed
override fields for those values.

The node does not infer Home Assistant domains that need semantics Homie core
does not provide, such as `climate`, `cover`, `lock`, `vacuum`, alarm panels,
water heaters, valves or scenes.

## Diagnostics

Warnings are emitted when input cannot be used for discovery, for example:

- missing MQTT topic;
- payloads that cannot be converted to MQTT text;
- invalid Homie IDs;
- unsupported Homie datatypes;
- invalid override JSON.

The node status shows readiness and the number of discovery messages published
through output 1.

## Discovery Updates and Cleanup

When a component disappears or changes platform, Home Assistant requires a
removal transition before the final current device configuration. The node
briefly coalesces discovery bursts but preserves that order.

Previous component IDs are remembered only in RAM. A Node-RED restart or full
redeploy loses that history, so entities created by an older configuration or
release cannot be identified automatically. Existing checksum-based OTA
entities therefore need a one-time manual broker or Home Assistant cleanup;
future OTA command topics are ignored by discovery.

## Local Package Verification

```bash
npm run build
npm run verify:package
```

The script installs the wrapper tarball into a temporary consumer project, resolves
the exact core version from the installed node (including nested copies), and
checks the runtime registration and editor HTML. Release the library before updating
the node's exact dependency and lockfile, then verify the pair. To
test a built sibling core of the declared version alongside the wrapper, use
`npm run verify:package -- --with-local-core`.
