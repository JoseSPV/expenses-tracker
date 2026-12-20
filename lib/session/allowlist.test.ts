import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { emailKey, isAllowedEmail } from "./allowlist.ts";

describe("isAllowedEmail", () => {
  it("allows nobody when the list is missing or empty", () => {
    assert.equal(isAllowedEmail("ada@gmail.com", undefined), false);
    assert.equal(isAllowedEmail("ada@gmail.com", ""), false);
    assert.equal(isAllowedEmail("ada@gmail.com", " , "), false);
  });

  it("matches one of the listed emails, ignoring case and spaces", () => {
    assert.equal(isAllowedEmail("Ada@gmail.com", "ada@gmail.com, grace@gmail.com"), true);
    assert.equal(isAllowedEmail("grace@gmail.com", " ada@gmail.com , grace@gmail.com "), true);
  });

  it("rejects an email that is not listed", () => {
    assert.equal(isAllowedEmail("otro@gmail.com", "ada@gmail.com"), false);
    assert.equal(isAllowedEmail("", "ada@gmail.com"), false);
  });
});

describe("emailKey", () => {
  it("lowers case and trims any address", () => {
    assert.equal(emailKey("  Ana@Example.com "), "ana@example.com");
  });

  it("treats Gmail dots, plus tags and googlemail.com as the same account", () => {
    assert.equal(emailKey("Ana.Maria+casa@gmail.com"), "anamaria@gmail.com");
    assert.equal(emailKey("anamaria@googlemail.com"), "anamaria@gmail.com");
  });

  it("keeps dots and plus tags on other domains", () => {
    assert.equal(emailKey("ana.maria+x@empresa.es"), "ana.maria+x@empresa.es");
  });
});

describe("isAllowedEmail with Gmail spellings", () => {
  it("allows a listed Gmail account written with or without dots", () => {
    assert.equal(isAllowedEmail("ana.maria@gmail.com", "anamaria@gmail.com"), true);
    assert.equal(isAllowedEmail("anamaria@gmail.com", "Ana.Maria@gmail.com"), true);
  });
});
