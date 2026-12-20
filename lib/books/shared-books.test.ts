import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { bookName, hasFreeSlot, inviteEmail, parseBooks, parseInvites, parsePeople } from "./shared-books.ts";

describe("shared books", () => {
  it("accepts a trimmed book name of 1 to 80 characters", () => {
    assert.equal(bookName("  Casa  "), "Casa");
    assert.equal(bookName("   "), null);
    assert.equal(bookName("x".repeat(81)), null);
  });

  it("normalises an invite email and refuses what is not one", () => {
    assert.equal(inviteEmail(" Bea@Example.COM "), "bea@example.com");
    assert.equal(inviteEmail("bea"), null);
    assert.equal(inviteEmail("bea@example"), null);
    assert.equal(inviteEmail("b ea@example.com"), null);
  });

  it("has room for a second book only", () => {
    assert.equal(hasFreeSlot([]), true);
    assert.equal(hasFreeSlot([{ id: "a", name: "A", isCreator: true, members: 1 }]), true);
    assert.equal(
      hasFreeSlot([
        { id: "a", name: "A", isCreator: true, members: 1 },
        { id: "b", name: "B", isCreator: false, members: 2 },
      ]),
      false,
    );
  });

  it("reads the database answers and skips malformed items", () => {
    assert.deepEqual(parseBooks([{ id: "a", name: "Casa", isCreator: true, members: 2 }, null, { name: "sin id" }]), [
      { id: "a", name: "Casa", isCreator: true, members: 2 },
    ]);
    assert.deepEqual(parseBooks("nope"), []);
    assert.deepEqual(parseInvites([{ id: "i", bookName: "Casa", invitedBy: "Ana", expiresAt: "2026-12-22" }]), [
      { id: "i", bookName: "Casa", invitedBy: "Ana", expiresAt: "2026-12-22" },
    ]);
    assert.deepEqual(
      parsePeople({
        members: [{ userId: "u", name: "", email: "ana@example.com", isCreator: true, isMe: true }],
        invites: [{ id: "i", email: "bea@example.com", expiresAt: "2026-12-22" }],
      }),
      {
        members: [{ userId: "u", name: "ana@example.com", email: "ana@example.com", isCreator: true, isMe: true }],
        invites: [{ id: "i", email: "bea@example.com", expiresAt: "2026-12-22", canSignIn: true }],
      },
    );
    assert.deepEqual(parsePeople(null), { members: [], invites: [] });
  });
});
