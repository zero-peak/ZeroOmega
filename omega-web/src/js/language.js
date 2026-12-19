/**
 * ZeroOmega Language Manager
 * ===========================
 * Adds user-selectable interface languages (English / Persian / Russian
 * built in) plus support for custom languages loaded from a language file
 * (Download Language File / Upload Language File).
 *
 * It works by overriding chrome.i18n.getMessage so every part of the
 * extension (options page, popup, context menus, badges, ...) renders in
 * the user-selected language. The original implementation is kept as a
 * final fallback.
 */
(function() {
  'use strict';

  var STORAGE_KEY = 'zeroOmega.language';
  var CUSTOM_LANG_KEY = 'zeroOmega.customLanguages';
  var CUSTOM_LOCAL_KEY = 'zeroOmega.customLang.';
  var LOCALE_CACHE_KEY = 'zeroOmega.locale.';
  // Bump this whenever the bundled messages.json files change so that
  // browsers with an old localStorage mirror re-fetch the fresh dicts.
  var LOCALE_CACHE_VERSION = '4';

  var BUILTIN_LANGUAGES = {
    en: { name: 'English', nativeName: 'English' },
    fa: { name: 'Persian', nativeName: 'فارسی' },
    ru: { name: 'Russian', nativeName: 'Русский' }
  };

  var messagesCache = {};   // langCode -> parsed messages.json (builtin)
  var customLanguages = {}; // langCode -> { name, messages } (uploaded)
  var currentLang = null;   // cached current language code
  var originalGetMessage = null;

  // ------------------------------------------------------------------
  // helpers
  // ------------------------------------------------------------------

  function getStorageArea() {
    try {
      return chrome.storage && chrome.storage.local;
    } catch (e) {
      return null;
    }
  }

  function localGet(key) {
    try {
      return localStorage.getItem(key);
    } catch (e) {
      return null;
    }
  }

  function localSet(key, value) {
    try {
      localStorage.setItem(key, value);
    } catch (e) { /* ignore */ }
  }

  function loadLocaleSync(lang) {
    if (messagesCache[lang]) { return messagesCache[lang]; }
    // localStorage mirror first (fast, sync); versioned so stale dicts
    // from older builds are ignored and re-fetched
    var cached = localGet(LOCALE_CACHE_KEY + lang);
    if (cached) {
      try {
        var parsed = JSON.parse(cached);
        if (parsed && parsed.__v === LOCALE_CACHE_VERSION && parsed.data) {
          messagesCache[lang] = parsed.data;
          return messagesCache[lang];
        }
      } catch (e) { /* fall through */ }
    }
    // sync XHR (page contexts only; service worker falls back to fetch)
    try {
      var xhr = new XMLHttpRequest();
      xhr.open('GET', chrome.runtime.getURL('_locales/' + lang + '/messages.json'), false);
      xhr.send(null);
      if (xhr.status === 200 && xhr.responseText) {
        var data = JSON.parse(xhr.responseText);
        messagesCache[lang] = data;
        localSet(LOCALE_CACHE_KEY + lang, JSON.stringify({ __v: LOCALE_CACHE_VERSION, data: data }));
        return data;
      }
    } catch (e) { /* fall through */ }
    return null;
  }

  function preloadLocale(lang) {
    if (messagesCache[lang]) { return Promise.resolve(messagesCache[lang]); }
    var cached = localGet(LOCALE_CACHE_KEY + lang);
    if (cached) {
      try {
        var parsed = JSON.parse(cached);
        if (parsed && parsed.__v === LOCALE_CACHE_VERSION && parsed.data) {
          messagesCache[lang] = parsed.data;
          return Promise.resolve(messagesCache[lang]);
        }
      } catch (e) { /* ignore */ }
    }
    return fetch(chrome.runtime.getURL('_locales/' + lang + '/messages.json'))
      .then(function(r) { return r.json(); })
      .then(function(data) {
        messagesCache[lang] = data;
        try { localSet(LOCALE_CACHE_KEY + lang, JSON.stringify({ __v: LOCALE_CACHE_VERSION, data: data })); } catch (e) {}
        return data;
      })
      .catch(function() { return null; });
  }

  function loadCustomLanguagesSync() {
    var raw = localGet(CUSTOM_LANG_KEY);
    if (raw) {
      try {
        customLanguages = JSON.parse(raw) || {};
        return customLanguages;
      } catch (e) { /* ignore */ }
    }
    // also try the per-language mirrors
    return customLanguages;
  }

  function persistCustomLanguages() {
    try {
      localSet(CUSTOM_LANG_KEY, JSON.stringify(customLanguages));
    } catch (e) { /* ignore */ }
    var area = getStorageArea();
    if (area) {
      try {
        var data = {};
        data[CUSTOM_LANG_KEY] = JSON.parse(JSON.stringify(customLanguages));
        area.set(data, function() {});
      } catch (e) { /* ignore */ }
    }
  }

  function readCurrentLangSync() {
    if (currentLang) { return currentLang; }
    var v = localGet(STORAGE_KEY);
    if (v && BUILTIN_LANGUAGES[v]) { currentLang = v; return v; }
    if (v && customLanguages[v]) { currentLang = v; return v; }
    // Default interface language is English. Earlier builds auto-detected the
    // browser locale (fa/ru), which made the default follow the OS instead of
    // the product default; the user can still pick any language explicitly.
    currentLang = 'en';
    return currentLang;
  }

  function hashCode(str) {
    var h = 0;
    for (var i = 0; i < str.length; i++) {
      h = ((h << 5) - h + str.charCodeAt(i)) | 0;
    }
    return (h >>> 0).toString(36);
  }

  function langCodeFromName(name) {
    var ascii = String(name || '').toLowerCase().replace(/[^a-z0-9]+/gi, '_').replace(/^_+|_+$/g, '');
    if (ascii && ascii.length >= 2) { return 'custom_' + ascii; }
    // non-Latin names (e.g. فارسی, ترکی, русский): keep readable
    var encoded = encodeURIComponent(String(name || '').toLowerCase()).replace(/%[0-9a-f]{2}/gi, '').replace(/[^a-z0-9]+/gi, '_').replace(/^_+|_+$/g, '');
    if (encoded && encoded.length >= 2) { return 'custom_' + encoded; }
    return 'custom_' + hashCode(String(name || ''));
  }

  // ------------------------------------------------------------------
  // getMessage override (chrome.i18n compatible)
  // ------------------------------------------------------------------

  function substitute(message, substitutions) {
    if (!message || !substitutions || !substitutions.length) { return message || ''; }
    return String(message).replace(/\$(\d+)/g, function(m, n) {
      var idx = parseInt(n, 10) - 1;
      return (idx >= 0 && idx < substitutions.length) ? substitutions[idx] : m;
    });
  }

  function getMessage(key, substitutions) {
    var lang, entry, msg, name, content, original;
    lang = readCurrentLangSync();
    loadCustomLanguagesSync();
    entry = null;
    if (BUILTIN_LANGUAGES[lang]) {
      var dict = loadLocaleSync(lang);
      if (dict) { entry = dict[key]; }
    } else if (customLanguages[lang]) {
      entry = customLanguages[lang].messages[key];
    }
    if (!entry) {
      // fallback: English
      var enDict = loadLocaleSync('en');
      if (enDict) { entry = enDict[key]; }
    }
    if (!entry) {
      // ultimate fallback: original chrome.i18n
      if (originalGetMessage) {
        try {
          original = originalGetMessage.call(chrome.i18n, key, substitutions);
          if (original) { return original; }
        } catch (e) { /* ignore */ }
      }
      return '';
    }
    msg = entry.message || '';
    if (entry.placeholders) {
      for (name in entry.placeholders) {
        if (!Object.prototype.hasOwnProperty.call(entry.placeholders, name)) { continue; }
        content = entry.placeholders[name].content || '';
        if (substitutions) { content = substitute(content, substitutions); }
        msg = String(msg).split('$' + name + '$').join(content);
      }
    }
    return substitute(msg, substitutions);
  }

  // ------------------------------------------------------------------
  // public API
  // ------------------------------------------------------------------

  function getAvailableLanguages() {
    loadCustomLanguagesSync();
    var all = {};
    for (var code in BUILTIN_LANGUAGES) {
      if (Object.prototype.hasOwnProperty.call(BUILTIN_LANGUAGES, code)) {
        all[code] = BUILTIN_LANGUAGES[code];
      }
    }
    for (var c in customLanguages) {
      if (Object.prototype.hasOwnProperty.call(customLanguages, c)) {
        all[c] = { name: customLanguages[c].name, nativeName: customLanguages[c].name };
      }
    }
    return all;
  }

  function getCurrentLanguage() {
    return readCurrentLangSync();
  }

  function setCurrentLanguage(code) {
    currentLang = code;
    localSet(STORAGE_KEY, code);
    var area = getStorageArea();
    if (area) {
      try {
        var data = {};
        data[STORAGE_KEY] = code;
        area.set(data, function() {});
      } catch (e) { /* ignore */ }
    }
    return Promise.resolve(code);
  }

  /**
   * Download a language template file:
   *
   *   Language = English
   *
   *   # English: <original text>
   *   some_key =
   *
   * The user translates the values, then uploads the file to add a new
   * language. The language name is taken from the "Language =" line.
   */
  function downloadLanguageFile(langCode) {
    langCode = langCode || readCurrentLangSync();
    var name = 'English';
    if (BUILTIN_LANGUAGES[langCode]) { name = BUILTIN_LANGUAGES[langCode].name; }
    else if (customLanguages[langCode]) { name = customLanguages[langCode].name; }

    var enDict = loadLocaleSync('en') || {};
    // if a non-English builtin/custom language is selected, prefer its
    // translations as the starting point (users can edit the existing one)
    var baseDict = null;
    if (langCode !== 'en') {
      if (BUILTIN_LANGUAGES[langCode]) { baseDict = loadLocaleSync(langCode); }
      else if (customLanguages[langCode]) { baseDict = customLanguages[langCode].messages; }
    }
    baseDict = baseDict || {};

    // Export the UNION of every known dictionary so no key is ever left
    // out of the manual-translation template: keys that exist only in fa/ru
    // (or in a previously uploaded custom language) are included too.
    var allKeys = Object.keys(enDict);
    Object.keys(BUILTIN_LANGUAGES).forEach(function(code) {
      var d = loadLocaleSync(code);
      if (d) {
        Object.keys(d).forEach(function(k) {
          if (allKeys.indexOf(k) < 0) { allKeys.push(k); }
        });
      }
    });
    loadCustomLanguagesSync();
    Object.keys(customLanguages).forEach(function(code) {
      var msgs = customLanguages[code].messages || {};
      Object.keys(msgs).forEach(function(k) {
        if (allKeys.indexOf(k) < 0) { allKeys.push(k); }
      });
    });

    var lines = [];
    lines.push('Language = ' + name);
    lines.push('');
    lines.push('# ZeroOmega language file');
    lines.push('# Translate the text after "=" for each key, then upload this file.');
    lines.push('# The language name comes from the "Language =" line.');
    lines.push('');
    allKeys.sort().forEach(function(key) {
      var enText = (enDict[key] && enDict[key].message) || '';
      var baseText = (baseDict[key] && baseDict[key].message) || '';
      lines.push('# ' + key + (enText ? '  (en: ' + enText.replace(/\n/g, '\\n') + ')' : ''));
      if (baseText && baseText !== enText) {
        lines.push(key + ' = ' + baseText.replace(/\n/g, '\\n'));
      } else {
        lines.push(key + ' =');
      }
    });

    var blob = new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' });
    var filename = 'ZeroOmega_Language_' + langCode + '.txt';
    if (typeof saveAs === 'function') {
      saveAs(blob, filename);
    } else {
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(function() { URL.revokeObjectURL(url); }, 1000);
    }
    return Promise.resolve(filename);
  }

  /**
   * Parse and install a language file. Returns a promise resolving to
   * { code, name } of the new language.
   */
  function uploadLanguageFile(file) {
    return new Promise(function(resolve, reject) {
      var reader = new FileReader();
      reader.onload = function(e) {
        try {
          var text = String(e.target.result || '');
          var lines = text.split(/\r?\n/);
          var langName = null;
          var messages = {};
          var line, eq, key, value;

          for (var i = 0; i < lines.length; i++) {
            line = lines[i].trim();
            if (!line || line.charAt(0) === '#') { continue; }
            eq = line.indexOf('=');
            if (eq < 0) { continue; }
            key = line.substring(0, eq).trim();
            value = line.substring(eq + 1).trim();
            if (!key) { continue; }
            if (key.toLowerCase() === 'language') {
              langName = value || 'Custom';
              continue;
            }
            if (value) {
              messages[key] = { message: value.replace(/\\n/g, '\n') };
            }
          }

          if (!langName) {
            reject(new Error('No "Language = <name>" line found in the file.'));
            return;
          }
          if (!Object.keys(messages).length) {
            reject(new Error('No translated keys found in the file.'));
            return;
          }

          var code = langCodeFromName(langName);
          loadCustomLanguagesSync();
          customLanguages[code] = { name: langName, messages: messages };
          persistCustomLanguages();
          // refresh the messages mirror so a later sync read works
          localSet(CUSTOM_LOCAL_KEY + code, JSON.stringify(messages));

          // install a placeholder so the language appears immediately
          // (no need to reload for the dropdown; reload needed for UI text)
          resolve({ code: code, name: langName, count: Object.keys(messages).length });
        } catch (err) {
          reject(err);
        }
      };
      reader.onerror = function() {
        reject(new Error('Could not read the file.'));
      };
      reader.readAsText(file);
    });
  }

  /**
   * Wrap a translated string in an RTL isolate (U+2067 RLI / U+2069 PDI)
   * when it contains right-to-left characters. This fixes the visual
   * ordering of mixed Persian/English text inside an LTR layout WITHOUT
   * making the interface right-aligned (page direction stays ltr).
   */
  function wrapBidi(text) {
    if (!text || typeof text !== 'string') { return text || ''; }
    if (text.charCodeAt(0) === 0x2067) { return text; } // already wrapped
    var hasRtl = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/.test(text);
    if (!hasRtl) { return text; }
    return '\u2067' + text + '\u2069';
  }

  function getTranslations(langCode) {
    if (BUILTIN_LANGUAGES[langCode]) {
      var d = loadLocaleSync(langCode);
      return d ? JSON.parse(JSON.stringify(d)) : {};
    }
    loadCustomLanguagesSync();
    return customLanguages[langCode] ? JSON.parse(JSON.stringify(customLanguages[langCode].messages)) : {};
  }

  function init() {
    // drop legacy unversioned locale mirrors from older builds so the
    // updated dictionaries are always fetched fresh on upgrade
    try {
      var legacyKeys = [];
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (k && k.indexOf(LOCALE_CACHE_KEY) === 0) { legacyKeys.push(k); }
      }
      legacyKeys.forEach(function(k) {
        try {
          var v = JSON.parse(localStorage.getItem(k));
          if (!v || v.__v !== LOCALE_CACHE_VERSION) { localStorage.removeItem(k); }
        } catch (e) { localStorage.removeItem(k); }
      });
    } catch (e) { /* ignore */ }

    // preload builtin locales in the background (async)
    var preloads = ['en', 'fa', 'ru'].map(function(lang) { return preloadLocale(lang); });
    var readyPromise = Promise.all(preloads).then(function() { return true; });

    // restore current language from storage.local (async, for the
    // background/service-worker context where localStorage is unavailable)
    var area = getStorageArea();
    if (area) {
      try {
        area.get([STORAGE_KEY, CUSTOM_LANG_KEY], function(result) {
          if (result && result[STORAGE_KEY]) { currentLang = result[STORAGE_KEY]; }
          if (result && result[CUSTOM_LANG_KEY]) {
            try { customLanguages = result[CUSTOM_LANG_KEY] || {}; } catch (e) { /* ignore */ }
          }
        });
      } catch (e) { /* ignore */ }
    }

    // NOTE: the chrome.i18n.getMessage override is applied synchronously
    // at the bottom of this file (before any binding happens). Nothing
    // needed here.

    // Also expose a global helper for pages that bind getMessage early
    // (omega_target_web.js binds chrome.i18n.getMessage at load time, so
    // the override above is enough; this is a safety net).
    try {
      globalThis.ZeroOmegaLanguage = {
        getAvailableLanguages: getAvailableLanguages,
        getCurrentLanguage: getCurrentLanguage,
        setCurrentLanguage: setCurrentLanguage,
        downloadLanguageFile: downloadLanguageFile,
        uploadLanguageFile: uploadLanguageFile,
        getTranslations: getTranslations,
        getMessage: getMessage,
        wrapBidi: wrapBidi,
        ready: readyPromise,
        BUILTIN_LANGUAGES: BUILTIN_LANGUAGES
      };
    } catch (e) { /* ignore */ }
  }

  if (typeof document !== 'undefined' && document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function() { init(); });
  } else {
    init();
  }

  // IMPORTANT: the chrome.i18n.getMessage override must happen
  // synchronously, before any other script in the page binds it
  // (omega_target_web.js / omega_target_popup.js do
  // `chrome.i18n.getMessage.bind(chrome.i18n)` at load time).
  if (chrome && chrome.i18n && typeof chrome.i18n.getMessage === 'function') {
    originalGetMessage = chrome.i18n.getMessage;
    try {
      chrome.i18n.getMessage = getMessage;
    } catch (e) {
      // blocked in some strict contexts; rely on the wrapper
    }
  }
})();
