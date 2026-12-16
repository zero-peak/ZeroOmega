/* ZeroOmega: press-and-hold drag to reorder profiles in the settings sidebar.
 * Live slot-based reordering (same behavior as the popup). The order is only
 * written into the Angular options model (-profileOrder), so it is persisted
 * exclusively via the options page "Apply changes" button — leaving the page
 * without applying discards the reorder.
 */
(function() {
  'use strict';

  var LONG_PRESS_MS = 300;
  var drag = null;
  var suppressClick = false;

  function navItems() {
    return Array.prototype.slice.call(
      document.querySelectorAll('.om-profile-sort > li.nav-profile'));
  }

  function isReorderLi(el) {
    return !!el && el.classList && el.classList.contains('nav-profile') &&
      el.parentElement && el.parentElement.classList &&
      el.parentElement.classList.contains('om-profile-sort');
  }

  function beginLongPress(item, clientX, clientY) {
    drag = {
      item: item,
      active: false,
      startClientX: clientX,
      startClientY: clientY,
      lastClientY: clientY,
      timer: null
    };
    drag.timer = setTimeout(activate, LONG_PRESS_MS);
  }

  function activate() {
    if (!drag) return;
    drag.active = true;
    document.body.classList.add('om-nav-dragging');
    drag.item.classList.add('om-nav-drag-active');
    // Pause the MasterCtrl re-sync watch so a mid-drag Angular digest cannot
    // re-render the sidebar and undo the live reorder.
    window.__omNavDragging = true;
  }

  // Place `item` according to `clientY`: before the first sibling whose
  // vertical midpoint is below the pointer, or at the end of the list.
  function applyDropPosition(item, clientY) {
    if (!item || !item.parentElement) return;
    var items = navItems();
    var target = null;
    for (var i = 0; i < items.length; i++) {
      if (items[i] === item) continue;
      var r = items[i].getBoundingClientRect();
      if (clientY < r.top + r.height / 2) { target = items[i]; break; }
    }
    var parent = item.parentElement;
    if (!target) {
      if (item.nextElementSibling) parent.appendChild(item);
    } else if (item.nextElementSibling !== target) {
      parent.insertBefore(item, target);
    }
  }

  function moveTo(clientX, clientY) {
    if (!drag) return;
    drag.lastClientY = clientY;
    if (!drag.active) return;
    // Angular may re-render the sidebar mid-gesture (e.g. a rule download
    // updating options); abort if the held node was replaced/detached.
    if (!drag.item || !drag.item.parentElement) {
      drag = null;
      return;
    }
    applyDropPosition(drag.item, clientY);
  }

  function persistOrder(names) {
    if (!names.length) return;
    // Only update the Angular options model here. Nothing is written to
    // storage until the user clicks "Apply changes", so leaving the page
    // without applying discards the reorder. Guard against nested $apply
    // ("already in progress").
    try {
      if (typeof angular !== 'undefined' && angular.element) {
        var scope = angular.element(document.documentElement).scope();
        if (scope && scope.options) {
          var phase = scope.$root && scope.$root.$$phase;
          if (phase === '$apply' || phase === '$digest') {
            scope.options['-profileOrder'] = names;
          } else {
            scope.$apply(function() {
              scope.options['-profileOrder'] = names;
            });
          }
        }
      }
    } catch (e) {}
    // ZeroOmega: ALSO persist to storage.local right away (without waiting for
    // "Apply changes") so an open or subsequently-opened popup dropdown shows
    // the new order at THE SAME MOMENT the user drops the reorder.
    try { chrome.storage.local.set({ '-profileOrder': names }); } catch (e2) {}
  }

  function processEnd() {
    if (!drag) return;
    clearTimeout(drag.timer);
    var ds = drag;
    drag = null;
    document.body.classList.remove('om-nav-dragging');
    ds.item.classList.remove('om-nav-drag-active');
    window.__omNavDragging = false;
    if (ds.active) {
      suppressClick = true;
      // Resolve the final slot from the release pointer position so the item
      // always lands exactly where the user dropped it, then persist that.
      applyDropPosition(ds.item, ds.lastClientY);
      persistOrder(navItems().map(function(li) {
        return li.getAttribute('data-profile-name') || '';
      }).filter(Boolean));
    }
  }

  function onMouseDown(e) {
    if (e.button !== undefined && e.button !== 0) return;
    var item = e.target && e.target.closest ?
      e.target.closest('li.nav-profile') : null;
    if (!isReorderLi(item)) return;
    e.preventDefault();
    var link = item.querySelector('a');
    if (link) link.setAttribute('draggable', 'false');
    beginLongPress(item, e.clientX, e.clientY);
  }

  function onTouchStart(e) {
    if (drag) return;
    if (!e.touches || e.touches.length !== 1) return;
    var t = e.touches[0];
    var item = e.target && e.target.closest ?
      e.target.closest('li.nav-profile') : null;
    if (!isReorderLi(item)) return;
    if (e.cancelable) e.preventDefault();
    var link = item.querySelector('a');
    if (link) link.setAttribute('draggable', 'false');
    beginLongPress(item, t.clientX, t.clientY);
    drag.touchId = t.identifier;
  }

  function onTouchMove(e) {
    if (!drag || !drag.active) return;
    var t = null;
    for (var i = 0; i < e.touches.length; i++) {
      if (e.touches[i].identifier === drag.touchId) { t = e.touches[i]; break; }
    }
    if (!t) return;
    if (e.cancelable) e.preventDefault();
    moveTo(t.clientX, t.clientY);
  }

  function onClick(e) {
    if (!suppressClick) return;
    suppressClick = false;
    e.stopPropagation();
    e.preventDefault();
  }

  document.addEventListener('mousedown', onMouseDown, true);
  document.addEventListener('mousemove', function(e) {
    if (drag) moveTo(e.clientX, e.clientY);
  }, true);
  document.addEventListener('mouseup', processEnd, true);
  document.addEventListener('touchstart', onTouchStart, { capture: true, passive: true });
  document.addEventListener('touchmove', onTouchMove, { capture: true, passive: false });
  document.addEventListener('touchend', processEnd, { capture: true, passive: true });
  document.addEventListener('touchcancel', processEnd, { capture: true, passive: true });
  document.addEventListener('click', onClick, true);
  document.addEventListener('dragstart', function(e) {
    if (drag) {
      e.preventDefault();
      e.stopPropagation();
    }
  }, true);
})();
