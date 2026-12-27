/** An AI part search: what is stored and shown. */
import type { ComponentResult } from "@/lib/domain/models";

export interface Question { question: string; why?: string; options: string[]; multiple?: boolean }
export interface Pick { label: string; why: string; tradeoff?: string; confirm: string[]; part: ComponentResult }

export type NewEvent =
  | { kind: "step"; body: { text: string } }
  | { kind: "question"; body: { intro?: string; questions: Question[] } }
  | { kind: "answer"; body: { answers: { question: string; answer: string }[] } }
  | { kind: "message"; body: { text: string } }
  | { kind: "reply"; body: { text: string } }
  | { kind: "picks"; body: { summary: string; assumptions: string[]; picks: Pick[]; browse?: string } };
export type AiEvent = NewEvent & { id: number; search_id: string; created_at: string };

export interface AiSearch { id: string; user_id: string; request: string; context: string | null; created_at: string }
export interface AiThread { search: AiSearch; events: AiEvent[] }
/** Whether the user's own assistant has connected over MCP. */
export interface McpStatus { connected: boolean; client: string | null }

/** Whose turn it is: the AI's until it has asked, answered or picked. */
export function waitingForAi(events: NewEvent[]): boolean {
  const last = events.at(-1)?.kind;
  return last !== "question" && last !== "picks" && last !== "reply";
}
