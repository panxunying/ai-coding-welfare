/**
 * 第三方接口数据的边界校验与按上下文转义（零依赖）。
 *
 * 收录的公益站/中转站都不在本仓库控制之下：/api/pricing、/api/status、
 * /api/v1/settings/public 等公开接口随时可能被篡改或被中间人劫持。
 * 这些数据会一路流向 GitHub Release 标题、变动日志、README 与落地页的可复制配置块，
 * 必须在「入库边界」和「渲染出口」两道关口分别把关：
 *   1. 入库边界：模型名 / 协议名按严格白名单校验，不合规直接丢弃；
 *      站名、版本、公告等自由文本剥离控制字符、换行与双向覆盖符（Bidi）。
 *   2. 渲染出口：Bash 双引号 / 单引号、PowerShell 双引号、TOML 字符串、Python 字符串、
 *      Markdown 行内代码与 GITHUB_OUTPUT 各走各的上下文转义，即使收到未清洗的旧快照
 *      也不能逃逸出复制块或注入命令。
 */

/**
 * 允许的模型名格式：1–64 位，首字符为字母或数字（避免 `-` 开头被 CLI 当成参数），
 * 其余仅允许字母、数字与 `.` `_` `/` `:` `-`，彻底排除空白、引号、`$()`、反引号、分号与控制符。
 */
export const MODEL_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._/:-]{0,63}$/;

/** 协议标识（如 anthropic / openai / openai-response）的严格白名单 */
export const PROTOCOL_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._/:-]{0,39}$/;

/** 公告发布日期（YYYY-MM-DD） */
export const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** 自动发布 Release 的 tag 格式 */
export const RELEASE_TAG_RE = /^data-\d{8}-\d{4}$/;

const TOML_BARE_KEY_RE = /^[A-Za-z0-9_-]+$/;
const GITHUB_OUTPUT_KEY_RE = /^[A-Za-z_][A-Za-z0-9_-]*$/;

// 换行、制表、垂直制表、换页、Unicode 行/段分隔符统一压成单个空格
const LINE_BREAKS_RE = /[\r\n\t\v\f\u2028\u2029]+/g;
// 其余 C0/DEL/C1 控制字符与 Unicode 双向覆盖/隔离符（防 Trojan Source 视觉欺骗）
const CONTROL_CHARS_RE = /[\u0000-\u001F\u007F-\u009F\u202A-\u202E\u2066-\u2069]/g;
const MULTI_SPACE_RE = / {2,}/g;

/**
 * 清洗单行展示文本：把换行与制表压为空格，剥离控制字符与 Bidi 覆盖符，按需截断。
 * maxLen <= 0 时不截断（用于转义函数内部保底）。
 */
export function cleanText(value, maxLen = 220) {
  if (value == null) return '';
  const cleaned = String(value)
    .replace(LINE_BREAKS_RE, ' ')
    .replace(CONTROL_CHARS_RE, '')
    .replace(MULTI_SPACE_RE, ' ')
    .trim();
  if (maxLen > 0 && cleaned.length > maxLen) return cleaned.slice(0, maxLen).trim();
  return cleaned;
}

/** 严格校验模型名；仅接受合规字符串，非法值返回 null */
export function sanitizeModelName(value) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return MODEL_NAME_RE.test(trimmed) ? trimmed : null;
}

/** 严格校验模型协议名；非法值返回 null */
export function sanitizeProtocol(value) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return PROTOCOL_NAME_RE.test(trimmed) ? trimmed : null;
}

/** 校验公告日期（YYYY-MM-DD）；非法值返回 null */
export function sanitizeDate(value) {
  if (typeof value !== 'string') return null;
  const head = value.slice(0, 10);
  return ISO_DATE_RE.test(head) ? head : null;
}

/**
 * 为配置代码块兜底：渲染阶段即便遇到未清洗的快照或手工改动，
 * 非法模型名也直接退回安全占位符，绝不直接落进复制块。
 */
export function safeModelValue(value, fallback) {
  return sanitizeModelName(value) ?? fallback;
}

/**
 * Bash 双引号 `"..."` 上下文转义：
 * 先剥离换行与控制字符，再依次转义 `\` `"` `$` `` ` ``，防止命令替换与引号逃逸。
 */
export function escapeBashDoubleQuoted(value) {
  return cleanText(value, 0)
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\$/g, '\\$')
    .replace(/`/g, '\\`');
}

/**
 * Bash 单引号 `'...'` 上下文转义：
 * 剥离换行与控制字符，单引号按 POSIX 标准写成 `'\''`。
 */
export function escapeBashSingleQuoted(value) {
  return cleanText(value, 0).replace(/'/g, "'\\''");
}

/**
 * PowerShell 双引号 `"..."` 上下文转义：
 * PowerShell 的转义符是反引号 `` ` ``；依次转义 `` ` `` `"` `$`，防止 `$(...)` 子表达式执行。
 */
export function escapePowerShellDoubleQuoted(value) {
  return cleanText(value, 0)
    .replace(/`/g, '``')
    .replace(/"/g, '`"')
    .replace(/\$/g, '`$');
}

/**
 * TOML 基本字符串 `"..."` 上下文转义：
 * 先剥离换行与控制字符（确保无法注入新行或 `[section]`），再转义 `\` 与 `"`。
 */
export function escapeTomlString(value) {
  return cleanText(value, 0).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

/** TOML 表名段落（`[model_providers.<key>]`）：非裸键字符时自动加引号转义 */
export function escapeTomlKey(value) {
  const s = cleanText(value, 0);
  return TOML_BARE_KEY_RE.test(s) ? s : `"${escapeTomlString(s)}"`;
}

/**
 * Python 双引号字符串 `"..."` 上下文转义：
 * 先剥离换行与控制字符，再转义 `\` 与 `"`，防止字符串闭合与代码注入。
 */
export function escapePythonString(value) {
  return cleanText(value, 0).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

/** Markdown 行内代码（`` `...` ``）与表格单元格保底转义 */
export function escapeMdCode(value) {
  return cleanText(value, 0).replace(/`/g, "'").replace(/\|/g, '\\|');
}

/**
 * 生成安全的 GITHUB_OUTPUT 行：校验键名，并剥离值中的 `\r` `\n` 与控制字符，
 * 防止通过换行/回车在 GITHUB_OUTPUT 中伪造额外输出项。
 */
export function formatGithubOutput(entries) {
  const lines = [];
  for (const [key, raw] of Object.entries(entries)) {
    if (!GITHUB_OUTPUT_KEY_RE.test(key)) throw new Error(`Invalid GITHUB_OUTPUT key: ${key}`);
    lines.push(`${key}=${cleanText(raw, 500)}`);
  }
  return `${lines.join('\n')}\n`;
}
