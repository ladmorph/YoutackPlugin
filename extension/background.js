if (typeof importScripts === "function") importScripts("youtrack/youtrack-background.js");

chrome.action.onClicked.addListener((tab) => {
  return globalThis.YouTrackBackground?.onAction(tab);
});
