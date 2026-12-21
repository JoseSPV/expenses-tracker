// Type-only imports: `node --test` loads this file without a bundler to resolve extensionless paths.
import type { AppData, Category, ISODate, Transaction } from "@/lib/domain/types";

/**
 * Copying movements from another book into the open one, at a share of their amount.
 *
 * A shared book holds the household's movements at full amount. To see everything one person
 * pays, they copy those movements into their own book at the share they pay, for example 50 %.
 * Each copy remembers the book and movement it came from, so copying again skips what is
 * already there, and the screens can label it.
 */

/** The movements and categories of the book copied from. */
export interface CopySource {
  bookId: string;
  bookName: string;
  categories: Category[];
  transactions: Transaction[];
}

export interface CopyOptions {
  /** Percent of each amount that goes into the copy, more than 0 and at most 100. */
  share: number;
  /** Inclusive dates, `YYYY-MM-DD`. */
  from: ISODate;
  to: ISODate;
  /** Expenses are always copied. Income only when this is set. */
  includeIncome: boolean;
}

export interface CopyResult {
  /** Movements added to the open book. */
  copied: number;
  /** Their total amount once the share is applied, income and expenses alike. */
  amount: number;
  /** Movements in the period that already have a copy here. */
  alreadyCopied: number;
  /** Categories created in the open book because it had none with that name and type. */
  newCategories: number;
}

const round = (value: number): number => Math.round(value * 100) / 100;
const nameKey = (value: string): string => value.trim().toLowerCase();

/** A share the copy accepts, rounded to two decimals, or null. */
export function cleanShare(value: number): number | null {
  if (!Number.isFinite(value)) return null;
  const share = round(value);
  return share > 0 && share <= 100 ? share : null;
}

/**
 * Adds to `target` a copy of every movement of `source` in the period, at `options.share` percent.
 * Skips movements already copied into `target`, and movements that `target` copied into `source`
 * (copying them back would count them twice). Categories are matched by name and type; a missing
 * one is created. Mutates `target`; run it on a copy to preview.
 */
export function copyMovements(target: AppData, targetBookId: string, source: CopySource, options: CopyOptions, newId: () => string): CopyResult {
  const result: CopyResult = { copied: 0, amount: 0, alreadyCopied: 0, newCategories: 0 };
  const share = cleanShare(options.share);
  if (share === null || !source.bookId || source.bookId === targetBookId) return result;

  const copied = new Set(
    target.transactions.filter((t) => t.origin?.bookId === source.bookId).map((t) => t.origin!.transactionId),
  );
  const sourceCategories = new Map(source.categories.map((c) => [c.id, c]));
  const targetCategory = new Map<string, string>();
  const categoryFor = (category: Category): string => {
    const key = `${category.type}:${nameKey(category.name)}`;
    const known = targetCategory.get(key);
    if (known) return known;
    let match = target.categories.find((c) => c.type === category.type && nameKey(c.name) === nameKey(category.name));
    if (!match) {
      match = { id: newId(), name: category.name.trim(), color: category.color, type: category.type };
      target.categories.push(match);
      result.newCategories += 1;
    }
    targetCategory.set(key, match.id);
    return match.id;
  };

  const inPeriod = source.transactions
    .filter((t) => t.date >= options.from && t.date <= options.to)
    .sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
  for (const movement of inPeriod) {
    if (movement.origin?.bookId === targetBookId) continue;
    const category = sourceCategories.get(movement.categoryId);
    if (!category) continue;
    if (category.type === "income" && !options.includeIncome) continue;
    if (copied.has(movement.id)) {
      result.alreadyCopied += 1;
      continue;
    }
    const amount = round((movement.amount * share) / 100);
    if (amount <= 0) continue;
    target.transactions.push({
      id: newId(),
      amount,
      categoryId: categoryFor(category),
      date: movement.date,
      note: movement.note,
      version: 1,
      origin: { bookId: source.bookId, bookName: source.bookName, transactionId: movement.id, share },
    });
    copied.add(movement.id);
    result.copied += 1;
    result.amount = round(result.amount + amount);
  }
  return result;
}
