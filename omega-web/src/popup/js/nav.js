(function () {
  function closePopup() {
    try { window.top.close(); } catch (_) {}
    document.body.style.opacity = 0;
    setTimeout(function () { try { history.go(0); } catch (e) {} }, 300);
  }
  // Robust options-page opener (shared with index.js): prefers the standard
  // chrome.runtime.openOptionsPage (options_ui has open_in_tab:true, so it
  // opens/reuses a tab and focuses it), falls back to chrome.tabs.create, and
  // ALWAYS runs the callback so the popup can never stay open covering the
  // freshly opened settings page (the old OmegaTargetPopup.openOptions forgot
  // to call its callback in the "create new tab" branch).
  window.omOpenOptionsPage = function (hash, cb) {
    var done = false;
    function finish() { if (!done) { done = true; if (cb) cb(); } }
    function openTab() {
      var url = chrome.runtime.getURL('options.html');
      if (hash) url += hash;
      try {
        var p = chrome.tabs.create({ url: url, active: true });
        if (p && typeof p.then === 'function') { p.then(finish, finish); }
        else { chrome.tabs.create({ url: url, active: true }, finish); }
      } catch (_) { finish(); }
    }
    try {
      if (chrome.runtime && chrome.runtime.openOptionsPage) {
        var p2 = chrome.runtime.openOptionsPage();
        if (p2 && typeof p2.then === 'function') { p2.then(finish, openTab); }
        else { openTab(); }
      } else { openTab(); }
    } catch (_) { openTab(); }
  };
  document.addEventListener('DOMContentLoaded', function () {
    // Settings → open options page
    var settingsBtn = document.getElementById('js-nav-settings');
    if (settingsBtn) {
      settingsBtn.addEventListener('click', function (e) {
        e.preventDefault();
        window.omOpenOptionsPage(null, closePopup);
      });
    }
    // Rules → open active profile's Custom Rules section
    var rulesBtn = document.getElementById('js-nav-rules');
    if (rulesBtn) {
      rulesBtn.addEventListener('click', function (e) {
        e.preventDefault();
        function openRules(name) {
          var url = chrome.runtime.getURL('options.html');
          if (name) url += '?focusCustomRules=1#!/profile/' + encodeURIComponent(name);
          chrome.tabs.create({ url: url, active: true }).then(closePopup, closePopup);
        }
        var state = window.OmegaPopup && window.OmegaPopup.state;
        var name = state && state.currentProfileName;
        if (name) {
          openRules(name);
        } else if (typeof OmegaTargetPopup !== 'undefined' && OmegaTargetPopup.getState) {
          // State not ready yet: fetch the active profile name first so the
          // shortcut still lands on the active proxy's Custom Rules section.
          OmegaTargetPopup.getState(['currentProfileName'], function (err, st) {
            openRules(st && st.currentProfileName);
          });
        } else if (typeof $script !== 'undefined') {
          $script.ready('om-state', function () {
            var st = window.OmegaPopup && window.OmegaPopup.state;
            openRules(st && st.currentProfileName);
          });
        } else {
          openRules(null);
        }
      });
    }
  });
})();