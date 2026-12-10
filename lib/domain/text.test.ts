import assert from "node:assert/strict";
import { test } from "node:test";
import { byName, compareNames, instrumentLabel } from "./text.ts";

test("instrumentLabel prefers the alias, then the name, then the ticker", () => {
  assert.equal(instrumentLabel({ ticker: "VWCE", name: "Vanguard FTSE All-World", alias: "Fondo global" }), "Fondo global");
  assert.equal(instrumentLabel({ ticker: "VWCE", name: "Vanguard FTSE All-World", alias: "  " }), "Vanguard FTSE All-World");
  assert.equal(instrumentLabel({ ticker: "VWCE", name: "Vanguard FTSE All-World" }), "Vanguard FTSE All-World");
  assert.equal(instrumentLabel({ ticker: "VWCE", name: "" }), "VWCE");
});

test("byName sorts alphabetically in Spanish, ignoring case and accents", () => {
  const names = byName([{ name: "Salud" }, { name: "ocio" }, { name: "Ñu" }, { name: "Alquiler" }, { name: "Énfasis" }, { name: "Nómina" }, { name: "Casa 10" }, { name: "Casa 2" }]).map((c) => c.name);
  assert.deepEqual(names, ["Alquiler", "Casa 2", "Casa 10", "Énfasis", "Nómina", "Ñu", "ocio", "Salud"]);
});

test("byName leaves the input untouched", () => {
  const items = [{ name: "b" }, { name: "a" }];
  byName(items);
  assert.deepEqual(items, [{ name: "b" }, { name: "a" }]);
  assert.equal(compareNames(" a", "A"), 0);
});
