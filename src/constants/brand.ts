/**
 * Single source of truth for the product name, the AI persona's name and the
 * site domain. Code imports these; translations use the {{brand}} /
 * {{siteDomain}} placeholders and $t(meta.persona), which i18next fills from
 * these values (see i18n/index.ts), and index.html and the static pages under
 * public/app use %BRAND_NAME% / %PERSONA_NAME% (filled by vite.config.ts).
 */
export const BRAND_NAME = 'Sentra AI'

/** Languages that spell the persona differently define it once as meta.persona in their locale. */
export const PERSONA_NAME = 'Maya'

export const SITE_DOMAIN = 'sentraai.ai'
