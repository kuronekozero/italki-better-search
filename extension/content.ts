import { DEFAULT_FILTER_CONFIG, evaluateTeacher, filterAndSortTeachers, getEffectiveDurations } from '../src/core/filterSort';
import {
  STANDARD_DURATIONS,
  formatCompactMoney,
  formatMoney,
  hasActual60MinRegularLesson,
  parseTeacherProfileHtml,
  summarizeLessonsByDuration,
} from '../src/core/pricing';
import type { EvaluatedTeacherMatch, FilterConfig, PriceBasis, SortMode, TeacherPricingRecord } from '../src/core/types';
import { fetchTeacherPricing } from './fetcher';
import {
  detectPageKind,
  detectRecentlyViewed,
  extractCardBaseline,
  extractTotalCountText,
  findCardInsertionTarget,
  findFilterInsertion,
  findShowMoreButton,
  findTeacherCards,
  findTeacherListContainer,
  type FilterInsertionTarget,
} from './selectors';
import {
  isCacheEntryFresh,
  loadFilterConfig,
  loadTeacherCache,
  makeCacheKey,
  saveFilterConfig,
  saveTeacherCache,
  type CachedTeacherEntry,
} from './storage';

let currentConfig: FilterConfig = { ...DEFAULT_FILTER_CONFIG };
let teacherCache: Record<string, CachedTeacherEntry> = {};
const cardElementsById = new Map<string, HTMLElement>();
const teacherRecordsById = new Map<string, TeacherPricingRecord>();
let listObserver: MutationObserver | null = null;
let observedListContainer: HTMLElement | null = null;
let bodyObserver: MutationObserver | null = null;
let scheduleObserver: MutationObserver | null = null;
let observedScheduleEl: HTMLElement | null = null;
let hoveredTeacherCard: HTMLElement | null = null;
let pointerTrackerInstalled = false;
let rescanTimer: number | null = null;
let lastUrl = '';
let isBulkLoadingMore = false;
let bulkLoadMode: '40' | 'all' | null = null;
let stopBulkLoadRequested = false;

function clearChildren(el: HTMLElement): void {
  while (el.firstChild) {
    el.removeChild(el.firstChild);
  }
}

function openInspectModal(record: TeacherPricingRecord): void {
  const existing = document.getElementById('itas-inspect-backdrop');
  if (existing) existing.remove();

  const closeModal = () => {
    document.removeEventListener('keydown', onKeyDown);
    backdrop.remove();
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') closeModal();
  };
  document.addEventListener('keydown', onKeyDown);

  const backdrop = document.createElement('div');
  backdrop.id = 'itas-inspect-backdrop';
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) closeModal();
  });

  const modal = document.createElement('div');
  modal.id = 'itas-inspect-modal';
  modal.setAttribute('role', 'dialog');
  modal.setAttribute('aria-label', `${record.teacherName} lesson pricing`);

  const header = document.createElement('div');
  header.className = 'itas-modal-header';

  const title = document.createElement('h3');
  title.className = 'itas-modal-title';
  title.textContent = `${record.teacherName} — Verified Lesson Options`;

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'itas-dur-btn';
  closeBtn.textContent = 'Close';
  closeBtn.addEventListener('click', closeModal);

  header.appendChild(title);
  header.appendChild(closeBtn);
  modal.appendChild(header);

  const meta = document.createElement('p');
  meta.className = 'itas-status-text';
  meta.style.marginBottom = '12px';
  const cardAdv = record.advertisedCardPriceText ? `Search card advertised: ${record.advertisedCardPriceText} · ` : '';
  meta.textContent = `${cardAdv}Status: ${record.verificationStatus}${
    record.extractedAt ? ` · Updated ${new Date(record.extractedAt).toLocaleTimeString()}` : ''
  }`;
  modal.appendChild(meta);

  if (record.lessons.length === 0) {
    const empty = document.createElement('p');
    empty.textContent = record.verificationNote || 'No lesson pricing options could be verified on this profile.';
    modal.appendChild(empty);
  } else {
    const table = document.createElement('table');
    table.className = 'itas-modal-table';

    const thead = document.createElement('thead');
    const headRow = document.createElement('tr');
    for (const [label, isNum] of [
      ['Lesson', false],
      ['Type', false],
      ['Duration', true],
      ['Actual price', true],
      ['Hourly equiv.', true],
    ] as const) {
      const th = document.createElement('th');
      th.textContent = label;
      if (isNum) th.className = 'num';
      headRow.appendChild(th);
    }
    thead.appendChild(headRow);
    table.appendChild(thead);

    const tbody = document.createElement('tbody');
    for (const lesson of record.lessons) {
      const tr = document.createElement('tr');

      const tdTitle = document.createElement('td');
      tdTitle.textContent = lesson.courseTitle;

      const tdType = document.createElement('td');
      tdType.textContent = lesson.isTrial
        ? 'Trial'
        : lesson.isAsyncNonLive
        ? 'Async (non-live)'
        : lesson.isIndividual
        ? 'Regular'
        : `Package (${lesson.packageLength}x)`;

      const tdDur = document.createElement('td');
      tdDur.className = 'num';
      tdDur.textContent = `${lesson.durationMinutes} min`;

      const tdPrice = document.createElement('td');
      tdPrice.className = 'num';
      tdPrice.textContent = lesson.isIndividual
        ? formatMoney(lesson.perLessonPrice, lesson.currency)
        : `${formatMoney(lesson.perLessonPrice, lesson.currency)}/ea (${formatMoney(lesson.originalPrice, lesson.currency)} total)`;

      const tdHourly = document.createElement('td');
      tdHourly.className = 'num';
      tdHourly.textContent =
        lesson.hourlyEquivalent !== null
          ? `${formatMoney(lesson.hourlyEquivalent, lesson.currency)}/hr`
          : 'Excluded';

      tr.append(tdTitle, tdType, tdDur, tdPrice, tdHourly);
      tbody.appendChild(tr);
    }
    table.appendChild(tbody);
    modal.appendChild(table);
  }

  backdrop.appendChild(modal);
  document.body.appendChild(backdrop);
}

function renderCardPricingSummary(
  card: HTMLElement,
  record: TeacherPricingRecord,
  evaluatedMatch?: EvaluatedTeacherMatch
): void {
  const target = findCardInsertionTarget(card);
  if (!target) return;

  let box = card.querySelector<HTMLElement>(':scope .itas-card-pricing');
  if (!box) {
    box = document.createElement('div');
    box.className = 'itas-card-pricing';
    // Stop clicks on our extension controls from triggering italki's card click navigation
    box.addEventListener('click', (e) => e.stopPropagation());
    target.appendChild(box);
  }

  clearChildren(box);

  const head = document.createElement('div');
  head.className = 'itas-card-pricing-head';

  const headline = document.createElement('div');
  headline.className = 'itas-card-headline';

  const has60 = hasActual60MinRegularLesson(record);
  const activeDurations = getEffectiveDurations(currentConfig);
  const focalBadge = document.createElement('span');
  focalBadge.className = 'itas-focal-badge';

  if (record.verificationStatus === 'fetching') {
    focalBadge.textContent = 'Checking verified prices...';
    headline.appendChild(focalBadge);
  } else if (record.verificationStatus === 'verified' || record.verificationStatus === 'partial') {
    const rep = evaluatedMatch?.representativeLesson;
    const repPrice = evaluatedMatch?.representativePrice;
    if (rep && typeof repPrice === 'number') {
      if (evaluatedMatch?.matchesFilters && (activeDurations.length > 0 || currentConfig.sortMode === 'lowest_price')) {
        focalBadge.classList.add('is-matched');
      }
      const pkgPrefix = !rep.isIndividual ? `${rep.packageLength}x pkg ` : rep.isTrial ? 'Trial ' : '';
      if (currentConfig.priceBasis === 'lesson_total') {
        focalBadge.textContent = `${pkgPrefix}${rep.durationMinutes}m: ${formatCompactMoney(repPrice, rep.currency)}`;
      } else {
        focalBadge.textContent = `${pkgPrefix}${rep.durationMinutes}m: ${formatCompactMoney(repPrice, rep.currency)}/hr`;
      }
      headline.appendChild(focalBadge);

      const sub = document.createElement('span');
      sub.className = 'itas-focal-sub';
      if (currentConfig.priceBasis === 'lesson_total' && rep.hourlyEquivalent !== null && rep.durationMinutes !== 60) {
        sub.textContent = `(${formatCompactMoney(rep.hourlyEquivalent, rep.currency)}/hr${has60 ? '' : ' equiv.'})`;
        headline.appendChild(sub);
      } else if (!has60) {
        sub.textContent = 'calc. hourly (no 60m regular)';
        headline.appendChild(sub);
      } else if (!rep.isIndividual && rep.discountPercentage > 0) {
        sub.textContent = `${rep.discountPercentage}% off pkg`;
        headline.appendChild(sub);
      }
    } else {
      focalBadge.textContent =
        record.verificationStatus === 'partial' ? 'Trial / non-standard only' : 'Verified pricing';
      headline.appendChild(focalBadge);
    }
  } else {
    focalBadge.textContent = 'Unverified pricing';
    headline.appendChild(focalBadge);
  }

  const actions = document.createElement('div');
  actions.className = 'itas-card-actions';

  const inspectBtn = document.createElement('button');
  inspectBtn.type = 'button';
  inspectBtn.className = 'itas-link-btn';
  inspectBtn.textContent = 'Inspect';
  inspectBtn.addEventListener('click', () => openInspectModal(record));

  const refreshBtn = document.createElement('button');
  refreshBtn.type = 'button';
  refreshBtn.className = 'itas-link-btn';
  refreshBtn.textContent = 'Refresh';
  refreshBtn.addEventListener('click', () => {
    void refreshSingleTeacher(record.teacherId, true);
  });

  actions.append(inspectBtn, refreshBtn);
  head.append(headline, actions);
  box.appendChild(head);

  if (record.verificationStatus === 'fetching') {
    return;
  }

  const summaries = summarizeLessonsByDuration(record.lessons, {
    includeTrials: currentConfig.includeTrials,
    includePackages: currentConfig.includePackages,
    targetLanguage: currentConfig.targetLanguage || record.targetLanguage,
  });

  if (summaries.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'itas-price-muted';
    empty.textContent =
      record.verificationNote || 'Regular individual lesson prices could not be verified for this language.';
    box.appendChild(empty);
  } else {
    const rows = document.createElement('div');
    rows.className = 'itas-price-rows';

    for (const s of summaries) {
      const pill = document.createElement('span');
      pill.className = 'itas-price-pill';
      if (s.isPackage) pill.classList.add('is-package');
      if (s.isTrial) pill.classList.add('is-trial');
      if (activeDurations.includes(s.durationMinutes) && !s.isTrial) {
        pill.classList.add('is-matched');
      }

      const durTag = document.createElement('span');
      durTag.className = 'itas-dur-tag';
      durTag.textContent = s.isTrial
        ? `Trial ${s.durationMinutes}m`
        : s.isPackage
        ? `${s.packageLength || ''}x ${s.durationMinutes}m`
        : `${s.durationMinutes}m`;

      const priceVal = document.createElement('span');
      priceVal.className = 'itas-price-val';
      const hasMultipleTiers = s.highestSinglePrice > s.lowestSinglePrice;
      priceVal.textContent = `${formatCompactMoney(s.lowestSinglePrice, s.currency)}${hasMultipleTiers ? '+' : ''}`;

      pill.append(durTag, priceVal);

      // Show hourly rate only when duration != 60m (or for packages/trials) so numbers stay uncluttered
      if (s.durationMinutes !== 60 || s.isTrial) {
        const sub = document.createElement('span');
        sub.className = 'itas-hourly-sub';
        sub.textContent = `(${formatCompactMoney(s.hourlyEquivalent, s.currency)}/hr)`;
        pill.appendChild(sub);
      }

      if (s.isPackage && s.discountPercentage && s.discountPercentage > 0) {
        const disc = document.createElement('span');
        disc.className = 'itas-disc-tag';
        disc.textContent = `-${s.discountPercentage}%`;
        pill.appendChild(disc);
      }

      rows.appendChild(pill);
    }

    box.appendChild(rows);
  }

  if (evaluatedMatch?.mismatchReason) {
    const note = document.createElement('div');
    note.className = 'itas-mismatch-note';
    note.textContent = evaluatedMatch.mismatchReason;
    box.appendChild(note);
  }
}

function updateEmptyBanner(visibleCount: number, loadedCount: number, listContainer: HTMLElement | null): void {
  const existing = document.getElementById('itas-empty-banner');
  const allDoneFetching = Array.from(teacherRecordsById.values()).every(
    (t) => t.verificationStatus !== 'fetching'
  );

  if (visibleCount > 0 || loadedCount === 0 || !allDoneFetching || !listContainer) {
    existing?.remove();
    return;
  }

  let banner = existing;
  if (!banner) {
    banner = document.createElement('div');
    banner.id = 'itas-empty-banner';
    listContainer.insertAdjacentElement('beforebegin', banner);
  }
  clearChildren(banner);

  const title = document.createElement('p');
  title.className = 'itas-empty-title';
  title.textContent = `0 of ${loadedCount} loaded teachers match your active filters`;

  const sub = document.createElement('p');
  sub.className = 'itas-empty-sub';
  sub.textContent =
    'italki only loads 20 teachers initially. Scan deeper into the list or adjust your filters.';

  const actions = document.createElement('div');
  actions.className = 'itas-empty-actions';

  const showMoreBtn = findShowMoreButton(listContainer);
  if (showMoreBtn || isBulkLoadingMore) {
    const loadBtn = document.createElement('button');
    loadBtn.type = 'button';
    loadBtn.className = 'itas-load-more-btn';
    loadBtn.textContent = isBulkLoadingMore && bulkLoadMode === '40' ? 'Stop loading' : 'Load +40';
    if (isBulkLoadingMore && bulkLoadMode === '40') loadBtn.classList.add('itas-load-btn-stopping');
    loadBtn.disabled = isBulkLoadingMore && bulkLoadMode !== '40';
    loadBtn.addEventListener('click', () => {
      void loadMoreBatches('40');
    });
    actions.appendChild(loadBtn);

    const loadAllBtn = document.createElement('button');
    loadAllBtn.type = 'button';
    loadAllBtn.className = 'itas-load-all-btn';
    loadAllBtn.textContent =
      isBulkLoadingMore && bulkLoadMode === 'all' ? `Stop (${loadedCount} loaded)` : 'Load all';
    if (isBulkLoadingMore && bulkLoadMode === 'all') loadAllBtn.classList.add('itas-load-btn-stopping');
    loadAllBtn.disabled = isBulkLoadingMore && bulkLoadMode !== 'all';
    loadAllBtn.addEventListener('click', () => {
      void loadMoreBatches('all');
    });
    actions.appendChild(loadAllBtn);
  }

  const resetBtn = document.createElement('button');
  resetBtn.type = 'button';
  resetBtn.className = 'itas-reset-btn';
  resetBtn.textContent = 'Reset filters';
  resetBtn.addEventListener('click', () => {
    document.querySelector<HTMLButtonElement>('#itas-filter-bar .itas-reset-btn')?.click();
  });
  actions.appendChild(resetBtn);

  banner.append(title, sub, actions);
}

function findSchedulePanel(listContainer: HTMLElement | null): HTMLElement | null {
  const listParent = listContainer?.parentElement;
  if (!listParent) return null;
  for (const child of Array.from(listParent.children)) {
    const el = child as HTMLElement;
    if (el === listContainer || el.id === 'itas-filter-bar' || el.id === 'itas-empty-banner') continue;
    const cls = typeof el.className === 'string' ? el.className : '';
    if (el.style.transform || cls.includes('shadow-popup') || el.offsetWidth >= 300) {
      return el;
    }
  }
  return null;
}

function isListLayoutModified(): boolean {
  if (currentConfig.sortMode !== 'original') return true;
  for (const card of cardElementsById.values()) {
    if (card.classList.contains('itas-hidden-card')) return true;
  }
  return false;
}

function realignSchedulePopup(fromFilterChange = false): void {
  const cards = Array.from(cardElementsById.values());
  const listContainer = findTeacherListContainer(cards);
  const listParent = listContainer?.parentElement;
  const sched = findSchedulePanel(listContainer);
  if (!listContainer || !listParent || !sched) return;

  if (!isListLayoutModified()) return;

  const schedHeight = sched.offsetHeight || 520;
  const parentHeight = listParent.offsetHeight || 600;
  const maxY = Math.max(0, parentHeight - schedHeight);

  const activeCard =
    hoveredTeacherCard && hoveredTeacherCard.isConnected && !hoveredTeacherCard.classList.contains('itas-hidden-card')
      ? hoveredTeacherCard
      : null;

  let targetY: number | null = null;
  if (activeCard) {
    const rawY = Math.round(activeCard.getBoundingClientRect().top - listParent.getBoundingClientRect().top);
    targetY = Math.max(0, Math.min(rawY, maxY));
  } else if (fromFilterChange) {
    // Clear stale offset if previously hovered card was filtered out or list shortened
    const match = sched.style.transform.match(/translate3d\([^,]+,\s*([-\d.]+)px/);
    const curY = match ? Number(match[1]) : 0;
    if (curY < 0 || curY > maxY || hoveredTeacherCard?.classList.contains('itas-hidden-card')) {
      targetY = 0;
    }
  }

  if (targetY === null) return;

  const curMatch = sched.style.transform.match(/translate3d\([^,]+,\s*([-\d.]+)px/);
  const curY = curMatch ? Number(curMatch[1]) : NaN;
  if (!Number.isFinite(curY) || Math.abs(curY - targetY) > 1) {
    sched.style.transform = `translate3d(0px, ${targetY}px, 0px)`;
  }
}

function ensureScheduleStabilizer(listContainer: HTMLElement | null): void {
  if (!pointerTrackerInstalled) {
    pointerTrackerInstalled = true;
    document.addEventListener(
      'pointerover',
      (e) => {
        const target = e.target instanceof Element ? e.target : null;
        const card = target?.closest<HTMLElement>('div[data-itas-teacher-id]') ?? null;
        if (card && !card.classList.contains('itas-hidden-card')) {
          hoveredTeacherCard = card;
          realignSchedulePopup();
        }
      },
      { capture: true, passive: true }
    );
  }

  const sched = findSchedulePanel(listContainer);
  if (sched && sched !== observedScheduleEl) {
    scheduleObserver?.disconnect();
    observedScheduleEl = sched;
    scheduleObserver = new MutationObserver(() => {
      realignSchedulePopup();
    });
    scheduleObserver.observe(sched, { attributes: true, attributeFilter: ['style'] });
  }
}

function applyFilteringAndSorting(): void {
  const cards = Array.from(cardElementsById.values());
  const listContainer = findTeacherListContainer(cards);
  const allRecords = Array.from(teacherRecordsById.values());

  if (allRecords.length === 0) return;

  ensureScheduleStabilizer(listContainer);

  for (const [tid, card] of cardElementsById.entries()) {
    const rec = teacherRecordsById.get(tid);
    if (rec && card.isConnected) {
      rec.isRecentlyViewed = detectRecentlyViewed(card);
    }
  }

  const evalById = new Map<string, EvaluatedTeacherMatch>();
  for (const t of allRecords) {
    evalById.set(t.teacherId, evaluateTeacher(t, currentConfig));
  }

  const evaluated = filterAndSortTeachers(allRecords, currentConfig);
  const matchedById = new Map(evaluated.map((e, idx) => [e.teacher.teacherId, { item: e, sortedIdx: idx }]));

  if (listContainer) {
    if (currentConfig.sortMode !== 'original') {
      listContainer.style.display = 'flex';
      listContainer.style.flexDirection = 'column';
    } else {
      listContainer.style.display = '';
      listContainer.style.flexDirection = '';
    }
    // Keep non-teacher children (Show more button, breadcrumb, testimonials) after teacher cards
    let nonCardOrder = 100000;
    for (const child of Array.from(listContainer.children)) {
      const el = child as HTMLElement;
      if (!el.hasAttribute('data-itas-teacher-id')) {
        el.style.order = currentConfig.sortMode === 'original' ? '' : String(nonCardOrder++);
      }
    }
  }

  for (const [tid, card] of cardElementsById.entries()) {
    const record = teacherRecordsById.get(tid);
    const matchEntry = matchedById.get(tid);

    if (!record) continue;

    if (matchEntry) {
      card.classList.remove('itas-hidden-card');
      card.style.order = currentConfig.sortMode === 'original' ? '' : String(matchEntry.sortedIdx);
      renderCardPricingSummary(card, record, matchEntry.item);
    } else {
      card.classList.add('itas-hidden-card');
      card.style.order = '';
      renderCardPricingSummary(card, record, evalById.get(tid));
    }
  }

  updateEmptyBanner(evaluated.length, allRecords.length, listContainer);
  updateStatusCounter(evaluated.length, allRecords.length);
  realignSchedulePopup(true);
}

function updateStatusCounter(visibleCount: number, loadedCount: number): void {
  const statusEl = document.getElementById('itas-status-summary');
  if (!statusEl) return;

  const verifiedCount = Array.from(teacherRecordsById.values()).filter(
    (t) => t.verificationStatus === 'verified' || t.verificationStatus === 'partial'
  ).length;
  const fetchingCount = Array.from(teacherRecordsById.values()).filter(
    (t) => t.verificationStatus === 'fetching'
  ).length;

  const totalText = extractTotalCountText();
  const totalCountMatch = totalText?.match(/\d+/);
  const totalLabel = totalCountMatch ? ` (${totalCountMatch[0]} on italki)` : '';
  const loadingPart = fetchingCount > 0 ? ` · Verifying ${fetchingCount}...` : '';

  statusEl.textContent = `Showing ${visibleCount} of ${loadedCount} loaded · ${verifiedCount} verified${loadingPart}${totalLabel}`;

  const listContainer = findTeacherListContainer(Array.from(cardElementsById.values()));
  const nativeBtn = findShowMoreButton(listContainer);
  const showLoadControls = Boolean(nativeBtn) || isBulkLoadingMore;

  const loadMoreBtn = document.getElementById('itas-load-more-btn') as HTMLButtonElement | null;
  if (loadMoreBtn) {
    loadMoreBtn.style.display = showLoadControls ? '' : 'none';
    const isStopping40 = isBulkLoadingMore && bulkLoadMode === '40';
    loadMoreBtn.textContent = isStopping40 ? 'Stop loading' : 'Load +40';
    loadMoreBtn.disabled = isBulkLoadingMore && bulkLoadMode !== '40';
    loadMoreBtn.classList.toggle('itas-load-btn-stopping', isStopping40);
  }

  const loadAllBtn = document.getElementById('itas-load-all-btn') as HTMLButtonElement | null;
  if (loadAllBtn) {
    loadAllBtn.style.display = showLoadControls ? '' : 'none';
    const isStoppingAll = isBulkLoadingMore && bulkLoadMode === 'all';
    const targetCap = totalCountMatch ? `/${totalCountMatch[0]}` : '';
    loadAllBtn.textContent = isStoppingAll ? `Stop (${loadedCount}${targetCap})` : 'Load all';
    loadAllBtn.disabled = isBulkLoadingMore && bulkLoadMode !== 'all';
    loadAllBtn.classList.toggle('itas-load-btn-stopping', isStoppingAll);
  }
}

async function loadMoreBatches(mode: '40' | 'all' = '40'): Promise<void> {
  if (isBulkLoadingMore) {
    stopBulkLoadRequested = true;
    return;
  }

  const maxBatches = mode === 'all' ? 100 : 2;
  isBulkLoadingMore = true;
  bulkLoadMode = mode;
  stopBulkLoadRequested = false;
  updateStatusCounter(
    filterAndSortTeachers(Array.from(teacherRecordsById.values()), currentConfig).length,
    teacherRecordsById.size
  );

  try {
    for (let i = 0; i < maxBatches; i++) {
      if (stopBulkLoadRequested) break;
      const cardsBefore = findTeacherCards().length;
      const listContainer = findTeacherListContainer(findTeacherCards());
      const showMoreBtn = findShowMoreButton(listContainer);
      if (!showMoreBtn) break;

      showMoreBtn.click();

      // Wait up to 10s for the next batch of teacher cards to append
      let appended = false;
      const deadline = Date.now() + 10000;
      while (Date.now() < deadline && !stopBulkLoadRequested) {
        await new Promise((r) => setTimeout(r, 120));
        if (findTeacherCards().length > cardsBefore) {
          appended = true;
          scanSearchCards(currentConfig.targetLanguage);
          break;
        }
      }

      if (!appended) break;
      await new Promise((r) => setTimeout(r, 150));
    }
  } finally {
    isBulkLoadingMore = false;
    bulkLoadMode = null;
    stopBulkLoadRequested = false;
    applyFilteringAndSorting();
  }
}

async function refreshSingleTeacher(teacherId: string, forceRefresh = false): Promise<void> {
  const record = teacherRecordsById.get(teacherId);
  if (!record) return;

  const key = makeCacheKey(teacherId, record.targetLanguage);
  if (!forceRefresh && isCacheEntryFresh(teacherCache[key])) {
    const cached = teacherCache[key];
    record.lessons = cached.lessons;
    record.verificationStatus = cached.verificationStatus;
    record.verificationNote = cached.verificationNote;
    record.extractedAt = cached.extractedAt;
    applyFilteringAndSorting();
    return;
  }

  record.verificationStatus = 'fetching';
  const card = cardElementsById.get(teacherId);
  if (card) renderCardPricingSummary(card, record);
  updateStatusCounter(
    filterAndSortTeachers(Array.from(teacherRecordsById.values()), currentConfig).length,
    teacherRecordsById.size
  );

  const parsed = await fetchTeacherPricing(teacherId, record.profileUrl, record.targetLanguage, forceRefresh);
  record.lessons = parsed.lessons;
  record.verificationStatus = parsed.verificationStatus;
  record.verificationNote = parsed.verificationNote;
  record.extractedAt = Date.now();

  if (parsed.verificationStatus !== 'error') {
    teacherCache[key] = {
      teacherId,
      targetLanguage: record.targetLanguage,
      currency: parsed.currency,
      lessons: parsed.lessons,
      verificationStatus: parsed.verificationStatus,
      verificationNote: parsed.verificationNote,
      extractedAt: record.extractedAt,
    };
    void saveTeacherCache(teacherCache);
  }

  applyFilteringAndSorting();
}

function renderFilterBar(insertion: FilterInsertionTarget): void {
  if (document.getElementById('itas-filter-bar')) return;

  const bar = document.createElement('section');
  bar.id = 'itas-filter-bar';
  if (insertion.contained) {
    bar.classList.add('itas-filter-bar-contained');
  }
  bar.setAttribute('aria-label', 'Advanced duration and price filters');

  // Row 1: Duration multi-select + Custom duration
  const row1 = document.createElement('div');
  row1.className = 'itas-bar-row';

  const durGroup = document.createElement('div');
  durGroup.className = 'itas-group';
  const durLabel = document.createElement('span');
  durLabel.className = 'itas-label';
  durLabel.textContent = 'Lesson duration:';
  durGroup.appendChild(durLabel);

  const durButtons: HTMLButtonElement[] = [];
  for (const mins of STANDARD_DURATIONS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'itas-dur-btn';
    btn.textContent = `${mins} min`;
    btn.setAttribute('aria-pressed', String(currentConfig.selectedDurations.includes(mins)));
    btn.addEventListener('click', () => {
      const exists = currentConfig.selectedDurations.includes(mins);
      currentConfig.selectedDurations = exists
        ? currentConfig.selectedDurations.filter((d) => d !== mins)
        : [...currentConfig.selectedDurations, mins];
      btn.setAttribute('aria-pressed', String(!exists));
      void saveFilterConfig(currentConfig);
      applyFilteringAndSorting();
    });
    durButtons.push(btn);
    durGroup.appendChild(btn);
  }

  const customInput = document.createElement('input');
  customInput.type = 'number';
  customInput.min = '15';
  customInput.max = '240';
  customInput.step = '5';
  customInput.placeholder = 'Custom min';
  customInput.className = 'itas-input';
  customInput.style.width = '102px';
  customInput.setAttribute('aria-label', 'Custom duration in minutes');
  if (currentConfig.customDuration) customInput.value = String(currentConfig.customDuration);
  customInput.addEventListener('input', () => {
    const val = customInput.value.trim();
    currentConfig.customDuration = val ? Math.max(1, Number(val)) : null;
    void saveFilterConfig(currentConfig);
    applyFilteringAndSorting();
  });
  durGroup.appendChild(customInput);
  row1.appendChild(durGroup);

  // Price group
  const priceGroup = document.createElement('div');
  priceGroup.className = 'itas-group';
  const priceLabel = document.createElement('span');
  priceLabel.className = 'itas-label';
  priceLabel.textContent = 'Price:';
  priceGroup.appendChild(priceLabel);

  const minInput = document.createElement('input');
  minInput.type = 'number';
  minInput.min = '0';
  minInput.step = '0.5';
  minInput.placeholder = 'Min $';
  minInput.className = 'itas-input';
  minInput.setAttribute('aria-label', 'Minimum price');
  if (currentConfig.minPrice !== null) minInput.value = String(currentConfig.minPrice);
  minInput.addEventListener('input', () => {
    const v = minInput.value.trim();
    currentConfig.minPrice = v !== '' && Number.isFinite(Number(v)) ? Number(v) : null;
    void saveFilterConfig(currentConfig);
    applyFilteringAndSorting();
  });

  const maxInput = document.createElement('input');
  maxInput.type = 'number';
  maxInput.min = '0';
  maxInput.step = '0.5';
  maxInput.placeholder = 'Max $';
  maxInput.className = 'itas-input';
  maxInput.setAttribute('aria-label', 'Maximum price');
  if (currentConfig.maxPrice !== null) maxInput.value = String(currentConfig.maxPrice);
  maxInput.addEventListener('input', () => {
    const v = maxInput.value.trim();
    currentConfig.maxPrice = v !== '' && Number.isFinite(Number(v)) ? Number(v) : null;
    void saveFilterConfig(currentConfig);
    applyFilteringAndSorting();
  });

  const basisWrap = document.createElement('div');
  basisWrap.className = 'itas-segmented';
  basisWrap.setAttribute('role', 'group');
  basisWrap.setAttribute('aria-label', 'Price basis');

  const btnHourly = document.createElement('button');
  btnHourly.type = 'button';
  btnHourly.className = 'itas-seg-btn';
  btnHourly.textContent = 'Per 60 min equiv.';

  const btnTotal = document.createElement('button');
  btnTotal.type = 'button';
  btnTotal.className = 'itas-seg-btn';
  btnTotal.textContent = 'Lesson total';

  const syncBasisButtons = () => {
    btnHourly.setAttribute('aria-pressed', String(currentConfig.priceBasis === 'hourly_equivalent'));
    btnTotal.setAttribute('aria-pressed', String(currentConfig.priceBasis === 'lesson_total'));
  };
  syncBasisButtons();

  btnHourly.addEventListener('click', () => {
    currentConfig.priceBasis = 'hourly_equivalent' as PriceBasis;
    syncBasisButtons();
    void saveFilterConfig(currentConfig);
    applyFilteringAndSorting();
  });
  btnTotal.addEventListener('click', () => {
    currentConfig.priceBasis = 'lesson_total' as PriceBasis;
    syncBasisButtons();
    void saveFilterConfig(currentConfig);
    applyFilteringAndSorting();
  });

  basisWrap.append(btnHourly, btnTotal);
  priceGroup.append(minInput, maxInput, basisWrap);
  row1.appendChild(priceGroup);

  // Row 2: Sorting + Additional settings + Status
  const row2 = document.createElement('div');
  row2.className = 'itas-bar-row';

  const sortGroup = document.createElement('div');
  sortGroup.className = 'itas-group';
  const sortLabel = document.createElement('label');
  sortLabel.className = 'itas-label';
  sortLabel.htmlFor = 'itas-sort-select';
  sortLabel.textContent = 'Sort by:';

  const sortSelect = document.createElement('select');
  sortSelect.id = 'itas-sort-select';
  sortSelect.className = 'itas-select';
  const sortOptions: Array<{ value: SortMode; label: string }> = [
    { value: 'original', label: 'Original italki order' },
    { value: 'lowest_price', label: 'Lowest verified price first' },
    { value: 'highest_price', label: 'Highest verified price first' },
  ];
  for (const opt of sortOptions) {
    const o = document.createElement('option');
    o.value = opt.value;
    o.textContent = opt.label;
    if (currentConfig.sortMode === opt.value) o.selected = true;
    sortSelect.appendChild(o);
  }
  sortSelect.addEventListener('change', () => {
    currentConfig.sortMode = sortSelect.value as SortMode;
    void saveFilterConfig(currentConfig);
    applyFilteringAndSorting();
  });
  sortGroup.append(sortLabel, sortSelect);
  row2.appendChild(sortGroup);

  const toggles: Array<{
    key: 'includeTrials' | 'includePackages' | 'excludeUnverified' | 'excludeRecentlyViewed' | 'showWithoutMatchingDuration';
    label: string;
    title?: string;
  }> = [
    { key: 'includeTrials', label: 'Include trials' },
    {
      key: 'includePackages',
      label: 'Include package discounts',
      title: 'Include discounted 5-lesson / 10-lesson package per-lesson prices in filtering & sorting',
    },
    { key: 'excludeUnverified', label: 'Exclude unverified' },
    {
      key: 'excludeRecentlyViewed',
      label: 'Hide recently viewed',
      title: 'Hide teachers marked "Recently viewed" by italki',
    },
    { key: 'showWithoutMatchingDuration', label: 'Show non-matching' },
  ];

  const checkboxes: Array<{ key: (typeof toggles)[number]['key']; input: HTMLInputElement }> = [];
  for (const t of toggles) {
    const lbl = document.createElement('label');
    lbl.className = 'itas-check-label';
    if (t.title) lbl.title = t.title;
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = currentConfig[t.key];
    cb.addEventListener('change', () => {
      currentConfig[t.key] = cb.checked;
      void saveFilterConfig(currentConfig);
      applyFilteringAndSorting();
    });
    checkboxes.push({ key: t.key, input: cb });
    lbl.append(cb, document.createTextNode(t.label));
    row2.appendChild(lbl);
  }

  const row3 = document.createElement('div');
  row3.className = 'itas-bar-row itas-bar-footer';

  const statusSpan = document.createElement('span');
  statusSpan.id = 'itas-status-summary';
  statusSpan.className = 'itas-status-text';
  statusSpan.textContent = 'Scanning loaded teachers...';

  const footerActions = document.createElement('div');
  footerActions.className = 'itas-footer-actions';

  const loadMoreBtn = document.createElement('button');
  loadMoreBtn.id = 'itas-load-more-btn';
  loadMoreBtn.type = 'button';
  loadMoreBtn.className = 'itas-load-more-btn';
  loadMoreBtn.textContent = 'Load +40';
  loadMoreBtn.title = 'Load the next 40 teachers from italki';
  loadMoreBtn.addEventListener('click', () => {
    void loadMoreBatches('40');
  });

  const loadAllBtn = document.createElement('button');
  loadAllBtn.id = 'itas-load-all-btn';
  loadAllBtn.type = 'button';
  loadAllBtn.className = 'itas-load-all-btn';
  loadAllBtn.textContent = 'Load all';
  loadAllBtn.title = 'Keep clicking italki Show more until all available teachers are loaded (click again to stop)';
  loadAllBtn.addEventListener('click', () => {
    void loadMoreBatches('all');
  });

  const resetBtn = document.createElement('button');
  resetBtn.type = 'button';
  resetBtn.className = 'itas-reset-btn';
  resetBtn.textContent = 'Reset filters';
  resetBtn.addEventListener('click', () => {
    const targetLanguage = currentConfig.targetLanguage;
    currentConfig = { ...DEFAULT_FILTER_CONFIG, targetLanguage };
    durButtons.forEach((b) => b.setAttribute('aria-pressed', 'false'));
    customInput.value = '';
    minInput.value = '';
    maxInput.value = '';
    syncBasisButtons();
    sortSelect.value = 'original';
    checkboxes.forEach((c) => {
      c.input.checked = currentConfig[c.key];
    });
    void saveFilterConfig(currentConfig);
    applyFilteringAndSorting();
  });

  footerActions.append(loadMoreBtn, loadAllBtn, resetBtn);
  row3.append(statusSpan, footerActions);

  bar.append(row1, row2, row3);
  insertion.target.insertAdjacentElement(insertion.position, bar);
}

function scanSearchCards(targetLanguage: string | null): void {
  const cards = findTeacherCards();
  if (cards.length === 0) return;

  const listContainer = findTeacherListContainer(cards);
  if (listContainer && listContainer !== observedListContainer) {
    if (listObserver) listObserver.disconnect();
    observedListContainer = listContainer;
    listObserver = new MutationObserver(() => {
      if (rescanTimer) window.clearTimeout(rescanTimer);
      rescanTimer = window.setTimeout(() => scanSearchCards(targetLanguage), 150);
    });
    listObserver.observe(listContainer, { childList: true });
  }

  let needsRender = false;

  cards.forEach((card, index) => {
    const baseline = extractCardBaseline(card, index, targetLanguage);
    if (!baseline) return;

    const wasUntagged =
      card.getAttribute('data-itas-teacher-id') !== baseline.teacherId ||
      !card.querySelector(':scope .itas-card-pricing');

    card.setAttribute('data-itas-teacher-id', baseline.teacherId);
    if (!card.hasAttribute('data-itas-original-index')) {
      card.setAttribute('data-itas-original-index', String(index));
    }

    if (cardElementsById.get(baseline.teacherId) !== card || wasUntagged) {
      needsRender = true;
    }
    cardElementsById.set(baseline.teacherId, card);

    if (!teacherRecordsById.has(baseline.teacherId)) {
      needsRender = true;
      const cacheKey = makeCacheKey(baseline.teacherId, baseline.targetLanguage);
      const cached = teacherCache[cacheKey];
      const fresh = isCacheEntryFresh(cached);

      const record: TeacherPricingRecord = {
        ...baseline,
        lessons: fresh ? cached.lessons : [],
        verificationStatus: fresh ? cached.verificationStatus : 'fetching',
        verificationNote: fresh ? cached.verificationNote : undefined,
        extractedAt: fresh ? cached.extractedAt : 0,
      };
      teacherRecordsById.set(baseline.teacherId, record);

      if (!fresh) {
        void refreshSingleTeacher(baseline.teacherId, false);
      }
    } else {
      const existing = teacherRecordsById.get(baseline.teacherId)!;
      existing.originalIndex = index;
      if (existing.isRecentlyViewed !== baseline.isRecentlyViewed) {
        existing.isRecentlyViewed = baseline.isRecentlyViewed;
        needsRender = true;
      }
    }
  });

  if (
    needsRender ||
    getEffectiveDurations(currentConfig).length > 0 ||
    currentConfig.sortMode !== 'original' ||
    currentConfig.excludeRecentlyViewed
  ) {
    applyFilteringAndSorting();
  }
}

async function enhanceProfilePage(language: string | null, teacherId: string | null): Promise<void> {
  if (!document.documentElement) return;
  let lessons = parseTeacherProfileHtml(document.documentElement.innerHTML, language).lessons;
  if (lessons.length === 0 && teacherId) {
    const fetched = await fetchTeacherPricing(teacherId, window.location.href, language, false);
    lessons = fetched.lessons;
  }
  if (lessons.length === 0) return;

  const courseCards = Array.from(document.querySelectorAll<HTMLElement>('[data-course-id]'));
  for (const el of courseCards) {
    if (el.querySelector('.itas-profile-course-note')) continue;
    const courseId = Number(el.getAttribute('data-course-id'));

    if (courseId === 0) {
      const trial = lessons.find((l) => l.isTrial);
      if (!trial) continue;
      const note = document.createElement('div');
      note.className = 'itas-profile-course-note';
      note.textContent = `Trial ${trial.durationMinutes}m: ${formatCompactMoney(trial.perLessonPrice, trial.currency)}${
        trial.hourlyEquivalent !== null ? ` (${formatCompactMoney(trial.hourlyEquivalent, trial.currency)}/hr equiv.)` : ''
      }`;
      el.appendChild(note);
      continue;
    }

    const singles = lessons
      .filter((l) => l.courseId === courseId && l.isIndividual && !l.isAsyncNonLive)
      .sort((a, b) => a.durationMinutes - b.durationMinutes);
    const packages = lessons
      .filter((l) => l.courseId === courseId && !l.isIndividual && !l.isAsyncNonLive && l.packageLength > 1)
      .sort((a, b) => a.durationMinutes - b.durationMinutes || a.packageLength - b.packageLength);

    if (singles.length === 0 && packages.length === 0) continue;

    const note = document.createElement('div');
    note.className = 'itas-profile-course-note';

    const durations = Array.from(
      new Set([...singles.map((s) => s.durationMinutes), ...packages.map((p) => p.durationMinutes)])
    ).sort((a, b) => a - b);

    for (const dur of durations) {
      const durRow = document.createElement('div');
      durRow.className = 'itas-profile-dur-row';

      const single = singles.find((s) => s.durationMinutes === dur);
      const pkgsForDur = packages.filter((p) => p.durationMinutes === dur);

      const headLine = document.createElement('div');
      headLine.className = 'itas-profile-dur-head';

      const durTag = document.createElement('span');
      durTag.className = 'itas-profile-dur-tag';
      durTag.textContent = `${dur}m`;
      headLine.appendChild(durTag);

      if (single) {
        const singleSpan = document.createElement('span');
        singleSpan.className = 'itas-profile-single';
        singleSpan.textContent = `1x ${formatCompactMoney(single.perLessonPrice, single.currency)}`;
        headLine.appendChild(singleSpan);

        if (dur !== 60 && single.hourlyEquivalent !== null) {
          const hrSpan = document.createElement('span');
          hrSpan.className = 'itas-profile-hr';
          hrSpan.textContent = `(${formatCompactMoney(single.hourlyEquivalent, single.currency)}/hr)`;
          headLine.appendChild(hrSpan);
        }
      }
      durRow.appendChild(headLine);

      if (pkgsForDur.length > 0) {
        const pkgList = document.createElement('div');
        pkgList.className = 'itas-profile-pkg-list';

        for (const p of pkgsForDur) {
          const pill = document.createElement('span');
          pill.className = 'itas-profile-pkg-pill';
          const disc = p.discountPercentage > 0 ? ` · -${p.discountPercentage}%` : '';
          pill.title = `${p.packageLength} lessons total: ${formatMoney(p.originalPrice, p.currency)} (${formatMoney(p.perLessonPrice, p.currency)}/lesson)`;

          const mainText = document.createTextNode(
            `${p.packageLength}x ${formatCompactMoney(p.perLessonPrice, p.currency)}`
          );
          const metaSpan = document.createElement('span');
          metaSpan.className = 'itas-profile-pkg-meta';
          metaSpan.textContent = `(${formatCompactMoney(p.originalPrice, p.currency)}${disc})`;

          pill.append(mainText, metaSpan);
          pkgList.appendChild(pill);
        }
        durRow.appendChild(pkgList);
      }

      note.appendChild(durRow);
    }

    el.appendChild(note);
  }
}

function resetPageState(): void {
  if (listObserver) {
    listObserver.disconnect();
    listObserver = null;
  }
  observedListContainer = null;
  if (scheduleObserver) {
    scheduleObserver.disconnect();
    scheduleObserver = null;
  }
  observedScheduleEl = null;
  hoveredTeacherCard = null;
  if (bodyObserver) {
    bodyObserver.disconnect();
    bodyObserver = null;
  }
  if (rescanTimer) {
    window.clearTimeout(rescanTimer);
    rescanTimer = null;
  }
  isBulkLoadingMore = false;
  bulkLoadMode = null;
  stopBulkLoadRequested = false;
  cardElementsById.clear();
  teacherRecordsById.clear();
  document.getElementById('itas-filter-bar')?.remove();
  document.getElementById('itas-empty-banner')?.remove();
  document.getElementById('itas-inspect-backdrop')?.remove();
}

async function handleRouteChange(): Promise<void> {
  const url = window.location.href;
  if (url === lastUrl) return;
  lastUrl = url;

  resetPageState();

  const page = detectPageKind(window.location.pathname, window.location.search);
  if (page.kind === 'other') return;

  currentConfig = await loadFilterConfig();
  currentConfig.targetLanguage = page.language;
  teacherCache = await loadTeacherCache();

  if (page.kind === 'search') {
    const ensureMounted = (): boolean => {
      const cards = findTeacherCards();
      const existingBar = document.getElementById('itas-filter-bar');
      const insertion = findFilterInsertion(cards);

      if (!existingBar) {
        if (insertion) {
          renderFilterBar(insertion);
        }
      } else if (cards.length > 0 && insertion) {
        // Self-heal if early fallback mounted #itas-filter-bar inside listParent horizontal row
        const listContainer = findTeacherListContainer(cards);
        const listParent = listContainer?.parentElement;
        if (listParent && existingBar.parentElement === listParent) {
          existingBar.classList.toggle('itas-filter-bar-contained', insertion.contained);
          insertion.target.insertAdjacentElement(insertion.position, existingBar);
        }
      }

      const hasBar = Boolean(document.getElementById('itas-filter-bar'));
      if (cards.length > 0) {
        const hasMissingCardBox = cards.some((c) => !c.querySelector(':scope .itas-card-pricing'));
        if (hasMissingCardBox || !hasBar) {
          scanSearchCards(page.language);
        }
      }
      return hasBar && cards.length > 0;
    };

    const runMountPass = () => {
      let attempts = 0;
      const pollMount = () => {
        attempts++;
        const mounted = ensureMounted();
        // Keep checking briefly during Next.js hydration window before settling on observer
        if (mounted && document.readyState === 'complete' && attempts >= 6) return;
        if (attempts < 40) {
          window.setTimeout(pollMount, 250);
        }
      };
      pollMount();

      const observeRoot = document.body || document.documentElement;
      if (observeRoot && !bodyObserver) {
        let bodyTimer: number | null = null;
        bodyObserver = new MutationObserver(() => {
          const cards = findTeacherCards();
          const needsBar = !document.getElementById('itas-filter-bar');
          const needsCards = cards.some((c) => !c.querySelector(':scope .itas-card-pricing'));
          if (!needsBar && !needsCards) return;

          if (bodyTimer) window.clearTimeout(bodyTimer);
          bodyTimer = window.setTimeout(() => {
            ensureMounted();
          }, 180);
        });
        bodyObserver.observe(observeRoot, { childList: true, subtree: true });
      }
    };

    if (document.readyState === 'complete') {
      runMountPass();
    } else {
      let started = false;
      const startOnce = () => {
        if (started) return;
        started = true;
        runMountPass();
      };
      window.addEventListener('load', startOnce, { once: true });
      // Fallback in case slow third-party resources delay window.load
      window.setTimeout(startOnce, 1200);
    }
  } else if (page.kind === 'profile') {
    const startProfilePass = () => {
      let profileAttempts = 0;
      const pollProfile = () => {
        profileAttempts++;
        void enhanceProfilePage(page.language, page.teacherId);
        if (profileAttempts < 20) {
          window.setTimeout(pollProfile, 350);
        }
      };
      pollProfile();

      const observeRoot = document.body || document.documentElement;
      if (observeRoot && !bodyObserver) {
        let profileTimer: number | null = null;
        bodyObserver = new MutationObserver(() => {
          const missing = Array.from(document.querySelectorAll<HTMLElement>('[data-course-id]')).some(
            (el) => !el.querySelector('.itas-profile-course-note')
          );
          if (!missing) return;
          if (profileTimer) window.clearTimeout(profileTimer);
          profileTimer = window.setTimeout(() => void enhanceProfilePage(page.language, page.teacherId), 200);
        });
        bodyObserver.observe(observeRoot, { childList: true, subtree: true });
      }
    };

    if (document.readyState === 'complete') {
      startProfilePass();
    } else {
      window.addEventListener('load', startProfilePass, { once: true });
      window.setTimeout(startProfilePass, 1200);
    }
  }
}

function installSpaNavigationHooks(): void {
  const origPush = history.pushState.bind(history);
  const origReplace = history.replaceState.bind(history);

  history.pushState = function (...args: Parameters<History['pushState']>) {
    const res = origPush(...args);
    window.setTimeout(() => void handleRouteChange(), 100);
    return res;
  };

  history.replaceState = function (...args: Parameters<History['replaceState']>) {
    const res = origReplace(...args);
    window.setTimeout(() => void handleRouteChange(), 100);
    return res;
  };

  window.addEventListener('popstate', () => {
    window.setTimeout(() => void handleRouteChange(), 100);
  });

  // Lightweight fallback for Next.js router transitions that bypass history patching
  window.setInterval(() => {
    if (window.location.href !== lastUrl) {
      void handleRouteChange();
    }
  }, 900);
}

installSpaNavigationHooks();
void handleRouteChange();
