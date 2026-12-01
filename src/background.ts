/**
 * Dev helper: reloads the unpacked extension from dist/ when the content script asks, so a
 * rebuild can be picked up without opening chrome://extensions.
 */
chrome.runtime.onMessage.addListener((msg: unknown) => {
  if ((msg as { type?: string })?.type === "vs-dev-reload") chrome.runtime.reload();
});
