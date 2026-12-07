"use client";

import Link from "next/link";
import { FlaskConical } from "lucide-react";
import { useI18n } from "@/i18n/i18n-provider";
import { initials } from "@/lib/session/account-badge";
import type { Person } from "@/lib/session/placeholders";
import { cn } from "@/lib/utils";
import { hrefFor } from "./navigation";

function Avatar({ person, className }: { person: Person; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn("grid shrink-0 place-items-center rounded-full bg-primary font-bold text-primary-fg", className)}
    >
      {initials(person.name)}
    </span>
  );
}

function TrialMark({ className }: { className?: string }) {
  return (
    <span aria-hidden className={cn("grid shrink-0 place-items-center rounded-full bg-surface-2 text-muted", className)}>
      <FlaskConical size={16} strokeWidth={1.8} />
    </span>
  );
}

/** Bottom of the desktop sidebar: who is signed in, or that this is the browser trial. Opens Perfil. */
export function SidebarAccount({ person, active }: { person: Person | null; active: boolean }) {
  const { locale, dict } = useI18n();
  const text = dict.shell;

  return (
    <Link
      href={hrefFor(locale, "profile")}
      aria-current={active ? "page" : undefined}
      title={text.openProfile}
      className={cn(
        "hidden items-center gap-3 rounded-xl border px-2.5 py-2 hover:bg-surface-2 md:flex",
        active && "border-primary/40 bg-primary/8 hover:bg-primary/8",
      )}
    >
      {person ? <Avatar person={person} className="size-9 text-sm" /> : <TrialMark className="size-9" />}
      <span className="flex min-w-0 flex-col">
        {person ? (
          <>
            <span className="truncate text-sm font-semibold">{person.name}</span>
            <span className="flex items-center gap-1.5 truncate text-xs text-muted">
              <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-success" />
              <span className="truncate">{person.email}</span>
            </span>
          </>
        ) : (
          <>
            <span className="truncate text-sm font-semibold">{text.trialMode}</span>
            <span className="truncate text-xs text-primary">{text.signIn}</span>
          </>
        )}
      </span>
      <span className="sr-only">{person ? text.signedInHint : text.trialHint}</span>
    </Link>
  );
}

/** Small screens have no sidebar column, so the top bar carries the same sign. */
export function HeaderAccount({ person }: { person: Person | null }) {
  const { locale, dict } = useI18n();
  const text = dict.shell;
  const label = person ? `${text.signedInHint}: ${person.name}` : `${text.trialMode}. ${text.trialHint}`;

  return (
    <Link
      href={hrefFor(locale, "profile")}
      aria-label={label}
      title={label}
      className="grid size-10 shrink-0 place-items-center rounded-full hover:bg-surface-2 md:hidden"
    >
      {person ? <Avatar person={person} className="size-8 text-xs" /> : <TrialMark className="size-8" />}
    </Link>
  );
}
