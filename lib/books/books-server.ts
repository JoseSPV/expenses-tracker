"use server";

import { isAllowedEmail } from "@/lib/session/allowlist";
import { problemOf, signedInClient, UUID } from "./server-session";
import {
  bookName,
  inviteEmail,
  parseBooks,
  parseInvites,
  parsePeople,
  type BookPeople,
  type BookSummary,
  type BooksProblem,
  type BooksResult,
  type InviteForMe,
} from "./shared-books";

/**
 * Switching and sharing books. Each function is one call to a database function, made as the
 * signed-in person; the database applies the rules (creator only, two books, email must match).
 */

type RpcError = { message?: string; code?: string } | null;

function failed(error: RpcError): { ok: false; reason: BooksProblem } {
  return { ok: false, reason: error?.message === "member" ? "member" : problemOf(error) };
}

async function call<T>(fn: string, args: Record<string, unknown>, read: (data: unknown) => T): Promise<BooksResult<T>> {
  try {
    const supabase = await signedInClient();
    if (!supabase) return { ok: false, reason: "needsSession" };
    const { data, error } = await supabase.rpc(fn, args);
    return error ? failed(error) : { ok: true, value: read(data) };
  } catch {
    return { ok: false, reason: "unavailable" };
  }
}

const isId = (value: unknown): value is string => typeof value === "string" && UUID.test(value);
const invalid = { ok: false, reason: "invalid" } as const;
const nothing = (): null => null;
const id = (data: unknown): string => (typeof data === "string" ? data : "");

export async function listMyBooks(): Promise<BooksResult<BookSummary[]>> {
  return call("my_books", {}, parseBooks);
}

export async function listMyInvites(): Promise<BooksResult<InviteForMe[]>> {
  return call("my_invites", {}, parseInvites);
}

/** Returns the new book's id. `full` when the account already has two. */
export async function createBook(name: string): Promise<BooksResult<string>> {
  const clean = typeof name === "string" ? bookName(name) : null;
  return clean ? call("create_book", { p_name: clean }, id) : invalid;
}

export async function renameBook(bookId: string, name: string): Promise<BooksResult<null>> {
  const clean = typeof name === "string" ? bookName(name) : null;
  return clean && isId(bookId) ? call("rename_book", { p_book_id: bookId, p_name: clean }, nothing) : invalid;
}

export async function deleteBook(bookId: string): Promise<BooksResult<null>> {
  return isId(bookId) ? call("delete_book", { p_book_id: bookId }, nothing) : invalid;
}

export async function leaveBook(bookId: string): Promise<BooksResult<null>> {
  return isId(bookId) ? call("leave_book", { p_book_id: bookId }, nothing) : invalid;
}

/** Pending invitations also say whether that address may sign in, so the creator can fix the list. */
export async function listBookPeople(bookId: string): Promise<BooksResult<BookPeople>> {
  if (!isId(bookId)) return invalid;
  const allowed = process.env.ALLOWED_GOOGLE_EMAILS;
  return call("book_people", { p_book_id: bookId }, (data) => {
    const people = parsePeople(data);
    return { ...people, invites: people.invites.map((invite) => ({ ...invite, canSignIn: isAllowedEmail(invite.email, allowed) })) };
  });
}

export async function inviteToBook(bookId: string, email: string): Promise<BooksResult<string>> {
  const clean = typeof email === "string" ? inviteEmail(email) : null;
  return clean && isId(bookId) ? call("invite_to_book", { p_book_id: bookId, p_email: clean }, id) : invalid;
}

export async function cancelInvite(inviteId: string): Promise<BooksResult<null>> {
  return isId(inviteId) ? call("cancel_invite", { p_invite_id: inviteId }, nothing) : invalid;
}

/** Accepting returns the book's id; declining returns an empty string. */
export async function respondToInvite(inviteId: string, accept: boolean): Promise<BooksResult<string>> {
  return isId(inviteId) ? call("respond_to_invite", { p_invite_id: inviteId, p_accept: accept === true }, id) : invalid;
}

export async function removeMember(bookId: string, userId: string): Promise<BooksResult<null>> {
  return isId(bookId) && isId(userId) ? call("remove_member", { p_book_id: bookId, p_user_id: userId }, nothing) : invalid;
}
