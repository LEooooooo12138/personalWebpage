import { getServerLang, type LocalizedPageProps } from "@/lib/server-lang";
import { getExperiences } from "@/lib/portfolio-data";
import { narrativeEn, narrativeZh } from "@/lib/experience-narrative";
import { ExperiencePage } from "@/components/pages/experience-page";

export default async function ExperienceRoute({ params }: LocalizedPageProps) {
  const serverLang = await getServerLang(params);
  const narratives = serverLang === "zh" ? narrativeZh : narrativeEn;
  const byYear = new Map(narratives.map((entry) => [entry.year, entry]));
  const items = getExperiences(serverLang).map(({ id, year, title, description, note, skills }) => ({
    id, year, title, description, note, skills, narrative: byYear.get(year),
  }));

  return <ExperiencePage serverLang={serverLang} items={items} />;
}
