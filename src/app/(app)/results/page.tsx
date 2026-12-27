import { Suspense } from "react";
import { ResultsContent } from "@/components/results/ResultsContent";
import { AiGate } from "@/components/ai/AiGate";

export default function ResultsPage() {
  return (
    <AiGate allowMcp>
      <Suspense
        fallback={
          <div className="mx-auto max-w-[760px] px-8 py-14">
            <span className="lbl acc">Loading results...</span>
          </div>
        }
      >
        <ResultsContent />
      </Suspense>
    </AiGate>
  );
}
