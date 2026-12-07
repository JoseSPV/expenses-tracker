"use client";

import { useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { hrefFor } from "@/components/layout/navigation";
import { usePerson } from "@/components/layout/person-context";
import { useI18n } from "@/i18n/i18n-provider";
import { initials } from "@/lib/session/account-badge";
import { signInProblem } from "@/lib/session/google-sign-in";
import { deleteAccount } from "@/lib/session/placeholders";
import { signOutOfGoogle } from "@/lib/session/sign-out";
import { createBrowserSupabase } from "@/lib/supabase/browser";
import { isSupabaseConfigured } from "@/lib/supabase/env";

function ConfirmDialog({
  open,
  title,
  body,
  confirmLabel,
  pendingLabel,
  pending = false,
  error,
  onConfirm,
  onClose,
}: {
  open: boolean;
  title: string;
  body: string;
  confirmLabel: string;
  pendingLabel?: string;
  pending?: boolean;
  error: string | null;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const { dict } = useI18n();

  return (
    <Dialog open={open} onClose={onClose}>
      <div className="flex flex-col gap-4 p-5">
        <h2 className="text-[17px] font-semibold">{title}</h2>
        <p className="text-sm leading-relaxed">{body}</p>
        {error ? (
          <p role="status" className="text-sm text-danger">
            {error}
          </p>
        ) : null}
        <div className="flex flex-wrap justify-end gap-2">
          <Button className="min-h-11" data-autofocus onClick={onClose} disabled={pending}>
            {dict.common.cancel}
          </Button>
          <Button variant="danger" className="min-h-11" onClick={onConfirm} pending={pending}>
            {pending && pendingLabel ? pendingLabel : confirmLabel}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

export function ProfileView() {
  const person = usePerson();
  const { dict, locale } = useI18n();
  const text = dict.shell;
  const [message, setMessage] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [dialog, setDialog] = useState<"out" | "delete" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const openBooks = async () => {
    const problem = signInProblem({ online: navigator.onLine, configured: isSupabaseConfigured() });
    if (problem === "offline") {
      setMessage(text.signInOffline);
      return;
    }
    if (problem) {
      setMessage(text.signInUnavailable);
      return;
    }
    setMessage(null);
    setPending(true);
    // On success the browser leaves for Google, so the button stays busy until the page goes.
    const { error: signInError } = await createBrowserSupabase()
      .auth.signInWithOAuth({
        provider: "google",
        options: { redirectTo: `${window.location.origin}/auth/callback` },
      })
      .catch(() => ({ error: true }));
    if (signInError) {
      setPending(false);
      setMessage(text.signInFailed);
    }
  };

  const close = () => {
    if (signingOut) return;
    setDialog(null);
    setError(null);
  };

  const confirmOut = async () => {
    setError(null);
    setSigningOut(true);
    // Success redirects to the trial, so only a failure comes back here.
    const result = await signOutOfGoogle().catch(() => ({ ok: false as const }));
    if (!result.ok) {
      setSigningOut(false);
      setError(text.signOutUnavailable);
    }
  };

  const confirmDelete = () => {
    setError(deleteAccount().ok ? null : text.deleteAccountUnavailable);
  };

  return (
    <div className="flex max-w-xl flex-col gap-4">
      <Card className="flex flex-col items-start gap-3">
        {person ? (
          <>
            <div className="flex items-center gap-3">
              <span aria-hidden className="grid size-12 shrink-0 place-items-center rounded-full bg-primary text-base font-bold text-primary-fg">
                {initials(person.name)}
              </span>
              <div className="min-w-0">
                <h2 className="truncate text-base font-semibold">{person.name}</h2>
                <p className="truncate text-sm text-muted">{person.email}</p>
                <p className="mt-1 flex items-center gap-1.5 text-xs font-medium text-success">
                  <span aria-hidden className="size-1.5 rounded-full bg-success" />
                  {text.signedInHint}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button className="min-h-11" onClick={() => setDialog("out")}>
                {text.signOut}
              </Button>
              <Button variant="danger" className="min-h-11" onClick={() => setDialog("delete")}>
                {text.deleteAccount}
              </Button>
            </div>
          </>
        ) : (
          <>
            <div>
              <h2 className="text-base font-semibold">{text.signedOut}</h2>
              <p className="text-sm text-muted">
                {text.trialMode}. {text.trialHint}.
              </p>
            </div>
            <Button variant="primary" className="min-h-11" onClick={openBooks} pending={pending}>
              {pending ? text.signingIn : text.yourBooks}
            </Button>
            <p role="status" className="text-sm text-danger empty:hidden">
              {message}
            </p>
          </>
        )}
        <Link href={hrefFor(locale, "privacy")} className="inline-flex min-h-11 items-center text-sm font-medium text-primary underline">
          {text.privacy}
        </Link>
      </Card>
      <ConfirmDialog
        open={dialog === "out"}
        title={text.signOutTitle}
        body={text.signOutBody}
        confirmLabel={text.signOut}
        pendingLabel={text.signingOut}
        pending={signingOut}
        error={dialog === "out" ? error : null}
        onConfirm={confirmOut}
        onClose={close}
      />
      <ConfirmDialog
        open={dialog === "delete"}
        title={text.deleteAccountTitle}
        body={text.deleteAccountBody}
        confirmLabel={text.deleteAccount}
        error={dialog === "delete" ? error : null}
        onConfirm={confirmDelete}
        onClose={close}
      />
    </div>
  );
}
