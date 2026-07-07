/*
 * Copyright 2026 umittadelen
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

const DEFAULT_SETTINGS = {
  entries: [],
  blockCount: 0,
  allowCount: 0,
  notifications: true
};

// --- PERSISTENT RAM CACHE ---
let settingsCache = DEFAULT_SETTINGS;
let lastNotificationTime = 0;

// Tracker helper to bridge the gap between RAM (Map) and Session Storage
const Tracker = {
  // Sync RAM Map from Session Storage on startup
  sync: async () => {
    const all = await chrome.storage.session.get(null);
    const map = new Map();
    for (const [key, val] of Object.entries(all)) {
      if (key.startsWith('t_')) map.set(parseInt(key.split('_')[1]), val);
    }
    return map;
  },
  set: async (tabId, host) => {
    if (!tabId || !host) return;
    await chrome.storage.session.set({ [`t_${tabId}`]: host });
  },
  get: async (tabId) => {
    const key = `t_${tabId}`;
    const res = await chrome.storage.session.get([key]);
    return res[key];
  },
  remove: async (tabId) => {
    const key = `t_${tabId}`;
    await chrome.storage.session.remove(key);
  }
};

// Sync Settings from Local Storage
const syncSettings = async () => {
  const data = await chrome.storage.local.get(['settings']);
  if (data.settings) settingsCache = data.settings;
};

// Initial Load
syncSettings();

// --- HELPERS ---

const getHost = (urlStr) => {
  try {
    const url = new URL(urlStr);
    return url.hostname.toLowerCase().replace(/^www\./, '');
  } catch (e) { return null; }
};

const isMatch = (host, domain) => {
  if (!host || !domain) return false;
  return host === domain || host.endsWith('.' + domain);
};

async function incrementStat(key) {
  settingsCache[key] = (settingsCache[key] || 0) + 1;
  await chrome.storage.local.set({ settings: settingsCache });
}

// --- CORE BLOCKING ---

async function blockRedirect(tabId, sourceTabId, fromHost, toUrl) {
  await incrementStat('blockCount');

  const now = Date.now();
  if (settingsCache.notifications && (now - lastNotificationTime > 3000)) {
    chrome.notifications.create({
      type: 'basic',
      iconUrl: chrome.runtime.getURL('icons/icon128.png'),
      title: 'Redirect Blocked',
      message: `${fromHost} attempted a redirect.`,
    });
    lastNotificationTime = now;
  }

  chrome.tabs.goBack(tabId).catch(() => {
    if (sourceTabId && sourceTabId !== tabId) {
      chrome.tabs.remove(tabId);
      chrome.tabs.update(sourceTabId, { active: true }).catch(() => {});
    } else {
      chrome.tabs.update(tabId, { url: 'about:blank' });
    }
  });
}

// --- LISTENERS ---

chrome.webNavigation.onCommitted.addListener(async (details) => {
  if (details.frameId !== 0) return;

  const toHost = getHost(details.url);
  if (!toHost) return;

  // Retrieve host from Session Storage (survives worker death)
  const fromHost = await Tracker.get(details.tabId);

  // Transitions 'typed' and 'auto_bookmark' are the ONLY ones allowed to skip checks
  const isUserIntent = ['typed', 'auto_bookmark'].includes(details.transitionType);

  if (isUserIntent || !fromHost || fromHost === toHost) {
    await Tracker.set(details.tabId, toHost);
    return;
  }

  // Reload settings just in case (fast)
  await syncSettings();

  const rule = settingsCache.entries.find(e => isMatch(fromHost, e.domain));

  if (rule) {
    const isSelf = rule.allowSelf && isMatch(toHost, rule.domain);
    if (!isSelf) {
      await blockRedirect(details.tabId, null, fromHost, details.url);
      return;
    }
  }

  await incrementStat('allowCount');
  await Tracker.set(details.tabId, toHost);
});

chrome.webNavigation.onCreatedNavigationTarget.addListener(async (details) => {
  const fromHost = await Tracker.get(details.sourceTabId);
  if (!fromHost) return;

  const toHost = getHost(details.url);
  await syncSettings();
  
  const rule = settingsCache.entries.find(e => isMatch(fromHost, e.domain));

  if (rule && !(rule.allowSelf && isMatch(toHost, rule.domain))) {
    await blockRedirect(details.tabId, details.sourceTabId, fromHost, details.url);
  }
});

chrome.tabs.onRemoved.addListener((tabId) => {
  Tracker.remove(tabId);
});

// --- MESSAGE HANDLER ---

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  (async () => {
    await syncSettings(); // Ensure we have latest before responding

    if (message.type === 'GET_SETTINGS') {
      sendResponse(settingsCache);
    } 
    else if (message.type === 'ADD_ENTRY') {
      settingsCache.entries = settingsCache.entries.filter(e => e.domain !== message.payload.domain);
      settingsCache.entries.push(message.payload);
      await chrome.storage.local.set({ settings: settingsCache });
      sendResponse(settingsCache);
    }
    else if (message.type === 'REMOVE_ENTRY') {
      settingsCache.entries = settingsCache.entries.filter(e => e.domain !== message.payload.domain);
      await chrome.storage.local.set({ settings: settingsCache });
      sendResponse(settingsCache);
    }
    else if (message.type === 'UPDATE_CONFIG') {
      settingsCache = { ...settingsCache, ...message.payload };
      await chrome.storage.local.set({ settings: settingsCache });
      sendResponse(settingsCache);
    }
    else if (message.type === 'GET_CURRENT_TAB_DOMAIN') {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      sendResponse({ domain: getHost(tab?.url) });
    }
    else if (message.type === 'RESET_STATS') {
      settingsCache.blockCount = 0; settingsCache.allowCount = 0;
      await chrome.storage.local.set({ settings: settingsCache });
      sendResponse(settingsCache);
    }
  })();
  return true;
});

// Vital for Opera GX: Ensure session access is allowed
chrome.runtime.onInstalled.addListener(() => {
  if (chrome.storage.session.setAccessLevel) {
    chrome.storage.session.setAccessLevel({ accessLevel: 'TRUSTED_AND_UNTRUSTED_CONTEXTS' });
  }
  syncSettings();
});