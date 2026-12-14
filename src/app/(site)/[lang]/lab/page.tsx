import { getServerLang, type LocalizedPageProps } from "@/lib/server-lang";
import { LabPage } from "@/components/pages/lab-page";

export default async function LabRoute({ params }: LocalizedPageProps) {
  const serverLang = await getServerLang(params);
  return <LabPage serverLang={serverLang} />;
}
