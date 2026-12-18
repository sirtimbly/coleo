import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { recentRuntimeEvents, recordRuntimeEvent } from "../runtime-log";

test("hosted service logs are bounded and scoped to the workspace database", () => {
  const slug = process.env.COLEO_TENANT_SLUG;
  const db = new Database(":memory:");
  const other = new Database(":memory:");
  try {
    delete process.env.COLEO_TENANT_SLUG;
    recordRuntimeEvent(db, { service: "API", level: "info", event: "started" });
    expect(recentRuntimeEvents(db)).toHaveLength(0);
    process.env.COLEO_TENANT_SLUG = "demo";
    for (let i = 0; i < 100; i++) {
      recordRuntimeEvent(db, { service: "Brain", level: "info", event: "state_saved" });
    }
    recordRuntimeEvent(db, { service: "Arm Host", level: "warning", event: "disconnected" });
    expect(recentRuntimeEvents(db)).toHaveLength(100);
    expect(recentRuntimeEvents(db)[0]?.event).toBe("disconnected");
    expect(recentRuntimeEvents(other)).toHaveLength(0);
  } finally {
    if (slug === undefined) delete process.env.COLEO_TENANT_SLUG;
    else process.env.COLEO_TENANT_SLUG = slug;
    db.close();
    other.close();
  }
});
