import { z } from "zod";

export const memoryTypes = ["bugfix", "feature", "refactor", "change", "discovery", "decision", "constraint", "summary"] as const;
export const queueStates = ["pending_classification", "approved", "uploaded", "local_only", "retracted", "failed_retrying"] as const;
const textList = z.array(z.string().max(2000)).max(40).default([]);

export const memoryContentSchema = z.object({
  title: z.string().min(1).max(200),
  type: z.enum(memoryTypes),
  summary: z.string().min(1).max(6000),
  facts: textList,
  decisions: textList,
  fixes: textList,
  constraints: textList,
  files: z.array(z.string().max(300)).max(60).default([]),
}).strict();

export const sharedMemorySchema = memoryContentSchema.extend({
  client_memory_id: z.uuid(),
  repo: z.string().min(3).max(500),
  branch: z.string().max(200),
  commit: z.string().max(64),
  agent: z.enum(["claude", "codex"]),
  created_at: z.number().int().positive(),
  policy_version: z.number().int().positive(),
}).strict();

export type MemoryContent = z.infer<typeof memoryContentSchema>;
export type SharedMemory = z.infer<typeof sharedMemorySchema>;
export type QueueState = typeof queueStates[number];
export interface LocalMemory extends MemoryContent {
  id: string;
  repo: string;
  cwd: string;
  branch: string;
  commit: string;
  agent: string;
  session_id: string;
  created_at: number;
  state: QueueState;
  reason: string;
  attempts: number;
  next_retry: number | null;
  remote_id: string | null;
  approved: SharedMemory | null;
}
export interface ProjectPolicy {
  id: string;
  name: string;
  joined_at: number;
  policy_version: number;
  policy_prompt: string;
  repos: string[];
}
export interface ModelConfig {
  base_url: string;
  model: string;
  api: "chat" | "responses";
  reasoning: "none" | "low" | "medium" | "high";
}
export interface LocalConfig {
  team_url: string;
  model: ModelConfig;
  locale: "zh-CN" | "en-US";
  connected_at: number | null;
}
