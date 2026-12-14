// ==UserScript==
// @name         CertiNext – Groups Last View
// @namespace    https://us.certinext.io/
// @version      1.0.0
// @description  Preserves the Groups page filters, sort, page number, and page size across reloads.
// @match        https://us.certinext.io/groups*
// @match        https://sandbox-us.certinext.io/groups*
// @downloadURL  https://raw.githubusercontent.com/eric-olstad/certinext-userscripts/main/certinext-groups-last-view.js
// @updateURL    https://raw.githubusercontent.com/eric-olstad/certinext-userscripts/main/certinext-groups-last-view.js
// @run-at       document-start
// @grant        none
// ==/UserScript==

(function () {
    'use strict';

    const LIST_PATH = '/Groups/getGroupDetailsGrid';
    const STORAGE_KEY = `certinext-groups-last-view:${window.location.host}`;
    const QUERY_KEYS = [
        'recordLimit', 'searchVal', 'timeZoneOffset', 'fromDate', 'toDate',
        'dateCheck', 'groupName', 'pending', 'validated', 'rejected',
        'active', 'inActive', 'expired', 'sortGroupDataArray',
        'requestVerificationToken', 'format'
    ];

    let restorePending = loadState();

    function loadState() {
        try {
            const value = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || 'null');
            return value && value.query && value.body ? value : null;
        } catch (error) {
            return null;
        }
    }

    function saveState(url, body) {
        const parsedUrl = new URL(url, window.location.origin);
        const query = {};
        QUERY_KEYS.forEach((key) => {
            if (parsedUrl.searchParams.has(key)) query[key] = parsedUrl.searchParams.get(key);
        });

        const bodyParams = new URLSearchParams(body || '');
        const state = {
            query,
            body: {
                pageSize: bodyParams.get('pageSize') || query.recordLimit || '10',
                pageNumber: bodyParams.get('pageNumber') || '1'
            },
            savedAt: Date.now()
        };

        try {
            window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
        } catch (error) {
            // Storage may be unavailable; the page can still function normally.
        }
    }

    function isGroupsList(url) {
        return String(url || '').includes(LIST_PATH);
    }

    function applySavedState(url, body) {
        if (!restorePending) return { url, body };

        const parsedUrl = new URL(url, window.location.origin);
        Object.entries(restorePending.query).forEach(([key, value]) => {
            parsedUrl.searchParams.set(key, value);
        });
        parsedUrl.searchParams.set('dummy', String(Date.now()));

        const bodyParams = new URLSearchParams(body || '');
        bodyParams.set('pageSize', restorePending.body.pageSize);
        bodyParams.set('pageNumber', restorePending.body.pageNumber);
        const restored = { url: parsedUrl.href, body: bodyParams.toString() };
        restorePending = null;
        saveState(restored.url, restored.body);
        return restored;
    }

    const originalOpen = XMLHttpRequest.prototype.open;
    const originalSend = XMLHttpRequest.prototype.send;

    XMLHttpRequest.prototype.open = function (method, url, ...rest) {
        let requestUrl = new URL(url, window.location.origin).href;
        let restoreBody = null;
        if (isGroupsList(requestUrl) && restorePending) {
            const parsedUrl = new URL(requestUrl);
            Object.entries(restorePending.query).forEach(([key, value]) => {
                parsedUrl.searchParams.set(key, value);
            });
            parsedUrl.searchParams.set('dummy', String(Date.now()));
            requestUrl = parsedUrl.href;
            restoreBody = restorePending.body;
            restorePending = null;
        }

        this._certinextGroupsRequest = {
            method,
            url: requestUrl,
            restoreBody
        };
        return originalOpen.call(this, method, requestUrl, ...rest);
    };

    XMLHttpRequest.prototype.send = function (body) {
        const request = this._certinextGroupsRequest;
        if (request && isGroupsList(request.url)) {
            if (request.restoreBody) {
                const bodyParams = new URLSearchParams(request.restoreBody);
                const currentBody = new URLSearchParams(body || '');
                bodyParams.forEach((value, key) => currentBody.set(key, value));
                body = currentBody.toString();
            }
            saveState(request.url, body);
        }
        return originalSend.call(this, body);
    };

    const originalFetch = window.fetch;
    window.fetch = function (input, init) {
        const inputUrl = input instanceof Request ? input.url : input;
        if (!isGroupsList(inputUrl)) return originalFetch.call(this, input, init);

        const requestInit = Object.assign({}, init || {});
        const restored = applySavedState(inputUrl, requestInit.body || '');
        requestInit.body = restored.body;
        saveState(restored.url, restored.body);
        return originalFetch.call(this, restored.url, requestInit);
    };

    window.CertiNextGroupsLastView = {
        clear: function () {
            window.localStorage.removeItem(STORAGE_KEY);
            restorePending = null;
        },
        getState: function () {
            return loadState();
        }
    };
})();
