// src/options.js

async function init() {
  const settings = await chrome.runtime.sendMessage({ type: 'GET_SETTINGS' });
  updateUI(settings);

  const addBtn = document.getElementById('optAddBtn');
  const addInput = document.getElementById('optDomain');
  if (addBtn && addInput) {
    addBtn.onclick = addRule;
    addInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') addRule();
    });
  }

  // --- NEW: Notification Toggle Logic ---
  const notifToggle = document.getElementById('notifToggle');
  if (notifToggle) {
    // Set the initial state from saved settings
    notifToggle.checked = settings.notifications !== false; // default to true

    notifToggle.onchange = async () => {
      const data = await chrome.storage.local.get(['settings']);
      data.settings.notifications = notifToggle.checked;
      await chrome.storage.local.set({ settings: data.settings });
      
      // Optional: Show a toast to confirm
      showToast(notifToggle.checked ? "Notifications Enabled" : "Notifications Disabled");
    };
  }

  // Listen for changes while the page is open
  chrome.storage.onChanged.addListener((changes) => {
    if (changes.settings) {
      updateUI(changes.settings.newValue);
    }
  });

  // Reset Stats (Keep your existing logic)
  document.getElementById('resetStats').onclick = async () => {
    const data = await chrome.storage.local.get(['settings']);
    data.settings.blockCount = 0;
    data.settings.allowCount = 0;
    await chrome.storage.local.set({ settings: data.settings });
  };
}

// Helper for Toast (since it's in your CSS/HTML)
function showToast(text) {
  const toast = document.getElementById('toast');
  if (toast) {
    toast.textContent = text;
    toast.classList.add('show');
    setTimeout(() => toast.classList.remove('show'), 2000);
  }
}

function updateUI(settings) {
  // Update the stats numbers in the boxes
  const blockEl = document.getElementById('optBlockCount');
  const allowEl = document.getElementById('optAllowCount');
  
  if (blockEl) blockEl.textContent = settings.blockCount || 0;
  if (allowEl) allowEl.textContent = settings.allowCount || 0;

  renderRules(settings.entries);
}

function normalizeDomain(value) {
  return value
    .trim()
    .replace(/https?:\/\//i, '')
    .replace(/\/.*$/, '')
    .replace(/^www\./i, '')
    .toLowerCase();
}

async function addRule() {
  const domainInput = document.getElementById('optDomain');
  const allowSelfInput = document.getElementById('optAllowSelf');
  if (!domainInput || !allowSelfInput) return;

  const domain = normalizeDomain(domainInput.value);
  if (!domain) {
    showToast('Enter a valid domain');
    return;
  }

  const updated = await chrome.runtime.sendMessage({
    type: 'ADD_ENTRY',
    payload: { domain, mode: 'blocked', allowSelf: allowSelfInput.checked }
  });

  if (updated) {
    domainInput.value = '';
    allowSelfInput.checked = false;
    showToast('Rule added');
    updateUI(updated);
  }
}

function renderRules(entries) {
  const tbody = document.getElementById('rulesBody');
  const empty = document.getElementById('tableEmpty');
  
  if (entries.length > 0) {
    empty.style.display = 'none';
    tbody.innerHTML = '';
    entries.forEach(entry => {
      const tr = document.createElement('tr');
      tr.innerHTML = `
        <td class="domain-cell">${entry.domain}</td>
        <td><span class="badge blocked">BLOCKED</span></td>
        <td><span class="self-badge ${entry.allowSelf ? '' : 'off'}">${entry.allowSelf ? 'ON' : 'OFF'}</span></td>
        <td class="table-actions"><button class="tbl-btn del">Delete</button></td>
      `;
      tr.querySelector('.del').onclick = async () => {
        await chrome.runtime.sendMessage({ type: 'REMOVE_ENTRY', payload: { domain: entry.domain } });
      };
      tbody.appendChild(tr);
    });
  } else {
    tbody.innerHTML = '';
    empty.style.display = 'block';
  }
}

document.addEventListener('DOMContentLoaded', init);