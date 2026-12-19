function isFirefox() {
  try { return typeof browser !== 'undefined' && !!browser.runtime.getBrowserInfo } catch (e) { return false }
}

// Both Firefox and desktop Chromium need this for proxy changes / private windows, and
// only a browser without the API at all (Android) can skip the check.
async function isAllowedInPrivateWindows() {
  try {
    if (!browser.extension || !browser.extension.isAllowedIncognitoAccess) { return true }
    return !!(await browser.extension.isAllowedIncognitoAccess())
  } catch (e) { return true }
}

window.addEventListener('load', async function(){
  // translate static UI
  const t = (k) => { const s = (chrome?.i18n?.getMessage) ? chrome.i18n.getMessage(k) : ''; return s || ''; }
  document.querySelectorAll('[data-i18n]').forEach(function(el) {
    const s = t(el.getAttribute('data-i18n'));
    if (s) { el.textContent = s; }
  });
  const apiUrl = 'https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/API/proxy/onRequest';
  const siteStrong = document.querySelector('.site-permissions-required strong');
  if (siteStrong) {
    const s = t('popup_grantSite');
    if (s) { siteStrong.innerHTML = s.replace(/proxy\.onRequest/g, '<a href="' + apiUrl + '" target="_blank">proxy.onRequest</a>'); }
  }
  const btn = document.getElementById('grant-permissions-btn')
  if (btn) { btn.textContent = t('popup_grantSiteBtn') || btn.textContent }
  const dialogEl = document.querySelector('.loading-dialog')
  dialogEl.showModal()
  dialogEl.addEventListener('cancel', (e)=>e.preventDefault())
  const permissionValue = {origins: ["<all_urls>"]}
  const hasPermission = await browser.permissions.contains(permissionValue);
  const isAllowedIncognitoAccess = await isAllowedInPrivateWindows();
  if (hasPermission) {
    document.querySelector('.site-permissions-required')?.remove()
  }
  if (isAllowedIncognitoAccess) {
    document.querySelector('.incognito-access-required')?.remove()
  }
  // "Run on sites with restrictions" is Firefox-only and has no API behind it, so it is
  // listed as instructions rather than checked.
  const restricted = document.querySelector('.restricted-sites-required')
  if (restricted && isFirefox()) {
    restricted.hidden = false
  }
  dialogEl.remove()
  document.body.style.opacity = '';
}, {once: true})
const btn = document.querySelector('#grant-permissions-btn')
btn.onclick = async ()=>{
  const permissionValue = {origins: ["<all_urls>"]}
  const hasPermission = await browser.permissions.request(permissionValue);
  const isAllowedIncognitoAccess = await isAllowedInPrivateWindows()
  if (hasPermission) {
    document.querySelector('.site-permissions-required')?.remove()
  }
  if (isAllowedIncognitoAccess) {
    document.querySelector('.incognito-access-required')?.remove()
  }
  if (hasPermission && isAllowedIncognitoAccess) {
    location.href = 'index.html'
  }
}
