import { AppError } from "../shared/errors.ts";
import { gitCommitUrl, gitProvider, gitWebUrl, type GitProvider } from "../shared/git.ts";
import { repositoryRequest } from "./proxy.ts";

export function gitIntegration(repo: string, proxy: { proxy_url?: string; proxy_credentials?: string } = {}) {
  const provider = gitProvider(repo);
  return { repo, provider, url: gitWebUrl(repo), configured: provider === "github" ? !!process.env.STARMEM_GITHUB_TOKEN : provider === "gitlab" ? !!process.env.STARMEM_GITLAB_TOKEN : false,
    proxy_url: proxy.proxy_url || "", proxy_configured: !!proxy.proxy_url };
}

function parts(repo: string) {
  const [host, ...path] = repo.split("/");
  if (!host || path.length < 2) throw new AppError("invalid_input");
  return { host, path: path.join("/") };
}

export async function fetchCommit(repo: string, commit: string, proxy: { proxy_url?: string; proxy_credentials?: string } = {}, request: typeof fetch = fetch) {
  const provider = gitProvider(repo);
  if (!commit || provider === "unknown") return { ...gitIntegration(repo, proxy), commit, title: "", author: "", source_url: gitCommitUrl(repo, commit) };
  const { host, path } = parts(repo);
  const headers: Record<string, string> = { Accept: "application/json", "User-Agent": "StarMem" };
  let url = "";
  if (provider === "github") {
    url = `https://api.github.com/repos/${path}/commits/${encodeURIComponent(commit)}`;
    if (process.env.STARMEM_GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.STARMEM_GITHUB_TOKEN}`;
  } else {
    const apiHost = host === "gitlab.com" ? "gitlab.com" : host;
    url = `https://${apiHost}/api/v4/projects/${encodeURIComponent(path)}/repository/commits/${encodeURIComponent(commit)}`;
    if (process.env.STARMEM_GITLAB_TOKEN) headers["PRIVATE-TOKEN"] = process.env.STARMEM_GITLAB_TOKEN;
  }
  let response: Response;
  try { response = await repositoryRequest(proxy, request)(url, { headers, signal: AbortSignal.timeout(15000) }); }
  catch { throw new AppError("git_integration_unavailable"); }
  if (!response.ok) throw new AppError("git_integration_unavailable", response.status === 404 ? 404 : 502);
  let data: any;
  try { data = await response.json(); } catch { throw new AppError("git_integration_unavailable"); }
  return {
    ...gitIntegration(repo, proxy), commit, title: provider === "github" ? data.commit?.message || "" : data.title || "",
    author: provider === "github" ? data.commit?.author?.name || "" : data.author_name || "",
    source_url: gitCommitUrl(repo, commit),
  };
}

export function gitProviderLabel(provider: GitProvider) {
  return provider === "github" ? "GitHub" : provider === "gitlab" ? "GitLab" : "Git";
}
