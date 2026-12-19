(function() {

  // Failure-only on-screen diagnostic (auto-hides). Shows a short readable line
  // when the temp-rule dropdown cannot open — no numbers, no permanent overlay.
  var _omDiagTimer = null;
  function omDiag(msg) {
    try {
      var el = document.getElementById('om-diag');
      if (!el) {
        el = document.createElement('div');
        el.id = 'om-diag';
        el.style.cssText = 'position:fixed;left:50%;transform:translateX(-50%);top:4px;z-index:99999;font:12px/1.4 system-ui,sans-serif;color:#fff;background:rgba(190,30,30,.92);border-radius:6px;padding:4px 10px;pointer-events:none;white-space:nowrap;max-width:92vw;overflow:hidden;text-overflow:ellipsis;';
        document.body.appendChild(el);
      }
      el.textContent = msg;
      clearTimeout(_omDiagTimer);
      _omDiagTimer = setTimeout(function() { el.textContent = ''; }, 3500);
    } catch (e) { /* diagnostics must never break the popup */ }
  }

  /* Popup Theme settings are applied by popup/js/style.js (single applier:
     fontFamily, fontSize, scale/zoom, popupIconSize). Do NOT duplicate them
     here — two appliers with different defaults (36 vs 24) broke Reset. */

  var profileTemplate = document.getElementById('js-profile-tpl')
    .cloneNode(true);
  profileTemplate.removeAttribute('id');

  var iconForProfileType = {
    'DirectProfile': 'glyphicon-transfer',
    'SystemProfile': 'glyphicon-off',
    'AutoDetectProfile': 'glyphicon-file',
    'FixedProfile': 'glyphicon-globe',
    'PacProfile': 'glyphicon-file',
    'VirtualProfile': 'glyphicon-question-sign',
    'RuleListProfile': 'glyphicon-list',
    'SwitchProfile': 'glyphicon-retweet',
  };
  var orderForType = {
    'FixedProfile': -2000,
    'PacProfile': -1000,
    'VirtualProfile': 1000,
    'SwitchProfile': 2000,
    'RuleListProfile': 3000,
  };

  // SVG icon for custom profile rows — NO background box, just the glyph, so it
  // renders as large as possible. stroke="currentColor" keeps it colored by the
  // SAME `svg.style.color = profile.color` path as the original glyphicon.
  var PROFILE_ICON_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="2" width="20" height="8" rx="2"/><rect x="2" y="14" width="20" height="8" rx="2"/><line x1="6" y1="6" x2="6.01" y2="6"/><line x1="6" y1="18" x2="6.01" y2="18"/></svg>';

  // System (SystemProxy) profile icon — crisp BLUE monitor SVG (same rendition as
  // the options sidebar), replaces the low-res glyphicon-off in the popup UI too.
  var SYSTEM_PROFILE_ICON_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="#4269e8" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="2.5" y="3.5" width="19" height="13" rx="2"/><path d="M8.5 20.5h7"/><path d="M12 16.5v4"/><path d="M7 9.5h10" opacity=".35"/></svg>';

  // Auto-switch (SwitchProfile) icon — same two-way cycle arrows as the options
  // sidebar, coloured through `color` like the other profile icons.
  var SWITCH_PROFILE_ICON_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m17 3 4 4-4 4"/><path d="M3 12v-1a4 4 0 0 1 4-4h14"/><path d="m7 21-4-4 4-4"/><path d="M21 12v1a4 4 0 0 1-4 4H3"/></svg>';

  /* ═══ Custom profile icons (from chrome.storage.local) ═══ */
  var customIcons = null;
  var customIconsPending = true;
  chrome.storage.local.get('customProfileIcons', function(result) {
    customIcons = result.customProfileIcons || {};
    customIconsPending = false;
    applyCustomIcons();
  });

  /* ═══ User-defined profile order (priority). Null until loaded. ═══ */
  var profileOrder = null;
  var renderedList = [];
  // Two DISTINCT order sources (fixes Reset button dying after a UI drag):
  //  - "-profileOrder"     = the order saved in the OPTIONS/settings page.
  //  - "popupProfileOrder" = the order set by press-and-hold DRAG in the popup.
  // The drag must NOT overwrite "-profileOrder", or the Reset button (which is
  // supposed to restore the SETTINGS order) would only ever re-apply the popup's
  // own drag order and would appear to stop working. On open we prefer the most
  // recent popup drag order; an options Apply re-syncs us via storage.onChanged;
  // Reset reads "-profileOrder" (settings) and mirrors it into both keys.
  chrome.storage.local.get(['-profileOrder', 'popupProfileOrder'], function(result) {
    var order = (result && result.popupProfileOrder && result.popupProfileOrder.length)
      ? result.popupProfileOrder
      : ((result && result['-profileOrder'] && result['-profileOrder'].length) ? result['-profileOrder'] : []);
    profileOrder = order.slice ? order.slice() : [];
    reorderRenderedProfiles();
  });

  // Live sync: when the options page applies a new profile order, the popup
  // must reflect it immediately — no popup reopen, no options reload.
  chrome.storage.onChanged.addListener(function(changes, area) {
    if (area !== 'local') return;
    if (changes['-profileOrder']) {
      // Options page applied a new order: it is authoritative. Reflect it and
      // mirror it into "popupProfileOrder" so the same order survives a reopen.
      var arr = (changes['-profileOrder'].newValue || []);
      arr = arr.slice ? arr.slice() : [];
      profileOrder = arr;
      reorderRenderedProfiles();
      rebuildDropdowns();
      chrome.storage.local.get('popupProfileOrder', function(r) {
        var cur = (r && r.popupProfileOrder) || [];
        if (JSON.stringify(arr) !== JSON.stringify(cur)) {
          chrome.storage.local.set({ popupProfileOrder: arr });
        }
      });
      return;
    }
    if (changes.popupProfileOrder) {
      var next = changes.popupProfileOrder.newValue;
      if (next === null || next === undefined) return;
      profileOrder = (next && next.length) ? next.slice() : [];
      reorderRenderedProfiles();
      rebuildDropdowns();
    }
  });

  // On popup focus/visibility (Firefox reuses the document), force a fresh read
  // from storage so the dropdown always reflects the latest order choice.
  function refreshProfileOrderFromStorage() {
    chrome.storage.local.get(['-profileOrder', 'popupProfileOrder'], function(result) {
      var order = (result && result.popupProfileOrder && result.popupProfileOrder.length)
        ? result.popupProfileOrder
        : ((result && result['-profileOrder'] && result['-profileOrder'].length) ? result['-profileOrder'] : []);
      order = order.slice ? order.slice() : [];
      if (JSON.stringify(order) !== JSON.stringify(profileOrder)) {
        profileOrder = order;
        reorderRenderedProfiles();
        rebuildDropdowns();
      }
    });
  }
  // Firefox REUSES the popup document across open/close, so loader.init() (and
  // the scripts' one-shot $script.ready init) does NOT re-run — the previously
  // fetched OmegaPopup.state / pageInfo can be stale on the next open. Re-sync
  // the data (profile state, valid profiles, domain, buttons, order) whenever
  // the popup is shown or regains focus, so no manual close/reopen is needed.
  // Guard: skip until the popup has initialized at least once (first render is
  // handled by init()/om-state; OmegaPopup.state is only set after that).
  function onPopupReopen() {
    if (!window.OmegaPopup || !OmegaPopup.state) return; // not initialized yet
    refreshProfileOrderFromStorage();
    refreshPopupData();
    // Rebuild the eagerly-built temp-rule dropdown from the fresh state so a
    // reused popup never lists stale/old profiles.
    var tr = document.querySelector('.om-nav-temprule');
    if (tr && tr.classList.contains('om-dropdown-loaded') && !tr.classList.contains('om-open')) {
      var dd = tr.querySelector('.om-dropdown');
      if (dd) dd.remove();
      tr.classList.remove('om-dropdown-loaded');
      ensureDropdownBuilt(tr, createTempRuleDropdown);
    }
  }
  window.addEventListener('focus', onPopupReopen);
  document.addEventListener('visibilitychange', function() {
    if (!document.hidden) onPopupReopen();
  });

  // Exposed at load time so it is always available, independent of whether
  // the page-info ready callback reaches the dropdowns setup.
  OmegaPopup.refreshActiveProfile = refreshActiveProfile;
  OmegaPopup.refreshPopupData = refreshPopupData;
  OmegaPopup.setProfileOrder = setProfileOrder;
  OmegaPopup.setPopupOrder = setPopupOrder;
  // MUST be assigned at load (not lazily in the 2s domain poll): index.js's
  // click handler falls back to a broken CSS-only open when this is missing.
  OmegaPopup.showTempRuleDropdown = showTempRuleDropdown;
  // Assigned BEFORE the IIFE's early `return;` below - anything exported after
  // that return never runs.
  OmegaPopup.repaintMenuForState = repaintMenuForState;

  $script.ready('om-state', updateMenuByState);
  $script.ready('om-page-info', updateMenuByPageInfo);
  $script.ready(['om-state', 'om-page-info'], updateMenuByStateAndPageInfo);

  var domainPollTimer = setInterval(function() {
    if (!OmegaPopup.activeTab) return;
    OmegaTargetPopup.getActivePageInfo(function(err, info) {
      if (!info || !info.domain) return;
      var old = OmegaPopup.pageInfo;
      if (!old || old.domain !== info.domain || old.errorCount !== info.errorCount ||
          old.tempRuleProfileName !== info.tempRuleProfileName) {
        OmegaPopup.pageInfo = info;
        document.querySelectorAll('.om-page-domain').forEach(function(el) {
          el.textContent = info.domain;
        });
        updateDomainRemoveBtn(info);
        updateReqinfoBadge(info);
        OmegaPopup.showTempRuleDropdown = showTempRuleDropdown;
        $script.done('om-dropdowns');
      }
    });
  }, 2000);

  // Domain watchdog: no matter what clears the domain text (e.g. the active
  // tab reloading when a profile is applied with "keep popup open"), restore
  // it within 500ms from the cached pageInfo or the active tab URL.
  function applyDomainText(domain) {
    if (!domain) return;
    document.querySelectorAll('.om-page-domain').forEach(function(el) {
      el.textContent = domain;
    });
  }
  var domainWatchdog = setInterval(function() {
    var els = document.querySelectorAll('.om-page-domain');
    var missing = false;
    for (var i = 0; i < els.length; i++) {
      if (!els[i].textContent) { missing = true; break; }
    }
    if (!missing) return;
    if (OmegaPopup.pageInfo && OmegaPopup.pageInfo.domain) {
      applyDomainText(OmegaPopup.pageInfo.domain);
      return;
    }
    var tab = OmegaPopup.activeTab;
    var url = tab && (tab.pendingUrl || tab.url || '');
    try {
      if (url && (url.indexOf('http:') === 0 || url.indexOf('https:') === 0)) {
        var domain = new URL(url).hostname;
        if (domain) {
          applyDomainText(domain);
          if (!(OmegaPopup.pageInfo && OmegaPopup.pageInfo.domain)) {
            OmegaPopup.pageInfo = { domain: domain, url: url };
          }
          return;
        }
      }
    } catch (e) {}
    // Last resort: fetch fresh page info from the background.
    OmegaTargetPopup.getActivePageInfo(function(err, info) {
      if (info && info.domain) {
        OmegaPopup.pageInfo = info;
        applyDomainText(info.domain);
        updateDomainRemoveBtn(info);
        updateReqinfoBadge(info);
      }
    });
  }, 500);

  window.addEventListener('unload', function() {
    clearInterval(domainPollTimer);
    clearInterval(domainWatchdog);
  });

  return;

  function updateDomainRemoveBtn(info) {
    var x = document.getElementById('js-remove-domain-rule');
    if (!x) return;
    var hasRule = !!(info && info.tempRuleProfileName);
    x.classList.toggle('om-hidden', !hasRule);
    if (hasRule && OmegaTargetPopup && OmegaTargetPopup.getMessage) {
      x.title = OmegaTargetPopup.getMessage('popup_removeDomainRule');
    }
  }

  function updateReqinfoBadge(info) {
    var el = document.querySelector('.om-reqinfo');
    if (!el) return;
    if (info && info.errorCount > 0) {
      el.classList.remove('om-hidden');
      var badge = document.querySelector('.om-reqinfo-text');
      badge.textContent = info.errorCount > 999 ? '999+' : info.errorCount;
      badge.title = String(info.errorCount);
    } else {
      el.classList.add('om-hidden');
    }
  }

  function updateMenuByState() {
    var state = OmegaPopup.state;
    if (state.proxyNotControllable) {
      location.href = 'proxy_not_controllable.html';
      return;
    }
    addProfilesItems(state);
    $script.done('om-profile-items');
    updateOtherItems(state);
    // Eagerly build the temp-rule dropdown now that state is ready, so the
    // FIRST click on it opens instantly (no build work / empty-state race
    // waiting for a slow background state snapshot at click time).
    var tr = document.querySelector('.om-nav-temprule');
    if (tr && !tr.classList.contains('om-dropdown-loaded')) {
      ensureDropdownBuilt(tr, createTempRuleDropdown);
    }
  }

  // Repaint the list (and therefore the active row and the hero card, which
  // mirrors it) from a state that differs from the one already on screen.
  // The popup paints a storage snapshot first and the live background answer
  // may name another active profile (switched earlier, or the browser restarted
  // into the startup profile); without this the old profile stays highlighted.
  function repaintMenuForState(state) {
    if (!state) return;
    OmegaPopup.state = state;
    updateMenuByState();
  }
  function compareProfile(a, b) {
    var diff;
    diff = (orderForType[a.profileType] | 0) - (orderForType[b.profileType] | 0);
    if (diff !== 0) return diff;
    if (a.name === b.name) return 0;
    return a.name < b.name ? -1 : 1;
  }

  function escapeAttrName(s) {
    return String(s).replace(/["\\]/g, function(ch) {
      return ch === '"' ? '\\"' : '\\\\';
    });
  }

  function compareProfileForRender(a, b) {
    if (profileOrder && profileOrder.length) {
      var ai = profileOrder.indexOf(a.name);
      var bi = profileOrder.indexOf(b.name);
      if (ai >= 0 && bi >= 0) return ai - bi;
      if (ai >= 0) return -1;
      if (bi >= 0) return 1;
    }
    return compareProfile(a, b);
  }

  // Applies the loaded priority order to already-rendered DOM nodes. Runs
  // once storage returns (in case it loads after the first render).
  function reorderRenderedProfiles() {
    var end = document.getElementById('js-profiles-end');
    if (!end) return;
    var container = end.parentElement;
    if (!container || !renderedList.length) return;
    renderedList.slice().sort(compareProfileForRender).forEach(function(p) {
      var item = container.querySelector('.om-profile[data-profile-name="' + escapeAttrName(p.name) + '"]');
      if (item) container.insertBefore(item, end);
    });
  }

  // Called by popup/js/index.js when a press-and-hold drag ends, so the
  // current DOM order is persisted and used for any later render. Also used
  // to reset the popup order from the settings order. Writes the SAME
  // "-profileOrder" key the options page uses, so both UIs stay in sync.
  function setProfileOrder(names) {
    profileOrder = (names || []).slice();
    chrome.storage.local.set({
      '-profileOrder': profileOrder,
      popupProfileOrder: profileOrder
    });
    reorderRenderedProfiles();
    rebuildDropdowns();
  }

  // Press-and-hold drag in the popup UI. Persists to the popup's OWN order key
  // (popupProfileOrder) ONLY. It must NOT rewrite "-profileOrder" (the settings
  // order) or the Reset button could no longer restore the settings order.
  function setPopupOrder(names) {
    profileOrder = (names || []).slice();
    chrome.storage.local.set({ popupProfileOrder: profileOrder });
    reorderRenderedProfiles();
    rebuildDropdowns();
  }

  function updateMenuByPageInfo() {
    updateReqinfoBadge(OmegaPopup.pageInfo);
    updateDomainRemoveBtn(OmegaPopup.pageInfo);
  }

  function updateMenuByStateAndPageInfo() {
    var state = OmegaPopup.state;
    var info = OmegaPopup.pageInfo;
    if (state && state.showExternalProfile && state.externalProfile &&
        (!info || !info.errorCount)) {
      showMenuForExternalProfile(state);
    }
    if (!info || !info.url) return updateOtherItems(null);
    document.querySelectorAll('.om-page-domain').forEach(function(el) {
      el.textContent = info.domain;
    });
    OmegaPopup.showTempRuleDropdown = showTempRuleDropdown;
    $script.done('om-dropdowns');
  }

  function showMenuForExternalProfile(state) {
    var profile = state.externalProfile;
    profile.name = OmegaTargetPopup.getMessage('popup_externalProfile');
    var profileDisp = createMenuItemForProfile(profile);
    var link = profileDisp.querySelector('a');
    link.id = 'js-external';
    link.addEventListener('click', function() { location.href = '../popup.html#!external'; });
    if (state.currentProfileName === '') profileDisp.classList.add('om-effective');
    document.getElementById('js-profiles-end').parentElement.insertBefore(profileDisp, document.getElementById('js-profiles-end'));
  }

  // Keep the dropdown's blue halo in sync with the CURRENT temp-rule selection
  // on every open (the dropdown is built once and reused, so without this the
  // highlight could be stale if the rule was removed/changed elsewhere).
  function syncTempRuleActive(item) {
    var info = OmegaPopup.pageInfo;
    var sel = info && info.tempRuleProfileName;
    Array.prototype.forEach.call(item.querySelectorAll('.om-profile'), function(it) {
      it.classList.toggle('om-active', !!sel && it.dataset.profileName === sel);
    });
  }

  function showTempRuleDropdown() {
    var item = document.querySelector('.om-nav-temprule');
    if (!item) return;
    try {
      var wasOpen = item.classList.contains('om-open');
      // IMPORTANT: reuse the dropdown that updateMenuByState already built
      // eagerly when state was ready. Do NOT remove/rebuild it here — a rebuild
      // at click time depends on state being ready *right then* and can yield
      // the empty/“state not loaded” box. toggleDropdown only builds if the
      // eager build never ran; after a reorder, rebuildDropdowns keeps it fresh.
      toggleDropdown(item, createTempRuleDropdown);
      if (wasOpen) {
        // Second click: close it.
        item.classList.remove('om-open');
      } else {
        // First click: force open, align/fit to the visible space.
        item.classList.add('om-open');
        syncTempRuleActive(item);
        alignTempRuleArrow(item);
        fitTempRuleDropdown(item);
      }
      var btn = document.getElementById('js-temprule');
      if (btn) btn.focus();
    } catch (err) {
      omDiag('dropdown error: ' + (err && err.message ? err.message : err));
    }
  }

  // Returns true/false when the profile type is known, or null when the state
  // does not yet describe the current profile (so callers should not change
  // the current UI state).
  function canActiveProfileHaveRules(state) {
    if (!state || !state.currentProfileName || !state.availableProfiles) return null;
    var p = state.availableProfiles['+' + state.currentProfileName];
    if (!p) return null;
    // ZeroOmega: per-profile custom rules work for any non-virtual profile,
    // not only SwitchProfiles (which is what validResultProfiles reflects).
    return p.profileType !== 'VirtualProfile';
  }

  function updateOtherItems(state) {
    // Rule-selection dropdown: available for any non-virtual profile so a
    // per-site rule can be created from the popup for the active profile.
    var canRule = canActiveProfileHaveRules(state);
    // "+Add condition": only meaningful for a Switch (Auto switch) profile -
    // the only profile type that actually holds switch conditions. Decided
    // from the ACTIVE profile's type (reliable, loaded data) instead of
    // validResultProfiles, whose staleness broke the toggle in both directions.
    var hasState = state && !!state.currentProfileName;
    var activeP = state && state.availableProfiles &&
        state.availableProfiles['+' + state.currentProfileName];
    var canAddCondition = !!(activeP && activeP.profileType === 'SwitchProfile' &&
        state.currentProfileCanAddRule !== false);
    var addruleEl = document.querySelector('.om-nav-addrule');
    var tempruleEl = document.querySelector('.om-nav-temprule');
    // Skip the temp-rule toggle while the state is incomplete (fresh profile
    // data not yet landed), so the dropdown is never hidden by a stale state.
    if (canRule !== null && tempruleEl) tempruleEl.classList.toggle('om-hidden', !canRule);
    if (canRule === false) document.getElementById('js-temprule').href = '#';
    // "Add condition" toggles ONLY on a real state AND while no profile apply
    // is in flight (lastAppliedProfile is set until the background confirms).
    // The deterministic applyProfile toggle in index.js owns the button during
    // an apply; a stale refresh must never fight or override it.
    var applying = !!(window.OmegaPopup && OmegaPopup.lastAppliedProfile);
    if (hasState && !applying && addruleEl) {
      addruleEl.classList.toggle('om-hidden', !canAddCondition);
      if (!canAddCondition) document.getElementById('js-addrule').href = '#';
    }
  }

  var refreshStateKeys = [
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
  ];

  function refreshActiveProfile(profileName) {
    // The halo itself is moved synchronously by popup/js/index.js. This
    // refreshes the add-condition / temp-rule visibility with fresh state,
    // and preserves popupKeepOpen so the popup is never closed later.
    OmegaTargetPopup.getState(refreshStateKeys, function(err, state) {
      if (!state) return;
      if (OmegaPopup.state && OmegaPopup.state.popupKeepOpen) {
        state.popupKeepOpen = true;
      }
      OmegaPopup.state = state;
      if (typeof OmegaPopup.writeStateCache === 'function') OmegaPopup.writeStateCache(state);
      updateOtherItems(state);
    });
  }

  // Re-sync everything that depends on the active tab/state after an action
  // that keeps the popup open (profile switch, temp rule, remove domain rule):
  // the domain shown, the remove-domain button, the request badge, and the
  // add-condition / temp-rule visibility.
  function refreshPopupData() {
    OmegaTargetPopup.getActivePageInfo(function(err, info) {
      if (info && info.domain) {
        OmegaPopup.pageInfo = info;
      } else if (!(OmegaPopup.pageInfo && OmegaPopup.pageInfo.domain)) {
        return;
      }
      // Always (re)apply the domain — from the fresh result when available,
      // otherwise from the cached pageInfo so the domain never disappears
      // after an action that keeps the popup open.
      var source = (info && info.domain) ? info : OmegaPopup.pageInfo;
      document.querySelectorAll('.om-page-domain').forEach(function(el) {
        el.textContent = source.domain;
      });
      updateDomainRemoveBtn(source);
      updateReqinfoBadge(source);
    });
    fetchStateFresh(0);
  }

  // Fetches the current state, retrying until it reflects the profile that was
  // just applied (so the temp-rule / add-condition visibility is computed from
  // fresh data and never hidden by a stale snapshot).
  function fetchStateFresh(tryCount) {
    OmegaTargetPopup.getState(refreshStateKeys, function(err, state) {
      if (!state) return;
      var target = OmegaPopup.lastAppliedProfile;
      if (target && state.currentProfileName !== target) {
        if (tryCount < 6) {
          setTimeout(function() { fetchStateFresh(tryCount + 1); }, 250);
          return;
        }
        // Retries exhausted and the background still reports the OLD profile.
        // Leave the UI exactly as the deterministic applyProfile toggle set
        // it (a periodic refresh will settle it later) instead of letting this
        // stale snapshot hide/show the "Add condition" button.
        OmegaPopup.lastAppliedProfile = null;
        return;
      }
      OmegaPopup.lastAppliedProfile = null;
      if (OmegaPopup.state && OmegaPopup.state.popupKeepOpen) {
        state.popupKeepOpen = true;
      }
      OmegaPopup.state = state;
      if (typeof OmegaPopup.writeStateCache === 'function') OmegaPopup.writeStateCache(state);
      updateOtherItems(state);
    });
  }

  function addProfilesItems(state) {
    var sys = document.getElementById('js-system');
    var dir = document.getElementById('js-direct');
    var sp = state.availableProfiles['+system'];
    var dp = state.availableProfiles['+direct'];
    var end = document.getElementById('js-profiles-end');
    var cont = end.parentElement;
    // Idempotent: drop the rows of a previous paint (and any highlight on the
    // built-in rows) so a repaint never stacks duplicates or leaves two rows
    // looking active.
    Array.prototype.slice.call(cont.querySelectorAll('.om-profile[data-profile-name]')).forEach(function(n) { n.remove(); });
    sys.parentElement.classList.remove('om-active', 'om-effective');
    dir.parentElement.classList.remove('om-active', 'om-effective');
    var cls = 'om-active';
    if (state.isSystemProfile) { sys.parentElement.classList.add('om-active'); cls = 'om-effective'; }
    if (state.currentProfileName === 'direct') dir.parentElement.classList.add(cls);
    sys.setAttribute('title', sp.desc);
    dir.setAttribute('title', dp.desc);

    var count = 0;
    var __ = '_'.charCodeAt(0);
    var list = Object.keys(state.availableProfiles).map(function(k) { return state.availableProfiles[k]; }).sort(compareProfileForRender);
    renderedList = [];
    list.forEach(function(p) {
      if (p.builtin || p.name.charCodeAt(0) === __) return;
      renderedList.push(p);
      count++;
      var d = createMenuItemForProfile(p, state.availableProfiles);
      var a = d.querySelector('a');
      a.id = 'js-profile-' + count;
      a.addEventListener('click', function() { $script.ready('om-main', function() { OmegaPopup.applyProfile(p.name); }); });
      if (p.name === state.currentProfileName) d.classList.add(cls);
      if (p.validResultProfiles) {
        d.classList.add('om-has-dropdown');
        a.classList.add('om-has-edit');
        var tog = document.createElement('div');
        tog.classList.add('om-edit-toggle');
        var ic = document.createElement('span');
        ic.setAttribute('class', 'glyphicon glyphicon-chevron-down');
        tog.appendChild(ic);
        tog.addEventListener('click', function(e) { e.stopPropagation(); e.preventDefault(); toggleDropdown(d, createDefaultProfileDropdown.bind(d, p)); });
        a.appendChild(tog);
        // Eagerly build this per-profile dropdown too (hidden until opened),
        // so the first toggle click opens instantly.
        ensureDropdownBuilt(d, createDefaultProfileDropdown.bind(d, p));
      }
      cont.insertBefore(d, end);
    });
    applyCustomIcons();
  }

  function createMenuItemForProfile(profile, profiles) {
    var d = profileTemplate.cloneNode(true);
    var a = d.querySelector('a');
    if (a) a.setAttribute('draggable', 'false'); // let press-and-hold reorder work
    var txt = OmegaTargetPopup.getMessage('profile_' + profile.name) || profile.name;
    // legacy "[Direct]"/"[System Proxy]" brackets: show plain names in the list
    txt = String(txt).replace(/^\s*\[\s*/, '').replace(/\s*\]\s*$/, '');
    if (profile.defaultProfileName) txt += ' [' + profile.defaultProfileName + ']';
    d.querySelector('.om-profile-name').textContent = txt;
    d.dataset.profileName = profile.name;

    var tp = profile;
    if (profile.profileType === 'VirtualProfile' && profiles) tp = profiles['+' + profile.defaultProfileName] || profile;

    d.setAttribute('title', tp.desc || tp.name || '');

    var iconClass = iconForProfileType[tp.profileType];
    var icon = d.querySelector('.om-profile-icon');
        if (icon) {
          // Direct / Auto-switch (SwitchProfile) KEEP the original glyphicons; the
          // System profile uses the crisp BLUE monitor SVG (both in the options
          // sidebar and here in the popup UI); everything else gets the badge SVG.
          var isDirectSwitch = tp.profileType === 'DirectProfile';
          var isSystem = tp.profileType === 'SystemProfile';
          var isSwitch = tp.profileType === 'SwitchProfile';
          var col = tp.color || '#4263eb';
          if (isSwitch) {
            icon.innerHTML = SWITCH_PROFILE_ICON_SVG;
            var swsvg = icon.querySelector('svg');
            if (swsvg) {
              swsvg.style.color = col;
              if (tp !== profile) swsvg.classList.add('om-virtual-profile-icon');
            }
          } else if (isSystem) {
            icon.innerHTML = SYSTEM_PROFILE_ICON_SVG;
            var svg = icon.querySelector('svg');
            if (svg && tp !== profile) svg.classList.add('om-virtual-profile-icon');
          } else if (isDirectSwitch) {
            icon.innerHTML = '<span class="glyphicon ' + (iconForProfileType[tp.profileType] || 'glyphicon-globe') + '"></span>';
            var g = icon.querySelector('.glyphicon');
            if (g) {
              g.style.color = col;
              if (tp !== profile) g.classList.add('om-virtual-profile-icon');
            }
          } else {
            icon.innerHTML = PROFILE_ICON_SVG;
            var sg = icon.querySelector('svg');
            if (sg) {
              sg.style.color = col;
              if (tp !== profile) sg.classList.add('om-virtual-profile-icon');
            }
          }
        }

    if (customIcons && customIcons[profile.name]) {
      var img = document.createElement('img');
      img.src = customIcons[profile.name];
      img.className = 'om-custom-icon';
      img.alt = '';
      var toReplace = icon ? icon.querySelector('svg') : null;
      if (toReplace && toReplace.parentNode) toReplace.parentNode.replaceChild(img, toReplace);
    }

    return d;
  }

  function alignTempRuleArrow(container) {
    var dd = container.querySelector('.om-dropdown');
    var caret = container.querySelector('.om-caret');
    if (!dd || !caret) return;
    var wr = container.getBoundingClientRect();
    var cr = caret.getBoundingClientRect();
    var caretCenter = cr.left + cr.width / 2;
    var border = parseFloat(getComputedStyle(dd).borderRightWidth) || 0;
    var offset = (wr.right - border) - caretCenter;
    // Set on the WRAPPER (container), not the dropdown: the tail pseudo-elements
    // now live on the wrapper (the scrollable dropdown box clips them).
    container.style.setProperty('--om-arrow-right', Math.max(offset, 0) + 'px');
  }

  // The temp-rule dropdown opens upward from the trigger; cap its height to
  // the VISIBLE space above it inside the current viewport (scroll-aware:
  // getBoundingClientRect is viewport-relative), so it is never clipped when
  // the popup has been scrolled. Falls back to internal scrolling when the
  // list is longer than that space.
  function fitTempRuleDropdown(container) {
    var dd = container.querySelector('.om-dropdown');
    if (!dd) return;
    var r = container.getBoundingClientRect();
    var viewport = (window.innerHeight || document.documentElement.clientHeight) - 16;
    // Compare the room above the trigger vs below it (viewport-relative):
    // open in the direction with MORE space, so a trigger near the top of the
    // popup (e.g. a profile card dragged there) does not get a crushed,
    // partially-visible dropdown behind an invisible scrollbar.
    var above = r.top - 8;
    var below = viewport - (r.bottom + 8);
    var useDown = below > above;
    container.classList.toggle('om-dropdown-down', useDown);
    var space = useDown ? Math.max(80, below) : Math.max(80, Math.min(above, viewport));
    dd.style.maxHeight = Math.floor(space) + 'px';
    dd.style.overflowY = 'auto';
    if (window.OmegaPopup && OmegaPopup.__perf) {
      OmegaPopup.__perf('fit',
        'dir:' + (useDown ? 'D' : 'U') +
        ' maxH:' + Math.floor(space) +
        ' ddH:' + (dd.offsetHeight || 0) +
        ' items:' + dd.querySelectorAll('.om-profile').length +
        ' rTop:' + Math.round(r.top) +
        ' state:' + (OmegaPopup.state ? 'ok' : 'NULL'), false);
    }
  }

  function ensureDropdownBuilt(container, create) {
    if (container.classList.contains('om-dropdown-loaded')) return;
    container._omCreate = create;
    var dd = create();
    dd.classList.add('om-dropdown');
    container.appendChild(dd);
    container.classList.add('om-dropdown-loaded');
  }

  function toggleDropdown(container, create) {
    // Remember the builder for this container so a live profile-order change
    // can rebuild a loaded dropdown in place (rebuildDropdowns).
    container._omCreate = create;
    var t0 = performance.now();
    ensureDropdownBuilt(container, create);
    var opening = !container.classList.contains('om-open');
    container.classList.toggle('om-open');
    if (opening) {
      alignTempRuleArrow(container);
      // Fit EVERY dropdown (temp-rule picker and per-profile default pickers)
      // to the visible space above its trigger, so none gets clipped when the
      // popup has been scrolled.
      fitTempRuleDropdown(container);
    }
    if (window.OmegaPopup && OmegaPopup.__perf) {
      OmegaPopup.__perf('toggle(js)', Math.round(performance.now() - t0), false);
    }
  }

  // Rebuilds EVERY dropdown that has been built (open OR closed/eager-built),
  // so an order change (drag reorder or options page Apply → storage.onChanged)
  // is reflected the next time any dropdown opens — not only the currently
  // open one. The container keeps its state; only its contents are rebuilt
  // with the fresh order. align/fit only matters for an OPEN dropdown.
  function rebuildDropdowns() {
    document.querySelectorAll('.om-dropdown-loaded').forEach(function(container) {
      if (!container._omCreate) return;
      var dd = container.querySelector('.om-dropdown');
      if (dd) dd.remove();
      container.classList.remove('om-dropdown-loaded');
      var ndd = container._omCreate();
      ndd.classList.add('om-dropdown');
      container.appendChild(ndd);
      container.classList.add('om-dropdown-loaded');
      if (container.classList.contains('om-open')) {
        alignTempRuleArrow(container);
        fitTempRuleDropdown(container);
      }
    });
  }

  function createTempRuleDropdown() {
    var div = document.createElement('div');
    var info = OmegaPopup.pageInfo;
    var domain = (info && info.domain) ? info.domain : '';
    var state = OmegaPopup.state;
    var list = null;
    var usedDomSource = false;
    if (state && state.availableProfiles) {
      // Same source the main list uses (Object.keys → values) — reliable in fork.
      list = Object.keys(state.availableProfiles)
        .map(function(k) { return state.availableProfiles[k]; })
        .filter(function(p) { return p && p.name && p.name.charCodeAt(0) !== 95; })
        .sort(compareProfileForRender);
    }
    if (!list || !list.length) {
      // No state yet — fall back to the profiles ALREADY rendered in the DOM
      // (guaranteed non-empty because the popup visibly shows them).
      usedDomSource = true;
      list = [];
      document.querySelectorAll('.om-profiles-container > .om-profile[data-profile-name]').forEach(function(el) {
        list.push({ name: el.dataset.profileName, domEl: el });
      });
    }
    list.forEach(function(p) {
      var item;
      if (usedDomSource && p.domEl) {
        item = p.domEl.cloneNode(true);
        if (item.getAttribute('id')) item.removeAttribute('id');
        var a0 = item.querySelector('a');
        if (a0 && a0.getAttribute('id')) a0.removeAttribute('id');
      } else {
        item = createMenuItemForProfile(p, state.availableProfiles);
      }
      var a = item.querySelector('a');
      a.addEventListener('click', function(ev) {
        if (ev) { ev.preventDefault(); ev.stopPropagation(); }
        // Blue halo: highlight the chosen profile. Because the temp-rule dropdown
        // is built once and reused (not rebuilt per open), moving the class here
        // makes the selection PERSIST across close/reopen.
        Array.prototype.forEach.call(div.querySelectorAll('.om-profile'), function(it) {
          it.classList.remove('om-active');
        });
        item.classList.add('om-active');
        if (info) info.tempRuleProfileName = p.name;
        $script.ready('om-main', function() {
          OmegaPopup.addTempRule(domain, p.name);
          // One-click closes ONLY this dropdown (the whole popup follows the
          // normal keep-open setting; the dropdown itself always closes here).
          var tr = item.closest('.om-nav-temprule');
          if (tr) tr.classList.remove('om-open');
        });
      });
      if (info && p.name === info.tempRuleProfileName) item.classList.add('om-active');
      div.appendChild(item);
    });
    if (!div.children.length) omDiag('no profiles rendered yet');
    return div;
  }

  function createDefaultProfileDropdown(profile) {
    var div = document.createElement('div');
    var state = OmegaPopup.state;
    if (!state || !profile.validResultProfiles) return div;
    profile.validResultProfiles.map(function(n) { return state.availableProfiles['+' + n]; }).filter(Boolean).sort(compareProfileForRender).forEach(function(rp) {
      if (rp.name.indexOf('__') === 0) return;
      if (rp === profile.currentProfileName && profile.validResultProfiles.length > 1) return;
      var item = createMenuItemForProfile(rp, state.availableProfiles);
      var a = item.querySelector('a');
      a.addEventListener('click', function() { $script.ready('om-main', function() { OmegaPopup.setDefaultProfile(profile.name, rp.name); }); });
      if (rp.name === profile.currentProfileName) item.classList.add('om-active');
      div.appendChild(item);
    });
    return div;
  }

  function applyCustomIcons() {
    if (customIconsPending || !customIcons) return;
    document.querySelectorAll('.om-profiles-container > .om-profile:not(#js-profile-tpl)').forEach(function(item) {
      var name = item.dataset.profileName;
      if (!name || !customIcons[name]) return;
      var cont = item.querySelector('.om-profile-icon');
      if (!cont) return;
      var old = cont.querySelector('svg');
      if (old && !cont.querySelector('.om-custom-icon')) {
        var img = document.createElement('img');
        img.src = customIcons[name];
        img.className = 'om-custom-icon';
        img.alt = '';
        cont.replaceChild(img, old);
      }
    });
  }
})();
