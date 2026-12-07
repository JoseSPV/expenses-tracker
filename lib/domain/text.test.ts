import assert from "node:assert/strict";
import { test } from "node:test";
import { instrumentLabel } from "./text.ts";

test("instrumentLabel prefers the alias, then the name, then the ticker", () => {
  assert.equal(instrumentLabel({ ticker: "VWCE", name: "Vanguard FTSE All-World", alias: "Fondo global" }), "Fondo global");
  assert.equal(instrumentLabel({ ticker: "VWCE", name: "Vanguard FTSE All-World", alias: "  " }), "Vanguard FTSE All-World");
  assert.equal(instrumentLabel({ ticker: "VWCE", name: "Vanguard FTSE All-World" }), "Vanguard FTSE All-World");
  assert.equal(instrumentLabel({ ticker: "VWCE", name: "" }), "VWCE");
});
