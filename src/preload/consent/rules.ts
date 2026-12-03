/**
 * Cookie-consent rules. Two layers:
 *
 * 1. CMP_RULES: known consent platforms. We look for the banner, then click
 *    its "reject" button. Steps run in order; a step may open a "settings"
 *    panel first when the platform has no direct reject button.
 * 2. Generic heuristics (engine.ts) using REJECT_WORDS for banners that
 *    don't come from a known platform.
 *
 * Rules run in the page and in every iframe, so a rule for a banner drawn in
 * a frame just uses selectors from inside that frame.
 *
 * To add a site: add a rule here, keep selectors specific, and test it with
 * `npm run dev`.
 */
export interface CmpRule {
  name: string
  /** Present when this platform's banner is on screen. */
  detect: string
  /** Selectors to click in order; the last one should reject/save. */
  steps: string[]
}

export const CMP_RULES: CmpRule[] = [
  // Google Search's own dialog. W0wltc is "Reject all"; L2AGLb is "Accept all", never clicked.
  { name: 'Google', detect: 'button#W0wltc', steps: ['button#W0wltc'] },
  { name: 'OneTrust', detect: '#onetrust-banner-sdk', steps: ['#onetrust-reject-all-handler'] },
  {
    name: 'Cookiebot',
    detect: '#CybotCookiebotDialog',
    steps: ['#CybotCookiebotDialogBodyButtonDecline, #CybotCookiebotDialogBodyLevelButtonLevelOptinDeclineAll']
  },
  { name: 'Didomi', detect: '#didomi-notice', steps: ['#didomi-notice-disagree-button'] },
  { name: 'Usercentrics', detect: '#usercentrics-root, #uc-center-container', steps: ['[data-testid="uc-deny-all-button"]'] },
  // Quantcast's secondary button is sometimes "More options"; the generic text matcher handles it.
  { name: 'Quantcast', detect: '.qc-cmp2-container', steps: [] },
  { name: 'Funding Choices (Google)', detect: '.fc-consent-root', steps: ['.fc-cta-do-not-consent'] },
  { name: 'CookieYes', detect: '.cky-consent-container', steps: ['.cky-btn-reject'] },
  { name: 'Complianz', detect: '#cmplz-cookiebanner-container', steps: ['.cmplz-btn.cmplz-deny'] },
  { name: 'iubenda', detect: '#iubenda-cs-banner', steps: ['.iubenda-cs-reject-btn'] },
  { name: 'Borlabs', detect: '#BorlabsCookieBox', steps: ['a[data-cookie-refuse], ._brlbs-refuse-btn a'] },
  { name: 'Osano', detect: '.osano-cm-window', steps: ['.osano-cm-denyAll, .osano-cm-deny'] },
  { name: 'TrustArc', detect: '#truste-consent-track', steps: ['#truste-consent-required'] },
  { name: 'Klaro', detect: '.klaro .cookie-notice', steps: ['.klaro .cn-decline'] },
  // Sourcepoint draws its banner in an iframe; the page preload also runs in
  // frames, so this rule matches inside that frame. Choice type 13 = "Reject all"
  // (11 is "Accept all", never clicked). Banners without a first-layer reject
  // button fall through to the text matcher.
  { name: 'Sourcepoint', detect: '.sp_choice_type_13, .sp_choice_type_REJECT_ALL', steps: ['.sp_choice_type_13, .sp_choice_type_REJECT_ALL'] }
]

/** Button texts that mean "reject" / "only necessary", across languages. Lowercase. */
export const REJECT_WORDS = [
  // English
  'reject all', 'reject', 'decline all', 'decline', 'deny all', 'deny', 'refuse all',
  'only necessary', 'necessary only', 'only essential', 'essential only', 'use necessary cookies only',
  'continue without accepting', 'do not consent', "don't accept", 'disagree',
  // Spanish
  'rechazar todo', 'rechazar todas', 'rechazar', 'denegar', 'solo necesarias', 'sólo necesarias',
  'solo las necesarias', 'continuar sin aceptar', 'no acepto',
  // Catalan
  'rebutjar', 'rebutja-ho tot', 'només necessàries',
  // French
  'tout refuser', 'refuser', 'continuer sans accepter', 'uniquement nécessaires',
  // German
  'alle ablehnen', 'ablehnen', 'nur notwendige', 'nur erforderliche', 'nur essenzielle',
  // Italian
  'rifiuta tutto', 'rifiuta', 'solo necessari', 'continua senza accettare',
  // Portuguese
  'rejeitar tudo', 'rejeitar', 'recusar', 'apenas necessários',
  // Dutch
  'alles weigeren', 'weigeren', 'alleen noodzakelijke',
  // Polish / Swedish / Danish / Norwegian
  'odrzuć wszystkie', 'odrzuć', 'avvisa alla', 'neka', 'afvis alle', 'avvis alle'
]

/** Words that tell us a container is a consent banner. Lowercase. */
export const BANNER_WORDS = [
  'cookie', 'cookies', 'consent', 'gdpr', 'privacy', 'privacidad', 'consentimiento',
  'galetes', 'datenschutz', 'confidentialité', 'traceurs', 'privacy policy'
]
