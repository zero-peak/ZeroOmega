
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
  const isAllowedIncognitoAccess = !chrome.contextMenus || await browser.extension.isAllowedIncognitoAccess()
  if (hasPermission) {
    document.querySelector('.site-permissions-required').remove()
  }
  if (isAllowedIncognitoAccess) {
    document.querySelector('.incognito-access-required').remove()
  }
  dialogEl.remove()
  document.body.style.opacity = '';
}, {once: true})
const btn = document.querySelector('#grant-permissions-btn')
btn.onclick = async ()=>{
  const permissionValue = {origins: ["<all_urls>"]}
  const hasPermission = await browser.permissions.request(permissionValue);
  const isAllowedIncognitoAccess = !chrome.contextMenus || await browser.extension.isAllowedIncognitoAccess()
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
