import { join } from "node:path";
import { migrateSource } from "./ops-migration";
import { packBundle } from "./reef-archive";

// Run in a separate process so snapshot migrations cannot affect the live API's database or environment.
const [runtime, database, stage] = process.argv.slice(2);
if (!runtime || !database || !stage) throw new Error("Missing hosted backup directories");
const bundle = join(stage, "bundle");
await migrateSource({ dir: runtime, dbPath: database }, bundle);
const info = await packBundle(bundle, join(stage, "archive"), "zip");
await Bun.write(join(stage, "checksum"), info.digest);
