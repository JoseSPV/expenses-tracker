import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { deleteAccount } from "./placeholders.ts";

describe("session placeholders", () => {
  it("does not pretend deleting the account succeeded", () => {
    assert.deepEqual(deleteAccount(), { ok: false, reason: "unavailable" });
  });
});
