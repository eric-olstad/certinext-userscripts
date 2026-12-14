// ==UserScript==
// @name         CertiNext – Set Groups Products to All
// @namespace    https://us.certinext.io/
// @version      1.2.0
// @description  Bulk-updates the current Groups result set so Products is set to All.
// @match        https://us.certinext.io/groups*
// @match        https://sandbox-us.certinext.io/groups*
// @downloadURL  https://raw.githubusercontent.com/eric-olstad/certinext-userscripts/main/certinext-groups-products-all.js
// @updateURL    https://raw.githubusercontent.com/eric-olstad/certinext-userscripts/main/certinext-groups-products-all.js
// @run-at       document-idle
// @grant        none
// ==/UserScript==

(function () {
    'use strict';

    const LIST_PATH = '/Groups/getGroupDetailsGrid';
    const VIEW_PATH = '/viewGroup';
    const SAVE_PATH = '/Groups/saveGroup';
    const PAGE_SIZE = 10;
    const PANEL_ID = 'certinext-groups-products-all-panel';
    const WAIT_BETWEEN_SAVES_MS = 500;

    let running = false;

    function sleep(milliseconds) {
        return new Promise((resolve) => window.setTimeout(resolve, milliseconds));
    }

    function setStatus(message, isError) {
        const status = document.querySelector(`#${PANEL_ID} .certinext-status`);
        if (!status) return;
        status.textContent = message;
        status.style.color = isError ? '#b02a37' : '';
    }

    function getCurrentListUrl() {
        const entries = performance.getEntriesByType('resource')
            .map((entry) => entry.name)
            .filter((name) => name.includes(LIST_PATH));
        return entries.length ? entries[entries.length - 1] : null;
    }

    function getListUrl() {
        const currentUrl = getCurrentListUrl();
        if (currentUrl) {
            const url = new URL(currentUrl, window.location.origin);
            url.searchParams.set('recordLimit', String(PAGE_SIZE));
            url.searchParams.set('dummy', String(Date.now()));
            return url;
        }

        const url = new URL(LIST_PATH, window.location.origin);
        url.searchParams.set('recordLimit', String(PAGE_SIZE));
        url.searchParams.set('searchVal', '0');
        url.searchParams.set('timeZoneOffset', '-05:00');
        url.searchParams.set('fromDate', '');
        url.searchParams.set('toDate', '');
        url.searchParams.set('dateCheck', 'false');
        url.searchParams.set('groupName', '');
        url.searchParams.set('pending', 'true');
        url.searchParams.set('validated', 'false');
        url.searchParams.set('rejected', 'false');
        url.searchParams.set('active', 'true');
        url.searchParams.set('inActive', 'false');
        url.searchParams.set('expired', 'false');
        url.searchParams.set('sortGroupDataArray', '');
        url.searchParams.set('requestVerificationToken', 'undefined');
        url.searchParams.set('dummy', String(Date.now()));
        url.searchParams.set('format', 'json');
        return url;
    }

    async function fetchGroupPage(url, pageNumber) {
        const pageUrl = new URL(url.href);
        pageUrl.searchParams.set('dummy', String(Date.now()));
        const response = await fetch(pageUrl.href, {
            method: 'POST',
            credentials: 'same-origin',
            headers: {
                'Accept': 'application/json, text/javascript, */*; q=0.01',
                'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
                'X-Requested-With': 'XMLHttpRequest'
            },
            body: new URLSearchParams({
                pageSize: String(PAGE_SIZE),
                pageNumber: String(pageNumber)
            })
        });

        if (!response.ok) {
            throw new Error(`Groups page ${pageNumber} returned HTTP ${response.status}.`);
        }
        return response.json();
    }

    function extractGroupIds(gridHtml) {
        // The endpoint returns bare <tr> elements. Parse them in table context
        // so the browser preserves their cells and row relationships.
        const table = document.createElement('table');
        table.innerHTML = `<tbody>${gridHtml || ''}</tbody>`;
        return [...table.querySelectorAll('button[onclick^="viewGroup("]')]
            .map((button) => {
                const match = button.getAttribute('onclick')
                    .match(/viewGroup\(['"]([^'"]+)['"]\)/);
                const actionCell = button.closest('td');
                const row = actionCell ? actionCell.parentElement : button.parentElement?.parentElement;
                const cells = row ? [...row.querySelectorAll('td')] : [];
                return match ? {
                    id: match[1],
                    name: cells[2] ? cells[2].textContent.replace(/\s+/g, ' ').trim() : ''
                } : null;
            })
            .filter(Boolean);
    }

    async function getAllGroupIds() {
        const listUrl = getListUrl();
        const firstPage = await fetchGroupPage(listUrl, 1);
        const totalCount = Number(firstPage.totalCount || 0);
        const totalPages = Math.ceil(totalCount / PAGE_SIZE);
        const ids = extractGroupIds(firstPage.grid);

        for (let page = 2; page <= totalPages; page += 1) {
            setStatus(`Reading Groups page ${page} of ${totalPages}…`);
            const data = await fetchGroupPage(listUrl, page);
            ids.push(...extractGroupIds(data.grid));
        }

        return [...new Map(ids.map((group) => [group.id, group])).values()];
    }

    async function getGroupForm(groupId) {
        const response = await fetch(VIEW_PATH, {
            method: 'POST',
            credentials: 'same-origin',
            headers: {
                'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
                'Content-Type': 'application/x-www-form-urlencoded'
            },
            body: new URLSearchParams({
                masterGroupID: groupId,
                toExcel: 'START~~10~1~EN~~END',
                timeZoneOffset: '-05:00',
                downloadType: ''
            })
        });

        if (!response.ok) {
            throw new Error(`Group ${groupId} view returned HTTP ${response.status}.`);
        }

        const html = await response.text();
        const groupDocument = new DOMParser().parseFromString(html, 'text/html');
        const productsControl = groupDocument.querySelector('[name="productsRadio"]');
        const forms = [...groupDocument.forms];
        const form = forms.find((candidate) =>
            candidate.querySelector('[name="groupName"]') &&
            candidate.querySelector('[name="productsRadio"]')
        ) || forms.find((candidate) =>
            candidate.querySelector('[name="groupName"]')
        ) || productsControl?.closest('form') || forms[0];

        if (!form) {
            const title = groupDocument.title || '(untitled response)';
            throw new Error(
                `Could not find the edit form for Group ${groupId}. ` +
                `Response URL: ${response.url}; title: ${title}; ` +
                `Products control: ${productsControl ? 'found' : 'missing'}.`
            );
        }
        form._certinextDocument = groupDocument;
        return form;
    }

    function prepareProductsAsAll(form) {
        const documentRoot = form._certinextDocument || form.ownerDocument;
        const allProducts = form.querySelector('#allProducts, input[name="productsRadio"][value="1"]') ||
            documentRoot.querySelector('#allProducts, input[name="productsRadio"][value="1"]');
        const specificProducts = form.querySelector('#specificProduct, input[name="productsRadio"][value="2"]') ||
            documentRoot.querySelector('#specificProduct, input[name="productsRadio"][value="2"]');
        if (!allProducts) {
            const controls = [...documentRoot.querySelectorAll('input[type="radio"]')]
                .map((input) => `${input.id || '(no id)'}:${input.name || '(no name)'}=${input.value}`)
                .join(', ');
            throw new Error(`The Products “All” control was not found. Radio controls: ${controls || '(none)'}`);
        }

        allProducts.checked = true;
        if (specificProducts) specificProducts.checked = false;

        documentRoot.querySelectorAll('#productSelect option').forEach((option) => {
            option.selected = false;
        });

        const selectedPkiIDs = documentRoot.querySelector('#selectedPkiIDs');
        const selectedPublicIDs = documentRoot.querySelector('#selectedPublicIDs');
        if (selectedPkiIDs) selectedPkiIDs.value = '';
        if (selectedPublicIDs) selectedPublicIDs.value = '';
    }

    function serializeGroupDocument(form) {
        const documentRoot = form._certinextDocument || form.ownerDocument;
        const payload = new URLSearchParams();

        documentRoot.querySelectorAll('input, select, textarea').forEach((control) => {
            if (control.disabled || !control.name) return;

            const type = (control.type || '').toLowerCase();
            if (['button', 'submit', 'reset', 'file'].includes(type)) return;
            if (['checkbox', 'radio'].includes(type) && !control.checked) return;

            if (control.tagName === 'SELECT' && control.multiple) {
                [...control.selectedOptions].forEach((option) => {
                    payload.append(control.name, option.value);
                });
                return;
            }

            payload.append(control.name, control.value);
        });

        // groupName is required by saveGroup. Accommodate markup where the
        // control has an id but no name and therefore was not serialized above.
        if (!payload.has('groupName')) {
            const groupNameControl = documentRoot.querySelector('#groupName');
            if (groupNameControl) payload.set('groupName', groupNameControl.value);
        }

        return payload;
    }

    function readControlValue(documentRoot, candidates, fallback) {
        for (const candidate of candidates) {
            const control = documentRoot.querySelector(`[name="${candidate}"], #${candidate}`);
            if (!control) continue;

            if (['checkbox', 'radio'].includes((control.type || '').toLowerCase())) {
                if (control.type === 'radio') {
                    const checked = documentRoot.querySelector(
                        `input[name="${control.name}"]:checked, #${candidate}:checked`
                    );
                    return checked ? checked.value : fallback;
                }
                return control.checked ? (control.value || '1') : '0';
            }
            return control.value;
        }
        return fallback;
    }

    function addMissingSaveFields(payload, form, group) {
        const documentRoot = form._certinextDocument || form.ownerDocument;
        const states = payload.getAll('states[]');
        const emailState = payload.get('showEmailHidden') || '';
        const encodedUser = states.find((value) => value && value !== emailState) || '';

        // These controls are assembled by CertiNext's page JavaScript before
        // saveGroup is called, so they are not always ordinary form fields.
        const fields = [
            ['description', ['description'], ''],
            ['hiddenlogo', ['hiddenlogo'], '-'],
            ['hiddenNamelogo', ['hiddenNamelogo'], ''],
            ['groupLimitCheckbox', ['groupLimitCheckbox'], '0'],
            ['userSelectIDs', ['userSelectIDs'], encodedUser],
            ['organizationsRadio', ['organizationsRadio'], '1'],
            ['organizationSelectIDs', ['organizationSelectIDs'], ''],
            ['domainsRadio', ['domainsRadio'], '1'],
            ['financeRadio', ['financeRadio'], '1'],
            ['enforceSpendLimit', ['enforceSpendLimit'], '0'],
            ['allocateCreditCheck', ['allocateCreditCheck'], '0'],
            ['thresholdAmount', ['thresholdAmount'], ''],
            ['creditAmount', ['creditAmount'], ''],
            ['creditRemarks', ['creditRemarks'], ''],
            ['hiddensupportingDoc', ['hiddensupportingDoc'], ''],
            ['hiddenNamesupportingDoc', ['hiddenNamesupportingDoc'], ''],
            ['additionalEmailIDs', ['additionalEmailIDs'], ''],
            ['checkRenewalEmail', ['checkRenewalEmail'], '0'],
            ['autoApproveGroupId', ['autoApproveGroupId'], '0'],
            ['smimeQuotaCount', ['smimeQuotaCount'], '0'],
            ['csQuotaCount', ['csQuotaCount'], '0']
        ];

        for (const [key, candidates, fallback] of fields) {
            if (!payload.has(key) || !String(payload.get(key)).trim()) {
                payload.set(key, readControlValue(documentRoot, candidates, fallback));
            }
        }

        const domainRows = new Set();
        documentRoot.querySelectorAll('input, select, textarea').forEach((control) => {
            const key = control.name || control.id || '';
            const match = key.match(/^domainName(\d+)$/);
            if (match) domainRows.add(match[1]);
        });

        const domainDetails = [...domainRows].sort((a, b) => Number(a) - Number(b)).map((index) => {
            const detail = {
                domainName: readControlValue(documentRoot, [`domainName${index}`], ''),
                domainCriteria: readControlValue(documentRoot, [`domainCriteria${index}`], ''),
                allowBaseDomain: readControlValue(documentRoot, [`allowBaseDomain${index}`], '')
            };
            const optionalFields = ['allowSubdomain', 'allowWildcard'];
            for (const field of optionalFields) {
                const selector = documentRoot.querySelector(`[name="${field}${index}"], #${field}${index}`);
                if (selector) detail[field] = readControlValue(documentRoot, [`${field}${index}`], '');
            }
            return detail;
        });

        payload.set('domainDetailsArray', JSON.stringify(domainDetails));

        // Remove page-only controls that are not part of the native save
        // payload and can confuse the server's request binder.
        ['showEmailHidden', 'creditOrDebit', 'states[]', 'gqAction', 'liToBeActiveValue',
            'domainName1', 'domainCriteria1', 'allowBaseDomain1', 'allowSubdomain1', 'allowWildcard1']
            .forEach((key) => payload.delete(key));

        if (group.name) payload.set('groupName', group.name);
        payload.set('requestVerificationToken', payload.get('requestVerificationToken') || 'undefined');
        payload.set('dummy', String(Date.now()));
    }

    async function saveGroupForm(form, group) {
        const payload = serializeGroupDocument(form);
        addMissingSaveFields(payload, form, group);
        // Some viewGroup responses do not include masterGroupID as a named
        // control in the form, but saveGroup requires it.
        payload.set('masterGroupID', group.id);
        // Make the intended Products setting explicit even when the controls
        // were rendered outside the form element.
        payload.set('productsRadio', '1');
        payload.set('selectedPkiIDs', '');
        payload.set('selectedPublicIDs', '');
        if (group.name) {
            payload.set('groupName', group.name);
        }
        if (!String(payload.get('groupName') || '').trim()) {
            throw new Error(`Group ${group.id} form did not contain a Group Name; list name was: ${group.name || '(empty)'}. Save was not submitted.`);
        }
        const response = await fetch(SAVE_PATH, {
            method: 'POST',
            credentials: 'same-origin',
            headers: {
                'Accept': 'application/json, text/javascript, */*; q=0.01',
                'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
                'X-Requested-With': 'XMLHttpRequest'
            },
            body: payload
        });

        const responseText = await response.text();
        if (!response.ok) {
            throw new Error(`Group ${group.id} save returned HTTP ${response.status}.`);
        }

        try {
            const result = JSON.parse(responseText);
            if (String(result.responseCode) === '0') {
                throw new Error(`Group ${group.id} save was rejected: ${result.responseMessage || 'Invalid request.'}`);
            }
        } catch (error) {
            if (error.message.includes('save was rejected')) throw error;
        }

        if (/error|exception|failed/i.test(responseText) && !/success/i.test(responseText)) {
            throw new Error(`Group ${group.id} returned a possible save error: ${responseText.slice(0, 180)}`);
        }
    }

    function isProductsAll(form) {
        const documentRoot = form._certinextDocument || form.ownerDocument;
        const allProducts = documentRoot.querySelector('#allProducts, input[name="productsRadio"][value="1"]');
        const specificProducts = documentRoot.querySelector('#specificProduct, input[name="productsRadio"][value="2"]');
        return Boolean(allProducts && allProducts.checked && (!specificProducts || !specificProducts.checked));
    }

    async function verifyProductsAll(groupId) {
        const form = await getGroupForm(groupId);
        if (!isProductsAll(form)) {
            throw new Error(`Group ${groupId} saved without Products set to All.`);
        }
    }

    async function updateGroups() {
        if (running) return;
        running = true;
        const button = document.querySelector(`#${PANEL_ID} button`);
        if (button) button.disabled = true;

        try {
            setStatus('Reading the current Groups result set…');
            const groupIds = await getAllGroupIds();
            if (!groupIds.length) throw new Error('No Groups were found.');

            const confirmed = window.confirm(
                `Set Products to All for ${groupIds.length} Groups?\n\n` +
                'This will submit a full-form save for each Group. Other fields will be preserved.'
            );
            if (!confirmed) {
                setStatus('Cancelled. No Groups were changed.');
                return;
            }

            let completed = 0;
            for (const group of groupIds) {
                setStatus(`Updating Group ${completed + 1} of ${groupIds.length} (ID ${group.id})…`);
                const form = await getGroupForm(group.id);
                prepareProductsAsAll(form);
                await saveGroupForm(form, group);
                setStatus(`Verifying Group ${completed + 1} of ${groupIds.length}…`);
                await verifyProductsAll(group.id);
                completed += 1;
                await sleep(WAIT_BETWEEN_SAVES_MS);
            }

            setStatus(`Complete. Updated ${completed} Groups.`);
        } catch (error) {
            setStatus(`Stopped: ${error.message}`, true);
        } finally {
            running = false;
            if (button) button.disabled = false;
        }
    }

    function addPanel() {
        if (document.getElementById(PANEL_ID)) return;

        const panel = document.createElement('div');
        panel.id = PANEL_ID;
        panel.style.cssText = [
            'position:fixed', 'right:20px', 'bottom:20px', 'z-index:10000',
            'width:320px', 'padding:14px', 'background:#fff', 'border:1px solid #ccc',
            'border-radius:6px', 'box-shadow:0 3px 12px rgba(0,0,0,.2)', 'font:14px sans-serif'
        ].join(';');

        panel.innerHTML = [
            '<strong>Groups Products</strong>',
            '<p style="margin:8px 0">Set Products to <strong>All</strong> for the current Groups result set.</p>',
            '<button type="button" class="btn btn-primary">Set Products to All</button>',
            '<div class="certinext-status" style="margin-top:8px"></div>'
        ].join('');
        panel.querySelector('button').addEventListener('click', updateGroups);
        document.body.appendChild(panel);
    }

    addPanel();
})();
