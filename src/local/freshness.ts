import { changedFiles, gitContext } from "../shared/repo.ts";
import { safeFile } from "../shared/privacy.ts";
import type { LocalMemory } from "../shared/types.ts";

export function checkMemoryFiles(memory: LocalMemory) {
  const checked_at = Date.now();
  const unknown = { status: "unknown" as const, files: [] as string[], checked_at };
  if (!memory.commit || !memory.files.length || !memory.repo) return unknown;
  const context = gitContext(memory.cwd);
  if (context.repo !== memory.repo) return unknown;
  const changed = changedFiles(context.root, memory.commit);
  if (!changed) return unknown;
  const files = memory.files.filter(file => safeFile(file) && changed.includes(file));
  return { status: files.length ? "changed" as const : "unchanged" as const, files, checked_at };
}
