/**
 * IndexNow：内容变了就主动请 Bing / Yandex / Naver / Seznam 等搜索引擎来重新抓取（提交给一家，参与方共享）。
 * Bing 是仓库排第三的引荐来源，ChatGPT 搜索、Copilot、DuckDuckGo 也用它的索引；
 * 落地页（GitHub Pages）的收录明显弱于仓库页，光等爬虫自己来太慢。
 *
 * 密钥本来就是公开的：搜索引擎读 <pagesUrl><key>.txt 确认站点归属，所以直接写在 data/sites.json。
 * 密钥文件放在 /ai-coding-welfare/ 下，按协议只能提交这个目录里的地址——正好就是整个落地页站点。
 */
export const INDEXNOW_ENDPOINT = 'https://api.indexnow.org/indexnow';
/** 协议要求：8～128 位，只能是字母、数字和连字符 */
export const validKey = (key) => typeof key === 'string' && /^[A-Za-z0-9-]{8,128}$/.test(key);

const pagesBase = (meta) => (meta?.pagesUrl ?? '').replace(/\/?$/, '/');

/** build 时写进 docs/ 的密钥文件；没配或格式不对就不写 */
export function keyFile(meta) {
  if (!validKey(meta?.indexNowKey)) return null;
  // 文件内容就是密钥本身，不加换行：协议示例如此，校验严格的引擎会逐字节比对
  return { path: `${meta.indexNowKey}.txt`, content: meta.indexNowKey };
}

export function sitemapUrls(xml) {
  return [...String(xml ?? '').matchAll(/<loc>\s*([^<]+?)\s*<\/loc>/g)].map((m) => m[1].replace(/&amp;/g, '&'));
}

/** 只提交落地页目录下的地址（越界的地址会让整批被拒），去重，单次上限 1 万条 */
export function indexNowPayload({ meta, urls }) {
  if (!validKey(meta?.indexNowKey)) return null;
  const base = pagesBase(meta);
  if (!/^https:\/\//.test(base)) return null;
  const urlList = [...new Set(urls ?? [])].filter((u) => u.startsWith(base)).slice(0, 10000);
  if (!urlList.length) return null;
  return { host: new URL(base).host, key: meta.indexNowKey, keyLocation: `${base}${meta.indexNowKey}.txt`, urlList };
}
