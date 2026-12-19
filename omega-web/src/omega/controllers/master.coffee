angular.module('omega').controller 'MasterCtrl', ($scope, $rootScope, $window,
  $q, $modal, $state, profileColors, profileIcons, omegaTarget,
  $timeout, $location, $filter, getAttachedName, isProfileNameReserved,
  isProfileNameHidden, dispNameFilter, downloadFile, themes
) ->

  if browser?.proxy?.register? or browser?.proxy?.registerProxyScript?
    $scope.isExperimental = true
    $scope.pacProfilesUnsupported = true

  tr = $filter('tr')

  # ===== ZeroOmega: show the extension version in the sidebar brand =====
  try
    $scope.extVersion = chrome.runtime.getManifest().version
  catch _
    $scope.extVersion = ''

  $rootScope.options = null

  omegaTarget.state('customCss').then (customCss = '') ->
    $scope.customCss = customCss

  omegaTarget.addOptionsChangeCallback (newOptions) ->
    $rootScope.options = angular.copy(newOptions)
    $rootScope.optionsOld = angular.copy(newOptions)

    omegaTarget.state('syncOptions').then (syncOptions) ->
      $scope.syncOptions = syncOptions

    $timeout ->
      $rootScope.optionsDirty = false
      showFirstRun()
  
  # ===== ZeroOmega: keep options page in sync with external changes =====
  # Per-site rules set from the toolbar popup update the background options.
  # Refresh this page when it becomes visible/focused again so the latest rules
  # show up (skipped while the user has unsaved edits).
  do ->
    lastSyncRefresh = 0
    refreshIfClean = ->
      now = Date.now()
      return if now - lastSyncRefresh < 800
      if $rootScope.options? and not $rootScope.optionsDirty
        lastSyncRefresh = now
        omegaTarget.refresh()
    document.addEventListener 'visibilitychange', ->
      $timeout(refreshIfClean, 200) if document.visibilityState == 'visible'
    $window.addEventListener 'focus', -> $timeout(refreshIfClean, 200)
  # ===== end sync patch =====

  # ===== ZeroOmega: user-defined profile order in the sidebar =====
  # The list is rendered in options['-profileOrder'] when set, otherwise by the
  # default comparator. Dragging is handled by js/options_profile_order.js which
  # reorders the <li> live and writes options['-profileOrder']; the order is
  # persisted only when the user clicks "Apply changes".
  $scope.sortedProfiles = []
  updateSortedProfiles = (options) ->
    # Skip while a sidebar drag is in progress (js/options_profile_order.js sets
    # window.__omNavDragging) so a mid-gesture digest cannot re-render the list
    # and undo the live reorder.
    if options? and not window.__omNavDragging
      $scope.sortedProfiles = $filter('profiles')(options, 'sorted')
  $scope.$watch (-> $rootScope.options), updateSortedProfiles, true
  # ===== end profile order =====

  # ===== ZeroOmega: sidebar search, current-profile marker, unsaved count =====
  $scope.sidebarQuery = ''
  $scope.currentProfileName = ''
  $scope.unsavedCount = 0
  omegaTarget.state('currentProfileName').then (name) ->
    $scope.currentProfileName = name or ''

  $scope.sidebarMatchesText = (text) ->
    q = ($scope.sidebarQuery or '').trim().toLowerCase()
    return true unless q
    String(text or '').toLowerCase().indexOf(q) >= 0

  $scope.sidebarMatchesLabel = (key) ->
    $scope.sidebarMatchesText(tr(key))

  $scope.sidebarMatchesProfile = (profile) ->
    return true unless profile
    name = profile.name or ''
    shown = name
    try
      shown = dispNameFilter(profile) or name
    catch e
      shown = name
    $scope.sidebarMatchesText(name) or $scope.sidebarMatchesText(shown)

  $scope.isCurrentProfile = (name) ->
    current = $scope.currentProfileName or ''
    current = current.substr(1) if current.charAt(0) == '+'
    current != '' and current == name
  # ===== end sidebar helpers =====

  $rootScope.revertOptions = ->
    if $rootScope.optionsDirty
      $window.location.reload()

  $rootScope.exportScript = (event, name) ->
    $window.FORCEFIXEXPORTSCRIPTFORSOCKS = !!event.shiftKey
    getProfileName =
      if name
        $q.when(name)
      else
        omegaTarget.state('currentProfileName')
          
    getProfileName.then (profileName) ->
      return unless profileName
      profile = $rootScope.profileByName(profileName)
      return if profile.profileType in ['DirectProfile', 'SystemProfile']
      missingProfile = null
      profileNotFound = (name) ->
        missingProfile = name
        return 'dumb'
      ast = OmegaPac.PacGenerator.script($rootScope.options, profileName,
        profileNotFound: profileNotFound)
      pac = ast.print_to_string(beautify: true, comments: true)
      pac = OmegaPac.PacGenerator.ascii(pac)
      blob = new Blob [pac], {type: "text/plain;charset=utf-8"}
      fileName = profileName.replace(/\W+/g, '_')
      downloadFile(blob, "OmegaProfile_#{fileName}.pac")
      if missingProfile
        $timeout ->
          $rootScope.showAlert(
            type: 'error'
            message: tr('options_profileNotFound', [missingProfile])
          )

  diff = jsondiffpatch.create(
    objectHash: (obj) -> JSON.stringify(obj)
    textDiff: minLength: 1 / 0
  )

  $rootScope.showAlert = (alert) -> $timeout ->
    $scope.alert = alert
    $scope.alertShown = true
    $scope.alertShownAt = Date.now()
    $timeout $rootScope.hideAlert, 3000
    return

  $rootScope.hideAlert = -> $timeout ->
    if Date.now() - $scope.alertShownAt >= 1000
      $scope.alertShown = false

  checkFormValid = ->
    fields = angular.element('.ng-invalid')
    if fields.length > 0
      fields[0].focus()
      $rootScope.showAlert(
        type: 'error'
        i18n: 'options_formInvalid'
      )
      return false
    return true

  $rootScope.applyOptions = ->
    return unless $rootScope.optionsDirty
    return unless checkFormValid()
    return if $rootScope.$broadcast('omegaApplyOptions').defaultPrevented
    plainOptions = angular.fromJson(angular.toJson($rootScope.options))
    patch = diff.diff($rootScope.optionsOld, plainOptions)
    omegaTarget.optionsPatch(patch).then ->
      $rootScope.showAlert(
        type: 'success'
        i18n: 'options_saveSuccess'
      )

  $rootScope.resetOptions = (options) ->
    omegaTarget.resetOptions(options).then(->
      $rootScope.showAlert(
        type: 'success'
        i18n: 'options_resetSuccess'
      )
    ).catch (err) ->
      $rootScope.showAlert(
        type: 'error'
        message: err
      )
      $q.reject err

  $rootScope.profileByName = (name) ->
    OmegaPac.Profiles.byName(name, $rootScope.options)

  $rootScope.systemProfile = $rootScope.profileByName('system')
  $rootScope.externalProfile =
    color: '#49afcd'
    name: tr('popup_externalProfile')
    profileType: 'FixedProfile'
    fallbackProxy: {host: "127.0.0.1", port: 42, scheme: "http"}

  $rootScope.applyOptionsConfirm = ->
    return $q.reject 'form_invalid' unless checkFormValid()
    return $q.when(true) unless $rootScope.optionsDirty
    $modal.open(templateUrl: 'partials/apply_options_confirm.html').result
      .then -> $rootScope.applyOptions()

  $rootScope.newProfile = ->
    scope = $rootScope.$new('isolate')
    scope.options = $rootScope.options
    scope.isProfileNameReserved = isProfileNameReserved
    scope.isProfileNameHidden = isProfileNameHidden
    scope.profileByName = $rootScope.profileByName
    scope.validateProfileName =
      conflict: '!$value || !profileByName($value)'
      reserved: '!$value || !isProfileNameReserved($value)'
    scope.profileIcons = profileIcons
    scope.dispNameFilter = dispNameFilter
    scope.options = $scope.options
    scope.pacProfilesUnsupported = $scope.pacProfilesUnsupported
    $modal.open(
      templateUrl: 'partials/new_profile.html'
      scope: scope
    ).result.then (profile) ->
      profile = OmegaPac.Profiles.create(profile)
      choice = Math.floor(Math.random() * profileColors.length)
      profile.color ?= profileColors[choice]
      OmegaPac.Profiles.updateRevision(profile)
      $rootScope.options[OmegaPac.Profiles.nameAsKey(profile)] = profile
      $state.go('profile', {name: profile.name})

  $rootScope.replaceProfile = (fromName, toName) ->
    $rootScope.applyOptionsConfirm().then ->
      scope = $rootScope.$new('isolate')
      scope.options = $rootScope.options
      scope.fromName = fromName
      scope.toName = toName
      scope.profileByName = $rootScope.profileByName
      scope.dispNameFilter = dispNameFilter
      scope.options = $scope.options
      scope.profileSelect = (model) ->
        """
        <div omega-profile-select="options | profiles:profile"
          ng-model="#{model}" options="options"
          disp-name="dispNameFilter" style="display: inline-block;">
        </div>
        """
      $modal.open(
        templateUrl: 'partials/replace_profile.html'
        scope: scope
      ).result.then ({fromName, toName}) ->
        omegaTarget.replaceRef(fromName, toName).then(->
          $rootScope.showAlert(
            type: 'success'
            i18n: 'options_replaceProfileSuccess'
          )
        ).catch (err) ->
          $rootScope.showAlert(
            type: 'error'
            message: err
          )


  $rootScope.renameProfile = (fromName) ->
    $rootScope.applyOptionsConfirm().then ->
      profile = $rootScope.profileByName(fromName)
      scope = $rootScope.$new('isolate')
      scope.options = $rootScope.options
      scope.fromName = fromName
      scope.isProfileNameReserved = isProfileNameReserved
      scope.isProfileNameHidden = isProfileNameHidden
      scope.profileByName = $rootScope.profileByName
      scope.validateProfileName =
        conflict: '!$value || $value == fromName || !profileByName($value)'
        reserved: '!$value || !isProfileNameReserved($value)'
      scope.dispNameFilter = $scope.dispNameFilter
      scope.options = $scope.options
      $modal.open(
        templateUrl: 'partials/rename_profile.html'
        scope: scope
      ).result.then (toName) ->
        if toName != fromName
          rename = omegaTarget.renameProfile(fromName, toName)
          attachedName = getAttachedName(fromName)
          if $rootScope.profileByName(attachedName)
            toAttachedName = getAttachedName(toName)
            defaultProfileName = undefined
            if $rootScope.profileByName(toAttachedName)
              defaultProfileName = profile.defaultProfileName
              rename = rename.then ->
                toAttachedKey = OmegaPac.Profiles.nameAsKey(toAttachedName)
                profile = $rootScope.profileByName(toName)
                profile.defaultProfileName = 'direct'
                OmegaPac.Profiles.updateRevision(profile)
                delete $rootScope.options[toAttachedKey]
                $rootScope.applyOptions()
            rename = rename.then ->
              omegaTarget.renameProfile(attachedName, toAttachedName)
            if defaultProfileName
              rename = rename.then ->
                profile = $rootScope.profileByName(toName)
                profile.defaultProfileName = defaultProfileName
                $rootScope.applyOptions()
          rename.then(->
            $state.go('profile', {name: toName})
          ).catch (err) ->
            $rootScope.showAlert(
              type: 'error'
              message: err
            )

  $scope.updatingProfile = {}

  $rootScope.updateProfile = (name) ->
    $rootScope.applyOptionsConfirm().then(->
      if name?
        $scope.updatingProfile[name] = true
      else
        OmegaPac.Profiles.each $scope.options, (key, profile) ->
          if not profile.builtin
            $scope.updatingProfile[profile.name] = true
        
      omegaTarget.updateProfile(name, 'bypass_cache').then((results) ->
        success = 0
        error = 0
        for own profileName, result of results
          if result instanceof Error
            error++
          else
            success++
        if error == 0
          $rootScope.showAlert(
            type: 'success'
            i18n: 'options_profileDownloadSuccess'
          )
        else
          if error == 1
            singleErr = results[OmegaPac.Profiles.nameAsKey(name)]
            if singleErr
              return $q.reject(singleErr)
          return $q.reject(results)
      ).catch((err) ->
        message = tr('options_profileDownloadError_' + err.name,
          [err.statusCode ? err.original?.statusCode ? ''])
        if message
          $rootScope.showAlert(
            type: 'error'
            message: message
          )
        else
          $rootScope.showAlert(
            type: 'error'
            i18n: 'options_profileDownloadError'
          )
      ).finally ->
        if name?
          $scope.updatingProfile[name] = false
        else
          $scope.updatingProfile = {}
    )

  countOptionChanges = (options, oldOptions) ->
    n = 0
    return 0 unless options? and oldOptions?
    for own k of options
      n++ unless angular.equals(options[k], oldOptions[k])
    for own k of oldOptions
      n++ unless options[k]?
    n

  onOptionChange = (options, oldOptions) ->
    return if options == oldOptions or not oldOptions?
    $scope.unsavedCount = countOptionChanges(options, oldOptions)
    $rootScope.optionsDirty = $scope.unsavedCount > 0
  $rootScope.$watch 'options', onOptionChange, true

  $rootScope.$on '$stateChangeStart', (event, _, __, fromState) ->
    if not checkFormValid()
      event.preventDefault()

  $rootScope.$on '$stateChangeSuccess', ->
    omegaTarget.lastUrl($location.url())

  $window.onbeforeunload = ->
    if $rootScope.optionsDirty
      return tr('options_optionsNotSaved')
    else
      null

  document.addEventListener 'click', (->
    $rootScope.hideAlert()
  ), false

  $scope.profileIcons = profileIcons
  $scope.dispNameFilter = dispNameFilter

  for own type of OmegaPac.Profiles.formatByType
    $scope.profileIcons[type] = $scope.profileIcons['RuleListProfile']

  $scope.alertIcons =
    'success': 'glyphicon-ok',
    'warning': 'glyphicon-warning-sign',
    'error': 'glyphicon-remove',
    'danger': 'glyphicon-danger',

  $scope.alertClassForType = (type) ->
    return '' if not type
    if type == 'error'
      type = 'danger'
    return 'alert-' + type

  $scope.downloadIntervals = [15, 60, 180, 360, 720, 1440, -1]
  $scope.downloadIntervalI18n = (interval) ->
    "options_downloadInterval_" + (if interval < 0 then "never" else interval)

  themeItems = []
  for key, val of themes
    val.key = 'others/base16-' + key
    val.displayName = '(' +
    (if val.dark then '🌚' else '🌞') + ')    ' + key
    themeItems.push(val)
  $scope.themeItems = themeItems
  $scope.selectedItem = {data: null}

  changeTheme = (themeKey) ->
    unless themeKey
      $scope.customCss = ''
      $scope.options['-customCss'] = $scope.customCss
      return
    getText = (url) ->
      #url = chrome.runtime.getURL(url)
      fetch(url).then((res) -> res.text())

    variableCss = ''
    baseCss = ''
    themeCss = ''
    getVariableCss = getText('lib/themes/variable.css').then((result) ->
      variableCss = result
      getText('lib/themes/' + themeKey + '.css')
    ).then((result) ->
      themeCss = result
      getText('lib/themes/base.css')
    ).then((result) ->
      baseCss = result
    ).then( ->
      $scope.customCss =  [variableCss, themeCss, baseCss].join('\n')
      $scope.options['-customCss'] = $scope.customCss
      $scope.$applyAsync()
    ).catch(->
      $scope.customCss = ''
      $scope.options['-customCss'] = $scope.customCss
      $scope.$applyAsync()
    )

  $scope.selectTheme = ->
    themeItem = $scope.selectedItem or {data: {}}
    changeTheme(themeItem.data.key)
    # A preset marked dark/light (the 🌚/🌞 in its name) also switches the
    # Display mode so the whole UI follows it instead of half-applying colours.
    if themeItem.data.dark? and $scope.applyPresetMode
      $scope.applyPresetMode(themeItem.data.dark)
  $scope.changeTheme = changeTheme

  # ===== ZeroOmega: appearance settings (font / scale / icon sizes) =====
  do ->
    STORAGE_KEY = 'zeroOmega.themeSettings'
    # popupIconSize = main popup list icon size (dropdown ≈ 2/3 of it);
    # optionsIconSize = sidebar icon size (default matches the built-in look:
    # glyphs 15px, svg 16px, system 20px inside 18px boxes).
    DEFAULTS =
      fontFamily: ''
      fontSize: 14
      scale: 100
      popupIconSize: 36
      optionsIconSize: 15
      mode: 'auto'

    # Token sets for forcing a colour mode (the shared theme only ships an
    # automatic prefers-color-scheme switch, so "Light"/"Dark" need the values
    # emitted explicitly to override the media query).
    MODERN_TOKENS =
      light:
        '--zo-bg': '#f4f5f7'
        '--zo-surface': '#ffffff'
        '--zo-surface-2': '#f1f3f5'
        '--zo-surface-3': '#e9ecef'
        '--zo-text': '#1c1e21'
        '--zo-text-muted': '#6b7280'
        '--zo-border': '#e2e5e9'
        '--zo-accent-hover': '#3b5bdb'
        '--zo-accent-contrast': '#ffffff'
        '--zo-accent-soft': '#edf2ff'
        '--zo-success': '#2f9e44'
        '--zo-success-hover': '#2b8a3e'
        '--zo-danger': '#e03131'
        '--zo-danger-soft': '#fff5f5'
        '--zo-warning-soft': '#fff9db'
        '--zo-info-soft': '#e7f5ff'
        '--zo-shadow-sm': '0 1px 2px rgba(15, 23, 42, 0.06)'
        '--zo-shadow': '0 6px 20px rgba(15, 23, 42, 0.10)'
        '--zo-ring': '0 0 0 3px rgba(66, 99, 235, 0.20)'
      dark:
        '--zo-bg': '#141518'
        '--zo-surface': '#1e1f24'
        '--zo-surface-2': '#26272e'
        '--zo-surface-3': '#2f3138'
        '--zo-text': '#e7e9ec'
        '--zo-text-muted': '#9aa0a6'
        '--zo-border': '#34363e'
        '--zo-accent-hover': '#748ffc'
        '--zo-accent-contrast': '#ffffff'
        '--zo-accent-soft': '#2a3550'
        '--zo-success': '#51cf66'
        '--zo-success-hover': '#69db7c'
        '--zo-danger': '#ff6b6b'
        '--zo-danger-soft': '#3a2528'
        '--zo-warning-soft': '#3a3220'
        '--zo-info-soft': '#1e3a5f'
        '--zo-shadow-sm': '0 1px 2px rgba(0, 0, 0, 0.4)'
        '--zo-shadow': '0 8px 24px rgba(0, 0, 0, 0.5)'
        '--zo-ring': '0 0 0 3px rgba(92, 124, 250, 0.28)'

    $scope.themeSettings = angular.copy(DEFAULTS)

    buildOptionsCss = (s) ->
      css = ''
      # Always declare the colour scheme so native controls (scrollbars, range
      # tracks, selects, date pickers) follow the chosen appearance instead of
      # the OS setting. "auto" maps to `light dark`.
      scheme = if s.mode == 'light' or s.mode == 'dark' then s.mode else 'light dark'
      css += ":root { color-scheme: #{scheme}; }\n"
      # Legacy base16 presets (lib/themes/base.css + variable.css) restyle
      # Bootstrap components through their own variables. Redirect those to the
      # appearance tokens so an old preset can never paint dark controls on a
      # light page (or light controls on a dark one).
      LEGACY_VARS =
        '--defaultBackground': 'var(--zo-surface)'
        '--lighterBackground': 'var(--zo-surface-2)'
        '--selectionBackground': 'var(--zo-surface-3)'
        '--highlightBackground': 'var(--zo-text-muted)'
        '--darkForeground': 'var(--zo-text-muted)'
        '--defaultForeground': 'var(--zo-text)'
        '--lightForeground': 'var(--zo-text)'
        '--lightBackground': 'var(--zo-surface-2)'
        '--primaryColor': 'var(--zo-accent)'
        '--secondaryColor': 'var(--zo-accent-hover)'
        '--positiveColor': 'var(--zo-success)'
        '--negativeColor': 'var(--zo-danger)'
        '--infoColor': 'var(--zo-accent)'
        '--warningColor': 'var(--zo-warning, #f0b429)'
        '--whiteColor': 'var(--zo-accent-contrast, #ffffff)'
      for k, v of LEGACY_VARS
        css += ":root { #{k}: #{v} !important; }\n"
      if s.mode == 'light' or s.mode == 'dark'
        tokens = MODERN_TOKENS[s.mode]
        for k, v of tokens
          css += ":root { #{k}: #{v} !important; }\n"
        # The shared theme hard-codes the frosted page-header background inside
        # a prefers-color-scheme block, so a forced mode has to restate it.
        headerBg = if s.mode == 'dark' then 'rgba(20, 21, 24, 0.85)' else 'rgba(244, 245, 247, 0.85)'
        css += "main .page-header { background-color: #{headerBg} !important; }\n"
      if s.fontFamily
        css += "body, input, select, textarea, button, .form-control, .btn { " +
          "font-family: '#{s.fontFamily}', sans-serif !important; }\n"
      css += "body { font-size: #{s.fontSize}px !important; }\n"
      if s.scale != 100
        # zoom on <html> (not <body>): in Chrome a body-zoom keeps the layout
        # width unzoomed and overflows; html-zoom scales the whole page inside
        # the viewport like Ctrl+/-.
        css += "html { zoom: #{s.scale / 100}; }\n"
      # Icon size (options): drives BOTH the glyphicons and the SVG icons
      # (server badge, system monitor) that the sidebar uses now, keeping the
      # built-in proportions (svg = glyph+1, system = glyph+5, box = glyph+3).
      X = parseInt(s.optionsIconSize, 10) or 15
      css += ".side-nav .nav-pills > li > a .glyphicon " +
        "{ font-size: #{X}px !important; }\n"
      css += """
        .side-nav .nav-pills > li > a .glyphicon,
        .side-nav .om-sidebar-server,
        .side-nav .om-profile-server-icon,
        .side-nav .om-profile-switch-icon,
        .side-nav .om-system-profile-icon,
        .side-nav .nav-pills > li > a .om-nav-ico,
        .side-nav .nav-pills > li > a .om-profile-switch-icon {
          width: #{X + 3}px !important; height: #{X + 3}px !important;
          flex: 0 0 #{X + 3}px !important;
        }

        """
      css += """
        .side-nav .om-sidebar-server svg,
        .side-nav .om-profile-server-icon svg,
        .side-nav .nav-pills > li > a .om-nav-ico svg,
        .side-nav .nav-pills > li > a .om-nav-ico-tile svg,
        .side-nav .om-profile-switch-icon svg {
          width: #{X + 1}px !important; height: #{X + 1}px !important;
        }

        """
      css += ".side-nav .om-system-profile-icon svg { " +
        "width: #{X + 5}px !important; height: #{X + 5}px !important; }\n"
      css

    applyCss = ->
      el = document.getElementById('zo-theme-settings')
      unless el
        el = document.createElement('style')
        el.id = 'zo-theme-settings'
        document.head.appendChild(el)
      el.textContent = buildOptionsCss($scope.themeSettings)

    # Deep-copy the current settings into a plain object so what is stored is a
    # stable snapshot (never a live reference), so a later mutation can't
    # corrupt the stored defaults.
    snapshotSettings = ->
      out = {}
      for k of DEFAULTS
        out[k] = if $scope.themeSettings[k]?
          $scope.themeSettings[k]
        else
          DEFAULTS[k]
      out

    save = ->
      try
        obj = {}
        obj[STORAGE_KEY] = snapshotSettings()
        chrome.storage.local.set(obj)
      applyCss()

    $scope.adjustThemeSetting = (key, delta, min, max) ->
      v = ($scope.themeSettings[key] or 0) + delta
      v = min if v < min
      v = max if v > max
      $scope.themeSettings[key] = v
      save()

    $scope.onThemeFontChange = -> save()

    # Paint the filled part of the appearance sliders: the track gradient reads
    # --zo-pct, which follows the current value. Without this the native range
    # track stayed light (#fff) on the dark surface.
    syncSliderFills = (onlyEl) ->
      els = if onlyEl then [onlyEl] else document.querySelectorAll('.zo-slider input[type="range"]')
      for el in els
        min = parseFloat(el.min or '0')
        max = parseFloat(el.max or '100')
        val = parseFloat(el.value or '0')
        pct = if max > min then Math.round((val - min) * 1000 / (max - min)) / 10 else 0
        el.style.setProperty('--zo-pct', pct + '%')

    $scope.onThemeSliderChange = (ev) ->
      save()
      syncSliderFills(ev.target if ev)
      setTimeout((-> syncSliderFills()), 0)
    setTimeout((-> syncSliderFills()), 50)
    $scope.$watch 'themeSettings', -> setTimeout((-> syncSliderFills()), 0)
    $scope.$on '$includeContentLoaded', -> setTimeout((-> syncSliderFills()), 0)

    $scope.applyPresetMode = (dark) ->
      $scope.themeSettings.mode = if dark then 'dark' else 'light'
      save()

    $scope.setThemeMode = (mode) ->
      $scope.themeSettings.mode = mode
      save()

    $scope.resetThemeSettings = ->
      # Reset EVERY field to the built-in default (not a partial merge), then
      # persist the clean snapshot so nothing stale from an earlier value can
      # survive on the options page or in the popup.
      fresh = {}
      fresh[k] = DEFAULTS[k] for k of DEFAULTS
      $scope.themeSettings = fresh
      save()

    try
      chrome.storage.local.get STORAGE_KEY, (result) ->
        if result and result[STORAGE_KEY]
          angular.extend($scope.themeSettings, result[STORAGE_KEY])
        applyCss()
        $scope.$applyAsync()
    catch e
      applyCss()

    # Live-sync: if ANY writer updates the theme settings (e.g. Reset from
    # another place), re-apply immediately.
    try
      chrome.storage.onChanged.addListener (changes, area) ->
        if area == 'local' and changes and changes[STORAGE_KEY]
          angular.extend($scope.themeSettings,
            changes[STORAGE_KEY].newValue or {})
          applyCss()
          $scope.$applyAsync()
    catch e
      null
  # ===== end appearance settings =====

  # Mirror the "Keep the popup open after selecting a profile" checkbox to a
  # TOP-LEVEL chrome.storage.local key ('-popupKeepOpen'). The omega options
  # live inside the options blob and the background's in-memory state mirror
  # is lost when the Chrome MV3 service worker restarts — so the popup's
  # direct storage read used to return nothing and the option silently did
  # nothing in Chrome. This watcher keeps the popup-readable key in sync.
  popupKeepOpenValue = (v) ->
    try
      chrome.storage.local.set {'-popupKeepOpen': !!v}
    catch e
      null
  try
    $scope.$watch (-> $scope.options and $scope.options['-popupKeepOpen']),
      popupKeepOpenValue
  catch e
    null

  $scope.openShortcutConfig = omegaTarget.openShortcutConfig.bind(omegaTarget)

  # Clear the popup's own drag order so it follows the settings sidebar again.
  $scope.resetPopupOrder = ->
    order = ($rootScope.options and $rootScope.options['-profileOrder']) or []
    try
      if order.length
        chrome.storage.local.set {popupProfileOrder: order.slice()}
      else
        chrome.storage.local.remove 'popupProfileOrder'
    catch e
      null
    $rootScope.showAlert(type: 'success', i18n: 'options_popupResetOrderDone')

  showFirstRunOnce = true
  showFirstRun = ->
    return unless showFirstRunOnce
    showFirstRunOnce = false
    omegaTarget.state('firstRun').then (firstRun) ->
      return unless firstRun
      omegaTarget.state('firstRun', '')

      profileName = null
      OmegaPac.Profiles.each $rootScope.options, (key, profile) ->
        if not profileName and profile.profileType == 'FixedProfile'
          profileName = profile.name
      return unless profileName

      scope = $rootScope.$new('isolate')
      scope.upgrade = (firstRun == 'upgrade')
      $modal.open(
        templateUrl: 'partials/options_welcome.html'
        keyboard: false
        scope: scope
        backdrop: 'static'
        backdropClass: 'opacity-half'
      ).result.then (r) ->
        switch r
          when 'later'
            return
          when 'show'
            $state.go('profile', {name: profileName}).then ->
              $script 'js/options_guide.js'

  omegaTarget.refresh()

