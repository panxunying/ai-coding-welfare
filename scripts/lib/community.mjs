import { esc } from './layout.mjs';
import { forwardArrow } from './locales.mjs';

const ZH = {
  communityTitle: 'AI Coding 项目交流群',
  communityText: '交流 Claude Code / Codex 配置、额度使用和站点动态，分享 AI 编程实践与项目体验。',
  communityGroup: 'QQ 群号',
  communityJoin: '加入 QQ 群',
  communityTelegram: '加入 Telegram 群组',
  communityQr: 'QQ 群二维码',
  communityHint: 'QQ 搜索群号，或扫码加入',
};

/** The QQ and Telegram groups belong to this directory, separate from the listed providers. */
export function communityReadme(meta, copy = ZH, locale = 'zh-CN') {
  const group = meta.community;
  if (!group) return [];
  const tgLabel = copy.communityTelegram ?? ZH.communityTelegram;
  const arrow = forwardArrow(locale);
  const heading = group.qqGroup
    ? `> **💬 ${esc(copy.communityTitle)} · ${esc(copy.communityGroup)}：${esc(group.qqGroup)}**`
    : `> **💬 ${esc(copy.communityTitle)}**`;
  const links = [
    group.joinUrl ? `**[${esc(copy.communityJoin)} ${arrow}](${group.joinUrl})**` : null,
    group.qrPath ? `[${esc(copy.communityQr)}](docs/${group.qrPath})` : null,
    group.telegramUrl ? `**[${esc(tgLabel)} ${arrow}](${group.telegramUrl})**` : null,
  ].filter(Boolean);
  return [
    '> [!TIP]',
    heading,
    '>',
    `> ${esc(copy.communityText)}`,
    ...(links.length ? ['>', `> ${links.join(' · ')}`] : []),
    '',
  ];
}

export function communityBanner(meta, copy = ZH, base = '') {
  const group = meta.community;
  if (!group) return '';
  const tgLabel = copy.communityTelegram ?? ZH.communityTelegram;
  const qrAlt = group.qqGroup ? `${copy.communityQr} · ${group.qqGroup}` : copy.communityQr;
  const actions = [
    group.joinUrl
      ? `<a class="btn community-join" href="${esc(group.joinUrl)}" target="_blank" rel="noopener noreferrer">${esc(copy.communityJoin)} ↗</a>`
      : '',
    group.telegramUrl
      ? `<a class="btn community-telegram" href="${esc(group.telegramUrl)}" target="_blank" rel="noopener noreferrer">${esc(tgLabel)} ↗</a>`
      : '',
  ].filter(Boolean).join('\n          ');
  const qrBlock = group.qrPath
    ? `\n      <div class="community-qr-box">
        <a class="community-qr" href="${esc(`${base}${group.qrPath}`)}" target="_blank" rel="noopener noreferrer" aria-label="${esc(qrAlt)}">
          <img src="${esc(`${base}${group.qrPath}`)}" width="128" height="128" alt="${esc(qrAlt)}">
        </a>
        <span class="community-qr-caption">${esc(copy.communityQr)}</span>
      </div>`
    : '';
  return `<aside class="community-banner" aria-label="${esc(copy.communityTitle)}">
      <div class="community-copy">
        <p class="community-title">💬 ${esc(copy.communityTitle)}</p>
        <p class="community-description">${esc(copy.communityText)}</p>
        ${group.qqGroup ? `<p class="community-group">${esc(copy.communityGroup)} <strong>${esc(group.qqGroup)}</strong></p>` : ''}
        ${actions ? `<div class="community-actions">\n          ${actions}\n        </div>` : ''}
        ${group.qqGroup ? `<p class="community-hint">${esc(copy.communityHint)}</p>` : ''}
      </div>${qrBlock}
    </aside>`;
}
