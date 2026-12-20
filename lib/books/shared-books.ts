// Type-only imports: `node --test` loads this file without a bundler to resolve extensionless paths.
import type { CloudProblem } from "./cloud-book";

/**
 * The person's books and who shares them. Up to two books per account (spec section 3); the
 * database enforces every rule, and these types are what the screens get back.
 */

export const MAX_BOOKS = 2;
export const MAX_BOOK_NAME = 80;

export interface BookSummary {
  id: string;
  name: string;
  /** Only the creator invites, renames, removes people and deletes the book. */
  isCreator: boolean;
  /** People in the book, the creator included. */
  members: number;
}

/** An invitation addressed to the signed-in email. */
export interface InviteForMe {
  id: string;
  bookName: string;
  invitedBy: string;
  expiresAt: string;
}

export interface BookMember {
  userId: string;
  name: string;
  email: string;
  isCreator: boolean;
  isMe: boolean;
}

/** An invitation the creator sent and nobody has answered yet. */
export interface PendingInvite {
  id: string;
  email: string;
  expiresAt: string;
  /** False when the address is not in ALLOWED_GOOGLE_EMAILS: that person cannot sign in to accept. */
  canSignIn: boolean;
}

export interface BookPeople {
  members: BookMember[];
  /** Empty unless the person created the book. */
  invites: PendingInvite[];
}

/** `member`: that email is already in the book. */
export type BooksProblem = CloudProblem | "member";

export type BooksResult<T> = { ok: true; value: T } | { ok: false; reason: BooksProblem };

/** Whether the account may create or join another book. */
export const hasFreeSlot = (books: readonly BookSummary[]): boolean => books.length < MAX_BOOKS;

/** What the form accepts as a book name: trimmed, 1 to 80 characters. Null when it is not one. */
export function bookName(raw: string): string | null {
  const name = raw.trim();
  return name.length > 0 && name.length <= MAX_BOOK_NAME ? name : null;
}

/** A loose email check for the invite form; the database checks again. Lower case, trimmed. */
export function inviteEmail(raw: string): string | null {
  const email = raw.trim().toLowerCase();
  return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) && email.length <= 254 ? email : null;
}

const text = (value: unknown): string => (typeof value === "string" ? value : "");

/** Reads the `my_books` answer, skipping anything that is not a book. */
export function parseBooks(value: unknown): BookSummary[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const row = item as Record<string, unknown>;
    if (!text(row.id)) return [];
    return [{ id: text(row.id), name: text(row.name), isCreator: row.isCreator === true, members: Number(row.members) || 1 }];
  });
}

export function parseInvites(value: unknown): InviteForMe[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const row = item as Record<string, unknown>;
    if (!text(row.id)) return [];
    return [{ id: text(row.id), bookName: text(row.bookName), invitedBy: text(row.invitedBy), expiresAt: text(row.expiresAt) }];
  });
}

export function parsePeople(value: unknown): BookPeople {
  const record = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  const list = (items: unknown): Record<string, unknown>[] =>
    Array.isArray(items) ? items.filter((item): item is Record<string, unknown> => !!item && typeof item === "object") : [];
  return {
    members: list(record.members)
      .filter((row) => text(row.userId))
      .map((row) => ({
        userId: text(row.userId),
        name: text(row.name) || text(row.email),
        email: text(row.email),
        isCreator: row.isCreator === true,
        isMe: row.isMe === true,
      })),
    invites: list(record.invites)
      .filter((row) => text(row.id))
      .map((row) => ({ id: text(row.id), email: text(row.email), expiresAt: text(row.expiresAt), canSignIn: row.canSignIn !== false })),
  };
}
