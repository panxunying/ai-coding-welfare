/**
 * Issue 反垃圾判定核心（纯逻辑、零依赖，方便单测与 CodeQL 静态分析）。
 *
 * 覆盖三类真实线上骚扰：
 *   1. 连号脚本养号池（如 axmuse1..axmuse5 及后续 axmuse6+）
 *   2. 任意新注册/随机小号高频刷屏（15 分钟内 ≥3 条，或 24 小时内 ≥5 条；触发时顺带回溯清理本轮窗口内的前几条）
 *   3. 已收录站点（如 Muse）的个人邀请码重复投稿（英/中文模板均识别，但不误伤“Muse 链接打不开”这类正常反馈）
 */

export const TRUSTED_ASSOCIATIONS = new Set(['OWNER', 'MEMBER', 'COLLABORATOR']);
export const TRUSTED_BOTS = new Set(['github-actions[bot]', 'dependabot[bot]']);

/** 已知脚本刷屏号命名规律（大小写不敏感） */
export const BLOCKED_LOGIN_PATTERNS = [
  /^axmuse\d*$/i,
];

export const BURST_WINDOW_MS = 15 * 60 * 1000;
export const BURST_THRESHOLD = 3;
export const DAILY_WINDOW_MS = 24 * 60 * 60 * 1000;
export const DAILY_THRESHOLD = 5;

export const REDACT_TITLE = '[Spam removed]';
export const REDACT_BODY = '_Automated spam issue removed by issue-guard._';
export const DUPLICATE_MUSE_COMMENT =
  '主站已收录 Muse，不再接受已收录站点的个人邀请码重复投稿，请挖掘并提交主站尚未收录的新站点，感谢理解。';

const MAX_SCAN_CHARS = 16_000;

export function isTrustedActor({ login, authorAssociation, repoOwner }) {
  const normalizedLogin = String(login || '').trim().toLowerCase();
  if (!normalizedLogin) return false;
  if (repoOwner && normalizedLogin === String(repoOwner).trim().toLowerCase()) return true;
  if (TRUSTED_BOTS.has(normalizedLogin)) return true;
  const assoc = String(authorAssociation || '').trim().toUpperCase();
  return TRUSTED_ASSOCIATIONS.has(assoc);
}

export function isBlockedLogin(login) {
  const trimmed = String(login || '').trim();
  if (!trimmed) return false;
  return BLOCKED_LOGIN_PATTERNS.some((re) => re.test(trimmed));
}

export function matchesMuseInviteSpam(title, body) {
  const safeTitle = String(title || '').slice(0, 1000);
  const raw = `${safeTitle}\n${String(body || '')}`.slice(0, MAX_SCAN_CHARS);
  const lower = raw.toLowerCase();

  const mentionsMuse =
    lower.includes('muse.ai') ||
    /\bmuse\b/i.test(raw) ||
    raw.includes('Muse邀请码') ||
    raw.includes('muse邀请码') ||
    raw.includes('Muse词元') ||
    raw.includes('muse词元');

  if (!mentionsMuse) {
    return { matched: false, isBotTemplate: false };
  }

  const hasInviteSignal =
    lower.includes('invite code') ||
    lower.includes('referral code') ||
    lower.includes('redeem within 48') ||
    lower.includes('1b tokens both') ||
    lower.includes('1 billion muse tokens') ||
    raw.includes('邀请码') ||
    raw.includes('推荐码') ||
    raw.includes('兑现') ||
    /双方各得\s*10\s*亿/.test(raw) ||
    (lower.includes('muse.ai/join') && (lower.includes('redeem') || lower.includes('invite') || raw.includes('10亿') || raw.includes('10 亿')));

  if (!hasInviteSignal) {
    return { matched: false, isBotTemplate: false };
  }

  const lowerTitle = safeTitle.toLowerCase();
  const isBotTemplate =
    (lowerTitle.includes('[share]') && lowerTitle.includes('muse invite code')) ||
    (lower.includes('sharing my muse invite code') && lower.includes('redeem within 48'));

  return { matched: true, isBotTemplate };
}

export function evaluateRateLimit(recentIssues, nowMs) {
  const items = Array.isArray(recentIssues) ? recentIssues : [];
  const valid = [];
  for (const item of items) {
    if (!item || item.pull_request) continue;
    const num = Number(item.number);
    const createdMs = Date.parse(item.created_at || '');
    if (!Number.isInteger(num) || num <= 0 || Number.isNaN(createdMs)) continue;
    valid.push({
      number: num,
      createdMs,
      state: item.state || 'open',
      title: item.title || '',
    });
  }

  const needsSweep = (item) => item.state !== 'closed' || item.title !== REDACT_TITLE;

  const burst = valid.filter((item) => nowMs - item.createdMs <= BURST_WINDOW_MS && item.createdMs <= nowMs + 60_000);
  if (burst.length >= BURST_THRESHOLD) {
    return {
      exceeded: true,
      kind: 'burst',
      count: burst.length,
      issueNumbers: burst.filter(needsSweep).map((i) => i.number),
    };
  }

  const daily = valid.filter((item) => nowMs - item.createdMs <= DAILY_WINDOW_MS && item.createdMs <= nowMs + 60_000);
  if (daily.length >= DAILY_THRESHOLD) {
    return {
      exceeded: true,
      kind: 'daily',
      count: daily.length,
      issueNumbers: daily.filter(needsSweep).map((i) => i.number),
    };
  }

  return { exceeded: false, kind: null, count: burst.length, issueNumbers: [] };
}

function uniqueSortedNumbers(numbers) {
  const set = new Set();
  for (const n of numbers) {
    const num = Number(n);
    if (Number.isInteger(num) && num > 0) set.add(num);
  }
  return [...set].sort((a, b) => a - b);
}

/**
 * 评估单个 Issue 的处置动作。
 * 返回值：
 *   - { action: 'allow', reason }
 *   - { action: 'spam', reason, redact: true, label: 'spam', lockReason: 'spam', comment: null, sweepNumbers }
 *   - { action: 'close-duplicate', reason, redact: false, label: 'duplicate', lockReason: 'off-topic', comment, sweepNumbers }
 */
export function evaluateIssue({ issue, recentAuthorIssues = [], repoOwner, nowMs = Date.now() }) {
  if (!issue || issue.pull_request) {
    return { action: 'allow', reason: 'not-an-issue' };
  }

  const login = issue.user?.login || '';
  if (isTrustedActor({ login, authorAssociation: issue.author_association, repoOwner })) {
    return { action: 'allow', reason: 'trusted-actor' };
  }

  if (issue.state === 'closed' && issue.title === REDACT_TITLE) {
    return { action: 'allow', reason: 'already-redacted' };
  }

  const currentNumber = Number(issue.number);

  if (isBlockedLogin(login)) {
    const openByAuthor = recentAuthorIssues
      .filter((item) => item && !item.pull_request && item.state === 'open')
      .map((item) => item.number);
    return {
      action: 'spam',
      reason: 'blocked-author',
      redact: true,
      label: 'spam',
      lockReason: 'spam',
      comment: null,
      sweepNumbers: uniqueSortedNumbers([currentNumber, ...openByAuthor]),
    };
  }

  const combined = [...recentAuthorIssues];
  if (!combined.some((item) => Number(item?.number) === currentNumber)) {
    combined.push({
      number: currentNumber,
      created_at: issue.created_at || new Date(nowMs).toISOString(),
      state: issue.state || 'open',
    });
  }

  const rate = evaluateRateLimit(combined, nowMs);
  if (rate.exceeded) {
    return {
      action: 'spam',
      reason: rate.kind === 'burst' ? 'rate-limit-burst' : 'rate-limit-daily',
      redact: true,
      label: 'spam',
      lockReason: 'spam',
      comment: null,
      sweepNumbers: uniqueSortedNumbers([currentNumber, ...rate.issueNumbers]),
    };
  }

  const muse = matchesMuseInviteSpam(issue.title, issue.body);
  if (muse.matched) {
    if (muse.isBotTemplate) {
      return {
        action: 'spam',
        reason: 'muse-invite-bot',
        redact: true,
        label: 'spam',
        lockReason: 'spam',
        comment: null,
        sweepNumbers: uniqueSortedNumbers([currentNumber]),
      };
    }
    return {
      action: 'close-duplicate',
      reason: 'duplicate-muse-invite',
      redact: false,
      label: 'duplicate',
      lockReason: 'off-topic',
      comment: DUPLICATE_MUSE_COMMENT,
      sweepNumbers: uniqueSortedNumbers([currentNumber]),
    };
  }

  return { action: 'allow', reason: 'clean' };
}
