import { test } from "node:test";

test("recovery provenance satisfies the bounded independent oracle", async () => {
  await import("../verification/cleanup-review/check-recovery-provenance.mjs");
});
