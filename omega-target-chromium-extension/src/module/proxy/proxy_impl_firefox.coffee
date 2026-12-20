OmegaTarget = require('omega-target')
# The browser only accepts native promises as onRequest return values.
# DO NOT USE Bluebird Promises here!
NativePromise = Promise ? null
ProxyImpl = require('./proxy_impl')

# NOTE: the PAC script is delivered to Firefox as a data: URL, never as a blob:
# URL. A blob URL only lives as long as the context that created it, and in MV3
# the background page is unloaded after a short idle period; the browser keeps
# the (now dead) blob URL in network.proxy.autoconfig_url and every request
# fails until the profile is applied again, which looks like "no connectivity".
blobUrl = null

class FirefoxProxyImpl extends ProxyImpl
  @isSupported: ->
    # chrome.contextMenus check is Android or PC,
    # browser.proxy.settings doesn't support on Firefox Android
    return  !!chrome.contextMenus and
    Promise? and
    browser?.proxy?.onRequest? and
    browser?.proxy?.settings
  features: ['fullUrl', 'socks5Auth']
  # Routing is decided per request by the proxy.onRequest listener, so the
  # profile stays live even when Firefox refuses to store the settings.
  listenerRouting: true
  constructor: ->
    super(arguments...)
    @_optionsReady = new NativePromise (resolve) =>
      @_optionsReadyCallback = resolve
    # We want to register listeners early so that it can start blocking requests
    # when starting the browser & extension, returning correct results later.
    @_initRequestListeners()
  _initRequestListeners: ->
    browser.proxy.onRequest.addListener(@onRequest.bind(this),
      {urls: ["<all_urls>"]})
    browser.proxy.onError.addListener(@onError.bind(this))
  watchProxyChange: (callback) -> null
  # Firefox only lets an extension change browser proxy settings when it is
  # allowed in private windows; the API returns a promise, so awaiting it is the
  # only reliable check (a bare promise is always truthy).
  _allowedInPrivateBrowsing: ->
    allowed = null
    try
      allowed = browser.extension.isAllowedIncognitoAccess()
    catch e
      return NativePromise.resolve(false)
    if allowed and allowed.then
      return NativePromise.resolve(allowed).catch(-> false)
    return NativePromise.resolve(!!allowed)
  _toBase64: (str) ->
    try
      return btoa(str)
    catch e
      return btoa(unescape(encodeURIComponent(str)))
  # Turns the generated PAC into a self-contained data: URL. The PAC text lives
  # inside the preference itself, so it survives background unload and browser
  # restarts instead of pointing at a revoked blob: URL.
  _pacDataUrl: (pacScript) ->
    return 'data:application/x-ns-proxy-autoconfig;base64,' +
      @_toBase64(pacScript)
  _pacLength: (pacScript) ->
    try
      pacScript.length
    catch e
      -1
  applyProfile: (profile, state, options) ->
    @_options = options
    @_profile = profile
    @_ready = true
    @_optionsReadyCallback?()
    @_optionsReadyCallback = null
    # Auth must be wired up even when the browser refuses the settings, so the
    # rejection is swallowed here (it is already logged by _applyBrowserSettings).
    return @_applyBrowserSettings(profile, state, options).then(
      (=> @setProxyAuth(profile, options)),
      (=> @setProxyAuth(profile, options)))
  _applyBrowserSettings: (profile, state, options) ->
    if blobUrl
      try
        URL.revokeObjectURL(blobUrl)
      catch e
        null
      blobUrl = null
    @_allowedInPrivateBrowsing().then (allowed) =>
      if not allowed
        @_logEvent('warn', 'apply:static',
          'proxy settings not changed: extension is not allowed in private windows')
        return
      if profile.profileType is 'DirectProfile'
        browser.proxy.settings.set({
          value: {
            proxyType: 'none'
          }
        })
      else if profile.profileType is 'SystemProfile'
        # Clear proxy settings, returning proxy control to Firefox.
        browser.proxy.settings.clear({})
      else
        return @_setAutoConfig(profile, state, options)
    .catch (error) =>
      @_logEvent('error', 'apply:settings',
        'browser refused the proxy settings: ' + ((error and error.message) or error))
      @log.error('Failed to apply proxy settings: ' + error)
  # data: first (it survives the background being unloaded), blob: only if this
  # Firefox build rejects the data URL, so the old behaviour is never lost.
  _setAutoConfig: (profile, state, options) ->
    pacScript = @getProfilePacScript(profile, state, options)
    value =
      proxyDNS: profile.proxyDNS isnt false
      proxyType: 'autoConfig'
      autoConfigUrl: @_pacDataUrl(pacScript)
    browser.proxy.settings.set({value}).then((=>
      @_logEvent('info', 'apply:pac', 'PAC delivered to Firefox as a data: URL',
        {bytes: @_pacLength(pacScript), profile: profile.name}))
    , (error) =>
      @_logEvent('warn', 'apply:dataurl',
        'data: URL rejected, falling back to a blob: URL',
        {error: (error and error.message) or String(error)})
      blob = new Blob([pacScript], {type: 'application/x-ns-proxy-autoconfig'})
      blobUrl = URL.createObjectURL(blob)
      browser.proxy.settings.set({value:
        proxyDNS: profile.proxyDNS isnt false
        proxyType: 'autoConfig'
        autoConfigUrl: blobUrl
      })
    )
  _diag: ->
    try
      return self.OmegaDiag
    catch e
      null

  _logEvent: (level, code, message, extra) ->
    try
      diag = @_diag()
      if diag and diag.log
        diag.log level, code, message, extra
    catch e
      null

  _logRoute: (url, decision, extra) ->
    try
      diag = @_diag()
      if diag and diag.route
        diag.route url, decision, extra
    catch e
      null

  onRequest: (requestDetails) ->
    #return undefined if browser.extension.isAllowedIncognitoAccess()
    # TODO 将来可以在这里实现按标签进行代理控制功能
    #return undefined
    # Firefox accepts a plain ProxyInfo/array (or undefined) from the listener as
    # well as a native promise, so once options are applied answer synchronously:
    # the promise + microtask hop used to be paid on every single request.
    if @_ready
      return @_decide(requestDetails)
    # Before options are applied the answer has to wait; keep the native promise
    # (the browser does not recognize Bluebird promises). Cap that wait: if the
    # apply never arrives (background restarted into a state the controller
    # skipped, storage failure) a never-resolving promise hangs every request and
    # the page spins forever; falling back to the browser's own settings after a
    # few seconds keeps the browser usable, and later requests are decided once
    # the profile lands.
    waited = NativePromise.resolve(@_optionsReady.then(=> @_decide(requestDetails)))
    new NativePromise (resolve) ->
      timer = setTimeout((-> resolve(undefined)), 5000)
      waited.then (result) ->
        clearTimeout(timer)
        resolve(result)
      , (error) ->
        clearTimeout(timer)
        resolve(undefined)
  _decide: (requestDetails) ->
    request = OmegaPac.Conditions.requestFromUrl(requestDetails.url)
    profile = @_profile
    while profile
      result = OmegaPac.Profiles.match(profile, request)
      if not result
        switch profile.profileType
          when 'DirectProfile'
            @_logRoute(requestDetails.url, 'direct', {profile: profile.name})
            return {type: 'direct'}
          when 'SystemProfile', 'PacProfile'
            # Returning undefined means using the default proxy from previous.
            # https://hg.mozilla.org/mozilla-central/rev/9f0ee2f582a2#l1.337
            @_logRoute(requestDetails.url, 'system', {profile: profile.name})
            return undefined
          else
            @_logRoute(requestDetails.url, 'unsupported',
              {profile: profile.profileType})
            throw new Error('Unsupported profile: ' + profile.profileType)
      if Array.isArray(result)
        proxy = result[2]
        auth = result[3]
        if proxy
          info = @proxyInfo(proxy, auth, profile.proxyDNS)
          @_logRoute(requestDetails.url, 'proxy', {
            type: info[0].type
            host: info[0].host
            port: info[0].port
            profile: profile.name
          })
          return info
        # FixedProfile.match answers with [pacDirective, ..., proxy]; when the profile
        # has no fallbackProxy and no proxy for this scheme (e.g. only proxyForHttp is
        # set), proxy is undefined and slot 0 holds the PAC directive 'DIRECT'. That is
        # a final answer, not a profile key: treating it as one threw "Profile not
        # found: DIRECT" on every HTTPS/WS request, and Firefox fell back to its own
        # default (no proxy) - traffic leaked around the configured proxy.
        if profile.profileType is 'FixedProfile'
          @_logRoute(requestDetails.url, 'direct', {profile: profile.name})
          return {type: 'direct'}
        next = result[0]
      else if result.profileName
        next = OmegaPac.Profiles.nameAsKey(result.profileName)
      else
        break
      profile = OmegaPac.Profiles.byKey(next, @_options)

    @_logRoute(requestDetails.url, 'missing', {next: next})
    throw new Error('Profile not found: ' + next)
  onError: (error) ->
    @log.error(error)
    try
      diag = @_diag()
      if diag and diag.log
        diag.log('error', 'proxy:onError',
          (error and error.message) or String(error))
    catch e
      null
  proxyInfo: (proxy, auth, proxyDNS = true) ->
    proxyInfo =
      type: proxy.scheme
      host: proxy.host
      port: proxy.port
    if proxyInfo.type == 'socks5'
      # MOZ: SOCKS5 proxies should be specified as "type": "socks".
      # https://developer.mozilla.org/en-US/Add-ons/WebExtensions/API/proxy/ProxyInfo
      proxyInfo.type = 'socks'
      if auth
        # Username & password here are only available for SOCKS5.
        # https://developer.mozilla.org/en-US/Add-ons/WebExtensions/API/proxy/ProxyInfo
        # HTTP proxy auth must be handled via webRequest.onAuthRequired.
        proxyInfo.username = auth.username
        proxyInfo.password = auth.password
    if proxyInfo.type == 'socks' and proxyDNS
      # Enable SOCKS remote DNS.
      proxyInfo.proxyDNS = true

    # TODO(catus): Maybe allow proxyDNS for socks4? Server may support SOCKS4a.
    # It cannot default to true though, since SOCKS4 servers that does not have
    # the SOCKS4a extension may simply refuse to work.

    return [proxyInfo]

module.exports = FirefoxProxyImpl
