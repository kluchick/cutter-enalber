// Prevent multiple script execution
(function() {
if (window.cutterExtensionLoaded) {
  return;
}
window.cutterExtensionLoaded = true;

// How to test: 
// 1. Open Cutter list page
// 2. Select environment in "Filter by BUOY Env" field (e.g., "BEACON | TCB-PERF2")
// 3. Click extension icon
// 4. Check console for server names that would be activated
//
// Configuration
const LEASE_DURATION_HOURS = 1; // Legacy: now lease duration is controlled by UI input (1-24 hours)
const POWER_ENDPOINT = "/power";

// TESTING MODE: Limit Enable All to only 2 servers with "tcb" in name
const TESTING_MODE = true;
const TEST_FILTER = "tcb";
const TEST_SERVER_LIMIT = 2;

// Utilities
function toParams(obj) {
  const p = new URLSearchParams();
  Object.entries(obj).forEach(([k, v]) => p.append(k, String(v)));
  return p.toString();
}

function setStartingUI(btn) {
  try {
    const parent = btn.parentElement;
    if (!parent) return;
    btn.remove();
    parent.textContent = "Working…";
  } catch {}
}

// Parse environments object from JavaScript string without eval (CSP safe)
function parseEnvironmentsObject(jsObjectStr) {
  try {
    // Convert JavaScript object notation to JSON by:
    // 1. Adding quotes around keys
    // 2. Handling trailing commas
    // 3. Converting single quotes to double quotes
    
    let jsonStr = jsObjectStr
      // Remove comments and extra whitespace
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\/\/.*$/gm, '')
      // Add quotes around unquoted keys
      .replace(/([{,]\s*)([a-zA-Z_$][a-zA-Z0-9_$\s|\-]*?)(\s*):/g, '$1"$2"$3:')
      // Convert single quotes to double quotes for string values
      .replace(/:\s*'([^']*)'/g, ': "$1"')
      // Handle array values with single quotes
      .replace(/\[\s*'([^']*?)'/g, '["$1"')
      .replace(/,\s*'([^']*?)'/g, ', "$1"')
      .replace(/'\s*,/g, '",')
      .replace(/'\s*\]/g, '"]')
      // Remove trailing commas
      .replace(/,(\s*[}\]])/g, '$1');

    const parsed = JSON.parse(jsonStr);
    return parsed;
    
  } catch (e) {
    // Fallback: extract key-value pairs using regex
    return parseEnvironmentsFallback(jsObjectStr);
  }
}

// Fallback parser for environments object
function parseEnvironmentsFallback(jsObjectStr) {
  try {
    const environments = {};
    
    // Match pattern: 'KEY': [ 'server1', 'server2', ... ],
    const envPattern = /'([^']+)':\s*\[\s*((?:'[^']*'(?:\s*,\s*)?)*)\s*\]/g;
    let match;
    
    while ((match = envPattern.exec(jsObjectStr)) !== null) {
      const envName = match[1];
      const serversStr = match[2];
      
      // Extract server names from the array string
      const serverPattern = /'([^']+)'/g;
      const servers = [];
      let serverMatch;
      
      while ((serverMatch = serverPattern.exec(serversStr)) !== null) {
        servers.push(serverMatch[1]);
      }
      
      environments[envName] = servers;
    }
    
    return environments;
    
  } catch (e) {
    return {};
  }
}

// Get selected environment from the datalist input
function getSelectedEnvironment() {
  try {
    const environmentInput = document.getElementById('environment_input');
    if (!environmentInput) return '';
    const value = environmentInput.value ? environmentInput.value.trim() : '';
    return value;
  } catch (e) {
    console.warn('Error getting selected environment:', e);
    return '';
  }
}

// Create and manage UI buttons for Enable/Disable All
function createActionButtons() {
  try {
    const environmentInput = document.getElementById('environment_input');
    if (!environmentInput) return;

  // Remove existing buttons and wrapper if they exist
  const existingWrapper = document.getElementById('cutter_extension_wrapper');
  if (existingWrapper) {
    existingWrapper.remove();
  }
  
  // Also remove any standalone button container that might exist
  const existingContainer = document.getElementById('cutter_extension_buttons');
  if (existingContainer) {
    existingContainer.remove();
  }

  const selectedEnv = getSelectedEnvironment();
  if (!selectedEnv) return; // No buttons if no environment selected

  // Create container for buttons
  const buttonContainer = document.createElement('div');
  buttonContainer.id = 'cutter_extension_buttons';
  buttonContainer.style.cssText = `
    display: flex !important;
    gap: 5px;
    align-items: center;
    z-index: 1000;
  `;

  // Create lease duration input
  const leaseInput = document.createElement('input');
  leaseInput.type = 'number';
  leaseInput.id = 'cutter_lease_duration';
  leaseInput.value = '2';
  leaseInput.min = '1';
  leaseInput.max = '24';
  leaseInput.title = 'Lease duration in hours';
  leaseInput.style.cssText = `
    width: 50px !important;
    padding: 6px 8px !important;
    border: 1px solid #ccc !important;
    border-radius: 4px !important;
    font-size: 14px !important;
    text-align: center !important;
    margin-right: 5px !important;
  `;

  // Create hours label
  const hoursLabel = document.createElement('span');
  hoursLabel.textContent = 'h';
  hoursLabel.style.cssText = `
    font-size: 14px !important;
    color: #666 !important;
    margin-right: 5px !important;
  `;

  // Create Enable All button
  const enableButton = document.createElement('button');
  enableButton.textContent = 'Start All';
  enableButton.style.cssText = `
    background-color: #28a745 !important;
    color: white !important;
    border: none !important;
    padding: 8px 16px !important;
    border-radius: 4px !important;
    cursor: pointer !important;
    font-size: 14px !important;
    font-weight: bold !important;
  `;
  enableButton.onmouseover = () => enableButton.style.backgroundColor = '#218838';
  enableButton.onmouseout = () => enableButton.style.backgroundColor = '#28a745';
  enableButton.onclick = () => handleEnableAll();

  // Create Disable All button
  const disableButton = document.createElement('button');
  disableButton.textContent = 'Stop All';
  disableButton.style.cssText = `
    background-color: #dc3545 !important;
    color: white !important;
    border: none !important;
    padding: 8px 16px !important;
    border-radius: 4px !important;
    cursor: pointer !important;
    font-size: 14px !important;
    font-weight: bold !important;
  `;
  disableButton.onmouseover = () => disableButton.style.backgroundColor = '#c82333';
  disableButton.onmouseout = () => disableButton.style.backgroundColor = '#dc3545';
  disableButton.onclick = () => handleDisableAll();

  // Add elements to container
  buttonContainer.appendChild(leaseInput);
  buttonContainer.appendChild(hoursLabel);
  buttonContainer.appendChild(enableButton);
  buttonContainer.appendChild(disableButton);

  // Insert buttons positioned under the environment dropdown
  // Find the parent container of the environment input to insert after it
  const inputParent = environmentInput.parentElement;
  if (inputParent) {
    // Create wrapper to position buttons correctly below the input
    const buttonWrapper = document.createElement('div');
    buttonWrapper.id = 'cutter_extension_wrapper';
    buttonWrapper.style.cssText = `
      display: flex !important;
      justify-content: flex-end !important;
      width: 100% !important;
      margin-top: 5px !important;
      margin-right: 0 !important;
    `;
    buttonWrapper.appendChild(buttonContainer);
    
    // Insert wrapper after the input's parent container
    inputParent.insertAdjacentElement('afterend', buttonWrapper);
  } else {
    // Fallback: insert after environment input directly
    environmentInput.insertAdjacentElement('afterend', buttonContainer);
  }
  } catch (e) {
    console.warn('Error creating action buttons:', e);
  }
}

// Monitor environment input changes
function setupEnvironmentMonitoring() {
  const environmentInput = document.getElementById('environment_input');
  if (!environmentInput) return;

  // Update buttons when input changes
  environmentInput.addEventListener('input', () => {
    setTimeout(createActionButtons, 100); // Small delay to ensure value is updated
  });

  // Update buttons when input loses focus (for manual typing)
  environmentInput.addEventListener('blur', () => {
    setTimeout(createActionButtons, 100);
  });

  // Update buttons when dropdown selection changes
  environmentInput.addEventListener('change', () => {
    setTimeout(createActionButtons, 100);
  });

  // Initial button creation
  createActionButtons();
}

// Get the environments object from the page (defined in JavaScript)
function getEnvironmentsObject() {
  try {
    // Try multiple ways to access the environments object
    let envObj = window.environments;
    
    if (!envObj || Object.keys(envObj).length === 0) {
      // Try to find environments in script content
      const scripts = document.querySelectorAll('script');
      for (const script of scripts) {
        const content = script.textContent || script.innerHTML;
        if (content.includes('const environments = {')) {
          try {
            // Extract the environments object from script content using safer parsing
            const envMatch = content.match(/const environments = (\{[\s\S]*?\n\s*\});/);
            if (envMatch) {
              const envJsonStr = envMatch[1];
              
              // Parse the JavaScript object manually to avoid CSP eval restriction
              envObj = parseEnvironmentsObject(envJsonStr);
              
              if (envObj && Object.keys(envObj).length > 0) {
                break;
              }
            }
          } catch (e) {
            console.warn('Failed to extract environments from script:', e);
          }
        }
      }
    }
    
    envObj = envObj || {};
    return envObj;
  } catch (e) {
    console.error('Could not access environments object:', e);
    return {};
  }
}

// Get list of server names for the selected environment
function getServerNamesForEnvironment(environmentName) {
  const environments = getEnvironmentsObject();
  
  // Check if exact match exists
  if (environments[environmentName]) {
    return environments[environmentName];
  }
  
  console.log(`Environment "${environmentName}" not found.`);
  return [];
}

// REAL MODE: Send actual power-on request
async function powerOnServer(instanceId, serverName, environmentName, leaseHours) {
  const body = toParams({
    lease_duration: leaseHours,
    instance_id: instanceId,
    action: "ON"
  });

  const resp = await fetch(new URL(POWER_ENDPOINT, location.origin).toString(), {
    method: "POST",
    credentials: "include",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8",
      "HX-Request": "true",
      "HX-Target": instanceId,
      "HX-Current-URL": location.href,
      "X-Requested-With": "XMLHttpRequest"
    },
    body
  });

  const text = await resp.text();

  // Replace the row DOM the same way htmx would (hx-swap="outerHTML")
  const row = document.getElementById(instanceId);
  if (row && text && resp.ok) {
    try {
      row.outerHTML = text;
    } catch (e) {
      console.warn(`DOM replace failed for ${instanceId}:`, e);
    }
  }

  if (!resp.ok) {
    throw new Error(`HTTP ${resp.status} for ${instanceId}: ${text.slice(0, 200)}`);
  }

  return { instanceId, serverName, environmentName, ok: true };
}

// Get lease duration from input field
function getLeaseDuration() {
  const leaseInput = document.getElementById('cutter_lease_duration');
  if (leaseInput && leaseInput.value) {
    const duration = parseInt(leaseInput.value);
    // Validate: allow all values from 1 to 24 hours
    if (duration >= 1 && duration <= 24) {
      return duration;
    }
  }
  return 2; // Default fallback
}

// Handle Enable All button click
async function handleEnableAll() {
  const selectedEnvironment = getSelectedEnvironment();
  if (!selectedEnvironment) {
    console.log('No environment selected');
    return;
  }

  const leaseDuration = getLeaseDuration();
  console.log(`Enabling all servers in "${selectedEnvironment}" for ${leaseDuration}h...`);
  
  const targets = await collectTargetsWithRetry();
  if (targets.length === 0) {
    console.log('No stopped servers found to enable');
    return;
  }

  console.log(`Found ${targets.length} stopped server(s) that will be powered on:`);
  
  // UI feedback
  targets.forEach(({ btn }) => setStartingUI(btn));

  // Execute power-on for all targets (real HTTP requests)
  const promises = targets.map(({ instanceId, serverName, environmentName }) =>
    powerOnServer(instanceId, serverName, environmentName, leaseDuration)
      .then(r => { 
        console.log(`✓ ${serverName}`); 
        return r; 
      })
      .catch(err => { 
        console.error(`✗ ${serverName}`, err); 
        return { instanceId, serverName, environmentName, ok: false, error: err.message }; 
      })
  );

  await Promise.allSettled(promises);
  console.log(`Completed enabling ${targets.length} server(s) with ${leaseDuration}h lease duration.`);
}

// Handle Disable All button click  
async function handleDisableAll() {
  const selectedEnvironment = getSelectedEnvironment();
  if (!selectedEnvironment) {
    console.log('No environment selected');
    return;
  }

  console.log(`Disabling all servers in "${selectedEnvironment}"...`);
  
  // Find running servers (button-power-off class)
  const runningTargets = collectRunningTargetsWithEnvironmentFilter();
  if (runningTargets.length === 0) {
    console.log('No running servers found to disable');
    return;
  }

  console.log(`Found ${runningTargets.length} running server(s) that will be powered off:`);
  
  // UI feedback
  runningTargets.forEach(({ btn }) => setStartingUI(btn));

  // Execute power-off for all targets (real HTTP requests)
  const promises = runningTargets.map(({ instanceId, serverName, environmentName }) =>
    powerOffServer(instanceId, serverName, environmentName)
      .then(r => { 
        console.log(`✓ ${serverName} (disabled)`); 
        return r; 
      })
      .catch(err => { 
        console.error(`✗ ${serverName}`, err); 
        return { instanceId, serverName, environmentName, ok: false, error: err.message }; 
      })
  );

  await Promise.allSettled(promises);
  console.log(`Completed disabling ${runningTargets.length} server(s).`);
}

// REAL MODE: Send actual power-off request
async function powerOffServer(instanceId, serverName, environmentName) {
  const body = toParams({
    instance_id: instanceId,
    action: "OFF"
  });

  const resp = await fetch(new URL(POWER_ENDPOINT, location.origin).toString(), {
    method: "POST",
    credentials: "include",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8",
      "HX-Request": "true",
      "HX-Target": instanceId,
      "HX-Current-URL": location.href,
      "X-Requested-With": "XMLHttpRequest"
    },
    body
  });

  const text = await resp.text();

  // Replace the row DOM the same way htmx would (hx-swap="outerHTML")
  const row = document.getElementById(instanceId);
  if (row && text && resp.ok) {
    try {
      row.outerHTML = text;
    } catch (e) {
      console.warn(`DOM replace failed for ${instanceId}:`, e);
    }
  }

  if (!resp.ok) {
    throw new Error(`HTTP ${resp.status} for ${instanceId}: ${text.slice(0, 200)}`);
  }

  return { instanceId, serverName, environmentName, ok: true };
}

// Collect running servers for disable functionality
function collectRunningTargetsWithEnvironmentFilter() {
  const selectedEnvironment = getSelectedEnvironment();
  
  if (!selectedEnvironment) {
    console.log('No environment selected in the filter field. Please select an environment first.');
    return [];
  }
  
  // Get list of server names for the selected environment
  const allowedServerNames = getServerNamesForEnvironment(selectedEnvironment);
  
  if (allowedServerNames.length === 0) {
    console.log(`No servers found for environment: ${selectedEnvironment}`);
    return [];
  }

  // Select only "running" rows with Power Off buttons
  const btns = Array.from(document.querySelectorAll('button.button-power-off[id$="_power_button"]'));

  const allTargets = btns.map((btn) => {
    const hxGet = btn.getAttribute("hx-get") || "";
    let instanceId = null;
    const m = hxGet.match(/\/power\/([^/?#\s]+)/);
    if (m) instanceId = m[1];
    if (!instanceId) instanceId = btn.id.replace(/_power_button$/, "");
    
    // Find the server row to get server name
    const row = btn.closest('tr.server-row');
    const serverName = row ? row.getAttribute('name') : '';
    
    return { btn, instanceId, serverName, environmentName: selectedEnvironment };
  });

  const targets = allTargets.filter(t => {
    if (!t.instanceId || !t.serverName) return false;
    
    // Filter by server names defined in the selected environment
    return allowedServerNames.includes(t.serverName);
  });

  return targets;
}

function collectTargetsWithEnvironmentFilter() {
  // Get selected environment from the input field
  const selectedEnvironment = getSelectedEnvironment();
  
  if (!selectedEnvironment) {
    console.log('No environment selected in the filter field. Please select an environment first.');
    return [];
  }
  
  // Get list of server names for the selected environment
  const allowedServerNames = getServerNamesForEnvironment(selectedEnvironment);
  
  if (allowedServerNames.length === 0) {
    console.log(`No servers found for environment: ${selectedEnvironment}`);
    return [];
  }

  // Select only "stopped" rows with Power On buttons
  const btns = Array.from(document.querySelectorAll('button.button-power-on[id$="_power_button"]'));

  const allTargets = btns.map((btn) => {
    const hxGet = btn.getAttribute("hx-get") || "";
    let instanceId = null;
    const m = hxGet.match(/\/power\/([^/?#\s]+)/);
    if (m) instanceId = m[1];
    if (!instanceId) instanceId = btn.id.replace(/_power_button$/, "");
    
    // Find the server row to get server name
    const row = btn.closest('tr.server-row');
    const serverName = row ? row.getAttribute('name') : '';
    
    return { btn, instanceId, serverName, environmentName: selectedEnvironment };
  });

  let targets = allTargets.filter(t => {
    if (!t.instanceId || !t.serverName) return false;
    
    // Filter by server names defined in the selected environment
    return allowedServerNames.includes(t.serverName);
  });

  // TESTING MODE: Apply additional filtering for Enable All
  if (TESTING_MODE) {
    const tcbTargets = targets.filter(t => t.serverName.includes(TEST_FILTER));
    if (tcbTargets.length > 0) {
      targets = tcbTargets.slice(0, TEST_SERVER_LIMIT);
      console.log(`TESTING MODE: Limited to ${targets.length} servers with "${TEST_FILTER}" in name:`, 
        targets.map(t => t.serverName));
    }
  }

  return targets;
}

// Wait for environments to load and retry collection
async function collectTargetsWithRetry(maxRetries = 3) {
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    const targets = collectTargetsWithEnvironmentFilter();
    
    if (targets.length > 0) {
      return targets;
    }
    
    // If no targets found and environments object is empty, wait and retry
    const environments = getEnvironmentsObject();
    if (Object.keys(environments).length === 0 && attempt < maxRetries) {
      await new Promise(resolve => setTimeout(resolve, 1000));
      continue;
    }
    
    // If environments exist but no targets, don't retry
    if (Object.keys(environments).length > 0) {
      break;
    }
  }
  
  return [];
}

// Initialize the extension - setup UI monitoring instead of immediate execution
(function initializeCutterExtension() {
  try {
    // Wait for DOM to be ready, then setup monitoring
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', () => {
        setTimeout(setupEnvironmentMonitoring, 500);
      });
    } else {
      // DOM is already ready
      setTimeout(setupEnvironmentMonitoring, 500);
    }
  } catch (e) {
    console.error("Fatal script error:", e);
  }
})();

// Legacy function for direct extension icon usage (if needed)
async function runParallelPowerOnWithEnvironmentFilter() {
  const targets = await collectTargetsWithRetry();
  
  if (targets.length === 0) {
    console.log('No targets found. Check environment selection and server availability.');
    return;
  }

  const selectedEnvironment = getSelectedEnvironment();
  
  console.log(`Found ${targets.length} stopped server(s) in "${selectedEnvironment}" that would be powered on:`);
  
  // UI feedback and parallel operations (in test mode, just logging)
  targets.forEach(({ btn }) => setStartingUI(btn));

  const promises = targets.map(({ instanceId, serverName, environmentName }) =>
    powerOnServer(instanceId, serverName, environmentName, LEASE_DURATION_HOURS)
      .then(r => { 
        console.log(`✓ ${serverName}`); 
        return r; 
      })
      .catch(err => { 
        console.error(`✗ ${serverName}`, err); 
        return { instanceId, serverName, environmentName, ok: false, error: err.message }; 
      })
  );

  await Promise.allSettled(promises);
  console.log(`Completed enabling ${targets.length} server(s) with ${LEASE_DURATION_HOURS}h lease duration.`);
}

})(); // End of IIFE wrapper
