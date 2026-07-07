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

let settings = { entries: [], blockCount: 0, allowCount: 0 };

const msg = (type, payload) => new Promise(resolve => {
  chrome.runtime.sendMessage({ type, payload }, (response) => {
    if (chrome.runtime.lastError) {
      console.warn("Comm error:", chrome.runtime.lastError.message);
      resolve(null);
    } else {
      resolve(response);
    }
  });
});

async function init() {
  const fetched = await msg('GET_SETTINGS');
  if (fetched) settings = fetched;

  const current = await msg('GET_CURRENT_TAB_DOMAIN');
  
  // Update Stats UI
  updateStatsUI();

  // Current Site Info
  const siteLabel = document.getElementById('currentSiteLabel');
  const inputField = document.getElementById('addDomainInput');
  
  if (current && current.domain) {
    siteLabel.textContent = current.domain;
    inputField.placeholder = current.domain;
  } else {
    siteLabel.textContent = "System Page";
  }

  // Attach Add Button Event
  document.getElementById('addBtn').onclick = async () => {
    const domainValue = inputField.value.trim() || inputField.placeholder;
    if (!domainValue || domainValue === "Enter domain to block..." || domainValue === "System Page") return;

    const normalizedDomain = domainValue.toLowerCase().replace(/^www\./, '');
    const allowSelfChecked = document.getElementById('addAllowSelf').checked;

    const updated = await msg('ADD_ENTRY', {
      domain: normalizedDomain,
      allowSelf: allowSelfChecked
    });

    if (updated) {
      settings = updated;
      inputField.value = '';
      renderList();
      updateStatsUI();
    }
  };

  // Attach Settings Button
  document.getElementById('settingsBtn').onclick = () => chrome.runtime.openOptionsPage();

  renderList();
}

function updateStatsUI() {
  document.getElementById('statBlocked').textContent = settings.blockCount || 0;
  document.getElementById('statAllowed').textContent = settings.allowCount || 0;
}

function renderList() {
  const container = document.getElementById('entryList');
  const emptyState = document.getElementById('emptyState');
  const items = container.querySelectorAll('.item');
  items.forEach(el => el.remove());
  if (!settings.entries || settings.entries.length === 0) {
    emptyState.style.display = 'flex';
    return;
  }
  emptyState.style.display = 'none';
  settings.entries.forEach(entry => {
    const div = document.createElement('div');
    div.className = 'item';
    
    // FIXED: Safe rendering
    const info = document.createElement('div');
    info.className = 'item-info';
    const domainSpan = document.createElement('span');
    domainSpan.className = 'item-domain';
    domainSpan.textContent = entry.domain;
    info.appendChild(domainSpan);
    if(entry.allowSelf) {
        const badge = document.createElement('span');
        badge.className = 'as-badge';
        badge.textContent = 'AllowSelf';
        info.appendChild(badge);
    }

    const delBtn = document.createElement('button');
    delBtn.className = 'del-btn';
    delBtn.innerHTML = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M3 6h18m-2 0v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6m3 0V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/></svg>';
    delBtn.onclick = async () => {
      const updated = await msg('REMOVE_ENTRY', { domain: entry.domain });
      if (updated) { settings = updated; renderList(); updateStatsUI(); }
    };

    div.appendChild(info);
    div.appendChild(delBtn);
    container.appendChild(div);
  });
}

document.addEventListener('DOMContentLoaded', init);