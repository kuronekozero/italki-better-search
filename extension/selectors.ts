import type { TeacherPricingRecord } from '../src/core/types';

/**
 * Centralized selectors and URL matchers for italki's current React/Next.js DOM.
 * Keeping these isolated allows rapid updates if italki modifies class names or markup.
 */

export const ITALKI_URL_PATTERNS = {
  searchPage: /^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?teachers(?:\/([a-z-]+))?/i,
  profilePage: /^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?teacher\/(\d+)(?:\/([a-z-]+))?/i,
};

export interface FilterInsertionTarget {
  target: HTMLElement;
  position: 'afterend' | 'beforebegin' | 'afterbegin';
  contained: boolean;
}

export function detectPageKind(
  pathname: string,
  search = ''
): {
  kind: 'search' | 'profile' | 'other';
  language: string | null;
  teacherId: string | null;
} {
  const searchMatch = pathname.match(ITALKI_URL_PATTERNS.searchPage);
  if (searchMatch) {
    let lang = searchMatch[1] ? searchMatch[1].toLowerCase() : null;
    if (!lang && search) {
      try {
        const params = new URLSearchParams(search);
        const paramLang = params.get('params') || params.get('teach_language') || params.get('language');
        if (paramLang && /^[a-z-]+$/i.test(paramLang)) {
          lang = paramLang.toLowerCase();
        }
      } catch {
        // Ignore malformed search params
      }
    }
    return {
      kind: 'search',
      language: lang,
      teacherId: null,
    };
  }
  const profileMatch = pathname.match(ITALKI_URL_PATTERNS.profilePage);
  if (profileMatch) {
    return {
      kind: 'profile',
      teacherId: profileMatch[1] || null,
      language: profileMatch[2] ? profileMatch[2].toLowerCase() : null,
    };
  }
  return { kind: 'other', language: null, teacherId: null };
}

const FILTER_TRIGGER_RE =
  /^(?:price|цена|precios?|prix|preis|prezzo|価格|料金|가격|lesson category|категория урока|categoría|catégorie|speaks|говорит на|idiomas|lesson time|время урока)$/i;

function isHorizontalLayoutContainer(el: HTMLElement | null): boolean {
  if (!el) return false;
  try {
    const st = window.getComputedStyle(el);
    if ((st.display === 'flex' || st.display === 'inline-flex') && !st.flexDirection.startsWith('column')) {
      return true;
    }
    if (st.display === 'grid' || st.display === 'inline-grid') {
      return true;
    }
  } catch {
    // Fallback to class inspection
  }
  const cls = typeof el.className === 'string' ? el.className : '';
  return /\bflex\b/.test(cls) && !/\bflex-col\b/.test(cls);
}

/**
 * Finds the outermost vertical/block insertion slot above the teacher list + hover schedule row
 * so #itas-filter-bar NEVER becomes a horizontal flex item next to the teacher cards.
 */
export function findFilterInsertion(cards: HTMLElement[] = []): FilterInsertionTarget | null {
  if (cards.length > 0) {
    const listContainer = findTeacherListContainer(cards);
    if (listContainer) {
      let rowWrapper: HTMLElement = listContainer;
      while (rowWrapper.parentElement && isHorizontalLayoutContainer(rowWrapper.parentElement)) {
        rowWrapper = rowWrapper.parentElement;
      }
      if (rowWrapper.parentElement && rowWrapper.parentElement !== document.body && rowWrapper.parentElement !== document.documentElement) {
        return { target: rowWrapper, position: 'beforebegin', contained: false };
      }
    }
  }

  // Fallback when cards haven't mounted yet: after italki's sticky filter bar wrapper
  const affix = document.querySelector<HTMLElement>('.affix-filters');
  if (affix && !isHorizontalLayoutContainer(affix.parentElement)) {
    return { target: affix, position: 'afterend', contained: true };
  }

  const newFilterBar = document.querySelector<HTMLElement>('.new-filter-bar');
  if (newFilterBar) {
    const parent = newFilterBar.parentElement;
    if (parent && parent.children.length === 1 && !isHorizontalLayoutContainer(parent.parentElement)) {
      return { target: parent, position: 'afterend', contained: true };
    }
    if (!isHorizontalLayoutContainer(parent)) {
      return { target: newFilterBar, position: 'afterend', contained: true };
    }
  }

  const triggers = Array.from(document.querySelectorAll<HTMLElement>('button, [role="button"]'));
  const filterTrigger = triggers.find((el) => FILTER_TRIGGER_RE.test((el.textContent || '').trim()));
  if (filterTrigger) {
    let el: HTMLElement | null = filterTrigger.parentElement;
    for (let i = 0; i < 8 && el; i++) {
      const childTriggers = el.querySelectorAll('button, [role="button"]').length;
      const cls = typeof el.className === 'string' ? el.className : '';
      if (
        (cls.includes('new-filter-bar') || cls.includes('affix-filters') || (childTriggers >= 4 && !el.querySelector('[data-teacher-card="true"]'))) &&
        !isHorizontalLayoutContainer(el.parentElement)
      ) {
        return { target: el, position: 'afterend', contained: true };
      }
      el = el.parentElement;
    }
  }

  return null;
}

export function findShowMoreButton(listContainer: HTMLElement | null): HTMLElement | null {
  const scope: ParentNode = listContainer || document;
  const candidates = Array.from(scope.querySelectorAll<HTMLElement>('button, a, [role="button"]'));
  const match = candidates.find((el) =>
    /^(?:show more|load more|показать ещ[её]|mostrar más|afficher plus|mehr anzeigen|もっと見る|더 보기)$/i.test(
      (el.textContent || '').trim()
    )
  );
  if (
    match &&
    !(match as HTMLButtonElement).disabled &&
    match.getAttribute('aria-disabled') !== 'true'
  ) {
    return match;
  }
  return null;
}

export function findFilterAnchor(): HTMLElement | null {
  return findFilterInsertion(findTeacherCards())?.target ?? null;
}

export function findTeacherCards(): HTMLElement[] {
  const explicit = Array.from(document.querySelectorAll<HTMLElement>('div[data-teacher-card="true"]'));
  if (explicit.length > 0) return explicit;

  // Fallback: locate teacher profile links and climb to the direct card wrapper
  const links = Array.from(document.querySelectorAll<HTMLAnchorElement>('a[href*="/teacher/"]'));
  const seen = new Set<HTMLElement>();
  const cards: HTMLElement[] = [];

  for (const link of links) {
    const section = link.closest<HTMLElement>('section.teacher-card');
    if (section && section.parentElement) {
      if (!seen.has(section.parentElement)) {
        seen.add(section.parentElement);
        cards.push(section.parentElement);
      }
      continue;
    }

    let node: HTMLElement | null = link;
    for (let i = 0; i < 10 && node?.parentElement; i++) {
      if (node.parentElement.querySelectorAll('a[href*="/teacher/"]').length > 1) {
        if (!seen.has(node)) {
          seen.add(node);
          cards.push(node);
        }
        break;
      }
      node = node.parentElement;
    }
  }

  return cards;
}

export function findTeacherListContainer(cards: HTMLElement[]): HTMLElement | null {
  if (cards.length === 0) return null;
  return cards[0].parentElement;
}

export function extractTeacherIdFromHref(href: string): string | null {
  const match = href.match(/\/teacher\/(\d+)/);
  return match ? match[1] : null;
}

const RECENTLY_VIEWED_RE =
  /^(?:recently viewed|недавно просмотрен[оы]?|просмотрено недавно|visto recientemente|vu récemment|zuletzt angesehen|visto di recente|visualizado recentemente|最近浏览|最近見た|最近チェックした講師|최근\s*본.*)$/i;

export function detectRecentlyViewed(card: HTMLElement): boolean {
  const candidates = card.querySelectorAll<HTMLElement>('span, div, p');
  for (const el of candidates) {
    if (el.children.length > 2) continue;
    const txt = (el.textContent || '').trim();
    if (txt && txt.length <= 45 && RECENTLY_VIEWED_RE.test(txt)) {
      return true;
    }
  }
  return false;
}

export function extractCardBaseline(
  card: HTMLElement,
  index: number,
  targetLanguage: string | null
): Omit<TeacherPricingRecord, 'lessons' | 'verificationStatus' | 'extractedAt'> | null {
  const link = card.querySelector<HTMLAnchorElement>('h3 a[href*="/teacher/"], a[href*="/teacher/"]');
  if (!link) return null;

  const href = link.getAttribute('href') || '';
  const teacherId = extractTeacherIdFromHref(href);
  if (!teacherId) return null;

  const profileUrl = href.startsWith('http') ? href : `https://www.italki.com${href}`;
  const teacherName = (link.textContent || 'Teacher').trim();

  const text = card.innerText || '';
  const teacherType = /Professional Teacher|Профессиональный преподаватель/i.test(text)
    ? 'Professional Teacher'
    : /Community Tutor|Репетитор/i.test(text)
    ? 'Community Tutor'
    : 'Teacher';

  const priceMatch = text.match(/\b(USD|EUR|GBP|CAD|AUD|JPY|CNY|RUB|KRW|CHF|TWD)\s*(\d+(?:[.,]\d{1,2})?)/i);
  const symbolMatch = !priceMatch ? text.match(/([$€£¥₽])\s*(\d+(?:[.,]\d{1,2})?)/) : null;
  const symbolMap: Record<string, string> = { $: 'USD', '€': 'EUR', '£': 'GBP', '¥': 'JPY', '₽': 'RUB' };
  const advertisedCardCurrency = priceMatch
    ? priceMatch[1].toUpperCase()
    : symbolMatch
    ? symbolMap[symbolMatch[1]] || 'USD'
    : 'USD';
  const rawPriceNum = priceMatch?.[2] || symbolMatch?.[2];
  const advertisedCardPrice = rawPriceNum ? Number(rawPriceNum.replace(',', '.')) : null;
  const advertisedCardPriceText = rawPriceNum ? `${advertisedCardCurrency} ${rawPriceNum.replace(',', '.')}` : '';

  const ratingMatch = text.match(/Rating\s*\n?\s*(\d[.,]\d)/i) || text.match(/\b([45]\.\d)\b/);
  const rating = ratingMatch ? Number(ratingMatch[1].replace(',', '.')) : null;

  const lessonsMatch = text.match(/([\d,. ]+k?)\s*(?:Lessons|уроков|урока|урок)/i);
  const lessonsCountText = lessonsMatch ? `${lessonsMatch[1].trim()} Lessons` : '';

  return {
    teacherId,
    teacherName,
    profileUrl,
    targetLanguage: targetLanguage || 'japanese',
    teacherType,
    rating,
    lessonsCountText,
    speaks: [],
    headline: '',
    availabilityText: '',
    advertisedCardPriceText,
    advertisedCardPrice,
    advertisedCardCurrency,
    originalIndex: index,
    isRecentlyViewed: detectRecentlyViewed(card),
  };
}

export function extractTotalCountText(): string | null {
  const headings = Array.from(document.querySelectorAll('h2'));
  const match = headings.find((h) => /\d+.*(?:tutors?\s+available|учител|преподавател)/i.test(h.textContent || ''));
  return match ? match.textContent?.trim() || null : null;
}

export function findCardInsertionTarget(card: HTMLElement): HTMLElement | null {
  const contentArea = card.querySelector<HTMLElement>('[data-testid="teacher-card-content-area"]');
  if (contentArea && contentArea.parentElement) {
    return contentArea.parentElement;
  }
  const section = card.querySelector<HTMLElement>('section.teacher-card');
  return section || card;
}
