// src/background.js

const DEFAULT_SETTINGS = {
  entries: [],
  blockCount: 0,
  allowCount: 0,
  notifications: true
};

let lastValidTabId = null;
const tabHostById = new Map();

// Track the tab the user is actually using
chrome.tabs.onActivated.addListener((activeInfo) => {
  lastValidTabId = activeInfo.tabId;
});

function getHost(urlStr) {
  try {
    return new URL(urlStr).hostname.toLowerCase();
  } catch (e) {
    return null;
  }
}

function sameDomainOrSubdomain(host, baseDomain) {
  if (!host || !baseDomain) return false;
  const base = baseDomain.toLowerCase();
  return host === base || host.endsWith('.' + base);
}

function findBlockedEntryForHost(host, settings) {
  const entries = settings.entries || [];
  const matches = entries.filter(entry => entry.mode === 'blocked' && sameDomainOrSubdomain(host, entry.domain));
  if (matches.length === 0) return null;

  matches.sort((a, b) => {
    const lenDiff = (b.domain || '').length - (a.domain || '').length;
    if (lenDiff !== 0) return lenDiff;
    return 0;
  });

  return matches[0];
}

async function incrementStat(key) {
  const data = await chrome.storage.local.get(['settings']);
  const s = data.settings || { ...DEFAULT_SETTINGS };
  s[key] = (s[key] || 0) + 1;
  await chrome.storage.local.set({ settings: s });
  return s;
}

async function blockRedirect(tabId, sourceTabId, fromHost, toUrl) {
  const settings = await incrementStat('blockCount');

  if (settings.notifications) {
    showBlockNotification(fromHost, toUrl);
  }

  chrome.tabs.goBack(tabId, () => {
    if (!chrome.runtime.lastError) {
      tabHostById.set(tabId, fromHost);
      return;
    }

    // Never close blocked tabs, otherwise users can reopen them via Ctrl+Shift+T.
    // If goBack is unavailable, close the redirect tab when it is separate from the source.
    chrome.tabs.get(sourceTabId || -1, (sourceTab) => {
      const sourceTabValid = !chrome.runtime.lastError && sourceTab;
      const returnId = sourceTabId || lastValidTabId;

      if (sourceTabValid) {
        const sourceHost = getHost(sourceTab.url);
        if (sourceHost) {
          tabHostById.set(tabId, sourceHost);
        }
      }

      if (sourceTabId && sourceTabId !== tabId) {
        chrome.tabs.remove(tabId, () => {
          tabHostById.delete(tabId);
          if (returnId && returnId !== tabId) {
            chrome.tabs.update(returnId, { active: true }, () => {
              if (chrome.runtime.lastError) { /* Ignore tab activation errors */ }
            });
          }
        });
        return;
      }

      if (returnId && returnId !== tabId) {
        chrome.tabs.update(returnId, { active: true }, () => {
          if (chrome.runtime.lastError) { /* Ignore tab activation errors */ }
        });
      }
    });
  });
}

async function handleNavigation(tabId, sourceHost, targetUrl, sourceTabId = null) {
  const toHost = getHost(targetUrl);
  if (!sourceHost || !toHost) return;

  const data = await chrome.storage.local.get(['settings']);
  const s = data.settings || DEFAULT_SETTINGS;
  const blockedEntry = findBlockedEntryForHost(sourceHost, s);

  if (!blockedEntry) {
    await incrementStat('allowCount');
    tabHostById.set(tabId, toHost);
    return;
  }

  const allowSelf = blockedEntry.allowSelf === true && sameDomainOrSubdomain(toHost, blockedEntry.domain);
  if (allowSelf) {
    await incrementStat('allowCount');
    tabHostById.set(tabId, toHost);
    return;
  }

  await blockRedirect(tabId, sourceTabId, sourceHost, targetUrl);
}

// Keep latest URL for each tab so we can compare source -> destination on redirects.
chrome.webNavigation.onCommitted.addListener(async (details) => {
  if (details.frameId !== 0) return;
  const toHost = getHost(details.url);
  if (!toHost) return;

  const fromHost = tabHostById.get(details.tabId);

  if (!fromHost) {
    tabHostById.set(details.tabId, toHost);
    return;
  }

  // Restoring the blocked page back to its original host should not be
  // reclassified as another redirect.
  if (fromHost === toHost) {
    tabHostById.set(details.tabId, toHost);
    return;
  }

  // User-typed/bookmarked navigations should always be respected.
  if (details.transitionType === 'typed' || details.transitionType === 'auto_bookmark') {
    tabHostById.set(details.tabId, toHost);
    return;
  }

  // Any cross-domain navigation from a blocked source is treated as redirect behavior,
  // including JS location.href/location.assign/location.replace navigation.
  await handleNavigation(details.tabId, fromHost, details.url);
});

chrome.tabs.onRemoved.addListener((tabId) => {
  tabHostById.delete(tabId);
});

// Handle popup/new-tab redirects originating from a blocked page.
chrome.webNavigation.onCreatedNavigationTarget.addListener(async (details) => {
  const sourceTab = await chrome.tabs.get(details.sourceTabId).catch(() => null);
  const sourceHost = sourceTab?.url ? getHost(sourceTab.url) : tabHostById.get(details.sourceTabId);
  if (!sourceHost) return;

  await handleNavigation(details.tabId, sourceHost, details.url, details.sourceTabId);
});

function showBlockNotification(fromHost, toUrl) {
  try {
    const toHost = getHost(toUrl) || 'unknown';
    chrome.notifications.create({
      type: 'basic',
      iconUrl: chrome.runtime.getURL('icons/icon.ico'),
      title: 'Redirect Blocked',
      message: `${fromHost} tried redirecting to ${toHost}`
    });
  } catch (e) {
    console.error("Notification Error:", e);
  }
}

async function ensureSettings() {
  const data = await chrome.storage.local.get(['settings']);
  const merged = { ...DEFAULT_SETTINGS, ...(data.settings || {}) };
  merged.entries = (merged.entries || []).map(entry => ({
    ...entry,
    mode: 'blocked'
  }));
  await chrome.storage.local.set({ settings: merged });
}

// --- MESSAGE HANDLER ---
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  (async () => {
    const data = await chrome.storage.local.get(['settings']);
    let s = data.settings || DEFAULT_SETTINGS;

    if (message.type === 'GET_SETTINGS') {
      sendResponse(s);
    } 
    else if (message.type === 'ADD_ENTRY' || message.type === 'UPDATE_ENTRY' || message.type === 'REMOVE_ENTRY') {
      if (message.type === 'ADD_ENTRY') {
        const normalized = {
          ...message.payload,
          mode: 'blocked',
          allowSelf: message.payload?.allowSelf === true
        };
        s.entries = s.entries.filter(e => e.domain !== normalized.domain);
        s.entries.push(normalized);
      } else if (message.type === 'REMOVE_ENTRY') {
        s.entries = s.entries.filter(e => e.domain !== message.payload.domain);
      } else {
        const idx = s.entries.findIndex(e => e.domain === message.payload.domain);
        if (idx !== -1) {
          s.entries[idx] = {
            ...s.entries[idx],
            ...message.payload,
            mode: 'blocked'
          };
        }
      }
      await chrome.storage.local.set({ settings: s });
      sendResponse(s);
    }
    else if (message.type === 'RESET_STATS') {
      s.blockCount = 0; s.allowCount = 0;
      await chrome.storage.local.set({ settings: s });
      sendResponse(s);
    }
    else if (message.type === 'GET_CURRENT_TAB_DOMAIN') {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (tab?.url) {
        try {
          const url = new URL(tab.url);
          sendResponse({ domain: url.hostname.replace(/^www\./, '') });
        } catch (e) { sendResponse({ domain: null }); }
      } else { sendResponse({ domain: null }); }
    }
  })();
  return true; 
});

chrome.runtime.onInstalled.addListener(ensureSettings);
chrome.runtime.onStartup.addListener(ensureSettings);