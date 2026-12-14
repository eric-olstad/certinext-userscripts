# CertiNext Userscripts Handoff

## Current architecture

- Independent Tampermonkey userscripts; no build step.
- Production and sandbox hosts are matched where applicable.
- GitHub `downloadURL`/`updateURL` metadata is used for Tampermonkey updates.
- DOM enhancements use `MutationObserver`; stateful scripts use browser storage or request interception.
- The Groups and Orders pages use AJAX endpoints that return JSON envelopes containing HTML fragments rather than clean data-only JSON.

## Implemented scripts

- `certinext-group-sort.js` — sorts/hides Groups in `acmeApi` selectors.
- `certinext-product-filters.js` and `certinext-ov-filter.js` — persistent tri-state product filters.
- `certinext-sidebar-menu.js` — adds Orders, Organizations, Domains, and Public Link navigation.
- `certinext-orders-last-filter.js` — preserves and reapplies Orders filters across views, reloads, Back navigation, and tab switching.
- `certinext-issuance-delay.js` — adds the issuance-delay column using `Expires On - 199 calendar days - Requested Date`; version `1.2.0`.
- `certinext-groups-last-view.js` — intercepts `getGroupDetailsGrid` requests to preserve Groups filters, sort, page number, and page size across reloads; version `1.0.0`.

## Decisions

- Preserve native CertiNext behavior whenever possible; avoid reconstructing complex save payloads.
- Store production and sandbox state separately.
- Treat authenticated cookies, storage state, and request payloads as sensitive and never commit/share them.
- For complex bulk workflows, prefer Playwright or another real-browser controller over Tampermonkey request emulation.

## Pending work

- Live-test `certinext-groups-last-view.js` with filters, sorting, page size, and a non-first page.
- Add a reliable clear/reset UI or document the console reset command more prominently.
- Retire or quarantine `certinext-groups-products-all.js`. It is unsafe: attempts to synthesize the full `saveGroup` payload caused description/domain changes and invalid requests. Do not use it for production updates.
- If bulk Group updates resume, implement them through a headed Playwright workflow that lets CertiNext’s own page JavaScript assemble and submit the form, with dry-run, single-record verification, checkpoints, and audit logging.
- Consider normalizing legacy GitHub metadata URLs that still use `.user.js` where the repository file is `.js`.

## Verification status

- `git diff --check` passed during the latest edits.
- No browser-based test runner is configured in this repository.
- Node.js was unavailable in the environment, so JavaScript syntax checks were not run.
- User-confirmed: Orders Last Filter, sidebar navigation, and issuance-delay behavior after date parsing/lifetime corrections.
- Not yet user-confirmed: Groups Last View.

