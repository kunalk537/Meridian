import { SearchHero } from "@/components/search/SearchHero";
import { HomePanels } from "@/components/search/HomePanels";

export default function SearchPage() {
  return (
    <div className="mx-auto max-w-[1080px] px-4 py-6 md:px-8">
      <SearchHero />
      <HomePanels />
    </div>
  );
}
