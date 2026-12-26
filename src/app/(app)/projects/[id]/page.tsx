import { BomPage } from "@/components/projects/BomPage";

export default async function ProjectDetailPage({ params }: { params: Promise<{ id: string }> }) {
  return <BomPage id={(await params).id} />;
}
