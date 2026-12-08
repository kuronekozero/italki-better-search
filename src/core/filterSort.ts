import type {
  EvaluatedTeacherMatch,
  FilterConfig,
  LessonOption,
  TeacherPricingRecord,
} from './types';

export const DEFAULT_FILTER_CONFIG: FilterConfig = {
  selectedDurations: [],
  customDuration: null,
  minPrice: null,
  maxPrice: null,
  priceBasis: 'hourly_equivalent',
  sortMode: 'original',
  includeTrials: false,
  includePackages: false,
  excludeUnverified: true,
  excludeRecentlyViewed: false,
  showWithoutMatchingDuration: false,
  targetLanguage: null,
};

export function getEffectiveDurations(config: FilterConfig): number[] {
  const set = new Set<number>(config.selectedDurations.filter((d) => Number.isFinite(d) && d > 0));
  if (config.customDuration !== null && Number.isFinite(config.customDuration) && config.customDuration > 0) {
    set.add(Math.round(config.customDuration));
  }
  return Array.from(set).sort((a, b) => a - b);
}

export function getLessonBasisPrice(lesson: LessonOption, basis: FilterConfig['priceBasis']): number | null {
  if (basis === 'hourly_equivalent') {
    return lesson.hourlyEquivalent;
  }
  return lesson.perLessonPrice;
}

export function isLessonEligible(lesson: LessonOption, config: FilterConfig): boolean {
  if (!lesson.verified) return false;
  if (lesson.isAsyncNonLive) return false;
  if (lesson.isTrial && !config.includeTrials) return false;
  if (!lesson.isIndividual && !config.includePackages) return false;

  if (config.targetLanguage && lesson.language) {
    if (lesson.language.toLowerCase() !== config.targetLanguage.toLowerCase()) {
      return false;
    }
  }

  return getLessonBasisPrice(lesson, config.priceBasis) !== null;
}

export function evaluateTeacher(
  teacher: TeacherPricingRecord,
  config: FilterConfig
): EvaluatedTeacherMatch {
  const effectiveConfig: FilterConfig = {
    ...config,
    targetLanguage: config.targetLanguage || teacher.targetLanguage || null,
  };

  const allEligible = teacher.lessons.filter((l) => isLessonEligible(l, effectiveConfig));
  if (config.excludeRecentlyViewed && teacher.isRecentlyViewed) {
    return {
      teacher,
      matchingLessons: [],
      allEligibleLessons: allEligible,
      representativePrice: null,
      representativeLesson: null,
      matchesFilters: false,
      mismatchReason: 'Recently viewed',
    };
  }

  const isVerifiedTeacher =
    teacher.verificationStatus === 'verified' ||
    (teacher.verificationStatus === 'partial' && allEligible.length > 0);

  if (!isVerifiedTeacher || allEligible.length === 0) {
    const hasActiveConstraints =
      getEffectiveDurations(config).length > 0 || config.minPrice !== null || config.maxPrice !== null;
    const isStillFetching = teacher.verificationStatus === 'fetching';
    const matchesFilters =
      (isStillFetching && !hasActiveConstraints) || (!config.excludeUnverified && !hasActiveConstraints);
    return {
      teacher,
      matchingLessons: [],
      allEligibleLessons: allEligible,
      representativePrice: null,
      representativeLesson: null,
      matchesFilters,
      mismatchReason: isStillFetching ? undefined : 'Pricing unverified or unavailable',
    };
  }

  const targetDurations = getEffectiveDurations(config);
  const durationFiltered =
    targetDurations.length > 0
      ? allEligible.filter((l) => targetDurations.includes(l.durationMinutes))
      : allEligible;

  if (targetDurations.length > 0 && durationFiltered.length === 0) {
    return {
      teacher,
      matchingLessons: [],
      allEligibleLessons: allEligible,
      representativePrice: null,
      representativeLesson: null,
      matchesFilters: config.showWithoutMatchingDuration,
      mismatchReason: `Does not offer ${targetDurations.map((d) => `${d} min`).join(' / ')} lessons`,
    };
  }

  const priceFiltered = durationFiltered.filter((lesson) => {
    const val = getLessonBasisPrice(lesson, config.priceBasis);
    if (val === null) return false;
    if (config.minPrice !== null && val < config.minPrice) return false;
    if (config.maxPrice !== null && val > config.maxPrice) return false;
    return true;
  });

  if (priceFiltered.length === 0) {
    return {
      teacher,
      matchingLessons: [],
      allEligibleLessons: allEligible,
      representativePrice: null,
      representativeLesson: null,
      matchesFilters: false,
      mismatchReason: 'Outside selected price range',
    };
  }

  // Pick representative lesson according to sort direction (highest if sorting highest_price, else lowest).
  const sortedCandidates = [...priceFiltered].sort((a, b) => {
    const pa = getLessonBasisPrice(a, config.priceBasis) ?? Infinity;
    const pb = getLessonBasisPrice(b, config.priceBasis) ?? Infinity;
    if (config.sortMode === 'highest_price') {
      return pb - pa;
    }
    return pa - pb;
  });

  const rep = sortedCandidates[0] || null;
  const repPrice = rep ? getLessonBasisPrice(rep, config.priceBasis) : null;

  return {
    teacher,
    matchingLessons: priceFiltered,
    allEligibleLessons: allEligible,
    representativePrice: repPrice,
    representativeLesson: rep,
    matchesFilters: true,
  };
}

export function filterAndSortTeachers(
  teachers: TeacherPricingRecord[],
  config: FilterConfig
): EvaluatedTeacherMatch[] {
  const evaluated = teachers
    .map((t) => evaluateTeacher(t, config))
    .filter((item) => item.matchesFilters);

  if (config.sortMode === 'original') {
    return evaluated.sort((a, b) => a.teacher.originalIndex - b.teacher.originalIndex);
  }

  const direction = config.sortMode === 'highest_price' ? -1 : 1;

  return evaluated.sort((a, b) => {
    const aHasPrice = a.representativePrice !== null;
    const bHasPrice = b.representativePrice !== null;

    if (aHasPrice && !bHasPrice) return -1;
    if (!aHasPrice && bHasPrice) return 1;
    if (!aHasPrice && !bHasPrice) {
      return a.teacher.originalIndex - b.teacher.originalIndex;
    }

    const diff = (a.representativePrice! - b.representativePrice!) * direction;
    if (Math.abs(diff) > 0.0001) return diff;
    return a.teacher.originalIndex - b.teacher.originalIndex;
  });
}
