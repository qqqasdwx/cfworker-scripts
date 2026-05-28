import type { AuthDenied, AccessUser } from './types';

type PageOptions = {
  localDevAccessEnabled?: boolean;
};

export function renderAccessSetup(auth: AuthDenied, options: PageOptions = {}): string {
  return pageShell(
    '管理后台未开放',
    `
      ${renderLocalDevBanner(options.localDevAccessEnabled)}
      <main class="wrap setup-wrap">
        <div class="page-actions">
          <button id="theme-toggle" class="icon-button theme-button" type="button" aria-label="切换主题"></button>
        </div>

        <section class="hero-card">
          <div class="badge"><span class="dot"></span> Access required</div>
          <h1>${escapeHtml(auth.title)}</h1>
          <p class="lead">${escapeHtml(auth.message)}</p>
          <div class="notice">
            管理后台默认不提供密码兜底，也不维护额外邮箱白名单。授权范围完全由 Cloudflare Access policy 决定，请不要把 Access policy 开放给任意邮箱。
          </div>
        </section>

        <section class="grid setup-grid">
          <article class="panel">
            <span class="label">Worker vars</span>
            <h2>需要配置的变量</h2>
            <div class="codebox">
              <pre><code>ADMIN_HOST=admin.example.com
ACCESS_TEAM_DOMAIN=your-team.cloudflareaccess.com
ACCESS_AUD=Access 应用 Audience Tag</code></pre>
            </div>
          </article>

          <article class="panel">
            <span class="label">Checklist</span>
            <h2>建议检查</h2>
            <ul class="list">
              <li>管理域名已经添加到 Cloudflare Access Self-hosted application。</li>
              <li>Access 应用覆盖整个管理域名，例如 admin.example.com/*。</li>
              <li>Access policy 已限制到具体用户、群组或可信邮箱域。</li>
              <li>不要从 workers.dev 访问管理后台；请求 host 必须等于 ADMIN_HOST。</li>
            </ul>
          </article>
        </section>
      </main>
    `,
  );
}

export function renderAdminPage(user: AccessUser, options: PageOptions = {}): string {
  return pageShell(
    'CF Worker 管理台',
    `
      ${renderLocalDevBanner(options.localDevAccessEnabled)}
      <main class="wrap">
        <section class="hero-card admin-hero">
          <div class="hero-copy">
            <div class="badge"><span class="dot"></span> Cloudflare Access</div>
            <h1>项目管理</h1>
            <p class="lead">管理项目启用状态、部署目标和部署任务。</p>
            <div class="user-chip">
              <span>当前用户</span>
              <strong>${escapeHtml(user.email)}</strong>
            </div>
          </div>
          <div class="top-actions" aria-label="全局操作">
            <button id="env-button" class="status-button bad" type="button">
              <span>环境状态</span>
              <strong id="env-count">0/0</strong>
            </button>
            <button id="theme-toggle" class="icon-button theme-button" type="button" aria-label="切换主题"></button>
          </div>
        </section>

        <section class="panel wide">
          <div class="section-head">
            <div>
              <span class="label">Projects</span>
              <h2>项目列表</h2>
            </div>
            <div class="section-actions">
              <button id="deployments-button" class="ghost-button" type="button">最近部署</button>
              <button id="refresh-button" class="ghost-button" type="button">刷新</button>
            </div>
          </div>
          <div class="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>项目</th>
                  <th>状态</th>
                  <th>目标</th>
                  <th>操作</th>
                </tr>
              </thead>
              <tbody id="project-rows"></tbody>
            </table>
          </div>
        </section>
      </main>

      <dialog id="env-dialog" class="modal modal-wide">
        <form method="dialog" class="modal-shell">
          <div class="modal-head">
            <div>
              <span class="label">Environment</span>
              <h2>环境状态</h2>
            </div>
            <button class="icon-button" value="close" aria-label="关闭" type="submit">x</button>
          </div>
          <div id="env-summary" class="modal-summary"></div>
          <div class="notice compact">
            这里展示管理后台 Worker 运行时能检测到的配置。GitHub Actions 的部署权限在部署 workflow 中强制校验；没配置时不会部署出可访问的管理后台。
          </div>
          <div id="env-groups" class="config-groups"></div>
        </form>
      </dialog>

      <dialog id="project-dialog" class="modal">
        <form id="project-config-form" class="modal-shell">
          <div class="modal-head">
            <div>
              <span class="label">Project config</span>
              <h2 id="project-dialog-title">项目配置</h2>
            </div>
            <button class="icon-button" type="button" data-close-dialog="project-dialog" aria-label="关闭">x</button>
          </div>

          <input name="projectId" type="hidden" />

          <div id="project-dialog-meta" class="meta-strip"></div>

          <div class="form-grid">
            <label class="check full">
              <input name="enabled" type="checkbox" />
              启用项目
            </label>
            <label>
              账号
              <select name="accountId" id="account-select">
                <option value="">稍后配置</option>
              </select>
            </label>
            <label class="full">
              域名
              <div class="hostname-builder">
                <input name="hostnamePrefix" placeholder="b" />
                <span>.</span>
                <select name="zoneId" id="zone-select">
                  <option value="">选择 Zone</option>
                </select>
              </div>
            </label>
          </div>

          <div class="modal-actions">
            <button class="ghost-button" type="button" data-close-dialog="project-dialog">取消</button>
            <button type="submit" data-action="save">保存配置</button>
            <button type="submit" data-action="deploy">触发 Actions</button>
          </div>
        </form>
      </dialog>

      <dialog id="deployments-dialog" class="modal modal-wide">
        <form method="dialog" class="modal-shell">
          <div class="modal-head">
            <div>
              <span class="label">History</span>
              <h2>最近部署</h2>
            </div>
            <button class="icon-button" value="close" aria-label="关闭" type="submit">x</button>
          </div>
          <div id="deployments" class="deployments"></div>
        </form>
      </dialog>

      <div id="toast" class="toast" hidden></div>

      <script>
        const state = { projects: [], deployments: [], accounts: [], setup: null };
        const $ = (selector) => document.querySelector(selector);

        async function api(path, options) {
          const response = await fetch(path, {
            ...options,
            headers: {
              'Content-Type': 'application/json',
              ...(options && options.headers ? options.headers : {})
            }
          });
          const text = await response.text();
          const data = text ? JSON.parse(text) : null;
          if (!response.ok) {
            throw new Error(data && data.error ? data.error : response.statusText);
          }
          return data;
        }

        function renderStatus(setup) {
          state.setup = setup;
          const count = String(setup.configured || 0) + '/' + String(setup.total || 0);
          const button = $('#env-button');
          $('#env-count').textContent = count;
          button.classList.toggle('good', Boolean(setup.allConfigured));
          button.classList.toggle('bad', !setup.allConfigured);
          renderEnvDialog(setup);
        }

        function renderEnvDialog(setup) {
          $('#env-summary').innerHTML =
            '<div class="summary-number">' + escapeHtml(String(setup.configured || 0)) + '/' + escapeHtml(String(setup.total || 0)) + '</div>' +
            '<p>' + (setup.allConfigured ? '管理后台运行时配置已完整。' : '管理后台运行时配置还不完整，未配置项会影响部署管理功能。') + '</p>';

          const groups = setup.groups || legacySetupGroups(setup);
          $('#env-groups').innerHTML = groups.map(renderConfigGroup).join('');
        }

        function legacySetupGroups(setup) {
          return [
            {
              title: 'Cloudflare Worker 配置',
              description: '管理后台运行时需要的 Worker 变量、Secret 和绑定。',
              configureAt: '去 Cloudflare Workers & Pages 的当前 Worker Settings > Variables / Bindings 配置。',
              items: setup.items || []
            },
            {
              title: 'GitHub Actions 部署权限',
              description: '用于部署管理后台和项目。',
              configureAt: '去 GitHub 仓库 Settings > Secrets and variables > Actions 配置。',
              items: setup.actionItems || []
            },
            {
              title: '可选行为',
              description: '不影响管理后台启动。',
              configureAt: '按需在当前 Worker 的变量中配置。',
              items: setup.optionalItems || [],
              optional: true
            }
          ].filter((group) => group.items.length);
        }

        function renderConfigGroup(group) {
          const items = group.items || [];
          const checked = items.filter((item) => item.configured === true).length;
          const detectable = items.filter((item) => item.configured !== null).length;
          const count = detectable ? String(checked) + '/' + String(detectable) : '不可检测';

          return (
            '<section class="config-group">' +
              '<div class="config-group-head">' +
                '<div>' +
                  '<div class="config-group-title">' +
                    '<h3>' + escapeHtml(group.title || '') + '</h3>' +
                    (group.optional ? '<span class="pill muted">可选</span>' : '') +
                  '</div>' +
                  '<p>' + escapeHtml(group.description || '') + '</p>' +
                '</div>' +
                '<span class="group-count">' + escapeHtml(count) + '</span>' +
              '</div>' +
              '<div class="config-destination">' + escapeHtml(group.configureAt || '') + '</div>' +
              '<div class="config-list">' + items.map(renderConfigItem).join('') + '</div>' +
            '</section>'
          );
        }

        function renderConfigItem(item) {
          const status = item.configured === null
            ? '<span class="pill muted">不可检测</span>'
            : item.configured
              ? '<span class="pill good">已配置</span>'
              : '<span class="pill bad">未配置</span>';

          return (
            '<article class="config-item">' +
              '<div class="config-main">' +
                '<div class="config-title"><code>' + escapeHtml(item.name) + '</code>' + status + '</div>' +
                '<p>' + escapeHtml(item.reason || '') + '</p>' +
                '<small>' + escapeHtml(item.location || '') + ' / ' + escapeHtml(item.type || '') + '</small>' +
              '</div>' +
              '<button class="copy-button" type="button" data-copy="' + escapeAttr(item.name) + '">复制变量名</button>' +
            '</article>'
          );
        }

        function renderProjects() {
          const rows = state.projects.map((project) => {
            const target = project.hostname
              ? '<a class="target-link" href="' + escapeAttr(toHttpsUrl(project.hostname)) + '" target="_blank" rel="noreferrer">' + escapeHtml(project.hostname) + '</a><small>' + escapeHtml(project.targetName) + '</small>'
              : '<code>' + escapeHtml(project.targetName) + '</code><small>未配置域名</small>';

            return (
              '<tr>' +
                '<td><code>' + escapeHtml(project.id) + '</code></td>' +
                '<td>' + (project.enabled ? '<span class="pill good">启用</span>' : '<span class="pill bad">停用</span>') + '</td>' +
                '<td>' + target + '</td>' +
                '<td><button class="small-button" type="button" data-edit-project="' + escapeAttr(project.id) + '">编辑</button></td>' +
              '</tr>'
            );
          });

          $('#project-rows').innerHTML = rows.length ? rows.join('') : '<tr><td colspan="4" class="empty">还没有项目</td></tr>';
        }

        function renderDeployments() {
          $('#deployments').innerHTML = state.deployments.length
            ? state.deployments.map((deployment) => (
                '<div class="deployment">' +
                  '<div><strong>' + escapeHtml(deployment.project_id) + '</strong><small>' + escapeHtml(deployment.hostname || '未指定域名') + '</small></div>' +
                  '<span class="pill">' + escapeHtml(deployment.status) + '</span>' +
                  '<p>' + escapeHtml(deployment.message || '') + '</p>' +
                '</div>'
              )).join('')
            : '<p class="empty">还没有部署记录</p>';
        }

        async function loadBootstrap() {
          const data = await api('/api/bootstrap');
          state.projects = data.projects || [];
          state.deployments = data.deployments || [];
          renderStatus(data.setup);
          renderProjects();
          renderDeployments();
        }

        async function loadAccounts() {
          try {
            const data = await api('/api/cloudflare/accounts');
            state.accounts = data.accounts || [];
            $('#account-select').innerHTML = '<option value="">稍后配置</option>' + state.accounts
              .map((account) => '<option value="' + escapeAttr(account.id) + '">' + escapeHtml(account.name) + '</option>')
              .join('');
          } catch {
            $('#account-select').innerHTML = '<option value="">CF_READ_TOKEN 未配置</option>';
            $('#account-select').disabled = true;
            $('#zone-select').disabled = true;
          }
        }

        async function loadZones(accountId, selectedZoneId) {
          if (!accountId || $('#zone-select').disabled) {
            $('#zone-select').innerHTML = '<option value="">稍后配置</option>';
            return;
          }
          const data = await api('/api/cloudflare/zones?accountId=' + encodeURIComponent(accountId));
          $('#zone-select').innerHTML = '<option value="">选择 Zone</option>' + (data.zones || [])
            .map((zone) => '<option value="' + escapeAttr(zone.id) + '" data-zone-name="' + escapeAttr(zone.name) + '">' + escapeHtml(zone.name) + '</option>')
            .join('');
          if (selectedZoneId) {
            $('#zone-select').value = selectedZoneId;
          }
        }

        function openProjectDialog(projectId) {
          const project = state.projects.find((item) => item.id === projectId);
          if (!project) return;

          const form = $('#project-config-form');
          form.projectId.value = project.id;
          form.enabled.checked = Boolean(project.enabled);
          form.hostnamePrefix.value = project.hostnamePrefix || deriveHostnamePrefix(project.hostname, project.zoneName);
          $('#project-dialog-title').textContent = project.id;
          $('#project-dialog-meta').innerHTML =
            '<span>目标 <code>' + escapeHtml(project.targetName) + '</code></span>';

          if (!$('#account-select').disabled) {
            $('#account-select').value = project.accountId || '';
            loadZones(project.accountId || '', project.zoneId || '');
          }

          $('#project-dialog').showModal();
        }

        function showToast(message) {
          const toast = $('#toast');
          toast.textContent = message;
          toast.hidden = false;
          window.clearTimeout(showToast.timer);
          showToast.timer = window.setTimeout(() => {
            toast.hidden = true;
          }, 3200);
        }

        $('#project-config-form').addEventListener('submit', async (event) => {
          event.preventDefault();
          const form = event.currentTarget;
          const data = new FormData(form);
          const submitter = event.submitter;
          const action = submitter && submitter.dataset ? submitter.dataset.action : 'save';
          const currentProject = state.projects.find((project) => project.id === data.get('projectId')) || {};
          const zoneName = selectedZoneName() || currentProject.zoneName || '';
          const hostnamePrefix = String(data.get('hostnamePrefix') || '').trim();
          const body = {
            projectId: data.get('projectId'),
            enabled: data.get('enabled') === 'on',
            accountId: data.get('accountId') || currentProject.accountId || '',
            zoneId: data.get('zoneId') || currentProject.zoneId || '',
            zoneName,
            hostnamePrefix,
            hostname: hostnamePrefix && zoneName ? hostnamePrefix + '.' + zoneName : ''
          };

          try {
            if (action === 'deploy') {
              await api('/api/deployments', {
                method: 'POST',
                body: JSON.stringify(body)
              });
              showToast('部署任务已创建');
            } else {
              await api('/api/project-settings', {
                method: 'POST',
                body: JSON.stringify(body)
              });
              showToast('配置已保存');
            }
            $('#project-dialog').close();
            await loadBootstrap();
          } catch (error) {
            showToast(error.message);
          }
        });

        document.addEventListener('click', async (event) => {
          const editButton = event.target.closest('[data-edit-project]');
          if (editButton) {
            openProjectDialog(editButton.dataset.editProject);
            return;
          }

          const copyButton = event.target.closest('[data-copy]');
          if (copyButton) {
            await navigator.clipboard.writeText(copyButton.dataset.copy);
            showToast('已复制 ' + copyButton.dataset.copy);
            return;
          }

          const closeButton = event.target.closest('[data-close-dialog]');
          if (closeButton) {
            $('#' + closeButton.dataset.closeDialog).close();
          }
        });

        $('#env-button').addEventListener('click', () => $('#env-dialog').showModal());
        $('#deployments-button').addEventListener('click', () => $('#deployments-dialog').showModal());
        $('#account-select').addEventListener('change', (event) => loadZones(event.currentTarget.value, ''));
        $('#refresh-button').addEventListener('click', () => loadBootstrap());

        document.querySelectorAll('dialog').forEach((dialog) => {
          dialog.addEventListener('click', (event) => {
            if (event.target === dialog) {
              dialog.close();
            }
          });
        });

        function toHttpsUrl(hostname) {
          return String(hostname || '').startsWith('http') ? hostname : 'https://' + hostname;
        }

        function selectedZoneName() {
          const option = $('#zone-select').selectedOptions[0];
          if (!option || !option.value) return '';
          return option.dataset.zoneName || option.textContent || '';
        }

        function deriveHostnamePrefix(hostname, zoneName) {
          const host = String(hostname || '').toLowerCase();
          const zone = String(zoneName || '').toLowerCase();
          if (host && zone && host.endsWith('.' + zone)) {
            return host.slice(0, -(zone.length + 1));
          }
          return '';
        }

        function escapeHtml(value) {
          return String(value || '').replace(/[&<>"']/g, (char) => ({
            '&': '&amp;',
            '<': '&lt;',
            '>': '&gt;',
            '"': '&quot;',
            "'": '&#039;'
          })[char]);
        }

        function escapeAttr(value) {
          return escapeHtml(value).replace(/"/g, '&quot;');
        }

        loadBootstrap();
        loadAccounts();
      </script>
    `,
  );
}

function renderLocalDevBanner(enabled?: boolean): string {
  if (!enabled) {
    return '';
  }

  return `
    <div class="dev-banner" role="status" aria-live="polite">
      <span class="pill bad">本地开发模式</span>
      <span>已启用 <code>DEV_ALLOW_LOCAL_ACCESS=true</code>，只允许 <code>localhost</code>、<code>127.0.0.1</code>、<code>[::1]</code> 绕过 Cloudflare Access。线上不要配置这个变量。</span>
    </div>
  `;
}

function pageShell(title: string, body: string): string {
  return `<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="color-scheme" content="dark light" />
    <title>${escapeHtml(title)}</title>
    <script>
      (() => {
        const key = 'cfworker-scripts-theme';
        const stored = localStorage.getItem(key);
        const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
        const theme = stored === 'light' || stored === 'dark' ? stored : prefersDark ? 'dark' : 'light';
        document.documentElement.dataset.theme = theme;
      })();
    </script>
    <style>
      :root {
        color-scheme: dark;
        --bg: #0c1018;
        --bg-end: #070a10;
        --panel: rgba(18, 25, 36, 0.78);
        --panel-strong: rgba(24, 33, 47, 0.94);
        --field-bg: rgba(12, 17, 27, 0.92);
        --field-option-bg: #121927;
        --panel-soft: rgba(255, 255, 255, 0.06);
        --line: rgba(255, 255, 255, 0.10);
        --text: #eef2f7;
        --muted: #9aa6b5;
        --accent: #5aa7ff;
        --accent-2: #19c6b8;
        --code-bg: rgba(4, 9, 18, 0.72);
        --shadow: 0 22px 60px rgba(0, 0, 0, 0.34);
        --ok: #3ddc97;
        --warn: #f0a45d;
        --danger: #ff7b7b;
      }

      html[data-theme='light'] {
        color-scheme: light;
        --bg: #f4f7fb;
        --bg-end: #eef4f7;
        --panel: rgba(255, 255, 255, 0.84);
        --panel-strong: rgba(255, 255, 255, 0.96);
        --field-bg: rgba(255, 255, 255, 0.96);
        --field-option-bg: #ffffff;
        --panel-soft: rgba(20, 32, 52, 0.05);
        --line: rgba(20, 32, 52, 0.10);
        --text: #142033;
        --muted: #5c6878;
        --accent: #2569d8;
        --accent-2: #098f84;
        --code-bg: #edf4ff;
        --shadow: 0 20px 60px rgba(20, 32, 52, 0.10);
        --ok: #087d4e;
        --warn: #a65c00;
        --danger: #b43d3d;
      }

      * { box-sizing: border-box; }

      body {
        margin: 0;
        min-height: 100vh;
        color: var(--text);
        background:
          linear-gradient(145deg, rgba(25, 198, 184, 0.18), transparent 34%),
          linear-gradient(225deg, rgba(90, 167, 255, 0.18), transparent 38%),
          linear-gradient(180deg, var(--bg), var(--bg-end) 100%);
        font-family: Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      }

      button, input, select {
        font: inherit;
      }

      button {
        min-height: 42px;
        border: 0;
        border-radius: 8px;
        background: linear-gradient(135deg, var(--accent), var(--accent-2));
        box-shadow: 0 14px 28px rgba(37, 105, 216, 0.22);
        color: #fff;
        cursor: pointer;
        padding: 0 16px;
        font-weight: 750;
        transition: transform 0.18s ease, opacity 0.18s ease;
      }

      button:hover {
        opacity: 0.94;
        transform: translateY(-1px);
      }

      input, select {
        width: 100%;
        min-height: 42px;
        border: 1px solid var(--line);
        border-radius: 8px;
        background: var(--field-bg);
        color: var(--text);
        padding: 0 12px;
        outline: none;
      }

      select {
        color-scheme: dark;
      }

      html[data-theme='light'] select {
        color-scheme: light;
      }

      option {
        background: var(--field-option-bg);
        color: var(--text);
      }

      input:focus, select:focus {
        border-color: rgba(90, 167, 255, 0.55);
        box-shadow: 0 0 0 3px rgba(90, 167, 255, 0.14);
      }

      label {
        display: grid;
        gap: 7px;
        color: var(--muted);
        font-size: 13px;
        font-weight: 700;
      }

      code, pre {
        font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", monospace;
      }

      pre {
        margin: 0;
        overflow: auto;
        padding: 16px;
        line-height: 1.7;
      }

      h1, h2, h3, p {
        margin: 0;
      }

      h1 {
        margin-top: 16px;
        font-size: 44px;
        line-height: 1.04;
        letter-spacing: 0;
      }

      h2 {
        font-size: 20px;
        line-height: 1.3;
        letter-spacing: 0;
      }

      h3 {
        margin: 18px 0 10px;
        font-size: 15px;
      }

      .wrap {
        width: min(1120px, calc(100vw - 32px));
        margin: 0 auto;
        padding: 34px 0 56px;
      }

      .setup-wrap {
        width: min(920px, calc(100vw - 32px));
      }

      .page-actions {
        display: flex;
        justify-content: flex-end;
        margin-bottom: 14px;
      }

      .dev-banner {
        width: min(1120px, calc(100vw - 32px));
        margin: 16px auto 0;
        border: 1px solid rgba(255, 123, 123, 0.38);
        border-radius: 8px;
        background: linear-gradient(135deg, rgba(255, 123, 123, 0.16), rgba(240, 164, 93, 0.12));
        color: var(--text);
        padding: 14px 16px;
        display: flex;
        align-items: center;
        gap: 10px;
        font-size: 13px;
        line-height: 1.6;
        font-weight: 700;
      }

      .dev-banner code {
        color: var(--danger);
        background: rgba(255, 123, 123, 0.12);
        border: 1px solid rgba(255, 123, 123, 0.24);
        border-radius: 999px;
        padding: 2px 8px;
      }

      .hero-card, .panel, .modal-shell {
        border: 1px solid var(--line);
        border-radius: 8px;
        background: var(--panel);
        box-shadow: var(--shadow);
        backdrop-filter: blur(18px);
      }

      .hero-card {
        padding: 30px;
        overflow: hidden;
      }

      .admin-hero {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: 24px;
        margin-bottom: 18px;
      }

      .hero-copy {
        max-width: 700px;
      }

      .top-actions {
        display: flex;
        align-items: center;
        justify-content: flex-end;
        gap: 10px;
        flex-shrink: 0;
      }

      .lead {
        max-width: 760px;
        margin-top: 12px;
        color: var(--muted);
        font-size: 16px;
        line-height: 1.75;
      }

      .badge {
        display: inline-flex;
        align-items: center;
        gap: 8px;
        min-height: 34px;
        border: 1px solid var(--line);
        border-radius: 999px;
        background: var(--panel-soft);
        color: var(--muted);
        padding: 0 12px;
        font-size: 13px;
        font-weight: 750;
        letter-spacing: 0;
      }

      .dot {
        width: 8px;
        height: 8px;
        border-radius: 50%;
        background: var(--ok);
        box-shadow: 0 0 12px var(--ok);
      }

      .user-chip {
        display: flex;
        align-items: center;
        gap: 8px;
        margin-top: 16px;
        color: var(--muted);
        font-size: 13px;
      }

      .user-chip span {
        font-weight: 750;
      }

      .user-chip strong {
        color: var(--text);
        overflow-wrap: anywhere;
        font-size: 13px;
      }

      .grid {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 16px;
      }

      .setup-grid {
        margin-top: 16px;
      }

      .panel {
        padding: 20px;
      }

      .wide {
        grid-column: 1 / -1;
      }

      .section-head, .modal-head {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: 16px;
      }

      .section-actions {
        display: flex;
        align-items: center;
        justify-content: flex-end;
        gap: 10px;
      }

      .label {
        display: inline-block;
        margin-bottom: 8px;
        color: var(--muted);
        font-size: 12px;
        font-weight: 800;
        letter-spacing: 0;
        text-transform: uppercase;
      }

      .notice {
        margin-top: 18px;
        border: 1px solid rgba(90, 167, 255, 0.22);
        border-left: 4px solid var(--accent);
        border-radius: 8px;
        background: var(--panel-soft);
        color: var(--muted);
        padding: 13px 14px;
        line-height: 1.65;
      }

      .notice.compact {
        margin-top: 14px;
        font-size: 13px;
      }

      .codebox {
        margin-top: 12px;
        border: 1px solid var(--line);
        border-radius: 8px;
        background: var(--code-bg);
      }

      .list {
        margin: 10px 0 0;
        padding-left: 20px;
        color: var(--muted);
        line-height: 1.8;
      }

      .pill {
        display: inline-flex;
        align-items: center;
        min-height: 26px;
        border: 1px solid var(--line);
        border-radius: 999px;
        background: var(--panel-soft);
        color: var(--muted);
        padding: 3px 10px;
        font-size: 12px;
        font-weight: 800;
        white-space: nowrap;
      }

      .pill.good {
        border-color: rgba(61, 220, 151, 0.35);
        color: var(--ok);
      }

      .pill.bad {
        border-color: rgba(255, 123, 123, 0.36);
        color: var(--danger);
      }

      .pill.muted {
        color: var(--muted);
      }

      .ghost-button, .small-button, .copy-button, .icon-button {
        border: 1px solid var(--line);
        background: var(--panel-soft);
        box-shadow: none;
        color: var(--text);
      }

      .small-button, .copy-button {
        min-height: 34px;
        padding: 0 11px;
        font-size: 13px;
      }

      .icon-button {
        width: 38px;
        min-height: 38px;
        padding: 0;
      }

      .theme-button {
        width: 42px;
        min-height: 42px;
        display: inline-flex;
        align-items: center;
        justify-content: center;
      }

      .theme-button svg {
        width: 18px;
        height: 18px;
        stroke: currentColor;
      }

      .status-button {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 10px;
        min-width: 138px;
        box-shadow: none;
      }

      .status-button.bad {
        background: rgba(180, 61, 61, 0.18);
        border: 1px solid rgba(255, 123, 123, 0.35);
        color: var(--danger);
      }

      .status-button.good {
        background: rgba(8, 125, 78, 0.18);
        border: 1px solid rgba(61, 220, 151, 0.35);
        color: var(--ok);
      }

      .form-grid {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 13px;
        margin-top: 16px;
      }

      .full {
        grid-column: 1 / -1;
      }

      .check {
        display: flex;
        align-items: center;
        gap: 9px;
      }

      .check input {
        width: 16px;
        min-height: 16px;
      }

      .hostname-builder {
        display: grid;
        grid-template-columns: minmax(90px, 0.9fr) auto minmax(160px, 1.4fr);
        align-items: center;
        gap: 8px;
      }

      .hostname-builder span {
        color: var(--muted);
        font-weight: 800;
      }

      .table-wrap {
        overflow-x: auto;
        margin-top: 14px;
      }

      table {
        width: 100%;
        min-width: 680px;
        border-collapse: collapse;
      }

      th, td {
        border-bottom: 1px solid var(--line);
        padding: 13px 10px;
        text-align: left;
        vertical-align: top;
      }

      th {
        color: var(--muted);
        font-size: 12px;
        font-weight: 800;
      }

      td small {
        display: block;
        margin-top: 4px;
        color: var(--muted);
      }

      td code, .target-link {
        color: var(--accent);
        text-decoration: none;
        word-break: break-all;
      }

      .target-link:hover {
        text-decoration: underline;
      }

      .empty {
        color: var(--muted);
      }

      .modal {
        width: min(720px, calc(100vw - 28px));
        border: 0;
        padding: 0;
        background: transparent;
        color: var(--text);
      }

      .modal-wide {
        width: min(920px, calc(100vw - 28px));
      }

      .modal::backdrop {
        background: rgba(2, 6, 14, 0.68);
        backdrop-filter: blur(5px);
      }

      .modal-shell {
        max-height: min(780px, calc(100vh - 28px));
        overflow: auto;
        padding: 20px;
      }

      .modal-summary {
        display: flex;
        align-items: center;
        gap: 14px;
        margin-top: 14px;
        border: 1px solid var(--line);
        border-radius: 8px;
        background: var(--panel-soft);
        padding: 14px;
      }

      .summary-number {
        color: var(--accent);
        font-size: 28px;
        font-weight: 850;
      }

      .config-groups {
        display: grid;
        gap: 14px;
        margin-top: 14px;
      }

      .config-group {
        border: 1px solid var(--line);
        border-radius: 8px;
        background: color-mix(in srgb, var(--panel-soft) 76%, transparent);
        padding: 14px;
      }

      .config-group-head {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: 14px;
      }

      .config-group-title {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 8px;
      }

      .config-group h3 {
        margin: 0;
        font-size: 16px;
      }

      .config-group p {
        margin-top: 6px;
        color: var(--muted);
        line-height: 1.55;
      }

      .group-count {
        flex: 0 0 auto;
        border: 1px solid var(--line);
        border-radius: 999px;
        background: var(--panel);
        color: var(--text);
        padding: 5px 9px;
        font-size: 12px;
        font-weight: 850;
      }

      .config-destination {
        margin-top: 12px;
        border-left: 3px solid var(--accent);
        background: var(--panel);
        color: var(--text);
        padding: 9px 11px;
        line-height: 1.5;
        font-size: 13px;
      }

      .config-list {
        display: grid;
        gap: 10px;
        margin-top: 12px;
      }

      .config-item {
        display: grid;
        grid-template-columns: 1fr auto;
        gap: 14px;
        align-items: center;
        border: 1px solid var(--line);
        border-radius: 8px;
        background: var(--panel);
        padding: 12px;
      }

      .config-title {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 8px;
      }

      .config-main p {
        margin-top: 7px;
        color: var(--muted);
        line-height: 1.55;
      }

      .config-main small {
        display: block;
        margin-top: 6px;
        color: var(--muted);
      }

      .meta-strip {
        display: flex;
        flex-wrap: wrap;
        gap: 10px;
        margin-top: 14px;
      }

      .meta-strip span {
        border: 1px solid var(--line);
        border-radius: 999px;
        background: var(--panel-soft);
        color: var(--muted);
        padding: 6px 10px;
        font-size: 13px;
      }

      .modal-actions {
        display: flex;
        justify-content: flex-end;
        flex-wrap: wrap;
        gap: 10px;
        margin-top: 18px;
      }

      .deployments {
        display: grid;
        gap: 10px;
        margin-top: 14px;
      }

      .deployment {
        display: grid;
        grid-template-columns: 1fr auto;
        gap: 8px 12px;
        border: 1px solid var(--line);
        border-radius: 8px;
        background: var(--panel-soft);
        padding: 12px;
      }

      .deployment small, .deployment p {
        display: block;
        margin-top: 4px;
        color: var(--muted);
      }

      .deployment p {
        grid-column: 1 / -1;
      }

      .toast {
        position: fixed;
        right: 20px;
        bottom: 20px;
        max-width: min(420px, calc(100vw - 40px));
        border: 1px solid var(--line);
        border-radius: 8px;
        background: var(--panel-strong);
        box-shadow: var(--shadow);
        color: var(--text);
        padding: 12px 14px;
        backdrop-filter: blur(18px);
      }

      [hidden] {
        display: none !important;
      }

      @media (max-width: 760px) {
        .wrap {
          width: min(100vw - 24px, 1120px);
          padding: 20px 0 36px;
        }

        h1 {
          font-size: 34px;
        }

        .admin-hero, .section-head, .modal-head {
          align-items: flex-start;
          flex-direction: column;
        }

        .top-actions, .section-actions {
          width: 100%;
          justify-content: flex-start;
          flex-wrap: wrap;
        }

        .grid, .form-grid {
          grid-template-columns: 1fr;
        }

        .config-item {
          grid-template-columns: 1fr;
        }

        .copy-button {
          justify-self: start;
        }
      }
    </style>
  </head>
  <body>
    ${body}
    <script>
      (() => {
        const key = 'cfworker-scripts-theme';
        const button = document.getElementById('theme-toggle');
        if (!button) return;

        const setLabel = () => {
          const theme = document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
          button.innerHTML = theme === 'dark'
            ? '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"></circle><path d="M12 2v2"></path><path d="M12 20v2"></path><path d="m4.93 4.93 1.41 1.41"></path><path d="m17.66 17.66 1.41 1.41"></path><path d="M2 12h2"></path><path d="M20 12h2"></path><path d="m6.34 17.66-1.41 1.41"></path><path d="m19.07 4.93-1.41 1.41"></path></svg>'
            : '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20.99 12.74A8.5 8.5 0 1 1 11.26 3a6.8 6.8 0 0 0 9.73 9.73Z"></path></svg>';
          button.setAttribute('aria-label', theme === 'dark' ? '切换到浅色模式' : '切换到深色模式');
        };

        button.addEventListener('click', () => {
          const current = document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
          const next = current === 'dark' ? 'light' : 'dark';
          document.documentElement.dataset.theme = next;
          localStorage.setItem(key, next);
          setLabel();
        });

        setLabel();
      })();
    </script>
  </body>
</html>`;
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => {
    switch (char) {
      case '&':
        return '&amp;';
      case '<':
        return '&lt;';
      case '>':
        return '&gt;';
      case '"':
        return '&quot;';
      default:
        return '&#039;';
    }
  });
}
