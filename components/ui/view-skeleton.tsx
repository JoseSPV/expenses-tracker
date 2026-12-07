"use client";

import { useI18n } from "@/i18n/i18n-provider";
import { Spinner } from "./spinner";

/**
 * Placeholder while a section's data loads, from this browser now and from the account later.
 * The text only appears if the wait goes past a moment, so a quick load shows just the shapes.
 */
export function ViewSkeleton() {
  const { dict } = useI18n();

  return (
    <div role="status" aria-busy="true" className="flex flex-col gap-5">
      <p className="flex animate-delayed-in items-center gap-2 text-sm text-muted">
        <Spinner />
        {dict.shell.loading}
      </p>
      <div aria-hidden className="flex animate-pulse flex-col gap-5 motion-reduce:animate-none">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-[repeat(auto-fit,minmax(190px,1fr))] sm:gap-4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-24 rounded-2xl bg-surface-2" />
          ))}
        </div>
        <div className="h-72 rounded-2xl bg-surface-2" />
      </div>
    </div>
  );
}
