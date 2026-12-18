(() => {
  'use strict';
  const RAW_ORIGIN = String(globalThis.YOUTRACK_ORIGIN || 'https://youtrack-mapps.sovcombank.ru').trim().replace(/\/+$/, '');
  const parsedOrigin = new URL(RAW_ORIGIN);
  const ORIGIN = parsedOrigin.origin;
  const HOST = `${parsedOrigin.protocol}//${parsedOrigin.hostname}/*`;
  const SESSION_KEYS = ['youtrackLiveToken', 'youtrackExplicitConnection', 'youtrackTokenCapturedAt', 'youtrackTokenSourceUrl'];

  async function getSessionInfo() {
    const session = await chrome.storage.session.get(SESSION_KEYS);
    const connected = Boolean(session.youtrackLiveToken && session.youtrackExplicitConnection === true);
    return {
      token: connected ? session.youtrackLiveToken : null,
      connected,
      capturedAt: session.youtrackTokenCapturedAt || null,
      sourceUrl: session.youtrackTokenSourceUrl || null
    };
  }

  async function getSessionToken() {
    return (await getSessionInfo()).token;
  }

  function clearSessionToken() {
    return chrome.storage.session.remove(SESSION_KEYS);
  }

  globalThis.YouTrackConfig = Object.freeze({
    ORIGIN,
    HOST,
    getSessionInfo,
    getSessionToken,
    clearSessionToken
  });
})();
