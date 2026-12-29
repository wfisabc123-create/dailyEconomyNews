import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { cacheHeader } from './lib/cache.js';
import { markets, news, events, searchSymbols } from './lib/market-data.js';
import { generateBriefing } from './lib/ai-briefing.js';

const __filename = fileURLToPath(import.meta.url);
const root = path.dirname(__filename);
const port = Number(process.env.PORT) || 4177;

function loadLocalEnv() {
  const envPath = path.join(root, '.env');
  if (!fs.existsSync(envPath)) return;
  try {
    const raw = fs.readFileSync(envPath, 'utf8');
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eqIndex = trimmed.indexOf('=');
      if (eqIndex <= 0) continue;
      const key = trimmed.slice(0, eqIndex).trim();
      let val = trimmed.slice(eqIndex + 1).trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      if (!process.env[key]) process.env[key] = val;
    }
  } catch (error) {
    console.warn(`Could not read .env: ${error.message}`);
  }
}

loadLocalEnv();

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon'
};

function send(res, status, body, type = 'application/json; charset=utf-8', cacheControl = 'no-store, max-age=0') {
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': cacheControl });
  res.end(body);
}

function serveStatic(res, relativePath) {
  const resolved = path.resolve(root, relativePath);
  if (!resolved.startsWith(root) || !fs.existsSync(resolved) || fs.statSync(resolved).isDirectory()) {
    return send(res, 404, JSON.stringify({ error: 'Not found' }));
  }
  const ext = path.extname(resolved).toLowerCase();
  const type = MIME_TYPES[ext] || 'application/octet-stream';
  const cacheControl = ext === '.html' ? 'no-store, max-age=0' : 'public, max-age=300';
  return send(res, 200, fs.readFileSync(resolved), type, cacheControl);
}

http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url || '/', `http://localhost:${port}`);
    const pathname = url.pathname;
    const force = url.searchParams.get('force') === '1';

    if (pathname === '/api/markets') {
      const extraSymbols = url.searchParams.get('symbols') || '';
      const onlyExtra = url.searchParams.get('only') === '1';
      const data = await markets({ extraSymbols, onlyExtra, includeExtras: !onlyExtra, force });
      const cacheCfg = force
        ? { noStore: true }
        : onlyExtra
          ? { maxAge: 10, swr: 15 }
          : { maxAge: 30, swr: 60 };
      return send(
        res,
        200,
        JSON.stringify(data),
        'application/json; charset=utf-8',
        cacheHeader(cacheCfg)
      );
    }

    if (pathname === '/api/symbol-search') {
      const q = url.searchParams.get('q') || '';
      const data = await searchSymbols(q);
      return send(
        res,
        200,
        JSON.stringify(data),
        'application/json; charset=utf-8',
        cacheHeader({ maxAge: 300, swr: 600 })
      );
    }

    if (pathname === '/api/news') {
      const topic = url.searchParams.get('topic') || 'all';
      const query = url.searchParams.get('q') || '';
      const limit = Number(url.searchParams.get('limit')) || 12;
      const data = await news({ topic, query, limit, force });
      return send(
        res,
        200,
        JSON.stringify(data),
        'application/json; charset=utf-8',
        cacheHeader(force ? { noStore: true } : { maxAge: 180, swr: 300 })
      );
    }

    if (pathname === '/api/crypto-news') {
      const data = await news({ topic: 'crypto', limit: 8, force });
      return send(
        res,
        200,
        JSON.stringify(data),
        'application/json; charset=utf-8',
        cacheHeader(force ? { noStore: true } : { maxAge: 180, swr: 300 })
      );
    }

    if (pathname === '/api/events') {
      const data = await events({ force });
      return send(
        res,
        200,
        JSON.stringify(data),
        'application/json; charset=utf-8',
        cacheHeader(force ? { noStore: true } : { maxAge: 900, swr: 1800 })
      );
    }

    if (pathname === '/api/briefing') {
      const data = await generateBriefing({ force });
      return send(
        res,
        200,
        JSON.stringify(data),
        'application/json; charset=utf-8',
        cacheHeader(force ? { noStore: true } : { maxAge: 300, swr: 600 })
      );
    }

    if (pathname === '/' || pathname === '/economy-dashboard' || pathname === '/economy-dashboard.html') {
      return serveStatic(res, 'economy-dashboard.html');
    }

    if (pathname === '/manifest.json' || pathname.startsWith('/assets/')) {
      return serveStatic(res, pathname.slice(1));
    }

    send(res, 404, JSON.stringify({ error: 'Not found' }));
  } catch (error) {
    console.error(error.message);
    send(res, 502, JSON.stringify({ error: 'Data source unavailable' }));
  }
}).listen(port, () => {
  const aiStatus = process.env.GEMINI_API_KEY ? 'Gemini AI 활성' : '스마트 자동 요약 (GEMINI_API_KEY 미설정)';
  console.log(`경제 브리핑: http://localhost:${port} | 브리핑 모드: ${aiStatus}`);
});
