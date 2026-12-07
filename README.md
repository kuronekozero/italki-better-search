# italki-better-search

Chrome and Edge extension for filtering and sorting italki teachers by exact lesson duration, real per-lesson and hourly prices, and package discounts.

![Search bar and verified teacher pricing](docs/search.png)

## Features

- **Exact duration filter** (`30`, `45`, `60`, `75`, `90`, `120` min or custom minutes)
- **Verified pricing & sorting** by **Per 60 min equiv.** or actual **Lesson total**, sorted lowest/highest first
- **Trial & package toggles** (trials and async/non-live offers are excluded by default; optional toggles for **Include trials** and **Include package discounts**)
- **Per-card summary & inspector** with duration pills, discount badges, **Inspect** modal for all course options, and **Refresh** to bypass the cache
- **Load +40 more** button to fetch additional teachers beyond the initial 20 before filtering and sorting
- **Hover schedule alignment** preserves italki's side schedule preview when filtering or sorting cards

## Teacher profiles

Displays single (`1x`) lesson prices and multi-lesson package tiers (`5x`, `10x`, `15x`, ...) with per-lesson cost, total cost, and discount percentage directly on course cards:

![Profile package discount breakdown](docs/profile.png)

## Install

1. Download `italki-better-search.zip` from [Releases](../../releases).
2. Extract the ZIP archive.
3. Open `chrome://extensions/` (Chrome) or `edge://extensions/` (Edge) and enable **Developer mode**.
4. Click **Load unpacked** and select the extracted folder.

## Notes & privacy

- **Permissions**: Uses `storage` (24-hour local price cache in `chrome.storage.local`) and `italki.com` host access to fetch public teacher profiles on the same origin. No external servers or tracking.
- **Loaded results**: Filtering and sorting apply to teachers currently loaded in the page; use **Load +40 more** or italki's **Show more** button to include more results.

## Build from source

Requires Node.js 18+ and Python 3:

```bash
npm install
npm test
npm run build
```

Outputs `dist-extension/` and `dist/italki-better-search.zip`.
