/**
 * Cutter Extension - Server Power Management
 * 
 * This content script adds bulk server power management functionality to Cutter list pages.
 * It allows users to start/stop all servers in a selected environment with configurable lease duration.
 * 
 * @version 1.0.0
 * @author Cutter Extension Team
 */

// Prevent multiple script execution
(function() {
'use strict';

if (window.cutterExtensionLoaded) {
  return;
}
window.cutterExtensionLoaded = true;

// ================================
// CONFIGURATION CONSTANTS
// ================================

const CONFIG = {
  // API Configuration
  POWER_ENDPOINT: '/power',
  
  // Lease Duration Settings
  DEFAULT_LEASE_HOURS: 2,
  MIN_LEASE_HOURS: 1,
  MAX_LEASE_HOURS: 24,
  
  // Testing Mode Configuration
  TESTING_MODE: false,
  TEST_FILTER: 'tcb',
  TEST_SERVER_LIMIT: 2,
  
  // UI Configuration
  DOM_READY_DELAY: 500,
  INPUT_CHANGE_DELAY: 100,
  
  // Element IDs
  ELEMENTS: {
    ENVIRONMENT_INPUT: 'environment_input',
    LEASE_DURATION_INPUT: 'cutter_lease_duration',
    EXTENSION_WRAPPER: 'cutter_extension_wrapper',
    BUTTON_CONTAINER: 'cutter_extension_buttons'
  },
  
  // CSS Classes
  CLASSES: {
    POWER_ON_BUTTON: 'button-power-on',
    POWER_OFF_BUTTON: 'button-power-off',
    SERVER_ROW: 'server-row'
  },

  // Server Exclusion Rules
  EXCLUDED_SERVERS: [
    // Add full server names that should be ignored by bulk actions, e.g.:
    'perf2-spn1-w',
    'perf2-spn3-w',  
    'tcb-perf2-oracledb'
  ],
  
  // Button Styles
  STYLES: {
    BUTTON_BASE: `
      border: none !important;
      padding: 8px 16px !important;
      border-radius: 4px !important;
      cursor: pointer !important;
      font-size: 14px !important;
      font-weight: bold !important;
      color: white !important;
    `,
    BUTTON_ENABLE: {
      NORMAL: '#28a745',
      HOVER: '#218838'
    },
    BUTTON_DISABLE: {
      NORMAL: '#dc3545',
      HOVER: '#c82333'
    }
  }
};

const EXCLUDED_SERVERS_SET = new Set(
  (CONFIG.EXCLUDED_SERVERS || [])
    .map(name => typeof name === 'string' ? name.trim().toLowerCase() : '')
    .filter(Boolean)
);

// ================================
// MONITORING CONFIGURATION
// ================================

const MONITORING_CONFIG = {
  INTERVAL_MS: 30000, // 30 seconds
  // PATCHING_STATE: 'Stopped', // for testing
  PATCHING_STATE: 'Patching',
  RUNNING_STATE: 'Running',
  MONITORING_ACTIVE: true,
  LAST_PATCHING_SERVERS: new Set(),
  PATCHING_NOTIFIED_ENVIRONMENTS: new Set(), // Track environments already notified about patching
  ENVIRONMENT_READY_NOTIFIED: new Set() // Track environments already notified as ready
};

// ================================
// UTILITY CLASSES
// ================================

/**
 * Utility functions for common operations
 */
class Utils {
  /**
   * Convert object to URL parameters string
   * @param {Object} obj - Object to convert
   * @returns {string} URL parameters string
   */
  static toParams(obj) {
    const p = new URLSearchParams();
    Object.entries(obj).forEach(([k, v]) => p.append(k, String(v)));
    return p.toString();
  }

  /**
   * Update button UI to show working state
   * @param {HTMLElement} btn - Button element to update
   */
  static setWorkingState(btn) {
    try {
      const parent = btn.parentElement;
      if (!parent) return;
      btn.remove();
      parent.textContent = "Working…";
    } catch (error) {
      console.warn('Failed to set working state:', error);
    }
  }

  /**
   * Validate lease duration value
   * @param {number} duration - Duration in hours
   * @returns {boolean} True if valid
   */
  static isValidLeaseDuration(duration) {
    return Number.isInteger(duration) && 
           duration >= CONFIG.MIN_LEASE_HOURS && 
           duration <= CONFIG.MAX_LEASE_HOURS;
  }

  /**
   * Check if server is excluded from bulk actions
   * @param {string} serverName - Server name to check
   * @returns {boolean} True if server should be ignored
   */
  static isServerExcluded(serverName) {
    if (!serverName) {
      return false;
    }
    return EXCLUDED_SERVERS_SET.has(serverName.trim().toLowerCase());
  }

}

/**
 * Parser for environment configurations from JavaScript strings
 */
class EnvironmentParser {
  /**
   * Parse environments object from JavaScript string without eval (CSP safe)
   * @param {string} jsObjectStr - JavaScript object string to parse
   * @returns {Object} Parsed environments object
   */
  static parseEnvironmentsObject(jsObjectStr) {
    try {
      // First try the regex fallback method as it's more reliable for JavaScript objects
      const fallbackResult = EnvironmentParser.parseEnvironmentsFallback(jsObjectStr);
      if (fallbackResult && Object.keys(fallbackResult).length > 0) {
        return fallbackResult;
      }
      
      // If fallback fails, try JSON conversion approach
      return EnvironmentParser.attemptJsonConversion(jsObjectStr);
      
    } catch (error) {
      console.warn('All parsing methods failed for environments object:', error);
      return {};
    }
  }

  /**
   * Attempt to convert JavaScript object to JSON and parse
   * @param {string} jsObjectStr - JavaScript object string
   * @returns {Object} Parsed object
   */
  static attemptJsonConversion(jsObjectStr) {
    try {
      // Convert JavaScript object notation to JSON
      let jsonStr = jsObjectStr
        // Remove comments and extra whitespace
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/\/\/.*$/gm, '')
        // Handle special characters in keys (like |, spaces, dashes)
        .replace(/([{,]\s*)([a-zA-Z_$][a-zA-Z0-9_$\s|\-]*?)(\s*):/g, (match, prefix, key, suffix) => {
          // Clean and quote the key
          const cleanKey = key.trim();
          return `${prefix}"${cleanKey}"${suffix}:`;
        })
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
      
    } catch (error) {
      console.warn('JSON conversion failed:', error);
      return {};
    }
  }

  /**
   * Fallback parser for environments object using regex
   * @param {string} jsObjectStr - JavaScript object string to parse
   * @returns {Object} Parsed environments object
   */
  static parseEnvironmentsFallback(jsObjectStr) {
    try {
      const environments = {};
      
      // Enhanced pattern to handle keys with special characters including pipes, spaces, dashes
      // Matches both quoted and unquoted keys
      const patterns = [
        // Pattern 1: Quoted keys with single quotes: 'BEACON | TCB-PERF2': [...]
        /'([^']+)':\s*\[\s*((?:[^[\]]+)*)\s*\]/g,
        // Pattern 2: Quoted keys with double quotes: "BEACON | TCB-PERF2": [...]
        /"([^"]+)":\s*\[\s*((?:[^[\]]+)*)\s*\]/g,
        // Pattern 3: Unquoted keys: BEACON: [...]
        /([a-zA-Z_$][a-zA-Z0-9_$\s|\-]*?):\s*\[\s*((?:[^[\]]+)*)\s*\]/g
      ];
      
      for (const pattern of patterns) {
        let match;
        while ((match = pattern.exec(jsObjectStr)) !== null) {
          const envName = match[1].trim();
          const serversStr = match[2];
          
          if (envName && serversStr) {
            const servers = EnvironmentParser.extractServerNames(serversStr);
            if (servers.length > 0) {
              environments[envName] = servers;
            }
          }
        }
        // Reset regex lastIndex for next pattern
        pattern.lastIndex = 0;
      }
      
      return environments;
      
    } catch (error) {
      console.error('Fallback environment parsing failed:', error);
      return {};
    }
  }

  /**
   * Extract server names from array string
   * @param {string} serversStr - String containing server names
   * @returns {string[]} Array of server names
   */
  static extractServerNames(serversStr) {
    const servers = [];
    
    // Try multiple patterns for server name extraction
    const serverPatterns = [
      // Single quoted: 'server1', 'server2'
      /'([^']+)'/g,
      // Double quoted: "server1", "server2"
      /"([^"]+)"/g,
      // Unquoted with comma separation: server1, server2
      /([a-zA-Z0-9_\-\.]+)(?:\s*,|\s*$)/g
    ];
    
    for (const pattern of serverPatterns) {
      let match;
      while ((match = pattern.exec(serversStr)) !== null) {
        const serverName = match[1].trim();
        if (serverName && !servers.includes(serverName)) {
          servers.push(serverName);
        }
      }
      // Reset regex lastIndex for next pattern
      pattern.lastIndex = 0;
      
      // If we found servers with this pattern, use them
      if (servers.length > 0) {
        break;
      }
    }
    
    return servers;
  }
}

/**
 * Manager for environment-related operations
 */
class EnvironmentManager {
  /**
   * Get selected environment from the datalist input
   * @returns {string} Selected environment name
   */
  static getSelectedEnvironment() {
    try {
      const environmentInput = document.getElementById(CONFIG.ELEMENTS.ENVIRONMENT_INPUT);
      if (!environmentInput) {
        console.warn('Environment input not found');
        return '';
      }
      const value = environmentInput.value ? environmentInput.value.trim() : '';
      return value;
    } catch (error) {
      console.warn('Error getting selected environment:', error);
      return '';
    }
  }

  /**
   * Get the environments object from the page (defined in JavaScript)
   * @returns {Object} Environments object with server lists
   */
  static getEnvironmentsObject() {
    try {
      // Try global window object first
      let envObj = window.environments;
      
      if (!envObj || Object.keys(envObj).length === 0) {
        envObj = EnvironmentManager.extractEnvironmentsFromScripts();
      }
      
      return envObj || {};
    } catch (error) {
      console.error('Could not access environments object:', error);
      return {};
    }
  }

  /**
   * Extract environments from script tags
   * @returns {Object} Parsed environments object
   */
  static extractEnvironmentsFromScripts() {
    const scripts = document.querySelectorAll('script');
    
    for (const script of scripts) {
      const content = script.textContent || script.innerHTML;
      if (content.includes('const environments = {')) {
        const envObj = EnvironmentManager.parseEnvironmentFromScript(content);
        if (envObj && Object.keys(envObj).length > 0) {
          return envObj;
        }
      }
    }
    
    return {};
  }

  /**
   * Parse environment object from a single script
   * @param {string} content - Script content
   * @returns {Object} Parsed environment object
   */
  static parseEnvironmentFromScript(content) {
    try {
      const envMatch = content.match(/const environments = (\{[\s\S]*?\n\s*\});/);
      if (envMatch) {
        const envJsonStr = envMatch[1];
        const result = EnvironmentParser.parseEnvironmentsObject(envJsonStr);
        return result;
      }
    } catch (error) {
      console.warn('Failed to extract environments from script:', error);
    }
    return {};
  }

  /**
   * Get list of server names for the selected environment
   * @param {string} environmentName - Name of the environment
   * @returns {string[]} Array of server names
   */
  static getServerNamesForEnvironment(environmentName) {
    const environments = EnvironmentManager.getEnvironmentsObject();
    
    // Check if exact match exists
    if (environments[environmentName]) {
      const originalServers = environments[environmentName];
      const filteredServers = originalServers.filter(server => !Utils.isServerExcluded(server));

      if (filteredServers.length < originalServers.length) {
        const skipped = originalServers.filter(server => Utils.isServerExcluded(server));
        console.log(`Skipping excluded server(s) in "${environmentName}": ${skipped.join(', ')}`);
      }

      return filteredServers;
    }

    console.log(`Environment "${environmentName}" not found.`);
    return [];
  }
}

/**
 * Manager for UI operations and button creation
 */
class UIManager {
  /**
   * Create and manage UI buttons for Enable/Disable All
   */
  static createActionButtons() {
    try {
      const environmentInput = document.getElementById(CONFIG.ELEMENTS.ENVIRONMENT_INPUT);
      if (!environmentInput) {
        console.warn('Environment input not found');
        return;
      }

      // Remove existing buttons and wrapper if they exist
      this.removeExistingButtons();

      const selectedEnv = EnvironmentManager.getSelectedEnvironment();
      if (!selectedEnv) return; // No buttons if no environment selected

      // Create main button container
      const buttonContainer = this.createButtonContainer();
      
      // Create UI elements
      const leaseInput = this.createLeaseInput();
      const hoursLabel = this.createHoursLabel();
      const enableButton = this.createEnableButton();
      const disableButton = this.createDisableButton();

      // Add elements to container
      buttonContainer.appendChild(leaseInput);
      buttonContainer.appendChild(hoursLabel);
      buttonContainer.appendChild(enableButton);
      buttonContainer.appendChild(disableButton);

      // Insert buttons positioned under the environment dropdown
      this.insertButtonContainer(environmentInput, buttonContainer);
      
    } catch (error) {
      console.warn('Error creating action buttons:', error);
    }
  }

  /**
   * Remove existing button elements
   */
  static removeExistingButtons() {
    const existingWrapper = document.getElementById(CONFIG.ELEMENTS.EXTENSION_WRAPPER);
    if (existingWrapper) {
      existingWrapper.remove();
    }
    
    const existingContainer = document.getElementById(CONFIG.ELEMENTS.BUTTON_CONTAINER);
    if (existingContainer) {
      existingContainer.remove();
    }
  }

  /**
   * Create main button container
   * @returns {HTMLElement} Button container element
   */
  static createButtonContainer() {
    const buttonContainer = document.createElement('div');
    buttonContainer.id = CONFIG.ELEMENTS.BUTTON_CONTAINER;
    buttonContainer.style.cssText = `
      display: flex !important;
      gap: 5px;
      align-items: center;
      z-index: 1000;
    `;
    return buttonContainer;
  }

  /**
   * Create lease duration input
   * @returns {HTMLElement} Lease input element
   */
  static createLeaseInput() {
    const leaseInput = document.createElement('input');
    leaseInput.type = 'number';
    leaseInput.id = CONFIG.ELEMENTS.LEASE_DURATION_INPUT;
    leaseInput.value = CONFIG.DEFAULT_LEASE_HOURS.toString();
    leaseInput.min = CONFIG.MIN_LEASE_HOURS.toString();
    leaseInput.max = CONFIG.MAX_LEASE_HOURS.toString();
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
    return leaseInput;
  }

  /**
   * Create hours label
   * @returns {HTMLElement} Hours label element
   */
  static createHoursLabel() {
    const hoursLabel = document.createElement('span');
    hoursLabel.textContent = 'h';
    hoursLabel.style.cssText = `
      font-size: 14px !important;
      color: #666 !important;
      margin-right: 5px !important;
    `;
    return hoursLabel;
  }

  /**
   * Create enable button
   * @returns {HTMLElement} Enable button element
   */
  static createEnableButton() {
    return this.createActionButton(
      'Start All',
      CONFIG.STYLES.BUTTON_ENABLE.NORMAL,
      CONFIG.STYLES.BUTTON_ENABLE.HOVER,
      () => ServerManager.handleEnableAll()
    );
  }

  /**
   * Create disable button
   * @returns {HTMLElement} Disable button element
   */
  static createDisableButton() {
    return this.createActionButton(
      'Stop All',
      CONFIG.STYLES.BUTTON_DISABLE.NORMAL,
      CONFIG.STYLES.BUTTON_DISABLE.HOVER,
      () => ServerManager.handleDisableAll()
    );
  }

  /**
   * Create a styled action button
   * @param {string} text - Button text
   * @param {string} normalColor - Normal background color
   * @param {string} hoverColor - Hover background color
   * @param {Function} clickHandler - Click handler function
   * @returns {HTMLElement} Button element
   */
  static createActionButton(text, normalColor, hoverColor, clickHandler) {
    const button = document.createElement('button');
    button.textContent = text;
    button.style.cssText = CONFIG.STYLES.BUTTON_BASE + `background-color: ${normalColor} !important;`;
    button.onmouseover = () => button.style.backgroundColor = hoverColor;
    button.onmouseout = () => button.style.backgroundColor = normalColor;
    button.onclick = clickHandler;
    return button;
  }

  /**
   * Insert button container into DOM
   * @param {HTMLElement} environmentInput - Environment input element
   * @param {HTMLElement} buttonContainer - Button container to insert
   */
  static insertButtonContainer(environmentInput, buttonContainer) {
    const inputParent = environmentInput.parentElement;
    if (inputParent) {
      // Create wrapper to position buttons correctly below the input
      const buttonWrapper = document.createElement('div');
      buttonWrapper.id = CONFIG.ELEMENTS.EXTENSION_WRAPPER;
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
  }

  /**
   * Get lease duration from input field
   * @returns {number} Lease duration in hours
   */
  static getLeaseDuration() {
    const leaseInput = document.getElementById(CONFIG.ELEMENTS.LEASE_DURATION_INPUT);
    if (leaseInput && leaseInput.value) {
      const duration = parseInt(leaseInput.value);
      if (Utils.isValidLeaseDuration(duration)) {
        return duration;
      }
    }
    return CONFIG.DEFAULT_LEASE_HOURS; // Default fallback
  }
}

/**
 * Manager for server power operations
 */
class ServerManager {
  /**
   * Handle Enable All button click
   */
  static async handleEnableAll() {
    const selectedEnvironment = EnvironmentManager.getSelectedEnvironment();
    if (!selectedEnvironment) {
      console.log('No environment selected');
      return;
    }

    const leaseDuration = UIManager.getLeaseDuration();
    console.log(`Enabling all servers in "${selectedEnvironment}" for ${leaseDuration}h...`);
    
    const targets = this.collectTargetsWithEnvironmentFilter();
    if (targets.length === 0) {
      console.log('No stopped servers found to enable');
      return;
    }

    console.log(`Found ${targets.length} stopped server(s) that will be powered on:`);
    
    // UI feedback
    targets.forEach(({ btn }) => Utils.setWorkingState(btn));

    // Execute power-on for all targets (real HTTP requests)
    const promises = targets.map(({ instanceId, serverName, environmentName }) =>
      this.powerOnServer(instanceId, serverName, environmentName, leaseDuration)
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
    
    // Check if environment is ready after power operations
    const serverNames = EnvironmentManager.getServerNamesForEnvironment(selectedEnvironment);
    EnvironmentReadyChecker.checkEnvironmentReady(serverNames, selectedEnvironment);
  }

  /**
   * Handle Disable All button click  
   */
  static async handleDisableAll() {
    const selectedEnvironment = EnvironmentManager.getSelectedEnvironment();
    if (!selectedEnvironment) {
      console.log('No environment selected');
      return;
    }

    console.log(`Disabling all servers in "${selectedEnvironment}"...`);
    
    // Find running servers (button-power-off class)
    const runningTargets = this.collectRunningTargetsWithEnvironmentFilter();
    if (runningTargets.length === 0) {
      console.log('No running servers found to disable');
      return;
    }

    console.log(`Found ${runningTargets.length} running server(s) that will be powered off:`);
    
    // UI feedback
    runningTargets.forEach(({ btn }) => Utils.setWorkingState(btn));

    // Execute power-off for all targets (real HTTP requests)
    const promises = runningTargets.map(({ instanceId, serverName, environmentName }) =>
      this.powerOffServer(instanceId, serverName, environmentName)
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

  /**
   * Send actual power-on request
   * @param {string} instanceId - Instance ID
   * @param {string} serverName - Server name
   * @param {string} environmentName - Environment name
   * @param {number} leaseHours - Lease duration in hours
   * @returns {Promise<Object>} Operation result
   */
  static async powerOnServer(instanceId, serverName, environmentName, leaseHours) {
    const body = Utils.toParams({
      lease_duration: leaseHours,
      instance_id: instanceId,
      action: "ON"
    });

    const resp = await fetch(new URL(CONFIG.POWER_ENDPOINT, location.origin).toString(), {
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
      } catch (error) {
        console.warn(`DOM replace failed for ${instanceId}:`, error);
      }
    }

    if (!resp.ok) {
      throw new Error(`HTTP ${resp.status} for ${instanceId}: ${text.slice(0, 200)}`);
    }

    return { instanceId, serverName, environmentName, ok: true };
  }

  /**
   * Send actual power-off request
   * @param {string} instanceId - Instance ID
   * @param {string} serverName - Server name
   * @param {string} environmentName - Environment name
   * @returns {Promise<Object>} Operation result
   */
  static async powerOffServer(instanceId, serverName, environmentName) {
    const body = Utils.toParams({
      instance_id: instanceId,
      action: "OFF"
    });

    const resp = await fetch(new URL(CONFIG.POWER_ENDPOINT, location.origin).toString(), {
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
      } catch (error) {
        console.warn(`DOM replace failed for ${instanceId}:`, error);
      }
    }

    if (!resp.ok) {
      throw new Error(`HTTP ${resp.status} for ${instanceId}: ${text.slice(0, 200)}`);
    }

    return { instanceId, serverName, environmentName, ok: true };
  }

  /**
   * Collect running servers for disable functionality
   * @returns {Array} Array of running server targets
   */
  static collectRunningTargetsWithEnvironmentFilter() {
    return this.collectServerTargets(CONFIG.CLASSES.POWER_OFF_BUTTON, false);
  }

  /**
   * Collect stopped servers with environment filtering
   * @returns {Array} Array of stopped server targets
   */
  static collectTargetsWithEnvironmentFilter() {
    return this.collectServerTargets(CONFIG.CLASSES.POWER_ON_BUTTON, true);
  }

  /**
   * Common method to collect server targets based on button class
   * @param {string} buttonClass - CSS class for the target buttons
   * @param {boolean} applyTestingFilter - Whether to apply testing mode filtering
   * @returns {Array} Array of server targets
   */
  static collectServerTargets(buttonClass, applyTestingFilter = false) {
    const selectedEnvironment = EnvironmentManager.getSelectedEnvironment();
    
    if (!selectedEnvironment) {
      console.log('No environment selected in the filter field. Please select an environment first.');
      return [];
    }
    
    const allowedServerNames = EnvironmentManager.getServerNamesForEnvironment(selectedEnvironment);
    
    if (allowedServerNames.length === 0) {
      console.log(`No servers found for environment: ${selectedEnvironment}`);
      return [];
    }

    const buttons = Array.from(document.querySelectorAll(`button.${buttonClass}[id$="_power_button"]`));
    const allTargets = buttons.map(btn => this.createTargetFromButton(btn, selectedEnvironment));
    
    let targets = allTargets.filter(t => {
      if (!t.instanceId || !t.serverName) return false;
      return allowedServerNames.includes(t.serverName);
    });

    // Apply testing mode filtering if requested
    if (applyTestingFilter && CONFIG.TESTING_MODE) {
      targets = this.applyTestingFilter(targets);
    }

    return targets;
  }

  /**
   * Create target object from button element
   * @param {HTMLElement} btn - Button element
   * @param {string} environmentName - Environment name
   * @returns {Object} Target object
   */
  static createTargetFromButton(btn, environmentName) {
    const hxGet = btn.getAttribute("hx-get") || "";
    let instanceId = null;
    const match = hxGet.match(/\/power\/([^/?#\s]+)/);
    if (match) instanceId = match[1];
    if (!instanceId) instanceId = btn.id.replace(/_power_button$/, "");
    
    const row = btn.closest(`tr.${CONFIG.CLASSES.SERVER_ROW}`);
    const serverName = row ? row.getAttribute('name') : '';
    
    return { btn, instanceId, serverName, environmentName };
  }

  /**
   * Apply testing mode filtering to targets
   * @param {Array} targets - Array of server targets
   * @returns {Array} Filtered targets
   */
  static applyTestingFilter(targets) {
    const testTargets = targets.filter(t => t.serverName.includes(CONFIG.TEST_FILTER));
    if (testTargets.length > 0) {
      const filtered = testTargets.slice(0, CONFIG.TEST_SERVER_LIMIT);
      return filtered;
    }
    return targets;
  }

}

/**
 * Manager for server state monitoring and notifications
 */
class ServerStateMonitor {
  /**
   * Start monitoring server states every 30 seconds
   */
  static startMonitoring() {
    // Don't start monitoring if it's disabled in config
    if (!MONITORING_CONFIG.MONITORING_ACTIVE) return;
    
    ServerStateMonitor.monitoringInterval = setInterval(() => {
      ServerStateMonitor.checkServerStates();
    }, MONITORING_CONFIG.INTERVAL_MS);
  }
  
  /**
   * Stop monitoring server states
   */
  static stopMonitoring() {
    if (ServerStateMonitor.monitoringInterval) {
      clearInterval(ServerStateMonitor.monitoringInterval);
      MONITORING_CONFIG.MONITORING_ACTIVE = false;
    }
  }
  
  /**
   * Check current server states and send notifications if needed
   */
  static checkServerStates() {
    // Don't check if monitoring is disabled
    if (!MONITORING_CONFIG.MONITORING_ACTIVE) return;
    
    const selectedEnvironment = EnvironmentManager.getSelectedEnvironment();
    if (!selectedEnvironment) return;
    
    const allowedServerNames = EnvironmentManager.getServerNamesForEnvironment(selectedEnvironment);
    const patchingServers = ServerStateMonitor.getPatchingServers(allowedServerNames);
    
    // Check if any servers are in Patching state AND environment hasn't been notified yet
    const hasNewPatchingServers = patchingServers.length > 0 && 
      !MONITORING_CONFIG.PATCHING_NOTIFIED_ENVIRONMENTS.has(selectedEnvironment);
    
    if (hasNewPatchingServers) {
      ServerStateMonitor.sendPatchingAlert(patchingServers, selectedEnvironment);
      // Mark this environment as notified about patching
      MONITORING_CONFIG.PATCHING_NOTIFIED_ENVIRONMENTS.add(selectedEnvironment);
    }
    
    // Clean up notification tracking if no servers are patching anymore
    if (patchingServers.length === 0 && 
        MONITORING_CONFIG.PATCHING_NOTIFIED_ENVIRONMENTS.has(selectedEnvironment)) {
      MONITORING_CONFIG.PATCHING_NOTIFIED_ENVIRONMENTS.delete(selectedEnvironment);
    }
    
    MONITORING_CONFIG.LAST_PATCHING_SERVERS = new Set(patchingServers);
  }
  
  /**
   * Get list of servers in Patching state for allowed environment
   * @param {string[]} allowedServerNames - Server names to check
   * @returns {string[]} Array of server names in Patching state
   */
  static getPatchingServers(allowedServerNames) {
    const patchingServers = [];
    
    // Find all table rows and check their state
    const rows = document.querySelectorAll('tr[name]'); // Only rows with name attribute
    
    rows.forEach(row => {
      const serverName = row.getAttribute('name');
      if (serverName && allowedServerNames.includes(serverName)) {
        // Look for state in the server-table-column-state column
        const stateColumn = row.querySelector('td.server-table-column-state');
        if (stateColumn) {
          // Find the span.text element that contains the actual state
          const stateSpan = stateColumn.querySelector('span.text');
          if (stateSpan) {
            const stateText = stateSpan.textContent.trim();
            
            if (stateText === MONITORING_CONFIG.PATCHING_STATE) {
              patchingServers.push(serverName);
            }
          }
        }
      }
    });
    
    return patchingServers;
  }
  
  /**
   * Send patching alert notification
   * @param {string[]} servers - Array of server names in patching state
   * @param {string} environmentName - Environment name
   */
  static sendPatchingAlert(servers, environmentName) {
    const message = servers.length === 1 
      ? `⚠️ Environment "${environmentName}": Server "${servers[0]}" is now Patching`
      : `⚠️ Environment "${environmentName}": ${servers.length} servers are now Patching`;
    
    console.log('Content: Sending patching alert for:', environmentName, 'servers:', servers);
    chrome.runtime.sendMessage({
      action: 'showNotification',
      data: {
        message: message,
        type: 'warning'
      }
    }, (response) => {
      if (chrome.runtime.lastError) {
        console.error('Failed to send patching notification:', chrome.runtime.lastError);
      }
    });
  }
}

/**
 * Manager for environment ready notifications
 */
class EnvironmentReadyChecker {
  /**
   * Check if environment is ready (all servers running) and send notification
   * @param {string[]} serverList - List of server names to check
   * @param {string} environmentName - Environment name
   */
  static async checkEnvironmentReady(serverList, environmentName) {
    // Don't check if monitoring is disabled
    if (!MONITORING_CONFIG.MONITORING_ACTIVE) return;
    
    // Check if this environment was already notified as ready
    if (MONITORING_CONFIG.ENVIRONMENT_READY_NOTIFIED.has(environmentName)) {
      return;
    }

    if (!Array.isArray(serverList) || serverList.length === 0) {
      return;
    }
    
    // Wait a bit for UI to update after power operations
    await new Promise(resolve => setTimeout(resolve, 2000));
    
    const checkInterval = setInterval(() => {
      const runningCount = EnvironmentReadyChecker.getRunningServerCount(serverList);
      
      if (runningCount === serverList.length) {
        console.log(`Content: All servers running! Sending notification for "${environmentName}"`);
        clearInterval(checkInterval);
        EnvironmentReadyChecker.sendEnvironmentReadyNotification(environmentName);
        // Mark this environment as notified
        MONITORING_CONFIG.ENVIRONMENT_READY_NOTIFIED.add(environmentName);
      }
    }, 3000); // Check every 3 seconds
    
    // Stop checking after 5 minutes
    setTimeout(() => {
      clearInterval(checkInterval);
    }, 300000);
  }
  
  /**
   * Get count of servers in Running state
   * @param {string[]} serverList - List of server names to check
   * @returns {number} Count of running servers
   */
  static getRunningServerCount(serverList) {
    let runningCount = 0;
    
    // Find all table rows and check their state
    const rows = document.querySelectorAll('tr[name]'); // Only rows with name attribute
    
    rows.forEach(row => {
      const serverName = row.getAttribute('name');
      if (serverName && serverList.includes(serverName)) {
        // Look for state in the server-table-column-state column
        const stateColumn = row.querySelector('td.server-table-column-state');
        if (stateColumn) {
          // Find the span.text element that contains the actual state
          const stateSpan = stateColumn.querySelector('span.text');
          if (stateSpan) {
            const stateText = stateSpan.textContent.trim();
            
            if (stateText === MONITORING_CONFIG.RUNNING_STATE) {
              runningCount++;
            }
          }
        }
      }
    });
    
    return runningCount;
  }
  
  /**
   * Send environment ready notification
   * @param {string} environmentName - Environment name
   */
  static sendEnvironmentReadyNotification(environmentName) {
    chrome.runtime.sendMessage({
      action: 'showNotification',
      data: {
        message: `✅ Environment "${environmentName}" is ready for work!`,
        type: 'success'
      }
    }, (response) => {
      if (chrome.runtime.lastError) {
        console.error('Failed to send notification message:', chrome.runtime.lastError);
      }
    });
  }
}

/**
 * Event handler manager for monitoring environment input changes
 */
class EventManager {
  /**
   * Setup environment input monitoring
   */
  static setupEnvironmentMonitoring() {
    const environmentInput = document.getElementById(CONFIG.ELEMENTS.ENVIRONMENT_INPUT);
    if (!environmentInput) {
      console.warn('Environment input not found for monitoring');
      return;
    }

    // Update buttons when input changes
    environmentInput.addEventListener('input', () => {
      setTimeout(() => UIManager.createActionButtons(), CONFIG.INPUT_CHANGE_DELAY);
    });

    // Update buttons when input loses focus (for manual typing)
    environmentInput.addEventListener('blur', () => {
      setTimeout(() => UIManager.createActionButtons(), CONFIG.INPUT_CHANGE_DELAY);
    });

    // Update buttons when dropdown selection changes
    environmentInput.addEventListener('change', () => {
      // Clear environment ready notifications when environment changes
      MONITORING_CONFIG.ENVIRONMENT_READY_NOTIFIED.clear();
      // Clear patching notifications for fresh start
      MONITORING_CONFIG.PATCHING_NOTIFIED_ENVIRONMENTS.clear();
      
      setTimeout(() => UIManager.createActionButtons(), CONFIG.INPUT_CHANGE_DELAY);
    });

    // Initial button creation
    UIManager.createActionButtons();
  }
}

// ================================
// MAIN APPLICATION CLASS
// ================================

/**
 * Main application class for Cutter Extension
 */
class CutterExtension {
  /**
   * Initialize the extension
   */
  static init() {
    try {
      // Wait for DOM to be ready, then setup monitoring
      if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', () => {
          setTimeout(() => {
            EventManager.setupEnvironmentMonitoring();
            ServerStateMonitor.startMonitoring();
          }, CONFIG.DOM_READY_DELAY);
        });
      } else {
        // DOM is already ready
        setTimeout(() => {
          EventManager.setupEnvironmentMonitoring();
          ServerStateMonitor.startMonitoring();
        }, CONFIG.DOM_READY_DELAY);
      }
    } catch (error) {
      console.error("Fatal Cutter Extension error:", error);
    }
  }

  /**
   * Legacy function for direct extension icon usage (if needed)
   * @deprecated Use ServerManager.handleEnableAll() instead
   */
  static async runParallelPowerOnWithEnvironmentFilter() {
    const targets = ServerManager.collectTargetsWithEnvironmentFilter();
    
    if (targets.length === 0) {
      console.log('No targets found. Check environment selection and server availability.');
      return;
    }

    const selectedEnvironment = EnvironmentManager.getSelectedEnvironment();
    
    console.log(`Found ${targets.length} stopped server(s) in "${selectedEnvironment}" that would be powered on:`);
    
    // UI feedback and parallel operations
    targets.forEach(({ btn }) => Utils.setWorkingState(btn));

    const promises = targets.map(({ instanceId, serverName, environmentName }) =>
      ServerManager.powerOnServer(instanceId, serverName, environmentName, CONFIG.DEFAULT_LEASE_HOURS)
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
    console.log(`Completed enabling ${targets.length} server(s) with ${CONFIG.DEFAULT_LEASE_HOURS}h lease duration.`);
  }
}


// ================================
// INITIALIZATION
// ================================

// Initialize the extension
CutterExtension.init();

})(); // End of IIFE wrapper
