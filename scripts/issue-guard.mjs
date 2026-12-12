#!/usr/bin/env node
/**
 * GitHub Actions 入口：根据 issues (opened / edited) 事件自动拦截刷屏与已收录站点重复邀请码投稿。
 *
 * 所需权限：仅内置 GITHUB_TOKEN（permissions: issues: write）。
 * 仅接收整型 ISSUE_NUMBER 环境变量，Issue 详情直接从 GitHub REST API 拉取，
 * 不读取外部文件到 HTTP，也不在工作流 shell 中拼接用户输入的标题/正文。
 */
import { appendFile } from 'node:fs/promises';
import {
  DUPLICATE_MUSE_COMMENT,
  REDACT_BODY,
  REDACT_TITLE,
  evaluateIssue,
} from './lib/issue-guard.mjs';

const API_ORIGIN = 'https://api.github.com';
const SAFE_SEGMENT = /^[A-Za-z0-9_.-]+$/;
const SAFE_LOGIN = /^[A-Za-z0-9-]+(?:\[bot\])?$/;

function assertSafeRepo(fullRepo) {
  const parts = String(fullRepo || '').split('/');
  if (parts.length !== 2 || !SAFE_SEGMENT.test(parts[0]) || !SAFE_SEGMENT.test(parts[1])) {
    throw new Error(`非法 GITHUB_REPOSITORY: ${fullRepo}`);
  }
  return { owner: parts[0], repo: parts[1] };
}

function assertIssueNumber(n) {
  const num = Number(n);
  if (!Number.isInteger(num) || num <= 0) {
    throw new Error(`非法 Issue 编号: ${n}`);
  }
  return num;
}

async function ghRequest(token, method, apiPath, body) {
  const url = `${API_ORIGIN}${apiPath}`;
  const res = await fetch(url, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'ai-coding-welfare-issue-guard',
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(15_000),
  });

  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`GitHub API ${method} ${apiPath} 失败 (${res.status}): ${text.slice(0, 300)}`);
  }
  if (res.status === 204) return null;
  return res.json();
}

async function fetchIssue(token, owner, repo, issueNumber) {
  const num = assertIssueNumber(issueNumber);
  const apiPath = `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/issues/${num}`;
  return ghRequest(token, 'GET', apiPath);
}

async function fetchRecentAuthorIssues(token, owner, repo, login) {
  if (!SAFE_LOGIN.test(login)) return [];
  const apiPath =
    `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/issues` +
    `?creator=${encodeURIComponent(login)}&state=all&per_page=20&sort=created&direction=desc`;
  return ghRequest(token, 'GET', apiPath);
}

async function hasGuardComment(token, owner, repo, issueNumber) {
  const num = assertIssueNumber(issueNumber);
  const apiPath =
    `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/issues/${num}/comments?per_page=30`;
  const comments = await ghRequest(token, 'GET', apiPath);
  return Array.isArray(comments) && comments.some((c) => c?.body === DUPLICATE_MUSE_COMMENT);
}

async function handleIssue(token, owner, repo, issueNumber, decision) {
  const num = assertIssueNumber(issueNumber);
  const basePath = `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/issues/${num}`;

  if (decision.comment) {
    const alreadyCommented = await hasGuardComment(token, owner, repo, num);
    if (!alreadyCommented) {
      await ghRequest(token, 'POST', `${basePath}/comments`, { body: decision.comment });
    }
  }

  if (decision.label) {
    await ghRequest(token, 'POST', `${basePath}/labels`, { labels: [decision.label] }).catch((err) => {
      console.warn(`打标签 ${decision.label} 到 #${num} 失败（忽略继续处置）：${err.message}`);
    });
  }

  const patchPayload = decision.redact
    ? {
        title: REDACT_TITLE,
        body: REDACT_BODY,
        state: 'closed',
        state_reason: 'not_planned',
      }
    : {
        state: 'closed',
        state_reason: 'not_planned',
      };
  await ghRequest(token, 'PATCH', basePath, patchPayload);

  if (decision.lockReason) {
    await ghRequest(token, 'PUT', `${basePath}/lock`, { lock_reason: decision.lockReason }).catch((err) => {
      console.warn(`锁定 #${num} 失败（可能已锁定）：${err.message}`);
    });
  }
}

async function writeSummary(lines) {
  const summaryPath = process.env.GITHUB_STEP_SUMMARY;
  if (!summaryPath) return;
  await appendFile(summaryPath, `${lines.join('\n')}\n`, 'utf8');
}

async function main() {
  const token = process.env.GITHUB_TOKEN;
  const fullRepo = process.env.GITHUB_REPOSITORY;
  const actor = process.env.GITHUB_ACTOR || '';

  if (!token || !fullRepo || !process.env.ISSUE_NUMBER) {
    throw new Error('缺少必需环境变量：GITHUB_TOKEN / GITHUB_REPOSITORY / ISSUE_NUMBER');
  }

  if (actor === 'github-actions[bot]') {
    console.log('跳过 github-actions[bot] 自身触发的编辑事件');
    return;
  }

  const { owner, repo } = assertSafeRepo(fullRepo);
  const issueNumber = assertIssueNumber(process.env.ISSUE_NUMBER);
  const issue = await fetchIssue(token, owner, repo, issueNumber);

  if (!issue || issue.pull_request) {
    console.log('事件不包含普通 Issue，跳过');
    return;
  }

  const authorLogin = issue.user?.login || '';
  const recentAuthorIssues = await fetchRecentAuthorIssues(token, owner, repo, authorLogin);
  const decision = evaluateIssue({
    issue,
    recentAuthorIssues,
    repoOwner: owner,
    nowMs: Date.now(),
  });

  console.log(`Issue #${issue.number} (by ${authorLogin}) => action=${decision.action}, reason=${decision.reason}`);

  if (decision.action === 'allow') {
    await writeSummary([`Issue #${issue.number} 放行（原因：\`${decision.reason}\`）。`]);
    return;
  }

  const handled = [];
  for (const targetNumber of decision.sweepNumbers) {
    await handleIssue(token, owner, repo, targetNumber, decision);
    handled.push(`#${targetNumber}`);
    console.log(`已处置 #${targetNumber} (${decision.action} / ${decision.reason})`);
  }

  await writeSummary([
    `## Issue 反垃圾处置完成`,
    `- 触发 Issue：#${issue.number}`,
    `- 判定动作：\`${decision.action}\`（原因：\`${decision.reason}\`）`,
    `- 已处置列表：${handled.join(', ')}`,
  ]);
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
