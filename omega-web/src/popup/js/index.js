(function() {
  /* On-screen open-latency overlay REMOVED — it drew a stray "square with four
     numbers" whenever a dropdown opened (perf diagnostic residue from the
     paint-stall investigation). __perf is now a no-op so every existing
     `if (OmegaPopup.__perf)` guard is harmless. */
  window.OmegaPopup.__perf = function() {};
  // Record when the last mousedown on a temp-rule/trigger happened, so we can
  // see how long the CLICK event itself took to arrive after mousedown.
  var _lastMd = 0;
  document.addEventListener('mousedown', function(e) {
    _lastMd = performance.now();
  }, true);

  handleClick('js-nav-settings', showOptions);
  handleClick('js-temprule', showTempRuleDropdown);
  // The DOMAIN BOX itself also opens the temp-rule dropdown — clicking the big
  // "Domain" row must behave exactly like the schedule button next to it.
  var _domainBox = document.querySelector('.om-actions-domain');
  if (_domainBox) _domainBox.addEventListener('click', showTempRuleDropdown);
  handleClick('js-direct', applyProfile.bind(this, 'direct'));
  handleClick('js-system', applyProfile.bind(this, 'system'));
  handleClick('js-remove-domain-rule', removeDomainRule);
  handleClick('js-reset-order', resetProfileOrderFromSettings);
  OmegaPopup.addTempRule = addTempRule;
  OmegaPopup.removeTempRule = removeDomainRule;
  OmegaPopup.setDefaultProfile = setDefaultProfile;
  OmegaPopup.applyProfile = applyProfile;
  document.addEventListener('click', closeOpenDropdownOnOutside, true);

  /* ═══ Press-and-hold drag to reorder profiles ═══ */
  var LONG_PRESS_MS = 300;
  var AUTO_SCROLL_EDGE = 24;
  var AUTO_SCROLL_STEP = 12;
  var drag = null;
  var dragSuppressClick = false;
  var dragSuppressTimer = null;
  var ignoreCompatMouseUntil = 0;
  document.addEventListener('mousedown', onDragMouseDown, true);
  document.addEventListener('mousemove', onDragMouseMove, true);
  document.addEventListener('mouseup', onDragEnd, true);
  document.addEventListener('touchstart', onDragTouchStart, { capture: true, passive: true });
  document.addEventListener('touchmove', onDragTouchMove, { capture: true, passive: false });
  document.addEventListener('touchend', onDragEnd, { capture: true, passive: true });
  document.addEventListener('touchcancel', onDragEnd, { capture: true, passive: true });
  document.addEventListener('click', onDragClickSuppress, true);
  document.addEventListener('contextmenu', function(e) {
    if (drag || Date.now() < ignoreCompatMouseUntil) e.preventDefault();
  }, true);
  // Firefox natively drags <a> links: pressing-hold-move on a profile card
  // would start an HTML5 drag that swallows our mousemove events. Stop it.
  document.addEventListener('dragstart', function(e) {
    if (drag) {
      e.preventDefault();
      e.stopPropagation();
    }
  }, true);

  function isReorderTarget(el) {
    if (!el || !el.classList || !el.classList.contains('om-profile')) return false;
    if (el.closest('.om-dropdown')) return false;
    if (el.closest('.om-edit-toggle')) return false;
    if (!el.closest('#om-custom-section .om-profiles-container')) return false;
    return true;
  }

  function getCustomItems(container) {
    var end = document.getElementById('js-profiles-end');
    var items = [];
    Array.prototype.slice.call(container.children).forEach(function(c) {
      if (c === end || c.id === 'js-profile-tpl') return;
      if (c.classList.contains('om-profile') && c.dataset.profileName) items.push(c);
    });
    return items;
  }

  function findScrollParent(el) {
    var node = el;
    while (node && node !== document.documentElement) {
      if (node.scrollHeight > node.clientHeight) return node;
      node = node.parentElement;
    }
    return document.scrollingElement || document.body;
  }

  function beginLongPress(item, clientX, clientY, mode) {
    drag = {
      item: item,
      container: item.closest('.om-profiles-container'),
      mode: mode,
      active: false,
      startClientX: clientX,
      startClientY: clientY,
      lastClientX: clientX,
      lastClientY: clientY,
      timer: null,
      scrollEl: null,
      autoScroll: null,
      target: null
    };
    drag.timer = setTimeout(activateDrag, LONG_PRESS_MS);
  }

  function activateDrag() {
    if (!drag) return;
    drag.active = true;
    drag.item.classList.add('om-drag-active');
    document.body.classList.add('om-dragging');
    drag.container.classList.add('om-reordering');
    drag.scrollEl = findScrollParent(drag.container);
    updateDropTarget(drag.lastClientY);
  }

  function computeDropTarget(clientY) {
    var ds = drag;
    var end = document.getElementById('js-profiles-end');
    var items = getCustomItems(ds.container);
    for (var i = 0; i < items.length; i++) {
      if (items[i] === ds.item) continue;
      var r = items[i].getBoundingClientRect();
      if (clientY < r.top + r.height / 2) return { before: items[i] };
    }
    return { before: end };
  }

  // Live slot move: the held profile's DOM node is relocated to the target
  // slot and every affected card FLIPs into place, so the held profile is
  // visibly moved while the pointer is still down. Transforms are purged and
  // layout forced before measuring so rects are never read mid-animation.
  function performMove(target) {
    var ds = drag;
    purgeTransforms(ds.container);
    var items = getCustomItems(ds.container);
    var before = {};
    items.forEach(function(it) { before[it.dataset.profileName] = it.getBoundingClientRect(); });
    ds.container.insertBefore(ds.item, target.before);
    ds.target = target;
    void ds.container.offsetHeight;
    items.forEach(function(it) {
      var b = before[it.dataset.profileName];
      if (!b) return;
      var r = it.getBoundingClientRect();
      var dx = b.left - r.left;
      var dy = b.top - r.top;
      if (dx === 0 && dy === 0) return;
      it.style.transition = 'none';
      it.style.transform = 'translate(' + dx + 'px,' + dy + 'px)';
    });
    void ds.container.offsetHeight;
    items.forEach(function(it) {
      if (it.style.transform) {
        it.style.transition = 'transform .22s cubic-bezier(.2,.85,.3,1)';
        it.style.transform = '';
      }
    });
  }

  function updateDropTarget(clientY) {
    var ds = drag;
    if (!ds) return;
    var target = computeDropTarget(clientY);
    if (target.before !== ds.item.nextElementSibling) {
      performMove(target);
    } else {
      ds.target = target;
    }
  }

  function moveTo(clientX, clientY) {
    if (!drag) return;
    drag.lastClientX = clientX;
    drag.lastClientY = clientY;
    if (!drag.active) return;
    updateDropTarget(clientY);
    maybeAutoScroll(clientY);
  }

  function scrollZone() {
    return drag.scrollEl ? drag.scrollEl.getBoundingClientRect() : null;
  }

  function maybeAutoScroll(clientY) {
    var ds = drag;
    if (!ds || !ds.active || !ds.scrollEl) return;
    if (ds.autoScroll !== null) return;
    var r = scrollZone();
    if (r && (clientY < r.top + AUTO_SCROLL_EDGE || clientY > r.bottom - AUTO_SCROLL_EDGE)) {
      ds.autoScroll = setTimeout(autoScrollStep, 16);
    }
  }

  function autoScrollStep() {
    var ds = drag;
    if (!ds || !ds.active) return;
    var r = scrollZone();
    var step = 0;
    if (r && ds.lastClientY < r.top + AUTO_SCROLL_EDGE) step = -AUTO_SCROLL_STEP;
    else if (r && ds.lastClientY > r.bottom - AUTO_SCROLL_EDGE) step = AUTO_SCROLL_STEP;
    if (step !== 0 && ds.scrollEl) {
      var prev = ds.scrollEl.scrollTop;
      ds.scrollEl.scrollTop += step;
      if (ds.scrollEl.scrollTop === prev) {
        ds.autoScroll = null;
        return;
      }
      updateDropTarget(ds.lastClientY);
      ds.autoScroll = setTimeout(autoScrollStep, 16);
    } else {
      ds.autoScroll = null;
    }
  }

  function cancelAutoScroll() {
    if (drag && drag.autoScroll) {
      clearTimeout(drag.autoScroll);
      drag.autoScroll = null;
    }
  }

  function purgeTransforms(container) {
    getCustomItems(container).forEach(function(it) {
      it.style.transition = '';
      it.style.transform = '';
    });
    void container.offsetHeight;
  }

  function applyFinalOrder(ds) {
    var target = ds.target;
    if (!target || target.before === ds.item.nextElementSibling) {
      purgeTransforms(ds.container);
      return;
    }
    purgeTransforms(ds.container);
    var items = getCustomItems(ds.container);
    var before = {};
    items.forEach(function(it) { before[it.dataset.profileName] = it.getBoundingClientRect(); });
    ds.container.insertBefore(ds.item, target.before);
    void ds.container.offsetHeight;
    items.forEach(function(it) {
      var b = before[it.dataset.profileName];
      if (!b) return;
      var r = it.getBoundingClientRect();
      var dx = b.left - r.left;
      var dy = b.top - r.top;
      if (dx === 0 && dy === 0) return;
      it.style.transition = 'none';
      it.style.transform = 'translate(' + dx + 'px,' + dy + 'px)';
    });
    void ds.container.offsetHeight;
    items.forEach(function(it) {
      if (it.style.transform) {
        it.style.transition = 'transform .26s cubic-bezier(.2,.85,.3,1)';
        it.style.transform = '';
      }
    });
    setTimeout(function() { purgeTransforms(ds.container); }, 400);
  }

  function processEnd() {
    if (!drag) return;
    clearTimeout(drag.timer);
    cancelAutoScroll();
    var ds = drag;
    drag = null;
    if (!ds.active) {
      purgeTransforms(ds.container);
      return;
    }
    applyFinalOrder(ds);
    var names = getCustomItems(ds.container).map(function(c) { return c.dataset.profileName; });
    if (names.length) {
      // Persist the DRAG order to the popup's own key ONLY (popupProfileOrder).
      // Writing "-profileOrder" here would overwrite the settings order and make
      // the Reset button (restore-from-settings) appear broken afterwards.
      if (typeof OmegaPopup.setPopupOrder === 'function') {
        OmegaPopup.setPopupOrder(names);
      } else if (typeof OmegaPopup.setProfileOrder === 'function') {
        OmegaPopup.setProfileOrder(names);
      } else {
        chrome.storage.local.set({ popupProfileOrder: names });
      }
    }
    // The drag may have auto-scrolled the popup mid-list; bring the whole
    // profile list back into view so it never looks "partially shown".
    try {
      var sc = document.scrollingElement || document.documentElement;
      if (sc && sc.scrollTop > 0) sc.scrollTop = 0;
      if (ds.container && ds.container.scrollTop > 0) ds.container.scrollTop = 0;
    } catch (e) {}
    dragSuppressClick = true;
    // The flag is meant to swallow ONLY the click that immediately ends the
    // drag. If the drag ends without a follow-up click (e.g. the item moved
    // under the cursor so no click fires), a stale flag would swallow the NEXT
    // real click — e.g. clicking the domain box to open the temp-rule dropdown
    // would do nothing. Clear it shortly after the drag so a later click works.
    clearTimeout(dragSuppressTimer);
    dragSuppressTimer = setTimeout(function() { dragSuppressClick = false; }, 400);
    if (ds.mode === 'touch') ignoreCompatMouseUntil = Date.now() + 400;
    setTimeout(function() {
      document.body.classList.remove('om-dragging');
      ds.container.classList.remove('om-reordering');
      ds.item.classList.remove('om-drag-active');
    }, 420);
  }

  function onDragEnd() {
    processEnd();
  }

  function onDragMouseDown(e) {
    if (Date.now() < ignoreCompatMouseUntil) return;
    if (e.button !== undefined && e.button !== 0) return;
    var item = e.target && e.target.closest ? e.target.closest('.om-profile') : null;
    if (!isReorderTarget(item)) return;
    // Stop Firefox from starting a native link/text drag or text selection on
    // the profile card so our mousemove reorder receives the gesture.
    e.preventDefault();
    var link = item.querySelector('a');
    if (link) link.setAttribute('draggable', 'false');
    beginLongPress(item, e.clientX, e.clientY, 'mouse');
  }

  function onDragMouseMove(e) {
    if (!drag) return;
    moveTo(e.clientX, e.clientY);
  }

  function onDragTouchStart(e) {
    if (drag) return; // already dragging
    if (!e.touches || e.touches.length !== 1) return;
    var t = e.touches[0];
    var item = e.target && e.target.closest ? e.target.closest('.om-profile') : null;
    if (!isReorderTarget(item)) return;
    if (e.cancelable) e.preventDefault(); // stop native scroll/long-press menu
    var link = item.querySelector('a');
    if (link) link.setAttribute('draggable', 'false');
    beginLongPress(item, t.clientX, t.clientY, 'touch');
    drag.touchId = t.identifier;
  }

  function onDragTouchMove(e) {
    if (!drag || !drag.active) return;
    var t = null;
    for (var i = 0; i < e.touches.length; i++) {
      if (e.touches[i].identifier === drag.touchId) { t = e.touches[i]; break; }
    }
    if (!t) return;
    if (e.cancelable) e.preventDefault(); // stop the list from scrolling
    moveTo(t.clientX, t.clientY);
  }

  function onDragClickSuppress(e) {
    if (!dragSuppressClick) return;
    e.stopPropagation();
    e.preventDefault();
    dragSuppressClick = false;
  }

  return;

  function closeOpenDropdownOnOutside(e) {
    var open = document.querySelectorAll('.om-open');
    if (!open.length) return;
    // Clicking BEHIND a trigger that opens the temp-rule dropdown (the DOMAIN
    // BOX or the schedule button) must NOT be treated as "outside" — the trigger
    // itself handles open/close (toggle). Only true outside clicks close it.
    if (e.target.closest && (
      e.target.closest('.om-open') ||
      e.target.closest('.om-actions-domain') ||
      e.target.closest('.om-temprule-wrap')
    )) return;
    open.forEach(function(el) {
      el.classList.remove('om-open');
    });
  }

  function handleClick(id, handler) {
    var el = document.getElementById(id);
    if (el) el.addEventListener('click', handler, false);
  }

  function closePopup() {
    window.top.close();
    // If the popup is opened as a tab, the above won't work. Let's reload then.
    document.body.style.opacity = 0;
    setTimeout(function() { history.go(0); }, 300);
  }

  function showOptions(e) {
    if (e && e.preventDefault) e.preventDefault();
    if (window.omOpenOptionsPage) {
      // Robust opener defined in nav.js: uses chrome.runtime.openOptionsPage
      // (open_in_tab:true) and always closes the popup afterwards.
      window.omOpenOptionsPage(null, closePopup);
    } else if (typeof OmegaTargetPopup !== 'undefined') {
      try {
        OmegaTargetPopup.openOptions(null, closePopup);
      } catch (_) {
      }
    }
  }

  var popupKeepOpen = false;
  var popupKeepOpenOption = null;
  try {
    chrome.storage.local.get('-popupKeepOpen', function(result) {
      popupKeepOpenOption = !!(result && result['-popupKeepOpen']);
    });
  } catch (e) {}
  if (typeof $script !== 'undefined') {
    $script.ready('om-state', function() {
      // keep popupKeepOpenOption in sync with the authoritative background
      // value (getState now resolves '-popupKeepOpen' from options directly).
      var st = window.OmegaPopup && window.OmegaPopup.state;
      if (st && typeof st['-popupKeepOpen'] === 'boolean') {
        popupKeepOpenOption = st['-popupKeepOpen'];
      }
    });
  }

  function moveActiveHalo(profileName) {
    var profiles = document.querySelectorAll('.om-profile');
    for (var i = 0; i < profiles.length; i++) {
      profiles[i].classList.remove('om-active', 'om-effective');
    }
    var cls = 'om-active';
    var sys = document.getElementById('js-system');
    var dir = document.getElementById('js-direct');
    if (profileName === 'system') {
      if (sys) sys.parentElement.classList.add('om-active');
      cls = 'om-effective';
    } else if (profileName === 'direct') {
      if (dir) dir.parentElement.classList.add(cls);
    } else {
      var items = document.querySelectorAll('.om-profile[data-profile-name]');
      for (var j = 0; j < items.length; j++) {
        if (items[j].dataset.profileName === profileName) items[j].classList.add(cls);
      }
    }
  }

  function shouldKeepPopupOpen() {
    if (popupKeepOpen) return true;
    var st = window.OmegaPopup && window.OmegaPopup.state;
    if (st && st.popupKeepOpen) return true;
    if (st && st['-popupKeepOpen']) return true;
    return popupKeepOpenOption === true;
  }

  // Live-sync the "keep popup open" flag: Chrome MV3 popups are often opened
  // right after the option was toggled in the settings, and the background
  // state mirror can be stale/missing (ephemeral service worker). Listening to
  // storage changes keeps popupKeepOpenOption current while the popup is open.
  try {
    chrome.storage.onChanged.addListener(function(changes, area) {
      if (area !== 'local' || !changes || !('-' + 'popupKeepOpen' in changes)) return;
      popupKeepOpenOption = !!changes['-popupKeepOpen'].newValue;
    });
  } catch (e) {}

  // Resolve the stored "keep popup open" option BEFORE acting. On a fresh
  // Chrome popup the async load at open may not have landed yet when the user
  // clicks a profile — a just-in-time read makes the decision deterministic.
  function ensureKeepOpenOption(cb) {
    if (popupKeepOpenOption !== null) { cb(); return; }
    try {
      chrome.storage.local.get('-popupKeepOpen', function(result) {
        popupKeepOpenOption = !!(result && result['-popupKeepOpen']);
        cb();
      });
    } catch (e) {
      popupKeepOpenOption = false;
      cb();
    }
  }

  function reapplyDomain() {
    var info = window.OmegaPopup && window.OmegaPopup.pageInfo;
    if (!info || !info.domain) return;
    document.querySelectorAll('.om-page-domain').forEach(function(el) {
      el.textContent = info.domain;
    });
  }

  function schedulePopupRefresh() {
    reapplyDomain();
    setTimeout(function() {
      if (typeof OmegaPopup.refreshPopupData === 'function') {
        OmegaPopup.refreshPopupData();
      } else if (typeof OmegaPopup.refreshActiveProfile === 'function') {
        OmegaPopup.refreshActiveProfile();
      }
    }, 250);
  }

  function applyProfile(profileName) {
    $script.ready(['om-target', 'om-state'], function() {
      ensureKeepOpenOption(function() {
        if (shouldKeepPopupOpen()) popupKeepOpen = true;
        if (popupKeepOpen) {
          OmegaTargetPopup.applyProfile(profileName, null);
          moveActiveHalo(profileName);
          if (window.OmegaPopup) {
            OmegaPopup.lastAppliedProfile = profileName;
            if (typeof OmegaPopup.cacheActiveProfile === 'function') OmegaPopup.cacheActiveProfile(profileName);
            // Deterministic TWO-WAY "Add condition" visibility, decided from the
            // clicked profile's own type (availableProfiles is already loaded,
            // so there is no async state race): SwitchProfile -> show, any other
            // type -> hide. A later stale refresh must not override this, so
            // updateOtherItems skips the button while lastAppliedProfile is set.
            var st = OmegaPopup.state;
            var p = st && st.availableProfiles && st.availableProfiles['+' + profileName];
            if (p) {
              var isSwitch = p.profileType === 'SwitchProfile';
              var ar = document.querySelector('.om-nav-addrule');
              if (ar) ar.classList.toggle('om-hidden', !isSwitch);
              if (!isSwitch) document.getElementById('js-addrule').href = '#';
            }
          }
          schedulePopupRefresh();
        } else {
          OmegaTargetPopup.applyProfile(profileName, closePopup);
          if (window.OmegaPopup && typeof OmegaPopup.cacheActiveProfile === 'function') {
            OmegaPopup.cacheActiveProfile(profileName);
          }
        }
      });
    });
  }

  function setDefaultProfile(profileName, defaultProfileName) {
    $script.ready('om-target', function() {
      ensureKeepOpenOption(function() {
        if (shouldKeepPopupOpen()) {
          OmegaTargetPopup.setDefaultProfile(profileName, defaultProfileName);
          schedulePopupRefresh();
        } else {
          OmegaTargetPopup.setDefaultProfile(profileName, defaultProfileName,
            closePopup);
        }
      });
    });
  }

  function addTempRule(domain, profileName) {
    $script.ready('om-target', function() {
      ensureKeepOpenOption(function() {
        if (shouldKeepPopupOpen()) {
          OmegaTargetPopup.addTempRule(domain, profileName);
          schedulePopupRefresh();
        } else {
          OmegaTargetPopup.addTempRule(domain, profileName, closePopup);
        }
      });
    });
  }

  function removeDomainRule(e) {
    var domain, profileName;
    if (e && e.preventDefault) e.preventDefault();
    if (e && e.domain) {
      domain = e.domain;
      profileName = e.profileName;
    } else {
      var info = window.OmegaPopup && window.OmegaPopup.pageInfo;
      domain = info && info.domain;
      profileName = info && info.tempRuleProfileName;
    }
    if (!domain || !profileName) return;
    $script.ready('om-target', function() {
      if (shouldKeepPopupOpen()) {
        OmegaTargetPopup.addTempRule(domain, profileName, -1);
        schedulePopupRefresh();
      } else {
        OmegaTargetPopup.addTempRule(domain, profileName, -1, closePopup);
      }
    });
  }

  function resetProfileOrderFromSettings() {
    // The settings order lives in the saved options as "-profileOrder"
    // (persisted only when the user applies changes in the options page).
    chrome.storage.local.get('-profileOrder', function(result) {
      var order = result && result['-profileOrder'];
      order = (order && order.length) ? order.slice() : [];
      if (typeof OmegaPopup.setProfileOrder === 'function') {
        OmegaPopup.setProfileOrder(order);
      } else {
        chrome.storage.local.set({ popupProfileOrder: order });
      }
    });
  }

  function showTempRuleDropdown(e) {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    var item = document.querySelector('.om-nav-temprule');
    if (!item) return;
    // Close every OTHER open dropdown but NOT this one — the real toggle below
    // force-rebuilds and force-OPENS it, so a stale `om-open` left on it by an
    // in-place dropdown rebuild (after a reorder) can never make a click just
    // close it instead of opening it.
    document.querySelectorAll('.om-open').forEach(function(el) {
      if (el !== item) el.classList.remove('om-open');
    });
    if (typeof OmegaPopup.showTempRuleDropdown === 'function') {
      OmegaPopup.showTempRuleDropdown();
    } else {
      item.classList.add('om-open');
    }
  }
})();
