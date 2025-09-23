chrome.action.onClicked.addListener(async (tab) => {
  if (!tab || !tab.id) return;
  
  // Test notification when icon is clicked
  showNotification({
    message: "🔧 Cutter Extension activated! Test notification.",
    type: "success"
  });
  
  await chrome.scripting.executeScript({
    target: { tabId: tab.id, allFrames: false },
    files: ["content.js"]
  });
});

// Listen for messages from content script
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.action === 'showNotification') {
    showNotification(message.data);
    sendResponse({success: true});
  }
  return true; // Keep message channel open for async response
});

// Show notification with color-coded icons
async function showNotification(data) {
  try {
    // Check if notifications are enabled
    const permission = await chrome.notifications.getPermissionLevel();
    
    if (permission !== 'granted') {
      console.error('Notifications not granted, permission level:', permission);
      return;
    }
    
    // Choose icon based on message type or content
    let iconUrl;
    if (data.type === 'warning' || data.message.includes('Patching') || data.message.includes('⚠️')) {
      // Red icon for patching/warning notifications
      iconUrl = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAADAAAAAwCAIAAADYYG7QAAAARUlEQVR4nO3OsQEAEADAMPz/M7slI0NzQeYef1mvA7dCUkgKSSEpJIWkkBSSQlJICkkhKSSFpJAUkkJSSApJISkkhaSQHEnhAV+0eRpfAAAAAElFTkSuQmCC';
    } else {
      // Green icon for success/ready notifications
      iconUrl = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAADAAAAAwCAIAAADYYG7QAAAARklEQVR4nO3OsQEAEADAMPz/M7ulI0NyQebY4yvrdeAmVISKUBEqQkWoCBWhIlSEilARKkJFqAgVoSJUhIpQESpCRagIlQNI4gFf9ZYnxgAAAABJRU5ErkJggg==';
    }
    
    const notificationOptions = {
      type: 'basic',
      title: 'Cutter Extension',
      message: data.message,
      iconUrl: iconUrl
    };
    
    chrome.notifications.create(notificationOptions, (notificationId) => {
      if (chrome.runtime.lastError) {
        console.error('Notification creation failed:', chrome.runtime.lastError);
      }
    });
    
  } catch (error) {
    console.error('Error in showNotification:', error);
  }
}