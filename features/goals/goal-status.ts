/**
 * Goals use color only to show state: primary while in progress, success once reached.
 * The stored per-goal color is no longer shown, so the page stays calm with many goals.
 */
export function goalBarColor(done: boolean): string {
  return done ? "var(--color-success)" : "var(--color-primary)";
}
