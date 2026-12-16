function i18nWrap(s) {
  if (typeof ZeroOmegaLanguage !== 'undefined' && typeof ZeroOmegaLanguage.wrapBidi === 'function') {
    return ZeroOmegaLanguage.wrapBidi(s);
  }
  return s;
}

// "[Direct]" / "[System Proxy]" are legacy SwitchyOmega labels; the popup
// shows the plain names and marks the active row instead.
function i18nPlain(s) {
  return String(s == null ? '' : s).replace(/^\s*\[\s*/, '').replace(/\s*\]\s*$/, '');
}

function i18nText(key, subs) {
  var s = OmegaTargetPopup.getMessage(key, subs);
  return s ? i18nWrap(s) : '';
}

$script.ready('om-page-info', function() {
  // Generic pass: every [data-i18n] element gets its label translated,
  // [data-i18n-aria] sets aria-label and [data-i18n-title] sets title.
  // IMPORTANT: elements that CONTAIN other elements (buttons with icon
  // spans, etc.) must NOT get textContent assigned — that would wipe
  // their children (icons). Only leaf text nodes are replaced; for
  // containers we only set aria/title attributes.
  document.querySelectorAll('[data-i18n]').forEach(function(el) {
    var hasElementChildren = el.children && el.children.length > 0;
    if (!hasElementChildren) {
      var text = i18nText(el.getAttribute('data-i18n'));
      if (text) { el.textContent = text; }
    }
    var ariaKey = el.getAttribute('data-i18n-aria');
    if (ariaKey) {
      var ariaText = i18nText(ariaKey);
      if (ariaText) { el.setAttribute('aria-label', ariaText); }
    }
    var titleKey = el.getAttribute('data-i18n-title');
    if (titleKey) {
      var titleText = i18nText(titleKey);
      if (titleText) { el.setAttribute('title', titleText); }
    }
  });

  // Specific fields (profile names are filled in by profiles.js)
  var directName = document.querySelector('#js-direct .om-profile-name');
  if (directName) {
    directName.textContent = i18nWrap(i18nPlain(OmegaTargetPopup.getMessage('profile_direct')));
  }
  var systemName = document.querySelector('#js-system .om-profile-name');
  if (systemName) {
    systemName.textContent = i18nWrap(i18nPlain(OmegaTargetPopup.getMessage('profile_system')));
  }
  var addRuleLabel = document.querySelector('#js-addrule-label');
  if (addRuleLabel) {
    addRuleLabel.textContent = i18nWrap(OmegaTargetPopup.getMessage('popup_addCondition'));
  }
});
