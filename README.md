# Cutter Auto Power On Extension

Chrome extension for bulk server management on Cutter platform that enables parallel power-on operations without popup confirmations.

## Overview

This extension adds bulk server power management functionality to Cutter list pages, allowing users to start all servers in a selected environment simultaneously with configurable lease duration.

## Features

- **Bulk Power On**: Start multiple servers in parallel without individual confirmations
- **Environment Filtering**: Target servers by environment name pattern
- **Configurable Lease Duration**: Set power-on duration from 1 to 24 hours
- **Test Mode**: Safe testing with limited server scope
- **Real-time Updates**: Table rows update immediately with server responses

## Installation

1. Download or clone this repository
2. Open Chrome and navigate to `chrome://extensions/`
3. Enable "Developer mode" (toggle in top-right)
4. Click "Load unpacked" and select the extension directory
5. The extension icon will appear in your toolbar

## Usage

### Basic Operation

1. Navigate to any Cutter list page
2. Filter out the environment
3. The extension automatically adds controls to the page:
   - **Lease Duration**: Dropdown to select power-on duration (1-24 hours)
   - **Start All**: Button to start all stopped servers of the environment
   - **Stop All**: Button to stop all matching started servers of the environment

4. Select desired lease duration
5. Click "Start All" to start all matching stopped servers
6. Click "Stop All" to stop all started servers

## Test Mode Configuration

### What is Test Mode?

Test mode is a safety feature that limits the extension's scope during development and testing to prevent accidental mass operations on production servers.

### Current Test Mode Settings

The extension is configured with the following test mode parameters in `content.js`:

```javascript
const CONFIG = {
  // Testing Mode Configuration
  TESTING_MODE: true,           // Enable/disable test mode
  TEST_FILTER: 'tcb',          // Only process servers containing 'tcb'
  TEST_SERVER_LIMIT: 2,        // Maximum 2 servers in test mode
  // ...
};
```

### Enabling/Disabling Test Mode

#### To Enable Test Mode (Safe for Testing):
1. Open `content.js`
2. Set `TESTING_MODE: true` (line 34)
3. Configure `TEST_FILTER` to match test servers only
4. Set `TEST_SERVER_LIMIT` to a small number (e.g., 2)
5. Reload the extension in Chrome

#### To Disable Test Mode (Production Use):
1. Open `content.js`
2. Set `TESTING_MODE: false` (line 34)
3. Reload the extension in Chrome

**⚠️ Warning**: Disabling test mode allows the extension to operate on ALL servers matching your filter. Use with caution in production environments.

### Test Mode Behavior

When test mode is enabled:
- Only servers containing `TEST_FILTER` pattern are processed
- Maximum `TEST_SERVER_LIMIT` servers are affected per operation
- Provides safe environment for testing extension functionality
- Prevents accidental mass operations on production servers

## Configuration Options

All configuration options are located in `content.js` under the `CONFIG` constant:

```javascript
const CONFIG = {
  // Lease Duration Settings
  DEFAULT_LEASE_HOURS: 2,      // Default lease duration
  MIN_LEASE_HOURS: 1,          // Minimum allowed lease
  MAX_LEASE_HOURS: 24,         // Maximum allowed lease
  
  // Testing Mode Configuration
  TESTING_MODE: true,          // Enable test mode
  TEST_FILTER: 'tcb',         // Test environment filter
  TEST_SERVER_LIMIT: 2,       // Max servers in test mode
  
  // UI Configuration
  DOM_READY_DELAY: 500,       // Page load wait time
  INPUT_CHANGE_DELAY: 100,    // Input debounce delay
  
  // Server Exclusion Rules
  EXCLUDED_SERVERS: [
    // 'perf2-spn1-w',
    // 'tcb-perf2-oracledb'
  ]
};
```

### Excluding Specific Servers from Bulk Actions

If certain Cutter hosts must never be touched by "Start All" or "Stop All" buttons, list their full names in `CONFIG.EXCLUDED_SERVERS` inside `content.js`. Any server whose name appears in this array is ignored by bulk operations, monitoring alerts, and readiness notifications.

```javascript
const CONFIG = {
  // ...other settings...
  EXCLUDED_SERVERS: [
    'perf2-spn1-w',
    'tcb-perf2-oracledb'
  ]
};
```

> ℹ️ Matching is case-insensitive and based on the row `name` attribute. Remove a hostname from the array to re-enable bulk management for that server.


## Troubleshooting

### Extension Not Working
- Ensure you're on a Cutter list page
- Check browser console for error messages
- Verify extension is enabled in Chrome

### No Servers Found
- Check if servers are actually stopped (have power-on buttons)
- Verify environment filter matches server names
- Ensure test mode isn't overly restrictive

### API Errors
- Check browser network tab for failed requests
- Verify you're logged into Cutter
- Ensure session hasn't expired

## Version History

- **v1.0.0**: Initial release with parallel power-on functionality and test mode

