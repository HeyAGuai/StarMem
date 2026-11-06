export type GitProvider = "github" | "gitlab" | "unknown";

export function gitProvider(repo: string): GitProvider {
  const host = repo.split("/")[0].toLowerCase().split(":")[0];
  if (host === "github.com") return "github";
  if (host === "gitlab.com" || host.includes("gitlab")) return "gitlab";
  return "unknown";
}

export function gitWebUrl(repo: string) {
  const provider = gitProvider(repo);
  if (provider === "unknown") return "";
  return `https://${repo}`;
}

export function gitCommitUrl(repo: string, commit: string) {
  if (!commit) return gitWebUrl(repo);
  const provider = gitProvider(repo);
  if (provider === "github") return `${gitWebUrl(repo)}/commit/${encodeURIComponent(commit)}`;
  if (provider === "gitlab") return `${gitWebUrl(repo)}/-/commit/${encodeURIComponent(commit)}`;
  return "";
}

export function gitFileUrl(repo: string, commit: string, file: string) {
  if (!commit || !file || !gitWebUrl(repo)) return "";
  const provider = gitProvider(repo);
  const path = file.split("/").map(encodeURIComponent).join("/");
  if (provider === "github") return `${gitWebUrl(repo)}/blob/${encodeURIComponent(commit)}/${path}`;
  if (provider === "gitlab") return `${gitWebUrl(repo)}/-/blob/${encodeURIComponent(commit)}/${path}`;
  return "";
}
