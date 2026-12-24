/**
 * 用户评分：论坛已验证会员给站点打的分，主表、卡片和详情页共用。
 * 数据来自论坛公开接口 /api/state，每次刷新随快照存进 data/live.json 的 ratings。
 */

const SITE_ID_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

/** 只收下能核对的数字；接口打不开或格式不对时返回上一次的结果，页面不会因此丢掉评分。 */
export function pickRatings(state, previous = null, at = new Date().toISOString()) {
  if (!Array.isArray(state?.sites)) return previous;
  const sites = {};
  for (const s of state.sites) {
    const { id, stars, ratings: count } = s ?? {};
    if (typeof id !== 'string' || !SITE_ID_RE.test(id) || FORBIDDEN_KEYS.has(id) || !Number.isInteger(count) || count < 1) continue;
    if (typeof stars !== 'number' || stars < 1 || stars > 5) continue;
    sites[id] = { stars: Math.round(stars * 10) / 10, count };
  }
  return { at, sites };
}

export const forumStateUrl = (meta) => (meta?.forumUrl ? `${meta.forumUrl}api/state` : '');

/** 某个站的评价页与评分；没有配置论坛时返回 null，相应的列和链接都不出现。 */
export function reviewOf(meta, live, id) {
  if (!meta?.forumUrl) return null;
  const rated = Object.hasOwn(live?.ratings?.sites ?? {}, id) ? live.ratings.sites[id] : null;
  return { url: `${meta.forumUrl}t/site-${id}`, stars: rated?.stars ?? null, count: rated?.count ?? 0 };
}
