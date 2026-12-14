import { getServerLang, type LocalizedPageProps } from "@/lib/server-lang";
import { HomePage } from "@/components/pages/home-page";

export default async function Home({ params }: LocalizedPageProps) {
  const serverLang = await getServerLang(params);
  return <HomePage serverLang={serverLang} />;
}
