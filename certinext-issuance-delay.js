// ==UserScript==
// @name         CertiNext – Issuance Delay
// @namespace    https://us.certinext.io/
// @version      1.2.0
// @description  Adds an Issuance Delay column to the Orders table using the 199-day certificate lifetime.
// @match        https://us.certinext.io/manageOrders*
// @match        https://sandbox-us.certinext.io/manageOrders*
// @downloadURL  https://raw.githubusercontent.com/eric-olstad/certinext-userscripts/main/certinext-issuance-delay.js
// @updateURL    https://raw.githubusercontent.com/eric-olstad/certinext-userscripts/main/certinext-issuance-delay.js
// @run-at       document-idle
// @grant        none
// ==/UserScript==

(function () {
    'use strict';

    const TABLE_SELECTOR = '#productTable';
    const GRID_SELECTOR = '#grid';
    const DELAY_HEADER_ATTRIBUTE = 'data-certinext-issuance-delay';
    const DELAY_CELL_ATTRIBUTE = 'data-certinext-issuance-delay-cell';
    const CERTIFICATE_LIFETIME_DAYS = 199;
    const EMPTY_VALUE = '—';

    function normalizeText(value) {
        return String(value || '').replace(/\s+/g, ' ').trim();
    }

    function getDate(value) {
        const text = normalizeText(value);
        if (!text) return null;

        // CertiNext displays dates like: 19 Oct 2026 (14:02).
        // Date.parse may ignore the parenthesized time, so parse it explicitly.
        const displayedDate = text.match(
            /^(\d{1,2})\s+([A-Za-z]{3,9})\s+(\d{4})\s*\((\d{1,2}):(\d{2})(?::(\d{2}))?\)$/
        );
        if (displayedDate) {
            const months = [
                'jan', 'feb', 'mar', 'apr', 'may', 'jun',
                'jul', 'aug', 'sep', 'oct', 'nov', 'dec'
            ];
            const month = months.indexOf(displayedDate[2].slice(0, 3).toLowerCase());
            if (month >= 0) {
                return new Date(
                    Number(displayedDate[3]),
                    month,
                    Number(displayedDate[1]),
                    Number(displayedDate[4]),
                    Number(displayedDate[5]),
                    Number(displayedDate[6] || 0)
                );
            }
        }

        const parsed = Date.parse(text);
        if (!Number.isNaN(parsed)) return new Date(parsed);

        const isoLike = text.replace(
            /^(\d{4}-\d{2}-\d{2})\s+(\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)/,
            '$1T$2'
        );
        const isoParsed = Date.parse(isoLike);
        return Number.isNaN(isoParsed) ? null : new Date(isoParsed);
    }

    function formatDuration(milliseconds) {
        const sign = milliseconds < 0 ? '−' : '';
        let seconds = Math.round(Math.abs(milliseconds) / 1000);
        const days = Math.floor(seconds / 86400);
        seconds %= 86400;
        const hours = Math.floor(seconds / 3600);
        seconds %= 3600;
        const minutes = Math.floor(seconds / 60);
        seconds %= 60;

        const parts = [];
        if (days) parts.push(`${days}d`);
        if (days || hours) parts.push(`${String(hours).padStart(2, '0')}h`);
        if (days || hours || minutes) parts.push(`${String(minutes).padStart(2, '0')}m`);
        parts.push(`${String(seconds).padStart(2, '0')}s`);
        return sign + parts.join(' ');
    }

    function findHeaderIndexes(table) {
        const headers = Array.from(table.querySelectorAll('#productTableHeader > tr > th'));
        const requestedIndex = headers.findIndex((header) =>
            /\brequested\s+date\b/i.test(normalizeText(header.textContent))
        );
        const expiresIndex = headers.findIndex((header) =>
            /\bexpires\s+on\b/i.test(normalizeText(header.textContent))
        );

        return { requestedIndex, expiresIndex };
    }

    function ensureHeader(table, expiresIndex) {
        const headerRow = table.querySelector('#productTableHeader > tr');
        if (!headerRow) return;

        let delayHeader = headerRow.querySelector(`th[${DELAY_HEADER_ATTRIBUTE}]`);
        if (!delayHeader) {
            delayHeader = document.createElement('th');
            delayHeader.setAttribute(DELAY_HEADER_ATTRIBUTE, 'true');
            delayHeader.scope = 'col';
            delayHeader.style.whiteSpace = 'nowrap';
            delayHeader.textContent = 'Issuance Delay';
            headerRow.insertBefore(delayHeader, headerRow.children[expiresIndex + 1] || null);
        }
    }

    function updateRows(table, requestedIndex, expiresIndex) {
        const grid = table.querySelector(GRID_SELECTOR);
        if (!grid) return;

        Array.from(grid.querySelectorAll(':scope > tr')).forEach((row) => {
            const cells = Array.from(row.children).filter((element) => element.tagName === 'TD');
            if (cells.length <= Math.max(requestedIndex, expiresIndex)) return;

            const requestedDate = getDate(cells[requestedIndex].textContent);
            const expiresDate = getDate(cells[expiresIndex].textContent);
            let delayCell = row.querySelector(`td[${DELAY_CELL_ATTRIBUTE}]`);
            if (!delayCell) {
                delayCell = document.createElement('td');
                delayCell.setAttribute(DELAY_CELL_ATTRIBUTE, 'true');
                delayCell.style.whiteSpace = 'nowrap';
                row.insertBefore(delayCell, row.children[expiresIndex + 1] || null);
            }

            if (requestedDate && expiresDate) {
                // Subtract calendar days so daylight-saving transitions do not
                // change the calculated issuance time by an hour.
                const issuanceDate = new Date(expiresDate.getTime());
                issuanceDate.setDate(issuanceDate.getDate() - CERTIFICATE_LIFETIME_DAYS);
                const delay = issuanceDate.getTime() - requestedDate.getTime();
                delayCell.textContent = formatDuration(delay);
                delayCell.dataset.sortValue = String(delay);
                delayCell.title = `Expires On − ${CERTIFICATE_LIFETIME_DAYS} days − Requested Date: ${formatDuration(delay)}`;
            } else {
                delayCell.textContent = EMPTY_VALUE;
                delayCell.dataset.sortValue = '';
                delayCell.removeAttribute('title');
            }
        });
    }

    function updateTable() {
        const table = document.querySelector(TABLE_SELECTOR);
        if (!table) return;

        const { requestedIndex, expiresIndex } = findHeaderIndexes(table);
        if (requestedIndex < 0 || expiresIndex < 0) return;

        ensureHeader(table, expiresIndex);
        updateRows(table, requestedIndex, expiresIndex);
    }

    function scheduleUpdate() {
        if (scheduleUpdate.pending) return;
        scheduleUpdate.pending = true;
        window.setTimeout(() => {
            scheduleUpdate.pending = false;
            updateTable();
        }, 0);
    }

    function start() {
        updateTable();

        const observer = new MutationObserver(scheduleUpdate);
        observer.observe(document.body, { childList: true, subtree: true });

        window.addEventListener('pageshow', scheduleUpdate);
    }

    if (document.body) {
        start();
    } else {
        window.addEventListener('DOMContentLoaded', start, { once: true });
    }
})();
