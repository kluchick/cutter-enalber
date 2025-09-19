// How to test: 
// 1. Open Cutter list page
// 2. Select environment in "Filter by BUOY Env" field (e.g., "BEACON | TCB-PERF2")
// 3. Click extension icon
// 4. Check console for server names that would be activated
//
// Configuration
const LEASE_DURATION_HOURS = 1; // allowed values: 1, 2, 4, 8, 16, 24, 48, 72, 96, 120
const POWER_ENDPOINT = "/power";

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
    parent.textContent = "Starting…";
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
  const environmentInput = document.getElementById('environment_input');
  const value = environmentInput ? environmentInput.value.trim() : '';
  return value;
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

// TEST MODE: Instead of sending requests, log server names to console
async function logPowerOnServer(instanceId, serverName, environmentName, leaseHours) {
  return { instanceId, serverName, environmentName, ok: true };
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

  const targets = allTargets.filter(t => {
    if (!t.instanceId || !t.serverName) return false;
    
    // Filter by server names defined in the selected environment
    return allowedServerNames.includes(t.serverName);
  });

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

(async function runParallelPowerOnWithEnvironmentFilter() {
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
    logPowerOnServer(instanceId, serverName, environmentName, LEASE_DURATION_HOURS)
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
  console.log(`Completed test run for ${targets.length} server(s) with ${LEASE_DURATION_HOURS}h lease duration.`);
})().catch(e => console.error("Fatal script error:", e));
