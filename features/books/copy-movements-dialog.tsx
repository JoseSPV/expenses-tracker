"use client";

import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogForm } from "@/components/ui/dialog";
import { Field, Input, Select } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { useI18n } from "@/i18n/i18n-provider";
import { cleanShare, copyMovements, type CopySource } from "@/lib/books/copy-movements";
import { dateInMonth, daysInMonth } from "@/lib/domain/dates";
import { parseDecimal } from "@/lib/domain/money";
import type { AppData, MonthKey } from "@/lib/domain/types";
import { copyMovementsFrom } from "@/lib/store/actions";
import { readBookToCopy } from "@/lib/store/books-store";
import type { BookSummary } from "@/lib/books/shared-books";

type Source = { phase: "reading" } | { phase: "failed" } | { phase: "ready"; source: CopySource };
const READING: Source = { phase: "reading" };

/**
 * Copies another book's movements into the open one at the share the person pays.
 * The book is read without opening it; the copy goes through the open book's normal save.
 */
export function CopyMovementsDialog({
  open,
  onClose,
  data,
  intoBook,
  otherBooks,
  month,
}: {
  open: boolean;
  onClose: () => void;
  data: AppData;
  intoBook: BookSummary;
  otherBooks: BookSummary[];
  month: MonthKey;
}) {
  return (
    <Dialog open={open} onClose={onClose}>
      <CopyForm data={data} intoBook={intoBook} otherBooks={otherBooks} month={month} onClose={onClose} />
    </Dialog>
  );
}

function CopyForm({ data, intoBook, otherBooks, month, onClose }: { data: AppData; intoBook: BookSummary; otherBooks: BookSummary[]; month: MonthKey; onClose: () => void }) {
  const { dict, format } = useI18n();
  const toast = useToast();
  const text = dict.books.copy;
  const [fromBookId, setFromBookId] = useState(otherBooks[0]?.id ?? "");
  const [since, setSince] = useState(dateInMonth(month, 1));
  const [until, setUntil] = useState(dateInMonth(month, daysInMonth(month)));
  const [shareText, setShareText] = useState("50");
  const [includeIncome, setIncludeIncome] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [read, setRead] = useState<{ key: string; source: Source }>({ key: "", source: READING });
  const [error, setError] = useState<string | null>(null);

  const fromBook = otherBooks.find((book) => book.id === fromBookId);
  const readKey = `${fromBookId}:${attempt}`;
  const source: Source = read.key === readKey ? read.source : READING;

  const fromName = fromBook?.name ?? "";
  useEffect(() => {
    if (!fromBookId) return;
    let current = true;
    void readBookToCopy(fromBookId, fromName).then((result) => {
      if (current) setRead({ key: readKey, source: result.ok ? { phase: "ready", source: result.source } : { phase: "failed" } });
    });
    return () => {
      current = false;
    };
  }, [fromBookId, fromName, readKey]);

  const share = cleanShare(parseDecimal(shareText) ?? Number.NaN);
  const periodOk = Boolean(since && until && since <= until);
  const options = useMemo(() => (share === null ? null : { share, from: since, to: until, includeIncome }), [share, since, until, includeIncome]);
  const preview = useMemo(() => {
    if (source.phase !== "ready" || !options || !periodOk) return null;
    let n = 0;
    return copyMovements(structuredClone(data), intoBook.id, source.source, options, () => `preview-${++n}`);
  }, [data, intoBook.id, source, options, periodOk]);

  const submit = () => {
    if (share === null) return setError(text.badShare);
    if (!periodOk) return setError(text.badPeriod);
    if (source.phase !== "ready" || !options || !preview || preview.copied === 0) return;
    const result = copyMovementsFrom(intoBook.id, source.source, options);
    if (!result) return setError(text.failed);
    toast(format.plural(text.done, result.copied, { name: source.source.bookName }));
    onClose();
  };

  return (
    <DialogForm title={text.title} submitLabel={text.submit} onSubmit={submit} onCancel={onClose} submitDisabled={!preview || preview.copied === 0}>
      <p className="text-sm text-muted">{format.message(text.intro, { name: intoBook.name })}</p>
      <Field label={text.from}>
        <Select data-autofocus value={fromBookId} onChange={(event) => setFromBookId(event.target.value)}>
          {otherBooks.map((book) => (
            <option key={book.id} value={book.id}>
              {book.name}
            </option>
          ))}
        </Select>
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label={text.since}>
          <Input type="date" value={since} max={until || undefined} onChange={(event) => setSince(event.target.value)} required />
        </Field>
        <Field label={text.until}>
          <Input type="date" value={until} min={since || undefined} onChange={(event) => setUntil(event.target.value)} required />
        </Field>
      </div>
      <Field label={text.share} hint={text.shareHint}>
        <Input inputMode="decimal" value={shareText} onChange={(event) => setShareText(event.target.value)} aria-invalid={share === null || undefined} required />
      </Field>
      <label className="flex min-h-11 cursor-pointer items-center gap-2.5 text-sm">
        <input type="checkbox" className="size-4 accent-[var(--primary)]" checked={includeIncome} onChange={(event) => setIncludeIncome(event.target.checked)} />
        {text.includeIncome}
      </label>

      <div role="status" aria-live="polite" className="flex min-h-12 flex-col gap-1 rounded-[10px] bg-surface-2 px-3 py-2.5 text-sm">
        {source.phase === "reading" ? <span className="text-muted">{text.reading}</span> : null}
        {source.phase === "failed" ? (
          <span className="flex flex-wrap items-center gap-2 text-danger">
            {text.readFailed}
            <Button className="min-h-9" onClick={() => setAttempt((n) => n + 1)}>
              {text.retry}
            </Button>
          </span>
        ) : null}
        {source.phase === "ready" && share === null ? <span className="text-danger">{text.badShare}</span> : null}
        {source.phase === "ready" && share !== null && !periodOk ? <span className="text-danger">{text.badPeriod}</span> : null}
        {preview ? (
          <>
            {preview.copied > 0 ? (
              <span className="font-semibold">
                {format.plural(text.preview, preview.copied)} {format.message(text.previewAmount, { amount: format.money(preview.amount) })}
              </span>
            ) : (
              <span className="text-muted">{text.nothing}</span>
            )}
            {preview.alreadyCopied > 0 ? <span className="text-muted">{format.plural(text.already, preview.alreadyCopied)}</span> : null}
            {preview.newCategories > 0 ? <span className="text-muted">{format.plural(text.newCategories, preview.newCategories)}</span> : null}
          </>
        ) : null}
      </div>
      {error ? (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      ) : null}
    </DialogForm>
  );
}
