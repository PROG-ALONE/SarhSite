# SARH Site Theme and Language Report

## Theme
- Modes: light, dark, system.
- Storage: localStorage `sarh-theme`.
- No-FOUC: `theme-mode.js` runs in `<head>`.
- Reduced motion respected via existing CSS.
- Dark palette applied to index and account pages.

## Languages
- Supported now: Arabic (ar, RTL), English (en, LTR).
- Storage: localStorage `sarh-lang`.
- Translation files: `i18n/ar.json`, `i18n/en.json`.
- Loader: `i18n.js` updates `[data-i18n]` nodes.

## Coverage
- Account page: settings, auth tabs, method tabs, Google button, verification hint.
- Index page: navigation toggles only; main content remains Arabic pending full extraction.

## Incomplete
- Index page body text is not yet fully translated.
- Email templates and auth messages remain Arabic.
