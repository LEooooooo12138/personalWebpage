import { database } from "@/lib/db/client";
import { projectTotals } from "@/lib/db/interactions";
import { handle, json } from "@/lib/interaction-api";
import { getProjectsWithSkills } from "@/lib/portfolio-data";

export async function GET(request: Request) {
  return handle(async () => {
    const lang = new URL(request.url).searchParams.get("lang") || "en";
    const totals = await projectTotals(database());
    const projects = getProjectsWithSkills(lang).map((project) => ({
      ...project, claps: totals[project.id] ?? 0,
    }));
    return json(projects);
  });
}
