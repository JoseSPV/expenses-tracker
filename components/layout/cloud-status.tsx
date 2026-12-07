"use client";

import { useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { useI18n } from "@/i18n/i18n-provider";
import type { CloudProblem } from "@/lib/books/cloud-book";
import { reloadCloud } from "@/lib/store/app-store";
import { useCloudState } from "@/lib/store/use-cloud-state";

/**
 * Says what happens to the signed-in book: loading failed, a save is on its way, or a save
 * was refused. Each section keeps its own skeleton while the book loads.
 */
export function CloudStatus() {
  const { dict } = useI18n();
  const toast = useToast();
  const state = useCloudState();
  const shownProblem = useRef(0);
  const text = dict.cloud;

  const message = (problem: CloudProblem): string => {
    switch (problem) {
      case "conflict":
      case "notFound":
      case "forbidden":
      case "invalid":
      case "needsSession":
      case "unavailable":
        return text[problem];
      default:
        return text.notSaved;
    }
  };

  const problem = state?.problem ?? null;
  const problemId = state?.problemId ?? 0;
  const failedToLoad = state?.phase === "error";

  useEffect(() => {
    if (!problem || failedToLoad || problemId === shownProblem.current) return;
    shownProblem.current = problemId;
    toast(message(problem));
    // `message` only reads the dictionary, which does not change while mounted.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [problem, problemId, failedToLoad, toast]);

  if (!state) return null;

  if (failedToLoad) {
    return (
      <section role="alert" className="mb-5 flex flex-col gap-3 rounded-2xl border border-danger/40 bg-danger/8 p-4 sm:flex-row sm:items-center">
        <p className="min-w-0 flex-1 text-sm">
          {text.loadFailed} {problem && problem !== "unavailable" ? message(problem) : null}
        </p>
        <Button variant="primary" onClick={reloadCloud}>
          {text.retry}
        </Button>
      </section>
    );
  }

  return state.saving ? (
    <p role="status" aria-live="polite" className="pointer-events-none fixed top-3 right-4 z-30 rounded-full bg-surface-2 px-3 py-1 text-xs font-medium text-muted shadow-sm">
      {text.saving}
    </p>
  ) : null;
}
