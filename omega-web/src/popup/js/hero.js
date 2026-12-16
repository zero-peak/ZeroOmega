/**
 * ZeroOmega popup: active-profile summary card.
 *
 * Mirrors the currently active row of the list into the hero card under the
 * header, so the active profile is always readable at a glance. The row that
 * carries the state is updated by profiles.js / index.js (class changes on the
 * .om-profile wrapper), so a MutationObserver keeps the card in sync — no
 * changes are needed in the state code.
 */
(function() {
  'use strict';

  function init() {
    var hero = document.getElementById('om-hero');
    var nav = document.getElementById('om-nav');
    if (!hero || !nav) { return; }

    var nameEl = hero.querySelector('.om-hero-name');
    var descEl = hero.querySelector('.om-hero-desc');
    var iconSlot = hero.querySelector('.om-hero-icon');
    var statusEl = document.getElementById('js-proxy-status');

    /* ── applied-state indicator (zeroOmega.proxyStatus) ── */
    function tr(key, fallback) {
      try {
        if (window.OmegaTargetPopup && OmegaTargetPopup.getMessage) {
          return OmegaTargetPopup.getMessage(key) || fallback;
        }
      } catch (e) { /* ignore */ }
      try { return chrome.i18n.getMessage(key) || fallback; } catch (e) { return fallback; }
    }
    var STATUS_KEYS = {
      applying: ['popup_status_applying', 'Applying…'],
      applied: ['popup_status_applied', 'Applied'],
      failed: ['popup_status_failed', 'Apply failed'],
      external: ['popup_status_external', 'External override'],
      idle: ['popup_status_idle', 'Idle']
    };
    function renderStatus(s) {
      if (!statusEl) { return; }
      var st = (s && s.state) || 'idle';
      if (!STATUS_KEYS[st]) { st = 'idle'; }
      statusEl.setAttribute('data-state', st);
      var k = STATUS_KEYS[st];
      statusEl.textContent = tr(k[0], k[1]);
      if (st === 'failed' && s && s.lastApplyError) {
        statusEl.setAttribute('title', String(s.lastApplyError));
      } else {
        statusEl.removeAttribute('title');
      }
    }
    function loadStatus() {
      var done = false;
      try {
        chrome.runtime.sendMessage({ method: 'getProxyStatus' }, function (res) {
          if (done) { return; }
          if (chrome.runtime.lastError || !res || !res.result) { return; }
          done = true;
          renderStatus(res.result);
        });
      } catch (e) { /* ignore */ }
      try {
        chrome.storage.local.get('zeroOmega.proxyStatus', function (r) {
          if (done) { return; }
          done = true;
          renderStatus(r && r['zeroOmega.proxyStatus']);
        });
      } catch (e) { /* ignore */ }
      try {
        chrome.storage.onChanged.addListener(function (changes, area) {
          if (area === 'local' && changes && changes['zeroOmega.proxyStatus']) {
            renderStatus(changes['zeroOmega.proxyStatus'].newValue);
          }
        });
      } catch (e) { /* ignore */ }
    }
    loadStatus();
    setTimeout(loadStatus, 600);

    // Only the top-level rows (system/direct wrappers and custom list) count;
    // the same .om-profile markup is reused inside dropdowns.
    function activeRow() {
      var scopes = [
        document.getElementById('om-direct-wrap'),
        document.getElementById('om-system-wrap'),
        nav.querySelector('.om-profiles-container')
      ];
      var i, scope, a;
      for (i = 0; i < scopes.length; i++) {
        scope = scopes[i];
        if (!scope) { continue; }
        if (scope.classList && (scope.classList.contains('om-active') || scope.classList.contains('om-effective'))) {
          a = scope.querySelector('a');
          if (a) { return a; }
        }
        a = scope.querySelector('.om-profile.om-active > a') || scope.querySelector('.om-profile.om-effective > a');
        if (a) { return a; }
      }
      return null;
    }

    function refresh() {
      var a = activeRow();
      if (!a) { hero.classList.add('om-hidden'); return; }
      var n = a.querySelector('.om-profile-name');
      var d = a.querySelector('.om-profile-desc');
      var ic = a.querySelector('.om-profile-icon');
      hero.classList.remove('om-hidden');
      if (nameEl) { nameEl.textContent = n ? (n.textContent || '') : ''; }
      if (descEl) { descEl.textContent = d ? (d.textContent || '') : ''; }
      if (iconSlot && ic) {
        iconSlot.innerHTML = '';
        var clone = ic.cloneNode(true);
        clone.removeAttribute('id');
        iconSlot.appendChild(clone);
      }
    }

    var scheduled = false;
    function schedule() {
      if (scheduled) { return; }
      scheduled = true;
      setTimeout(function() {
        scheduled = false;
        refresh();
      }, 16);
    }

    try {
      new MutationObserver(schedule).observe(nav, {
        subtree: true, childList: true, attributes: true, attributeFilter: ['class']
      });
    } catch (e) { /* ignore */ }

    refresh();
    setTimeout(refresh, 300);
    setTimeout(refresh, 1000);
    setTimeout(refresh, 2000);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
