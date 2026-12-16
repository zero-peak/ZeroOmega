angular.module('omega').controller 'DiagnosticsCtrl', ($scope, $rootScope,
  omegaTarget) ->
  $scope.proxyStatus = {}
  $scope.applyBusy = false

  applyStatus = (status) ->
    $scope.proxyStatus = status or {}

  load = ->
    try
      chrome.storage.local.get 'zeroOmega.proxyStatus', (result) ->
        applyStatus(result?['zeroOmega.proxyStatus'])
        $scope.$applyAsync()
    catch e
      null

  load()

  try
    chrome.storage.onChanged.addListener (changes, area) ->
      if area == 'local' and changes?['zeroOmega.proxyStatus']
        applyStatus(changes['zeroOmega.proxyStatus'].newValue)
        $scope.$applyAsync()
  catch e
    null

  $scope.reapply = ->
    return if $scope.applyBusy
    $scope.applyBusy = true
    omegaTarget.state('currentProfileName').then (name) ->
      name ?= $scope.proxyStatus?.desiredProfile
      unless name
        $scope.applyBusy = false
        return
      chrome.runtime.sendMessage {method: 'applyProfile', args: [name]}, (res) ->
        $scope.applyBusy = false
        $scope.$applyAsync()
