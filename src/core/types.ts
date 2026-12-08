export type StandardDuration = 30 | 45 | 60 | 75 | 90 | 120;

export type LessonCategoryKind = 'regular' | 'trial' | 'package' | 'async_non_live';

export type PriceBasis = 'hourly_equivalent' | 'lesson_total';

export type SortMode =
  | 'original'
  | 'lowest_price'
  | 'highest_price';

export type VerificationStatus = 'verified' | 'partial' | 'unverified' | 'fetching' | 'error';

export interface LessonOption {
  id: string;
  courseId: number | null;
  courseTitle: string;
  language: string;
  kind: LessonCategoryKind;
  isTrial: boolean;
  isIndividual: boolean;
  isAsyncNonLive: boolean;
  durationMinutes: number;
  /** Actual price for a single lesson (for individual/trial) or total package price (for package). */
  originalPrice: number;
  /** For package offers, packageLength > 1 and perLessonPrice = packagePrice / packageLength. */
  packageLength: number;
  perLessonPrice: number;
  currency: string;
  /** Calculated as (perLessonPrice / durationMinutes) * 60. Null if duration <= 0 or async non-live. */
  hourlyEquivalent: number | null;
  discountPercentage: number;
  verified: boolean;
}

export interface TeacherPricingRecord {
  teacherId: string;
  teacherName: string;
  profileUrl: string;
  targetLanguage: string;
  teacherType: 'Professional Teacher' | 'Community Tutor' | 'Teacher';
  rating: number | null;
  lessonsCountText: string;
  speaks: string[];
  headline: string;
  availabilityText: string;
  avatarUrl?: string;
  countryFlagLabel?: string;
  /** Price shown on the raw search card (e.g., trial or "from" price), kept strictly separate. */
  advertisedCardPriceText: string;
  advertisedCardPrice: number | null;
  advertisedCardCurrency: string;
  /** All extracted lesson options for the teacher (filtered or tagged by language). */
  lessons: LessonOption[];
  verificationStatus: VerificationStatus;
  verificationNote?: string;
  extractedAt: number;
  /** Original 0-based position in italki's DOM results. */
  originalIndex: number;
  /** True when the card carries italki's "Recently viewed" badge. */
  isRecentlyViewed?: boolean;
}

export interface FilterConfig {
  /** Selected durations in minutes (empty = any duration). */
  selectedDurations: number[];
  /** Optional custom duration in minutes entered by the user. */
  customDuration: number | null;
  minPrice: number | null;
  maxPrice: number | null;
  priceBasis: PriceBasis;
  sortMode: SortMode;
  includeTrials: boolean;
  includePackages: boolean;
  excludeUnverified: boolean;
  excludeRecentlyViewed: boolean;
  showWithoutMatchingDuration: boolean;
  /** Active target language slug if known (e.g. 'japanese'). */
  targetLanguage: string | null;
}

export interface EvaluatedTeacherMatch {
  teacher: TeacherPricingRecord;
  /** Eligible lessons after applying trial/package/language/duration filters. */
  matchingLessons: LessonOption[];
  /** All eligible lessons (ignoring duration filter, for card display). */
  allEligibleLessons: LessonOption[];
  /** Representative price used for sorting/filtering on the active PriceBasis. */
  representativePrice: number | null;
  /** Representative lesson option backing the representativePrice. */
  representativeLesson: LessonOption | null;
  /** True if teacher satisfies all active duration & price filters. */
  matchesFilters: boolean;
  /** Reason if hidden/unmatched, for transparent UI feedback. */
  mismatchReason?: string;
}
