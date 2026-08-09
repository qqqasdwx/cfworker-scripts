export default {
  async fetch(): Promise<Response> {
    return new Response(
      `<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>工具箱首页</title>
    <style>
      :root {
        color-scheme: light dark;
        font-family: Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      }
      body {
        margin: 0;
        min-height: 100vh;
        display: grid;
        place-items: center;
        background: #f6f8fb;
        color: #18202f;
      }
      main {
        width: min(720px, calc(100vw - 32px));
        display: grid;
        gap: 14px;
      }
      h1, p {
        margin: 0;
      }
      h1 {
        font-size: clamp(32px, 7vw, 64px);
        letter-spacing: 0;
      }
      p {
        color: #4a5568;
        font-size: 18px;
        line-height: 1.7;
      }
      @media (prefers-color-scheme: dark) {
        body {
          background: #0d1119;
          color: #eef2f7;
        }
        p {
          color: #a9b4c5;
        }
      }
    </style>
  </head>
  <body>
    <main>
      <h1>工具箱首页</h1>
      <p>这是 local 单仓库多 Worker 第一阶段的部署样例。</p>
    </main>
  </body>
</html>`,
      {
        headers: {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-store',
        },
      },
    );
  },
};
