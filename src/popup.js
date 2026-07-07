// RedirectGuard Popup Script

let settings = { blockCount: 0, allowCount: 0, entries: [] };
let searchQuery = '';

const msg = (type, payload) => new Promise(resolve => {
  chrome.runtime.sendMessage({ type, payload }, response => {
    if (chrome.runtime.lastError) {
      console.warn("Communication error:", chrome.runtime.lastError.message);
      resolve(null);
    } else {
      resolve(response);
    }
  });
});

// --- Init ---
async function init() {
  console.log("Popup initializing...");

  const fetchedSettings = await msg('GET_SETTINGS');
  if (fetchedSettings) settings = fetchedSettings;

  renderStats();
  renderEntries();
  await loadCurrentDomain();

  // Settings button opens options page
  const settingsBtn = document.getElementById('settingsBtn');
  if (settingsBtn) {
    settingsBtn.onclick = () => {
      // Check if the API exists, otherwise fallback to manual URL opening
      if (chrome.runtime.openOptionsPage) {
        chrome.runtime.openOptionsPage();
      } else {
        window.open(chrome.runtime.getURL('src/options.html'));
      }
    };
  }

  // Quick block current site
  document.getElementById('quickBlock').addEventListener('click', quickAdd);

  // Search
  document.getElementById('searchInput').addEventListener('input', e => {
    searchQuery = e.target.value.toLowerCase();
    renderEntries();
  });

  // Add entry
  document.getElementById('addBtn').addEventListener('click', addEntry);
  document.getElementById('addDomainInput').addEventListener('keydown', e => {
    if (e.key === 'Enter') addEntry();
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.settings) {
      settings = changes.settings.newValue;
      renderStats(); // This will refresh the 0 0 to the new numbers
      console.log("Stats refreshed from storage");
    }
  });
}

async function loadCurrentDomain() {
  const result = await msg('GET_CURRENT_TAB_DOMAIN');
  const domainEl = document.getElementById('currentDomainText');
  if (result && result.domain) {
    domainEl.textContent = result.domain;
    domainEl.title = result.domain;
    document.getElementById('addDomainInput').placeholder = result.domain;
    document.getElementById('quickAddSection').dataset.domain = result.domain;
  } else {
    domainEl.textContent = 'no domain detected';
    document.getElementById('quickAddSection').style.opacity = '0.5';
    document.getElementById('quickBlock').disabled = true;
  }
}

async function quickAdd() {
  const domain = document.getElementById('quickAddSection').dataset.domain;
  if (!domain) return;

  const updatedSettings = await msg('ADD_ENTRY', { domain, mode: 'blocked', allowSelf: false });

  if (updatedSettings) {
    settings = updatedSettings;
    renderStats();
    renderEntries();
    flashQuick();
  }
}

function flashQuick() {
  const btn = document.getElementById('quickBlock');
  btn.style.filter = 'brightness(1.5)';
  setTimeout(() => btn.style.filter = '', 400);
}

// --- Render stats ---
function renderStats() {
  const blockedEl = document.getElementById('statBlocked');
  const allowedEl = document.getElementById('statAllowed');

  if (blockedEl) blockedEl.textContent = settings.blockCount || 0;
  if (allowedEl) allowedEl.textContent = settings.allowCount || 0;
}

// --- Render entry list ---
function renderEntries() {
  const list = document.getElementById('entryList');
  const empty = document.getElementById('emptyState');

  let entries = settings.entries || [];

  // Filter by search
  if (searchQuery) {
    entries = entries.filter(e => e.domain.includes(searchQuery));
  }

  if (entries.length === 0) {
    empty.style.display = 'flex';
    // Remove all entry items
    list.querySelectorAll('.entry-item').forEach(el => el.remove());
    return;
  }

  empty.style.display = 'none';

  // Build or update DOM
  const existing = list.querySelectorAll('.entry-item');
  existing.forEach(el => el.remove());

  entries.forEach(entry => {
    list.appendChild(buildEntryEl(entry));
  });
}

function buildEntryEl(entry) {
  const item = document.createElement('div');
  item.className = 'entry-item';
  item.dataset.domain = entry.domain;

  const modeClass = 'blocked';

  item.innerHTML = `
    <div class="entry-badge ${modeClass}"></div>
    <div class="entry-info">
      <span class="entry-domain" title="${entry.domain}">${entry.domain}</span>
      <div class="entry-tags">
        <span class="tag blocked-tag">Block</span>
        ${entry.allowSelf ? '<span class="tag self-tag">AllowSelf</span>' : ''}
      </div>
    </div>
    <div class="entry-actions">
      <button class="entry-action-btn toggle-self ${entry.allowSelf ? 'active' : ''}" title="${entry.allowSelf ? 'AllowSelf ON' : 'AllowSelf OFF'}">AS</button>
      <button class="entry-action-btn del" title="Remove rule">
        <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
      </button>
    </div>
  `;

  // Toggle AllowSelf
  item.querySelector('.toggle-self').addEventListener('click', async () => {
    const newSelf = !entry.allowSelf;
    await msg('UPDATE_ENTRY', { domain: entry.domain, allowSelf: newSelf });
    settings = await msg('GET_SETTINGS');
    renderEntries();
  });

  // Delete
  item.querySelector('.del').addEventListener('click', async () => {
    await msg('REMOVE_ENTRY', { domain: entry.domain });
    settings = await msg('GET_SETTINGS');
    renderEntries();
    renderStats();
  });

  return item;
}

// --- Add entry ---
async function addEntry() {
  const input = document.getElementById('addDomainInput');
  const allowSelf = document.getElementById('addAllowSelf').checked;

  let domain = input.value.trim() || input.placeholder;
  if (domain === 'domain.com' || !domain) return;

  domain = domain.replace(/https?:\/\//, '').replace(/\/.*$/, '').replace(/^www\./, '').toLowerCase();

  // Tell background to add and get updated settings back
  const updatedSettings = await msg('ADD_ENTRY', { domain, mode: 'blocked', allowSelf });
  if (updatedSettings) {
    settings = updatedSettings;
    input.value = '';
    renderEntries();
    renderStats();
  }
}

init();