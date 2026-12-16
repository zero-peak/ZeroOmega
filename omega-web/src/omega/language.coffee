angular.module('omega').controller 'LanguageCtrl', ($scope, $rootScope,
  $window, omegaTarget) ->
  $scope.availableLanguages = []
  $scope.selectedLanguage = ''
  $scope.downloading = false
  $scope.uploading = false
  $scope.uploadSuccess = false
  $scope.uploadError = ''
  $scope.languageBusy = false

  # Load available languages (sync API from js/language.js)
  loadLanguages = ->
    return if typeof ZeroOmegaLanguage == 'undefined'
    langs = ZeroOmegaLanguage.getAvailableLanguages()
    list = []
    for own code, lang of langs
      list.push {code: code, nativeName: lang.nativeName, name: lang.name}
    $scope.availableLanguages = list
    $scope.selectedLanguage = ZeroOmegaLanguage.getCurrentLanguage()

  loadLanguages()

  # The file input used to carry an inline onchange= handler, which the
  # extension CSP (script-src 'self') blocks. Wire it up from the controller
  # instead so "Upload language file" actually works.
  document.addEventListener 'change', (ev) ->
    target = ev.target
    if target and target.id == 'language-file-input'
      $scope.onUploadFileSelected()
      $scope.$applyAsync()

  # Language change handler: save and reload the page so the whole UI
  # re-renders with the new language.
  $scope.onLanguageChange = ->
    return if typeof ZeroOmegaLanguage == 'undefined'
    return unless $scope.selectedLanguage
    return if $scope.languageBusy
    $scope.languageBusy = true
    ZeroOmegaLanguage.setCurrentLanguage($scope.selectedLanguage).then ->
      $rootScope.showAlert
        type: 'success'
        i18n: 'options_languageChangeRestart'
        message: 'Language changed. The extension pages will reload to ' +
          'apply the new language.'
      $scope.languageBusy = false
      # small delay so the alert is visible, then reload the options page
      setTimeout (->
        $window.location.reload()
      ), 1200

  # Download language file
  $scope.downloadLanguageFile = ->
    return if typeof ZeroOmegaLanguage == 'undefined'
    $scope.downloading = true
    ZeroOmegaLanguage.downloadLanguageFile($scope.selectedLanguage or 'en')
      .then ->
        $scope.downloading = false
        $rootScope.showAlert
          type: 'success'
          i18n: 'options_languageFileDownloaded'
          message: 'Language file downloaded.'
      .catch (err) ->
        $scope.downloading = false
        console.error 'Download error:', err
        $rootScope.showAlert
          type: 'error'
          message: 'Download failed: ' +
            (if err and err.message then err.message else err)

  # Trigger file input
  $scope.triggerUpload = ->
    input = document.getElementById('language-file-input')
    if input
      input.value = ''
      input.click()

  # Upload language file
  $scope.onUploadFileSelected = ->
    input = document.getElementById('language-file-input')
    file = input and input.files and input.files[0]
    return unless file
    $scope.uploading = true
    $scope.uploadSuccess = false
    $scope.uploadError = ''

    if typeof ZeroOmegaLanguage == 'undefined'
      $scope.uploading = false
      $scope.uploadError = 'Language module not loaded.'
      return

    ZeroOmegaLanguage.uploadLanguageFile(file)
      .then (result) ->
        $scope.uploading = false
        $scope.uploadSuccess = true
        loadLanguages()
        msg = 'Language "' + result.name + '" added successfully!'
        i18nKey = null
        try
          i18nKey = 'options_languageUploadSuccess'
          msg = ZeroOmegaLanguage.getMessage('options_languageUploadSuccess',
            [result.name])
        catch e
          # keep default
          null
        $rootScope.showAlert
          type: 'success'
          i18n: i18nKey
          message: msg
      .catch (err) ->
        $scope.uploading = false
        $scope.uploadError =
          if err and err.message then err.message else 'Upload failed'
