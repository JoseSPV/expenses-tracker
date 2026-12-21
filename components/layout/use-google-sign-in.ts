"use client";

import { useState } from "react";
import { useI18n } from "@/i18n/i18n-provider";
import { signInProblem } from "@/lib/session/google-sign-in";
import { isSupabaseConfigured } from "@/lib/supabase/env";

/**
 * Starts Google sign-in. On success the browser leaves for Google, so `pending` stays on until
 * the page goes. `message` says why it could not start.
 */
export function useGoogleSignIn() {
  const { dict } = useI18n();
  const text = dict.shell;
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const start = async (): Promise<string | null> => {
    const problem = signInProblem({ online: navigator.onLine, configured: isSupabaseConfigured() });
    if (problem) {
      const why = problem === "offline" ? text.signInOffline : text.signInUnavailable;
      setMessage(why);
      return why;
    }
    setMessage(null);
    setPending(true);
    // The Supabase client is large and only needed here: it loads on the click, not with every page.
    const { error } = await import("@/lib/supabase/browser")
      .then(({ createBrowserSupabase }) =>
        createBrowserSupabase().auth.signInWithOAuth({
          provider: "google",
          options: { redirectTo: `${window.location.origin}/auth/callback` },
        }),
      )
      .catch(() => ({ error: true }));
    if (!error) return null;
    setPending(false);
    setMessage(text.signInFailed);
    return text.signInFailed;
  };

  return { start, pending, message };
}
