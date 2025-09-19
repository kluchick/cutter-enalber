chrome.action.onClicked.addListener(async (tab) => {
  if (!tab || !tab.id) return;
  await chrome.scripting.executeScript({
    target: { tabId: tab.id, allFrames: false },
    files: ["content.js"]
  });
});
