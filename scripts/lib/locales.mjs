/** Locale routing only. Copy lives in data/locales/*.json; URLs and credits stay in sites.json. */
// og is the Open Graph locale (language_TERRITORY), which uses an underscore rather than BCP 47's hyphen.
export const LANGUAGES = [
  { id: 'zh-CN', label: '简体中文', path: '', readme: 'README.md', og: 'zh_CN', dir: 'ltr' },
  { id: 'zh-TW', label: '繁體中文', path: 'zh-TW/', readme: 'README.zh-TW.md', og: 'zh_TW', dir: 'ltr' },
  { id: 'en', label: 'English', path: 'en/', readme: 'README.en.md', og: 'en_US', dir: 'ltr' },
  { id: 'es', label: 'Español', path: 'es/', readme: 'README.es.md', og: 'es_ES', dir: 'ltr' },
  { id: 'pt-BR', label: 'Português (Brasil)', path: 'pt-BR/', readme: 'README.pt-BR.md', og: 'pt_BR', dir: 'ltr' },
  { id: 'de', label: 'Deutsch', path: 'de/', readme: 'README.de.md', og: 'de_DE', dir: 'ltr' },
  { id: 'fr', label: 'Français', path: 'fr/', readme: 'README.fr.md', og: 'fr_FR', dir: 'ltr' },
  { id: 'ja', label: '日本語', path: 'ja/', readme: 'README.ja.md', og: 'ja_JP', dir: 'ltr' },
  { id: 'ko', label: '한국어', path: 'ko/', readme: 'README.ko.md', og: 'ko_KR', dir: 'ltr' },
  { id: 'hi', label: 'हिन्दी', path: 'hi/', readme: 'README.hi.md', og: 'hi_IN', dir: 'ltr' },
  { id: 'ar', label: 'العربية', path: 'ar/', readme: 'README.ar.md', og: 'ar_AR', dir: 'rtl' },
  { id: 'ru', label: 'Русский', path: 'ru/', readme: 'README.ru.md', og: 'ru_RU', dir: 'ltr' },
  { id: 'uk', label: 'Українська', path: 'uk/', readme: 'README.uk.md', og: 'uk_UA', dir: 'ltr' },
  { id: 'tr', label: 'Türkçe', path: 'tr/', readme: 'README.tr.md', og: 'tr_TR', dir: 'ltr' },
  { id: 'th', label: 'ภาษาไทย', path: 'th/', readme: 'README.th.md', og: 'th_TH', dir: 'ltr' },
  { id: 'id', label: 'Bahasa Indonesia', path: 'id/', readme: 'README.id.md', og: 'id_ID', dir: 'ltr' },
];
export const TRANSLATED_LANGUAGES = LANGUAGES.filter((l) => l.id !== 'zh-CN');
export function language(id) {
  const result = LANGUAGES.find((l) => l.id === id);
  if (!result) throw new Error(`Unsupported locale: ${id}`);
  return result;
}

// Small local escaper avoids a layout ↔ locales dependency cycle.
const attr = (value) => String(value).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
export function languageNav({ locale = 'zh-CN', base = '', path = '', label = '语言 / Language' } = {}) {
  return `<nav class="languages" aria-label="${attr(label)}">${LANGUAGES.map((l) =>
    `<a href="${attr(base + l.path + path)}" lang="${l.id}" hreflang="${l.id}"${l.id === locale ? ' aria-current="page"' : ''}>${l.label}</a>`,
  ).join('')}</nav>`;
}
export function languageAlternates(pagesUrl, path) {
  const base = (pagesUrl ?? '').replace(/\/?$/, '/');
  return [...LANGUAGES.map((l) => `<link rel="alternate" hreflang="${l.id}" href="${attr(base + l.path + path)}">`),
    `<link rel="alternate" hreflang="x-default" href="${attr(base + path)}">`].join('\n');
}
export function readmeLanguages(locale = 'zh-CN') {
  return LANGUAGES.map((l) => l.id === locale ? `**${l.label}**` : `[${l.label}](${l.readme})`).join(' · ');
}
/** README.md centres its title; with 16 languages the switcher wraps, so it is centred to match. */
export function readmeLanguagesCentered(locale = 'zh-CN') {
  return `<p align="center">${LANGUAGES.map((l) => l.id === locale ? `<b>${l.label}</b>` : `<a href="${l.readme}">${l.label}</a>`).join(' · ')}</p>`;
}
/** "Continue" arrow in reading direction. */
export const forwardArrow = (locale) => language(locale).dir === 'rtl' ? '←' : '→';
