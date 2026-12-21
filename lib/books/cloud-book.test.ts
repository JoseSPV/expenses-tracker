import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BOOK_TABLES, CloudBook, bookFromRows, diffBook, emptyBook, keyColumn, type BookRows, type Change, type CloudTransport, type SaveResult } from "./cloud-book.ts";
import type { AppData } from "../domain/types.ts";

function sample(): AppData {
  return {
    ...emptyBook(),
    categories: [
      { id: "food", name: "Comida", color: "#f00", type: "expense" },
      { id: "pay", name: "Nómina", color: "#0f0", type: "income" },
    ],
    transactions: [{ id: "t1", amount: 12.5, categoryId: "food", date: "2026-11-02", note: "pan", version: 1 }],
    budgets: { food: 300 },
    goals: [{ id: "g1", name: "Viaje", target: 1000, saved: 50, deadline: "2027-06-01", color: "#00f" }],
    recurring: [{ id: "r1", name: "Luz", amount: 40, categoryId: "food", frequency: "monthly", nextDate: "2026-12-05", dueDay: 31 }],
    accounts: [{ id: "a1", name: "Banco", kind: "asset", balance: 2000 }],
    netWorthHistory: [{ month: "2026-11", assets: 2000, liabilities: 0 }],
    instruments: [
      { id: "i1", ticker: "ACME", name: "Acme", currency: "USD", color: "#123", price: { value: 10, eurRate: 0.9, date: "2026-11-30" }, version: 1 },
      { id: "i2", ticker: "EUR1", name: "Fondo", alias: "Indexado", currency: "EUR", color: "#456", version: 1 },
    ],
    investmentTransactions: [
      {
        id: "o1",
        instrumentId: "i1",
        type: "buy",
        date: "2026-10-01",
        quantity: 2,
        unitPrice: 9,
        eurRate: 0.9,
        fee: { amount: 1, currency: "EUR" },
        note: "",
        eur: { gross: 16.2, fee: 1 },
        version: 1,
      },
      {
        id: "o2",
        instrumentId: "i1",
        type: "dividend",
        date: "2026-11-01",
        gross: 1,
        withholdingOrigin: 0.15,
        eurRate: 0.9,
        fee: { amount: 0, currency: "USD" },
        note: "q3",
        eur: { gross: 0.9, withholdingOrigin: 0.14, withholdingSpain: 0.14, fee: 0 },
        version: 1,
      },
    ],
  };
}

/** What the database would hold after applying `changes` to an empty book. */
function rowsAfterInserts(changes: Change[]): BookRows {
  const rows = Object.fromEntries(BOOK_TABLES.map((table) => [table, [] as Record<string, unknown>[]])) as BookRows;
  for (const change of changes) if (change.op === "insert") rows[change.table].push({ ...change.row, version: 1 });
  return rows;
}

/** A fake database: rows by table and key, with the same version rules as the migration. */
function fakeServer(initial?: AppData) {
  const tables = new Map<string, Map<string, Record<string, unknown>>>(BOOK_TABLES.map((table) => [table, new Map()]));
  const calls: { changes: Change[]; requireEmpty: boolean }[] = [];
  let hold: Promise<void> | null = null;
  let failNext: SaveResult | null = null;

  const apply = (changes: Change[]): SaveResult => {
    for (const change of changes) {
      const table = tables.get(change.table)!;
      if (change.op === "insert") {
        const key = String(change.row[keyColumn(change.table)]);
        if (!table.has(key)) table.set(key, { ...change.row, version: 1 });
        continue;
      }
      const current = table.get(change.key);
      if (!current) {
        if (change.op === "update") return { ok: false, reason: "notFound" };
        continue;
      }
      if (current.version !== change.expectedVersion) return { ok: false, reason: "conflict" };
      if (change.op === "delete") table.delete(change.key);
      else table.set(change.key, { ...change.row, version: change.expectedVersion + 1 });
    }
    return { ok: true };
  };
  if (initial) apply(diffBook(emptyBook(), initial, {}).changes);

  const transport: CloudTransport = {
    async load() {
      const rows = Object.fromEntries(BOOK_TABLES.map((table) => [table, [...tables.get(table)!.values()].map((row) => ({ ...row }))])) as BookRows;
      return { ok: true, bookId: "00000000-0000-0000-0000-000000000001", rows };
    },
    async save(_bookId, changes, requireEmpty) {
      calls.push({ changes, requireEmpty });
      if (hold) await hold;
      if (failNext) {
        const result = failNext;
        failNext = null;
        return result;
      }
      if (requireEmpty && [...tables.values()].some((table) => table.size > 0)) return { ok: false, reason: "notEmpty" };
      return apply(changes);
    },
  };
  return {
    transport,
    calls,
    tables,
    /** Bumps a row as if another member had saved it. */
    touch(table: string, key: string) {
      const row = tables.get(table)!.get(key)!;
      row.version = (row.version as number) + 1;
    },
    pause() {
      let release!: () => void;
      hold = new Promise((resolve) => (release = resolve));
      return () => {
        hold = null;
        release();
      };
    },
    failWith(result: SaveResult) {
      failNext = result;
    },
  };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

async function loaded(server: ReturnType<typeof fakeServer>, local?: { read(): AppData | null; uploaded(): void }) {
  const book = new CloudBook(server.transport, () => {}, local);
  await book.load();
  return book;
}

describe("rows", () => {
  it("round-trips every section through database rows", () => {
    const { changes } = diffBook(emptyBook(), sample(), {});
    assert.ok(changes.every((change) => change.op === "insert"));
    const { data, versions } = bookFromRows(rowsAfterInserts(changes));
    assert.deepEqual(data, sample());
    assert.equal(versions["budgets:food"], 1);
    assert.equal(versions["net_worth_snapshots:2026-11"], 1);
  });

  it("sends only what changed, with the version it was read at, and deletes last", () => {
    const base = sample();
    const next = structuredClone(base);
    next.transactions[0]!.amount = 20;
    next.categories = next.categories.filter((category) => category.id !== "pay");
    next.goals.push({ id: "g2", name: "Coche", target: 5000, saved: 0, deadline: "2028-01-01", color: "#000" });
    const { changes, versions } = diffBook(base, next, { "transactions:t1": 4, "categories:pay": 2 });
    assert.deepEqual(
      changes.map((change) => [change.table, change.op]),
      [
        ["transactions", "update"],
        ["goals", "insert"],
        ["categories", "delete"],
      ],
    );
    assert.equal(changes[0]?.op === "update" && changes[0].expectedVersion, 4);
    assert.equal(changes[2]?.op === "delete" && changes[2].expectedVersion, 2);
    assert.equal(versions["transactions:t1"], 5);
    assert.equal(versions["goals:g2"], 1);
    assert.equal(versions["categories:pay"], undefined);
  });

  it("ignores field order and the domain's own version field", () => {
    const base = sample();
    const next = structuredClone(base);
    next.transactions[0] = { version: 9, note: "pan", date: "2026-11-02", categoryId: "food", amount: 12.5, id: "t1" };
    assert.deepEqual(diffBook(base, next, {}).changes, []);
  });
});

describe("CloudBook", () => {
  it("shows a change only once the server confirms it", async () => {
    const server = fakeServer(sample());
    const book = await loaded(server);
    const release = server.pause();
    assert.equal(
      book.update((draft) => void (draft.transactions[0]!.amount = 30)),
      true,
    );
    assert.equal(book.snapshot()?.transactions[0]?.amount, 12.5);
    assert.equal(book.state.saving, true);
    release();
    await settle();
    assert.equal(book.snapshot()?.transactions[0]?.amount, 30);
    assert.equal(book.snapshot()?.transactions[0]?.version, 2);
    assert.equal(book.state.saving, false);
  });

  it("chains quick saves on top of each other", async () => {
    const server = fakeServer(sample());
    const book = await loaded(server);
    const release = server.pause();
    book.update((draft) => void (draft.transactions[0]!.amount = 30));
    book.update((draft) => void (draft.transactions[0]!.amount = 40));
    release();
    await settle();
    await settle();
    assert.equal(server.calls.length, 2);
    const second = server.calls[1]!.changes[0]!;
    assert.equal(second.op === "update" && second.expectedVersion, 2);
    assert.equal(book.snapshot()?.transactions[0]?.amount, 40);
    assert.equal(server.tables.get("transactions")!.get("t1")!.version, 3);
  });

  it("keeps the other member's save on a conflict, reports it and reads the book again", async () => {
    const server = fakeServer(sample());
    const book = await loaded(server);
    server.touch("transactions", "t1");
    book.update((draft) => void (draft.transactions[0]!.amount = 99));
    await settle();
    await settle();
    assert.equal(book.state.problem, "conflict");
    assert.equal(book.snapshot()?.transactions[0]?.amount, 12.5);
    assert.equal(book.snapshot()?.transactions[0]?.version, 2);
    // The next save starts from the version just read.
    book.update((draft) => void (draft.transactions[0]!.amount = 15));
    await settle();
    assert.equal(server.tables.get("transactions")!.get("t1")!.amount, 15);
  });

  it("drops saves queued behind one that failed", async () => {
    const server = fakeServer(sample());
    const book = await loaded(server);
    const release = server.pause();
    server.failWith({ ok: false, reason: "unavailable" });
    book.update((draft) => void (draft.goals[0]!.saved = 60));
    book.update((draft) => void (draft.goals[0]!.saved = 70));
    release();
    await settle();
    await settle();
    assert.equal(server.calls.length, 1);
    assert.equal(book.state.problem, "unavailable");
    assert.equal(book.snapshot()?.goals[0]?.saved, 50);
    assert.equal(book.state.saving, false);
  });

  it("refuses changes the recipe rejects, and sends nothing for no change", async () => {
    const server = fakeServer(sample());
    const book = await loaded(server);
    assert.equal(
      book.update(() => false),
      false,
    );
    assert.equal(
      book.update(() => {}),
      true,
    );
    assert.equal(server.calls.length, 0);
  });

  it("uploads what this browser kept for the account into an empty book, once", async () => {
    const server = fakeServer();
    let uploaded = 0;
    const book = await loaded(server, { read: sample, uploaded: () => (uploaded += 1) });
    assert.equal(uploaded, 1);
    assert.equal(server.calls[0]?.requireEmpty, true);
    assert.deepEqual(book.snapshot(), sample());
  });

  it("leaves the browser copy alone when the book already has data", async () => {
    const server = fakeServer(sample());
    let uploaded = 0;
    const local = structuredClone(sample());
    local.goals = [];
    const book = await loaded(server, { read: () => local, uploaded: () => (uploaded += 1) });
    assert.equal(uploaded, 0);
    assert.equal(server.calls.length, 0);
    assert.equal(book.snapshot()?.goals.length, 1);
  });

  it("imports the trial only into an empty book", async () => {
    const own = () => true;
    const empty = await loaded(fakeServer());
    assert.equal(await empty.importDocument(sample(), own), "imported");
    assert.equal(empty.snapshot()?.transactions.length, 1);
    assert.equal(await empty.importDocument(sample(), own), "notEmpty");
    const fresh = await loaded(fakeServer());
    assert.equal(await fresh.importDocument(sample(), () => false), "nothing");
  });

  it("reports a failed first load and recovers on retry", async () => {
    const server = fakeServer(sample());
    let fail = true;
    const transport: CloudTransport = {
      load: () => (fail ? Promise.reject(new Error("offline")) : server.transport.load()),
      save: server.transport.save,
    };
    const book = new CloudBook(transport, () => {});
    await book.load();
    assert.equal(book.state.phase, "error");
    assert.equal(book.snapshot(), null);
    fail = false;
    await book.load();
    assert.equal(book.state.phase, "ready");
    assert.equal(book.snapshot()?.categories.length, 2);
  });

  it("asks for the book it was opened with and keeps the one the server opened", async () => {
    const asked: (string | undefined)[] = [];
    const empty = rowsAfterInserts([]);
    const transport: CloudTransport = {
      load: async (bookId) => {
        asked.push(bookId);
        return { ok: true, bookId: "00000000-0000-0000-0000-0000000000b2", rows: empty };
      },
      save: async () => ({ ok: true }),
    };
    const book = new CloudBook(transport, () => {}, undefined, "00000000-0000-0000-0000-0000000000b1");
    await book.load();
    await book.load();
    assert.deepEqual(asked, ["00000000-0000-0000-0000-0000000000b1", "00000000-0000-0000-0000-0000000000b2"]);
    assert.equal(book.currentBookId, "00000000-0000-0000-0000-0000000000b2");
    assert.equal(book.state.bookId, "00000000-0000-0000-0000-0000000000b2");
  });

  it("sends a change to the book it was made in, even if a read in between opens another", async () => {
    const empty = rowsAfterInserts(diffBook(emptyBook(), sample(), {}).changes);
    let served = "00000000-0000-0000-0000-0000000000b1";
    const savedTo: string[] = [];
    let release!: () => void;
    const hold = new Promise<void>((resolve) => (release = resolve));
    const transport: CloudTransport = {
      load: async () => ({ ok: true, bookId: served, rows: structuredClone(empty) }),
      save: async (bookId) => {
        savedTo.push(bookId);
        await hold;
        return { ok: true };
      },
    };
    const book = new CloudBook(transport, () => {});
    await book.load();
    book.update((draft) => void (draft.transactions[0]!.amount = 30));
    // Removed from the book on another device: the server now opens the other one.
    served = "00000000-0000-0000-0000-0000000000b2";
    await book.load();
    release();
    await settle();
    assert.deepEqual(savedTo, ["00000000-0000-0000-0000-0000000000b1"]);
    assert.equal(book.currentBookId, "00000000-0000-0000-0000-0000000000b1");
  });

  it("a closed book refuses changes and reads nothing", async () => {
    const server = fakeServer(sample());
    const book = await loaded(server);
    book.close();
    assert.equal(
      book.update((draft) => void (draft.transactions[0]!.amount = 30)),
      false,
    );
    assert.equal(server.calls.length, 0);
  });

  it("the next book reads only after the previous one's saves are answered", async () => {
    const server = fakeServer(sample());
    const previous = await loaded(server);
    const release = server.pause();
    previous.update((draft) => void (draft.transactions[0]!.amount = 30));
    previous.close();
    let reads = 0;
    const transport: CloudTransport = { load: (id) => (reads++, server.transport.load(id)), save: server.transport.save };
    const next = new CloudBook(transport, () => {}, undefined, "00000000-0000-0000-0000-000000000001", previous.settled());
    const loading = next.load();
    await settle();
    assert.equal(reads, 0);
    release();
    await loading;
    assert.equal(reads, 1);
    assert.equal(next.snapshot()?.transactions[0]?.amount, 30);
  });

  it("round-trips the origin of a copied movement", () => {
    const book = sample();
    book.transactions[0]!.origin = { bookId: "00000000-0000-0000-0000-0000000000a1", bookName: "Casa", transactionId: "x1", share: 50 };
    const { data } = bookFromRows(rowsAfterInserts(diffBook(emptyBook(), book, {}).changes));
    assert.deepEqual(data.transactions[0], book.transactions[0]);
  });
});
