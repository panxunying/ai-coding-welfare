/**
 * docs/llms.txt：给 AI 搜索（ChatGPT / Claude / Perplexity / Meta AI）读的站点摘要，格式按 llmstxt.org。
 *
 * 仓库的引荐流量里已经出现 l.meta.ai：AI 回答「哪里能免费用 Claude Code」时，
 * 读一份干净的 Markdown 清单比从整页 HTML 里抠准得多。只列在架站点（归档站不再推荐），
 * 简介与落地页同一份数据，CI 每 6 小时随 build 重写。
 */
import { activeSites } from './archived.mjs';
import { acceptsNew } from './signup.mjs';
import { TRANSLATED_LANGUAGES } from './locales.mjs';
import { fmt } from './layout.mjs';

// 链接列表一行一条：换行会把条目拆断，方括号会弄坏 [名称](地址) 的写法
const md = (s) => String(s ?? '').replace(/\s+/g, ' ').replace(/[[\]]/g, '').trim();

export function renderLlmsTxt({ meta, sites: allSites, live }) {
  const sites = activeSites(allSites);
  const byId = new Map((live?.sites ?? []).map((s) => [s.id, s]));
  const base = (meta.pagesUrl ?? '').replace(/\/?$/, '/');
  const entry = (s) => {
    const snap = byId.get(s.id);
    const flags = [snap && !snap.online ? '最近一次探测异常' : null, acceptsNew(snap) ? null : '站点自报暂停新用户注册'].filter(Boolean);
    return `- [${md(s.name)}](${base}sites/${s.id}/): ${md(s.subtitle)}${flags.length ? `（${flags.join('；')}）` : ''}`;
  };
  return [
    `# ${md(meta.title)}`,
    '',
    `> ${md(meta.tagline)}。当前收录 ${sites.length} 个在架站点，数据更新于 ${fmt(live?.generatedAt)}。`,
    '',
    '汇总能免费领取额度的 Claude Code / Codex API 中转站与公益站：注册赠送、邀请额度、每日签到、可用模型、在线状态与接入配置，由脚本每 6 小时抓取各站公开接口自动更新。页面含邀请链接；本站与各站点无隶属关系、不为任何站点担保，重要项目请使用官方 API。',
    '',
    '## 站点',
    '',
    ...sites.map(entry),
    '',
    '## 横评与数据',
    '',
    `- [按次 vs 按量折算横评](${base}compare/): 把各站首日额度折算成能跑多少次 Claude Code 一问一答`,
    `- [可用性历史](${base}status/): 每 6 小时探测一次的在线率与接口延迟`,
    `- [变动日志](${base}changelog/): 新站收录、额度调整、掉线恢复、模型上下线`,
    `- [Atom 订阅](${base}feed.xml): 重要变动的订阅源`,
    '',
    '## Optional',
    '',
    ...TRANSLATED_LANGUAGES.map((l) => `- [${l.label}](${base}${l.path})`),
    `- [GitHub 仓库](${meta.repoUrl}): 数据源 data/sites.json 与一键配置 Claude Code 的 quickstart 脚本`,
    '',
  ].join('\n');
}
