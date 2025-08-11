// Background script for ChatGPT Smart Index
chrome.commands.onCommand.addListener((command) => {
  if (command === "toggle-sidebar") {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      const tab = tabs[0];
      if (tab && (tab.url.includes('chat.openai.com') || tab.url.includes('chatgpt.com'))) {
        chrome.tabs.sendMessage(tab.id, { action: "toggle-sidebar" }).catch(() => {
          // Ignore errors if content script isn't ready
        });
      }
    });
  }
});

// Listen for messages from content script
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === "ping") {
    sendResponse({ status: "ok" });
  }
  return true;
});