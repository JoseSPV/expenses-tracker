import type { NextRequest } from "next/server";
import { readSignedInBook } from "@/lib/books/book-reads";

/** The signed-in book, whole. `?id=` asks for one book, `?name=` names the first one if it has to be created. */
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const result = await readSignedInBook(params.get("name") ?? "", params.get("id") ?? undefined);
  return Response.json(result, { headers: { "Cache-Control": "no-store" } });
}
