import { database } from "@/lib/db/client";
import { listNotes, submitNote } from "@/lib/db/interactions";
import { handle, inputText, InputError, json, noteCursor, readBody, submissionId } from "@/lib/interaction-api";

export async function GET(request: Request) {
  return handle(async () => {
    const params = new URL(request.url).searchParams;
    // Preserve the array response for callers using the original endpoint.
    if (!params.has("limit") && !params.has("cursor")) {
      return json((await listNotes(database(), 500)).items);
    }
    const limit = params.get("limit") ?? "20";
    if (!/^(?:[1-9]\d?|100)$/.test(limit)) throw new InputError("Invalid limit.");
    const cursor = noteCursor(params.get("cursor"));
    return json(await listNotes(database(), Number(limit), cursor));
  });
}

export async function POST(request: Request) {
  return handle(async () => {
    const body = await readBody(request);
    const author = inputText(body.author ?? "", "author", 24) || "Anonymous";
    const message = inputText(body.message, "message", 160);
    if (!message) throw new InputError("Message must not be empty.");
    const requestId = submissionId(body.requestId);
    const { note, created } = await submitNote(database(), requestId, author, message);
    return json(note, created ? 201 : 200);
  });
}
