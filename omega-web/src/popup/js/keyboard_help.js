(function() {
  var keyForId = {
    'js-direct': '0',
    'js-system': 'S',
    'js-external': 'E',
    'js-addrule': 'A',
    'js-temprule': 'T',
    'js-nav-settings': 'O',
    'js-reqinfo': 'R'
  }
  Object.keys(keyForId).forEach(function (id) {
    showHelp(id, keyForId[id]);
  });

  for (var i = 1; i <= 9; i++) {
    showHelp('js-profile-' + i, '' + i);
  }

  return;

  function showHelp(id, key) {
    var element = document.getElementById(id);
    if (!element) return;
    if (!element.querySelector('.om-keyboard-help')) {
      var span = document.createElement('span');
      span.classList.add('om-keyboard-help');
      span.textContent = key;
      // Try to find the profile icon area to insert after
      var reference = element.querySelector('.glyphicon, .material-symbols-outlined, .om-profile-icon, .om-icon-btn');
      if (reference) {
        reference.parentNode.insertBefore(span, reference.nextSibling);
      } else {
        // Fallback: prepend to the element
        element.insertBefore(span, element.firstChild);
      }
    }
  }
})();
