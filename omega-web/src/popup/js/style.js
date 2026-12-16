(function() {
  var THEME_KEY = 'zeroOmega.themeSettings';
  // popupIconSize = the MAIN profile-list icon size (the dropdown uses 2/3 of
  // it). Base 36 matches popup/css/index.css, so popupIconSize=36 (the default,
  // shared with the options page) renders EXACTLY the pristine CSS sizes and a
  // Reset leaves no residue.
  var THEME_DEFAULTS = { fontFamily: '', fontSize: 14, scale: 100, popupIconSize: 36, optionsIconSize: 15, mode: 'auto' };

  // Colour-mode token sets: the popup CSS only switches on
  // prefers-color-scheme, so an explicit Light/Dark choice has to re-declare
  // the tokens. Keep in sync with popup/css/index.css.
  var MODE_TOKENS = {
    light: {
      '--om-bg': '#f9f9fe', '--om-surface': '#ffffff',
      '--om-surface-glass': 'rgba(255,255,255,0.72)', '--om-surface-glass-hover': 'rgba(255,255,255,0.92)',
      '--om-surface-container': '#ededf3', '--om-surface-container-low': '#f3f3f9', '--om-surface-container-high': '#e8e8ed',
      '--om-text': '#1a1c20', '--om-text-secondary': '#444654', '--om-text-muted': '#747686',
      '--om-primary': '#2248d1', '--om-primary-container': '#4263eb', '--om-primary-soft': '#eef0ff',
      '--om-accent-green': '#2e7d32', '--om-accent-green-soft': '#e8f5e9',
      '--om-warn-text': '#a06800', '--om-warn-bg': '#fff7e0', '--om-error': '#e03131',
      '--om-border': '#e4e6ea', '--om-border-subtle': 'rgba(228,230,234,0.5)',
      '--om-shadow-sm': '0 1px 3px rgba(20,24,40,0.06)', '--om-shadow-md': '0 4px 16px rgba(20,24,40,0.08)',
      '--om-shadow-lg': '0 8px 32px rgba(20,24,40,0.12)', '--om-shadow-glow': '0 0 20px -4px rgba(34,72,209,0.25)',
      '--om-shadow-dropdown': '0 8px 32px rgba(20,24,40,0.18)'
    },
    dark: {
      '--om-bg': '#131318', '--om-surface': '#1e1e24',
      '--om-surface-glass': 'rgba(30,30,36,0.78)', '--om-surface-glass-hover': 'rgba(30,30,36,0.94)',
      '--om-surface-container': '#26262d', '--om-surface-container-low': '#1a1a20', '--om-surface-container-high': '#2e2e35',
      '--om-text': '#e4e6eb', '--om-text-secondary': '#b0b2be', '--om-text-muted': '#878996',
      '--om-primary': '#5c7cfa', '--om-primary-container': '#3a55d4', '--om-primary-soft': '#262f4a',
      '--om-accent-green': '#66bb6a', '--om-accent-green-soft': '#1b3a1e',
      '--om-warn-text': '#ffd97a', '--om-warn-bg': '#3a3220', '--om-error': '#ff6b6b',
      '--om-border': '#36363e', '--om-border-subtle': 'rgba(54,54,62,0.5)',
      '--om-shadow-sm': '0 1px 3px rgba(0,0,0,0.3)', '--om-shadow-md': '0 4px 16px rgba(0,0,0,0.35)',
      '--om-shadow-lg': '0 8px 32px rgba(0,0,0,0.45)', '--om-shadow-glow': '0 0 24px -4px rgba(92,124,250,0.2)',
      '--om-shadow-dropdown': '0 8px 32px rgba(0,0,0,0.5)'
    }
  };

  function buildPopupThemeCss(s) {
    var css = '';
    var k;
    // Always declare the scheme so native controls follow the chosen mode.
    css += ':root { color-scheme: ' + ((s.mode === 'light' || s.mode === 'dark') ? s.mode : 'light dark') + ' !important; }\n';
    // Legacy theme presets restyle Bootstrap components through their own
    // variables; point them at the popup tokens so a preset cannot paint dark
    // controls on a light popup (or the reverse).
    var LEGACY = {
      '--defaultBackground': 'var(--om-surface)', '--lighterBackground': 'var(--om-surface-container)',
      '--selectionBackground': 'var(--om-surface-container-high)', '--highlightBackground': 'var(--om-text-muted)',
      '--darkForeground': 'var(--om-text-muted)', '--defaultForeground': 'var(--om-text)',
      '--lightForeground': 'var(--om-text)', '--lightBackground': 'var(--om-surface-container-low)',
      '--primaryColor': 'var(--om-primary)', '--secondaryColor': 'var(--om-primary-container)',
      '--positiveColor': 'var(--om-accent-green)', '--negativeColor': 'var(--om-error)',
      '--infoColor': 'var(--om-primary)', '--warningColor': 'var(--om-warn-text)',
      '--whiteColor': '#ffffff'
    };
    for (k in LEGACY) {
      if (Object.prototype.hasOwnProperty.call(LEGACY, k)) {
        css += ':root { ' + k + ': ' + LEGACY[k] + ' !important; }\n';
      }
    }
    if (s.mode === 'light' || s.mode === 'dark') {
      var tokens = MODE_TOKENS[s.mode];
      for (k in tokens) {
        if (Object.prototype.hasOwnProperty.call(tokens, k)) {
          css += ':root { ' + k + ': ' + tokens[k] + ' !important; }\n';
        }
      }
    }
    if (s.fontFamily) {
      css += "body, input, select, textarea, button { font-family: '" + s.fontFamily + "', sans-serif !important; }\n";
    }
    css += 'body { font-size: ' + s.fontSize + 'px !important; }\n';
    if (s.scale !== 100) {
      // zoom on <html> (not <body>): scales the whole popup inside the fixed
      // popup window instead of overflowing the 380px body width in Chrome.
      css += 'html { zoom: ' + (s.scale / 100) + '; }\n';
    }
    var base = 36;
    var r = (s.popupIconSize || base) / base;
    function px(n) { return Math.round(n * r) + 'px'; }
    css += '.om-icon-xs { font-size: ' + px(16) + ' !important; width: ' + px(16) + ' !important; height: ' + px(16) + ' !important; }\n';
    css += '.om-icon-sm { font-size: ' + px(24) + ' !important; width: ' + px(24) + ' !important; height: ' + px(24) + ' !important; }\n';
    css += '.om-icon-md { font-size: ' + px(26) + ' !important; width: ' + px(26) + ' !important; height: ' + px(26) + ' !important; }\n';
    css += '.om-profile-icon svg { width: ' + px(36) + ' !important; height: ' + px(36) + ' !important; }\n';
    css += '.om-profile-icon .glyphicon { font-size: ' + px(36) + ' !important; }\n';
    css += '.om-profile-icon img.om-custom-icon { width: ' + px(36) + ' !important; height: ' + px(36) + ' !important; }\n';
    css += '.om-dropdown .om-profile-icon svg { width: ' + px(24) + ' !important; height: ' + px(24) + ' !important; }\n';
    css += '.om-dropdown .om-profile-icon .glyphicon { font-size: ' + px(24) + ' !important; }\n';
    css += '.om-dropdown .om-profile-icon img.om-custom-icon { width: ' + px(24) + ' !important; height: ' + px(24) + ' !important; }\n';
    css += '.om-reqinfo-icon .material-symbols-outlined { font-size: ' + px(20) + ' !important; }\n';
    css += '.om-chevron { font-size: ' + px(20) + ' !important; }\n';
    css += '.om-caret { font-size: ' + px(18) + ' !important; }\n';
    return css;
  }

  function applyThemeSettings() {
    try {
      chrome.storage.local.get(THEME_KEY, function(result) {
        var s = {};
        var k;
        for (k in THEME_DEFAULTS) { s[k] = THEME_DEFAULTS[k]; }
        if (result && result[THEME_KEY]) {
          for (k in result[THEME_KEY]) { s[k] = result[THEME_KEY][k]; }
        }
        var el = document.getElementById('zo-theme-settings');
        if (!el) {
          el = document.createElement('style');
          el.id = 'zo-theme-settings';
          document.head.appendChild(el);
        }
        el.textContent = buildPopupThemeCss(s);
      });
      // Live-sync: if the user changes or RESETS the theme while this popup is
      // open, re-apply immediately (the style is always rewritten, so a Reset
      // fully removes previous overrides).
      chrome.storage.onChanged.addListener(function(changes, area) {
        if (area === 'local' && changes && changes[THEME_KEY]) {
          var s = {};
          var k;
          for (k in THEME_DEFAULTS) { s[k] = THEME_DEFAULTS[k]; }
          var nv = changes[THEME_KEY].newValue;
          if (nv) { for (k in nv) { s[k] = nv[k]; } }
          var el = document.getElementById('zo-theme-settings');
          if (el) el.textContent = buildPopupThemeCss(s);
        }
      });
    } catch (e) {}
  }

  async function updateStyle(){
    OmegaTargetPopup.getState(['customCss'], function(err, state) {
      const { customCss } = state;
      document.querySelectorAll('.om-style').forEach((el)=>el.remove())
      const styleEl = document.createElement('style')
      styleEl.classList.add('om-style')
      if (customCss) {
        document.head.append(styleEl)
        styleEl.innerHTML = customCss
      }
    })
  }
  updateStyle();
  applyThemeSettings();
})();
