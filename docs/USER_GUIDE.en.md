# StarMem User Guide

## 1. Accounts and Team

On the first deployment, enter the administrator name, email and a password of at
least 12 characters. Select Continue, then enter the team name and setup token
provided by the deployment administrator. Going back preserves entered values.
An initialized team shows the sign-in form.
Team administrators create accounts under Members > Account > Create account.
The account list supports editing names, emails and roles, resetting passwords,
disabling/enabling and deleting accounts. You cannot disable, delete or demote yourself.
Disabling, deleting or resetting a password revokes existing sessions and device access.
Re-enabled users must sign in again. Deletion retains existing team memories and audit records.

| Credential | Purpose |
|---|---|
| Account password | Website sign-in |
| Setup token | One-time team initialization |
| Device key | Connect one member computer |
| Model key | Call models locally |

An account password cannot replace a setup token.
Local development without a configured token allows this field to be empty.
Production deployments require a setup token.

## 2. Projects, Repositories and Members

1. Open Projects > New project and enter its name and description.
2. Run `git remote get-url origin` in each business repository.
3. Register the origin under Repositories > Add repository. HTTPS and SSH work.
4. Register each repository separately for projects spanning several repositories.
5. Create member accounts, then add those accounts to the selected project.

Having an account does not grant project access. Team administrators also need
project membership to read project memories. Register Git origins, not local paths.
Project grants and removals update signed-in local and team pages immediately.
Removing access clears the project's shared list and any open detail.

Project administrators can configure a proxy separately for each repository.
The cloud server uses it to reach GitHub/GitLab; the proxy must be reachable from
the cloud server and does not change a member's local network. Proxy credentials
are encrypted at rest. The deployment administrator must set
`STARMEM_PROXY_ENCRYPTION_KEY` before credentials can be saved. A URL without
credentials does not require this key.

## 3. Local Installation and Connection

Install Git, Bun 1.3+ and Node.js 20+. You need read access to this private repository.

```sh
git clone https://github.com/YOUR_ORG/StarMem.git
cd StarMem
bun install --frozen-lockfile
bun run build
bun run start
```

Keep the service running and open http://127.0.0.1:37720. The local dashboard only
listens on loopback and does not require website sign-in.

1. Ask the administrator to create your account and assign its projects.
2. Click Sign in to team in the local dashboard. Enter https://starmem.example.com/starmem/, your email and password.
3. Assigned projects, background sync and MCP use your account automatically. No manual device key is required. Login survives service restarts; signing out disconnects synchronization.

Local memory details explain sharing decisions and missing information. Insufficient context and project relevance are business judgments, not mandatory privacy labels. Older records without explanations can be classified again using the configured model.

To override a relevance decision, open a local-only memory and choose **Share manually**. Select an authorized project and repository, edit the sharing copy, review its complete redacted preview, then confirm. This flow does not call a model. It supports individual old memories, manual notes and records without a repository. Original content, creation time and source are retained. Automatic historical uploads remain disabled. Retries reconcile uncertain submissions without duplicates or reviving retracted memories.
4. The default source is Local service API. It only uses independently
   callable API environment settings available to the StarMem local service; it
   does not read Codex/Claude's internal model selection.
5. If the Agent only has a subscription session, StarMem cannot reuse that
   login and reports an error. Select Custom API and enter a
   model URL, name, API type and key instead.
6. Save and check the connection and model configuration status.

Model keys and account sessions stay local; passwords are not stored. Empty model key fields preserve existing keys. Sign out before switching teams.
Automatic mode reads `OPENAI_API_KEY` and `OPENAI_MODEL` from the StarMem local
service environment. Use `STARMEM_HOST_MODEL_BASE_URL` and
`STARMEM_HOST_MODEL_NAME` for an OpenAI-compatible endpoint. A subscription
login is not an API credential.
Memories predating team connection or project membership do not upload.
Manually created notes stay local.

## 4. Agents and MCP

MCP exposes read-only `project_search`, `project_brief`, and `project_handoff`. MCP alone does not
collect sessions. Replace the absolute path below and adapt this generic stdio
example to your client. Bun must be on the client PATH. Run MCP in the target Git
repository so its origin identifies the project.

```json
{
  "mcpServers": {
    "starmem": {
      "command": "/ABSOLUTE/PATH/TO/StarMem/bin/starmem",
      "args": ["mcp"]
    }
  }
}
```

The repository includes `.claude-plugin/plugin.json`, `.codex-plugin/plugin.json`
and `plugin/hooks/`. Automatic collection also needs Hooks, the local service and
a model. Check your client's version and supported plugin format before installing.
Avoid enabling duplicate session collection plugins in the same Agent.

You can give the following request to an AI to help configure StarMem MCP, Hooks
and the summary model on this computer:

```text
Please deploy and configure StarMem's cloud service and the local service, session Hooks, read-only MCP and summary model on this computer.

StarMem's GitHub source repository is https://github.com/YOUR_ORG/StarMem.git. This is the code repository (if private, use existing GitHub access), not the team server URL. First inspect README.md and docs/DEPLOYMENT.md and follow the project's deployment procedure. Before deploying, verify the current live version and create a database backup. Preserve the server's .env, .starmem, backups and database volume; do not run destructive data-removal commands. Continue only if secure SSH access is already available in this environment. Do not ask me to send SSH passwords, private keys, tokens or other credentials in chat. If secure server access is unavailable, stop and tell me what I need to do locally.

Set the team server address to: xxx. Here xxx means the complete HTTPS service URL (including its path) of the StarMem cloud team service, for example https://starmem.example.com/starmem/. It is not the GitHub source repository, a Git project origin, or the local address http://127.0.0.1:37720. If xxx is still a placeholder or the URL is unclear, ask me for the real address first.

After verifying the cloud deployment, install or update StarMem locally from that GitHub repository. Check the current Agent's supported MCP and Hooks format. Back up any existing config before editing, change only StarMem-related entries, and avoid enabling duplicate session collection plugins in the same Agent.

Guide me to open the local StarMem dashboard at http://127.0.0.1:37720 and sign in with the team URL, email and password to access assigned projects. No manual device key is required. Then select a summary model source in Settings. If the local service has no independently callable model API, explain that a subscription session is not an API credential and have me enter the model API URL, model name, API type and API key directly in local Settings. Do not ask me to send passwords or API keys in chat. Never put secrets in MCP config, commands, logs or the team server; keep them in local settings only.

Then configure StarMem MCP and required Hooks for this repository using the client's supported format. Ensure MCP runs in the target repository directory. After restarting the Agent, verify project_search, project_brief and project_handoff, and explain how to confirm a new session creates a local summary and reaches the upload queue. Stop and let me handle any login or secret-entry step in the local UI.
```

Event contracts and simulated pipelines have passed tests. Real Claude/Codex
client installation remains unverified. This is not a verified one-command installer.

## 5. Daily Use

Use **Local project** in the sidebar to filter private memories without signing in. After signing in,
the upload queue uses the same local project selection.
Memories with the same Git repository belong to one local project. Records without a repository are grouped
by source directory; records without either source are **Unassigned**. The selection survives reloads and
is saved separately from the team project. Lists, statistics and pagination follow the selected scope.
New notes belong to the selected project; **All local projects** retains the service directory as the
default destination for new notes. Select a repository project to open its project handoff.

1. Browse Private memories locally and inspect classification and retry states in Upload queue.
2. Select a project on the team website and search Project memories.
3. Authors can retract their memories. Project administrators can delete project memories.
4. Open Activity in local memory details for capture, summary, privacy scope, classification,
   upload and retry records. Earlier processing history is not reconstructed. Team Activity
   retains new review records.
5. Save validity, evidence, execution stage and notes in memory details. Each new review
   keeps a snapshot in Activity. Review & evolution links to replacement and predecessor memories.
6. Locally, Check file changes compares related files with the recorded commit, including
   working changes. Changes recommend review without automatically changing validity.
   Missing commits, files or matching local repositories produce an unknown result.

Session start uses the same validity filters and ranking as MCP, with current branch and
safe changed file names as context. Uploaded memories are returned only by team search.
When the team is unavailable, only valid unuploaded local memories remain available and
the brief reports the team query failure.

Structured summaries passing redaction checks and model sharing classification upload.
An upgrade requeues project summaries previously blocked as private or sensitive once,
while retaining membership, join-time and retraction restrictions. Text already discarded
by earlier rules cannot be recovered. Raw sessions, prompts and tool outputs are not sent to the
team server. Retraction removes online content; older backups expire on schedule.

Summary requests use stable anonymous cache keys. Each session waits at least two minutes
between summaries; tool-only batches wait five minutes. Pending events remain queued.
Each new batch is limited to 8,000 UTF-8 bytes, preserving the start and end of truncated content.
If fewer than half the input tokens keep hitting the cache, or cache usage is missing, subsequent
requests use at most 4,000 UTF-8 bytes of recent observations instead of raw tool history.
Fresh prefixes get one warm-up reuse opportunity before another compaction.
Privacy checks do not inherit session markers. Paths, contact details and environment-file
information are redacted before classification. Private project facts are retained while
credentials, passwords and personal identifiers are masked. Upstream cache hits are not guaranteed.
Run `bun scripts/verify-model-cache.ts --live` for three paid synthetic requests that print only usage.

## 6. Troubleshooting

| Symptom | Check |
|---|---|
| Missing project | Ask an administrator to add project membership |
| No shared memories | Git origin, repository registration, membership, local connection and model |
| Invalid device key | Account ownership, key revocation and account status |
| Model not configured | Model URL, name and personal key in local Settings |
| Host model unavailable | If the host only has a subscription session, configure an independently callable API under Custom API |
| Cloud Git service unreachable | Set a proxy for that repository in the cloud Repositories view; verify the URL is reachable from the cloud server |
| Cannot save proxy credentials | Ask the deployment administrator to set `STARMEM_PROXY_ENCRYPTION_KEY` |
| Repeated retries | Read the local record reason, fix configuration, then Retry |
| Incorrect setup token | Ask the deployment administrator for the token |

Retry backoff: 1 minute, 5 minutes, 30 minutes, 2 hours, then every 6 hours.
Failures never bypass sharing classification. When asking for help, share the
error code, time and page. Never share passwords, keys or complete raw sessions.
