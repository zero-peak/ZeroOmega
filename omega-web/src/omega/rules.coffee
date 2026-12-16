angular.module('omega').controller 'RulesCtrl', ($scope, $rootScope) ->
  $scope.ruleProfiles = []

  update = ->
    options = $rootScope.options
    return unless options
    list = []
    OmegaPac.Profiles.each options, (key, profile) ->
      count = 0
      count += profile.rules.length if profile.rules?.length
      count += profile.customRules.length if profile.customRules?.length
      if count > 0 or profile.profileType in ['SwitchProfile', 'RuleListProfile']
        list.push
          name: profile.name
          count: count
          profile: profile
    $scope.ruleProfiles = list

  $scope.$watch (-> $rootScope.options), update, true
  update()
