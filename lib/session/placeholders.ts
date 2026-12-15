export interface Person {
  name: string;
  email: string;
}

export type SessionAction = { ok: true } | { ok: false; reason: "unavailable" };

/** Placeholder. Deleting the account will be one Supabase call. */
export function deleteAccount(): SessionAction {
  return { ok: false, reason: "unavailable" };
}
