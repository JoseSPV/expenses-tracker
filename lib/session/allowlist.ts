/**
 * The form of an email used to compare two addresses: trimmed and lower case. A Gmail address
 * also drops dots and anything after "+" in the name, and googlemail.com becomes gmail.com,
 * because Google delivers all of those to the same account and signs in with any of them.
 */
export function emailKey(email: string): string {
  const address = email.trim().toLowerCase();
  const at = address.lastIndexOf("@");
  if (at < 1) return address;
  const domain = address.slice(at + 1);
  if (domain !== "gmail.com" && domain !== "googlemail.com") return address;
  const name = address.slice(0, at).split("+")[0].replaceAll(".", "");
  return name ? `${name}@gmail.com` : address;
}

/** Whether this Google email may keep a session. An empty list allows nobody. */
export function isAllowedEmail(email: string, list: string | undefined): boolean {
  const candidate = emailKey(email);
  if (!candidate || !list) return false;
  return list
    .split(",")
    .map((item) => emailKey(item))
    .filter((item) => item.length > 0)
    .includes(candidate);
}
