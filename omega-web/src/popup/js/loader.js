window.OmegaPopup = {};
(function() {
  // Stale-document guard: Firefox REUSES the popup document across opens, so
  // an updated addon's new code would NOT run in a reused document (the old
  // script context keeps running — this caused "nothing I change seems to
  // apply until I close & reopen Firefox"). Stamp the build into
  // sessionStorage; if a marker from an OLDER build is present, this document
  // is stale — reload once to run the current code.
  var OM_BUILD = '3.6.28';
  try {
    var prev = sessionStorage.getItem('om-build');
    if (prev && prev !== OM_BUILD) {
      sessionStorage.setItem('om-build', OM_BUILD);
      location.reload();
      return;
    }
    sessionStorage.setItem('om-build', OM_BUILD);
  } catch (e) {}
  // Staged loading: $script pulls the stages in order and fires the ready gates that
  // index.js/profiles.js/nav.js/hero.js wait on. Loading them as static <script defer>
  // tags instead leaves those $script.ready gates hanging, so the profile list renders
  // its static skeleton and never fills in.
  $script(['js/index.js', 'js/profiles.js', 'js/keyboard.js'], 'om-main');
  $script(['js/i18n.js']);
  $script('../js/omega_target_popup.js', 'om-target', function() {
  $script('js/style.js', 'om-style')

  // The last domain we put in the boxes, so a fast poll can detect when the
  // domain CHANGES (e.g. the moment the user navigates to a new site).
  var shownDomain = '';

  function tabUrl(tab) {
    return (tab && (tab.pendingUrl || tab.url)) || '';
  }

  // Show a domain in the rule box (updates pageInfo too). Only re-renders when
  // the domain actually changes.
  function showDomain(domain, url) {
    if (!domain || domain === shownDomain) return false;
    shownDomain = domain;
    var prev = window.OmegaPopup.pageInfo;
    window.OmegaPopup.pageInfo = {
      domain: domain,
      url: url || (prev ? prev.url : ''),
      errorCount: prev ? prev.errorCount : 0,
      tempRuleProfileName: prev ? prev.tempRuleProfileName : null
    };
    document.querySelectorAll('.om-page-domain').forEach(function(el) {
      el.textContent = domain;
    });
    return true;
  }

  // Extract the domain from a tab URL. pendingUrl is set the moment a
  // navigation starts (Enter pressed, page still loading); url is the
  // committed address. When the domain differs from what is shown, update it.
  function applyDomainFromUrl(url) {
    if (!url || (url.indexOf('http:') !== 0 && url.indexOf('https:') !== 0)) return false;
    var d = null;
    try { d = new URL(url).hostname; } catch (_e) { return false; }
    if (!d) return false;
    return showDomain(d, url);
  }

  // Query the active tab supporting both promise-based (browser) and
  // callback-based (chrome legacy) APIs.
  function queryActiveTab(cb) {
    var done = false;
    function finish(tab) { if (!done) { done = true; cb(tab || null); } }
    try {
      var p = chrome.tabs.query({ active: true, lastFocusedWindow: true });
      if (p && typeof p.then === 'function') {
        p.then(function(tabs) { finish(tabs && tabs[0]); }).catch(function() { finish(null); });
      } else {
        chrome.tabs.query({ active: true, lastFocusedWindow: true }, function(tabs) {
          finish(tabs && tabs[0]);
        });
      }
    } catch (e) { finish(null); }
  }

  // Fast poll: show the active tab's domain right away and keep updating it
  // for a short while whenever the tab navigates (old -> new domain), which
  // is not committed instantly in Firefox.
  var domainPollTimer = null;
  var domainPollCount = 0;
  function detectDomainOnce() {
    // 1) Fast initial fill from the tab directly (pendingUrl/url) until the
    //    background reports (so the box is never empty while waiting).
    //    showDomain() dedupes, so it is safe to check on every tick — this
    //    also catches a NEW navigation while the popup stays open.
    queryActiveTab(function(tab) {
      if (!tab) return;
      if (!window.OmegaPopup.activeTab) window.OmegaPopup.activeTab = tab;
      applyDomainFromUrl(tabUrl(tab));
    });
    // 2) Authoritative: the background resolves the current/in-flight URL
    //    from its navigation cache (including webNavigation commit), reliable
    //    even while the page is still loading.
    if (typeof OmegaTargetPopup.getActivePageInfo === 'function') {
      OmegaTargetPopup.getActivePageInfo(function(err, info) {
        if (info && info.domain) {
          showDomain(info.domain, info.url);
          // Once the authoritative background has reported a domain, stop the
          // fast poll. Keeping it at 250ms for ~30s meant constant tab/domain
          // lookups, so the domain box seemed to be forever re-detecting the
          // domain and jittered. Later navigation is still covered by
          // chrome.tabs.onUpdated (init) and the low-frequency 2s
          // domainPollTimer in profiles.js.
          try { if (domainPollTimer) { clearInterval(domainPollTimer); domainPollTimer = null; domainPollCount = 0; } } catch (e) {}
        }
      });
    }
  }
  function startDomainPoll() {
    detectDomainOnce(); // show immediately
    if (domainPollTimer) return;
    domainPollCount = 0;
    domainPollTimer = setInterval(function() {
      detectDomainOnce();
      domainPollCount++;
      // keep polling for 30s: covers "open popup, then type+Enter" and slow
      // navigations where the background/onCommitted update is delayed
      if (domainPollCount >= 120) {
        clearInterval(domainPollTimer);
        domainPollTimer = null;
      }
    }, 250);
  }

  function init(){
    queryActiveTab(function(tab) {
      if (tab) {
        window.OmegaPopup.activeTab = tab;
        var reqinfoEl = document.getElementById('js-reqinfo');
        var addruleEl = document.getElementById('js-addrule');
        if (reqinfoEl) reqinfoEl.setAttribute('href', '../popup.html?activeTabId=' + tab.id + '#!requestInfo');
        if (addruleEl) addruleEl.setAttribute('href', '../popup.html?activeTabId=' + tab.id + '#!addRule');
      }
    })
    // Instant domain: poll the active tab (pendingUrl/url) so the domain shows
    // as soon as the navigation starts, before the page finishes loading.
    startDomainPoll();
    // Live updates while the popup is open (redirects, quick navigations).
    if (chrome.tabs && chrome.tabs.onUpdated) {
      chrome.tabs.onUpdated.addListener(function(tabId, changeInfo) {
        var at = window.OmegaPopup && window.OmegaPopup.activeTab;
        if (!at || tabId !== at.id) return;
        var url = changeInfo.url || (changeInfo.status ? (at.pendingUrl || at.url) : '');
        if (url) applyDomainFromUrl(url);
      });
    }
    OmegaTargetPopup.getActivePageInfo(function(err, info) {
      // Keep the fast-detected domain if the background info is not ready
      // (e.g. while the page is still loading).
      if (info && info.domain) {
        window.OmegaPopup.pageInfo = info;
        if (info.domain !== shownDomain) {
          shownDomain = info.domain;
          document.querySelectorAll('.om-page-domain').forEach(function(el) {
            el.textContent = info.domain;
          });
        }
      }
      $script.done('om-page-info');
    });
    // The background page is usually asleep when the popup opens, and answering this
    // costs real time (measured: ~290 ms of waiting in Firefox between the scripts
    // finishing and the state arriving). A snapshot of the last known state is kept in
    // storage.local - which the popup can read without waking the background - so the
    // list and the hero paint immediately; the authoritative answer replaces it later.
    var stateFields = [
      'availableProfiles',
      'currentProfileName',
      'validResultProfiles',
      'isSystemProfile',
      'currentProfileCanAddRule',
      'proxyNotControllable',
      'externalProfile',
      'showExternalProfile',
      'customCss',
      'popupKeepOpen',
      '-popupKeepOpen',
    ];
    // NOT a leading-dash key: those are option names the background enumerates.
    var cacheKey = 'zeroOmega.popupStateCache';
    var noticeKey = 'zeroOmega.restrictedSitesNoticeDismissed';
    var cachedState = null;
    try {
      chrome.storage.local.get([cacheKey, noticeKey], function(result) {
        window.OmegaPopup.restrictedNoticeDismissed = !!(result && result[noticeKey]);
        // the notice may already be painted with the guess made before storage answered
        try { showPermissionNotice(); } catch (e) {}
        var c = result && result[cacheKey];
        // late arrival or no snapshot: the live answer wins, nothing to do
        if (!c || window.OmegaPopup.state) return;
        cachedState = c;
        window.OmegaPopup.state = c;
        $script.done('om-state');
      });
    } catch (e) {}
    OmegaTargetPopup.getState(stateFields, function(err, state) {
      var hadSnapshot = !!cachedState;
      window.OmegaPopup.state = state;
      $script.done('om-state');
      try {
        var payload = {};
        payload[cacheKey] = state;
        chrome.storage.local.set(payload);
      } catch (e) {}
      if (hadSnapshot && JSON.stringify(cachedState) !== JSON.stringify(state)) {
        // the snapshot was stale: repaint the parts that depend on the state
        try { if (typeof OmegaPopup.refreshPopupData === 'function') OmegaPopup.refreshPopupData(); } catch (e) {}
      }
    });
  }
  // Only Firefox routes requests through proxy.onRequest, so only there is site access a
  // hard requirement; Chromium controls the proxy through chrome.proxy.settings instead.
  // Either way the two permission toggles are worth reporting.
  const permissionValue = {origins: ["<all_urls>"]}
  var extensionApi = (typeof browser !== 'undefined' && browser.extension) ? browser.extension
    : (chrome.extension || null);
  var permissionsApi = (typeof browser !== 'undefined' && browser.permissions) ? browser.permissions
    : (chrome.permissions || null);
  var asPromise = function (v) { return (v && typeof v.then === 'function') ? v : Promise.resolve(v === undefined ? true : v); };
  var siteRequired = !!(globalThis.browser && browser.proxy && browser.proxy.onRequest);
  Promise.all([
    permissionsApi ? asPromise(permissionsApi.contains(permissionValue)).catch(()=>true) : Promise.resolve(true),
    (extensionApi && extensionApi.isAllowedIncognitoAccess)
      ? asPromise(extensionApi.isAllowedIncognitoAccess()).catch(()=>true)
      : Promise.resolve(true),
  ])
  .then(function (result) {
    window.OmegaPopup.permissions = {
      site: !!result[0],
      incognito: !!result[1],
      siteRequired: siteRequired,
    };
    showPermissionNotice();
    if (siteRequired && !result[0]) {
      location.href = 'grant_permissions.html';
    } else {
      init();
    }
  });
  // The two settings most people never look at, surfaced where they matter:
  // "Run in Private Windows" (functional, detectable) and, in Firefox only,
  // "Run on sites with restrictions" (not queryable through any WebExtension API -
  // Firefox keeps it as an internal per-addon flag - so it is a hint, not a check).
  function isFirefox() {
    try { return typeof browser !== 'undefined' && !!browser.runtime.getBrowserInfo; } catch (e) { return false; }
  }
  function showPermissionNotice() {
    var el = document.getElementById('js-perm-notice');
    if (!el) { return; }
    var perms = window.OmegaPopup.permissions || {};
    var msg = function (key) { try { return OmegaTargetPopup.getMessage(key) || ''; } catch (e) { return ''; } };
    var items = [];
    var hiddenIncognito = false;
    try { hiddenIncognito = sessionStorage.getItem('zeroOmega.permNoticeHidden') === '1'; } catch (e) {}
    if (perms.incognito === false && !hiddenIncognito) {
      var text = msg('popup_permIncognito');
      if (text) { items.push(text); }
    }
    if (isFirefox() && !window.OmegaPopup.restrictedNoticeDismissed) {
      var restricted = msg('popup_permRestricted');
      if (restricted) { items.push(restricted); }
    }
    if (!items.length) { return; }
    var titleEl = document.getElementById('js-perm-title');
    var textEl = document.getElementById('js-perm-text');
    var actionEl = document.getElementById('js-perm-action');
    if (titleEl) { titleEl.textContent = msg('popup_permTitle') || ''; }
    if (textEl) {
      textEl.textContent = '';
      items.forEach(function (t, i) {
        if (i) { textEl.appendChild(document.createElement('br')); }
        textEl.appendChild(document.createTextNode(t));
      });
    }
    if (actionEl) {
      actionEl.textContent = msg('popup_permOpen') || '';
      actionEl.onclick = function () { location.href = 'grant_permissions.html'; };
    }
    var closeEl = document.getElementById('js-perm-close');
    if (closeEl) {
      closeEl.onclick = function () {
        el.classList.add('om-hidden');
        if (perms.incognito === false) {
          try { sessionStorage.setItem('zeroOmega.permNoticeHidden', '1'); } catch (e) {}
        } else {
          var payload = {};
          payload['zeroOmega.restrictedSitesNoticeDismissed'] = true;
          try { chrome.storage.local.set(payload); } catch (e) {}
          window.OmegaPopup.restrictedNoticeDismissed = true;
        }
      };
    }
    el.classList.remove('om-hidden');
  }
});
})();
