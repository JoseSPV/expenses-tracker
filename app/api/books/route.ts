import { readBooksOverview } from "@/lib/books/book-reads";

/** The signed-in person's books and pending invitations. */
export async function GET() {
  return Response.json(await readBooksOverview(), { headers: { "Cache-Control": "no-store" } });
}
