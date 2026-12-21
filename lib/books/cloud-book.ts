// Type-only imports: `node --test` loads this file without a bundler to resolve extensionless paths.
import type {
  Account,
  AppData,
  Category,
  Goal,
  Instrument,
  InvestmentTransaction,
  NetWorthSnapshot,
  RecurringItem,
  Transaction,
  TransactionOrigin,
} from "@/lib/domain/types";

/**
 * A signed-in book stored as rows in Supabase.
 *
 * The screens still work on one `AppData` in memory. This module translates it to rows and back,
 * works out which rows an action changed, and sends only those, each with the version it was read at.
 * The screen shows a change once the server has confirmed it.
 */

// ---------------------------------------------------------------------------------------------
// Rows
// ---------------------------------------------------------------------------------------------

export const BOOK_TABLES = [
  "categories",
  "transactions",
  "budgets",
  "goals",
  "recurring_items",
  "net_worth_accounts",
  "net_worth_snapshots",
  "instruments",
  "investment_operations",
] as const;

export type BookTable = (typeof BOOK_TABLES)[number];

/** A row as the database stores it, without `book_id` and the audit columns. */
export type Row = Record<string, unknown>;

/** Rows as read from the database, each with its `version`. */
export type BookRows = Record<BookTable, Row[]>;

/** Version of each stored row, by `table:key`. */
export type Versions = Record<string, number>;

export type Change =
  | { table: BookTable; op: "insert"; row: Row }
  | { table: BookTable; op: "update"; key: string; expectedVersion: number; row: Row }
  | { table: BookTable; op: "delete"; key: string; expectedVersion: number };

export const keyColumn = (table: BookTable): string =>
  table === "budgets" ? "category_id" : table === "net_worth_snapshots" ? "month" : "id";

const num = (value: unknown): number => (typeof value === "number" ? value : Number(value));
const str = (value: unknown): string => (typeof value === "string" ? value : String(value ?? ""));
/** `date` columns arrive as `YYYY-MM-DD`; keep only that in case a driver adds a time. */
const day = (value: unknown): string => str(value).slice(0, 10);

function rowsOf(data: AppData, table: BookTable): Row[] {
  switch (table) {
    case "categories":
      return data.categories.map((c) => ({ id: c.id, name: c.name, color: c.color, type: c.type }));
    case "transactions":
      return data.transactions.map((t) => ({ id: t.id, amount: t.amount, category_id: t.categoryId, date: t.date, note: t.note, origin: t.origin ?? null }));
    case "budgets":
      return Object.entries(data.budgets).map(([categoryId, limit]) => ({ category_id: categoryId, limit_amount: limit }));
    case "goals":
      return data.goals.map((g) => ({ id: g.id, name: g.name, target: g.target, saved: g.saved, deadline: g.deadline, color: g.color }));
    case "recurring_items":
      return data.recurring.map((r) => ({
        id: r.id,
        name: r.name,
        amount: r.amount,
        category_id: r.categoryId,
        frequency: r.frequency,
        next_date: r.nextDate,
        due_day: r.dueDay ?? null,
      }));
    case "net_worth_accounts":
      return data.accounts.map((a) => ({ id: a.id, name: a.name, kind: a.kind, balance: a.balance }));
    case "net_worth_snapshots":
      return data.netWorthHistory.map((s) => ({ month: s.month, assets: s.assets, liabilities: s.liabilities }));
    case "instruments":
      return data.instruments.map((i) => ({
        id: i.id,
        ticker: i.ticker,
        name: i.name,
        alias: i.alias ?? null,
        currency: i.currency,
        color: i.color,
        price: i.price ?? null,
      }));
    case "investment_operations":
      return data.investmentTransactions.map((op) => {
        const common = { id: op.id, instrument_id: op.instrumentId, type: op.type, date: op.date, eur_rate: op.eurRate, fee: op.fee, note: op.note, eur: op.eur };
        return op.type === "dividend"
          ? { ...common, quantity: null, unit_price: null, gross: op.gross, withholding_origin: op.withholdingOrigin }
          : { ...common, quantity: op.quantity, unit_price: op.unitPrice, gross: null, withholding_origin: null };
      });
  }
}

export function emptyBook(): AppData {
  return {
    version: 2,
    categories: [],
    transactions: [],
    budgets: {},
    goals: [],
    recurring: [],
    accounts: [],
    netWorthHistory: [],
    instruments: [],
    investmentTransactions: [],
  };
}

const versionKey = (table: BookTable, key: string) => `${table}:${key}`;

/** The `origin` column of a copied movement. Missing before migration 20261221100000. */
function originOf(value: unknown): TransactionOrigin | null {
  if (!value || typeof value !== "object") return null;
  const origin = value as Record<string, unknown>;
  if (typeof origin.bookId !== "string" || typeof origin.transactionId !== "string") return null;
  return { bookId: origin.bookId, bookName: str(origin.bookName), transactionId: origin.transactionId, share: num(origin.share) };
}

/** Builds the in-memory book from database rows. Rows that do not fit the domain are left out. */
export function bookFromRows(rows: BookRows): { data: AppData; versions: Versions } {
  const data = emptyBook();
  const versions: Versions = {};
  const version = (table: BookTable, row: Row) => {
    const v = Math.max(1, Math.trunc(num(row.version)) || 1);
    versions[versionKey(table, str(row[keyColumn(table)]))] = v;
    return v;
  };

  data.categories = rows.categories.map((row): Category => {
    version("categories", row);
    return { id: str(row.id), name: str(row.name), color: str(row.color), type: row.type === "income" ? "income" : "expense" };
  });
  data.transactions = rows.transactions.map((row): Transaction => {
    const transaction: Transaction = {
      id: str(row.id),
      amount: num(row.amount),
      categoryId: str(row.category_id),
      date: day(row.date),
      note: str(row.note),
      version: version("transactions", row),
    };
    const origin = originOf(row.origin);
    if (origin) transaction.origin = origin;
    return transaction;
  });
  for (const row of rows.budgets) {
    version("budgets", row);
    data.budgets[str(row.category_id)] = num(row.limit_amount);
  }
  data.goals = rows.goals.map((row): Goal => {
    version("goals", row);
    return { id: str(row.id), name: str(row.name), target: num(row.target), saved: num(row.saved), deadline: day(row.deadline), color: str(row.color) };
  });
  data.recurring = rows.recurring_items.map((row): RecurringItem => {
    version("recurring_items", row);
    const frequency = row.frequency === "weekly" || row.frequency === "yearly" ? row.frequency : "monthly";
    const item: RecurringItem = {
      id: str(row.id),
      name: str(row.name),
      amount: num(row.amount),
      categoryId: str(row.category_id),
      frequency,
      nextDate: day(row.next_date),
    };
    if (row.due_day !== null && row.due_day !== undefined) item.dueDay = num(row.due_day);
    return item;
  });
  data.accounts = rows.net_worth_accounts.map((row): Account => {
    version("net_worth_accounts", row);
    return { id: str(row.id), name: str(row.name), kind: row.kind === "liability" ? "liability" : "asset", balance: num(row.balance) };
  });
  data.netWorthHistory = rows.net_worth_snapshots
    .map((row): NetWorthSnapshot => {
      version("net_worth_snapshots", row);
      return { month: str(row.month), assets: num(row.assets), liabilities: num(row.liabilities) };
    })
    .sort((a, b) => (a.month < b.month ? -1 : a.month > b.month ? 1 : 0));
  data.instruments = rows.instruments.map((row): Instrument => {
    const instrument: Instrument = {
      id: str(row.id),
      ticker: str(row.ticker),
      name: str(row.name),
      currency: str(row.currency),
      color: str(row.color),
      version: version("instruments", row),
    };
    if (typeof row.alias === "string" && row.alias) instrument.alias = row.alias;
    const price = row.price as { value?: unknown; eurRate?: unknown; date?: unknown } | null | undefined;
    if (price && typeof price === "object") instrument.price = { value: num(price.value), eurRate: num(price.eurRate), date: day(price.date) };
    return instrument;
  });
  data.investmentTransactions = rows.investment_operations.map((row): InvestmentTransaction => {
    const fee = row.fee as { amount?: unknown; currency?: unknown } | null;
    const eur = (row.eur ?? {}) as Record<string, unknown>;
    const common = {
      id: str(row.id),
      instrumentId: str(row.instrument_id),
      date: day(row.date),
      eurRate: num(row.eur_rate),
      fee: { amount: num(fee?.amount ?? 0), currency: str(fee?.currency ?? "EUR") },
      note: str(row.note),
      version: version("investment_operations", row),
    };
    if (row.type === "dividend") {
      return {
        ...common,
        type: "dividend",
        gross: num(row.gross),
        withholdingOrigin: num(row.withholding_origin),
        eur: { gross: num(eur.gross), withholdingOrigin: num(eur.withholdingOrigin), withholdingSpain: num(eur.withholdingSpain), fee: num(eur.fee) },
      };
    }
    return {
      ...common,
      type: row.type === "sell" ? "sell" : "buy",
      quantity: num(row.quantity),
      unitPrice: num(row.unit_price),
      eur: { gross: num(eur.gross), fee: num(eur.fee) },
    };
  });
  return { data, versions };
}

/** JSON with sorted keys, so two rows compare equal whatever order their fields were set in. */
function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(",")}]`;
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stable(v)}`).join(",")}}`;
  }
  return JSON.stringify(value ?? null);
}

/**
 * The row changes that turn `base` into `next`. Each update and delete carries the version
 * `base` was read at. Also returns the versions the server will hold once it applies them.
 * Inserts and updates come first, in table order; deletes come last.
 */
export function diffBook(base: AppData, next: AppData, versions: Versions): { changes: Change[]; versions: Versions } {
  const writes: Change[] = [];
  const deletes: Change[] = [];
  const after: Versions = { ...versions };

  for (const table of BOOK_TABLES) {
    const keyOf = (row: Row) => str(row[keyColumn(table)]);
    const before = new Map(rowsOf(base, table).map((row) => [keyOf(row), row]));
    const seen = new Set<string>();
    for (const row of rowsOf(next, table)) {
      const key = keyOf(row);
      if (seen.has(key)) continue;
      seen.add(key);
      const old = before.get(key);
      const vKey = versionKey(table, key);
      if (!old) {
        writes.push({ table, op: "insert", row });
        after[vKey] = 1;
      } else if (stable(old) !== stable(row)) {
        const expectedVersion = versions[vKey] ?? 1;
        writes.push({ table, op: "update", key, expectedVersion, row });
        after[vKey] = expectedVersion + 1;
      }
    }
    for (const key of before.keys()) {
      if (seen.has(key)) continue;
      const vKey = versionKey(table, key);
      deletes.push({ table, op: "delete", key, expectedVersion: versions[vKey] ?? 1 });
      delete after[vKey];
    }
  }
  return { changes: [...writes, ...deletes.reverse()], versions: after };
}

/** Copies the stored versions onto the domain items that carry one, so their own conflict checks agree with the server. */
function stampVersions(data: AppData, versions: Versions): void {
  for (const t of data.transactions) t.version = versions[versionKey("transactions", t.id)] ?? 1;
  for (const i of data.instruments) i.version = versions[versionKey("instruments", i.id)] ?? 1;
  for (const op of data.investmentTransactions) op.version = versions[versionKey("investment_operations", op.id)] ?? 1;
}

export function isEmptyBook(data: AppData): boolean {
  return BOOK_TABLES.every((table) => table === "net_worth_snapshots" || rowsOf(data, table).length === 0);
}

// ---------------------------------------------------------------------------------------------
// Sync
// ---------------------------------------------------------------------------------------------

/** Error codes of the accounts spec, section "Funciones". */
export type CloudProblem = "conflict" | "notFound" | "forbidden" | "invalid" | "notEmpty" | "full" | "needsSession" | "unavailable";

export type LoadResult = { ok: true; bookId: string; rows: BookRows } | { ok: false; reason: CloudProblem };
export type SaveResult = { ok: true } | { ok: false; reason: CloudProblem };
/** The categories and movement rows of a book that is not open, to copy from it. */
export type MovementsResult = { ok: true; categories: Row[]; transactions: Row[] } | { ok: false; reason: CloudProblem };

/** Reads the rows of `readBookMovements` into domain items. */
export function movementsFromRows(categories: Row[], transactions: Row[]): Pick<AppData, "categories" | "transactions"> {
  const rows = Object.fromEntries(BOOK_TABLES.map((table) => [table, [] as Row[]])) as BookRows;
  rows.categories = categories;
  rows.transactions = transactions;
  const { data } = bookFromRows(rows);
  return { categories: data.categories, transactions: data.transactions };
}

export interface CloudTransport {
  /** Opens `bookId` when the account is still a member of it, otherwise the book the server picks. */
  load(bookId?: string): Promise<LoadResult>;
  save(bookId: string, changes: Change[], requireEmpty: boolean): Promise<SaveResult>;
}

/** What this browser kept for the account before the account was stored on the server. */
export interface LocalAccountDocument {
  read(): AppData | null;
  /** Called once the server holds a copy. */
  uploaded(): void;
}

export interface CloudState {
  phase: "idle" | "loading" | "ready" | "error";
  /** At least one confirmed save is still on its way. */
  saving: boolean;
  /** The last thing that went wrong, for the person to see. `problemId` changes each time. */
  problem: CloudProblem | null;
  problemId: number;
  /** The book on screen. Empty until the first read. */
  bookId: string;
}

export type CloudImportResult = "imported" | "notEmpty" | "nothing" | "failed";

export class CloudBook {
  /** What the server has confirmed. This is what the screens show. */
  private confirmed: AppData | null = null;
  private confirmedVersions: Versions = {};
  /** The confirmed book plus every change still on its way. New changes build on it. */
  private head: AppData | null = null;
  private headVersions: Versions = {};
  private bookId = "";
  private queue: Promise<void> = Promise.resolve();
  private pending = 0;
  /** Bumped when a save fails, so changes queued after it are dropped instead of sent. */
  private generation = 0;
  private loading: Promise<void> | null = null;
  private lastLoad = 0;
  /** Set when another book replaces this one on screen: it takes no more changes and reads nothing. */
  private closed = false;
  state: CloudState = { phase: "idle", saving: false, problem: null, problemId: 0, bookId: "" };

  private readonly transport: CloudTransport;
  private readonly onChange: () => void;
  private readonly local?: LocalAccountDocument;
  /** The first read waits for this, so the saves of the book on screen before finish first. */
  private readonly after: Promise<unknown>;

  constructor(transport: CloudTransport, onChange: () => void, local?: LocalAccountDocument, bookId = "", after: Promise<unknown> = Promise.resolve()) {
    this.transport = transport;
    this.onChange = onChange;
    this.local = local;
    this.bookId = bookId;
    this.after = after;
  }

  /**
   * Another book is replacing this one on screen. Changes already queued still go to this book;
   * new ones are refused, and nothing is read again.
   */
  close(): void {
    this.closed = true;
  }

  /** The book on screen, or the one asked for until it loads. Empty before the first read. */
  get currentBookId(): string {
    return this.bookId;
  }

  /** Resolves once every save already queued has been answered. */
  settled(): Promise<void> {
    return this.queue;
  }

  /** The book the screens show, or `null` until it has loaded. */
  snapshot(): AppData | null {
    if (this.state.phase === "idle") {
      // Called while React renders: start the read after this render instead of notifying during it.
      this.state = { ...this.state, phase: "loading" };
      queueMicrotask(() => void this.load());
    }
    return this.confirmed;
  }

  private setState(patch: Partial<CloudState>): void {
    this.state = { ...this.state, ...patch };
    this.onChange();
  }

  private report(problem: CloudProblem): void {
    this.setState({ problem, problemId: this.state.problemId + 1 });
  }

  private accept(data: AppData, versions: Versions): void {
    stampVersions(data, versions);
    this.confirmed = data;
    this.confirmedVersions = versions;
    if (this.pending === 0) {
      this.head = data;
      this.headVersions = versions;
    }
  }

  /** Reads the whole book. Keeps what is on screen if it fails. */
  load(): Promise<void> {
    if (this.loading) return this.loading;
    const hadData = this.confirmed !== null;
    if (!hadData) this.setState({ phase: "loading" });
    this.loading = (async () => {
      try {
        await this.after.catch(() => undefined);
        if (this.closed) return;
        const result: LoadResult = await this.transport.load(this.bookId || undefined).catch(() => ({ ok: false, reason: "unavailable" }) as const);
        if (this.closed) return;
        if (!result.ok) {
          if (hadData) this.report(result.reason);
          else this.setState({ phase: "error", problem: result.reason, problemId: this.state.problemId + 1 });
          return;
        }
        const { data, versions } = bookFromRows(result.rows);
        // A save that started after this read began would be overwritten by older rows. Leave the book
        // id alone too: the server may have opened another book, and the queued changes belong to this one.
        if (this.pending > 0) return;
        this.bookId = result.bookId;
        if (await this.uploadLocalDocument(data)) return;
        this.accept(data, versions);
        this.lastLoad = Date.now();
        this.setState({ phase: "ready", bookId: this.bookId });
      } finally {
        this.loading = null;
      }
    })();
    return this.loading;
  }

  /** Reloads when the tab comes back, unless a save is on its way or the last read is recent. */
  refresh(minAgeMs = 30_000): void {
    if (this.state.phase !== "ready" || this.pending > 0 || Date.now() - this.lastLoad < minAgeMs) return;
    void this.load();
  }

  /** Moves what this browser kept for the account into an empty book, once. True when it reloaded. */
  private async uploadLocalDocument(serverBook: AppData): Promise<boolean> {
    if (!this.local || !isEmptyBook(serverBook)) return false;
    const document = this.local.read();
    if (!document || isEmptyBook(document)) return false;
    const { changes } = diffBook(emptyBook(), document, {});
    const saved: SaveResult = await this.transport.save(this.bookId, changes, true).catch(() => ({ ok: false, reason: "unavailable" }) as const);
    if (!saved.ok && saved.reason !== "notEmpty") return false;
    if (saved.ok) this.local.uploaded();
    this.loading = null;
    await this.load();
    return true;
  }

  /**
   * Runs `recipe` on a copy of the book and sends the rows it changed.
   * Returns false when the recipe refused the change or the book is not loaded.
   * The screen updates when the server confirms; on any failure the book is read again.
   */
  update(recipe: (draft: AppData) => boolean | void): boolean {
    if (this.closed || !this.head || this.state.phase !== "ready") return false;
    const draft = structuredClone(this.head);
    if (recipe(draft) === false) return false;
    const { changes, versions } = diffBook(this.head, draft, this.headVersions);
    if (changes.length === 0) return true;
    stampVersions(draft, versions);
    this.head = draft;
    this.headVersions = versions;
    this.enqueue(changes, draft, versions);
    return true;
  }

  private enqueue(changes: Change[], data: AppData, versions: Versions): void {
    const generation = this.generation;
    // The book these changes were made on, whatever is read in the meantime.
    const bookId = this.bookId;
    this.pending += 1;
    if (!this.state.saving) this.setState({ saving: true });
    this.queue = this.queue.then(async () => {
      try {
        if (generation !== this.generation) return;
        const result = await this.transport.save(bookId, changes, false);
        if (generation !== this.generation) return;
        if (result.ok) {
          this.pending -= 1;
          this.accept(data, versions);
          this.lastLoad = Date.now();
          this.onChange();
          return;
        }
        this.generation += 1;
        this.report(result.reason);
      } catch {
        this.generation += 1;
        this.report("unavailable");
      } finally {
        if (generation !== this.generation || this.pending === 0) this.settle();
      }
    });
  }

  /** After a failure: drop the changes still queued and show the server's book again. */
  private settle(): void {
    const failed = this.pending > 0;
    this.pending = 0;
    this.head = this.confirmed;
    this.headVersions = this.confirmedVersions;
    this.setState({ saving: false });
    if (failed) void this.load();
  }

  /** Copies a whole document into this book, only while the book is empty. */
  async importDocument(document: AppData | null, hasOwnData: (document: AppData) => boolean): Promise<CloudImportResult> {
    if (this.closed || !this.confirmed || this.pending > 0) return "failed";
    if (!isEmptyBook(this.confirmed)) return "notEmpty";
    if (!document || !hasOwnData(document)) return "nothing";
    const { changes } = diffBook(emptyBook(), document, {});
    this.setState({ saving: true });
    try {
      const result = await this.transport.save(this.bookId, changes, true);
      if (!result.ok) {
        if (result.reason === "notEmpty") return "notEmpty";
        this.report(result.reason);
        return "failed";
      }
      await this.load();
      return "imported";
    } catch {
      this.report("unavailable");
      return "failed";
    } finally {
      this.setState({ saving: false });
    }
  }
}
