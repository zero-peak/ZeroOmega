angular.module('omega').controller 'ProfileCtrl', ($scope, $stateParams,
  $location, $rootScope, $timeout, $state, $modal, profileColorPalette,
  getAttachedName, getParentName, getVirtualTarget, $filter) ->
  name = $stateParams.name
  profileTemplates =
    'FixedProfile': 'profile_fixed.html'
    'PacProfile': 'profile_pac.html'
    'VirtualProfile': 'profile_virtual.html'
    'SwitchProfile': 'profile_switch.html'
    'RuleListProfile': 'profile_rule_list.html'
    # System proxy only follows the OS/browser proxy settings: it has no
    # servers, bypass list or rules of its own, so it gets a plain info page
    # instead of the Fixed profile editor.
    'SystemProfile': 'system.html'
  $scope.spectrumOptions =
    localStorageKey: 'spectrum.profileColor'
    palette: profileColorPalette
    preferredFormat: 'hex'
    showButtons: false
    showInitial: true
    showInput: true
    showPalette: true
    showAlpha: true
    showSelectionPalette: true
    maxSelectionSize: 5

  $scope.getProfileColor = ->
    color = undefined
    profile = $scope.profile
    while profile
      color = profile.color
      profile = getVirtualTarget(profile, $scope.options)
    color

  $scope.deleteProfile = ->
    profileName = $scope.profile.name
    refs = OmegaPac.Profiles.referencedBySet(profileName, $rootScope.options)

    scope = $rootScope.$new('isolate')
    scope.profile = $scope.profile
    scope.dispNameFilter = $scope.dispNameFilter
    scope.options = $scope.options

    if Object.keys(refs).length > 0
      refSet = {}
      for own key, pname of refs
        parent = getParentName(pname)
        if parent
          key = OmegaPac.Profiles.nameAsKey(parent)
          pname = parent
        refSet[key] = pname

      refProfiles = []
      for own key of refSet
        refProfiles.push(OmegaPac.Profiles.byKey(key, $rootScope.options))
      scope.refs = refProfiles
      $modal.open(
        templateUrl: 'partials/cannot_delete_profile.html'
        scope: scope
      )
      return
    else
      $modal.open(
        templateUrl: 'partials/delete_profile.html'
        scope: scope
      ).result.then ->
        attachedName = getAttachedName(profileName)
        delete $rootScope.options[OmegaPac.Profiles.nameAsKey(attachedName)]
        delete $rootScope.options[OmegaPac.Profiles.nameAsKey(profileName)]
        if $rootScope.options['-startupProfileName'] == profileName
          $rootScope.options['-startupProfileName'] = ""
        quickSwitch = $rootScope.options['-quickSwitchProfiles']
        for i in [0...quickSwitch.length]
          if profileName == quickSwitch[i]
            quickSwitch.splice i, 1
            break
        $state.go('ui')

  # The watcher should be applied on the calling scope.
  # coffeelint: disable=missing_fat_arrows
  $scope.watchAndUpdateRevision = (expression) ->
    revisionChanged = false
    onChange = (profile, oldProfile) ->
      return profile if profile == oldProfile or not profile or not oldProfile
      if revisionChanged and profile.revision != oldProfile.revision
        revisionChanged = false
      else
        OmegaPac.Profiles.updateRevision(profile)
        revisionChanged = true
    this.$watch expression, onChange, true

  $scope.exportRuleList = null
  $scope.exportRuleListOptions = null
  $scope.setExportRuleListHandler = (exportRuleList, options) ->
    $scope.exportRuleList = exportRuleList
    $scope.exportRuleListOptions = options

  # ===== ZeroOmega: per-profile custom rules UI =====
  $scope.newCustomRuleDomain = ''
  $scope.newCustomRuleProfile = ''
  $scope.availableProfiles = []
  $scope.$watchCollection 'options', (options) ->
    $scope.availableProfiles = $filter('profiles')(options, 'all') if options

  $scope.customRuleDomain = (rule) ->
    pat = rule?.condition?.pattern
    if pat then String(pat).replace(/^\*\./, '') else ''

  $scope.customRuleDomainPattern = (domain) ->
    domain = (domain or '').trim()
    domain.replace(/^https?:\/\//, '').split('/')[0].replace(/^\*\./, '')

  $scope.hasCustomRuleForCurrentDomain = ->
    domain = $scope.customRuleDomainPattern($scope.newCustomRuleDomain or '')
    return false if not domain or not $scope.profile.customRules
    for rule in $scope.profile.customRules
      pat = rule?.condition?.pattern
      return true if pat == '*.' + domain or pat == domain
    false

  $scope.clearRuleForCurrentDomain = ->
    domain = $scope.customRuleDomainPattern($scope.newCustomRuleDomain or '')
    rules = $scope.profile.customRules
    return if not domain or not rules
    i = rules.length - 1
    while i >= 0
      pat = rules[i]?.condition?.pattern
      rules.splice(i, 1) if pat == '*.' + domain or pat == domain
      i--
    $scope.newCustomRuleDomain = ''

  $scope.addCustomRule = ->
    domain = ($scope.newCustomRuleDomain or '').trim()
    domain = domain.replace(/^https?:\/\//, '').split('/')[0]
      .replace(/^\*\./, '')
    target = $scope.newCustomRuleProfile
    return unless domain and target
    rules = $scope.profile.customRules ?= []
    for rule in rules
      pat = rule?.condition?.pattern
      if pat == '*.' + domain or pat == domain
        rule.profileName = target
        $scope.newCustomRuleDomain = ''
        return
    rules.push
      condition:
        conditionType: 'HostWildcardCondition'
        pattern: '*.' + domain
      profileName: target
      isTempRule: true
    $scope.newCustomRuleDomain = ''

  $scope.removeCustomRule = (index) ->
    $scope.profile.customRules?.splice(index, 1)

  $scope.clearCustomRules = ->
    if $scope.profile.customRules?.length and window.confirm(
        chrome.i18n.getMessage('options_customRulesClearConfirm'))
      $scope.profile.customRules = []

  # ===== custom profile icon support =====
  $scope.changeProfileIcon = (profileName) ->
    input = document.createElement('input')
    input.type = 'file'
    input.accept = 'image/svg+xml,image/x-icon,image/png,.svg,.ico,.png'
    input.style.display = 'none'
    document.body.appendChild(input)
    input.addEventListener 'change', (e) ->
      file = e.target.files and e.target.files[0]
      unless file
        document.body.removeChild(input)
        return
      if file.size > 512 * 1024
        $scope.$apply ->
          $rootScope.showAlert(
            type: 'error', message: 'Icon file too large (max 512 KB)')
        document.body.removeChild(input)
        return
      reader = new FileReader()
      reader.onload = (ev) ->
        dataUrl = ev.target.result
        if chrome?.storage?.local
          chrome.storage.local.get 'customProfileIcons', (result) ->
            icons = result.customProfileIcons or {}
            icons[profileName] = dataUrl
            chrome.storage.local.set {customProfileIcons: icons}, ->
              document.body.removeChild(input)
              $scope.$apply ->
                $rootScope.showAlert(
                  type: 'success', message: 'Icon updated for ' + profileName)
        else
          document.body.removeChild(input)
      reader.onerror = -> document.body.removeChild(input)
      reader.readAsDataURL(file)
    input.click()

  $scope.removeProfileIcon = (profileName) ->
    if chrome?.storage?.local
      chrome.storage.local.get 'customProfileIcons', (result) ->
        icons = result.customProfileIcons or {}
        if icons[profileName]
          delete icons[profileName]
          chrome.storage.local.set {customProfileIcons: icons}, ->
            $scope.$apply ->
              $rootScope.showAlert(
                type: 'info', message: 'Icon removed for ' + profileName)
  # ===== end custom rules UI =====

  unwatch = $scope.$watch (-> $scope.options?['+' + name]), (profile) ->
    if not profile
      # Built-in profiles (System / Direct) may not have an explicit
      # `options['+<name>']` entry yet (they live in OmegaPac.builtinProfiles).
      # Resolve them so the System page renders the full editor instead of
      # bouncing back to the home route.
      byName = if $scope.options
        OmegaPac.Profiles.byName(name, $scope.options)
      else
        null
      if byName and (byName.profileType == 'SystemProfile' or
          byName.profileType == 'DirectProfile')
        profile = byName
      else if $scope.options
        unwatch()
        $location.path '/'
        return
      else
        unwatch2 = $scope.$watch 'options', ->
          if $scope.options
            unwatch2()
            if not $scope.options['+' + name]
              unwatch()
              $location.path '/'
      return unless profile
    if OmegaPac.Profiles.formatByType[profile.profileType]
      profile.format = OmegaPac.Profiles.formatByType[profile.profileType]
      profile.profileType = 'RuleListProfile'
    $scope.profile = profile
    # customRules must always be an array — the custom-rules panel reads
    # `profile.customRules.length` in ng-show and would throw on undefined.
    $scope.profile.customRules ?= []
    type = $scope.profile.profileType
    templ = profileTemplates[type] ? 'profile_unsupported.html'
    $scope.profileTemplate = 'partials/' + templ
    $scope.scriptable = true

    $scope.watchAndUpdateRevision 'profile'
