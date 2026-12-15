import { expect, test } from "bun:test";
import { spawnInputs } from "../arm-requests";
import bundled from "../../../../clients/python/src/coleo_inbox/spawn-inputs.json";

test("CLI spawn inputs match the API (refresh with bun server/src/api/arm-requests.ts)", () => {
  expect<unknown>(bundled).toEqual(spawnInputs);
});
