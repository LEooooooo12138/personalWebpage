import { database } from "@/lib/db/client";
import { submitClaps } from "@/lib/db/interactions";
import { handle, InputError, json, readBody, submissionId } from "@/lib/interaction-api";
import { getProject } from "@/lib/portfolio-data";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const { id } = await context.params;
    if (!getProject(id)) throw new InputError("Project not found.", 404);
    const { amount = 1, batchId } = await readBody(request);
    if (typeof amount !== "number" || !Number.isInteger(amount) || amount < 1 || amount > 20) {
      throw new InputError("Expected an integer amount between 1 and 20.");
    }
    const key = submissionId(batchId);
    return json(await submitClaps(database(), id, key, amount));
  });
}
