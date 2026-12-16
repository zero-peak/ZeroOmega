(function () {
  try {
    var search = location.search || '';
    if (search.indexOf('focusCustomRules=1') === -1) return;
  } catch (e) { return; }
  function tryFocus(retries) {
    var panel = document.querySelector('.zo-custom-rules-panel, .zo-cr-panel');
    if (panel && panel.offsetParent !== null) {
      panel.scrollIntoView({ behavior: 'smooth', block: 'start' });
      panel.classList.add('zo-cr-focus');
      setTimeout(function () { panel.classList.remove('zo-cr-focus'); }, 3000);
      return;
    }
    if (retries > 0) setTimeout(function () { tryFocus(retries - 1); }, 250);
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () { tryFocus(80); });
  } else {
    tryFocus(80);
  }
})();