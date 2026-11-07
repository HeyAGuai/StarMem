import { AppError } from "../shared/errors.ts";
import { privacyReason, redactValue, safeFile } from "../shared/privacy.ts";
import { sharedMemorySchema, type LocalConfig, type LocalMemory, type MemoryActivity, type ProjectPolicy } from "../shared/types.ts";
import { compatibleAgents } from "./observer.ts";
import { classify, type ModelCall } from "./model.ts";
import type { LocalStore } from "./store.ts";

export function retryDelay(attempt: number) {
  return [60000, 300000, 1800000, 7200000][Math.max(0, attempt - 1)] ?? 21600000;
}

export class TeamClient {
  private cache = new Map<string, { value: ProjectPolicy | null; expires: number }>();
  private lastReconciledAt = 0;
  constructor(public url: string, private key: string | (() => string), private request: typeof fetch = fetch) {}
  async call(path: string, body?: unknown, method?: string): Promise<any> {
    let response: Response;
    try {
      response = await this.request(`${this.url.replace(/\/$/, "")}${path}`, {
        method: method || (body === undefined ? "GET" : "POST"),
        headers: { Authorization: `Bearer ${typeof this.key === "function" ? this.key() : this.key}`, "Content-Type": "application/json" },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal: AbortSignal.timeout(15000),
      });
    } catch { throw new AppError("team_unavailable"); }
    let value: any;
    try { value = await response.json(); } catch { throw new AppError("team_unavailable"); }
    if (!response.ok) {
      if (response.status === 401 || response.status === 403) this.cache.clear();
      throw new AppError(value.error?.code || "team_unavailable", response.status);
    }
    return value;
  }
  async resolve(repo: string, fresh = false): Promise<ProjectPolicy | null> {
    const cached = this.cache.get(repo);
    if (!fresh && cached && cached.expires > Date.now()) return cached.value;
    const value = (await this.call(`/v1/team/projects/resolve?repo=${encodeURIComponent(repo)}`)).project;
    this.cache.set(repo, { value, expires: Date.now() + 600000 });
    return value;
  }
  async reconcile(store: LocalStore) {
    if (this.lastReconciledAt > Date.now() - 300000) return;
    const { retractions } = await this.call("/v1/team/retractions");
    this.lastReconciledAt = Date.now();
    for (const item of retractions) {
      const local = store.get(item.client_memory_id);
      if (local) store.update(local.id, { state: "retracted", reason: "retracted", approved: null, next_retry: null }, "retraction");
    }
  }
}

export class SyncEngine {
  private running = false;
  constructor(private store: LocalStore, private config: () => LocalConfig, private team: TeamClient, private model: ModelCall) {}
  async tick() {
    if (this.running) return;
    this.running = true;
    try {
      try { await this.team.reconcile(this.store); } catch { /* Upload still checks current server authorization. */ }
      for (const memory of this.store.list({ state: "retracted", limit: 200 }).filter(m =>
        m.reason === "retraction_pending" && m.remote_id && (!m.next_retry || m.next_retry <= Date.now()))) {
        try {
          await this.team.call(`/v1/team/memories/${memory.remote_id}/retract`, { reason: "author_retracted" });
          this.store.update(memory.id, { reason: "author_retracted", next_retry: null }, "retraction");
        } catch {
          this.store.update(memory.id, { attempts: memory.attempts + 1, next_retry: Date.now() + retryDelay(memory.attempts + 1) }, "retraction");
        }
      }
      for (const memory of this.store.due()) await this.process(memory);
    } finally { this.running = false; }
  }
  async process(memory: LocalMemory) {
    if (!this.store.claim(memory.id)) return;
    try { await this.processClaimed(this.store.get(memory.id) || memory); }
    finally { this.store.release(memory.id); }
  }
  private async processClaimed(memory: LocalMemory) {
    if (memory.state === "retracted" || memory.state === "local_only" || memory.state === "uploaded") return;
    const localReason = !memory.repo ? "no_project_context"
      : !compatibleAgents.includes(memory.agent as any) ? "agent_not_compatible"
      : null;
    if (localReason) {
      this.store.update(memory.id, { state: "local_only", reason: localReason, next_retry: null, approved: null }, "eligibility");
      return;
    }
    let phase: MemoryActivity["kind"] = "eligibility";
    try {
      const config = this.config();
      if (!config.connected_at) throw new AppError("team_not_configured");
      if (memory.created_at < config.connected_at) {
        this.store.update(memory.id, { state: "local_only", reason: "historical_memory", next_retry: null }, phase);
        return;
      }
      const project = await this.team.resolve(memory.repo, true);
      if (!project) {
        this.store.update(memory.id, { state: "local_only", reason: "repo_not_registered", next_retry: null }, phase);
        return;
      }
      if (memory.created_at < project.joined_at) {
        this.store.update(memory.id, { state: "local_only", reason: "historical_memory", next_retry: null }, phase);
        return;
      }
      let payload = memory.approved;
      if (!payload || payload.policy_version !== project.policy_version) {
        phase = "classification";
        const { title, type, summary, facts, decisions, fixes, constraints, files } = memory;
        const verdict = await classify({ title, type, summary, facts, decisions, fixes, constraints, files }, project, this.model, memory.repo, config.locale);
        if (this.store.get(memory.id)?.state === "retracted") return;
        const context = { project_name: project.name, policy_version: project.policy_version,
          ...("detail" in verdict && verdict.detail ? { decision_detail: verdict.detail } : {}) };
        if (verdict.decision === "local") {
          this.store.update(memory.id, { state: "local_only", reason: verdict.reason, approved: null, next_retry: null }, phase, context);
          return;
        }
        payload = sharedMemorySchema.parse({
          ...verdict.memory, client_memory_id: memory.id, repo: memory.repo, branch: memory.branch, commit: memory.commit,
          agent: memory.agent, created_at: memory.created_at, policy_version: project.policy_version,
        });
        this.store.update(memory.id, { state: "approved", reason: verdict.reason, approved: payload, next_retry: null }, phase, context);
      }
      payload = sharedMemorySchema.parse(redactValue({ ...payload, files: payload.files.filter(safeFile) }));
      if (privacyReason(payload)) throw new AppError("model_unsafe_output");
      if (this.store.get(memory.id)?.state === "retracted") return;
      phase = "upload";
      if (this.config().connected_at !== config.connected_at) throw new AppError("team_not_configured");
      const { results } = await this.team.call("/v1/team/memories/batch", { memories: [payload] });
      const result = results[0];
      if (this.store.get(memory.id)?.state === "retracted") {
        this.store.update(memory.id, { remote_id: result.id, approved: null, reason: "retraction_pending", next_retry: 0 }, "retraction");
        try {
          await this.team.call(`/v1/team/memories/${result.id}/retract`, { reason: "author_retracted" });
          this.store.update(memory.id, { reason: "author_retracted", next_retry: null }, "retraction");
        } catch { /* Retraction remains pending and is retried without reviving the memory. */ }
        return;
      }
      this.store.update(memory.id, { state: result.status === "retracted" ? "retracted" : "uploaded",
        remote_id: result.id, reason: result.status === "retracted" ? "retracted" : "project_knowledge", next_retry: null,
        ...(result.status === "retracted" ? { approved: null } : {}) }, phase);
    } catch (error) {
      if (this.store.get(memory.id)?.state === "retracted") return;
      const code = error instanceof AppError ? error.code : "processing_failed";
      const attempts = memory.attempts + 1;
      this.store.update(memory.id, { state: "failed_retrying", reason: code, attempts,
        next_retry: Date.now() + retryDelay(attempts), ...(code === "invalid_policy" ? { approved: null } : {}) }, phase);
      if (code === "invalid_policy") await this.team.resolve(memory.repo, true).catch(() => {});
    }
  }
  async retract(id: string) {
    const memory = this.store.get(id);
    if (!memory) throw new AppError("not_found", 404);
    if (memory.state === "retracted") return;
    if (memory.remote_id) await this.team.call(`/v1/team/memories/${memory.remote_id}/retract`, { reason: "author_retracted" });
    this.store.update(id, { state: "retracted", reason: "author_retracted", approved: null, next_retry: null }, "retraction");
  }
}
