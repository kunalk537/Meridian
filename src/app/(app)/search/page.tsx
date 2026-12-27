import { SearchHero } from "@/components/search/SearchHero";
import { HomePanels } from "@/components/search/HomePanels";
import { AiGate } from "@/components/ai/AiGate";

export default function SearchPage() {
  return (
    <AiGate>
      <div className="mx-auto max-w-[1080px] px-4 py-6 md:px-8">
        <SearchHero />
        <HomePanels />
      </div>
    </AiGate>
  );
}
