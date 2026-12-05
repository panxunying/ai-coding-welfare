#!/usr/bin/env node
/**
 * 请 IndexNow 搜索引擎（Bing / Yandex / Naver / Seznam 等）重新抓取落地页。
 *   node scripts/indexnow.mjs
 *
 * 只在 CI 里、内容真的变了之后跑（触发条件见 .github/workflows/refresh.yml）。
 * 和 notify.mjs 一样是锦上添花：任何失败都只打日志，不把 CI 弄红。
 *
 * 提交前先确认密钥文件已经随 GitHub Pages 上线：刚推上去的那一两分钟 Pages 还在部署，
 * 这时候提交会被判「密钥无效」。探测地址带时间戳参数，免得 CDN 把部署前的 404 缓存下来。
 */
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { INDEXNOW_ENDPOINT, indexNowPayload, sitemapUrls } from './lib/indexnow.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { meta } = JSON.parse(await readFile(path.join(ROOT, 'data', 'sites.json'), 'utf8'));
const xml = await readFile(path.join(ROOT, 'docs', 'sitemap.xml'), 'utf8').catch(() => '');
const payload = indexNowPayload({ meta, urls: sitemapUrls(xml) });

if (!payload) {
  console.log('· 没有配置 meta.indexNowKey，或 sitemap 里没有落地页地址，跳过 IndexNow。');
  process.exit(0);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function keyIsLive() {
  for (let i = 0; i < 9; i += 1) {
    try {
      const res = await fetch(`${payload.keyLocation}?t=${Date.now()}`, { signal: AbortSignal.timeout(15_000) });
      if (res.ok && (await res.text()).trim() === payload.key) return true;
    } catch {
      // 网络抖动当作还没上线，下一轮再看
    }
    await sleep(20_000);
  }
  return false;
}

if (!(await keyIsLive())) {
  console.log(`· 密钥文件 ${payload.keyLocation} 三分钟内没上线（Pages 可能还在部署），本轮跳过 IndexNow。`);
  process.exit(0);
}

try {
  const res = await fetch(INDEXNOW_ENDPOINT, {
    method: 'POST',
    headers: { 'content-type': 'application/json; charset=utf-8' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(30_000),
  });
  // 200 已收到；202 已收到、密钥待校验；403 密钥不对；422 地址不属于该站；429 提交太频繁
  console.log(`${res.ok ? '✔' : '⚠'} IndexNow 提交 ${payload.urlList.length} 个地址：HTTP ${res.status}`);
} catch (err) {
  console.log(`⚠ IndexNow 提交失败：${err.message}`);
}
