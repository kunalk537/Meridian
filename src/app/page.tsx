import { redirect } from "next/navigation";
import { LandingPage } from "@/components/landing/LandingPage";
import { isLocalMode } from "@/lib/local/store";

export default function RootPage() {
  if (isLocalMode()) redirect("/search"); // running it yourself: no pitch needed
  return <LandingPage />;
}
