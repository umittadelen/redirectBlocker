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

async function init() {
	const settings = await chrome.runtime.sendMessage({ type: 'GET_SETTINGS' });
	updateUI(settings);

	// Add Rule
	document.getElementById('optAddBtn').onclick = addRule;
	document.getElementById('optDomain').onkeydown = (e) => { if (e.key === 'Enter') addRule(); };

	// Notifications Toggle
	const notifToggle = document.getElementById('notifToggle');
	if (notifToggle) {
		// Set initial state
		notifToggle.checked = settings.notifications !== false;

		notifToggle.onchange = async () => {
			const updated = await chrome.runtime.sendMessage({
				type: 'UPDATE_CONFIG',
				payload: { notifications: notifToggle.checked }
			});

			if (updated) {
				showToast(notifToggle.checked ? "Notifications enabled" : "Notifications disabled");
			}
		};
	}

	// Reset Stats
	document.getElementById('resetStats').onclick = async () => {
		if (confirm("Reset all blocked/allowed counters?")) {
			const data = await chrome.storage.local.get(['settings']);
			data.settings.blockCount = 0;
			data.settings.allowCount = 0;
			await chrome.storage.local.set({ settings: data.settings });
			showToast("Stats reset");
		}
	};

	// Sync UI on storage changes
	chrome.storage.onChanged.addListener((changes) => {
		if (changes.settings) updateUI(changes.settings.newValue);
	});
}

function updateUI(settings) {
	document.getElementById('optBlockCount').textContent = settings.blockCount || 0;
	document.getElementById('optAllowCount').textContent = settings.allowCount || 0;
	renderRules(settings.entries || []);
}

function renderRules(entries) {
	const list = document.getElementById('rulesList');
	const empty = document.getElementById('tableEmpty');
	list.innerHTML = '';
	if (entries.length === 0) {
		empty.style.display = 'block';
		return;
	}
	empty.style.display = 'none';
	entries.forEach(entry => {
		const item = document.createElement('div');
		item.className = 'rule-item';

		const info = document.createElement('div');
		const domainSpan = document.createElement('span');
		domainSpan.className = 'rule-domain';
		domainSpan.textContent = entry.domain;
		const modeDiv = document.createElement('div');
		modeDiv.style.fontSize = '11px';
		modeDiv.style.color = 'var(--text-muted)';
		modeDiv.textContent = entry.allowSelf ? 'AllowSelf Enabled' : 'Strict Block';
		info.appendChild(domainSpan);
		info.appendChild(modeDiv);

		const delBtn = document.createElement('button');
		delBtn.className = 'btn-text danger del-btn';
		delBtn.textContent = 'Remove';
		delBtn.onclick = () => chrome.runtime.sendMessage({ type: 'REMOVE_ENTRY', payload: { domain: entry.domain } });

		item.appendChild(info);
		item.appendChild(delBtn);
		list.appendChild(item);
	});
}

async function addRule() {
	const input = document.getElementById('optDomain');
	const allowSelf = document.getElementById('optAllowSelf').checked;
	const domain = input.value.trim().replace(/https?:\/\//i, '').replace(/\/.*$/, '').replace(/^www\./i, '').toLowerCase();

	if (!domain) return;

	const updated = await chrome.runtime.sendMessage({
		type: 'ADD_ENTRY',
		payload: { domain, mode: 'blocked', allowSelf }
	});

	if (updated) {
		input.value = '';
		showToast("Rule added");
	}
}

function showToast(text) {
	const toast = document.getElementById('toast');
	toast.textContent = text;
	toast.classList.add('show');
	setTimeout(() => toast.classList.remove('show'), 2500);
}

document.addEventListener('DOMContentLoaded', init);