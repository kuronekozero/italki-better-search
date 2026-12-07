# italki Advanced Teacher Search

A Manifest V3 browser extension for Google Chrome and Microsoft Edge that adds lesson-duration filtering, verified per-lesson and hourly-equivalent pricing, price sorting, and profile package discount breakdowns to italki.

---

## What problem it solves

On italki's teacher search page, each card shows one headline price (for example, `USD 5.00 / Hour` or `USD 8.00 /trial`). That number can come from:

- A discounted trial lesson rather than a regular class
- A 30-minute or 45-minute lesson rather than a 60-minute lesson
- An asynchronous non-live service (such as text or essay correction)
- Only one of several courses the teacher offers

italki also does not let you filter search results by exact lesson duration (for example, teachers who actually offer 60-minute or 90-minute lessons) or sort by verified hourly cost. On teacher profile pages, discounted package totals (`5x`, `10x`, `15x`, etc.) are also hidden until you click into each individual course.

This extension reads each teacher's actual course options directly from their public profile page and surfaces those numbers in the search results and on profile cards.

---

## What the extension does

### 1. Search pages (`/teachers/...`)

When you open an italki teacher search page, the extension injects a filter bar directly above the teacher list while keeping italki's own filters intact:

- **Lesson duration filter**: Select one or more standard durations (`30 min`, `45 min`, `60 min`, `75 min`, `90 min`, `120 min`) or enter a custom minute value. Only teachers offering at least one eligible lesson at the selected duration(s) match.
- **Price range and basis**: Set optional `Min $` and `Max $` bounds and switch between:
  - **Per 60 min equiv.** — normalizes every lesson to an hourly rate using `(lesson_price / duration_minutes) * 60` (e.g. a `$6` 30-min lesson counts as `$12/hr`, and a `$13.50` 90-min lesson counts as `$9/hr`)
  - **Lesson total** — filters and compares by the actual single-lesson checkout price for that duration
- **Sorting**:
  - **Original italki order** (restores italki's default ordering)
  - **Lowest verified price first**
  - **Highest verified price first**
- **Toggles**:
  - **Include trials** — trial lessons are excluded from standard filtering and sorting by default; enable this to include them
  - **Include package discounts** — off by default so sorting and filtering use single (`1x`) lesson rates; enable this to include multi-lesson package per-lesson prices
  - **Exclude unverified** — on by default; hides teachers whose live regular pricing could not be verified for the selected language
  - **Show non-matching** — keeps teachers who do not offer the selected duration visible with a short mismatch note instead of hiding them
- **Load +40 more**: italki initially loads 20 teachers per page. Clicking **Load +40 more** triggers italki's native **Show more** control twice in the background so your duration filter and price sort cover a larger batch of teachers. If active filters hide all currently loaded teachers, an inline banner offers the same option alongside **Reset filters**.
- **Per-card pricing summary**: Every teacher card gets a compact block showing:
  - A highlighted focal price badge matching your active filter/sort
  - Compact duration pills showing actual per-lesson cost (and hourly equivalent when the lesson is not 60 minutes)
  - **Inspect** button to open a modal listing every verified regular lesson, package tier, trial lesson, and async offer on that teacher's profile
  - **Refresh** button to re-fetch that teacher immediately and bypass the 24-hour local cache
- **Layout and hover popup preservation**: Cards are filtered via CSS (`display: none`) and sorted via CSS flexbox `order` without mutating React's DOM node order, and the extension keeps italki's right-hand hover schedule preview aligned with the hovered card even when cards are hidden or reordered.

### 2. Teacher profile pages (`/teacher/<id>/...`)

When you open a teacher's profile page, the extension injects a compact breakdown block at the bottom of each course card showing:

- **Trial card**: duration, price, and hourly equivalent
- **Regular courses**: grouped by duration (`30m`, `45m`, `60m`, etc.), listing the single (`1x`) price alongside green badges for every package tier (`5x`, `10x`, `15x`, ...) with both the discounted per-lesson price, final total package cost, and discount percentage—without having to click into each course

### 3. Extension popup

Clicking the extension icon in your browser toolbar opens a small popup showing:

- How many teacher profiles are currently stored in your local cache
- Your active duration filter
- A **Clear cache** button and a link to open italki's teacher search

---

## How it works

1. **Profile extraction (`src/core/pricing.ts`)**: For each teacher card in the search results (and on profile pages), the extension fetches the public profile HTML over same-origin `fetch` and parses Next.js App Router Flight chunks (`self.__next_f.push`). It resolves `$hexId` references, skips UTF-8 length-prefixed `T<hex>,` text blocks by exact byte count, filters courses to the active target language, and classifies every option as `regular`, `package`, `trial`, or `async_non_live`.
2. **Throttling and caching (`extension/fetcher.ts`, `extension/storage.ts`)**: Uncached profile fetches are deduplicated and capped at 3 concurrent requests with a 120 ms delay between requests. Parsed results are stored locally in `chrome.storage.local` for 24 hours (capped at the 400 most recent entries).
3. **Filtering and sorting (`src/core/filterSort.ts`)**: Pure functions evaluate eligibility, compute the representative price for the active mode, filter by duration and price range, and sort deterministically (falling back to original DOM index for ties).

---

## Project structure

```text
extension/
  manifest.json        # Manifest V3 config (storage permission + italki.com host permissions)
  content.ts           # Search bar injection, card summaries, inspect modal, profile discounts, schedule alignment
  content.css          # Extension UI styles
  selectors.ts         # italki DOM selectors and URL route detection
  fetcher.ts           # Rate-limited profile fetch queue (max 3 concurrent)
  storage.ts           # chrome.storage.local wrapper for settings and 24-hour teacher cache
  background.ts        # Minimal MV3 service worker
  popup.html           # Toolbar popup markup
  popup.ts             # Toolbar popup cache stats and reset action
  chrome.d.ts          # Minimal TypeScript declarations for chrome.storage and chrome.runtime
src/core/
  types.ts             # Shared TypeScript interfaces
  pricing.ts           # Next.js RSC Flight parser, lesson classifier, hourly math, duration summaries
  filterSort.ts        # Duration/price filtering and sorting logic
  fixtures.ts          # Test fixture data for unit tests
  pricing.test.ts      # Unit tests for parsing, hourly math, packages, and summaries
  filterSort.test.ts   # Unit tests for duration filtering, trials, custom durations, and sorting
scripts/
  build-extension.mjs  # Bundles extension/*.ts via esbuild into dist-extension/ and zips to dist/
```

---

## Installation

### Build from source

Requires Node.js (v18+) and Python 3 (used by the build script to generate icons and create the ZIP archive).

```bash
npm install
npm run build
```

This creates:

- `dist-extension/` — unpacked extension directory ready to load in Chrome or Edge
- `dist/italki-advanced-teacher-search.zip` — packaged archive of `dist-extension/`

### Load in Google Chrome

1. Open `chrome://extensions/`.
2. Turn on **Developer mode** in the top-right corner.
3. Click **Load unpacked**.
4. Select the `dist-extension/` folder.
5. Open any search page on `https://www.italki.com/en/teachers` or any teacher profile page.

### Load in Microsoft Edge

1. Open `edge://extensions/`.
2. Turn on **Developer mode** in the left sidebar.
3. Click **Load unpacked**.
4. Select the `dist-extension/` folder.
5. Open any search page on `https://www.italki.com/en/teachers` or any teacher profile page.

---

## Development commands

```bash
# Run unit tests (pricing parser, hourly math, filtering, sorting)
npm test

# Type-check all TypeScript files
npm run lint

# Build unpacked extension (dist-extension/) and zip (dist/italki-advanced-teacher-search.zip)
npm run build

# Remove build artifacts
npm run clean
```

---

## Permissions and privacy

- **`storage` permission**: Used only to save your selected filters and cache parsed teacher pricing locally in `chrome.storage.local`.
- **Host permissions (`https://www.italki.com/*`, `https://italki.com/*`)**: Used to inject the extension UI onto italki pages and fetch public teacher profile pages on the same origin.
- **No external requests**: The extension does not communicate with any third-party backend, analytics service, or external API. All parsing and filtering happen locally in your browser.

---

## Known limitations

- **Loaded results only**: Filtering and sorting apply to teachers currently loaded in the page. Use italki's **Show more** button or the extension's **Load +40 more** button to include more teachers.
- **italki markup changes**: If italki changes its Next.js page markup or CSS structure, selectors may need updating in `extension/selectors.ts` or `src/core/pricing.ts`.
- **Multi-language teachers**: Profile data for non-live async courses (essay correction, writing feedback without calls) is intentionally excluded from standard lesson pricing filters and shown only in the **Inspect** modal.
