import type { Dictionary } from "@/i18n/types";
import type { CloudImportResult } from "@/lib/books/cloud-book";

export function trialImportMessage(result: CloudImportResult, text: Dictionary["data"]): string {
  if (result === "imported") return text.imported;
  if (result === "notEmpty") return text.importNotEmpty;
  if (result === "failed") return text.importFailed;
  return text.importNothing;
}
