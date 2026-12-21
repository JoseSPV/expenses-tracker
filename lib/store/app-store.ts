import { CloudBook, type CloudImportResult, type CloudState, type LocalAccountDocument } from "@/lib/books/cloud-book";
import { fetchSignedInBook } from "@/lib/books/book-reads-client";
import { saveSignedInChanges } from "@/lib/books/cloud-server";
import { hasOwnData } from "@/lib/books/trial-import";
import { canonicalizeDate } from "@/lib/domain/dates";
import type { AppData } from "@/lib/domain/types";
import type { SeedText } from "@/i18n/types";
import { documentForVisit, emptyAppData } from "./document-for-visit";
import { upgradeDocument } from "./document-version";
import { hasLegacyData, migrateLegacyData } from "./legacy-migration";
import { createSeedData } from "./seed";

const TRIAL_KEY = "expenses-tracker:data:v1";

const listeners = new Set<() => void>();
let data: AppData | null = null;
let accountEmail: string | null = null;
/** The signed-in book, stored in Supabase. Null without a session: the trial is then the visit. */
let cloud: CloudBook | null = null;
let cloudState: CloudState | null = null;
/** Name of the book created on first sign-in. Set from the dictionary. */
let defaultBookName = "Mi libro";
/** Goes up each time another book (or the trial) takes the screen, so the screens start afresh. */
let bookKey = 0;

/**
 * Null keeps the trial in this browser. An email opens that account's book in Supabase.
 * Before the book moved to Supabase, signed-in data lived in this browser under its own key;
 * the first visit uploads it into the empty book and keeps the local copy under another name.
 */
export function bindAccount(email: string | null, bookName?: string): void {
  if (bookName) defaultBookName = bookName;
  if (typeof window === "undefined" || accountEmail === email) return;
  accountEmail = email;
  data = null;
  cloud?.close();
  bookKey += 1;
  cloud =
    email === null
      ? null
      : newCloudBook({
          read: () => readKey(storageKey()),
          uploaded: () => {
            const raw = localStorage.getItem(storageKey());
            if (raw !== null) localStorage.setItem(`${storageKey()}:uploaded-${Date.now()}`, raw);
            localStorage.removeItem(storageKey());
          },
        });
  cloudState = cloud?.state ?? null;
}

function newCloudBook(local?: LocalAccountDocument, bookId?: string, after?: Promise<unknown>): CloudBook {
  const book: CloudBook = new CloudBook(
    { load: (id) => fetchSignedInBook(defaultBookName, id), save: saveSignedInChanges },
    () => {
      // A book left behind by a switch may still answer: only the open one speaks.
      if (cloud !== book) return;
      cloudState = book.state;
      emit();
    },
    local,
    bookId,
    after,
  );
  return book;
}

/**
 * Opens another of the account's books, or the same one read again after joining or leaving.
 *
 * The book on screen is closed at once: from then on no change can reach it, and none can reach
 * the new one until it has loaded, because the screens show their skeleton until then and start
 * afresh (see `getBookKey`). Saves already on their way still go to the book they were made in,
 * and the new book is read only once they have been answered.
 */
export async function openCloudBook(bookId?: string): Promise<void> {
  const previous = cloud;
  if (!previous) return;
  previous.close();
  // The browser document from before the move to Supabase only ever goes into the first book.
  const next = newCloudBook(undefined, bookId, previous.settled());
  cloud = next;
  cloudState = next.state;
  bookKey += 1;
  emit();
  await next.load();
}

/** Changes each time another book takes the screen. Keying the screens by it drops what they held of the last one. */
export const getBookKey = (): number => bookKey;
export const getServerBookKey = (): number => 0;

/** Key of the signed-in data this browser kept before the account was stored on the server. */
function storageKey(): string {
  return accountEmail === null ? TRIAL_KEY : `expenses-tracker:account:v1:${accountEmail}`;
}

function readKey(key: string): AppData | null {
  const raw = localStorage.getItem(key);
  if (!raw) return null;
  try {
    const document = upgradeDocument(JSON.parse(raw));
    if (document) {
      document.transactions.forEach((t) => (t.date = canonicalizeDate(t.date)));
      return document;
    }
  } catch {
    // Fall through: keep a copy instead of silently overwriting what the user had.
  }
  localStorage.setItem(`${key}:unreadable-${Date.now()}`, raw);
  return null;
}

function persist(): void {
  if (data) localStorage.setItem(storageKey(), JSON.stringify(data));
}

function emit(): void {
  listeners.forEach((listener) => listener());
}

function onStorage(event: StorageEvent): void {
  if (cloud || event.key !== storageKey()) return;
  data = readKey(storageKey()) ?? data;
  emit();
}

/**
 * Lazily loads the visit. The trial may seed demo data. A signed-in visit reads its book from
 * Supabase and is `null` until it arrives; it never reads the trial.
 */
export function getSnapshot(seed: SeedText): AppData | null {
  if (cloud) return cloud.snapshot();
  if (!data) {
    const stored = readKey(storageKey());
    const trialSeed =
      accountEmail === null && !stored
        ? hasLegacyData(localStorage)
          ? migrateLegacyData(localStorage, seed)
          : createSeedData(seed)
        : emptyAppData();
    data = documentForVisit({ account: accountEmail !== null, stored, trialSeed });
    persist();
  }
  return data;
}

/** Storage only exists in the browser; views render a placeholder until hydration. */
export const getServerSnapshot = (): AppData | null => null;

/** A signed-in book is read again when the tab comes back, so a partner's changes show up. */
function onVisible(): void {
  if (document.visibilityState === "visible") cloud?.refresh();
}

export function subscribe(listener: () => void): () => void {
  if (listeners.size === 0) {
    window.addEventListener("storage", onStorage);
    document.addEventListener("visibilitychange", onVisible);
  }
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      window.removeEventListener("storage", onStorage);
      document.removeEventListener("visibilitychange", onVisible);
    }
  };
}

/** Current snapshot without loading or seeding. */
export function peekData(): AppData | null {
  return cloud ? cloud.snapshot() : data;
}

/** Loading and saving state of the signed-in book. Null without a session. */
export const getCloudState = (): CloudState | null => cloudState;
export const getServerCloudState = (): CloudState | null => null;

/** Reads the signed-in book again, after an error. */
export function reloadCloud(): void {
  void cloud?.load();
}

/**
 * Single write path: the recipe mutates a copy, so every update yields a new snapshot.
 * Return `false` from the recipe to discard the copy (validation failed, nothing changed).
 */
export function updateData(recipe: (draft: AppData) => boolean | void): boolean {
  if (cloud) return cloud.update(recipe);
  if (!data) return false;
  const draft = structuredClone(data);
  if (recipe(draft) === false) return false;
  data = draft;
  persist();
  emit();
  return true;
}

/** The trial document as stored, without seeding. Null without a session: the trial is then the visit itself. */
export function readTrialDocument(): AppData | null {
  return accountEmail === null ? null : readKey(TRIAL_KEY);
}

const dismissKey = () => `${storageKey()}:trial-import-dismissed`;

export const isTrialImportDismissed = (): boolean => accountEmail !== null && localStorage.getItem(dismissKey()) === "1";

export function dismissTrialImport(): void {
  if (accountEmail !== null) localStorage.setItem(dismissKey(), "1");
}

/** Copies the trial into the signed-in book, only while that book is empty. */
export function importTrialIntoAccount(): Promise<CloudImportResult> {
  return cloud ? cloud.importDocument(readKey(TRIAL_KEY), hasOwnData) : Promise.resolve("failed");
}

export function replaceData(next: AppData): void {
  if (cloud) {
    cloud.update((draft) => void Object.assign(draft, structuredClone(next)));
    return;
  }
  data = next;
  persist();
  emit();
}
