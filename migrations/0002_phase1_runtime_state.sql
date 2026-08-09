ALTER TABLE project_settings ADD COLUMN access_enabled INTEGER NOT NULL DEFAULT 0;
ALTER TABLE project_settings ADD COLUMN runtime_status TEXT NOT NULL DEFAULT 'unknown' CHECK (runtime_status IN ('unknown', 'running', 'stopped', 'missing', 'error'));
ALTER TABLE project_settings ADD COLUMN last_status_checked_at TEXT NOT NULL DEFAULT '';

ALTER TABLE deployments ADD COLUMN github_run_id TEXT NOT NULL DEFAULT '';
ALTER TABLE deployments ADD COLUMN github_run_url TEXT NOT NULL DEFAULT '';
ALTER TABLE deployments ADD COLUMN completed_at TEXT NOT NULL DEFAULT '';

CREATE TABLE IF NOT EXISTS project_runtime_states (
  project_id TEXT PRIMARY KEY,
  worker_name TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'unknown' CHECK (status IN ('unknown', 'running', 'stopped', 'missing', 'error')),
  worker_exists INTEGER NOT NULL DEFAULT 0,
  route_exists INTEGER NOT NULL DEFAULT 0,
  route_id TEXT NOT NULL DEFAULT '',
  route_pattern TEXT NOT NULL DEFAULT '',
  hostname TEXT NOT NULL DEFAULT '',
  access_enabled INTEGER NOT NULL DEFAULT 0,
  access_app_id TEXT NOT NULL DEFAULT '',
  last_error TEXT NOT NULL DEFAULT '',
  checked_at TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_project_runtime_states_status ON project_runtime_states (status);
CREATE INDEX IF NOT EXISTS idx_deployments_github_run_id ON deployments (github_run_id);
