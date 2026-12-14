import { getServerLang, type LocalizedPageProps } from "@/lib/server-lang";
import { getProjectsWithSkills } from "@/lib/portfolio-data";
import { ProjectsPage } from "@/components/pages/projects-page";

export default async function ProjectsRoute({ params }: LocalizedPageProps) {
  const serverLang = await getServerLang(params);
  const projects = getProjectsWithSkills(serverLang).map(({ id, title, summary, skills, repoUrl, videoHint }) => ({
    id, title, summary, skills, repoUrl, videoHint,
  }));
  return <ProjectsPage serverLang={serverLang} projects={projects} />;
}
