/** Up to two letters for the avatar: first and last word of the name, or the first letter of an email. */
export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "?";
  const first = Array.from(words[0])[0] ?? "";
  if (words.length === 1 || words[0].includes("@")) return first.toLocaleUpperCase();
  const last = Array.from(words[words.length - 1])[0] ?? "";
  return (first + last).toLocaleUpperCase();
}

export type AuthReturn = "signed-in" | "signed-out" | "denied" | "error";

/** What the `auth` query value says happened on the way back from Google or from signing out. */
export function authReturn(value: string | null): AuthReturn | null {
  if (value === "signed-in" || value === "signed-out" || value === "denied" || value === "error") return value;
  return null;
}
