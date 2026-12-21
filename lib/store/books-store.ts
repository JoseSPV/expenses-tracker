"use client";

import { useEffect, useSyncExternalStore } from "react";
import * as server from "@/lib/books/books-server";
import { movementsFromRows, type CloudProblem } from "@/lib/books/cloud-book";
import { readBookMovements } from "@/lib/books/cloud-server";
import type { CopySource } from "@/lib/books/copy-movements";
import type { BooksResult, BookSummary, InviteForMe } from "@/lib/books/shared-books";
import { getCloudState, openCloudBook } from "./app-store";
import { useCloudState } from "./use-cloud-state";

/**
 * The signed-in person's books and the invitations addressed to them. Read when the shell
 * mounts with a session, again after every change here, and when the open book changes.
 */
export interface BooksState {
  phase: "idle" | "loading" | "ready" | "error";
  books: BookSummary[];
  invites: InviteForMe[];
}

const IDLE: BooksState = { phase: "idle", books: [], invites: [] };
let state: BooksState = IDLE;
let reading: Promise<void> | null = null;
const listeners = new Set<() => void>();

function set(next: BooksState): void {
  state = next;
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Reads the list again. Keeps what is on screen if it fails. */
export function refreshBooks(): Promise<void> {
  if (reading) return reading;
  if (state.phase !== "ready") set({ ...state, phase: "loading" });
  reading = (async () => {
    try {
      const [books, invites] = await Promise.all([
        server.listMyBooks().catch(() => ({ ok: false, reason: "unavailable" }) as const),
        server.listMyInvites().catch(() => ({ ok: false, reason: "unavailable" }) as const),
      ]);
      if (!books.ok) {
        set({ ...state, phase: state.phase === "ready" ? "ready" : "error" });
        return;
      }
      set({ phase: "ready", books: books.value, invites: invites.ok ? invites.value : state.invites });
    } finally {
      reading = null;
    }
  })();
  return reading;
}

/** Signing out forgets the list. */
export function forgetBooks(): void {
  if (state !== IDLE) set(IDLE);
}

/** The id of the book on screen, empty until it loads. */
export const openBookId = (): string => getCloudState()?.bookId ?? "";

/** Runs one change, then reads the list again; `reopen` also reopens the book on screen. */
async function change<T>(run: () => Promise<BooksResult<T>>, reopen?: (value: T) => string | undefined | false): Promise<BooksResult<T>> {
  const result = await run().catch(() => ({ ok: false, reason: "unavailable" }) as const);
  if (result.ok && reopen) {
    const target = reopen(result.value);
    if (target !== false) await openCloudBook(target || undefined);
  }
  await refreshBooks();
  return result;
}

export const switchBook = async (bookId: string): Promise<void> => {
  await openCloudBook(bookId);
  await refreshBooks();
};

export const createBook = (name: string) => change(() => server.createBook(name), (id) => id);
export const renameBook = (bookId: string, name: string) => change(() => server.renameBook(bookId, name));
/** After deleting or leaving the open book, the server opens the other one. */
export const deleteBook = (bookId: string) => change(() => server.deleteBook(bookId), () => (bookId === openBookId() ? undefined : false));
export const leaveBook = (bookId: string) => change(() => server.leaveBook(bookId), () => (bookId === openBookId() ? undefined : false));
export const respondToInvite = (inviteId: string, accept: boolean) =>
  change(() => server.respondToInvite(inviteId, accept), (bookId) => (accept && bookId ? bookId : false));
export const inviteToBook = (bookId: string, email: string) => change(() => server.inviteToBook(bookId, email));
export const cancelInvite = (inviteId: string) => change(() => server.cancelInvite(inviteId));
export const removeMember = (bookId: string, userId: string) => change(() => server.removeMember(bookId, userId));
export const listBookPeople = server.listBookPeople;

/** Another of the account's books, read without opening it, to copy its movements into the open one. */
export async function readBookToCopy(bookId: string, bookName: string): Promise<{ ok: true; source: CopySource } | { ok: false; reason: CloudProblem }> {
  const result = await readBookMovements(bookId).catch(() => ({ ok: false, reason: "unavailable" }) as const);
  if (!result.ok) return result;
  return { ok: true, source: { bookId, bookName, ...movementsFromRows(result.categories, result.transactions) } };
}

/** The list, read on first use while signed in. Without a session it stays empty. */
export function useBooks(signedIn: boolean): BooksState & { openBookId: string } {
  const current = useSyncExternalStore(subscribe, () => state, () => IDLE);
  const cloud = useCloudState();
  const bookId = cloud?.bookId ?? "";

  useEffect(() => {
    if (!signedIn) {
      forgetBooks();
      return;
    }
    // Also when the server opened another book than the one asked for (left, removed or deleted).
    void refreshBooks();
  }, [signedIn, bookId]);

  // An invitation can arrive while the app is open: read again when the person comes back to the tab.
  useEffect(() => {
    if (!signedIn) return;
    const onVisible = () => {
      if (document.visibilityState === "visible") void refreshBooks();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [signedIn]);

  return { ...current, openBookId: bookId };
}
