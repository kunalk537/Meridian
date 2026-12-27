import { notFound } from "next/navigation";
import { AskThread } from "@/components/ai/AskThread";
import { getAiThread } from "@/lib/data/ai";

export default async function AskPage({ params }: { params: Promise<{ id: string }> }) {
  const thread = await getAiThread((await params).id);
  if (!thread) notFound();
  return <AskThread initial={thread} />;
}
