"use client";

import { ConnectPanel } from "@/components/ai/ConnectPanel";
import { Modal } from "@/components/meridian";
import { useModals } from "@/lib/hooks/useModals";

export function McpModal() {
  const { isOpen, close } = useModals();
  return <Modal open={isOpen("mcp")} onClose={close} className="max-w-[660px]" title="AI settings"><ConnectPanel /></Modal>;
}
