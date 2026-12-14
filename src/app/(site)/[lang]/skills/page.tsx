import { getServerLang, type LocalizedPageProps } from "@/lib/server-lang";
import { getSkills } from "@/lib/portfolio-data";
import { SkillsPage } from "@/components/pages/skills-page";

export default async function SkillsRoute({ params }: LocalizedPageProps) {
  const serverLang = await getServerLang(params);
  return <SkillsPage serverLang={serverLang} data={getSkills(serverLang)} />;
}
