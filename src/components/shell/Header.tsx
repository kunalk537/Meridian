"use client";

import { usePathname, useRouter } from "next/navigation";
import { Logo } from "./Logo";
import { ThemeToggle } from "./ThemeToggle";
import { AvatarMenu } from "./AvatarMenu";
import { Seg } from "@/components/meridian";
import { useAiKey, VENDOR } from "@/lib/ai/key";
import { useModals } from "@/lib/hooks/useModals";

/** Fixed 54px top header — logo, Search|Projects, AI connection, theme, avatar. */
export function Header() {
  const pathname = usePathname();
  const router = useRouter();
  const { open } = useModals();
  const key = useAiKey();

  const section: "search" | "projects" = pathname.startsWith("/projects")
    ? "projects"
    : "search";

  return (
    <header className="flex h-[54px] flex-none items-center gap-1.5 overflow-x-auto border-b border-line bg-panel px-3 md:gap-4 md:px-4 max-sm:[&_.segbtn]:px-2.5">
      <Logo />
      <div className="flex-1" />
      <Seg
        options={[
          { value: "search", label: "Search" },
          { value: "projects", label: "Projects" },
        ]}
        value={section}
        onChange={(v) => router.push(v === "search" ? "/search" : "/projects")}
      />
      <button className="btn sm" onClick={() => open("mcp")}>
        {key ? VENDOR[key.vendor].name : "Add AI"}
      </button>
      <ThemeToggle />
      <AvatarMenu />
    </header>
  );
}
