INSERT INTO project_settings (
  project_id,
  enabled,
  account_id,
  zone_id,
  zone_name,
  hostname_prefix,
  hostname,
  created_at,
  updated_at
) VALUES (
  'portal',
  1,
  'dev-account-main',
  'zone-main-a-com',
  'a.com',
  'tools',
  'tools.a.com',
  '2026-05-21T08:00:00.000Z',
  '2026-05-21T09:10:00.000Z'
) ON CONFLICT(project_id) DO UPDATE SET
  enabled = excluded.enabled,
  account_id = excluded.account_id,
  zone_id = excluded.zone_id,
  zone_name = excluded.zone_name,
  hostname_prefix = excluded.hostname_prefix,
  hostname = excluded.hostname,
  updated_at = excluded.updated_at;

INSERT OR REPLACE INTO deployments (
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
  created_at,
  updated_at
) VALUES
  (
    'dev-deploy-003',
    'portal',
    'succeeded',
    'dev-account-main',
    'zone-main-a-com',
    'a.com',
    'tools.a.com',
    'tools-portal',
    'local-dev@example.test',
    '示例：部署成功，已绑定 tools.a.com。',
    '2026-05-21T09:24:00.000Z',
    '2026-05-21T09:26:00.000Z'
  ),
  (
    'dev-deploy-002',
    'portal',
    'failed',
    'dev-account-main',
    'zone-main-tools-dev',
    'tools.dev',
    'portal.tools.dev',
    'tools-portal',
    'local-dev@example.test',
    '示例：GitHub dispatch 未配置时会显示失败或阻塞信息。',
    '2026-05-21T08:42:00.000Z',
    '2026-05-21T08:43:00.000Z'
  ),
  (
    'dev-deploy-001',
    'portal',
    'blocked',
    '',
    '',
    '',
    '',
    'tools-portal',
    'local-dev@example.test',
    '示例：缺少目标账号或域名配置。',
    '2026-05-21T08:05:00.000Z',
    '2026-05-21T08:05:00.000Z'
  );
