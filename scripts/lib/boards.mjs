/**
 * 福利站双榜分类：中转站榜单（relay）与公益站榜单（public）。
 *
 * 划分原则：
 *   - relay（中转站榜单）：以商业运营 / 付费充值或订阅为主，部分提供少量新人试用或签到额度；
 *     相对更注重隐私保护、服务稳定性和响应速度。
 *   - public（公益站榜单）：以免费体验 / 公益分享 / 数据合作模式为主；
 *     零成本门槛，但普遍隐私保护较差（部分站点数据可能被记录或用于模型训练/评估）、
 *     稳定性弱经常拉闸、响应速度一般较慢。
 *
 * 拆分只做按榜单分组，严格保持各站点在 data/sites.json 中的原有相对排名顺序。
 */

export const BOARDS = ['relay', 'public'];
export const DEFAULT_BOARD = 'public';

/** 简体中文文案与对比维度，供 README、落地页、站点详情页与 llms.txt 复用。 */
export const BOARD_META = {
  relay: {
    id: 'relay',
    icon: '💼',
    title: '中转站榜单',
    short: '中转站',
    badgeColor: '7c5cff',
    tagline: '商业付费为主 · 隐私保护较好、更稳定、速度更快',
    summary:
      '需要付费 / 充值使用（部分站提供少量新人体验或签到额度）；优势是隐私保护相对较好、运维更稳定、响应速度和并发体验更好，适合日常主力开发。',
    pros: '隐私保护相对较好（通常不以收集对话训练模型为目的）、服务更稳定、响应速度快、并发体验好',
    cons: '需要付费 / 充值（免费额度有限）；仍属第三方中转，生产密钥与核心机密仍建议用官方 API',
    fitFor: '日常主力开发、对速度与稳定性有要求的项目',
  },
  public: {
    id: 'public',
    icon: '🎁',
    title: '公益站榜单',
    short: '公益站',
    badgeColor: '10b981',
    tagline: '免费使用 · 隐私较差（数据可能用于训练模型）、不稳定常拉闸、速度较慢',
    summary:
      '可零成本免费使用（注册赠额、每日签到、免费额度池或数据授权计划）；但普遍隐私保护较差、调用数据可能被记录或用于训练模型，且不稳定经常拉闸、速度一般较慢，仅建议用于尝鲜与个人非敏感项目。',
    pros: '免费使用（靠注册赠送、每日签到、免费额度池或免费计划即可上手），零门槛体验',
    cons: '隐私保护普遍较差（部分站点会将调用数据用于模型训练或评估）、不稳定经常拉闸 / 改规则 / 关站、速度一般较慢且高峰易限流',
    fitFor: '零成本尝鲜体验、轻量学习、个人非敏感项目（严禁输入敏感隐私或公司代码）',
  },
};

/** 中转站 vs 公益站多维度利弊对比表行（[维度, 中转站, 公益站]） */
export const BOARD_COMPARE_ROWS = [
  [
    '费用',
    '需要付费 / 充值（部分提供少量新人体验或签到额度）',
    '免费使用（靠注册赠送、每日签到、免费额度池或数据合作计划）',
  ],
  [
    '隐私与数据安全',
    '隐私保护相对较好，通常不以收集对话训练模型为目的（仍经过第三方转发，生产密钥与核心机密请用官方 API）',
    '隐私保护普遍较差，部分站点会收集调用数据用于评估或训练模型，严禁发送敏感信息与公司代码',
  ],
  [
    '稳定性',
    '较稳定，有商业运维投入，不易突然停服',
    '不稳定，经常拉闸，随时可能限流、维护、改规则或关站',
  ],
  [
    '响应速度',
    '速度较快，并发与吞吐体验更好',
    '速度一般较慢，高峰期容易排队、限速或超时',
  ],
  [
    '适用场景',
    '日常主力开发、对稳定性与速度有要求的项目',
    '零成本尝鲜体验、轻量练习、个人非敏感项目',
  ],
];

/**
 * 读取站点所属榜单。
 * 显式写了非法值直接抛错（防拼写失误把站点静默分错榜）；
 * 缺省时（例如精简测试样例）回退为 DEFAULT_BOARD，线上数据由 auditBoards 和单测兜底。
 */
export function siteBoard(site) {
  const b = site?.board;
  if (b == null || b === '') return DEFAULT_BOARD;
  if (!BOARDS.includes(b)) {
    throw new Error(`未知榜单类型 board="${b}"（站点：${site?.id ?? 'unknown'}），仅支持：${BOARDS.join(' / ')}`);
  }
  return b;
}

/** 按中转站 / 公益站拆分，严格保持原数组中的相对排名顺序。 */
export function splitBoards(sites) {
  const grouped = { relay: [], public: [] };
  for (const s of sites ?? []) grouped[siteBoard(s)].push(s);
  return grouped;
}

/** 返回按榜单顺序排列后的站点列表（中转站榜单全部在前，公益站榜单全部在后，各自保持原有排名顺序）。 */
export function boardOrderedSites(sites) {
  const { relay, public: pub } = splitBoards(sites);
  return [...relay, ...pub];
}

/** 返回实际非空的榜单分组列表，单站测试或某榜为空时不渲染空表。 */
export function nonEmptyBoardGroups(sites) {
  const grouped = splitBoards(sites);
  return BOARDS
    .filter((id) => grouped[id].length > 0)
    .map((id) => ({ id, meta: BOARD_META[id], sites: grouped[id] }));
}

/** 检查所有在架站点是否都显式登记了合法的 board 字段。 */
export function auditBoards(sites) {
  const warns = [];
  for (const site of sites ?? []) {
    if (!site?.board) {
      warns.push(`${site?.name ?? site?.id ?? 'unknown'}：未显式填写 board 字段，默认归入公益站榜单（${DEFAULT_BOARD}）`);
    } else if (!BOARDS.includes(site.board)) {
      warns.push(`${site?.name ?? site?.id ?? 'unknown'}：board = "${site.board}" 非法，仅支持 ${BOARDS.join(' / ')}`);
    }
  }
  return warns;
}
