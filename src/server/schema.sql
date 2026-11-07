CREATE TABLE IF NOT EXISTS teams (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  created_at BIGINT NOT NULL
);
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  team_id TEXT NOT NULL REFERENCES teams(id),
  email TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin','member')),
  locale TEXT NOT NULL DEFAULT 'zh-CN',
  disabled BOOLEAN NOT NULL DEFAULT FALSE,
  created_at BIGINT NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  expires_at BIGINT NOT NULL
);
ALTER TABLE users ADD COLUMN IF NOT EXISTS deleted_at BIGINT;
CREATE TABLE IF NOT EXISTS devices (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  name TEXT NOT NULL,
  key_hash TEXT NOT NULL UNIQUE,
  key_suffix TEXT NOT NULL,
  created_at BIGINT NOT NULL,
  revoked_at BIGINT
);
CREATE TABLE IF NOT EXISTS projects (
  id TEXT PRIMARY KEY,
  team_id TEXT NOT NULL REFERENCES teams(id),
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  policy_prompt TEXT NOT NULL DEFAULT '',
  policy_version INTEGER NOT NULL DEFAULT 1,
  created_at BIGINT NOT NULL
);
CREATE TABLE IF NOT EXISTS project_members (
  project_id TEXT NOT NULL REFERENCES projects(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  role TEXT NOT NULL CHECK (role IN ('admin','member')),
  joined_at BIGINT NOT NULL,
  PRIMARY KEY (project_id,user_id)
);
CREATE TABLE IF NOT EXISTS repositories (
  repo TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id),
  proxy_url TEXT NOT NULL DEFAULT '',
  proxy_credentials TEXT NOT NULL DEFAULT ''
);
ALTER TABLE repositories ADD COLUMN IF NOT EXISTS proxy_url TEXT NOT NULL DEFAULT '';
ALTER TABLE repositories ADD COLUMN IF NOT EXISTS proxy_credentials TEXT NOT NULL DEFAULT '';
CREATE TABLE IF NOT EXISTS memories (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  device_id TEXT NOT NULL REFERENCES devices(id),
  client_memory_id TEXT NOT NULL,
  repo TEXT NOT NULL,
  branch TEXT NOT NULL,
  commit_sha TEXT NOT NULL,
  agent TEXT NOT NULL CHECK (agent IN ('claude','codex','manual')),
  content JSONB NOT NULL,
  policy_version INTEGER NOT NULL,
  created_at BIGINT NOT NULL,
  uploaded_at BIGINT NOT NULL,
  UNIQUE (device_id,client_memory_id)
);
CREATE INDEX IF NOT EXISTS memories_project_date ON memories(project_id,created_at DESC);
ALTER TABLE memories DROP CONSTRAINT IF EXISTS memories_agent_check;
ALTER TABLE memories ADD CONSTRAINT memories_agent_check CHECK (agent IN ('claude','codex','manual'));
CREATE TABLE IF NOT EXISTS memory_reviews (
  memory_id TEXT PRIMARY KEY REFERENCES memories(id) ON DELETE CASCADE,
  content JSONB NOT NULL,
  reviewer_id TEXT NOT NULL REFERENCES users(id)
);
CREATE TABLE IF NOT EXISTS memory_review_history (
  sequence BIGSERIAL PRIMARY KEY,
  id TEXT NOT NULL UNIQUE,
  memory_id TEXT NOT NULL REFERENCES memories(id) ON DELETE CASCADE,
  content JSONB NOT NULL,
  reviewer_id TEXT NOT NULL REFERENCES users(id),
  created_at BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS review_history_memory ON memory_review_history(memory_id,sequence);
CREATE TABLE IF NOT EXISTS memory_sources (
  id TEXT PRIMARY KEY,
  memory_id TEXT NOT NULL REFERENCES memories(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('repository','commit','file','pull_request','issue','url')),
  locator TEXT NOT NULL,
  title TEXT NOT NULL DEFAULT '',
  url TEXT NOT NULL,
  created_at BIGINT NOT NULL,
  UNIQUE (memory_id,kind,locator)
);
CREATE INDEX IF NOT EXISTS memory_sources_memory ON memory_sources(memory_id);
CREATE TABLE IF NOT EXISTS memory_conflicts (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  memory_a TEXT NOT NULL REFERENCES memories(id) ON DELETE CASCADE,
  memory_b TEXT NOT NULL REFERENCES memories(id) ON DELETE CASCADE,
  reason TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('open','confirmed','resolved','ignored')) DEFAULT 'open',
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at BIGINT NOT NULL,
  resolved_at BIGINT,
  UNIQUE (memory_a,memory_b)
);
CREATE INDEX IF NOT EXISTS memory_conflicts_project ON memory_conflicts(project_id,status,created_at DESC);
CREATE TABLE IF NOT EXISTS work_items (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('task','risk')),
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL CHECK (status IN ('open','in_progress','done','wont_do')) DEFAULT 'open',
  priority TEXT NOT NULL CHECK (priority IN ('low','medium','high','critical')) DEFAULT 'medium',
  owner TEXT NOT NULL DEFAULT '',
  due_date TEXT NOT NULL DEFAULT '',
  repo TEXT NOT NULL DEFAULT '',
  memory_id TEXT REFERENCES memories(id) ON DELETE SET NULL,
  source_url TEXT NOT NULL DEFAULT '',
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS work_items_project ON work_items(project_id,status,priority,updated_at DESC);
CREATE TABLE IF NOT EXISTS retractions (
  memory_id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id),
  device_id TEXT NOT NULL REFERENCES devices(id),
  client_memory_id TEXT NOT NULL,
  actor_id TEXT NOT NULL REFERENCES users(id),
  reason TEXT NOT NULL,
  created_at BIGINT NOT NULL,
  UNIQUE (device_id,client_memory_id)
);
CREATE TABLE IF NOT EXISTS audit (
  id TEXT PRIMARY KEY,
  project_id TEXT REFERENCES projects(id),
  actor_id TEXT NOT NULL REFERENCES users(id),
  target_id TEXT NOT NULL,
  action TEXT NOT NULL,
  reason TEXT NOT NULL,
  created_at BIGINT NOT NULL
);
