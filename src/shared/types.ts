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
export const manualSharedMemorySchema = sharedMemorySchema.extend({ agent: z.enum(["claude", "codex", "manual"]) });
export const decisionDetailSchema = z.object({
  explanation: z.string().trim().min(1).max(1200),
  evidence: z.array(z.string().max(500)).max(6).default([]),
  missing_context: z.array(z.string().max(500)).max(6).default([]),
}).strict();
export type DecisionDetail = z.infer<typeof decisionDetailSchema>;
export type QueueState = typeof queueStates[number];
export const memoryReviewSchema = z.object({
  validity: z.enum(["active", "needs_review", "superseded"]).default("active"),
  superseded_by: z.uuid().nullable().default(null),
  evidence: z.enum(["unspecified", "requirement", "proposal", "hypothesis", "verified"]).default("unspecified"),
  stage: z.enum(["unknown", "modified", "tested", "committed", "deployed"]).default("unknown"),
  feedback: z.enum(["none", "helpful", "inaccurate", "outdated"]).default("none"),
  correction: z.string().max(2000).default(""),
  note: z.string().max(1000).default(""),
}).strict().refine(v => (v.validity === "superseded") === (v.superseded_by !== null), { message: "invalid_replacement" });
export type MemoryReview = z.infer<typeof memoryReviewSchema> & { reviewed_at: number | null; verified_at: number | null };
export const defaultReview: MemoryReview = { ...memoryReviewSchema.parse({}), reviewed_at: null, verified_at: null };
export interface MemoryActivity {
  id: string;
  kind: "capture" | "summary" | "privacy" | "eligibility" | "classification" | "upload" | "retry" | "retraction" | "review" | "freshness";
  status: string;
  reason: string;
  created_at: number;
  privacy_scope?: "event" | "history" | "output" | "content";
  next_retry?: number | null;
  attempts?: number;
  review?: MemoryReview;
  files?: string[];
  decision_detail?: DecisionDetail;
  project_name?: string;
  policy_version?: number;
}
export const recallContextSchema = z.object({
  q: z.string().max(200).default(""),
  files: z.array(z.string().max(300)).max(20).default([]),
  branch: z.string().max(200).default(""),
  type: z.enum(memoryTypes).optional(),
});
export type RecallContext = z.infer<typeof recallContextSchema>;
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
  manual_share_pending?: boolean;
  review: MemoryReview;
}
export interface ProjectPolicy {
  id: string;
  name: string;
  joined_at: number;
  policy_version: number;
  policy_prompt: string;
  repos: string[];
  description?: string;
}
export interface RepositoryPolicy {
  repo: string;
  proxy_url: string;
  proxy_configured: boolean;
}
export interface ModelConfig {
  source: "auto" | "api";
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
