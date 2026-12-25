#!/usr/bin/env node
/**
 * 用 data/*.json 重新生成 README.md 与整个 docs/ 站点。
 *   node scripts/build.mjs
 *
 * 页面清单（都是生成物，不要手改）：
 *   docs/index.html            总览
 *   docs/sites/<id>/index.html 每站一页，吃「站名 + 邀请码 / 怎么配」这类长尾词
 *   docs/compare/index.html    按次 vs 按量折算横评
 *   docs/status/index.html     可用性历史
 *   docs/changelog/index.html  变动日志
 *   docs/feed.xml              Atom 订阅
 *   docs/llms.txt              给 AI 搜索读的 Markdown 站点摘要
 *   docs/<indexNowKey>.txt     IndexNow 密钥文件（scripts/indexnow.mjs 靠它证明站点归属）
 */
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { renderReadme } from './lib/render-readme.mjs';
import { renderHtml } from './lib/render-html.mjs';
import { renderSitePage } from './lib/render-site-page.mjs';
import { renderComparePage, renderStatusPage, renderChangelogPage } from './lib/render-aux-pages.mjs';
import { groupByDay, renderAtom } from './lib/changelog.mjs';
import { EMPTY_HISTORY } from './lib/history.mjs';
import { auditCredits } from './lib/credits.mjs';
import { auditBoards } from './lib/boards.mjs';
import { activeSites, archivedSites } from './lib/archived.mjs';
import { TRANSLATED_LANGUAGES } from './lib/locales.mjs';
import { validateCatalog, renderLocalizedReadme, renderLocalizedHome, renderLocalizedSite } from './lib/render-localized.mjs';
import { renderLlmsTxt } from './lib/render-llms.mjs';
import { keyFile } from './lib/indexnow.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const p = (...s) => path.join(ROOT, ...s);
const readJson = async (rel, fallback) => {
  try {
    return JSON.parse(await readFile(p(rel), 'utf8'));
  } catch {
    return fallback;
  }
};

const { meta, sites: allSites } = JSON.parse(await readFile(p('data', 'sites.json'), 'utf8'));
if (!allSites.length) throw new Error('data/sites.json 里没有任何站点');
// 归档站不算合计、不进 sitemap；旧详情页覆盖为归档说明，避免旧链接继续推荐注册。
const sites = activeSites(allSites);
const dead = archivedSites(allSites);
if (dead.length) console.warn(`📦 ${dead.length} 个站点已归档：${dead.map((s) => s.name).join('、')} → 历史区`);

const live = await readJson('data/live.json', { generatedAt: null, sites: [] });
if (!live.generatedAt) console.warn('⚠ 找不到 data/live.json，先跑 `npm run refresh` 才有实时数据，本次按空数据生成。');
const history = await readJson('data/history.json', EMPTY_HISTORY);
const changelog = await readJson('data/changelog.json', { events: [] });
const groups = groupByDay(changelog.events ?? []);
const catalogs = await Promise.all(TRANSLATED_LANGUAGES.map(async (locale) => {
  const catalog = JSON.parse(await readFile(p('data', 'locales', `${locale.id}.json`), 'utf8'));
  if (catalog.locale !== locale.id) throw new Error(`Locale mismatch: ${locale.id}`);
  return catalog;
}));
const reference = catalogs.find((c) => c.locale === 'en');
for (const catalog of catalogs) validateCatalog(catalog, reference, allSites);

// 额度是手工登记的，站点改政策时不会自己变；和接口实测值对不上就提醒一声
// 归档站已死、不再探测，登记值与接口值对不上也没有意义，跳过
for (const w of auditCredits(sites, live)) console.warn(`⚠ ${w}`);
for (const w of auditBoards(sites)) console.warn(`⚠ ${w}`);

await writeFile(p('README.md'), renderReadme({ meta, sites: allSites, live, groups, history }), 'utf8');

// 样式内联进 HTML：每一页都变成单文件，直接丢给别人打开、或转发到社群都不会掉样式
const css = await readFile(p('docs', 'assets', 'style.css'), 'utf8');
const byId = new Map((live.sites ?? []).map((s) => [s.id, s]));

const write = async (rel, content) => {
  await mkdir(path.dirname(p('docs', rel)), { recursive: true });
  await writeFile(p('docs', rel), content.replace(/[ \t]+$/gm, ''), 'utf8');
};

await write('index.html', renderHtml({ meta, sites: allSites, live, css, groups, history }));
await write('.nojekyll', '');

for (const site of allSites) {
  await write(
    `sites/${site.id}/index.html`,
    renderSitePage({
      meta,
      site,
      snap: byId.get(site.id),
      live,
      css,
      history,
      siblings: sites.filter((s) => s.id !== site.id).map(({ id, name, subtitle }) => ({ id, name, subtitle })),
    }),
  );
}

await write('compare/index.html', renderComparePage({ meta, sites, live, css }));
await write('status/index.html', renderStatusPage({ meta, sites, live, css, history }));
await write('changelog/index.html', renderChangelogPage({ meta, groups, live, css, siteIds: sites.map((s) => s.id) }));
await write('feed.xml', renderAtom({ meta, groups, updated: changelog.updatedAt ?? live.generatedAt }));
await write('llms.txt', renderLlmsTxt({ meta, sites: allSites, live }));
const indexNow = keyFile(meta);
if (indexNow) await write(indexNow.path, indexNow.content);

for (const locale of TRANSLATED_LANGUAGES) {
  const catalog = catalogs.find((c) => c.locale === locale.id);
  const args = { meta, sites: allSites, live, css, catalog, groups, history };
  await writeFile(p(locale.readme), renderLocalizedReadme(args), 'utf8');
  await write(`${locale.path}index.html`, renderLocalizedHome(args));
  for (const site of allSites) {
    const siblings = sites
      .filter((s) => s.id !== site.id)
      .map(({ id, name }) => ({ id, name, summary: catalog.sites[id]?.summary ?? '' }));
    await write(`${locale.path}sites/${site.id}/index.html`, renderLocalizedSite({
      ...args, site, snap: byId.get(site.id), siblings,
    }));
  }
}

// 落地页要被搜到才有推广价值：robots + 把每一页都写进 sitemap
const base = meta.pagesUrl?.replace(/\/?$/, '/') ?? '';
const day = (live.generatedAt ?? new Date().toISOString()).slice(0, 10);
const urls = [
  { loc: base, freq: 'daily', pri: '1.0' },
  { loc: `${base}compare/`, freq: 'weekly', pri: '0.8' },
  { loc: `${base}status/`, freq: 'daily', pri: '0.7' },
  { loc: `${base}changelog/`, freq: 'daily', pri: '0.7' },
  ...sites.map((s) => ({ loc: `${base}sites/${s.id}/`, freq: 'daily', pri: '0.9' })),
  ...TRANSLATED_LANGUAGES.flatMap((locale) => [
    { loc: `${base}${locale.path}`, freq: 'daily', pri: '0.9' },
    ...sites.map((s) => ({ loc: `${base}${locale.path}sites/${s.id}/`, freq: 'daily', pri: '0.8' })),
  ]),
];

await write('robots.txt', `User-agent: *\nAllow: /\nSitemap: ${base}sitemap.xml\n`);
await write(
  'sitemap.xml',
  [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...urls.map(
      (u) =>
        `  <url><loc>${u.loc}</loc><lastmod>${day}</lastmod><changefreq>${u.freq}</changefreq><priority>${u.pri}</priority></url>`,
    ),
    '</urlset>',
    '',
  ].join('\n'),
);

if (/USERNAME/.test(`${meta.repoUrl}${meta.pagesUrl}`)) {
  console.warn('⚠ data/sites.json 的 meta.repoUrl / meta.pagesUrl 还是占位的 USERNAME，推到 GitHub 前记得改成你的用户名。');
}

console.log(`✔ README.md + ${catalogs.length} 种翻译已生成（${sites.length} 个站点）`);
console.log(`✔ docs/ 已生成 ${urls.length} 个页面 + ${dead.length * (catalogs.length + 1)} 个归档说明页 + feed.xml + sitemap.xml + llms.txt`);
