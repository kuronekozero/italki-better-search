# italki-better-search

Chrome and Edge extension for filtering and sorting italki teachers by exact lesson duration, real per-lesson and hourly prices, package discounts, and recently viewed status.

## Install

1. Download `italki-better-search.zip` from [Releases](https://github.com/kuronekozero/italki-better-search/releases).
2. Extract the ZIP archive.
3. Open `chrome://extensions/` (Chrome) or `edge://extensions/` (Edge) and enable **Developer mode**.
4. Click **Load unpacked** and select the extracted folder.

## Search filters & verified card prices

Adds a native filter bar above search results and fetches verified lesson options from each teacher's profile:

![Search filter bar and verified teacher card pricing](docs/search.png)

- **Exact duration** — Filter by `30`, `45`, `60`, `75`, `90`, `120` min or custom minutes.
- **Verified pricing & sorting** — Filter min/max price and sort by **Per 60 min equiv.** or **Lesson total** (lowest or highest first).
- **Trials, packages & recently viewed** — Trials and async offers are excluded by default; toggle **Include trials**, **Include package discounts**, or **Hide recently viewed**.
- **Load +40 / Load all** — Automatically fetch more pages beyond the initial 20 teachers without repeatedly clicking "Show more" (click again to stop anytime).
- **Hover schedule alignment** — Keeps italki's side schedule preview aligned with the hovered card when filtering or sorting.

## Lesson inspector

Click **Inspect** on any teacher card to view every regular, trial, and package tier side by side with actual prices and hourly equivalents:

![Verified lesson options inspector modal](docs/inspect.png)

## Teacher profile breakdown

Displays single (`1x`) lesson prices, hourly equivalents, and multi-lesson package tiers (`5x`, `10x`, ...) with per-lesson cost, total, and discount percentage directly on profile course cards:

![Teacher profile course package breakdown](docs/profile.png)

## Notes & privacy

- **Permissions**: Uses `storage` (24-hour local price cache in `chrome.storage.local`) and `italki.com` host access to read public teacher profiles on the same origin. No external servers or tracking.
- **Loaded results**: Filtering and sorting apply to teachers currently loaded in the page; use **Load +40** or **Load all** to include more results.

## Build from source

Requires Node.js 18+ and Python 3:

```bash
npm install
npm test
npm run build
```

Outputs `dist-extension/` and `dist/italki-better-search.zip`.
