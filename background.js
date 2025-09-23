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
    console.log('Background: Received notification request:', message.data);
    showNotification(message.data);
    sendResponse({success: true}); // Always send response
  }
  return true; // Keep message channel open for async response
});

// Show notification with color-coded icons
async function showNotification(data) {
  console.log('Background: Received notification request:', data);
  
  try {
    // Check if notifications are enabled
    const permission = await chrome.notifications.getPermissionLevel();
    console.log('Background: Notification permission level:', permission);
    
    if (permission !== 'granted') {
      console.error('Background: Notifications not granted, permission level:', permission);
      // Try simple alert as fallback
      console.log('Background: Falling back to console log:', data.message);
      return;
    }
    
    // Choose icon based on message type or content
    let iconUrl;
    if (data.type === 'warning' || data.message.includes('Patching') || data.message.includes('⚠️')) {
      // Red icon for patching/warning notifications
      iconUrl = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAADAAAAAwCAIAAADYYG7QAAAARUlEQVR4nO3OsQEAEADAMPz/M7slI0NzQeYef1mvA7dCUkgKSSEpJIWkkBSSQlJICkkhKSSFpJAUkkJSSApJISkkhaSQHEnhAV+0eRpfAAAAAElFTkSuQmCC';
    } else {
      // Green icon for success/ready notifications
      // iconUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAADAAAAAwCAIAAADYYG7QAAAARklEQVR4nO3OsQEAEADAMPz/M7ulI0NyQebY4yvrdeAmVISKUBEqQkWoCBWhIlSEilARKkJFqAgVoSJUhIpQESpCRagIlQNI4gFf9ZYnxgAAAABJRU5ErkJggg==';
      iconUrl = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAADAAAAAwCAIAAADYYG7QAAAARklEQVR4nO3OsQEAEADAMPz/M7ulI0NyQebY4yvrdeAmVISKUBEqQkWoCBWhIlSEilARKkJFqAgVoSJUhIpQESpCRagIlQNI4gFf9ZYnxgAAAABJRU5ErkJggg==';
    }
    
    // Start with simple notification first
    const notificationOptions = {
      type: 'basic',
      title: 'Cutter Extension',
      message: data.message,
      iconUrl: iconUrl
    };
    
    console.log('Background: Creating notification with options:', notificationOptions);
    
    chrome.notifications.create(notificationOptions, (notificationId) => {
      if (chrome.runtime.lastError) {
        console.error('Background: Notification creation failed:', chrome.runtime.lastError);
      } else {
        console.log('Background: Notification created successfully:', notificationId);
        
        // Debug: Check if notification exists after creation
        chrome.notifications.getAll((notifications) => {
          console.log('Background: All active notifications:', Object.keys(notifications));
          if (notifications[notificationId]) {
            console.log('Background: Our notification is active:', notifications[notificationId]);
          }
        });
      }
    });
    
  } catch (error) {
    console.error('Background: Error in showNotification:', error);
  }
}