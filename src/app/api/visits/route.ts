import { database } from "@/lib/db/client";
import { recordVisit, visitCount } from "@/lib/db/interactions";
import { handle, inputText, InputError, json, pageName, readBody } from "@/lib/interaction-api";

export async function GET(request: Request) {
  return handle(async () => {
    const page = pageName(new URL(request.url).searchParams.get("page") ?? "home");
    return json(await visitCount(database(), page));
  });
}

export async function POST(request: Request) {
  return handle(async () => {
    const body = await readBody(request);
    const page = pageName(body.page);
    const sessionId = inputText(body.sessionId, "sessionId", 64);
    if (!/^[a-zA-Z0-9-]+$/.test(sessionId)) throw new InputError("Invalid sessionId.");
    return json(await recordVisit(database(), page, sessionId));
  });
}
