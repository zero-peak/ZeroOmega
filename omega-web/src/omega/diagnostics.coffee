angular.module('omega').controller 'DiagnosticsCtrl', ($scope, $rootScope,
  omegaTarget, $timeout) ->
  DIAG_KEY = 'zeroOmega.diagnostics'

  $scope.proxyStatus = {}
  $scope.applyBusy = false
  $scope.diag = {enabled: false, entries: [], startedAt: 0}
  $scope.recent = []
  $scope.copied = false

  applyStatus = (status) ->
    $scope.proxyStatus = status or {}

  applyDiag = (d) ->
    d = d or {}
    entries = if Array.isArray(d.entries) then d.entries else []
    $scope.diag =
      enabled: !!d.enabled
      entries: entries
      startedAt: d.startedAt or 0
    $scope.recent = entries.slice(-25).reverse()

  load = ->
    try
      chrome.storage.local.get ['zeroOmega.proxyStatus', DIAG_KEY], (result) ->
        applyStatus(result and result['zeroOmega.proxyStatus'])
        applyDiag(result and result[DIAG_KEY])
        $scope.$applyAsync()
    catch e
      null

  load()

  try
    changed = (try browser?.storage?.onChanged) or chrome.storage.onChanged
    changed.addListener (changes, area) ->
      return unless area == 'local'
      if changes and changes['zeroOmega.proxyStatus']
        applyStatus(changes['zeroOmega.proxyStatus'].newValue)
        $scope.$applyAsync()
      if changes and changes[DIAG_KEY]
        applyDiag(changes[DIAG_KEY].newValue)
        $scope.$applyAsync()
  catch e
    null

  saveDiag = (next) ->
    next.startedAt = next.startedAt or 0
    next.startedAt = Date.now() if next.enabled and not next.startedAt
    payload = {}
    payload[DIAG_KEY] = next
    try
      chrome.storage.local.set payload, -> $scope.$applyAsync()
    catch e
      null

  $scope.setLogging = (enabled) ->
    entries = ($scope.diag.entries or []).slice()
    if enabled
      # Record the toggle here as well: the background may still be asleep
      # (Firefox event pages), and the user should see the session start.
      last = entries[entries.length - 1]
      fresh = not (last and last.code == 'logging:enabled' and
        Date.now() - last.t < 3000)
      if fresh
        entries.push
          t: Date.now()
          level: 'info'
          code: 'logging:enabled'
          msg: 'advanced logging enabled'
        if entries.length > 500
          entries.splice(0, entries.length - 500)
    saveDiag
      enabled: !!enabled
      entries: entries
      startedAt: if enabled then ($scope.diag.startedAt or Date.now()) else $scope.diag.startedAt

  $scope.clearLog = ->
    saveDiag
      enabled: $scope.diag.enabled
      entries: []
      startedAt: Date.now()

  pad = (n) -> if n < 10 then '0' + n else String(n)
  pad3 = (n) ->
    s = String(n)
    s = '0' + s while s.length < 3
    s

  stamp = (t) ->
    return '—' unless t
    d = new Date(t)
    "#{d.getFullYear()}-#{pad(d.getMonth() + 1)}-#{pad(d.getDate())} " +
      "#{pad(d.getHours())}:#{pad(d.getMinutes())}:#{pad(d.getSeconds())}." +
      pad3(d.getMilliseconds())

  buildReport = ->
    lines = []
    version = '?'
    try
      version = chrome.runtime.getManifest().version
    catch e
      null
    lines.push 'ZeroOmega diagnostics report'
    lines.push 'generated: ' + stamp(Date.now())
    lines.push 'extension version: ' + version
    lines.push 'userAgent: ' + ((try navigator.userAgent) or '')
    lines.push 'logging enabled: ' + (if $scope.diag.enabled then 'yes' else 'no')
    lines.push 'entries: ' + $scope.diag.entries.length
    lines.push ''
    lines.push '--- current proxy status ---'
    try
      lines.push JSON.stringify($scope.proxyStatus, null, 2)
    catch e
      lines.push String($scope.proxyStatus)
    lines.push ''
    lines.push '--- events ---'
    for e in $scope.diag.entries
      row = stamp(e.t) + '  ' + String(e.level or 'info').toUpperCase()
      row += '  ' + (e.code or '') + '  ' + (e.msg or '')
      if e.data?
        try
          row += '  ' + JSON.stringify(e.data)
        catch err
          row += '  ' + String(e.data)
      lines.push row
    lines.join '\r\n'

  copyFallback = (text) ->
    ta = document.createElement 'textarea'
    ta.value = text
    ta.style.position = 'fixed'
    ta.style.opacity = '0'
    document.body.appendChild ta
    ta.select()
    ok = false
    try
      ok = document.execCommand 'copy'
    catch e
      ok = false
    document.body.removeChild ta
    Promise.resolve ok

  $scope.copyReport = ->
    text = buildReport()
    done = (ok) ->
      return unless ok
      $scope.copied = true
      $scope.$applyAsync()
      $timeout (->
        $scope.copied = false
        $scope.$applyAsync()
      ), 2500
      return
    fail = -> copyFallback(text).then(done)
    p = null
    try
      p = navigator.clipboard.writeText(text) if navigator.clipboard?.writeText
    catch e
      p = null
    if p and p.then
      p.then((-> done(true)), fail)
    else
      fail()
    return

  $scope.exportReport = ->
    text = buildReport()
    d = new Date()
    name = "zeroomega-report-#{d.getFullYear()}#{pad(d.getMonth() + 1)}" +
      "#{pad(d.getDate())}-#{pad(d.getHours())}#{pad(d.getMinutes())}.txt"
    try
      blob = new Blob [text], {type: 'text/plain;charset=utf-8'}
      url = URL.createObjectURL blob
      a = document.createElement 'a'
      a.href = url
      a.download = name
      document.body.appendChild a
      a.click()
      document.body.removeChild a
      $timeout (-> URL.revokeObjectURL(url)), 4000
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
