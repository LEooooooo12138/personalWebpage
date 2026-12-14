import { database } from "@/lib/db/client";
import { projectTotals } from "@/lib/db/interactions";
import { handle, json } from "@/lib/interaction-api";

export async function GET() {
  return handle(async () => json(await projectTotals(database()), 200, 20));
}
