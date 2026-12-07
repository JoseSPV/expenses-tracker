"use client";

import { useEffect } from "react";
import { useToast } from "@/components/ui/toast";
import { message } from "@/i18n/formatters";
import { useI18n } from "@/i18n/i18n-provider";
import { authReturn } from "@/lib/session/account-badge";
import type { Person } from "@/lib/session/placeholders";

/**
 * Says how signing in or out went, on whichever screen the app lands, then drops `?auth=` from the address
 * so a reload or a shared link does not repeat it.
 */
export function AuthReturnToast({ person }: { person: Person | null }) {
  const { dict } = useI18n();
  const toast = useToast();
  const text = dict.shell;

  useEffect(() => {
    const url = new URL(window.location.href);
    const result = authReturn(url.searchParams.get("auth"));
    if (!result) return;
    url.searchParams.delete("auth");
    window.history.replaceState(window.history.state, "", url);
    if (result === "signed-in") toast(person ? message(text.signedInToast, { name: person.name }) : text.signInFailed);
    else if (result === "signed-out") toast(text.signedOutToast);
    else if (result === "denied") toast(text.signInDenied);
    else toast(text.signInFailed);
  }, [person, text, toast]);

  return null;
}
