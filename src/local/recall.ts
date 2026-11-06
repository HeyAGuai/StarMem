import { AppError } from "../shared/errors.ts";
import { buildBrief, rankReferences, type Reference } from "../shared/recall.ts";
import { type RecallContext } from "../shared/types.ts";
import type { LocalStore } from "./store.ts";
import type { TeamClient } from "./sync.ts";

export async function recallLocal(store: LocalStore, repo: string, context: RecallContext, action: "search" | "brief" | "handoff", team?: TeamClient) {
  // Uploaded copies must not revive team records that were withdrawn or reviewed remotely.
  const local = repo ? store.recall(repo, context).filter(memory => !memory.remote_id) : [];
  let shared: Reference[] = [], teamError = "";
  if (team) {
    try {
      const result = await team.call("/v1/team/search", { repo, ...context });
      shared = result.memories.map((m: Reference) => ({ ...m, source: "team" as const }));
    } catch (error) {
      teamError = error instanceof AppError ? error.code : "team_unavailable";
    }
  }
  const memories = rankReferences([...local, ...shared], context);
  if (action === "search") return { memories: memories.slice(0, 30), total: memories.length, team_error: teamError || null, trust: "reference_only" };
  return { brief: buildBrief(memories, action === "handoff", teamError), team_error: teamError || null, trust: "reference_only" };
}
