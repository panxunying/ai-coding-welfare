/**
 * 生态联动模块：将福利站（GitHub 仓库 / Pages 主站 / 国内直连镜像）、
 * 配套自动签到浏览器扩展（anyrouter-auto-checkin）与 B 站频道双向打通。
 *
 * 所有字段均从 data/sites.json 的 meta 读取；缺省时安静降级为空，不影响单测与裁剪构建。
 * 传入多语言 ui 词典（copy）时渲染对应语种文案，缺省时保持简体中文原样。
 */
const esc = (s) =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

const fill = (template, values = {}) =>
  String(template ?? '').replace(/\{(\w+)\}/g, (_, key) => (Object.hasOwn(values, key) ? String(values[key]) : `{${key}}`));

export function supportsAutoCheckin(meta, siteId) {
  return Boolean(siteId && meta?.checkinPlugin?.siteIds?.includes(siteId));
}

function mirrorAssetUrl(meta, relPath) {
  const host = (meta?.mirrorUrl || meta?.pagesUrl || '').replace(/\/?$/, '/');
  return host && relPath ? `${host}${relPath.replace(/^\/+/, '')}` : '';
}

/** README 顶部导航行的生态快捷链接片段（返回 <a> HTML 数组）。 */
export function ecosystemReadmeLinks(meta, copy = null) {
  const out = [];
  if (meta?.forumUrl) out.push(`<a href="${esc(meta.forumUrl)}">💬 ${esc(copy?.forum ?? 'Tokenhub FREE 社区')}</a>`);
  else if (meta?.mirrorUrl) out.push(`<a href="${esc(meta.mirrorUrl)}">⚡ ${esc(copy?.ecoMirrorShort ?? '国内直连镜像（免梯子）')}</a>`);
  if (meta?.checkinPlugin?.repoUrl) out.push(`<a href="${esc(meta.checkinPlugin.repoUrl)}">🤖 ${esc(copy?.checkinPlugin ?? '自动签到插件')}</a>`);
  if (meta?.bilibili?.spaceUrl) out.push(`<a href="${esc(meta.bilibili.spaceUrl)}">📺 ${esc(copy?.ecoBiliChannel ?? 'B 站频道')}</a>`);
  return out;
}

/** README 首屏生态联动提示块（Tokenhub FREE / 国内镜像 + 自动签到扩展 + B 站）。 */
export function ecosystemReadmeCallout(meta, copy = null) {
  const plugin = meta?.checkinPlugin;
  const bili = meta?.bilibili;
  const mirror = meta?.mirrorUrl;
  if (!plugin && !bili && !mirror) return [];

  if (!copy) {
    const lines = [
      '> [!NOTE]',
      '> **🔗 多端直连与配套开源工具**',
      '>',
    ];
    if (meta?.forumUrl) {
      lines.push(`> - 💬 **[Tokenhub FREE 社区](${meta.forumUrl})** · 交流 AI 编程、开源项目和自托管经验，查看[站点评价](${meta.forumUrl}directory)与[中转站避雷榜](${meta.forumUrl}risks)。`);
      lines.push(`> - ⚡ [打开国内直连导航](${meta.forumUrl}guide/)`);
    } else if (mirror) {
      lines.push(`> - ⚡ **国内免梯子直连镜像**：<${mirror}>（Cloudflare Pages 每 6 小时随本仓库自动同步，国内 IPv4/IPv6 秒开）`);
    }
    if (plugin) {
      const directZip = mirrorAssetUrl(meta, plugin.downloadPath);
      const dlLinks = [
        directZip ? `[免梯子下载 v${plugin.version} ZIP](${directZip})` : null,
        plugin.releaseUrl ? `[GitHub Releases](${plugin.releaseUrl})` : null,
      ].filter(Boolean).join(' · ');
      lines.push(
        `> - 🤖 **配套自动签到扩展**：[${plugin.name}](${plugin.repoUrl})（Chrome / Edge 定时自动签到 + 额度核对，覆盖 AnyRouter / OmniAI / 星驰API / ChatflowsAI / AgentRouter / KEY RUO / 贾维斯等 9 站，界面支持 16 种语言）${dlLinks ? ` — ${dlLinks}` : ''}`,
      );
    }
    if (bili) {
      const biliLinks = [
        bili.spaceUrl ? `[UP 主主页（${bili.name || 'B 站'}）](${bili.spaceUrl})` : null,
        bili.videoUrl ? `[实时榜演示视频](${bili.videoUrl})` : null,
      ].filter(Boolean).join(' · ');
      if (biliLinks) lines.push(`> - 📺 **B 站频道与更新动态**：${biliLinks}`);
    }
    lines.push('');
    return lines;
  }

  const lines = [
    '> [!NOTE]',
    `> **🔗 ${copy.ecoTitle}**`,
    '>',
  ];
  if (meta?.forumUrl) {
    const reviewsLink = `[${copy.ecoSiteReviews}](${meta.forumUrl}directory)`;
    const risksLink = `[${copy.ecoRiskList}](${meta.forumUrl}risks)`;
    lines.push(`> - 💬 **[${copy.forum}](${meta.forumUrl})** · ${fill(copy.ecoForumDesc, { reviewsLink, risksLink })}`);
    lines.push(`> - ⚡ [${copy.ecoCnGuide}](${meta.forumUrl}guide/)`);
  } else if (mirror) {
    lines.push(`> - ⚡ **${copy.ecoMirrorTitle}**: <${mirror}> (${copy.ecoMirrorDesc})`);
  }
  if (plugin) {
    const directZip = mirrorAssetUrl(meta, plugin.downloadPath);
    const zipLabel = plugin.version ? fill(copy.ecoDownloadZip, { version: plugin.version }) : copy.ecoDirectZip;
    const dlLinks = [
      directZip ? `[${zipLabel}](${directZip})` : null,
      plugin.releaseUrl ? `[${copy.ecoReleases}](${plugin.releaseUrl})` : null,
    ].filter(Boolean).join(' · ');
    lines.push(
      `> - 🤖 **${copy.ecoPluginLabel}**: [${copy.ecoPluginName}](${plugin.repoUrl}) (${copy.ecoPluginDesc})${dlLinks ? ` — ${dlLinks}` : ''}`,
    );
  }
  if (bili) {
    const biliLinks = [
      bili.spaceUrl ? `[${fill(copy.ecoBiliSpace, { name: bili.name || copy.ecoBiliShort })}](${bili.spaceUrl})` : null,
      bili.videoUrl ? `[${copy.ecoBiliVideo}](${bili.videoUrl})` : null,
    ].filter(Boolean).join(' · ');
    if (biliLinks) lines.push(`> - 📺 **${copy.ecoBiliLabel}**: ${biliLinks}`);
  }
  lines.push('');
  return lines;
}

/** README 站点详情内：支持自动签到的站点提示行。 */
export function siteCheckinReadmeNote(meta, siteId, copy = null) {
  if (!supportsAutoCheckin(meta, siteId)) return '';
  const plugin = meta.checkinPlugin;
  const directZip = mirrorAssetUrl(meta, plugin.downloadPath);
  if (!copy) {
    const links = [
      `[${plugin.name}](${plugin.repoUrl})`,
      directZip ? `[免梯子直连下载 ZIP](${directZip})` : null,
    ].filter(Boolean).join(' · ');
    return `> 🤖 **支持自动签到**：可使用配套开源浏览器扩展 ${links}，每日自动完成签到与到账核对。`;
  }
  const links = [
    `[${copy.ecoPluginName}](${plugin.repoUrl})`,
    directZip ? `[${copy.ecoDirectZip}](${directZip})` : null,
  ].filter(Boolean).join(' · ');
  return `> 🤖 **${copy.ecoAutoCheckinBadge}**: ${fill(copy.ecoSiteCheckinNote, { links })}`;
}

/** 顶部导航栏右侧的生态链接 HTML。 */
export function navEcosystemLinks(meta, base = '', copy = null, homeBase = null) {
  const out = [];
  if (meta?.checkinPlugin?.repoUrl) {
    const href = homeBase != null ? `${homeBase}#checkin-plugin` : copy ? meta.checkinPlugin.repoUrl : `${base}#checkin-plugin`;
    const external = !href.includes('#checkin-plugin');
    const attrs = external ? ' target="_blank" rel="noopener noreferrer"' : '';
    out.push(`<a class="navlink" href="${esc(href)}"${attrs}>${esc(copy?.checkinPlugin ?? '自动签到插件')}</a>`);
  }
  if (meta?.bilibili?.spaceUrl) {
    out.push(`<a class="navlink" href="${esc(meta.bilibili.spaceUrl)}" target="_blank" rel="noopener noreferrer">${esc(copy?.ecoBiliShort ?? (copy ? 'Bilibili' : 'B 站'))}</a>`);
  }
  return out.join('');
}

/** 页脚生态互链 HTML（以 ` · ` 分隔，无配置时返回空串）。 */
export function footerEcosystemLinks(meta, copy = null) {
  const out = [];
  if (meta?.forumUrl) {
    out.push(`<a href="${esc(meta.forumUrl)}">${esc(copy?.forum ?? 'Tokenhub FREE 社区')}</a>`);
  } else if (meta?.mirrorUrl) {
    out.push(`<a href="${esc(meta.mirrorUrl)}" target="_blank" rel="noopener noreferrer">${esc(copy?.ecoMirrorShort ?? (copy ? 'CN Mirror' : '国内直连镜像'))}</a>`);
  }
  if (meta?.checkinPlugin?.repoUrl) {
    out.push(`<a href="${esc(meta.checkinPlugin.repoUrl)}" target="_blank" rel="noopener noreferrer">${esc(copy?.checkinPlugin ?? '自动签到插件')}</a>`);
  }
  if (meta?.bilibili?.spaceUrl) {
    out.push(`<a href="${esc(meta.bilibili.spaceUrl)}" target="_blank" rel="noopener noreferrer">${esc(copy?.ecoBiliChannel ?? (copy ? 'Bilibili' : 'B 站频道'))}</a>`);
  }
  return out.join(' · ');
}

/** 首页生态联动双卡区块（自动签到插件下载 + 国内镜像 / GitHub / B 站入口）。 */
export function ecosystemSectionHtml(meta, base = '', copy = null) {
  const plugin = meta?.checkinPlugin;
  const bili = meta?.bilibili;
  const mirror = meta?.mirrorUrl;
  if (!plugin && !bili && !mirror) return '';

  if (!copy) {
    const pluginCard = plugin
      ? `<article class="eco-card">
        <div class="eco-head">
          <span class="eco-badge">Chrome / Edge · v${esc(plugin.version)}</span>
          <h3>🤖 配套多站自动签到插件</h3>
        </div>
        <p class="desc">沿用浏览器已登录会话，每日定时自动签到、休眠补签并核对到账差额，免去每天手动点签到。已支持 <b>AnyRouter</b>、<b>OmniAI</b>、<b>星驰API</b>、<b>ChatflowsAI</b>、<b>AgentRouter</b>、<b>KEY RUO</b>、<b>贾维斯</b> 等 9 站，界面支持 16 种语言。</p>
        <div class="eco-actions">
          ${plugin.downloadPath ? `<a class="btn btn-primary eco-btn" href="${esc(`${base}${plugin.downloadPath}`)}" download>免梯子下载 ZIP ↓</a>` : ''}
          <a class="btn btn-ghost eco-btn" href="${esc(plugin.repoUrl)}" target="_blank" rel="noopener noreferrer">GitHub 源码 ⭐</a>
          ${plugin.releaseUrl ? `<a class="btn btn-ghost eco-btn" href="${esc(plugin.releaseUrl)}" target="_blank" rel="noopener noreferrer">Releases</a>` : ''}
        </div>
      </article>`
      : '';

    const links = [
      meta?.forumUrl ? `<a class="eco-link" href="${esc(meta.forumUrl)}"><b>💬 Tokenhub FREE 社区</b><span>AI 编程、开源项目、站点评价与避雷榜</span></a>` :
      mirror ? `<a class="eco-link" href="${esc(mirror)}" target="_blank" rel="noopener noreferrer"><b>⚡ 国内直连镜像</b><span>${esc(mirror.replace(/^https?:\/\/|\/$/g, ''))} · 免梯子秒开</span></a>` : '',
      meta?.pagesUrl ? `<a class="eco-link" href="${esc(meta.pagesUrl)}" target="_blank" rel="noopener noreferrer"><b>🌐 GitHub Pages 主站</b><span>国际线路 · 与镜像每 6 小时同步</span></a>` : '',
      meta?.repoUrl ? `<a class="eco-link" href="${esc(meta.repoUrl)}" target="_blank" rel="noopener noreferrer"><b>⭐ 福利站开源仓库</b><span>数据脚本、Issue 投稿与变动日志</span></a>` : '',
      bili?.videoUrl ? `<a class="eco-link" href="${esc(bili.videoUrl)}" target="_blank" rel="noopener noreferrer"><b>📺 B 站演示视频</b><span>实机介绍与置顶评论实时汇总</span></a>` : '',
      bili?.spaceUrl ? `<a class="eco-link" href="${esc(bili.spaceUrl)}" target="_blank" rel="noopener noreferrer"><b>🎬 B 站 UP 主主页</b><span>${esc(bili.name || '关注更新动态')} · 持续挖掘新福利站</span></a>` : '',
    ].filter(Boolean);

    const hubCard = links.length
      ? `<article class="eco-card">
        <div class="eco-head">
          <span class="eco-badge eco-badge-bili">多端同步</span>
          <h3>🌐 开发者社区与项目链接</h3>
        </div>
        <div class="eco-links">${links.join('')}</div>
      </article>`
      : '';

    return `
  <section id="checkin-plugin" class="ecosystem">
    <h2>生态联动与配套工具</h2>
    <p class="hint">国内免梯子访问、浏览器自动签到插件与 B 站视频教程同步维护。</p>
    <div class="eco-grid">${pluginCard}${hubCard}</div>
  </section>`;
  }

  const pluginCard = plugin
    ? `<article class="eco-card">
        <div class="eco-head">
          <span class="eco-badge">Chrome / Edge${plugin.version ? ` · v${esc(plugin.version)}` : ''}</span>
          <h3>🤖 ${esc(copy.ecoPluginCardTitle)}</h3>
        </div>
        <p class="desc">${esc(copy.ecoPluginCardDesc)}</p>
        <div class="eco-actions">
          ${plugin.downloadPath ? `<a class="btn btn-primary eco-btn" href="${esc(`${base}${plugin.downloadPath}`)}" download>${esc(copy.ecoDirectZip)} ↓</a>` : ''}
          ${plugin.repoUrl ? `<a class="btn btn-ghost eco-btn" href="${esc(plugin.repoUrl)}" target="_blank" rel="noopener noreferrer">${esc(copy.ecoGithubSource)} ⭐</a>` : ''}
          ${plugin.releaseUrl ? `<a class="btn btn-ghost eco-btn" href="${esc(plugin.releaseUrl)}" target="_blank" rel="noopener noreferrer">${esc(copy.ecoReleases)}</a>` : ''}
        </div>
      </article>`
    : '';

  const links = [
    meta?.forumUrl ? `<a class="eco-link" href="${esc(meta.forumUrl)}"><b>💬 ${esc(copy.forum)}</b><span>${esc(copy.ecoHubForumSub)}</span></a>` :
    mirror ? `<a class="eco-link" href="${esc(mirror)}" target="_blank" rel="noopener noreferrer"><b>⚡ ${esc(copy.ecoMirrorShort)}</b><span>${esc(fill(copy.ecoHubMirrorSub, { host: mirror.replace(/^https?:\/\/|\/$/g, '') }))}</span></a>` : '',
    meta?.pagesUrl ? `<a class="eco-link" href="${esc(meta.pagesUrl)}" target="_blank" rel="noopener noreferrer"><b>🌐 ${esc(copy.ecoHubPagesTitle)}</b><span>${esc(copy.ecoHubPagesSub)}</span></a>` : '',
    meta?.repoUrl ? `<a class="eco-link" href="${esc(meta.repoUrl)}" target="_blank" rel="noopener noreferrer"><b>⭐ ${esc(copy.ecoHubRepoTitle)}</b><span>${esc(copy.ecoHubRepoSub)}</span></a>` : '',
    bili?.videoUrl ? `<a class="eco-link" href="${esc(bili.videoUrl)}" target="_blank" rel="noopener noreferrer"><b>📺 ${esc(copy.ecoHubBiliVideoTitle)}</b><span>${esc(copy.ecoHubBiliVideoSub)}</span></a>` : '',
    bili?.spaceUrl ? `<a class="eco-link" href="${esc(bili.spaceUrl)}" target="_blank" rel="noopener noreferrer"><b>🎬 ${esc(copy.ecoHubBiliSpaceTitle)}</b><span>${esc(fill(copy.ecoHubBiliSpaceSub, { name: bili.name || copy.ecoBiliShort }))}</span></a>` : '',
  ].filter(Boolean);

  const hubCard = links.length
    ? `<article class="eco-card">
        <div class="eco-head">
          <span class="eco-badge eco-badge-bili">${esc(copy.ecoHubBadge)}</span>
          <h3>🌐 ${esc(copy.ecoHubTitle)}</h3>
        </div>
        <div class="eco-links">${links.join('')}</div>
      </article>`
    : '';

  return `
  <section id="checkin-plugin" class="ecosystem">
    <h2>${esc(copy.ecoSectionTitle)}</h2>
    <p class="hint">${esc(copy.ecoSectionHint)}</p>
    <div class="eco-grid">${pluginCard}${hubCard}</div>
  </section>`;
}

/** 站点详情页内：支持自动签到的站点提示横幅。 */
export function siteCheckinBannerHtml(meta, siteId, base = '../../', copy = null) {
  if (!supportsAutoCheckin(meta, siteId)) return '';
  const plugin = meta.checkinPlugin;
  if (!copy) {
    return `
  <section class="checkin-callout" aria-label="配套自动签到插件">
    <div>
      <h2>🤖 支持配套自动签到插件</h2>
      <p class="hint">本站点已接入开源 Chrome / Edge 扩展 <b>${esc(plugin.name)}</b>（v${esc(plugin.version)}），沿用本机浏览器登录态每日定时自动签到并记录余额变动。</p>
    </div>
    <div class="eco-actions">
      ${plugin.downloadPath ? `<a class="btn btn-primary eco-btn" href="${esc(`${base}${plugin.downloadPath}`)}" download>免梯子下载 ZIP ↓</a>` : ''}
      <a class="btn btn-ghost eco-btn" href="${esc(plugin.repoUrl)}" target="_blank" rel="noopener noreferrer">GitHub 源码 ↗</a>
    </div>
  </section>`;
  }
  const versionSuffix = plugin.version ? ` (v${plugin.version})` : '';
  return `
  <section class="checkin-callout" aria-label="${esc(copy.checkinPlugin)}">
    <div>
      <h2>🤖 ${esc(copy.ecoSiteBannerTitle)}</h2>
      <p class="hint">${esc(fill(copy.ecoSiteBannerDesc, { name: copy.ecoPluginName, version: versionSuffix }))}</p>
    </div>
    <div class="eco-actions">
      ${plugin.downloadPath ? `<a class="btn btn-primary eco-btn" href="${esc(`${base}${plugin.downloadPath}`)}" download>${esc(copy.ecoDirectZip)} ↓</a>` : ''}
      ${plugin.repoUrl ? `<a class="btn btn-ghost eco-btn" href="${esc(plugin.repoUrl)}" target="_blank" rel="noopener noreferrer">${esc(copy.ecoGithubSource)} ↗</a>` : ''}
    </div>
  </section>`;
}
