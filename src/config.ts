import {
  buildHomieMqttSubscriptions,
  parseHomieTopic,
  validateDiscoveryOverrides,
  type DiscoveryOverrideConfig,
  type HomieMajorVersion,
} from "homie-home-assistant-discovery";

import type { HomieHaDiscoveryNodeDef, MqttSubscriptionMessage } from "./types";

const MQTT_WILDCARD_PATTERN = /[+#]/;

const normalizeRequiredString = (value: string, fieldName: string): string => {
  const normalized = value.trim();
  if (normalized.length === 0) {
    throw new Error(`${fieldName} cannot be empty.`);
  }
  return normalized;
};

const normalizeTopicPrefix = (value: string, fieldName: string): string => {
  const normalized = normalizeRequiredString(value, fieldName);
  if (normalized.includes("\0")) throw new Error(fieldName + " must not contain NUL.");
  if (MQTT_WILDCARD_PATTERN.test(normalized)) {
    throw new Error(`${fieldName} must not contain MQTT wildcards.`);
  }
  if (normalized.startsWith("/") || normalized.endsWith("/")) {
    throw new Error(`${fieldName} must not start or end with '/'.`);
  }
  if (normalized.split("/").some((segment) => segment.length === 0)) {
    throw new Error(`${fieldName} must not contain empty MQTT topic segments.`);
  }
  return normalized;
};

const normalizeCommandableBooleanPlatform = (
  value: unknown,
): HomieHaDiscoveryNodeDef["defaultCommandableBooleanPlatform"] => {
  if (value === undefined || value === null || value === "") {
    return "auto";
  }
  if (value === "auto" || value === "switch" || value === "light" || value === "fan") {
    return value;
  }
  throw new Error("Default Commandable Boolean Platform must be auto, switch, light or fan.");
};

const normalizeOptionalString = (value: unknown): string | undefined => {
  if (typeof value !== "string") {
    return undefined;
  }
  const normalized = value.trim();
  if (normalized.length === 0) {
    return undefined;
  }
  return normalized;
};

export const enabledVersions = (config: HomieHaDiscoveryNodeDef): HomieMajorVersion[] => {
  const versions: HomieMajorVersion[] = [];
  if (config.enableV3) versions.push(3);
  if (config.enableV4) versions.push(4);
  if (config.enableV5) versions.push(5);
  return versions;
};

export const normalizeNodeConfig = (config: HomieHaDiscoveryNodeDef): HomieHaDiscoveryNodeDef => {
  const normalized = {
    ...config,
    name: config.name?.trim() ?? "",
    discoveryPrefix: normalizeTopicPrefix(config.discoveryPrefix, "Discovery Prefix"),
    idPrefix: normalizeRequiredString(config.idPrefix || "homie", "ID Prefix"),
    homieDomain: normalizeTopicPrefix(config.homieDomain, "Homie v5 Domain"),
    legacyRoot: normalizeTopicPrefix(config.legacyRoot, "Legacy Homie Root"),
    enableV3: config.enableV3 !== false,
    enableV4: config.enableV4 !== false,
    enableV5: config.enableV5 !== false,
    emitSubscriptions: config.emitSubscriptions !== false,
    includeStateSensor: config.includeStateSensor !== false,
    includeAttributeDiagnostics: config.includeAttributeDiagnostics !== false,
    defaultCommandableBooleanPlatform: normalizeCommandableBooleanPlatform(
      config.defaultCommandableBooleanPlatform,
    ),
    manufacturer: normalizeRequiredString(config.manufacturer || "Homie", "Manufacturer"),
    model: normalizeRequiredString(config.model || "Homie MQTT Device", "Model"),
    overridesJson: config.overridesJson?.trim() ?? "",
    availabilityTopic: normalizeOptionalString(config.availabilityTopic),
    availabilityTemplate: normalizeOptionalString(config.availabilityTemplate),
    availabilityPayloadAvailable: normalizeOptionalString(config.availabilityPayloadAvailable),
    availabilityPayloadNotAvailable: normalizeOptionalString(
      config.availabilityPayloadNotAvailable,
    ),
  };

  if (!normalized.enableV3 && !normalized.enableV4 && !normalized.enableV5) {
    throw new Error("At least one Homie version must be enabled.");
  }

  return normalized;
};

export const parseDiscoveryOverridesJson = (value: string): DiscoveryOverrideConfig | undefined => {
  const normalized = value.trim();
  if (!normalized) {
    return undefined;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(normalized);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`Discovery overrides JSON is invalid: ${message}`, { cause: error });
  }

  return validateDiscoveryOverrides(parsed);
};

export const buildSubscriptionMessages = (
  config: HomieHaDiscoveryNodeDef,
): MqttSubscriptionMessage[] => {
  const subscriptions = buildHomieMqttSubscriptions({
    homieDomain: config.homieDomain,
    legacyRoot: config.legacyRoot,
    enabledVersions: enabledVersions(config),
    includeAttributeDiagnostics: config.includeAttributeDiagnostics,
  });
  const topics = Object.entries(subscriptions).map(([topic, { qos }]) => ({ topic, qos }));
  const messages: MqttSubscriptionMessage[] = [{ action: "unsubscribe", topic: true }];
  if (topics.length) messages.push({ action: "subscribe", topic: topics });
  return messages;
};

export const shouldProcessMessage = (config: HomieHaDiscoveryNodeDef, topic: string): boolean => {
  const parsed = parseHomieTopic(topic.trim(), config);
  if (!parsed) return false;
  if (parsed.kind === "v5") return config.enableV5;
  return parsed.kind === "unsupported-version" || config.enableV3 || config.enableV4;
};
