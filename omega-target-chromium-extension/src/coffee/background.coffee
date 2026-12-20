OmegaTargetCurrent = Object.create(OmegaTargetChromium)
Promise = OmegaTargetCurrent.Promise
Promise.longStackTraces()

OmegaTargetCurrent.Log = Object.create(OmegaTargetCurrent.Log)
Log = OmegaTargetCurrent.Log


BUILTINSYNCKEY = 'zeroOmegaSync'

# --- Advanced diagnostics log -------------------------------------------
# Ring buffer of proxy/routing events, kept in browser storage so the options
# page can copy or export it. Everything no-ops while it is disabled.
# Firefox suspends its background page, so events raised before the stored
# state has been read are buffered and flushed as soon as it is known.
DIAG_KEY = 'zeroOmega.diagnostics'
DIAG_MAX = 500
DIAG_PENDING_MAX = 100
diag = {enabled: false, entries: [], startedAt: 0}
diagLoaded = false
diagPending = []
routeSeen = {}

storageApi = ->
  try
    return browser.storage if browser?.storage?.local
  catch e
    null
  try
    return chrome.storage
  catch e
    null

saveDiag = ->
  api = storageApi()
  return null unless api?.local
  try
    o = {}
    o[DIAG_KEY] = diag
    api.local.set(o)
  catch e
    null

pushDiagEntry = (entry) ->
  diag.entries.push entry
  if diag.entries.length > DIAG_MAX
    diag.entries.splice(0, diag.entries.length - DIAG_MAX)

logEvent = (level, code, message, extra) ->
  return unless diag.enabled
  entry =
    t: Date.now()
    level: level
    code: code
    msg: if message? then String(message) else ''
  entry.data = extra if extra?
  unless diagLoaded
    diagPending.push entry
    if diagPending.length > DIAG_PENDING_MAX
      diagPending.splice(0, diagPending.length - DIAG_PENDING_MAX)
    return
  pushDiagEntry entry
  saveDiag()

# One line per host per minute, so ordinary browsing cannot flood the buffer.
logRoute = (url, decision, extra) ->
  return unless diag.enabled and url
  host = ''
  try
    host = new URL(url).host
  catch e
    host = String(url)
  return unless host
  now = Date.now()
  return if routeSeen[host] and now - routeSeen[host] < 60000
  routeSeen = {} if Object.keys(routeSeen).length > 300
  routeSeen[host] = now
  logEvent('info', 'route:' + decision, host, extra)

# Chromium applies a PAC script inside the browser, so there is no onRequest
# hook. Sample first-seen hosts through webRequest instead, and only register
# the listener while logging is on (it would otherwise wake the worker for
# every request).
requestLogger = null
updateRequestLogger = ->
  hasHook = false
  try
    hasHook = !!browser?.proxy?.onRequest
  catch e
    hasHook = false
  wr = chrome.webRequest?.onBeforeRequest
  if diag.enabled and not hasHook and not requestLogger and wr
    requestLogger = (details) ->
      logRoute(details.url, 'request',
        {type: details.type, tabId: details.tabId})
    try
      wr.addListener requestLogger, {urls: ['<all_urls>']}
  else if (not diag.enabled or hasHook) and requestLogger
    try
      wr?.removeListener requestLogger
    requestLogger = null
  return

envSnapshot = ->
  try
    m = chrome.runtime.getManifest()
    manifest =
      version: m.version
      permissions: m.permissions
      hostPermissions: m.host_permissions
  catch e
    manifest = null
  {
    manifest: manifest
    hasProxyApi: !!chrome?.proxy?.settings
    hasBrowserProxyApi: !!browser?.proxy?.settings
    proxyOnRequest: !!browser?.proxy?.onRequest
    userAgent: (try navigator?.userAgent) or ''
  }

loadDiag = (cb) ->
  api = storageApi()
  done = ->
    diagLoaded = true
    if diag.enabled and diagPending.length
      for entry in diagPending
        pushDiagEntry entry
      saveDiag()
    diagPending = []
    try
      cb?(diag)
    catch e
      null
    return
  unless api?.local
    done()
    return
  try
    api.local.get DIAG_KEY, (res) ->
      d = res and res[DIAG_KEY]
      if d
        diag.enabled = !!d.enabled
        diag.entries = if Array.isArray(d.entries) then d.entries else []
        diag.startedAt = d.startedAt or 0
      done()
  catch e
    done()

loadDiag (state) ->
  updateRequestLogger()
  logEvent('info', 'startup:ready', 'background started',
    logging: state.enabled
    env: envSnapshot())
  return

try
  self.OmegaDiag =
    log: logEvent
    route: logRoute
    state: -> diag
catch e
  null

try
  changed = browser?.storage?.onChanged or chrome.storage.onChanged
  changed.addListener (changes, area) ->
    return unless area == 'local' and changes and changes[DIAG_KEY]
    prev = diag.enabled
    nv = changes[DIAG_KEY].newValue or {}
    diag.enabled = !!nv.enabled
    diag.entries = if Array.isArray(nv.entries) then nv.entries else []
    diag.startedAt = nv.startedAt or 0
    try options?.setLogIndicator?(diag.enabled) catch e then null
    updateRequestLogger()
    if diag.enabled and not prev
      logEvent('info', 'logging:resume', 'logging active in background',
        env: envSnapshot())
catch e
  null

try
  chrome.proxy?.settings?.onChange?.addListener (details) ->
    logEvent('info', 'proxy:change', 'browser proxy settings changed',
      level: (details and details.levelOfControl) or ''
      mode: (details and details.value and
        (details.value.mode or details.value.proxyType)) or '')
catch e
  null

try
  self.addEventListener 'error', (ev) ->
    logEvent('error', 'runtime:error', (ev and ev.message) or 'runtime error',
      file: (ev and ev.filename) or ''
      line: (ev and ev.lineno) or 0)
  self.addEventListener 'unhandledrejection', (ev) ->
    reason = ev and ev.reason
    logEvent('error', 'runtime:rejection',
      (reason and reason.message) or String(reason or 'unhandled rejection'))
catch e
  null

globalThis.isBrowserRestart = false
restartWaiters = []
chrome.runtime.onStartup.addListener ->
  globalThis.isBrowserRestart = true
  waiters = restartWaiters
  restartWaiters = []
  waiters.forEach (w) -> w(true)

# runtime.onStartup is dispatched AFTER this script finishes evaluating, while
# options.init() runs at top level - so a plain flag read raced with the event
# and the configured startup profile was applied on some restarts and not on
# others. Answer as a promise: resolve at once if the event already arrived,
# otherwise wait a short moment for it. Only consulted when a startup profile
# is configured.
restartDecision = null
startupCheck = ->
  return true if globalThis.isBrowserRestart
  restartDecision ?= new Promise (resolve) ->
    done = false
    finish = (value) ->
      return if done
      done = true
      resolve(value)
    restartWaiters.push -> finish(true)
    setTimeout (-> finish(false)), 400
  restartDecision
options = null



chrome.contextMenus?.onClicked.addListener((info, tab) ->
  options?.ready.then( ->
    switch info.menuItemId
      when 'inspectPage', 'inspectLink', 'inspectElement', 'inspectFrame'
        options._inspect.inspect(info, tab)
  )
)

upgradeMigrateFn = (details) ->
  if details.reason is 'install'
    options.ready.then( ->
      console.log('fresh install:', details)
    )
  if details.reason is 'update'
    manifest = chrome.runtime.getManifest()
    currentVersion = manifest.version
    previousVersion = details.previousVersion
    if compareVersions.compare currentVersion, previousVersion, '>'
      if compareVersions.compare '3.3.0', currentVersion, '>'
        options.ready.then( ->
          chrome.storage.sync.clear()
          chrome.storage.local.clear()
          idbKeyval.clear()
        )
      else
        switch currentVersion
          when '3.3.10'
            options.ready.then( ->
              # TODO check
              true
            )
          when '3.3.11'
            options.ready.then( ->
              # TODO clear all disabled syncOptions
              true
            )
chrome.runtime.onInstalled.addListener( (details) ->
  setTimeout(->
    upgradeMigrateFn(details)
  , 2)
)

dispName = (name) -> chrome.i18n.getMessage('profile_' + name) || name

zeroBackground = (zeroStorage, opts) ->
  unhandledPromises = []
  unhandledPromisesId = []
  unhandledPromisesNextId = 1
  Promise.onPossiblyUnhandledRejection (reason, promise) ->
    Log.error("[#{unhandledPromisesNextId}] Unhandled rejection:\n", reason)
    unhandledPromises.push(promise)
    unhandledPromisesId.push(unhandledPromisesNextId)
    unhandledPromisesNextId++
  Promise.onUnhandledRejectionHandled (promise) ->
    index = unhandledPromises.indexOf(promise)
    Log.log("[#{unhandledPromisesId[index]}] Rejection handled!", promise)
    unhandledPromises.splice(index, 1)
    unhandledPromisesId.splice(index, 1)

  iconCache = {}
  drawContext = null
  drawError = null
  drawIcon = (resultColor, profileColor) ->
    cacheKey = "omega+#{resultColor ? ''}+#{profileColor}"
    icon = iconCache[cacheKey]
    return icon if icon
    try
      if not drawContext?
        canvas = new OffscreenCanvas(300, 300)
        drawContext = canvas.getContext('2d',  { willReadFrequently: true })

      icon = {}
      for size in [16, 19, 24, 32, 38]
        drawContext.scale(size, size)
        drawContext.clearRect(0, 0, 1, 1)
        if resultColor?
          drawOmega drawContext, resultColor, profileColor
        else
          drawOmega drawContext, profileColor
        drawContext.setTransform(1, 0, 0, 1, 0, 0)
        icon[size] = drawContext.getImageData(0, 0, size, size)
        if icon[size].data[3] == 255
          # Some browsers may replace the image data
          # with a opaque white image to
          # resist fingerprinting. In that case the icon cannot be drawn.
          throw new Error(
            'Icon drawing blocked by privacy.resistFingerprinting.')
    catch e
      if not drawError?
        drawError = e
        Log.error(e)
        Log.error('Profile-colored icon disabled. Falling back to static icon.')
      icon = null

    return iconCache[cacheKey] = icon

  charCodeUnderscore = '_'.charCodeAt(0)
  isHidden = (name) -> (name.charCodeAt(0) == charCodeUnderscore and
    name.charCodeAt(1) == charCodeUnderscore)


  actionForUrl = (url, opts = {}) ->
    options.ready.then(->
      request = OmegaPac.Conditions.requestFromUrl(url)
      options.matchProfile(request)
    ).then(({profile, results}) ->
      current = options.currentProfile()
      currentName = dispName(current.name)
      if current.profileType == 'VirtualProfile'
        realCurrentName = current.defaultProfileName
        currentName += " [#{dispName(realCurrentName)}]"
        current = options.profile(realCurrentName)
      details = ''
      direct = false
      attached = false
      prefix = ''
      condition2Str = (condition) ->
        condition.pattern || OmegaPac.Conditions.str(condition)
      for result in results
        if Array.isArray(result)
          if not result[1]?
            attached = false
            name = result[0]
            if name[0] == '+'
              name = name.substr(1)
            if isHidden(name)
              attached = true
            else if name != realCurrentName
              details +=
                chrome.i18n.getMessage 'browserAction_defaultRuleDetails'
              details += " => #{dispName(name)}\n"
          else if result[1].length == 0
            if result[0] == 'DIRECT'
              details += chrome.i18n.getMessage('browserAction_directResult')
              details += '\n'
              direct = true
            else
              details += "#{result[0]}\n"
          else if typeof result[1] == 'string'
            details += "#{result[1]} => #{result[0]}\n"
          else
            condition = condition2Str(result[1].condition ? result[1])
            details += "#{condition} => "
            if result[0] == 'DIRECT'
              details += chrome.i18n.getMessage('browserAction_directResult')
              details += '\n'
              direct = true
            else
              details += "#{result[0]}\n"
        else if result.profileName
          if result.isTempRule
            details += chrome.i18n.getMessage('browserAction_tempRulePrefix')
            prefix = chrome.i18n.getMessage('browserAction_tempRulePrefix')
          else if attached
            details += chrome.i18n.getMessage('browserAction_attachedPrefix')
            prefix = chrome.i18n.getMessage('browserAction_attachedPrefix')
            attached = false
          condition = result.source ? condition2Str(result.condition)
          details += "#{condition} => #{dispName(result.profileName)}\n"

      if not details
        details = options.printProfile(current)

      resultColor = profile.color
      profileColor = current.color

      icon = null
      if direct
        resultColor = options.profile('direct').color
        profileColor = profile.color
      else if profile.name == current.name and options.isCurrentProfileStatic()
        resultColor = profileColor = profile.color
        unless opts.skipIcon
          icon = drawIcon(profile.color)
      else
        resultColor = profile.color
        profileColor = current.color

      unless opts.skipIcon
        icon ?= drawIcon(resultColor, profileColor)

      shortTitle = 'Omega: ' + currentName # TODO: I18n.
      if profile.name != currentName
        shortTitle += ' => ' + profile.name # TODO: I18n.
      if options._options['-showResultProfileOnActionBadgeText']
        badgeText = profile.name or ''
        if profile.builtin
          badgeText = dispName(profile.name + '_badge_text')
        badgeText = badgeText.substring(0, 4)

      return {
        title: chrome.i18n.getMessage('browserAction_titleWithResult', [
          currentName
          dispName(profile.name)
          details
        ])
        currentName: currentName,
        name: dispName(profile.name)
        profile: profile
        badgeText: badgeText
        shortTitle: shortTitle
        prefix: prefix
        icon: icon
        resultColor: resultColor
        profileColor: profileColor
      }
    ).catch -> return null


  storage = new OmegaTargetCurrent.Storage('local')
  state = new OmegaTargetCurrent.BrowserStorage(zeroStorage, 'omega.local.')

  if chrome?.storage?.sync or browser?.storage?.sync
    syncStorage = new OmegaTargetCurrent.SyncStorage('sync', state)
    builtInSyncStorage = new OmegaTargetCurrent.Storage('sync')
    sync = new OmegaTargetCurrent.OptionsSync(
      syncStorage, builtInSyncStorage, state
    )
    sync.transformValue = OmegaTargetCurrent.Options.transformValueForSync

  proxyImpl = OmegaTargetCurrent.proxy.getProxyImpl(Log)
  state.set({proxyImplFeatures: proxyImpl.features})
  options = new OmegaTargetCurrent.Options(storage, state, Log, sync,
    proxyImpl)

  options._actionForUrl = actionForUrl

  # ===== ZeroOmega patch: per-profile custom rules =====
  # Each profile can carry a `customRules` array of per-site (domain) rules:
  #   { condition: {conditionType:'HostWildcardCondition', pattern:'*.example.com'},
  #     profileName: 'TargetProfile' }
  # The ACTIVE profile's customRules drive the temp profile, so per-site
  # proxy/direct decisions are remembered per profile and survive restarts.
  options._syncTempFromCustomRules = (profile) ->
    rules = (profile and profile.customRules) or []
    unless rules.length
      @_tempProfile = null
      @_tempProfileRules = {}
      @_tempProfileRulesByProfile = {}
      @_tempProfileActive = false
      return
    @_tempProfile ?= OmegaPac.Profiles.create('', 'SwitchProfile')
    @_tempProfile.color = profile.color
    @_tempProfile.defaultProfileName = profile.name
    @_tempProfile.rules = []
    @_tempProfileRules = {}
    @_tempProfileRulesByProfile = {}
    for r in rules
      continue unless r and r.profileName
      rule =
        condition: r.condition
        profileName: r.profileName
        isTempRule: true
      @_tempProfile.rules.push(rule)
      domain = if r.condition and r.condition.pattern
        String(r.condition.pattern).replace(/^\*\./, '')
      else
        null
      @_tempProfileRules[domain] = rule if domain
      key = OmegaPac.Profiles.nameAsKey(r.profileName)
      @_tempProfileRulesByProfile[key] ?= []
      @_tempProfileRulesByProfile[key].push(rule)
    OmegaPac.Profiles.updateRevision(@_tempProfile)

  # Per-profile addTempRule: store the decision in the ACTIVE profile's
  # customRules (persisted with the profile), then re-apply.
  options.addTempRule = (domain, profileName, toggle) ->
    self = this
    return Promise.resolve() unless self._currentProfileName
    target = OmegaPac.Profiles.byName(profileName, self._options)
    unless target
      return Promise.reject(new Error('ProfileNotExist: ' + profileName))
    active = self.currentProfile()
    return Promise.resolve() unless active
    active.customRules ?= []
    rules = active.customRules
    idx = -1
    for rule, i in rules
      pat = rule.condition and rule.condition.pattern
      if pat == '*.' + domain or pat == domain
        idx = i
        break
    existing = if idx >= 0 then rules[idx] else null
    if toggle
      return Promise.resolve() if existing and toggle == 1
      return Promise.resolve() if not existing and toggle == -1
    changed = 0
    if existing
      if existing.profileName != profileName
        existing.profileName = profileName
        changed = 1
      else
        rules.splice(idx, 1)
        changed = -1
    else
      rules.push
        condition:
          conditionType: 'HostWildcardCondition'
          pattern: '*.' + domain
        profileName: profileName
        isTempRule: true
      changed = 1
    return Promise.resolve() unless changed
    OmegaPac.Profiles.updateRevision(active)
    changes = {}
    changes[OmegaPac.Profiles.nameAsKey(active)] = active
    self._setOptions(changes).then ->
      self.applyProfile(self._currentProfileName)

  # Cascade: when a profile is removed, drop customRules in other profiles
  # that reference it. (Rename cascade is handled in _replaceRefChanges.)
  _origSetOptions = options._setOptions
  options._setOptions = (changes, args) ->
    try
      removedNames = []
      for own key of changes
        if key.charAt(0) == '+' and typeof changes[key] == 'undefined'
          removedNames.push(key.substring(1))
      if removedNames.length
        self = this
        OmegaPac.Profiles.each self._options, (pkey, p) ->
          return unless p.customRules and p.customRules.length
          return if removedNames.indexOf(p.name) >= 0
          before = p.customRules.length
          p.customRules = p.customRules.filter (r) ->
            r and removedNames.indexOf(r.profileName) < 0
          if p.customRules.length != before
            OmegaPac.Profiles.updateRevision(p)
            changes[OmegaPac.Profiles.nameAsKey(p)] = p
    catch e
      Log.error('customRules delete-cascade failed', e)
    _origSetOptions.call(this, changes, args)

  # ZeroOmega patch: restore per-profile custom rules on apply. applyProfile (in
  # omega_target) activates this._tempProfile whenever it is non-null, so
  # rebuild it from the target profile's persisted customRules right before
  # applying. Without this hook the persisted per-site rules were never
  # re-applied after a browser restart.
  _origApplyProfile = options.applyProfile
  options.applyProfile = (name, applyOpts) ->
    try
      _p = OmegaPac.Profiles.byName(name, this._options)
      this._syncTempFromCustomRules(_p) if _p
    catch e
      Log.error('customRules apply-sync failed', e)
    _origApplyProfile.call(this, name, applyOpts)
  # ===== end ZeroOmega patch =====

  # ===== ZeroOmega: deterministic proxy controller =====
  # Single authority for chrome.proxy.settings mutations: one serialized
  # queue, a monotonic generation, a persisted desired/applied record, an
  # applied-state verification step and startup reconciliation. Every other
  # surface (popup, options, diagnostics) observes PROXY_STATUS_KEY instead of
  # guessing what is applied.
  PROXY_STATUS_KEY = 'zeroOmega.proxyStatus'

  proxyController = do ->
    status =
      state: 'idle'               # idle | applying | applied | failed | external
      desiredProfile: ''
      desiredRevision: 0
      appliedProfile: ''
      appliedRevision: 0
      appliedSig: ''
      appliedAt: 0
      appliedMode: ''
      levelOfControl: ''
      lastApplyStarted: 0
      lastApplyCompleted: 0
      lastApplyError: null
      pacHash: ''
      platform: if chrome?.proxy?.settings?.set? then 'chromium' else 'other'

    queue = []
    seq = 0
    running = false
    listeners = []

    snapshot = -> JSON.parse(JSON.stringify(status))

    persist = ->
      try
        o = {}
        o[PROXY_STATUS_KEY] = snapshot()
        chrome.storage.local.set(o)
      catch e
        null
      for cb in listeners.slice()
        try cb(status) catch e then null

    # Applied-state carried over from an earlier worker lifetime.
    ready = new Promise (resolve) ->
      try
        chrome.storage.local.get PROXY_STATUS_KEY, (res) ->
          prev = res and res[PROXY_STATUS_KEY]
          if prev and prev.appliedProfile
            status.appliedProfile = prev.appliedProfile or ''
            status.appliedRevision = prev.appliedRevision or 0
            status.appliedSig = prev.appliedSig or ''
            status.appliedAt = prev.appliedAt or 0
            status.appliedMode = prev.appliedMode or ''
            status.levelOfControl = prev.levelOfControl or ''
            status.pacHash = prev.pacHash or ''
          resolve(status)
      catch e
        resolve(status)

    hashString = (str) ->
      h = 5381
      i = 0
      while i < str.length
        h = ((h << 5) + h + str.charCodeAt(i)) | 0
        i++
      (h >>> 0).toString(16)

    # Identity of what is being applied: the user's profile (name + revision)
    # plus the temporary-rule profile revision when one is active.
    signatureOf = (profile, meta) ->
      m = meta or profile
      s = "#{m.name}@#{m.revision ? 1}"
      if profile and m and profile isnt m
        s += "+#{profile.revision ? 1}"
      s

    origApply = proxyImpl.applyProfile.bind(proxyImpl)

    verify = (profile, meta, opts) ->
      new Promise (resolve) ->
        # Chromium exposes the callback-style chrome.proxy.settings; Firefox
        # only guarantees the promise-based browser.proxy.settings.
        readSettings = null
        if chrome?.proxy?.settings?.get?
          readSettings = (cb) -> chrome.proxy.settings.get {}, cb
        else if browser?.proxy?.settings?.get?
          readSettings = (cb) ->
            try
              browser.proxy.settings.get({}).then(cb, -> cb(null))
            catch e
              cb(null)
        return resolve({ok: false, level: '', mode: '', name: ''}) unless readSettings
        try
          readSettings (details) ->
            lastErr = chrome?.runtime?.lastError
            if lastErr
              return resolve({ok: false, level: '', mode: '', name: '', error: lastErr.message})
            level = (details and details.levelOfControl) or ''
            value = (details and details.value) or {}
            mode = value.mode or value.proxyType or ''
            name = ''
            try
              parsed = proxyImpl.parseExternalProfile(details, options._options)
              name = (parsed and parsed.name) or ''
            catch e
              name = ''
            want = (meta or profile).name
            # What is applied cannot always be read back: Chromium reports a
            # FixedProfile as mode 'fixed_servers' with no PAC header to parse,
            # and Firefox applies the PAC through a data: URL (or proxy.onRequest
            # only), so the name comes back empty. An empty name while this
            # extension is in control means the last successful apply still
            # holds; only a different, readable profile name is a real mismatch.
            #
            # 'controllable_by_this_extension' means nobody applied anything:
            # the browser is on its own default. That is correct ONLY for the
            # System profile (applied by clear(), which returns control); for
            # every other profile it means our settings are gone (browser
            # restart, another extension cleared them) and the apply has to
            # happen again. Accepting it for all profiles made a restarted
            # browser skip the apply while the background believed the profile
            # was live - on Firefox the request listener then had no profile
            # and every request hung forever.
            isSystem = (meta or profile).profileType == 'SystemProfile'
            controlled = if isSystem
              level in ['controllable_by_this_extension',
                'controlled_by_this_extension']
            else if level == 'controlled_by_this_extension'
              true
            else
              # Firefox routes every request through proxy.onRequest, which
              # keeps working even when the browser refuses to store the
              # settings (extension not allowed in private windows). Control
              # then stays "controllable" while the profile is live, so treat
              # it as applied for implementations that decide per request.
              level == 'controllable_by_this_extension' and
                !!proxyImpl.listenerRouting
            resolve
              ok: controlled and (name == want or not name)
              level: level
              mode: mode
              name: name
        catch e
          resolve({ok: false, level: '', mode: '', name: ''})

    applyNow = (item) ->
      Promise.resolve()
        .then ->
          # hash the exact PAC the browser is about to receive (the generator
          # caches per profile+revision, so this is the same string the proxy
          # implementation sets and costs one lookup).
          try
            m = item.meta or item.profile
            if m.profileType not in ['SystemProfile', 'DirectProfile'] and
                not (m.profileType == 'PacProfile' and m.pacUrl and not m.pacScript)
              item.pacHash = hashString(
                proxyImpl.getProfilePacScript(item.profile, m, item.opts))
          catch e
            item.pacHash = ''
          origApply(item.profile, item.meta, item.opts)
        .then -> verify(item.profile, item.meta, item.opts)
        .then (v) ->
          status.levelOfControl = v.level or ''
          status.appliedMode = v.mode or ''
          status.lastApplyCompleted = Date.now()
          logEvent((if v.ok then 'info' else 'warn'), 'apply:verify',
            "#{(item.meta or item.profile).name}: " +
              (if v.ok then 'configuration applied' else 'configuration not confirmed'),
            ok: !!v.ok
            level: v.level or ''
            mode: v.mode or ''
            name: v.name or ''
            error: v.error or '')
          if v.ok
            status.state = 'applied'
            status.appliedProfile = (item.meta or item.profile).name
            status.appliedRevision = item.gen
            status.appliedSig = item.sig
            status.appliedAt = status.lastApplyCompleted
            status.lastApplyError = null
            status.pacHash = item.pacHash or ''
          else if v.level and /^controlled_by_/.test(v.level) and
              v.level != 'controlled_by_this_extension'
            status.state = 'external'
            status.lastApplyError = 'proxy is controlled by ' + v.level
            logEvent('warn', 'apply:external', status.lastApplyError,
              level: v.level)
          else
            status.state = 'failed'
            msg = v.error
            if not msg
              msg = if v.name
                "another profile is applied (#{v.name}) instead of #{status.desiredProfile}"
              else
                "applied configuration does not match #{status.desiredProfile}"
            status.lastApplyError = msg
            logEvent('error', 'apply:failed', msg,
              level: v.level or ''
              mode: v.mode or ''
              name: v.name or '')
          persist()
          snapshot()

    drain = ->
      return if running
      return unless queue.length
      item = queue[queue.length - 1]
      dropped = queue.slice(0, queue.length - 1)
      queue = []
      for d in dropped
        try d.resolve(null) catch e then null
      running = true

      status.desiredProfile = (item.meta or item.profile).name
      status.desiredRevision = item.gen
      status.lastApplyStarted = Date.now()
      status.lastApplyError = null
      status.state = 'applying'
      logEvent('info', 'apply:request', status.desiredProfile,
        revision: status.desiredRevision
        sig: item.sig or '')
      persist()

      ready
        .then ->
          # Always hand the profile to the proxy implementation, even when the
          # persisted record says the same profile was applied before. The
          # record only describes the browser's proxy configuration; the
          # implementation has per-lifetime state too (Firefox's request
          # listener keeps the active profile in memory and answers "pending"
          # until applyProfile runs), and a browser restart or a cleared
          # configuration leaves the browser on its default. Skipping the apply
          # when the record matched is what left a restarted browser unable to
          # load any page until the user picked another profile.
          applyNow(item)
        .then (res) ->
          running = false
          try item.resolve(res) catch e then null
          drain()
        .catch (err) ->
          running = false
          status.state = 'failed'
          status.lastApplyError = (err and err.message) or String(err)
          status.lastApplyCompleted = Date.now()
          logEvent('error', 'apply:exception', status.lastApplyError,
            stack: (err and err.stack) or '')
          persist()
          try item.reject(err) catch e then null
          drain()

    apply = (profile, meta, opts) ->
      new Promise (resolve, reject) ->
        item =
          profile: profile
          meta: meta
          opts: opts
          gen: ++seq
          resolve: resolve
          reject: reject
          sig: ''
          pacHash: ''
        try
          item.sig = signatureOf(profile, meta)
        catch e
          item.sig = ''
        queue.push(item)
        drain()

    proxyImpl.applyProfile = (profile, meta, opts) -> apply(profile, meta, opts)

    api =
      getStatus: snapshot
      onStatus: (cb) -> listeners.push(cb)
      noteExternal: (details) ->
        status.levelOfControl = (details and details.levelOfControl) or ''
        status.state = 'external'
        persist()
      noteApplied: (details) ->
        status.levelOfControl = (details and details.levelOfControl) or ''
        if status.state == 'external'
          status.state = 'applied'
        persist()
      ready: ready
    api
  # ===== end proxy controller =====

  options.initWithOptions(null, startupCheck)

  try
    options.setLogIndicator?(diag.enabled)
  catch e
    null

  options.externalApi = new OmegaTargetCurrent.ExternalApi(options)
  options.externalApi.listen()

  if chrome.runtime.id != OmegaTargetCurrent.SwitchySharp.extId and false
    options.switchySharp = new OmegaTargetCurrent.SwitchySharp()
    options.switchySharp.monitor()
  if sync and options and builtInSyncStorage
    builtInSyncStorage.watch [
      BUILTINSYNCKEY
    ], (changes, opts = {}) ->
      builtInSyncConfig = changes[BUILTINSYNCKEY]
      if builtInSyncConfig
        {
          gistId, gistToken, lastGistCommit, syncUsername, syncBackendType
        } = builtInSyncConfig
        stateUpdate = {gistId, gistToken}
        stateUpdate.syncUsername = syncUsername if syncUsername?
        stateUpdate.syncBackendType = syncBackendType if syncBackendType?
        state.set(stateUpdate)
        if sync.enabled
          console.log('check gist change', lastGistCommit)
          sync.init({
            gistId, gistToken, username: syncUsername, syncBackendType
          })
          state.get({
            'lastGistCommit': ''
          }).then((syncConfig) ->
            if syncConfig.lastGistCommit isnt lastGistCommit
              console.log(
                'no match last gist commit, will check change',
                syncConfig.lastGistCommit
              )
              sync.checkChange()
          )
        else
          # try to enable sync
          state.get({
            'syncOptions': ''
            'lastGistCommit': ''
          }).then((syncConfig) ->
            return if syncConfig.lastGistCommit is lastGistCommit
            if syncConfig.syncOptions in ['pristine', 'conflict']
              state.set({
                syncOptions: 'conflict'
              }).then( ->
                options.setOptionsSync(true, {
                  gistId,
                  gistToken,
                  username: syncUsername,
                  syncBackendType,
                  useBuiltInSync: true,
                  force: true
                })
              )
          )
  tabs = new OmegaTargetCurrent.ChromeTabs(actionForUrl)
  tabs.watch()

  # ZeroOmega: cache active tab URLs for getPageInfo fallback during loading.
  _lastTabUrlCache = {}
  _origProcessTab = tabs.processTab.bind(tabs)
  tabs.processTab = (tab, changeInfo) ->
    if tab
      if tab.pendingUrl
        _lastTabUrlCache[tab.id] = tab.pendingUrl
      else if tab.url
        _lastTabUrlCache[tab.id] = tab.url
    _origProcessTab(tab, changeInfo)
  # ZeroOmega: drop the cached URL when a tab closes so _lastTabUrlCache does
  # not grow without bound over a long session.
  if chrome.tabs and chrome.tabs.onRemoved
    chrome.tabs.onRemoved.addListener (tabId) ->
      delete _lastTabUrlCache[tabId]
  # ZeroOmega: cache the URL the moment a navigation is committed (right after
  # Enter is pressed), before the page finishes loading or fails (e.g. a blocked
  # proxy). This lets the popup show the domain immediately even while the page
  # is still loading.
  if chrome.webNavigation and chrome.webNavigation.onCommitted
    chrome.webNavigation.onCommitted.addListener (details) ->
      if details and details.tabId? and details.url
        _lastTabUrlCache[details.tabId] = details.url
  # ZeroOmega: cache the URL the INSTANT the navigation starts (Enter pressed),
  # before the request is even sent — so the popup can show the new domain while
  # the site is still loading (or never loads, e.g. a blocked proxy). Main frame
  # only (frameId 0).
  if chrome.webNavigation and chrome.webNavigation.onBeforeNavigate
    chrome.webNavigation.onBeforeNavigate.addListener (details) ->
      if details and details.tabId? and details.frameId == 0 and details.url
        _lastTabUrlCache[details.tabId] = details.url

  options._inspect = new OmegaTargetCurrent.Inspect (url, tab) ->
    if url == tab.url
      options.clearBadge()
      tabs.processTab(tab)
      state.remove('inspectUrl')
      return

    state.set({inspectUrl: url})

    actionForUrl(url).then (action) ->
      return if not action
      parsedUrl = OmegaTargetCurrent.Url.parse(url)
      if parsedUrl.hostname == OmegaTargetCurrent.Url.parse(tab.url).hostname
        urlDisp = parsedUrl.path
      else
        urlDisp = parsedUrl.hostname

      title = chrome.i18n.getMessage(
        'browserAction_titleInspect', urlDisp) + '\n'
      title += action.title
      chrome.action.setTitle(title: title, tabId: tab.id)
      tabs.setTabBadge(tab, {
        text: '#'
        color: action.resultColor
      })

  options.setProxyNotControllable(null)
  timeout = null

  proxyImpl.watchProxyChange (details) ->
    return if options.externalApi.disabled
    return unless details
    notControllableBefore = options.proxyNotControllable()
    internal = false
    noRevert = false
    switch details['levelOfControl']
      when "controlled_by_other_extensions", "not_controllable"
        reason =
          if details['levelOfControl'] == 'not_controllable'
            'policy'
          else
            'app'
        options.setProxyNotControllable(reason)
        noRevert = true
      else
        options.setProxyNotControllable(null)

    try
      if details['levelOfControl'] in ['controlled_by_other_extensions', 'not_controllable']
        proxyController.noteExternal(details)
      else if details['levelOfControl'] == 'controlled_by_this_extension'
        proxyController.noteApplied(details)
    catch e
      null

    if details['levelOfControl'] == 'controlled_by_this_extension'
      internal = true
      return if not notControllableBefore
    Log.log('external proxy: ', details)

    # Chromium will send chrome.proxy.settings.onChange on extension unload,
    # just after the current extension has lost control of the proxy settings.
    # This is just annoying, and may change the currentProfileName state
    # suprisingly.
    # To workaround this issue, wait for some time before setting the proxy.
    # However this will cause some delay before the settings are processed.
    clearTimeout(timeout) if timeout?
    parsed = null
    timeout = setTimeout (->
      if parsed
        options.setExternalProfile(parsed,
          {noRevert: noRevert, internal: internal})
    ), 500

    parsed = proxyImpl.parseExternalProfile(details, options._options)
    return

  external = false
  options.currentProfileChanged = (reason) ->
    iconCache = {}

    if reason == 'external'
      external = true
    else if reason != 'clearBadge'
      external = false

    current = options.currentProfile()
    currentName = ''
    if current
      currentName = dispName(current.name)
      if current.profileType == 'VirtualProfile'
        realCurrentName = current.defaultProfileName
        currentName += " [#{dispName(realCurrentName)}]"
        current = options.profile(realCurrentName)

    details = options.printProfile(current)
    if currentName
      title = chrome.i18n.getMessage('browserAction_titleWithResult', [
        currentName, '', details])
      shortTitle = 'Omega: ' + currentName # TODO: I18n.
    else
      title = details
      shortTitle = 'Omega: ' + details # TODO: I18n.

    if external and current.profileType != 'SystemProfile'
      message = chrome.i18n.getMessage('browserAction_titleExternalProxy')
      title = message + '\n' + title
      shortTitle = 'Omega-Extern: ' + details # TODO: I18n.
      options.setBadge()

    if not current.name or not OmegaPac.Profiles.isInclusive(current)
      icon = drawIcon(current.color)
    else
      icon = drawIcon(options.profile('direct').color, current.color)

    tabs.resetAll(
      icon: icon
      title: title
      shortTitle: shortTitle
    )

  encodeError = (obj) ->
    if obj instanceof Error
      {
        _error: 'error'
        name: obj.name
        message: obj.message
        stack: obj.stack
        original: obj
      }
    else
      obj

  refreshActivePageIfEnabled = ->
    return if zeroStorage['omega.local.refreshOnProfileChange'] == 'false'
    chrome.tabs.query {active: true, lastFocusedWindow: true}, (tabs) ->
      url = tabs[0].pendingUrl or tabs[0].url
      return if not url
      return if url.substr(0, 6) == 'chrome'
      return if url.substr(0, 6) == 'about:'
      return if url.substr(0, 4) == 'moz-'
      if tabs[0].pendingUrl
        chrome.tabs.update(tabs[0].id, {url: url})
      else
        chrome.tabs.reload(tabs[0].id, {bypassCache: true})


  resetAllOptions = ->
    options.ready.then ->
      options._watchStop?()
      options._syncWatchStop?()
      Promise.all([
        chrome.storage.sync.clear(),
        chrome.storage.local.clear()
      ])
  chrome.runtime.onMessage.addListener (request, sender, respond) ->
    return unless request and request.method
    options.ready.then ->
      if request.method == 'getProxyStatus'
        respond(result: proxyController.getStatus())
        return
      if request.method == 'resetAllOptions'
        target = globalThis
        method = resetAllOptions
      else if request.method == 'getState'
        target = state
        method = state.get
        # UI-pref options ('-foo') live in the options object, not in the state
        # storage. Resolve them straight from the live options map so the popup
        # gets the CURRENT value even when the Chrome MV3 state mirror
        # (omega_target's storage.onChanged copy) is stale/missing.
        _gsKeys = (request.args and request.args[0]) or []
        _gsDash = _gsKeys.filter (k) ->
          typeof k == 'string' and k.charAt(0) == '-'
        if _gsDash.length
          _gsClean = _gsKeys.filter (k) -> _gsDash.indexOf(k) == -1
          request.args = [_gsClean]
          method = (keys) ->
            state.get(keys).then (results) ->
              _o = (options and options._options) or {}
              _gsDash.forEach (k) -> results[k] = _o[k]
              results
      else if request.method == 'getPageInfo'
        target = options
        method = options.getPageInfo
        try
          if request.args and request.args[0] and not request.args[0].url
            _gi = request.args[0]
            if _gi.tabId and _lastTabUrlCache[_gi.tabId]
              _gi.url = _lastTabUrlCache[_gi.tabId]
            unless _gi.url
              respondLater = ->
                _p = Promise.resolve(method.apply(target, request.args))
                _p.then (_r) -> respond(result: _r)
              chrome.tabs.query {active: true, lastFocusedWindow: true}, (_qt) ->
                if _qt and _qt.length
                  _gi.tabId = _qt[0].id
                  _gi.url = _qt[0].pendingUrl or _qt[0].url or
                    (_lastTabUrlCache[_qt[0].id] or '')
                respondLater()
              return
        catch _e
          Log.error('getPageInfo fallback failed', _e)
      else if request.method == 'setState'
        target = state
        method = state.set
      else
        target = options
        method = target[request.method]
      if typeof method != 'function'
        Log.error("No such method #{request.method}!")
        respond(
          error:
            reason: 'noSuchMethod'
        )
        return

      promise = Promise.resolve().then -> method.apply(target, request.args)
      if request.refreshActivePage
        promise.then refreshActivePageIfEnabled
      return if request.noReply

      promise.then (result) ->
        if request.method == 'updateProfile'
          for own key, value of result
            result[key] = encodeError(value)
        respond(result: result)

      promise.catch (error) ->
        Log.error(request.method + ' ==>', error)
        respond(error: encodeError(error))

    # Wait for my response!
    return true unless request.noReply
globalThis.zeroBackground = zeroBackground
