import packageJson from "../package.json" with { type: "json" };
import { NATS_SCHEMA_VERSION } from "./shared/version-compatibility";

export { NATS_SCHEMA_VERSION } from "./shared/version-compatibility";
export const VERSION = packageJson.version;
export const RUNTIME_VERSION = { version: VERSION, natsSchemaVersion: NATS_SCHEMA_VERSION } as const;

declare const COLEO_BUILD_COMMIT: string | null;
export const BUILD_COMMIT = typeof COLEO_BUILD_COMMIT === "string" ? COLEO_BUILD_COMMIT : null;
