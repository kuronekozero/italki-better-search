import type {
  LessonCategoryKind,
  LessonOption,
  TeacherPricingRecord,
  VerificationStatus,
} from './types';

export const STANDARD_DURATIONS = [30, 45, 60, 75, 90, 120] as const;

const ASYNC_COURSE_PATTERNS = [
  /no video\s*(&|and)\s*no audio/i,
  /essay correction/i,
  /writing correction/i,
  /without.*call/i,
  /text correction only/i,
  /async/i,
];

/**
 * italki stores session_length in 15-minute increments (e.g. 2 => 30 min, 4 => 60 min, 6 => 90 min).
 * If a value is already >= 15 (e.g. parsed from DOM text "90 min"), return as-is.
 */
export function sessionLengthToMinutes(sessionLength: number): number {
  if (!Number.isFinite(sessionLength) || sessionLength <= 0) return 0;
  if (sessionLength >= 15) return Math.round(sessionLength);
  return Math.round(sessionLength * 15);
}

/**
 * Formula: Hourly equivalent = (Lesson price / Lesson duration in minutes) * 60
 * Rounded to 2 decimal places for currency display & comparison.
 */
export function calculateHourlyEquivalent(
  lessonPrice: number,
  durationMinutes: number
): number | null {
  if (!Number.isFinite(lessonPrice) || lessonPrice < 0) return null;
  if (!Number.isFinite(durationMinutes) || durationMinutes <= 0) return null;
  const raw = (lessonPrice / durationMinutes) * 60;
  return Math.round(raw * 100) / 100;
}

export function roundCurrency(value: number): number {
  return Math.round(value * 100) / 100;
}

export function formatMoney(amount: number, currency = 'USD'): string {
  const symbol = currency === 'USD' ? '$' : currency === 'EUR' ? '€' : currency === 'GBP' ? '£' : `${currency} `;
  const formatted = Number.isInteger(amount) ? amount.toFixed(2) : amount.toFixed(2);
  return `${symbol}${formatted}`;
}

export function formatCompactMoney(amount: number, currency = 'USD'): string {
  const symbol = currency === 'USD' ? '$' : currency === 'EUR' ? '€' : currency === 'GBP' ? '£' : `${currency} `;
  const rounded = roundCurrency(amount);
  const formatted = Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(2);
  return `${symbol}${formatted}`;
}

export function isAsyncNonLiveCourseTitle(title: string): boolean {
  return ASYNC_COURSE_PATTERNS.some((re) => re.test(title));
}

export interface RawCoursePriceItem {
  course_id?: number;
  course_price_id?: number;
  package_length?: number;
  package_price?: number;
  session_length?: number;
  session_price?: number;
}

export interface RawCourseData {
  id: number;
  title?: string;
  language?: string;
  has_package?: number;
  discount_percentage?: number;
  price_list?: RawCoursePriceItem[];
}

export function buildLessonOptionsFromCourse(
  course: RawCourseData,
  currency: string
): LessonOption[] {
  const title = (course.title || 'Lesson').trim();
  const language = (course.language || '').toLowerCase().trim();
  const isAsync = isAsyncNonLiveCourseTitle(title);
  const options: LessonOption[] = [];
  const seenIndividualKeys = new Set<string>();

  for (const item of course.price_list || []) {
    const durationMinutes = sessionLengthToMinutes(Number(item.session_length || 0));
    if (durationMinutes <= 0) continue;

    const sessionCents = Number(item.session_price);
    const pkgLen = Number(item.package_length || 1);
    const pkgCents = Number(item.package_price);

    // Every price_list entry with valid session_price provides the individual single-lesson price for that duration.
    if (Number.isFinite(sessionCents) && sessionCents > 0) {
      const individualKey = `${course.id}:${durationMinutes}`;
      if (!seenIndividualKeys.has(individualKey)) {
        seenIndividualKeys.add(individualKey);
        const price = roundCurrency(sessionCents / 100);
        const kind: LessonCategoryKind = isAsync ? 'async_non_live' : 'regular';
        options.push({
          id: `course-${course.id}-${durationMinutes}-single`,
          courseId: course.id,
          courseTitle: title,
          language,
          kind,
          isTrial: false,
          isIndividual: true,
          isAsyncNonLive: isAsync,
          durationMinutes,
          originalPrice: price,
          packageLength: 1,
          perLessonPrice: price,
          currency,
          hourlyEquivalent: isAsync ? null : calculateHourlyEquivalent(price, durationMinutes),
          discountPercentage: 0,
          verified: !isAsync,
        });
      }
    }

    // Also preserve multi-lesson package offers separately (never mixed into individual pricing).
    if (pkgLen > 1 && Number.isFinite(pkgCents) && pkgCents > 0) {
      const totalPkgPrice = roundCurrency(pkgCents / 100);
      const perLesson = roundCurrency(totalPkgPrice / pkgLen);
      const baseSingle = Number.isFinite(sessionCents) && sessionCents > 0 ? sessionCents / 100 : perLesson;
      const discount = baseSingle > 0 ? Math.max(0, Math.round(((baseSingle - perLesson) / baseSingle) * 100)) : 0;

      options.push({
        id: `course-${course.id}-${durationMinutes}-pkg-${pkgLen}`,
        courseId: course.id,
        courseTitle: title,
        language,
        kind: isAsync ? 'async_non_live' : 'package',
        isTrial: false,
        isIndividual: false,
        isAsyncNonLive: isAsync,
        durationMinutes,
        originalPrice: totalPkgPrice,
        packageLength: pkgLen,
        perLessonPrice: perLesson,
        currency,
        hourlyEquivalent: isAsync ? null : calculateHourlyEquivalent(perLesson, durationMinutes),
        discountPercentage: discount,
        verified: !isAsync,
      });
    }
  }

  return options;
}

/**
 * Extracts Next.js App Router RSC chunks (`self.__next_f.push([1,"..."])`) from an HTML document.
 */
export function extractNextFStream(html: string): string {
  const chunks: string[] = [];
  const re = /self\.__next_f\.push\(\[1,"([\s\S]*?)"\]\)<\/script>/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(html)) !== null) {
    try {
      chunks.push(JSON.parse(`"${match[1]}"`));
    } catch {
      // Fallback: unescape common sequences
      chunks.push(
        match[1]
          .replace(/\\"/g, '"')
          .replace(/\\\\/g, '\\')
          .replace(/\\n/g, '\n')
      );
    }
  }
  return chunks.join('');
}

function extractBalancedJson(str: string, startIdx: number): { json: string; endIdx: number } | null {
  const openChar = str[startIdx];
  const closeChar = openChar === '{' ? '}' : openChar === '[' ? ']' : '';
  if (!closeChar) return null;

  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let i = startIdx; i < str.length; i++) {
    const ch = str[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
    } else if (ch === openChar) {
      depth++;
    } else if (ch === closeChar) {
      depth--;
      if (depth === 0) {
        return { json: str.slice(startIdx, i + 1), endIdx: i + 1 };
      }
    }
  }
  return null;
}

function skipUtf8Bytes(str: string, startIdx: number, byteLength: number): number {
  let bytes = 0;
  let i = startIdx;
  while (i < str.length && bytes < byteLength) {
    const cp = str.codePointAt(i)!;
    const charBytes = cp <= 0x7f ? 1 : cp <= 0x7ff ? 2 : cp <= 0xffff ? 3 : 4;
    bytes += charBytes;
    i += cp > 0xffff ? 2 : 1;
  }
  return i;
}

/**
 * Parses Next.js Flight / RSC entries (`hexId:jsonValue`) into a map so `$hexId` references resolve cleanly.
 * Handles both newline-delimited entries and packed entries immediately following `T<hexLen>,<utf8Text>` payloads.
 */
export function parseRscLineMap(stream: string): Map<string, unknown> {
  const map = new Map<string, unknown>();
  let pos = 0;

  while (pos < stream.length) {
    // Skip any whitespace / newlines between Flight rows
    while (pos < stream.length && (stream[pos] === '\n' || stream[pos] === '\r' || stream[pos] === ' ')) {
      pos++;
    }
    if (pos >= stream.length) break;

    const rest = stream.slice(pos, pos + 16);
    const idMatch = rest.match(/^([0-9a-fA-F]{1,8}):/);
    if (!idMatch) {
      const nextNl = stream.indexOf('\n', pos);
      if (nextNl === -1) break;
      pos = nextNl + 1;
      continue;
    }

    const id = idMatch[1];
    const valStart = pos + id.length + 1;
    const ch = stream[valStart];

    if (ch === '{' || ch === '[') {
      const extracted = extractBalancedJson(stream, valStart);
      if (extracted) {
        try {
          map.set(id, JSON.parse(extracted.json));
        } catch {
          // Ignore malformed JSON fragment
        }
        pos = extracted.endIdx;
        continue;
      }
    } else if (ch === 'T') {
      const tMatch = stream.slice(valStart, valStart + 20).match(/^T([0-9a-fA-F]+),/);
      if (tMatch) {
        const byteLen = parseInt(tMatch[1], 16);
        const textStart = valStart + tMatch[0].length;
        pos = skipUtf8Bytes(stream, textStart, byteLen);
        continue;
      }
    }

    // Other Flight record types (e.g. I[...], HL[...], S"...", "...")
    if (ch === '"') {
      let i = valStart + 1;
      let escaped = false;
      while (i < stream.length) {
        if (escaped) {
          escaped = false;
        } else if (stream[i] === '\\') {
          escaped = true;
        } else if (stream[i] === '"') {
          i++;
          break;
        }
        i++;
      }
      pos = i;
      continue;
    }

    const nextNl = stream.indexOf('\n', valStart);
    if (nextNl === -1) break;
    pos = nextNl + 1;
  }

  return map;
}

function resolveRef(val: unknown, map: Map<string, unknown>, depth = 0): unknown {
  if (depth > 6) return val;
  if (typeof val === 'string' && val.startsWith('$') && val.length <= 10) {
    const refId = val.slice(1);
    if (map.has(refId)) {
      return resolveRef(map.get(refId), map, depth + 1);
    }
  }
  if (Array.isArray(val)) {
    return val.map((item) => resolveRef(item, map, depth + 1));
  }
  return val;
}

export interface ParsedProfilePricing {
  currency: string;
  lessons: LessonOption[];
  verificationStatus: VerificationStatus;
  verificationNote?: string;
}

/**
 * Parses a teacher's public profile HTML page (fetched from `/en/teacher/<id>/<lang>`)
 * to extract verified regular individual lessons, packages, and trial lessons.
 */
export function parseTeacherProfileHtml(
  html: string,
  targetLanguage?: string | null
): ParsedProfilePricing {
  const stream = extractNextFStream(html);
  const currencyMatch = stream.match(/"currency"\s*:\s*"([A-Z]{3})"/);
  const currency = currencyMatch?.[1] || 'USD';

  const lessons: LessonOption[] = [];
  const normTargetLang = targetLanguage ? targetLanguage.toLowerCase().trim() : null;

  // 1. Extract Trial Lesson if present (`trial_length` and `trial_price`)
  const trialMatch = stream.match(/"trial_length"\s*:\s*(\d+)\s*,\s*"trial_price"\s*:\s*(\d+)/);
  if (trialMatch) {
    const trialMinutes = sessionLengthToMinutes(Number(trialMatch[1]));
    const trialPrice = roundCurrency(Number(trialMatch[2]) / 100);
    if (trialMinutes > 0 && trialPrice >= 0) {
      lessons.push({
        id: `trial-${trialMinutes}`,
        courseId: null,
        courseTitle: 'Trial Lesson',
        language: normTargetLang || '',
        kind: 'trial',
        isTrial: true,
        isIndividual: true,
        isAsyncNonLive: false,
        durationMinutes: trialMinutes,
        originalPrice: trialPrice,
        packageLength: 1,
        perLessonPrice: trialPrice,
        currency,
        hourlyEquivalent: calculateHourlyEquivalent(trialPrice, trialMinutes),
        discountPercentage: 0,
        verified: true,
      });
    }
  }

  // 2. Parse RSC flight map for course objects & price_list references
  const rscMap = parseRscLineMap(stream);
  const seenCourseIds = new Set<number>();

  for (const [, value] of rscMap.entries()) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) continue;
    const obj = value as Record<string, unknown>;
    if (
      typeof obj.id === 'number' &&
      typeof obj.title === 'string' &&
      'price_list' in obj &&
      'session_price' in obj
    ) {
      if (seenCourseIds.has(obj.id)) continue;
      seenCourseIds.add(obj.id);

      const courseLang = typeof obj.language === 'string' ? obj.language.toLowerCase().trim() : '';
      if (normTargetLang && courseLang && courseLang !== normTargetLang) {
        continue;
      }

      const resolvedPriceList = resolveRef(obj.price_list, rscMap);
      const priceItems: RawCoursePriceItem[] = Array.isArray(resolvedPriceList)
        ? resolvedPriceList.filter((x): x is RawCoursePriceItem => Boolean(x && typeof x === 'object'))
        : [];

      const courseOptions = buildLessonOptionsFromCourse(
        {
          id: obj.id,
          title: obj.title,
          language: courseLang,
          has_package: typeof obj.has_package === 'number' ? obj.has_package : 0,
          price_list: priceItems,
        },
        currency
      );

      lessons.push(...courseOptions);
    }
  }

  // 3. Fallback regex scan for standalone price_list items if RSC object references failed
  if (lessons.filter((l) => l.kind === 'regular').length === 0) {
    const priceItemRe =
      /\{"course_id":(\d+),"course_price_id":\d+,"package_length":(\d+),"package_price":(\d+),"session_length":(\d+),"session_price":(\d+)\}/g;
    let m: RegExpExecArray | null;
    const fallbackByCourse = new Map<number, RawCoursePriceItem[]>();
    while ((m = priceItemRe.exec(stream)) !== null) {
      const courseId = Number(m[1]);
      const item: RawCoursePriceItem = {
        course_id: courseId,
        package_length: Number(m[2]),
        package_price: Number(m[3]),
        session_length: Number(m[4]),
        session_price: Number(m[5]),
      };
      const arr = fallbackByCourse.get(courseId) || [];
      arr.push(item);
      fallbackByCourse.set(courseId, arr);
    }
    if (fallbackByCourse.size > 0 && !normTargetLang) {
      for (const [cid, items] of fallbackByCourse.entries()) {
        lessons.push(
          ...buildLessonOptionsFromCourse({ id: cid, title: `Lesson #${cid}`, price_list: items }, currency)
        );
      }
    }
  }

  // 4. DOM Fallback if HTML doesn't contain RSC script payloads (e.g. simplified HTML snapshot)
  if (lessons.length === 0) {
    const domPriceMatches = [...html.matchAll(/(\d{2,3})\s*min[\s\S]{0,80}?([A-Z]{3}|\$|€|£)\s*(\d+(?:\.\d{1,2})?)/gi)];
    for (const dm of domPriceMatches) {
      const mins = Number(dm[1]);
      const curr = dm[2] === '$' ? 'USD' : dm[2] === '€' ? 'EUR' : dm[2] === '£' ? 'GBP' : dm[2];
      const price = Number(dm[3]);
      if (mins >= 15 && mins <= 240 && Number.isFinite(price) && price > 0) {
        lessons.push({
          id: `dom-${mins}-${price}`,
          courseId: null,
          courseTitle: 'Extracted Lesson',
          language: normTargetLang || '',
          kind: 'regular',
          isTrial: false,
          isIndividual: true,
          isAsyncNonLive: false,
          durationMinutes: mins,
          originalPrice: price,
          packageLength: 1,
          perLessonPrice: price,
          currency: curr,
          hourlyEquivalent: calculateHourlyEquivalent(price, mins),
          discountPercentage: 0,
          verified: false,
        });
      }
    }
  }

  const hasVerifiedRegular = lessons.some((l) => l.kind === 'regular' && l.verified);
  const hasAnyVerified = lessons.some((l) => l.verified);

  let verificationStatus: VerificationStatus = 'unverified';
  let verificationNote: string | undefined;

  if (hasVerifiedRegular) {
    verificationStatus = 'verified';
  } else if (hasAnyVerified) {
    verificationStatus = 'partial';
    verificationNote = 'Only trial or non-standard offers found for this language.';
  } else {
    verificationStatus = 'unverified';
    verificationNote = 'Unable to verify individual lesson durations and prices.';
  }

  return {
    currency,
    lessons,
    verificationStatus,
    verificationNote,
  };
}

/**
 * Summarizes distinct regular individual durations and lowest hourly/total prices for a teacher card.
 */
export interface DurationSummaryRow {
  durationMinutes: number;
  lowestSinglePrice: number;
  highestSinglePrice: number;
  hourlyEquivalent: number;
  currency: string;
  isTrial: boolean;
  isPackage: boolean;
  courseTitle: string;
  courseCount: number;
  packageLength?: number;
  packageTotalPrice?: number;
  discountPercentage?: number;
}

export function summarizeLessonsByDuration(
  lessons: LessonOption[],
  options: { includeTrials: boolean; includePackages: boolean; targetLanguage?: string | null }
): DurationSummaryRow[] {
  const normLang = options.targetLanguage ? options.targetLanguage.toLowerCase().trim() : null;
  const byKey = new Map<string, DurationSummaryRow>();

  for (const lesson of lessons) {
    if (!lesson.verified || lesson.isAsyncNonLive) continue;
    if (normLang && lesson.language && lesson.language !== normLang) continue;
    if (lesson.isTrial && !options.includeTrials) continue;
    if (!lesson.isIndividual && !options.includePackages) continue;
    if (lesson.hourlyEquivalent === null) continue;

    const key = `${lesson.durationMinutes}:${lesson.isTrial ? 'trial' : lesson.isIndividual ? 'reg' : 'pkg'}`;
    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, {
        durationMinutes: lesson.durationMinutes,
        lowestSinglePrice: lesson.perLessonPrice,
        highestSinglePrice: lesson.perLessonPrice,
        hourlyEquivalent: lesson.hourlyEquivalent,
        currency: lesson.currency,
        isTrial: lesson.isTrial,
        isPackage: !lesson.isIndividual,
        courseTitle: lesson.courseTitle,
        courseCount: 1,
        packageLength: !lesson.isIndividual ? lesson.packageLength : undefined,
        packageTotalPrice: !lesson.isIndividual ? lesson.originalPrice : undefined,
        discountPercentage: !lesson.isIndividual ? lesson.discountPercentage : undefined,
      });
    } else {
      existing.courseCount += 1;
      if (lesson.perLessonPrice < existing.lowestSinglePrice) {
        existing.lowestSinglePrice = lesson.perLessonPrice;
        existing.hourlyEquivalent = lesson.hourlyEquivalent;
        existing.courseTitle = lesson.courseTitle;
        if (!lesson.isIndividual) {
          existing.packageLength = lesson.packageLength;
          existing.packageTotalPrice = lesson.originalPrice;
          existing.discountPercentage = lesson.discountPercentage;
        }
      }
      if (lesson.perLessonPrice > existing.highestSinglePrice) {
        existing.highestSinglePrice = lesson.perLessonPrice;
      }
    }
  }

  return Array.from(byKey.values()).sort((a, b) => {
    if (a.isTrial !== b.isTrial) return a.isTrial ? 1 : -1;
    if (a.isPackage !== b.isPackage) return a.isPackage ? 1 : -1;
    return a.durationMinutes - b.durationMinutes;
  });
}

export function hasActual60MinRegularLesson(teacher: TeacherPricingRecord): boolean {
  return teacher.lessons.some(
    (l) => l.kind === 'regular' && l.verified && l.durationMinutes === 60
  );
}
