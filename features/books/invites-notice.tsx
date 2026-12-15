"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { useI18n } from "@/i18n/i18n-provider";
import { respondToInvite, useBooks } from "@/lib/store/books-store";
import { problemText } from "./problem-text";

/** Invitations addressed to the signed-in email, above every section until answered. */
export function InvitesNotice({ signedIn }: { signedIn: boolean }) {
  const { dict, format } = useI18n();
  const toast = useToast();
  const { invites } = useBooks(signedIn);
  const [busy, setBusy] = useState<string | null>(null);
  const text = dict.books;

  if (!signedIn || invites.length === 0) return null;

  const answer = async (id: string, book: string, accept: boolean) => {
    setBusy(`${id}:${accept}`);
    const result = await respondToInvite(id, accept);
    setBusy(null);
    toast(result.ok ? (accept ? format.message(text.accepted, { book }) : text.declined) : problemText(result.reason, text, "accept"));
  };

  return (
    <section aria-labelledby="invites-notice" className="mb-5 flex flex-col gap-3 rounded-2xl border border-primary/40 bg-primary/8 p-4">
      <h2 id="invites-notice" className="text-base font-semibold">
        {text.invitesTitle}
      </h2>
      <ul className="flex flex-col gap-3">
        {invites.map((invite) => (
          <li key={invite.id} className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <p className="min-w-0 flex-1 text-sm">
              {invite.invitedBy
                ? format.message(text.inviteFrom, { name: invite.invitedBy, book: invite.bookName })
                : format.message(text.inviteFromUnknown, { book: invite.bookName })}
            </p>
            <div className="flex shrink-0 gap-2">
              <Button
                variant="ghost"
                className="min-h-11"
                pending={busy === `${invite.id}:false`}
                disabled={busy !== null}
                onClick={() => answer(invite.id, invite.bookName, false)}
              >
                {text.decline}
              </Button>
              <Button
                variant="primary"
                className="min-h-11"
                pending={busy === `${invite.id}:true`}
                disabled={busy !== null}
                onClick={() => answer(invite.id, invite.bookName, true)}
              >
                {text.accept}
              </Button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
