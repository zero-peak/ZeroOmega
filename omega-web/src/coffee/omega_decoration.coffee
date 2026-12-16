orderForType =
  'FixedProfile': -2000
  'PacProfile': -1000
  'VirtualProfile': 1000
  'SwitchProfile': 2000
  'RuleListProfile': 3000

angular.module('omegaDecoration', []).value('profileIcons', {
  'DirectProfile': 'glyphicon-transfer'
  'SystemProfile': 'glyphicon-off'
  'AutoDetectProfile': 'glyphicon-file'
  'FixedProfile': 'glyphicon-globe'
  'PacProfile': 'glyphicon-file'
  'VirtualProfile': 'glyphicon-question-sign'
  'RuleListProfile': 'glyphicon-list'
  'SwitchProfile': 'glyphicon-retweet'
}).constant('profileOrder', (a, b) ->
  diff = (orderForType[a.profileType] | 0) - (orderForType[b.profileType] | 0)
  return diff if diff != 0
  if a.name == b.name
    0
  else if a.name < b.name
    -1
  else
    1
).constant('getVirtualTarget', (profile, options) ->
  if profile?.profileType == 'VirtualProfile'
    options?['+' + profile.defaultProfileName]
).directive('omegaProfileIcon', (profileIcons, getVirtualTarget) ->
  restrict: 'A'
  template: '<span ng-if="isSysIcon" class="om-system-profile-icon" ' +
    'aria-hidden="true">' +
    '<svg viewBox="0 0 24 24" fill="none" stroke="#4269e8" stroke-width="1.8" ' +
    'stroke-linecap="round" stroke-linejoin="round">' +
    '<rect x="2.5" y="3.5" width="19" height="13" rx="2"/>' +
    '<path d="M8.5 20.5h7"/><path d="M12 16.5v4"/>' +
    '<path d="M7 9.5h10" opacity=".35"/></svg></span>' +
    '<span ng-if="isSwitchIcon" class="om-profile-switch-icon"' +
    ' ng-style="{color: color || getColor(profile)}">' +
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" ' +
    'stroke-linecap="round" stroke-linejoin="round">' +
    '<path d="m17 3 4 4-4 4"/><path d="M3 12v-1a4 4 0 0 1 4-4h14"/>' +
    '<path d="m7 21-4-4 4-4"/><path d="M21 12v1a4 4 0 0 1-4 4H3"/></svg></span>' +
    '<span ng-if="isGlyphIcon" ng-style="{color: color || getColor(profile)}"' +
    ' ng-class="{\'virtual-profile-icon\': isVirtual(profile)}"' +
    ' class="glyphicon {{icon || getIcon(profile)}}">\n</span>' +
    '<span ng-if="isServerIcon" class="om-profile-server-icon"' +
    ' ng-style="{color: color || getColor(profile)}">' +
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor"' +
    ' stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' +
    '<rect x="2" y="2" width="20" height="8" rx="2"/>' +
    '<rect x="2" y="14" width="20" height="8" rx="2"/>' +
    '<line x1="6" y1="6" x2="6.01" y2="6"/>' +
    '<line x1="6" y1="18" x2="6.01" y2="18"/></svg></span>'
  scope:
    'profile': '=?omegaProfileIcon'
    'icon': '=?icon'
    'color': '=?color'
    'options': '=options'
  link: (scope, element, attrs, ngModel) ->
    scope.profileIcons = profileIcons
    # Custom SVG icons for System (monitor) and server-like profiles, keeping
    # glyphs for Direct/Switch which have no meaningful server metaphor.
    scope.isSystem = scope.profile?.profileType == 'SystemProfile'
    scope.isSysIcon = scope.profile?.profileType == 'SystemProfile'
    scope.isSwitchIcon = scope.profile?.profileType == 'SwitchProfile'
    scope.isGlyphIcon = scope.profile?.profileType == 'DirectProfile'
    scope.isServerIcon = not scope.isSysIcon and not scope.isGlyphIcon and not scope.isSwitchIcon
    scope.isVirtual = (profile) ->
      profile?.profileType == 'VirtualProfile'
    scope.getIcon = (profile) ->
      type = profile?.profileType
      type = getVirtualTarget(profile, scope.options)?.profileType ? type
      profileIcons[type]
    scope.getColor = (profile) ->
      color = undefined
      while profile
        color = profile.color
        profile = getVirtualTarget(profile, scope.options)
      color
).directive('omegaProfileInline', ->
  restrict: 'A'
  template: '''
    <span omega-profile-icon="profile" options="options"></span>
    {{dispName ? dispName(profile) : profile.name}}
    '''
  scope:
    'profile': '=omegaProfileInline'
    'dispName': '=?dispName'
    'options': '=options'
).directive('omegaHtml', ($compile) ->
  restrict: 'A'
  link: (scope, element, attrs, ngModel) ->
    locals =
      $profile: (profile = 'profile', dispName = 'dispNameFilter',
        options = 'options') ->
        """
        <span class="profile-inline" omega-profile-inline="#{profile}"
          disp-name="#{dispName}" options="#{options}"></span>
        """
    getHtml = -> scope.$eval(attrs.omegaHtml, locals)
    scope.$watch getHtml, (html) ->
      element.html(html)
      $compile(element.contents())(scope)
).directive('omegaProfileSelect', ($timeout, profileIcons) ->
  restrict: 'A'
  templateUrl: 'partials/omega_profile_select.html'
  require: '?ngModel'
  scope:
    'profiles': '&omegaProfileSelect'
    'defaultText': '@?defaultText'
    'dispName': '=?dispName'
    'options': '=options'
  link: (scope, element, attrs, ngModel) ->
    scope.profileIcons = profileIcons
    scope.currentProfiles = []
    scope.dispProfiles = undefined
    updateView = ->
      scope.profileIcon = ''
      for profile in scope.currentProfiles
        if profile.name == scope.profileName
          scope.selectedProfile = profile
          scope.profileIcon = profileIcons[profile.profileType]
          break
    scope.$watch(scope.profiles, ((profiles) ->
      scope.currentProfiles = profiles || []
      if scope.dispProfiles?
        scope.dispProfiles = currentProfiles
      updateView()
    ), true)

    scope.toggled = (open) ->
      if open and not scope.dispProfiles?
        scope.dispProfiles = scope.currentProfiles
        scope.toggled = undefined

    if ngModel
      ngModel.$render = ->
        scope.profileName = ngModel.$viewValue
        updateView()

    scope.setProfileName = (name) ->
      if ngModel
        ngModel.$setViewValue(name)
        ngModel.$render()

    scope.getName = (profile) ->
      if profile
        scope.dispName(profile) || profile.name
)
