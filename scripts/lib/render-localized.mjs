/** Translated guides share all numeric facts, routing, ecosystem links and signup rules with the Chinese edition. */
import { staleHours } from './newapi.mjs';
import { creditPlan, usdTotals, formatTokenCount } from './credits.mjs';
import { activeSites, archivedSites, isArchived, archivedAt } from './archived.mjs';
import { BOARDS, BOARD_META, siteBoard } from './boards.mjs';
import { signupRoute, acceptsNew } from './signup.mjs';
import { esc, htmlCellText, htmlLinkify, fmt, pageShell, breadcrumb, faqLd, copyScript } from './layout.mjs';
import { language, readmeLanguagesCentered, forwardArrow } from './locales.mjs';
import { communityReadme, communityBanner } from './community.mjs';
import {
  supportsAutoCheckin,
  ecosystemReadmeLinks,
  ecosystemReadmeCallout,
  siteCheckinReadmeNote,
  ecosystemSectionHtml,
  siteCheckinBannerHtml,
} from './ecosystem.mjs';
import { coverage, uptime } from './history.mjs';
import { plainFaq, faqHtml, faqMarkdown } from './faq.mjs';
import { reviewOf } from './ratings.mjs';
import {
  cleanText,
  safeModelValue,
  escapeBashDoubleQuoted,
  escapeBashSingleQuoted,
  escapePowerShellDoubleQuoted,
  escapeTomlString,
  escapeTomlKey,
  escapePythonString,
  escapeMdCode,
} from './sanitize.mjs';

export const OCTOVERSE_URL = 'https://github.blog/news-insights/octoverse/octoverse-a-new-developer-joins-github-every-second-as-ai-leads-typescript-to-1/';

const F = '```';
const shield = (s) => encodeURIComponent(String(s).replace(/-/g, '--').replace(/_/g, '__'));
const B = (label, msg, color) => `https://img.shields.io/badge/${shield(label)}-${shield(msg)}-${color}`;

export function interpolate(template, values = {}) {
  return template.replace(/\{(\w+)\}/g, (_, key) => {
    if (!Object.hasOwn(values, key)) throw new Error(`Missing translation variable: ${key}`);
    return String(values[key]);
  });
}
const placeholders = (s) => [...String(s).matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',');

/** Fail fast on missing text/variables so a refresh cannot publish half-translated pages. */
export function validateCatalog(catalog, reference, sites) {
  language(catalog.locale);
  function check(value, source, path) {
    if (typeof source === 'string') {
      if (typeof value !== 'string' || !value.trim() || placeholders(value) !== placeholders(source)) {
        throw new Error(`${catalog.locale}: invalid translation ${path}`);
      }
    } else {
      if (!value || Array.isArray(value) !== Array.isArray(source) || Object.keys(value).sort().join() !== Object.keys(source).sort().join()) {
        throw new Error(`${catalog.locale}: missing/extra keys at ${path}`);
      }
      for (const key of Object.keys(source)) check(value[key], source[key], `${path}.${key}`);
    }
  }
  check(catalog.ui, reference.ui, 'ui');
  for (const site of activeSites(sites)) {
    if (!reference.sites[site.id]) throw new Error(`en: missing site translation ${site.id}`);
    check(catalog.sites[site.id], reference.sites[site.id], `sites.${site.id}`);
  }
}

const md = (s) => esc(s).replace(/\|/g, '\\|').replace(/`/g, '&#96;').replace(/[\r\n]+/g, ' ');
const link = (url, label) => `<a href="${esc(url)}">${esc(label)}</a>`;
const paragraph = (text, cls = 'section-copy') => `<p class="${cls}">${esc(text)}</p>`;
const list = (items, tag = 'ul') => `<${tag} class="hl">${items.map((s) => `<li>${esc(s)}</li>`).join('')}</${tag}>`;
const date = (iso, ui) => iso ? fmt(iso) : ui.unknown;

function amount(value, plan, ui, approx = false) {
  if (value == null) return ui.unpublished;
  const prefix = approx ? '≈' : '';
  if (plan.unit === 'usd') return `${prefix}$${value}`;
  if (plan.unit === 'cny') return `${prefix}¥${value}`;
  const unit = plan.unit === 'point' ? ui.points : plan.unit === 'site-usd' ? ui.siteUnits : plan.unit;
  const formatted = plan.unit === 'tokens' ? formatTokenCount(value) : value;
  return `${prefix}${formatted} ${unit}`;
}

function localizeLoginMethod(method, ui) {
  if (method === '账号密码') return ui.passwordLogin;
  if (method === '微信') return 'WeChat';
  if (method === '邮箱') return ui.emailLogin;
  return String(method).replace(/（/g, ' (').replace(/）/g, ')');
}

function localizeModelsSummary(text, ui) {
  return String(text)
    .replace(/Gemini\s*绘图/g, `Gemini ${ui.imageLabel}`)
    .replace(/等\s*(\d+\+?)\s*模型/g, (_, count) => interpolate(ui.moreModelsLabel, { count }))
    .replace(/国产模型/g, ui.cnModels)
    .replace(/系列/g, ` ${ui.seriesLabel}`)
    .replace(/\s*等$/, ` ${ui.etcLabel}`)
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function protocolLabel(site, ui) {
  const protos = [site.endpoints?.anthropic && 'Anthropic', site.endpoints?.openai && 'OpenAI'].filter(Boolean);
  if (protos.length) return protos.join(' + ');
  const client = site.setup?.client;
  if (!client) return ui.checkInDashboard;
  if (client === 'Codex CLI') return 'Codex CLI';
  if (client === 'OpenAI 兼容') return ui.openaiCompatible;
  if (client === 'Mirasim 客户端') return interpolate(ui.clientApp, { name: 'Mirasim' });
  if (client === '机器人内查看') return ui.checkInBot;
  if (client === '控制台内查看') return ui.checkInDashboard;
  return client;
}

function breakdownText(site, plan, sub, copy, ui) {
  if (sub) return sub.estimates.map((e) => `${e.model} ${interpolate(ui.requests, { count: e.requests.toLocaleString('en-US') })}`).join(' / ');
  const extra = plan.signupExtra ? ` + ${amount(plan.signupExtra.amount, { unit: plan.signupExtra.unit }, ui)} ${copy.signupExtraLabel}` : '';
  const items = [
    plan.signup != null ? `${site.credits?.signupLabel ? copy.signupLabel : ui.signup} ${amount(plan.signup, plan, ui)}${extra}` : null,
    plan.invite != null ? `${ui.invite} ${amount(plan.invite, plan, ui)}` : null,
    plan.daily != null ? `${plan.resets ? ui.dailyPool : ui.firstCheckin} ${amount(plan.daily, plan, ui, plan.approx)}` : null,
  ].filter(Boolean);
  if (!items.length) return '—';
  if (items.length === 1 && plan.resets) return `${ui.pool} ${amount(plan.daily, plan, ui, plan.approx)}`;
  return items.join(' + ');
}

function modelsColHtml(site, snap, sub, ui) {
  if (sub) return htmlCellText(`${sub.estimates.length} (${ui.officialPricing})`);
  if (snap?.models?.length) return htmlCellText(interpolate(ui.modelsCount, { count: snap.models.length }));
  if (site.modelsSummary) return `<b>${htmlCellText(localizeModelsSummary(site.modelsSummary, ui))}</b>`;
  if (snap?.services?.length) return htmlCellText(snap.services.join(' / '));
  return `<sub>${htmlCellText(ui.checkInDashboard)}</sub>`;
}

function refInSignupLink(signupUrl) {
  try {
    const ref = new URL(signupUrl);
    return ref.search !== '' || /^\/(?:r|ref|invite)\/[^/]+\/?$/.test(ref.pathname);
  } catch {
    return false;
  }
}

function siteView(site, snap, catalog, review = null) {
  const ui = catalog.ui;
  const raw = catalog.sites[site.id];
  if (!raw) throw new Error(`${catalog.locale}: missing site ${site.id}`);
  const copy = Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, interpolate(v, { inviteCode: site.inviteCode ?? '' })]));
  const plan = creditPlan(site, snap);
  const route = signupRoute(snap);
  const shut = route.state === 'closed';
  const sub = site.subscription;
  const extra = plan.signupExtra ? `${amount(plan.signupExtra.amount, { unit: plan.signupExtra.unit }, ui)} ${copy.signupExtraLabel}` : null;
  const first = sub ? `${sub.name} · ${interpolate(ui.perMonth, { amount: `$${sub.monthlyUsd}` })}` : `${amount(plan.firstDay, plan, ui, plan.approx)}${extra ? ` + ${extra}` : ''}`;
  const daily = sub ? interpolate(ui.window, { hours: sub.windowHours })
    : plan.daily != null ? `${interpolate(ui.perDay, { amount: amount(plan.daily, plan, ui, plan.approx) })} · ${plan.resets ? ui.pool : ui.checkin}`
    : plan.dailyNote ? copy.dailyNote
    : snap?.checkinEnabled === true ? ui.checkinUnknown : snap?.checkinEnabled === false ? ui.noCheckin : ui.unpublished;
  const state = shut ? ui.closed : snap?.online === true ? ui.online : snap?.online === false ? ui.offline : ui.unknown;
  const stateEmoji = shut ? '🟡' : snap?.online === true ? '🟢' : snap?.online === false ? '🔴' : '⚪';
  const oauthProviders = route.oauth.map((m) => cleanText(localizeLoginMethod(m, ui), 64));
  const loginList = (snap?.loginMethods ?? []).map((m) => cleanText(localizeLoginMethod(m, ui), 64)).filter(Boolean);
  const facts = [
    [ui.firstDay, first],
    // The third entry is an address: the rating links to the reviews on the forum.
    review ? [ui.rating, review.count ? `⭐ ${review.stars} (${review.count})` : ui.rate, review.url] : null,
    ...(!sub ? [
      plan.signup != null ? [site.credits?.signupLabel ? copy.signupLabel : ui.signup, `${amount(plan.signup, plan, ui)}${extra ? ` + ${extra}` : ''}`] : null,
      plan.invite != null ? [ui.invite, amount(plan.invite, plan, ui)] : null,
      [ui.daily, daily],
    ].filter(Boolean) : []),
    plan.inviter ? [ui.inviterBonus, `$${plan.inviter}`] : null,
    [ui.state, state],
    route.state === 'oauth' ? [ui.signup, interpolate(ui.oauth, { providers: oauthProviders.join(' / ') })] : null,
    snap?.version ? [ui.panelVersion, cleanText(snap.version, 64)] : null,
    loginList.length ? [ui.loginMethods, loginList.join(' / ')] : null,
    snap?.githubMinAccountAgeDays ? [ui.requirements, interpolate(ui.githubMinAge, { days: snap.githubMinAccountAgeDays })] : null,
    snap?.latencyMs != null ? [ui.latency, `${snap.latencyMs} ms`] : null,
    [ui.updated, date(snap?.staleFrom ?? snap?.checkedAt, ui)],
    site.remarks ? [ui.remarks, copy.remarks] : null,
  ].filter(Boolean);
  const warnings = [
    shut ? ui.closed : null,
    snap?.probeBlocked ? ui.blocked : null,
    snap?.dataStale || snap?.modelsSource === 'cached' ? interpolate(ui.cached, { at: date(snap.staleFrom ?? snap.checkedAt, ui) }) : null,
  ].filter(Boolean);
  return {
    site, snap, copy, plan, sub, route, shut, first, daily, state, stateEmoji, facts, warnings, review,
    breakdown: breakdownText(site, plan, sub, copy, ui),
    protocol: protocolLabel(site, ui),
    modelsCol: modelsColHtml(site, snap, sub, ui),
  };
}

function views(sites, live, catalog, meta) {
  const byId = new Map((live?.sites ?? []).map((s) => [s.id, s]));
  return activeSites(sites).map((site) => siteView(site, byId.get(site.id), catalog, reviewOf(meta, live, site.id)));
}
function totalsInfo(items) {
  return usdTotals(items.filter((v) => acceptsNew(v.snap)).map((v) => v.plan));
}
function totalsText(items, ui) {
  const total = totalsInfo(items);
  return interpolate(ui.total, { amount: `$${total.total}`, count: total.count });
}
function planLines(v, ui) {
  if (!v.sub) return [];
  return [
    interpolate(ui.window, { hours: v.sub.windowHours }),
    ...v.sub.estimates.map((e) => `${e.model}: ${interpolate(ui.requests, { count: e.requests.toLocaleString('en-US') })}`),
    ui.planNote,
  ];
}
function modelRows(v, ui) {
  return (v.snap?.models ?? []).map((m) => [
    m.name,
    m.fixedPrice != null ? ui.perRequestBadge : (m.ratio ?? '—'),
    m.fixedPrice == null && m.inputPerMTok != null ? `$${m.inputPerMTok}` : '—',
    m.fixedPrice == null && m.outputPerMTok != null ? `$${m.outputPerMTok}` : '—',
    m.fixedPrice != null ? `$${m.fixedPrice}` : '—',
    (m.protocols ?? []).join(' / ') || '—',
  ]);
}
const modelHeaders = (ui) => [ui.model, ui.ratio, ui.input, ui.output, ui.requestPrice, ui.protocol];
function markdownTable(headers, rows) {
  return [`| ${headers.map(md).join(' | ')} |`, `| ${headers.map(() => '---').join(' | ')} |`,
    ...rows.map((row) => `| ${row.join(' | ')} |`)].join('\n');
}

function endpoints(v) {
  return Object.entries(v.site.endpoints ?? {}).filter(([, url]) => url)
    .map(([protocol, url]) => [protocol === 'anthropic' ? 'Anthropic Base URL' : 'OpenAI Base URL', url]);
}

function claudeModel(v, ui) {
  return safeModelValue(v.snap?.defaults?.claude, ui.modelPlaceholder);
}
function openaiModel(v, ui) {
  return safeModelValue(v.snap?.defaults?.openai, safeModelValue(v.site.defaultModel, ui.modelPlaceholder));
}

function codeBlocksMarkdown(v, ui) {
  const anth = v.site.endpoints?.anthropic;
  const oai = v.site.endpoints?.openai;
  if (!anth && !oai) return [];
  const cm = claudeModel(v, ui);
  const om = openaiModel(v, ui);
  const responses = v.site.openaiWireApi === 'responses';
  const out = [];

  if (anth) {
    out.push(
      `<details open><summary><b>${esc(ui.claudeCodeSummary)}</b></summary>`,
      '',
      `${F}bash`,
      '# macOS / Linux',
      `export ANTHROPIC_BASE_URL="${escapeBashDoubleQuoted(anth)}"`,
      `export ANTHROPIC_AUTH_TOKEN="${escapeBashDoubleQuoted(ui.apiKeyPlaceholder)}"`,
      `export ANTHROPIC_MODEL="${escapeBashDoubleQuoted(cm)}"`,
      'npm install -g @anthropic-ai/claude-code@latest && claude',
      F,
      '',
      `${F}powershell`,
      '# Windows PowerShell',
      `$env:ANTHROPIC_BASE_URL = "${escapePowerShellDoubleQuoted(anth)}"`,
      `$env:ANTHROPIC_AUTH_TOKEN = "${escapePowerShellDoubleQuoted(ui.apiKeyPlaceholder)}"`,
      `$env:ANTHROPIC_MODEL = "${escapePowerShellDoubleQuoted(cm)}"`,
      'claude',
      F,
      '',
      '</details>',
      '',
    );
  }

  if (oai) {
    const mode = responses ? 'OpenAI Responses' : ui.openaiCompatible;
    const curlUrl = `${oai}/${responses ? 'responses' : 'chat/completions'}`;
    const curlBody = responses
      ? JSON.stringify({ model: om, input: 'ping', stream: true })
      : JSON.stringify({ model: om, messages: [{ role: 'user', content: 'ping' }] });
    out.push(
      `<details><summary><b>${esc(interpolate(ui.codexCliSummary, { mode }))}</b></summary>`,
      '',
      `${F}toml`,
      `model = "${escapeTomlString(om)}"`,
      `model_provider = "${escapeTomlString(v.site.id)}"`,
      '',
      `[model_providers.${escapeTomlKey(v.site.id)}]`,
      `name = "${escapeTomlString(v.site.name)}"`,
      `base_url = "${escapeTomlString(oai)}"`,
      `env_key = "${escapeTomlString(`${v.site.id.toUpperCase()}_API_KEY`)}"`,
      `wire_api = "${responses ? 'responses' : 'chat'}"`,
      ...(v.site.openaiAuthRequired ? ['requires_openai_auth = true'] : []),
      F,
      '',
      '</details>',
      '',
      `<details><summary><b>${esc(responses ? ui.openaiResponsesSdkSummary : ui.openaiSdkSummary)}</b></summary>`,
      '',
      `${F}python`,
      'from openai import OpenAI',
      '',
      `client = OpenAI(api_key="${escapePythonString(ui.apiKeyPlaceholder)}", base_url="${escapePythonString(oai)}")`,
      ...(responses
        ? [`resp = client.responses.create(model="${escapePythonString(om)}", input="ping", stream=True)`, 'for event in resp:', '    print(event)']
        : [`resp = client.chat.completions.create(model="${escapePythonString(om)}", messages=[{"role": "user", "content": "ping"}])`, 'print(resp.choices[0].message.content)']),
      F,
      '',
      interpolate(responses ? ui.responsesStreamNote : ui.generalClientNote, { url: `\`${escapeMdCode(oai)}\`` }),
      '',
      '</details>',
      '',
      `<details><summary><b>${esc(ui.connectivityTest)}</b></summary>`,
      '',
      `${F}bash`,
      `curl -s "${escapeBashDoubleQuoted(curlUrl)}" \\`,
      '  -H "Authorization: Bearer $KEY" -H "Content-Type: application/json" \\',
      `  -d '${escapeBashSingleQuoted(curlBody)}'`,
      F,
      '',
      '</details>',
      '',
    );
  }

  return out;
}

function boardCopy(board, ui) {
  const relay = board === 'relay';
  return {
    id: board,
    icon: BOARD_META[board].icon,
    badgeColor: BOARD_META[board].badgeColor,
    title: relay ? ui.boardRelayTitle : ui.boardPublicTitle,
    short: relay ? ui.boardRelayShort : ui.boardPublicShort,
    tagline: relay ? ui.boardRelayTagline : ui.boardPublicTagline,
    summary: relay ? ui.boardRelaySummary : ui.boardPublicSummary,
    pros: relay ? ui.boardRelayPros : ui.boardPublicPros,
    cons: relay ? ui.boardRelayCons : ui.boardPublicCons,
    fitFor: relay ? ui.boardRelayFit : ui.boardPublicFit,
  };
}

function boardGroupsOf(items, ui) {
  const grouped = { relay: [], public: [] };
  for (const v of items) grouped[siteBoard(v.site)].push(v);
  return BOARDS
    .filter((id) => grouped[id].length > 0)
    .map((id) => ({ id, copy: boardCopy(id, ui), items: grouped[id] }));
}

function boardsCompareMarkdownLocalized(ui) {
  return [
    `### ⚖️ ${ui.boardCompareTitle}`,
    '',
    ui.boardCompareIntro,
    '',
    markdownTable(
      [ui.boardCompareColDim, ui.boardCompareColRelay, ui.boardCompareColPublic],
      ui.boardCompareRows.map((row) => row.map(md)),
    ),
  ].join('\n');
}

function boardsCompareHtmlLocalized(ui) {
  const cards = BOARDS.map((id) => {
    const b = boardCopy(id, ui);
    return `<div class="board-compare-card board-compare-${id}">
      <h3>${b.icon} ${esc(b.title)}</h3>
      <p class="board-compare-tag">${esc(b.tagline)}</p>
      <dl class="board-pros-cons">
        <dt class="pro">${esc(ui.boardProsLabel)}</dt><dd>${esc(b.pros)}</dd>
        <dt class="con">${esc(ui.boardConsLabel)}</dt><dd>${esc(b.cons)}</dd>
        <dt class="fit">${esc(ui.boardFitLabel)}</dt><dd>${esc(b.fitFor)}</dd>
      </dl>
    </div>`;
  });
  return `<div class="board-compare" aria-label="${esc(ui.boardCompareTitle)}">${cards.join('')}</div>`;
}

function siteMarkdown(v, { meta, catalog }) {
  const ui = catalog.ui;
  const arrow = forwardArrow(catalog.locale);
  const b = boardCopy(siteBoard(v.site), ui);
  const source = `${meta.pagesUrl}sites/${v.site.id}/`;
  const checkinTip = siteCheckinReadmeNote(meta, v.site.id, ui);
  const rows = modelRows(v, ui);
  const lines = [
    `### ${v.stateEmoji} ${v.site.name}${v.site.recommended ? ` 🔥 ${ui.recommended}` : ''}`, '',
    `> ${v.copy.summary}`, '',
    `<a href="${esc(v.site.signupUrl)}"><img src="${B(ui.registerBadge, v.site.name, 'brightgreen?style=for-the-badge')}" alt="${esc(`${ui.registerBadge} ${v.site.name}`)}"></a>`, '',
    `**${ui.boardBelongsTo}**: ${b.icon} ${b.title} (${b.tagline})`, '',
    `[${v.shut ? ui.visitClosed : ui.visit} ${arrow}](${v.site.signupUrl}) · [${ui.details}](${meta.pagesUrl}${language(catalog.locale).path}sites/${v.site.id}/)${v.review ? ` · [${v.review.count ? `⭐ ${v.review.stars} (${v.review.count}) · ${ui.reviews}` : ui.rate} ${arrow}](${v.review.url})` : ''}`, '',
    ...v.warnings.map((text) => `> ${text}`), '',
    ...v.facts.map(([label, value, url], i) => {
      const cleanVal = cleanText(value, 0);
      return `- **${label}**: ${i === 0 && v.shut ? `~~${cleanVal}~~` : url ? `[${cleanVal}](${url})` : cleanVal}`;
    }), '',
    ...planLines(v, ui).map((text) => `> ${text}`),
    ...(v.sub ? ['', `[${ui.officialPricing}](${v.sub.sourceUrl}) · ${ui.verified}: ${v.sub.verifiedAt}`] : []), '',
    `#### ${ui.requirements}`, '', v.copy.registration, '',
    ...(v.site.inviteCode ? [`**${ui.inviteCode}: \`${v.site.inviteCode}\`**`, ''] : []),
    `#### ${ui.notes}`, '', v.copy.notes, '',
    `#### ${ui.setup}`, '', ui.setupNote, '',
    ...codeBlocksMarkdown(v, ui),
    ...endpoints(v).map(([label, url]) => `- ${label}: \`${url}\``),
    ...(v.site.setup?.dashboardUrl ? [`- [${ui.dashboard}](${v.site.setup.dashboardUrl})`] : []),
    ...(v.site.docsUrl ? [`- [${ui.docs}](${v.site.docsUrl})`] : []),
    ...(v.site.mirrors ?? []).map((m) => `- [${ui.mirrors}: ${m.homeUrl}](${m.signupUrl})`), '',
    ...(checkinTip ? [checkinTip, ''] : []),
    `#### ${ui.models}`, '', ui.modelsNote, '',
    rows.length ? markdownTable(modelHeaders(ui), rows.map((row) => row.map(md))) : ui.unpublished, '',
    `[${ui.sourceZh}](${source})`,
  ];
  return lines.join('\n');
}

function listedBadgeLocalized(meta, ui, locale) {
  const pages = `${(meta.pagesUrl ?? '').replace(/\/?$/, '/')}${language(locale).path}`;
  const img = B(ui.listedBadgeLabel, ui.title, '7c5cff');
  return { pages, img, html: `<a href="${esc(pages)}"><img src="${img}" alt="${esc(`${ui.listedBadgeLabel} ${ui.title}`)}"></a>` };
}

export function renderLocalizedReadme({ meta, sites, live, catalog, groups = [], history = null }) {
  const ui = catalog.ui;
  const lang = language(catalog.locale);
  const arrow = forwardArrow(catalog.locale);
  const pages = (meta.pagesUrl ?? '').replace(/\/?$/, '/');
  const repoName = String(meta.repoUrl ?? '').replace(/\/+$/, '').split('/').pop();
  const items = views(sites, live, catalog, meta);
  const onlineCount = items.filter((v) => v.snap?.online).length;
  const openItems = items.filter((v) => acceptsNew(v.snap));
  const closedItems = items.filter((v) => !acceptsNew(v.snap));
  const staleCount = items.filter((v) => staleHours(v.snap)).length;
  const totalInfo = totalsInfo(items);
  const codeItems = items.filter((v) => v.site.inviteCode);
  const hasCode = codeItems.length > 0;
  const hasRemarks = items.some((v) => v.site.remarks);
  const hasReviews = Boolean(meta.forumUrl);
  const boardGroups = boardGroupsOf(items, ui);

  const renderBoardTable = (list) => {
    const headers = [
      `<th width="20%">${hasReviews ? `${htmlCellText(ui.site)} · ${htmlCellText(ui.rating)}` : htmlCellText(ui.site)}</th>`,
      `<th width="34%">${htmlCellText(ui.firstDay)} · ${htmlCellText(ui.daily)}</th>`,
      `<th width="27%">${htmlCellText(ui.protocol)} · ${htmlCellText(ui.modelsCol)}</th>`,
      `<th width="19%" align="center">${hasCode ? `${htmlCellText(ui.registerShort)} · ${htmlCellText(ui.inviteCodeCol)}` : htmlCellText(ui.registerShort)}</th>`,
    ];
    const bodies = list.map((v) => {
      const siteLines = [
        `<b>${htmlCellText(v.site.name)}</b>${v.site.recommended ? ' 🔥' : ''}`,
        `${v.stateEmoji} ${htmlCellText(v.state)}`,
        v.review ? `<sub><a href="${esc(v.review.url)}">${htmlCellText(v.review.count ? `⭐ ${v.review.stars} (${v.review.count})` : ui.rate)}</a></sub>` : null,
      ].filter(Boolean);
      const creditLines = [
        v.shut ? `<del>${htmlCellText(v.first)}</del>` : `<b>${htmlCellText(v.first)}</b>`,
        v.breakdown && v.breakdown !== '—' ? `<sub>${htmlCellText(ui.breakdown)}: ${htmlCellText(v.breakdown)}</sub>` : null,
        `<sub>${htmlCellText(ui.daily)}: ${htmlCellText(v.daily)}</sub>`,
      ].filter(Boolean);
      const modelLines = [
        `<code>${htmlCellText(v.protocol)}</code>`,
        v.modelsCol,
      ];
      const codeHtml = v.site.inviteCode
        ? `<sub>${htmlCellText(ui.inviteCodeCol)}: <code>${htmlCellText(v.site.inviteCode)}</code></sub>`
        : refInSignupLink(v.site.signupUrl)
          ? `<sub>${htmlCellText(ui.includedInLink)}</sub>`
          : `<sub>${htmlCellText(ui.inviteCodeCol)}: —</sub>`;
      const actionLines = [
        `<a href="${esc(v.site.signupUrl)}"><b>${htmlCellText(v.shut ? ui.visitClosed : ui.visit)} ${arrow}</b></a>`,
        ...(hasCode ? [codeHtml] : []),
      ];
      const remarkRow = hasRemarks && v.site.remarks
        ? [`<tr><td colspan="4"><sub><b>${htmlCellText(ui.remarks)}:</b> ${htmlLinkify(v.copy.remarks)}</sub></td></tr>`]
        : [];
      return [
        '<tbody>',
        '<tr valign="top">',
        `<td>${siteLines.join('<br>')}</td>`,
        `<td>${creditLines.join('<br>')}</td>`,
        `<td>${modelLines.join('<br>')}</td>`,
        `<td align="center">${actionLines.join('<br>')}</td>`,
        '</tr>',
        ...remarkRow,
        '</tbody>',
      ].join('\n');
    });
    return [
      '<table width="100%">',
      '<thead>',
      `<tr>${headers.join('')}</tr>`,
      '</thead>',
      ...bodies,
      '</table>',
    ].join('\n');
  };

  const quickLinks = boardGroups.length > 1
    ? boardGroups.map((g) => `  <b>${g.copy.icon} ${esc(g.copy.title)}:</b> ` + g.items.map((v) => `<a href="${esc(v.site.signupUrl)}"><b>${esc(v.site.name)} ${esc(ui.registerShort)}</b></a>`).join(' · ')).join('<br>\n')
    : items.map((v) => `  <a href="${esc(v.site.signupUrl)}"><b>${esc(v.site.name)} ${esc(ui.registerShort)}</b></a>`).join(' ·\n');

  const boardTables = boardGroups.flatMap((g) => [
    `### ${g.copy.icon} ${g.copy.title}`, '',
    `> **${interpolate(ui.boardCount, { count: g.items.length })}** · ${g.copy.summary}`, '',
    renderBoardTable(g.items), '',
  ]);

  const boardDetailSections = boardGroups.map((g) => {
    const header = boardGroups.length > 1
      ? `> **${g.copy.icon} ${interpolate(ui.boardDetailsHeader, { title: g.copy.title, count: g.items.length })}** — ${g.copy.tagline}\n\n`
      : '';
    return header + g.items.map((v) => siteMarkdown(v, { meta, catalog })).join('\n\n---\n\n');
  }).join('\n\n---\n\n');

  const cov = coverage(history ?? { samples: [] });
  const covText = cov.samples ? interpolate(ui.changesCoverage, { samples: cov.samples, days: cov.days }) : '';
  const badge = listedBadgeLocalized(meta, ui, catalog.locale);
  const formLink = `[${ui.submitForm}](${meta.repoUrl}/issues/new/choose)`;
  const listingSteps = meta.forumUrl
    ? ui.listingStepsForum.map((step, i) => `${i + 1}. ${interpolate(step, {
        forumLink: `[${ui.forum}](${meta.forumUrl}t/listing)`,
        formLink,
      })}`)
    : [interpolate(ui.listingStepPlain, { formLink })];

  // GitHub detects direction per paragraph, but tables and lists need an RTL container.
  // Tip/Note alert boxes only render at the top level, so they stay outside of it.
  const rtl = lang.dir === 'rtl';
  const open = rtl ? ['<div dir="rtl">', ''] : [];
  const close = rtl ? ['</div>', ''] : [];

  const navLinks = [
    `<a href="${esc(`${pages}${lang.path}`)}">🌐 ${esc(ui.website)}</a>`,
    ...ecosystemReadmeLinks(meta, ui),
    `<a href="${esc(`${pages}compare/`)}">📊 ${esc(ui.compareZh)}</a>`,
    `<a href="${esc(`${pages}status/`)}">🩺 ${esc(ui.statusZh)}</a>`,
    `<a href="${esc(`${pages}changelog/`)}">🗓 ${esc(ui.historyZh)}</a>`,
    `<a href="${esc(`${pages}feed.xml`)}">🔔 ${esc(ui.feedZh)}</a>`,
  ];

  const tableNotes = [
    `> **${ui.updated}:** \`${date(live?.generatedAt, ui)}\` · ${ui.totalsNote}`,
    meta.forumUrl ? `> ${interpolate(ui.ratingNote, { forumLink: `[${ui.forum}](${meta.forumUrl}ratings)` })}` : null,
    codeItems.length ? `> ${interpolate(ui.inviteCodeNote, { codes: codeItems.map((v) => `${v.site.name} \`${v.site.inviteCode}\``).join(', ') })}` : null,
    `> **${totalsText(items, ui)}**`,
    closedItems.length ? `> 🟡 ${interpolate(ui.closedNote, { sites: closedItems.map((v) => `**${v.site.name}**`).join(', '), changelogLink: `[${ui.historyZh}](${pages}changelog/)` })}` : null,
    staleCount > 0 ? `> 🟡 ${interpolate(ui.staleNote, { count: staleCount })}` : null,
    `> ${ui.dataNote}`,
  ].filter(Boolean);

  return [
    ...open,
    `<h1 align="center">${esc(ui.title)}</h1>`, '',
    readmeLanguagesCentered(catalog.locale), '',
    `<p align="center">${esc(ui.tagline)}</p>`, '',
    '<p align="center">',
    `  <img src="${B(ui.badgeSites, interpolate(ui.badgeSitesCount, { count: items.length }), 'blue')}" alt="${esc(ui.badgeSites)}">`,
    ...(boardGroups.length > 1
      ? boardGroups.map((g) => `  <img src="${B(g.copy.short, interpolate(ui.badgeSitesCount, { count: g.items.length }), g.copy.badgeColor)}" alt="${esc(g.copy.short)}">`)
      : []),
    `  <img src="${B(ui.badgeOnline, `${onlineCount}/${items.length}`, onlineCount === items.length ? 'brightgreen' : 'orange')}" alt="${esc(ui.badgeOnline)}">`,
    ...(closedItems.length ? [`  <img src="${B(ui.badgeOpen, `${openItems.length}/${items.length}`, 'yellow')}" alt="${esc(ui.badgeOpen)}">`] : []),
    ...(totalInfo.best > 0 ? [`  <img src="${B(ui.badgeBest, interpolate(ui.badgeUpTo, { amount: `$${totalInfo.best}` }), 'success')}" alt="${esc(ui.badgeBest)}">`] : []),
    `  <img src="${B(ui.updated, date(live?.generatedAt, ui).replace(/:/g, '.'), 'informational')}" alt="${esc(ui.updated)}">`,
    '</p>', '',
    '<p align="center">',
    quickLinks,
    '</p>', '',
    `<p align="center">${navLinks.join(' · ')}</p>`, '',
    ...close,
    ...communityReadme(meta, ui, catalog.locale),
    ...ecosystemReadmeCallout(meta, ui),
    '> [!TIP]', `> **📣 ${ui.submitTitle}**`, '>', `> ${ui.submitText}`, '>',
    `> ${submitLinks(meta, ui).map(([url, label], i) => i ? `[${label}](${url})` : `**[${label}](${url})**`).join(' · ')}`, '',
    ...open,
    '---', '',
    ui.intro, '',
    `## 🚀 ${ui.overview}`, '',
    ...(boardGroups.length ? [boardsCompareMarkdownLocalized(ui), ''] : []),
    ...boardTables,
    tableNotes.join('\n>\n'), '',
    `## ⚡ ${ui.quickstart}`, '',
    ...ui.steps.map((s, i) => `${i + 1}. ${s}`), '',
    `${F}bash`,
    `# ${ui.quickstartBashComment}`,
    `git clone --depth 1 ${meta.repoUrl}.git && cd ${repoName}`,
    'bash scripts/quickstart.sh',
    F, '',
    `${F}powershell`,
    `# ${ui.quickstartPsComment}`,
    `git clone --depth 1 ${meta.repoUrl}.git; cd ${repoName}`,
    'powershell -ExecutionPolicy Bypass -File scripts/quickstart.ps1',
    F, '',
    `## 📚 ${ui.siteDetails}`, '',
    boardDetailSections, '',
    '---', '',
    `## 📦 ${ui.archive}`, '', ui.archiveNote, '',
    ...archivedSites(sites).map((s) => `- **${s.name ?? s.id}** ([${s.id}](${pages}sites/${s.id}/)) · ${s.archived.at ?? ''}`), '',
    '---', '',
    `## 🔔 ${ui.changesTitle}`, '',
    interpolate(ui.changesDesc, { coverage: covText }), '',
    `- ${ui.watchReleases}`,
    `- ${interpolate(ui.subscribeAtom, { atomLink: `[${ui.feedZh}](${pages}feed.xml)` })}`,
    `- ${interpolate(ui.browseOnline, { changelogLink: `[${ui.historyZh}](${pages}changelog/)`, statusLink: `[${ui.statusZh}](${pages}status/)` })}`, '',
    interpolate(ui.fullChangelog, { changelogFile: '[CHANGELOG.md](CHANGELOG.md)' }), '',
    '---', '',
    `## 🧰 ${ui.repoTitle}`, '',
    ui.maintenanceNote, '',
    ui.repoRunLocal, '',
    `${F}bash`,
    'npm test',
    'npm run refresh',
    'npm run history',
    'npm run build',
    'npm run check',
    F, '',
    `## ❓ ${ui.faqTitle}`, '',
    ...faqMarkdown(ui.faq),
    `## 🤝 ${ui.listingTitle}`, '',
    ...listingSteps, '',
    interpolate(ui.listingCriteria, { forumReq: meta.forumUrl ? ui.listingForumReq : '' }), '',
    `${ui.listedBadgePrompt} [![${ui.listedBadgeLabel} ${ui.title}](${badge.img})](${badge.pages})`, '',
    `${F}html`,
    badge.html,
    F, '',
    `## ⚠️ ${ui.safety}`, '', ...ui.disclaimer.map((s) => `- ${s}`), '',
    `## 🌐 ${ui.selection}`, '', ui.selectionNote, '', `[${ui.report}](${OCTOVERSE_URL})`, '',
    '---', '',
    `<p align="center"><b>${esc(ui.starFooter)}</b></p>`, '',
    ...close,
  ].join('\n');
}

function factsHtml(v) {
  return `<dl class="kv">${v.facts.map(([label, value, url], i) => `<dt>${esc(label)}</dt><dd>${i === 0 ? `<b${v.shut ? ' class="struck"' : ''}>${esc(value)}</b>` : url ? link(url, value) : esc(value)}</dd>`).join('')}</dl>`;
}
function planHtml(v, ui) {
  return v.sub ? `<div class="subscription">${planLines(v, ui).map((s) => paragraph(s)).join('')}
    ${link(v.sub.sourceUrl, ui.officialPricing)} · ${esc(ui.verified)}: ${esc(v.sub.verifiedAt)}</div>` : '';
}
/** Direct submission comes first; the forum guide is optional and recommended. */
function submitLinks(meta, ui) {
  return [
    [`${meta.repoUrl}/issues/new/choose`, ui.submitForm],
    meta.forumUrl ? [`${meta.forumUrl}t/listing`, ui.submit] : null,
    [`${meta.repoUrl}/issues`, ui.browse],
  ].filter(Boolean);
}
function callout(meta, ui) {
  return `<aside class="announce"><strong>📣 ${esc(ui.submitTitle)}</strong><span>${esc(ui.submitText)}</span>
    ${submitLinks(meta, ui).map(([url, label]) => link(url, label)).join(' ')}</aside>`;
}
function button(v, ui, arrow, cls = 'btn-ghost') {
  return `<a class="btn ${cls}" href="${esc(v.site.signupUrl)}" target="_blank" rel="noopener">${esc(v.shut ? ui.visitClosed : ui.visit)} ${arrow}</a>`;
}
function modelTable(v, ui) {
  const rows = modelRows(v, ui);
  return rows.length ? `<div class="table-wrap" tabindex="0" role="region" aria-label="${esc(ui.models)}"><table>
    <caption>${esc(v.site.name)} — ${esc(ui.models)}</caption><thead><tr>${modelHeaders(ui).map((h) => `<th scope="col">${esc(h)}</th>`).join('')}</tr></thead>
    <tbody>${rows.map((r) => `<tr>${r.map((cell, i) => `<td>${i === 0 ? `<code>${esc(cell)}</code>` : esc(cell)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>` : paragraph(ui.unpublished);
}

function claudeCardSnippet(v, ui) {
  if (!v.site.endpoints?.anthropic) return '';
  const code = [
    `export ANTHROPIC_BASE_URL="${escapeBashDoubleQuoted(v.site.endpoints.anthropic)}"`,
    `export ANTHROPIC_AUTH_TOKEN="${escapeBashDoubleQuoted(ui.apiKeyPlaceholder)}"`,
    `export ANTHROPIC_MODEL="${escapeBashDoubleQuoted(claudeModel(v, ui))}"`,
    'claude',
  ].join('\n');
  return `<pre><code>${esc(code)}</code></pre><button class="copy" type="button">${esc(ui.copyConfig)}</button>`;
}

function globalModelsTable(items, ui) {
  const rows = [];
  for (const v of items) {
    for (const m of v.snap?.models ?? []) {
      const fixed = m.fixedPrice != null;
      rows.push(
        `<tr><td>${esc(v.site.name)}</td><td><code>${esc(m.name)}</code></td><td>${esc(fixed ? ui.perRequestBadge : (m.ratio ?? '—'))}</td>` +
        `<td>${fixed ? '—' : m.inputPerMTok != null ? `$${m.inputPerMTok}` : '—'}</td>` +
        `<td>${fixed ? '—' : m.outputPerMTok != null ? `$${m.outputPerMTok}` : '—'}</td>` +
        `<td>${fixed ? `<b>$${m.fixedPrice}</b>` : '—'}</td>` +
        `<td>${esc((m.protocols ?? []).join(' / ') || '—')}</td></tr>`,
      );
    }
  }
  if (!rows.length) return '';
  return `<section id="models"><h2>${esc(ui.allModelsTitle)}</h2>${paragraph(ui.modelsNote)}
    <div class="table-wrap" tabindex="0" role="region" aria-label="${esc(ui.allModelsTitle)}"><table>
    <thead><tr><th>${esc(ui.site)}</th>${modelHeaders(ui).map((h) => `<th scope="col">${esc(h)}</th>`).join('')}</tr></thead>
    <tbody>${rows.join('')}</tbody></table></div></section>`;
}

function configBlocksHtml(v, ui) {
  const anth = v.site.endpoints?.anthropic;
  const oai = v.site.endpoints?.openai;
  const cm = claudeModel(v, ui);
  const om = openaiModel(v, ui);
  const responses = v.site.openaiWireApi === 'responses';
  const out = [];

  if (anth) {
    out.push(`<h3>${esc(ui.claudeCodeSummary)}</h3>
      <pre><code>${esc([
        `export ANTHROPIC_BASE_URL="${escapeBashDoubleQuoted(anth)}"`,
        `export ANTHROPIC_AUTH_TOKEN="${escapeBashDoubleQuoted(ui.apiKeyPlaceholder)}"`,
        `export ANTHROPIC_MODEL="${escapeBashDoubleQuoted(cm)}"`,
        'npm install -g @anthropic-ai/claude-code@latest && claude',
      ].join('\n'))}</code></pre><button class="copy" type="button">${esc(ui.copyConfig)}</button>`);
  }
  if (oai) {
    const mode = responses ? 'OpenAI Responses' : ui.openaiCompatible;
    out.push(`<h3>${esc(interpolate(ui.codexCliSummary, { mode }))}</h3>
      <pre><code>${esc([
        `model = "${escapeTomlString(om)}"`,
        `model_provider = "${escapeTomlString(v.site.id)}"`,
        '',
        `[model_providers.${escapeTomlKey(v.site.id)}]`,
        `name = "${escapeTomlString(v.site.name)}"`,
        `base_url = "${escapeTomlString(oai)}"`,
        `env_key = "${escapeTomlString(`${v.site.id.toUpperCase()}_API_KEY`)}"`,
        `wire_api = "${responses ? 'responses' : 'chat'}"`,
        ...(v.site.openaiAuthRequired ? ['requires_openai_auth = true'] : []),
      ].join('\n'))}</code></pre><button class="copy" type="button">${esc(ui.copyConfig)}</button>
      <h3>${esc(responses ? ui.openaiResponsesSdkSummary : ui.openaiSdkSummary)}</h3>
      <p class="hint">${faqHtml(interpolate(responses ? ui.responsesStreamNote : ui.generalClientNote, { url: `\`${oai}\`` }))}</p>`);
  }
  if (!anth && !oai) {
    out.push(...endpoints(v).map(([label, url]) => `<p>${esc(label)}</p><pre><code>${esc(url)}</code></pre>`));
  }
  return out.join('\n');
}

function uptimeBlockHtml(site, history, ui, arrow) {
  if (!history) return '';
  const u = uptime(history, site.id, 7);
  if (!u.total) return '';
  const body = u.enough
    ? interpolate(ui.uptimeSummary, {
        total: u.total,
        up: u.up,
        percent: u.percent,
        blocked: u.blocked ? interpolate(ui.uptimeBlocked, { blocked: u.blocked }) : '',
      })
    : interpolate(ui.uptimeNotEnough, { total: u.total });
  return `<section><h2>${esc(ui.uptimeTitle)}</h2><p class="hint">${esc(body)}</p>
    <p><a class="navlink" href="../../../status/">${esc(ui.uptimeAllLink)} ${arrow}</a></p></section>`;
}

export function renderLocalizedHome({ meta, sites, live, css, catalog, groups = [], history = null }) {
  const ui = catalog.ui;
  const items = views(sites, live, catalog, meta);
  const boardGroups = boardGroupsOf(items, ui);
  const orderedItems = boardGroups.flatMap((g) => g.items);
  const prefix = language(catalog.locale).path;
  const arrow = forwardArrow(catalog.locale);
  const onlineCount = items.filter((v) => v.snap?.online).length;
  const openItems = items.filter((v) => acceptsNew(v.snap));
  const closedItems = items.filter((v) => !acceptsNew(v.snap));
  const totalInfo = totalsInfo(items);
  const first = openItems.find((v) => v.site.recommended) ?? openItems[0] ?? null;
  const cov = coverage(history ?? { samples: [] });
  const covText = cov.samples ? interpolate(ui.changesCoverage, { samples: cov.samples, days: cov.days }) : '';

  const renderCard = (v, boardId, boardShort) => {
    const up = Boolean(v.snap?.online);
    return `<article class="card${v.site.recommended ? ' featured' : ''}${v.shut ? ' shut' : ''}" id="${esc(v.site.id)}">
        <h3><span class="dot ${up ? 'up' : 'down'}" title="${esc(v.state)}"></span>${link(`sites/${v.site.id}/`, v.site.name)}<span class="tag tag-board tag-${boardId}">${esc(boardShort)}</span>${
          v.site.recommended ? `<span class="tag">${esc(ui.recommended)}</span>` : ''
        }${v.shut ? `<span class="tag warn">${esc(ui.closed)}</span>` : ''}</h3>
        <p class="desc">${esc(v.copy.summary)}</p>
        ${supportsAutoCheckin(meta, v.site.id) ? `<div class="tags"><a class="tag tag-auto" href="#checkin-plugin">🤖 ${esc(ui.ecoAutoCheckinBadge)}</a></div>` : ''}
        ${factsHtml(v)}${planHtml(v, ui)}${v.warnings.map((s) => paragraph(s, 'notice')).join('')}
        ${claudeCardSnippet(v, ui)}
        <div class="cta-row mt-auto">${button(v, ui, arrow, v.shut ? 'btn-ghost' : 'btn-primary')}${link(`sites/${v.site.id}/`, `${ui.details} ${arrow}`)}${(v.site.mirrors ?? []).map((m) => link(m.signupUrl, `${ui.mirrors}: ${m.homeUrl}`)).join('')}</div></article>`;
  };

  const body = `<main class="localized">
    <header class="hero">${communityBanner(meta, ui, '../')}${callout(meta, ui)}<h1>${esc(ui.title)}</h1><p class="sub">${esc(ui.tagline)}</p>
    ${paragraph(ui.intro)}
    <div class="pills">
      <span class="pill">${esc(ui.badgeSites)} <b>${items.length}</b></span>
      ${boardGroups.length > 1 ? boardGroups.map((g) => `<a class="pill pill-board pill-${g.id}" href="#${g.id}-board">${g.copy.icon} ${esc(g.copy.short)} <b>${g.items.length}</b></a>`).join('\n      ') : ''}
      <span class="pill">${esc(ui.badgeOnline)} <b>${onlineCount}/${items.length}</b></span>
      ${closedItems.length ? `<span class="pill">${esc(ui.badgeOpen)} <b>${openItems.length}/${items.length}</b></span>` : ''}
      ${totalInfo.best > 0 ? `<span class="pill">${esc(ui.badgeBest)} <b>$${totalInfo.best}</b></span>` : ''}
      ${totalInfo.total > totalInfo.best ? `<span class="pill">${esc(interpolate(ui.heroTotalPill, { amount: `$${totalInfo.total}` }))}</span>` : ''}
      <span class="pill">${esc(ui.updated)}: <b>${esc(date(live?.generatedAt, ui))}</b></span>
    </div>
    <p><strong>${esc(totalsText(items, ui))}</strong></p>
    <div class="cta-row">
      ${first
        ? `<a class="btn btn-primary" href="${esc(first.site.signupUrl)}" target="_blank" rel="noopener">${esc(first.site.name)} · ${esc(ui.visit)} ${arrow}</a>`
        : `<a class="btn btn-primary" href="#overview">${esc(ui.allClosedCta)} ${arrow}</a>`}
      <a class="btn btn-ghost" href="../compare/">${esc(ui.compareCta)} ${arrow}</a>
      ${meta.checkinPlugin?.repoUrl ? `<a class="btn btn-ghost" href="#checkin-plugin">🤖 ${esc(ui.checkinPlugin)}</a>` : ''}
      <a class="btn btn-ghost" href="${esc(meta.repoUrl)}" target="_blank" rel="noopener">${esc(ui.repository)} ⭐</a>
    </div></header>
    ${ecosystemSectionHtml(meta, '../', ui)}
    <section aria-labelledby="overview"><h2 id="overview">${esc(ui.overview)}</h2>
      ${paragraph(ui.boardCompareIntro)}
      ${boardGroups.length ? boardsCompareHtmlLocalized(ui) : ''}
      ${boardGroups.length > 1 ? `<nav class="board-nav" aria-label="${esc(ui.boardCompareTitle)}">${boardGroups.map((g) => `<a class="board-jump board-jump-${g.id}" href="#${g.id}-board">${g.copy.icon} ${esc(g.copy.title)} <span>${esc(interpolate(ui.boardCount, { count: g.items.length }))}</span></a>`).join('')}</nav>` : ''}
      ${paragraph(ui.totalsNote)}${paragraph(ui.dataNote)}
      ${boardGroups.map((g) => `<div class="board-group" id="${g.id}-board">
        <div class="board-header">
          <h3>${g.copy.icon} ${esc(g.copy.title)} <span class="board-count">${esc(interpolate(ui.boardCount, { count: g.items.length }))}</span></h3>
          <p class="board-desc">${esc(g.copy.summary)}</p>
        </div>
        <div class="grid">${g.items.map((v) => renderCard(v, g.id, g.copy.short)).join('')}</div>
      </div>`).join('')}
    </section>
    ${globalModelsTable(orderedItems, ui)}
    <section id="quickstart"><h2>${esc(ui.quickstart)}</h2>${list(ui.steps, 'ol')}</section>
    <section id="changes"><h2>${esc(ui.changesTitle)}</h2>
      <p class="hint">${esc(interpolate(ui.changesDesc, { coverage: covText }))}</p>
      <div class="cta-row">
        <a class="btn btn-ghost" href="../changelog/">${esc(ui.historyZh)} ${arrow}</a>
        <a class="btn btn-ghost" href="../feed.xml">${esc(ui.feedZh)}</a>
        <a class="btn btn-ghost" href="../status/">${esc(ui.statusZh)} ${arrow}</a>
      </div>
    </section>
    <section id="graveyard"><h2>${esc(ui.archive)}</h2>${paragraph(ui.archiveNote)}<ul>${archivedSites(sites).map((s) => `<li>${link(`../sites/${s.id}/`, s.name ?? s.id)} · ${esc(s.archived.at ?? '')}</li>`).join('')}</ul></section>
    <section id="faq"><h2>${esc(ui.faqTitle)}</h2><p class="hint">${esc(ui.faqHint)}</p>
      ${ui.faq.map(([q, a]) => `<details><summary>${esc(q)}</summary><p>${faqHtml(a)}</p></details>`).join('\n      ')}
    </section>
    <section><h2>${esc(ui.maintenance)}</h2>${paragraph(ui.maintenanceNote)}${link(meta.repoUrl, ui.repository)}</section>
    <section><h2>${esc(ui.selection)}</h2>${paragraph(ui.selectionNote)}${link(OCTOVERSE_URL, ui.report)}</section>
    </main>
    ${copyScript(ui.copied, ui.copyFallback)}`;
  const itemList = {
    '@context': 'https://schema.org', '@type': 'ItemList', name: ui.title, inLanguage: catalog.locale,
    numberOfItems: orderedItems.length, itemListElement: orderedItems.map((v, i) => ({
      '@type': 'ListItem', position: i + 1, name: v.site.name,
      description: v.copy.summary, url: `${meta.pagesUrl}${prefix}sites/${v.site.id}/`,
    })),
  };
  return pageShell({
    meta, css, live, locale: catalog.locale, copy: ui, base: '../', current: prefix, languagePath: '',
    title: ui.title, desc: ui.tagline, canonical: `${meta.pagesUrl}${prefix}`, body,
    jsonLd: [itemList, faqLd(plainFaq(ui.faq))],
  });
}

export function renderLocalizedSite({ meta, site, snap, live, css, catalog, history = null, siblings = [] }) {
  const ui = catalog.ui;
  const prefix = language(catalog.locale).path;
  const canonical = `${meta.pagesUrl}${prefix}sites/${site.id}/`;
  // Always overwrite previous translated listings when a service is archived.
  if (isArchived(site)) return pageShell({ meta, css, live, locale: catalog.locale, copy: ui,
    base: '../../../', current: prefix, title: `${site.id} — ${ui.archive}`, desc: ui.archiveNote,
    canonical, noindex: true, body: `<main class="localized"><header class="hero"><h1>${esc(site.id)}</h1>
    <p>${esc(ui.archive)} · ${esc(archivedAt(site) ?? '')}</p></header>${paragraph(ui.archiveNote)}
    ${paragraphLink(`${meta.pagesUrl}sites/${site.id}/`, ui.sourceZh)}</main>` });
  const v = siteView(site, snap, catalog, reviewOf(meta, live, site.id));
  const board = siteBoard(site);
  const b = boardCopy(board, ui);
  const arrow = forwardArrow(catalog.locale);
  const up = Boolean(snap?.online);
  const inviteText = v.plan.invite != null ? amount(v.plan.invite, v.plan, ui) : ui.siteFaq.referralDefault;
  const siteFaqPairs = [
    [interpolate(ui.siteFaq.noCreditsQ, { site: site.name }), interpolate(ui.siteFaq.noCreditsA, { site: site.name })],
    [interpolate(ui.siteFaq.err401Q, { site: site.name }), interpolate(ui.siteFaq.err401A, { site: site.name })],
    [interpolate(ui.siteFaq.referralQ, { site: site.name }), interpolate(ui.siteFaq.referralA, { site: site.name, invite: inviteText })],
  ];
  const body = `<main class="localized">
    <header class="hero"><p class="crumb">${link('../../', ui.overview)} / ${esc(site.name)}</p>
      <h1>${esc(site.name)}</h1><p class="sub">${esc(v.copy.summary)}</p>
      <div class="pills">
        <a class="pill pill-board pill-${board}" href="../../#${board}-board">${b.icon} ${esc(b.title)}</a>
        <span class="pill"><span class="dot ${up ? 'up' : 'down'}"></span> ${esc(v.state)}</span>
        ${v.shut ? `<span class="pill warn">${esc(ui.closed)}</span>` : ''}
        <span class="pill">${esc(ui.firstDay)}: <b>${esc(v.first)}</b></span>
        ${snap?.models?.length ? `<span class="pill">${esc(ui.modelsCol)}: <b>${snap.models.length}</b></span>` : ''}
        <span class="pill">${esc(ui.updated)}: <b>${esc(date(snap?.staleFrom ?? snap?.checkedAt, ui))}</b></span>
      </div>
      <div class="cta-row">
        ${button(v, ui, arrow, v.shut ? 'btn-ghost' : 'btn-primary')}
        <a class="btn btn-ghost" href="#setup">${esc(ui.jumpToSetup)}</a>
        ${meta.forumUrl ? `<a class="btn btn-ghost" data-tokenhub="discussion" href="${esc(meta.forumUrl)}t/site-${esc(site.id)}">${v.review?.count ? `⭐ ${v.review.stars} (${v.review.count}) · ` : ''}${esc(ui.reviews)} ${arrow}</a>` : ''}
      </div>
      ${v.warnings.map((s) => paragraph(s, 'notice')).join('')}</header>
    <section><h2>${esc(ui.firstDay)}</h2>${factsHtml(v)}${planHtml(v, ui)}${paragraph(ui.dataNote)}</section>
    <section><h2>${esc(ui.requirements)}</h2>${paragraph(v.copy.registration)}
      ${site.inviteCode ? `<p class="notice">${esc(ui.inviteCode)}: <code>${esc(site.inviteCode)}</code></p>` : ''}</section>
    <section><h2>${esc(ui.notes)}</h2>${paragraph(v.copy.notes)}</section>
    <section id="setup"><h2>${esc(ui.setup)}</h2>${paragraph(ui.setupNote)}
      ${configBlocksHtml(v, ui)}
      ${site.setup?.dashboardUrl ? paragraphLink(site.setup.dashboardUrl, ui.dashboard) : ''}
      ${site.docsUrl ? paragraphLink(site.docsUrl, ui.docs) : ''}
      ${(site.mirrors ?? []).map((m) => paragraphLink(m.signupUrl, `${ui.mirrors}: ${m.homeUrl}`)).join('')}</section>
    ${siteCheckinBannerHtml(meta, site.id, '../../../', ui)}
    <section><h2>${esc(ui.models)}</h2>${paragraph(ui.modelsNote)}${modelTable(v, ui)}</section>
    ${uptimeBlockHtml(site, history, ui, arrow)}
    <section><h2>${esc(ui.faqTitle)}</h2>
      ${siteFaqPairs.map(([q, a]) => `<details><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join('\n      ')}
    </section>
    ${siblings.length ? `<section><h2>${esc(ui.otherSitesTitle)}</h2><p class="hint">${esc(ui.otherSitesHint)}</p>
      <ul class="hl">${siblings.map((s) => `<li><a href="../${esc(s.id)}/">${esc(s.name)}</a>${s.summary ? ` — ${esc(s.summary)}` : ''}</li>`).join('')}</ul></section>` : ''}
    <section><h2>${esc(ui.sourceZh)}</h2>${paragraphLink(`${meta.pagesUrl}sites/${site.id}/`, ui.sourceZh)}</section>
    ${callout(meta, ui)}</main>
    ${copyScript(ui.copied, ui.copyFallback)}`;
  return pageShell({ meta, css, live, locale: catalog.locale, copy: ui, base: '../../../', current: prefix,
    languagePath: `sites/${site.id}/`, title: `${site.name} — ${ui.title}`, desc: v.copy.summary, canonical, body,
    jsonLd: [
      breadcrumb(meta, [{ name: ui.title, url: `${meta.pagesUrl}${prefix}` }, { name: site.name, url: canonical }]),
      faqLd(siteFaqPairs),
    ],
  });
}
function paragraphLink(url, label) { return `<p>${link(url, label)}</p>`; }
