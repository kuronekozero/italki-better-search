import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_FILTER_CONFIG, filterAndSortTeachers } from './filterSort';
import { DYNAMIC_LOAD_MORE_FIXTURES, INITIAL_TEACHER_FIXTURES } from './fixtures';

test('filters teachers who actually offer 90-minute regular lessons', () => {
  const results = filterAndSortTeachers(INITIAL_TEACHER_FIXTURES, {
    ...DEFAULT_FILTER_CONFIG,
    selectedDurations: [90],
  });

  const names = results.map((r) => r.teacher.teacherName);
  assert.deepEqual(names, ['Motoe', 'Harunori', 'Kazu']);
  // Kim/Kin ($5 advertised), Yoko (60m only), Makoto (30/45/60m), Go Suzuki (30m only), and Kenji (unverified) must be excluded.
  assert.equal(names.includes('Learn with Kim/Kin'), false);
  assert.equal(names.includes('Go Suzuki'), false);
});

test('30-min $6 lesson is treated as $12/hr, not $6/hr, and excluded when max hourly price is $10', () => {
  const results = filterAndSortTeachers(INITIAL_TEACHER_FIXTURES, {
    ...DEFAULT_FILTER_CONFIG,
    selectedDurations: [30],
    maxPrice: 10,
    priceBasis: 'hourly_equivalent',
  });

  // Go Suzuki ($6/30m = $12/hr) and Motoe ($6/30m = $12/hr) and Makoto ($9.50/30m = $19/hr) and Kim/Kin ($35/30m = $70/hr)
  // None of them are <= $10/hr on regular 30m!
  assert.equal(results.length, 0);

  // If includeTrials is true, Go Suzuki's $3/30m trial ($6/hr) matches!
  const withTrials = filterAndSortTeachers(INITIAL_TEACHER_FIXTURES, {
    ...DEFAULT_FILTER_CONFIG,
    selectedDurations: [30],
    maxPrice: 10,
    priceBasis: 'hourly_equivalent',
    includeTrials: true,
  });
  assert.deepEqual(
    withTrials.map((r) => r.teacher.teacherName),
    ['Yoko Katsurauma', 'Go Suzuki']
  );
});

test('filters by 90-min total lesson price <= $15 and sorts lowest to highest', () => {
  const results = filterAndSortTeachers(INITIAL_TEACHER_FIXTURES, {
    ...DEFAULT_FILTER_CONFIG,
    selectedDurations: [90],
    maxPrice: 15,
    priceBasis: 'lesson_total',
    sortMode: 'lowest_price',
  });

  assert.deepEqual(
    results.map((r) => [r.teacher.teacherName, r.representativePrice]),
    [
      ['Harunori', 12],
      ['Motoe', 13.5],
    ]
  );
});

test('sorts highest hourly equivalent price first and excludes unverified teachers by default', () => {
  const results = filterAndSortTeachers(INITIAL_TEACHER_FIXTURES, {
    ...DEFAULT_FILTER_CONFIG,
    priceBasis: 'hourly_equivalent',
    sortMode: 'highest_price',
    excludeUnverified: true,
  });

  assert.equal(results[0].teacher.teacherName, 'Learn with Kim/Kin');
  assert.equal(results[0].representativePrice, 70);
  assert.equal(
    results.some((r) => r.teacher.teacherName === 'Kenji.N.'),
    false
  );
});

test('returns to original italki order when sortMode is original', () => {
  const all = [...INITIAL_TEACHER_FIXTURES, ...DYNAMIC_LOAD_MORE_FIXTURES];
  const sorted = filterAndSortTeachers(all, {
    ...DEFAULT_FILTER_CONFIG,
    sortMode: 'lowest_price',
    excludeUnverified: false,
  });
  assert.notEqual(sorted[0].teacher.teacherId, '5467830');

  const restored = filterAndSortTeachers(all, {
    ...DEFAULT_FILTER_CONFIG,
    sortMode: 'original',
    excludeUnverified: false,
  });
  assert.deepEqual(
    restored.map((r) => r.teacher.originalIndex),
    [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]
  );
});

test('supports custom duration filtering (e.g. 105 minutes)', () => {
  const all = [...INITIAL_TEACHER_FIXTURES, ...DYNAMIC_LOAD_MORE_FIXTURES];
  const results = filterAndSortTeachers(all, {
    ...DEFAULT_FILTER_CONFIG,
    customDuration: 105,
  });

  assert.deepEqual(
    results.map((r) => r.teacher.teacherName),
    ['Sachi']
  );
});

test('keeps fetching teachers visible while pricing is loading and no active filter is set', () => {
  const fetchingTeacher = {
    ...INITIAL_TEACHER_FIXTURES[0],
    verificationStatus: 'fetching' as const,
    lessons: [],
  };

  const unfiltered = filterAndSortTeachers([fetchingTeacher], {
    ...DEFAULT_FILTER_CONFIG,
    excludeUnverified: true,
  });
  assert.equal(unfiltered.length, 1);

  const filtered = filterAndSortTeachers([fetchingTeacher], {
    ...DEFAULT_FILTER_CONFIG,
    selectedDurations: [90],
  });
  assert.equal(filtered.length, 0);
});

test('excludes recently viewed teachers when excludeRecentlyViewed is enabled', () => {
  const markedTeachers = INITIAL_TEACHER_FIXTURES.map((t, idx) => ({
    ...t,
    isRecentlyViewed: idx === 0 || idx === 3,
  }));

  const keptByDefault = filterAndSortTeachers(markedTeachers, {
    ...DEFAULT_FILTER_CONFIG,
    excludeRecentlyViewed: false,
  });
  assert.equal(keptByDefault.some((r) => r.teacher.teacherId === INITIAL_TEACHER_FIXTURES[0].teacherId), true);
  assert.equal(keptByDefault.some((r) => r.teacher.teacherId === INITIAL_TEACHER_FIXTURES[3].teacherId), true);

  const hidden = filterAndSortTeachers(markedTeachers, {
    ...DEFAULT_FILTER_CONFIG,
    excludeRecentlyViewed: true,
    showWithoutMatchingDuration: true,
  });
  assert.equal(hidden.some((r) => r.teacher.teacherId === INITIAL_TEACHER_FIXTURES[0].teacherId), false);
  assert.equal(hidden.some((r) => r.teacher.teacherId === INITIAL_TEACHER_FIXTURES[3].teacherId), false);
});

