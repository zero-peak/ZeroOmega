angular.module('omega').filter 'profiles', (builtinProfiles, profileOrder,
  isProfileNameHidden, isProfileNameReserved) ->

  charCodePlus = '+'.charCodeAt(0)
  builtinProfileList = (profile for _, profile of builtinProfiles)
  (options, filter) ->
    result = []
    for name, value of options when name.charCodeAt(0) == charCodePlus
      result.push value
    if (typeof filter == 'object' or (
      typeof filter == 'string' and filter.charCodeAt(0) == charCodePlus))
      if typeof filter == 'string'
        filter = filter.substr(1)
      result = OmegaPac.Profiles.validResultProfilesFor(filter, options)
    if filter == 'all'
      result = result.filter (profile) -> !isProfileNameHidden(profile.name)
      # Builtins are appended, but if the user's saved options also contain a
      # profile whose name matches a builtin (e.g. a stray '+system' entry), the
      # same name would appear twice, causing ngRepeat:dupes and aborting the
      # digest mid-way (sticky sidebar highlight). Skip duplicates.
      result = result.concat builtinProfileList.filter (bp) ->
        not result.some (p) -> p.name == bp.name
    else
      result = result.filter (profile) -> !isProfileNameReserved(profile.name)
    if filter == 'sorted'
      # The System profile is rendered as a FIXED item right under "Builtin" in
      # options.html, so exclude it from the draggable list.
      result = result.filter (profile) ->
        profile.name != 'system' and profile.name != '+system'
      order = options['-profileOrder']
      if order and order.length
        result.sort (a, b) ->
          ai = order.indexOf(a.name)
          bi = order.indexOf(b.name)
          if ai >= 0 and bi >= 0
            ai - bi
          else if ai >= 0
            -1
          else if bi >= 0
            1
          else
            profileOrder(a, b)
      else
        result.sort profileOrder
    # Defensive dedupe (any branch): duplicate profile names would make an
    # ngRepeat:dupes error throw mid-digest, aborting class updates.
    result = result.filter (p, i) ->
      result.findIndex((x) -> x.name == p.name) == i
    result

angular.module('omega').filter 'tr', (omegaTarget) ->
  (key, substitutions) ->
    s = omegaTarget.getMessage(key, substitutions)
    if globalThis.ZeroOmegaLanguage and
        typeof ZeroOmegaLanguage.wrapBidi == 'function'
      ZeroOmegaLanguage.wrapBidi(s)
    else
      s
angular.module('omega').filter 'dispName', (omegaTarget) ->
  (name) ->
    if typeof name == 'object'
      name = name.name
    s = omegaTarget.getMessage('profile_' + name) || name
    if globalThis.ZeroOmegaLanguage and
        typeof ZeroOmegaLanguage.wrapBidi == 'function'
      ZeroOmegaLanguage.wrapBidi(s)
    else
      s
