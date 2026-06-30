// Forward keyboard-shortcut commands to the active tab's content script.
chrome.commands.onCommand.addListener(async (command) => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab || !tab.id) return;
  const type = command === 'toggle-auto' ? 'toggleAuto'
    : command === 'pick-element' ? 'pick'
    : null;
  if (type) {
    try {
      await chrome.tabs.sendMessage(tab.id, { type });
    } catch (_e) {
      // No content script on this page (chrome://, web store, etc.) — ignore.
    }
  }
});
