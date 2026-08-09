CREATE TABLE IF NOT EXISTS deployments_new (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('queued', 'running', 'blocked', 'failed', 'succeeded')),
  account_id TEXT NOT NULL DEFAULT '',
  zone_id TEXT NOT NULL DEFAULT '',
  zone_name TEXT NOT NULL DEFAULT '',
  hostname TEXT NOT NULL DEFAULT '',
  worker_name TEXT NOT NULL DEFAULT '',
  requested_by TEXT NOT NULL,
  message TEXT NOT NULL DEFAULT '',
  github_run_id TEXT NOT NULL DEFAULT '',
  github_run_url TEXT NOT NULL DEFAULT '',
  completed_at TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

INSERT INTO deployments_new (
  id,
  project_id,
  status,
  account_id,
  zone_id,
  zone_name,
  hostname,
  worker_name,
  requested_by,
  message,
  github_run_id,
  github_run_url,
  completed_at,
  created_at,
  updated_at
)
SELECT
  id,
  project_id,
  status,
  account_id,
  zone_id,
  zone_name,
  hostname,
  worker_name,
  requested_by,
  message,
  github_run_id,
  github_run_url,
  completed_at,
  created_at,
  updated_at
FROM deployments;

DROP TABLE deployments;
ALTER TABLE deployments_new RENAME TO deployments;

CREATE INDEX IF NOT EXISTS idx_deployments_project_id ON deployments (project_id);
CREATE INDEX IF NOT EXISTS idx_deployments_created_at ON deployments (created_at);
CREATE INDEX IF NOT EXISTS idx_deployments_github_run_id ON deployments (github_run_id);
