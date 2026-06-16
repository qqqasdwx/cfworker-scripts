import type { AuthDenied } from './types';

type PageOptions = {
  localDevAccessEnabled?: boolean;
};

export function renderAccessSetup(auth: AuthDenied, options: PageOptions = {}): string {
  return pageShell(
    '管理后台未开放',
    `
      ${renderLocalDevBanner(options.localDevAccessEnabled)}
      <main class="wrap">
        <section class="panel hero">
          <div class="badge"><span></span> Access required</div>
          <h1>${escapeHtml(auth.title)}</h1>
          <p>${escapeHtml(auth.message)}</p>
          <div class="notice">
            管理后台默认不提供密码兜底，也不维护额外邮箱白名单。授权范围完全由 Cloudflare Access policy 决定，请不要把 Access policy 开放给任意邮箱。
          </div>
        </section>

        <section class="grid">
          <article class="panel">
            <small>Worker vars</small>
            <h2>需要配置的变量</h2>
            <pre><code>ADMIN_HOST=admin.example.com
ACCESS_TEAM_DOMAIN=your-team.cloudflareaccess.com
ACCESS_AUD=Access 应用 Audience Tag</code></pre>
          </article>

          <article class="panel">
            <small>Checklist</small>
            <h2>建议检查</h2>
            <ul>
              <li>管理域名已经添加到 Cloudflare Access Self-hosted application。</li>
              <li>Access 应用覆盖整个管理域名，例如 admin.example.com/*。</li>
              <li>Access policy 已限制到具体用户或可信群组。</li>
              <li>不要从未保护入口访问管理后台；请求 host 必须等于 ADMIN_HOST。</li>
            </ul>
          </article>
        </section>
      </main>
    `,
  );
}

function renderLocalDevBanner(enabled?: boolean): string {
  if (!enabled) {
    return '';
  }

  return `
    <div class="dev-banner" role="status">
      <strong>本地开发模式</strong>
      <span>已启用 <code>DEV_ALLOW_LOCAL_ACCESS=true</code>，仅 localhost 请求会绕过 Cloudflare Access。线上不要配置这个变量。</span>
    </div>
  `;
}

function pageShell(title: string, body: string): string {
  return `<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${escapeHtml(title)}</title>
    <style>
      :root {
        color-scheme: dark;
        --bg: #0c1018;
        --panel: #121927;
        --line: rgba(255, 255, 255, 0.12);
        --text: #eef2f7;
        --muted: #9aa6b5;
        --accent: #38bdf8;
        --danger: #fb7185;
      }

      * { box-sizing: border-box; }

      body {
        margin: 0;
        min-height: 100vh;
        color: var(--text);
        background:
          radial-gradient(circle at 18% 8%, rgba(56, 189, 248, 0.18), transparent 32rem),
          radial-gradient(circle at 86% 4%, rgba(45, 212, 191, 0.16), transparent 30rem),
          var(--bg);
        font-family: Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      }

      .wrap {
        width: min(960px, calc(100vw - 32px));
        margin: 0 auto;
        padding: 48px 0;
      }

      .dev-banner {
        display: flex;
        gap: 12px;
        align-items: center;
        padding: 10px 16px;
        border-bottom: 1px solid rgba(251, 113, 133, 0.28);
        background: rgba(251, 113, 133, 0.12);
        color: #fecdd3;
        font-size: 14px;
      }

      .panel {
        border: 1px solid var(--line);
        border-radius: 12px;
        background: rgba(18, 25, 39, 0.86);
        padding: 24px;
        box-shadow: 0 24px 70px rgba(0, 0, 0, 0.28);
      }

      .hero {
        margin-bottom: 18px;
      }

      .badge {
        display: inline-flex;
        align-items: center;
        gap: 8px;
        border: 1px solid var(--line);
        border-radius: 999px;
        padding: 6px 10px;
        color: var(--muted);
        font-size: 12px;
        font-weight: 700;
      }

      .badge span {
        width: 8px;
        height: 8px;
        border-radius: 999px;
        background: var(--danger);
      }

      h1, h2, p {
        margin: 0;
      }

      h1 {
        margin-top: 20px;
        font-size: clamp(30px, 5vw, 52px);
        letter-spacing: 0;
      }

      h2 {
        margin-top: 8px;
        font-size: 18px;
      }

      p {
        margin-top: 12px;
        color: var(--muted);
        line-height: 1.7;
      }

      small {
        color: var(--accent);
        font-size: 12px;
        font-weight: 700;
        text-transform: uppercase;
      }

      .notice {
        margin-top: 18px;
        border: 1px solid rgba(56, 189, 248, 0.22);
        border-radius: 10px;
        background: rgba(56, 189, 248, 0.08);
        padding: 14px;
        color: #c8e9ff;
        line-height: 1.7;
      }

      .grid {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 18px;
      }

      pre {
        overflow-x: auto;
        border-radius: 10px;
        background: rgba(3, 7, 18, 0.72);
        padding: 14px;
        color: #dbeafe;
      }

      ul {
        margin: 14px 0 0;
        padding-left: 18px;
        color: var(--muted);
        line-height: 1.8;
      }

      code {
        font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      }

      @media (max-width: 760px) {
        .wrap { padding: 28px 0; }
        .grid { grid-template-columns: 1fr; }
        .dev-banner { align-items: flex-start; flex-direction: column; }
      }
    </style>
  </head>
  <body>${body}</body>
</html>`;
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => {
    const entities: Record<string, string> = {
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#039;',
    };
    return entities[char] ?? char;
  });
}
