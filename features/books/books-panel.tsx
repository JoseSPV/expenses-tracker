"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Check, UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Field, Input } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { useI18n } from "@/i18n/i18n-provider";
import { MAX_BOOK_NAME, bookName, hasFreeSlot, inviteEmail, type BookPeople, type BookSummary, type BooksResult } from "@/lib/books/shared-books";
import {
  cancelInvite,
  createBook,
  deleteBook,
  inviteToBook,
  leaveBook,
  listBookPeople,
  refreshBooks,
  removeMember,
  renameBook,
  switchBook,
  useBooks,
} from "@/lib/store/books-store";
import { cn } from "@/lib/utils";
import { problemText } from "./problem-text";

type Confirm =
  | { kind: "delete"; book: BookSummary }
  | { kind: "leave"; book: BookSummary }
  | { kind: "remove"; bookId: string; userId: string; name: string };

/** Perfil, signed in: the account's books, the people in the open one, and invitations. */
export function BooksPanel() {
  const { dict, format } = useI18n();
  const toast = useToast();
  const { books, openBookId, phase } = useBooks(true);
  const text = dict.books;
  const open = books.find((book) => book.id === openBookId) ?? null;

  const [busy, setBusy] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [newName, setNewName] = useState("");
  const [createError, setCreateError] = useState<string | null>(null);

  const openOther = async (book: BookSummary) => {
    setBusy(`open:${book.id}`);
    await switchBook(book.id);
    setBusy(null);
    toast(format.message(text.switched, { name: book.name }));
  };

  const create = async (event: FormEvent) => {
    event.preventDefault();
    const name = bookName(newName);
    if (!name) {
      setCreateError(text.needsName);
      return;
    }
    setCreateError(null);
    setBusy("create");
    const result = await createBook(name);
    setBusy(null);
    if (!result.ok) {
      setCreateError(problemText(result.reason, text, "create"));
      return;
    }
    setNewName("");
    toast(format.message(text.created, { name }));
  };

  const runConfirm = async () => {
    if (!confirm) return;
    setConfirmError(null);
    setBusy("confirm");
    const result =
      confirm.kind === "delete"
        ? await deleteBook(confirm.book.id)
        : confirm.kind === "leave"
          ? await leaveBook(confirm.book.id)
          : await removeMember(confirm.bookId, confirm.userId);
    setBusy(null);
    if (!result.ok) {
      setConfirmError(problemText(result.reason, text));
      return;
    }
    toast(confirm.kind === "delete" ? text.deleted : confirm.kind === "leave" ? text.left : format.message(text.removed, { name: confirm.name }));
    setConfirm(null);
  };

  const closeConfirm = () => {
    if (busy === "confirm") return;
    setConfirm(null);
    setConfirmError(null);
  };

  return (
    <>
      <Card id="libros" className="flex scroll-mt-24 flex-col gap-4">
        <div>
          <h2 className="text-base font-semibold">{text.title}</h2>
          <p className="text-sm text-muted">{text.intro}</p>
        </div>

        {phase === "loading" || phase === "idle" ? (
          <p role="status" className="text-sm text-muted">
            {text.loading}
          </p>
        ) : null}
        {phase === "error" ? (
          <div role="alert" className="flex flex-wrap items-center gap-3">
            <p className="text-sm text-danger">{text.loadFailed}</p>
            <Button className="min-h-11" onClick={() => void refreshBooks()}>
              {text.retry}
            </Button>
          </div>
        ) : null}

        {books.length > 0 ? (
          <ul className="flex flex-col gap-2">
            {books.map((book) => {
              const isOpen = book.id === openBookId;
              return (
                <li
                  key={book.id}
                  className={cn("flex flex-col gap-3 rounded-xl border p-3", isOpen && "border-primary/40 bg-primary/5")}
                  aria-current={isOpen ? "true" : undefined}
                >
                  {renaming === book.id ? (
                    <RenameForm
                      book={book}
                      onDone={(saved) => {
                        setRenaming(null);
                        if (saved) toast(text.renamed);
                      }}
                    />
                  ) : (
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                      <div className="min-w-0 flex-1">
                        <p className="flex items-center gap-2 font-semibold">
                          <span className="truncate">{book.name}</span>
                          {isOpen ? (
                            <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-primary/13 px-2 py-0.5 text-xs font-medium text-primary">
                              <Check size={12} aria-hidden />
                              {text.current}
                            </span>
                          ) : null}
                        </p>
                        <p className="text-xs text-muted">
                          {book.isCreator ? text.createdByYou : text.sharedWithYou} · {format.plural(text.members, book.members)}
                        </p>
                      </div>
                      {isOpen ? null : (
                        <Button className="min-h-11" pending={busy === `open:${book.id}`} disabled={busy !== null} onClick={() => openOther(book)}>
                          {busy === `open:${book.id}` ? text.opening : text.open}
                        </Button>
                      )}
                    </div>
                  )}
                  {renaming === book.id ? null : (
                    <div className="flex flex-wrap gap-2">
                      {book.isCreator ? (
                        <>
                          <Button size="sm" variant="ghost" className="min-h-11" onClick={() => setRenaming(book.id)} disabled={busy !== null}>
                            {text.rename}
                          </Button>
                          <Button size="sm" variant="danger" className="min-h-11" onClick={() => setConfirm({ kind: "delete", book })} disabled={busy !== null}>
                            {text.delete}
                          </Button>
                        </>
                      ) : (
                        <Button size="sm" variant="danger" className="min-h-11" onClick={() => setConfirm({ kind: "leave", book })} disabled={busy !== null}>
                          {text.leave}
                        </Button>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        ) : null}

        {phase === "ready" ? (
          hasFreeSlot(books) ? (
            <form onSubmit={create} className="flex flex-col gap-2 border-t pt-4" noValidate>
              <h3 className="text-sm font-semibold">{text.newBook}</h3>
              <p className="text-xs text-muted">{text.newBookHint}</p>
              <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
                <div className="min-w-0 flex-1">
                  <Field label={text.bookName}>
                    <Input
                      value={newName}
                      maxLength={MAX_BOOK_NAME}
                      placeholder={text.bookNamePlaceholder}
                      onChange={(event) => setNewName(event.target.value)}
                      aria-invalid={createError ? true : undefined}
                      aria-describedby={createError ? "create-book-error" : undefined}
                    />
                  </Field>
                </div>
                <Button type="submit" variant="primary" className="min-h-11" pending={busy === "create"} disabled={busy !== null && busy !== "create"}>
                  {text.create}
                </Button>
              </div>
              <p id="create-book-error" role="status" className="text-sm text-danger empty:hidden">
                {createError}
              </p>
            </form>
          ) : (
            <p className="border-t pt-4 text-xs text-muted">{text.full}</p>
          )
        ) : null}
      </Card>

      {open ? (
        <PeopleCard
          key={open.id}
          book={open}
          onRemove={(userId, name) => setConfirm({ kind: "remove", bookId: open.id, userId, name })}
          removing={busy === "confirm" && confirm?.kind === "remove"}
        />
      ) : null}

      <ConfirmDialog
        open={confirm !== null}
        title={
          confirm?.kind === "delete"
            ? format.message(text.deleteTitle, { name: confirm.book.name })
            : confirm?.kind === "leave"
              ? format.message(text.leaveTitle, { name: confirm.book.name })
              : format.message(text.removeTitle, { name: confirm?.kind === "remove" ? confirm.name : "" })
        }
        body={confirm?.kind === "delete" ? text.deleteBody : confirm?.kind === "leave" ? text.leaveBody : text.removeBody}
        confirmLabel={confirm?.kind === "delete" ? text.delete : confirm?.kind === "leave" ? text.leave : text.remove}
        pendingLabel={confirm?.kind === "delete" ? text.deleting : confirm?.kind === "leave" ? text.leaving : undefined}
        pending={busy === "confirm"}
        error={confirmError}
        onConfirm={runConfirm}
        onClose={closeConfirm}
      />
    </>
  );
}

function RenameForm({ book, onDone }: { book: BookSummary; onDone: (saved: boolean) => void }) {
  const { dict } = useI18n();
  const text = dict.books;
  const [name, setName] = useState(book.name);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const clean = bookName(name);
    if (!clean) {
      setError(text.needsName);
      return;
    }
    if (clean === book.name) {
      onDone(false);
      return;
    }
    setPending(true);
    const result = await renameBook(book.id, clean);
    setPending(false);
    if (result.ok) onDone(true);
    else setError(problemText(result.reason, text, "create"));
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-2" noValidate>
      <Field label={text.bookName}>
        <Input value={name} maxLength={MAX_BOOK_NAME} onChange={(event) => setName(event.target.value)} autoFocus />
      </Field>
      <p role="status" className="text-sm text-danger empty:hidden">
        {error}
      </p>
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="ghost" className="min-h-11" onClick={() => onDone(false)} disabled={pending}>
          {dict.common.cancel}
        </Button>
        <Button type="submit" variant="primary" className="min-h-11" pending={pending}>
          {text.save}
        </Button>
      </div>
    </form>
  );
}

const readPeople = (bookId: string): Promise<BooksResult<BookPeople>> =>
  listBookPeople(bookId).catch(() => ({ ok: false, reason: "unavailable" }) as const);

/** Who is in the open book. The creator also sees pending invitations and invites someone. */
function PeopleCard({ book, onRemove, removing }: { book: BookSummary; onRemove: (userId: string, name: string) => void; removing: boolean }) {
  const { dict, format } = useI18n();
  const toast = useToast();
  const text = dict.books;
  const [people, setPeople] = useState<BookPeople | null>(null);
  const [failed, setFailed] = useState(false);
  const [email, setEmail] = useState("");
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const apply = useCallback((result: BooksResult<BookPeople>) => {
    if (result.ok) {
      setPeople(result.value);
      setFailed(false);
    } else setFailed(true);
  }, []);

  const load = useCallback(async () => apply(await readPeople(book.id)), [apply, book.id]);

  // Read again when the list of books changes: someone joined, left or was removed.
  useEffect(() => {
    let live = true;
    void readPeople(book.id).then((result) => live && apply(result));
    return () => {
      live = false;
    };
  }, [apply, book.id, book.members, removing]);

  const invite = async (event: FormEvent) => {
    event.preventDefault();
    const address = inviteEmail(email);
    if (!address) {
      setInviteError(text.inviteNeedsEmail);
      return;
    }
    setInviteError(null);
    setBusy("invite");
    const result = await inviteToBook(book.id, address);
    setBusy(null);
    if (!result.ok) {
      setInviteError(problemText(result.reason, text, "invite"));
      return;
    }
    setEmail("");
    toast(format.message(text.invited, { email: address }));
    await load();
  };

  const cancel = async (id: string) => {
    setBusy(`cancel:${id}`);
    const result = await cancelInvite(id);
    setBusy(null);
    toast(result.ok ? text.cancelled : problemText(result.reason, text));
    await load();
  };

  return (
    <Card className="flex flex-col gap-4">
      <CardHeader title={format.message(text.people, { name: book.name })} />
      <p className="-mt-3 text-sm text-muted">{text.peopleHint}</p>

      {failed && !people ? (
        <div role="alert" className="flex flex-wrap items-center gap-3">
          <p className="text-sm text-danger">{text.failed}</p>
          <Button className="min-h-11" onClick={() => void load()}>
            {text.retry}
          </Button>
        </div>
      ) : null}
      {!people && !failed ? <p className="text-sm text-muted">{text.loading}</p> : null}

      {people ? (
        <ul className="flex flex-col divide-y">
          {people.members.map((member) => (
            <li key={member.userId} className="flex min-h-14 items-center gap-3 py-2">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold">
                  {member.name}
                  {member.isMe ? <span className="font-normal text-muted"> ({text.you})</span> : null}
                  {member.isCreator ? <span className="ml-2 rounded-full bg-surface-2 px-2 py-0.5 text-xs font-medium text-muted">{text.creator}</span> : null}
                </p>
                <p className="truncate text-xs text-muted">{member.email}</p>
              </div>
              {book.isCreator && !member.isMe ? (
                <Button size="sm" variant="danger" className="min-h-11" onClick={() => onRemove(member.userId, member.name)}>
                  {text.remove}
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}

      {people && people.invites.length > 0 ? (
        <div className="flex flex-col gap-2">
          <h3 className="text-sm font-semibold">{text.pending}</h3>
          <ul className="flex flex-col divide-y">
            {people.invites.map((pending) => (
              <li key={pending.id} className="flex min-h-14 items-center gap-3 py-2">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm">{pending.email}</p>
                  <p className="text-xs text-muted">{format.message(text.expires, { date: format.date(pending.expiresAt.slice(0, 10)) })}</p>
                  {pending.canSignIn ? null : <p className="text-xs text-danger">{text.inviteCannotSignIn}</p>}
                </div>
                <Button size="sm" variant="ghost" className="min-h-11" pending={busy === `cancel:${pending.id}`} disabled={busy !== null} onClick={() => cancel(pending.id)}>
                  {text.cancelInvite}
                </Button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {book.isCreator ? (
        <form onSubmit={invite} className="flex flex-col gap-2 border-t pt-4" noValidate>
          <h3 className="text-sm font-semibold">{text.inviteTitle}</h3>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
            <div className="min-w-0 flex-1">
              <Field label={text.inviteEmail}>
                <Input
                  type="email"
                  inputMode="email"
                  autoComplete="off"
                  value={email}
                  placeholder={text.invitePlaceholder}
                  onChange={(event) => setEmail(event.target.value)}
                  aria-invalid={inviteError ? true : undefined}
                  aria-describedby="invite-hint"
                />
              </Field>
            </div>
            <Button type="submit" variant="primary" className="min-h-11" pending={busy === "invite"} disabled={busy !== null && busy !== "invite"}>
              <UserPlus size={16} aria-hidden />
              {text.invite}
            </Button>
          </div>
          <p role="status" className="text-sm text-danger empty:hidden">
            {inviteError}
          </p>
          <p id="invite-hint" className="text-xs text-muted">
            {text.inviteHint}
          </p>
        </form>
      ) : (
        <p className="border-t pt-4 text-xs text-muted">{text.onlyCreatorInvites}</p>
      )}
    </Card>
  );
}
