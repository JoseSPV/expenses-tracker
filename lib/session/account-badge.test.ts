import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { authReturn, initials } from "./account-badge.ts";

describe("initials", () => {
  it("takes the first and last word of a full name", () => {
    assert.equal(initials("José Sancho Pagola"), "JP");
  });

  it("keeps one letter for a single word", () => {
    assert.equal(initials("josé"), "J");
  });

  it("uses the first letter of an email shown as the name", () => {
    assert.equal(initials("ana@example.com"), "A");
  });

  it("does not break on surrounding spaces or an empty name", () => {
    assert.equal(initials("  Ana   María "), "AM");
    assert.equal(initials("   "), "?");
  });

  it("keeps letters outside the basic plane whole", () => {
    assert.equal(initials("Ñandú Ébano"), "ÑÉ");
  });
});

describe("authReturn", () => {
  it("accepts the four known outcomes", () => {
    for (const value of ["signed-in", "signed-out", "denied", "error"] as const) assert.equal(authReturn(value), value);
  });

  it("ignores anything else", () => {
    assert.equal(authReturn(null), null);
    assert.equal(authReturn("admin"), null);
  });
});
