import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const root = process.cwd();
const zipPath = path.join(root, 'dist', 'italki-better-search.zip');
const pkgPath = path.join(root, 'package.json');
const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
const version = pkg.version || '1.1.0';

if (!fs.existsSync(zipPath)) {
  execFileSync('node', [path.join(root, 'scripts', 'build-extension.mjs')], { stdio: 'inherit' });
}

const port = Number(process.env.PORT || 3000);

const html = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>italki better search v${version}</title>
    <style>
      * { box-sizing: border-box; }
      body {
        margin: 0;
        min-height: 100vh;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 24px;
        background: #f5f6f9;
        color: #313140;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      }
      main {
        width: 100%;
        max-width: 520px;
        background: #ffffff;
        border: 1px solid #e5e7eb;
        border-radius: 14px;
        padding: 24px 26px;
        box-shadow: 0 8px 24px rgba(17, 24, 39, 0.06);
      }
      h1 {
        margin: 0 0 6px;
        font-size: 20px;
        font-weight: 700;
      }
      .version {
        display: inline-block;
        margin-left: 6px;
        padding: 2px 8px;
        border-radius: 9999px;
        background: #f3f4f6;
        color: #515164;
        font-size: 12px;
        font-weight: 600;
        vertical-align: middle;
      }
      p {
        margin: 0 0 16px;
        font-size: 14px;
        line-height: 1.5;
        color: #515164;
      }
      .download-btn {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        padding: 10px 18px;
        border-radius: 10px;
        background: #ff4338;
        color: #ffffff;
        font-size: 14px;
        font-weight: 600;
        text-decoration: none;
      }
      .download-btn:hover {
        background: #e0352b;
      }
      ol {
        margin: 18px 0 0;
        padding-left: 20px;
        font-size: 13px;
        line-height: 1.65;
        color: #313140;
      }
      code {
        padding: 1px 5px;
        border-radius: 4px;
        background: #f3f4f6;
        font-size: 12px;
      }
    </style>
  </head>
  <body>
    <main>
      <h1>italki better search <span class="version">v${version}</span></h1>
      <p>Chrome and Edge extension for filtering and sorting italki teachers by exact lesson duration, real prices, package discounts, and recently viewed status.</p>
      <a class="download-btn" href="/italki-better-search.zip" download="italki-better-search.zip">Download italki-better-search.zip</a>
      <ol>
        <li>Download and extract <code>italki-better-search.zip</code>.</li>
        <li>Open <code>chrome://extensions/</code> or <code>edge://extensions/</code> and turn on <strong>Developer mode</strong>.</li>
        <li>Click <strong>Load unpacked</strong> and select the extracted folder.</li>
      </ol>
    </main>
  </body>
</html>
`;

const server = http.createServer((req, res) => {
  const urlPath = (req.url || '/').split('?')[0];

  if (urlPath === '/italki-better-search.zip' || urlPath === '/dist/italki-better-search.zip') {
    if (!fs.existsSync(zipPath)) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Extension archive not found. Run npm run build.');
      return;
    }
    const stat = fs.statSync(zipPath);
    res.writeHead(200, {
      'Content-Type': 'application/zip',
      'Content-Length': String(stat.size),
      'Content-Disposition': 'attachment; filename="italki-better-search.zip"',
    });
    fs.createReadStream(zipPath).pipe(res);
    return;
  }

  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(html);
});

server.listen(port, '0.0.0.0', () => {
  console.log(`Extension package server listening on http://localhost:${port}`);
});
