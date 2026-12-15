import type { Dictionary } from "@/i18n/types";
import type { BooksProblem } from "@/lib/books/shared-books";

/** What the person reads when a book action is refused. */
export function problemText(reason: BooksProblem, text: Dictionary["books"], context: "accept" | "create" | "invite" | "other" = "other"): string {
  switch (reason) {
    case "full":
      return context === "invite" ? text.bookFull : context === "accept" ? text.acceptFull : text.full;
    case "member":
      return text.alreadyMember;
    case "invalid":
      return context === "invite" ? text.inviteNeedsEmail : context === "create" ? text.needsName : text.failed;
    case "notFound":
      return context === "accept" ? text.inviteGone : text.failed;
    case "forbidden":
      return text.forbidden;
    default:
      return text.failed;
  }
}
