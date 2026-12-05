/**
 * 新手最常搜的几个问题：首页 FAQ（含 FAQPage 结构化数据）与 README「常见问题」共用这一份。
 *
 * 问法照着 2026-12 Google / 百度搜索联想里的真实说法写：「claude code 免费吗」「codex 中转站配置」
 * 「api 中转站会看聊天内容么」「公益站是什么意思」……用户怎么搜就怎么问，FAQ 才接得住这些搜索。
 * 答案只写能核实的口径，不替任何站点担保。
 *
 * 文案里用反引号标代码：README 原样当 Markdown 渲染，HTML 转成 <code>，结构化数据里去掉。
 */
import { esc } from './layout.mjs';

export const SEARCH_FAQ = [
  [
    'Claude Code / Codex 能免费用吗？',
    '官方渠道要付费：Claude Code 需要 Claude Pro / Max 等订阅或 Anthropic Console 按量计费的 API；Codex 跟着 ChatGPT 账号走，免费账号的额度很有限。想先零成本用起来，可以注册本页收录的中转站 / 公益站，靠注册赠送、邀请额度和每日签到拿免费额度，额度与在线状态每 6 小时自动更新。',
  ],
  [
    '怎么把 Claude Code / Codex 接到中转站？',
    'Claude Code 设置 `ANTHROPIC_BASE_URL`（站点地址，不带 `/v1`）和 `ANTHROPIC_AUTH_TOKEN`（站内新建的 Key）后运行 `claude`；Codex 在 `~/.codex/config.toml` 里加一个 `model_provider`，`base_url` 填站点的 OpenAI 兼容地址。站点详情页的「接入配置」里有现成写法，大多可以一键复制。',
  ],
  [
    '中转站 / 公益站靠谱吗？会看到我的代码吗？',
    '中转站能看到经过它的全部请求内容，包括提示词和代码；额度和稳定性也全看站长。本页只收录实测能注册、能调用的站点，并每 6 小时探测一次可用性，但不为任何站点担保：别把生产密钥、隐私数据和公司代码交给来源不明的中转，重要项目请用官方 API。',
  ],
  [
    '公益站是什么？和中转站有什么区别？',
    '公益站通常指注册就送额度、每日签到可续、靠站长和社区维持的免费 API 中转站，很多基于 New API 搭建；商业中转站以充值售卖为主，新人赠送额度用来引流。两类都可能随时调整规则或关站，额度不保证长期有效。',
  ],
];

/** 结构化数据与纯文本场景：去掉反引号 */
export const plainFaq = (pairs) => pairs.map(([q, a]) => [q.replace(/`/g, ''), a.replace(/`/g, '')]);

/** HTML 场景：先转义，再把反引号包住的片段换成 <code> */
export const faqHtml = (text) => esc(text).replace(/`([^`]+)`/g, '<code>$1</code>');

/** README 场景：和原有「常见问题」同一种折叠块写法 */
export const faqMarkdown = (pairs) =>
  pairs.flatMap(([q, a]) => [`<details><summary><b>${q}</b></summary>`, '', a, '', '</details>', '']);
