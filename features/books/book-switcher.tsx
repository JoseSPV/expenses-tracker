"use client";

import Link from "next/link";
import { useState } from "react";
import { BookOpen, ChevronsUpDown } from "lucide-react";
import { hrefFor } from "@/components/layout/navigation";
import { useToast } from "@/components/ui/toast";
import { useI18n } from "@/i18n/i18n-provider";
import { switchBook, useBooks } from "@/lib/store/books-store";
import { cn } from "@/lib/utils";

/**
 * Which book is open, and a way to open the other one. With one book it names it and links
 * to the page where books are created and shared.
 */
export function BookSwitcher({ signedIn, className, onlyWhenSeveral = false }: { signedIn: boolean; className?: string; onlyWhenSeveral?: boolean }) {
  const { dict, locale, format } = useI18n();
  const toast = useToast();
  const { books, openBookId, phase } = useBooks(signedIn);
  const [switching, setSwitching] = useState(false);
  const text = dict.books;

  if (!signedIn || phase === "idle" || books.length === 0 || (onlyWhenSeveral && books.length < 2)) return null;
  const open = books.find((book) => book.id === openBookId);

  const change = async (id: string) => {
    if (id === openBookId) return;
    setSwitching(true);
    await switchBook(id);
    setSwitching(false);
    const name = books.find((book) => book.id === id)?.name ?? "";
    toast(format.message(text.switched, { name }));
  };

  return (
    <div className={cn("flex min-w-0 flex-col gap-1", className)}>
      {books.length > 1 ? (
        <label className="relative flex min-w-0 items-center">
          <span className="sr-only">{text.switchLabel}</span>
          <BookOpen size={16} strokeWidth={1.8} aria-hidden className="pointer-events-none absolute left-3 text-muted" />
          <select
            value={openBookId}
            disabled={switching}
            aria-busy={switching || undefined}
            onChange={(event) => void change(event.target.value)}
            className="h-11 w-full min-w-0 cursor-pointer appearance-none truncate rounded-[10px] border bg-bg pr-8 pl-9 text-sm font-semibold text-fg disabled:cursor-progress disabled:opacity-60"
          >
            {open ? null : <option value="">{text.opening}</option>}
            {books.map((book) => (
              <option key={book.id} value={book.id}>
                {book.name}
              </option>
            ))}
          </select>
          <ChevronsUpDown size={14} aria-hidden className="pointer-events-none absolute right-3 text-muted" />
        </label>
      ) : (
        <p className="flex min-h-11 min-w-0 items-center gap-2 rounded-[10px] border bg-bg px-3 text-sm font-semibold">
          <BookOpen size={16} strokeWidth={1.8} aria-hidden className="shrink-0 text-muted" />
          <span className="truncate">{open?.name ?? text.opening}</span>
        </p>
      )}
      <Link href={`${hrefFor(locale, "profile")}#libros`} className="inline-flex min-h-8 items-center px-1 text-xs font-medium text-primary hover:underline">
        {text.manage}
      </Link>
    </div>
  );
}
