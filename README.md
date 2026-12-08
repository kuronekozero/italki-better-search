# italki-better-search

Chrome and Edge extension for filtering and sorting italki teachers by exact lesson duration, real per-lesson and hourly prices, and package discounts.

## Features

- **Exact duration filter** — Filter by `30`, `45`, `60`, `75`, `90`, `120` minutes, or any custom duration.
- **Verified pricing & sorting** — Sort by **Per 60 min equiv.** or **Lesson total** (lowest or highest first) using prices fetched from each teacher's profile.
- **Trials & package discounts** — Trials and async offers are excluded by default; toggle **Include trials** or **Include package discounts** (5x/10x+ packs) as needed.
- **Hide recently viewed** — Toggle **Hide recently viewed** to filter out teachers already marked "Recently viewed" by italki.
- **Bulk loading (`Load +40` / `Load all`)** — Load 40 more teachers or keep loading all remaining results automatically (click again to stop anytime) instead of clicking "Show more" repeatedly.
- **Per-card summary & inspector** — Compact duration badges with a clear focal price, **Inspect** modal for every lesson tier, and **Refresh** to bypass the cache.
- **Profile package breakdown** — Shows single (`1x`) and discounted package (`5x`, `10x`, ...) per-lesson prices, totals, and percentages directly on teacher profile course cards.

## Install

1. Download `italki-better-search.zip` from [Releases](../../releases).
2. Extract the ZIP archive.
3. Open `chrome://extensions/` (Chrome) or `edge://extensions/` (Edge) and enable **Developer mode**.
4. Click **Load unpacked** and select the extracted folder.

## Notes & privacy

- **Permissions**: Uses `storage` (24-hour local price cache in `chrome.storage.local`) and `italki.com` host access to fetch public teacher profiles on the same origin. No external servers or tracking.
- **Loaded results**: Filtering and sorting apply to teachers currently loaded in the page; use **Load +40** or **Load all** to scan deeper into the search list.

## Build from source

Requires Node.js 18+ and Python 3:

```bash
npm install
npm test
npm run build
```

Outputs `dist-extension/` and `dist/italki-better-search.zip`.
