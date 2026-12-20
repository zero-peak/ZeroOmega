# ZeroOmega 3.6.74 — applied review plan

Executed in the order the external review (docs/external-review-chatgpt.md) prioritised:
P0 routing determinism → P1 popup + settings architecture + visual simplification →
P2 runtime overhead. P3 (framework migration) deliberately not done.

## P0 — deterministic proxy controller (`omega-target-chromium-extension/src/coffee/background.coffee`)

`proxyImpl.applyProfile` is now wrapped by a single controller ("proxyController"):

- **One serialized queue** with a monotonic generation: a newer request drops older
  queued ones instead of racing them; every apply takes a generation number.
- **Desired vs applied record** persisted in `chrome.storage.local['zeroOmega.proxyStatus']`:
  `state` (idle | applying | applied | failed | external), `desiredProfile/Revision`,
  `appliedProfile/Revision/Sig`, `appliedMode`, `levelOfControl`, `pacHash`,
  `lastApplyStarted/Completed`, `lastApplyError`, `platform`.
- **Verification after apply**: `chrome.proxy.settings.get` → `parseExternalProfile`
  to confirm the profile the browser actually resolves matches the requested one.
  `controlled_by_other_extensions` / `not_controllable` → state `external`,
  mismatch → `failed` with the reason.
- **Startup reconciliation / skip**: on worker wake, if the same signature is already
  applied, the browser is only *verified*; PAC regeneration and `settings.set` are
  skipped. This removes the repeated PAC build that used to happen on every MV3 wake.
- **External changes** (`chrome.proxy.settings.onChange`) are mirrored into the record.
- New background message `getProxyStatus`; new options page **Advanced → Diagnostics**
  shows the live record and has a *Re-apply current profile* action.

## P1 — popup hierarchy (`omega-web/src/popup/`)

- Header now carries **Rules** and **Settings** icon buttons; the four-item bottom
  navigation was removed. (Reset-order moved to Settings → Appearance → Popup.)
- **Hero card** = active profile + live applied-state pill
  (`Applying… / Applied / Apply failed / External override`), fed by
  `zeroOmega.proxyStatus` (message + `storage.onChanged`, with a `getProxyStatus` probe).
- Removed redundant bottom-nav CSS; list has bottom breathing room again.

## P1 — settings information architecture (`omega-web/src/`)

Sidebar is now five groups:

| Group | Items |
|---|---|
| General | General |
| Profiles | System + user profiles, New profile, Import/Export |
| Rules | new **Rules** hub (profiles that carry rules, with counts) |
| Appearance | merged **Appearance** = Theme sections + Interface sections |
| Advanced | Builtin, Diagnostics, About |

Old `#!/ui` and `#!/theme` links redirect to `#!/appearance`.

Visual simplification: accent-colour picker, density control and their CSS/code removed
(one fixed accent, semantic colours only); nested `settings-group` card inside the
Quick-switch section turned into a plain subgroup; popup order reset added to Appearance.

## P2 — resource use

- Startup apply skip (above) — the biggest recurring CPU cost on MV3.
- PAC generation remains cached per profile+revision (unchanged engine).
- Not done, listed for the next pass: subsetting the 1.1 MB Material Symbols font to the
  ~25 used ligatures (needs network/tooling offline-unavailable here), replacing the
  sync XHR locale loader, further AngularJS watcher reduction.

## Verification

- Headless Chrome 158 with the unpacked build: sidebar groups, Diagnostics record,
  re-apply (revision 1→2), apply direct→system round-trip (generations 3→4), Appearance
  page (8 cards, 4 sliders, language select), popup header/hero/status, zero console
  errors.
- Test suites unchanged vs baseline: omega-pac 139 pass / 4 pre-existing env failures,
  omega-target 8 / 5 pre-existing, omega-web and extension pass.
- Both archives: 369 entries, `testzip()` clean, version 3.6.74.

## Layout & theme sweep (follow-up fix pass)

Audited every options route (`about, appearance, general, io, builtin, system,
rules, diagnostics, profile/proxy, profile/auto switch`, the New-profile modal and
the switched profile page) with headless Chrome for: controls overlapping their
labels, clipped content, collapsed buttons, light-theme chrome in dark mode.

Fixed:
- **Switch overlapping its label** (Import/Export, General, Appearance…): Bootstrap
  positions `.checkbox input` absolutely (`margin-left:-20px`); inside the flex label
  of the new toggle it landed on top of the text. Forced `position: static; margin: 0`.
  Same for radios inside settings cards (`padding-left:0`, static input).
- **Input-group addons** (URI / TOKEN / http:// prefix) stayed Bootstrap `#eee`.
- **Disabled / read-only fields** (system profile editor) stayed light gray.
- **Switch-rule and fixed-server table rows** turned white: options.less hard-coded
  `.shepherd-enabled { background:#fff }` and the class stays on rows, so the whole
  table was white in dark mode.
- **Guided tour popover** (shepherd v2 theme-arrows) was a white panel with a #eee
  header and blue button; restated with theme tokens and the arrow triangle removed.
- **Appearance sliders**: native range track painted white; now a themed track with an
  accent fill (JS keeps `--zo-pct` in sync on load/change/reset), 14px thumb with ring
  and focus state, Firefox `::-moz-range-progress` equivalent.
- **`color-scheme`** is now always emitted on `:root` (`light`, `dark` or `light dark`
  for auto) so native scrollbars/controls follow the chosen mode instead of the OS.
- **Preset themes dropdown** shows a “No preset” placeholder instead of an empty box
  (new key `options_themeNone`, en + fa).

Re-audit after the fixes: all routes report zero overlaps / clipped nodes / light
chrome; only the intentional light swatches in the Display-mode preview tiles remain.

## Disabled fields & table gridlines (reported from Profile :: system)

- Disabled/read-only `.form-control` (SERVER/PORT when protocol is DIRECT) were painted
  Bootstrap's `#eee` because `.form-control[disabled]` never got dark values. Now
  `--zo-surface-2` background, muted text, `cursor: not-allowed`, same for disabled
  select/textarea.
- Gridlines of `.table-bordered` / `.fixed-servers` / `.switch-rules` came from Bootstrap
  `#ddd` and options.less `#f0f1f2`; now `var(--zo-border)` everywhere.
- Also themed: guided-tour highlights (`.shepherd-active .condition-help-section`,
  `.sort-bar`, highlighted sidebar link) and the cycle-profile editor list
  (`.cycle-profile-container li` was `#ddd`, active `#e4ffcd`) plus the colour swatch border.

## Light theme consistency (reported: dark buttons / dropdown in light mode)

Cause: a legacy base16 preset theme was still stored in `-customCss`. Its `base.css`
restyles Bootstrap components (`.btn-default`, `.dropdown-menu`, tables, modal) with
the preset's own palette (`--defaultBackground`, `--lighterBackground`, ...), while the
page itself and the new cards follow the appearance tokens — so a dark preset painted
dark controls on a light page.

Fixes:
- `buildOptionsCss` (options) and `buildPopupThemeCss` (popup) now redirect the legacy
  preset variables (`--defaultBackground`, `--defaultForeground`, `--lighterBackground`,
  `--selectionBackground`, `--highlightBackground`, `--primaryColor`, `--infoColor`,
  `--positiveColor`, `--negativeColor`, `--warningColor`, `--whiteColor`, ...) to the
  appearance tokens with `!important`. An old preset can no longer inject colours that
  contradict Light/Dark/Auto — in the options page they map to `--zo-*`, in the popup
  to `--om-*`.
- Choosing a preset in Appearance now also flips Display mode to match the preset's
  dark/light flag (the 🌚/🌞 marker).
- `.btn-default` active/open/focus states and `.dropdown-menu > .active > a` were still
  Bootstrap defaults (`#d4d4d4` / `#337ab7`); now token colours (surface-2 and
  accent-soft + accent text). Legacy `base.css` `.btn:hover` outline removed.
- `color-scheme` is now always declared in the popup too (`light dark` for Auto).

Audited in emulated light mode: popup (closed + dropdown open) clean; options routes
clean; only intentional items remain (the Light/Dark preview swatches and the red
"=" sample in General). Also re-checked with a dark preset stored: buttons, dropdown
menu, trigger and cards all follow Light.

## Sidebar icon set (chosen: A line icons; Apply/Discard from B soft tile)

Applied only to the ten arrowed sidebar items (preview: `docs/icon-sets-preview.html`):
- `options.jade`: General (sliders), Import/Export (tray + up/down arrows), Rules
  (bullets), Appearance (half-filled circle), Diagnostics (pulse), About (circle-i),
  New profile (circle-plus) are inline SVG line glyphs in `span.om-nav-ico`;
  Apply changes and Discard changes use the **soft-tile** style: a rounded tile at 15%
  of currentColor with a check / × glyph inside (`span.om-nav-ico.om-nav-ico-tile`).
- Auto-switch profile row: `omega-decoration.coffee` now renders a cycle-arrows SVG
  (`om-profile-switch-icon`, coloured by the profile colour) instead of
  `glyphicon-retweet` for `SwitchProfile`; `isServerIcon` excludes it so only one icon
  renders. The popup (`popup/js/profiles.js`) switches to the same SVG so list and
  dropdown stay consistent.
- Sizing: new classes added to the static CSS (modern-theme.css) and to the generated
  `optionsIconSize` rules in `master.coffee` (box `X+3`, svg `X+1`), so the options
  icon-size slider still scales them.
- Untouched: Builtin, system, Direct, other profile types, search and alert glyphs.

## CI build verified

The `Build and Release` workflow ran successfully on GitHub Actions (run
49918374145): dependencies installed, grunt build, `scripts/package-release.py`,
artifact upload and release publication all passed. Release `v3.6.74` ships
`ZeroOmega-Chromium-3.6.74.zip`, `ZeroOmega-Firefox-3.6.74.xpi` and
`SHA256SUMS.txt`; the published xpi matches its checksum, has 369 entries,
`testzip()` clean and version 3.6.74.

## 3.6.82 — sidebar IA, System profile page, system/direct modes

- Sidebar: Import/Export, Appearance and Built-in moved from their own
  Appearance/Advanced groups into the **General** group (order: General,
  Import/Export, Appearance, Built-in). Groups now: General, Profiles, Rules,
  Advanced (Diagnostics, About).
- System profile page: `profileTemplates['SystemProfile']` now maps to
  `partials/system.html` (rewritten `system.jade`, previously dead code) — an
  info card (lead `popup_system_desc` + new `options_systemProfileHelp`), no
  Proxy Servers / Bypass list. Custom-rules panel is hidden for `SystemProfile`
  and `DirectProfile` (`profile.jade`). System and Direct apply to the browser's
  own system/direct proxy modes (Chromium `clear()` → mode `system`; direct →
  mode `direct`; Firefox listener returns `undefined` / direct), so neither owns
  servers or rules.
- i18n: `options_systemProfileHelp` added to en_US, fa, ru;
  `LOCALE_CACHE_VERSION` bumped 3 → 4 so cached dictionaries refresh.
- Verified headless Chromium (fresh profile): sidebar order as above; System
  page renders the card only (no servers table, no bypass textarea, custom
  rules panel hidden); apply 55555 → `fixed_servers`, system → `system`
  (`controllable_by_this_extension`, state `applied`), direct → `direct`;
  fa strings render without overflow. Packaged 3.6.82 (369 entries, clean).

## 3.6.83 — version visible in the build; versioned archives

- Sidebar brand now shows the extension version as a small pill (`v3.6.83`):
  `span.om-brand-ver` in `options.jade` (CSS `.side-nav h1 .om-brand-ver` in
  `modern-theme.css`), value `$scope.extVersion` from
  `chrome.runtime.getManifest().version` in `MasterCtrl` (About already showed
  the same value as `about_version`).
- `scripts/package-release.py` writes each target twice from the same bytes:
  versioned `dist/ZeroOmega-Chromium-<ver>.zip` / `dist/ZeroOmega-Firefox-<ver>.xpi`
  (the names published by the CI release and handed to the user) plus the legacy
  `dist/chromium-release.zip` / `dist/firefox-release.xpi` aliases the workflow
  copies. It refuses to package when the two overlay manifests disagree on the
  version and drops stale versioned archives from earlier builds.
- Both overlay manifests bumped together (3.6.83) so the Chromium and Firefox
  builds report one build number. The 3.6.82 Chromium zip already carried the
  new sidebar grouping; a Chrome copy installed from an older zip (pre-3.6.82)
  is what still shows the five-group sidebar.

## 3.6.84 — active profile lost after a browser restart

- Symptom: after closing and reopening the browser the selected profile was not applied. A page
  requested right after start spun forever; switching to another profile and back "fixed" it.
- Cause (Firefox): the background is an MV3 event page, so it is re-created on every browser
  start, while `FirefoxProxyImpl` keeps the active profile only in memory. The controller's
  restart shortcut compared the stored `appliedSig`/`appliedProfile` with the desired profile and
  skipped `applyProfile` when they matched - so the fresh listener never received a profile and
  `proxy.onRequest` returned a promise that never settled, hanging every request.
- The same shortcut trusted `controllable_by_this_extension` for non-system profiles, which
  actually means "nothing of ours is applied" (browser default). Now that state only counts for the
  System profile; for the rest a strict `controlled_by_this_extension` is required, except for
  Firefox whose listener keeps routing while the browser refuses to store settings
  (`listenerRouting: true` on `FirefoxProxyImpl`, extension not allowed in private windows).
- The skip is gone: every (re)initialisation hands the profile to the proxy implementation. The
  stored record is status only, never a reason to skip the apply.
- Safety net: `proxy.onRequest` still waits for the pending apply, but only for 5 s, then falls
  back to the browser's own settings instead of hanging forever.
- Verified end to end headless: Chromium (clear settings -> kill service worker -> wake ->
  `fixed_servers` re-applied, traffic flows) and Firefox with a real browser restart (old 3.6.83:
  zero requests reach the proxy after restart; new build: page loads and `zo-probe.test` goes
  through the proxy).
