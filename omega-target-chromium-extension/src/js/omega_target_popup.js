function callBackgroundNoReply(method, args, cb) {
  chrome.runtime.sendMessage({
    method: method,
    args: args,
    noReply: true,
    refreshActivePage: true,
  });
  if (cb) return cb();
}

function callBackground(method, args, cb) {
  chrome.runtime.sendMessage({
    method: method,
    args: args,
  }, function(response) {
    if (chrome.runtime.lastError != null)
      return cb && cb(chrome.runtime.lastError)
    if (response.error) return cb && cb(response.error)
    return cb && cb(null, response.result)
  });
}

var requestInfoCallback = null;

OmegaTargetPopup = {
  getState: function (keys, cb) {
    callBackground('getState', [keys], cb);
    return;
  },
  setState: function (name, value, cb){
    var newItem = {};
    newItem[name] = value
    callBackground('setState', [newItem], cb);
    return;
  },
  applyProfile: function (name, cb) {
    callBackgroundNoReply('applyProfile', [name], cb);
  },
  openOptions: function (hash, cb) {
    var options_url = chrome.runtime.getURL('options.html');
    console.log('open options.....')

    chrome.tabs.query({
      url: options_url
    }, function(tabs) {
      if (!chrome.runtime.lastError && tabs && tabs.length > 0) {
        var props = {
          active: true
        };
        if (hash) {
          var url = options_url + hash;
          props.url = url;
        }
        chrome.tabs.update(tabs[0].id, props);
        if (cb) cb();
      } else {
        chrome.tabs.create({
          url: options_url
        }, function () {
          if (cb) cb();
        });
      }
    });
  },
  getActivePageInfo: function(cb) {
    chrome.tabs.query({active: true, lastFocusedWindow: true}, function (tabs) {
      if (tabs.length === 0) { return cb(); }
      var tab = tabs[0];
      // Pass only the tabId: the background resolves the current (possibly
      // in-flight) URL from its own navigation cache, which is updated the
      // moment a navigation starts — more reliable than a popup-side url that
      // may still hold the previous page while a new site is loading.
      callBackground('getPageInfo', [{tabId: tab.id}], cb);
    });
  },
  setDefaultProfile: function(profileName, defaultProfileName, cb) {
    callBackgroundNoReply('setDefaultProfile',
      [profileName, defaultProfileName], cb);
  },
  addCondition: function(condition, profileName, cb){
    callBackground('addCondition', [condition, profileName], cb)
  },
  getTempRules: function(cb){
    callBackground('getTempRules', [], cb);
  },
  addTempRule: function(domain, profileName, toggle, cb) {
    if (typeof toggle == 'function') {
      cb = toggle;
      toggle = null;
    }
    callBackgroundNoReply('addTempRule', [domain, profileName, toggle], cb);
  },
  openManage: function(domain, profileName, cb) {
    // "Manage extension": Chromium opens the extension's card in the manager. Firefox
    // refuses chrome:// URLs and about:addons too ("Illegal URL", see the probe note in
    // popup/js/loader.js), so there it lands on the extension's own settings page.
    var done = function () { if (typeof cb === 'function') cb(); };
    var isFF = false;
    try { isFF = typeof browser !== 'undefined' && !!browser.runtime.getBrowserInfo; } catch (e) {}
    if (isFF) {
      var fallback = function () {
        try {
          var pr = chrome.runtime.openOptionsPage();
          if (pr && typeof pr.then === 'function') { pr.then(done, done); return; }
        } catch (e) {}
        done();
      };
      try {
        var pending = browser.tabs.create({url: 'about:addons'});
        if (pending && typeof pending.then === 'function') {
          pending.then(done, fallback);
          return;
        }
      } catch (e) {}
      fallback();
      return;
    }
    chrome.tabs.create({
      url: 'chrome://extensions/?id=' + chrome.runtime.id,
    }, done);
  },
  getMessage: chrome.i18n.getMessage.bind(chrome.i18n),
};
