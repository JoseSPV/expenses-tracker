import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { cleanShare, copyMovements, type CopySource } from "./copy-movements.ts";
import { emptyBook } from "./cloud-book.ts";
import type { AppData } from "../domain/types.ts";

const SHARED = "00000000-0000-0000-0000-0000000000a1";
const PERSONAL = "00000000-0000-0000-0000-0000000000b2";

function shared(): CopySource {
  return {
    bookId: SHARED,
    bookName: "Casa",
    categories: [
      { id: "s-food", name: "Supermercado", color: "#f00", type: "expense" },
      { id: "s-rent", name: "Alquiler", color: "#0f0", type: "expense" },
      { id: "s-pay", name: "Aportación", color: "#00f", type: "income" },
    ],
    transactions: [
      { id: "s1", amount: 85.31, categoryId: "s-food", date: "2026-12-03", note: "Mercadona", version: 1 },
      { id: "s2", amount: 900, categoryId: "s-rent", date: "2026-12-01", note: "", version: 2 },
      { id: "s3", amount: 1000, categoryId: "s-pay", date: "2026-12-01", note: "", version: 1 },
      { id: "s4", amount: 40, categoryId: "s-food", date: "2026-11-28", note: "fuera del mes", version: 1 },
    ],
  };
}

function personal(): AppData {
  return { ...emptyBook(), categories: [{ id: "p-food", name: "supermercado ", color: "#999", type: "expense" }] };
}

const december = { share: 50, from: "2026-12-01", to: "2026-12-31", includeIncome: false };

function ids() {
  let n = 0;
  return () => `new-${++n}`;
}

describe("copyMovements", () => {
  it("copies the period's expenses at the share, tagged with their book", () => {
    const target = personal();
    const result = copyMovements(target, PERSONAL, shared(), december, ids());
    assert.deepEqual(result, { copied: 2, amount: 492.66, alreadyCopied: 0, newCategories: 1 });
    const [rent, food] = target.transactions;
    assert.equal(rent?.amount, 450);
    assert.equal(food?.amount, 42.66);
    assert.equal(food?.categoryId, "p-food", "matched by name, ignoring case and spaces");
    assert.equal(food?.note, "Mercadona");
    assert.deepEqual(food?.origin, { bookId: SHARED, bookName: "Casa", transactionId: "s1", share: 50 });
    assert.deepEqual(target.categories[1], { id: rent?.categoryId, name: "Alquiler", color: "#0f0", type: "expense" });
  });

  it("skips what is already copied, even after the copy was edited", () => {
    const target = personal();
    copyMovements(target, PERSONAL, shared(), december, ids());
    target.transactions[0]!.amount = 1;
    const source = shared();
    source.transactions.push({ id: "s5", amount: 10, categoryId: "s-food", date: "2026-12-20", note: "", version: 1 });
    const again = copyMovements(target, PERSONAL, source, december, ids());
    assert.deepEqual(again, { copied: 1, amount: 5, alreadyCopied: 2, newCategories: 0 });
    assert.equal(target.transactions.length, 3);
    assert.equal(target.transactions[0]!.amount, 1);
  });

  it("copies income only when asked", () => {
    const target = personal();
    const result = copyMovements(target, PERSONAL, shared(), { ...december, includeIncome: true, share: 30 }, ids());
    assert.equal(result.copied, 3);
    assert.ok(target.transactions.some((t) => t.amount === 300 && target.categories.find((c) => c.id === t.categoryId)?.type === "income"));
  });

  it("does not copy back what came from the open book, nor into the same book", () => {
    const source = shared();
    source.transactions.push({
      id: "s6",
      amount: 20,
      categoryId: "s-food",
      date: "2026-12-10",
      note: "",
      origin: { bookId: PERSONAL, bookName: "Personal", transactionId: "p1", share: 100 },
    });
    const target = personal();
    assert.equal(copyMovements(target, PERSONAL, source, december, ids()).copied, 2);
    assert.equal(copyMovements(personal(), SHARED, shared(), december, ids()).copied, 0);
  });

  it("refuses a share outside (0, 100]", () => {
    assert.equal(cleanShare(0), null);
    assert.equal(cleanShare(100.01), null);
    assert.equal(cleanShare(Number.NaN), null);
    assert.equal(cleanShare(33.333), 33.33);
    assert.equal(copyMovements(personal(), PERSONAL, shared(), { ...december, share: 0 }, ids()).copied, 0);
  });
});
