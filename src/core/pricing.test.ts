import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildLessonOptionsFromCourse,
  calculateHourlyEquivalent,
  parseTeacherProfileHtml,
  sessionLengthToMinutes,
  summarizeLessonsByDuration,
} from './pricing';

test('sessionLengthToMinutes maps 15-min increments and preserves explicit minute values', () => {
  assert.equal(sessionLengthToMinutes(2), 30);
  assert.equal(sessionLengthToMinutes(3), 45);
  assert.equal(sessionLengthToMinutes(4), 60);
  assert.equal(sessionLengthToMinutes(5), 75);
  assert.equal(sessionLengthToMinutes(6), 90);
  assert.equal(sessionLengthToMinutes(8), 120);
  assert.equal(sessionLengthToMinutes(90), 90);
  assert.equal(sessionLengthToMinutes(0), 0);
});

test('calculateHourlyEquivalent computes exact hourly equivalent from actual duration', () => {
  assert.equal(calculateHourlyEquivalent(6, 30), 12);
  assert.equal(calculateHourlyEquivalent(10, 60), 10);
  assert.equal(calculateHourlyEquivalent(13.5, 90), 9);
  assert.equal(calculateHourlyEquivalent(15, 120), 7.5);
  assert.equal(calculateHourlyEquivalent(10, 0), null);
});

test('buildLessonOptionsFromCourse separates individual lessons from packages and async courses', () => {
  const regularOptions = buildLessonOptionsFromCourse(
    {
      id: 227479,
      title: 'Structured Japanese',
      language: 'japanese',
      has_package: 1,
      price_list: [
        { package_length: 5, package_price: 17300, session_length: 2, session_price: 3500 },
        { package_length: 10, package_price: 33900, session_length: 2, session_price: 3500 },
        { package_length: 5, package_price: 32100, session_length: 4, session_price: 6500 },
      ],
    },
    'USD'
  );

  const singles = regularOptions.filter((o) => o.isIndividual);
  const pkgs = regularOptions.filter((o) => !o.isIndividual);

  assert.equal(singles.length, 2);
  assert.equal(singles[0].durationMinutes, 30);
  assert.equal(singles[0].perLessonPrice, 35);
  assert.equal(singles[0].hourlyEquivalent, 70);
  assert.equal(singles[1].durationMinutes, 60);
  assert.equal(singles[1].perLessonPrice, 65);
  assert.equal(singles[1].hourlyEquivalent, 65);

  assert.equal(pkgs.length, 3);
  assert.equal(pkgs[0].kind, 'package');
  assert.equal(pkgs[0].packageLength, 5);
  assert.equal(pkgs[0].originalPrice, 173);
  assert.equal(pkgs[0].perLessonPrice, 34.6);

  const asyncOptions = buildLessonOptionsFromCourse(
    {
      id: 216518,
      title: '(No Video & No Audio Call) / Essay Correction with Feedback',
      language: 'japanese',
      price_list: [{ package_length: 1, package_price: 500, session_length: 4, session_price: 500 }],
    },
    'USD'
  );
  assert.equal(asyncOptions[0].isAsyncNonLive, true);
  assert.equal(asyncOptions[0].verified, false);
  assert.equal(asyncOptions[0].hourlyEquivalent, null);
});

test('parseTeacherProfileHtml parses Next.js RSC stream and filters by target language', () => {
  const rscBody = [
    '73:[{"course_id":292808,"course_price_id":1,"package_length":5,"package_price":32100,"session_length":4,"session_price":6500}]',
    '70:{"id":292808,"title":"Chinese Class","language":"chinese","has_package":1,"price_list":"$73","session_price":6500}',
    'dd:[{"course_id":227479,"course_price_id":2,"package_length":5,"package_price":35600,"session_length":4,"session_price":7200},{"course_id":227479,"course_price_id":3,"package_length":5,"package_price":18800,"session_length":2,"session_price":3800}]',
    'd0:{"id":227479,"title":"Japanese Speaking","language":"japanese","has_package":1,"price_list":"$dd","session_price":7200}',
    'e1:{"currency":"USD","trial_length":2,"trial_price":2999}',
  ].join('\n');

  const escaped = JSON.stringify(rscBody);
  const html = `<html><body><script>self.__next_f.push([1,${escaped}])</script></body></html>`;

  const parsed = parseTeacherProfileHtml(html, 'japanese');
  assert.equal(parsed.currency, 'USD');
  assert.equal(parsed.verificationStatus, 'verified');

  const regular = parsed.lessons.filter((l) => l.kind === 'regular');
  const trials = parsed.lessons.filter((l) => l.kind === 'trial');

  // Must NOT include chinese course 292808!
  assert.equal(regular.length, 2);
  assert.deepEqual(
    regular.map((r) => [r.durationMinutes, r.perLessonPrice, r.hourlyEquivalent]),
    [
      [60, 72, 72],
      [30, 38, 76],
    ]
  );

  assert.equal(trials.length, 1);
  assert.equal(trials[0].durationMinutes, 30);
  assert.equal(trials[0].perLessonPrice, 29.99);
  assert.equal(trials[0].hourlyEquivalent, 59.98);
});

test('parseTeacherProfileHtml returns unverified when no pricing exists', () => {
  const html = '<html><body><div>No lessons listed</div></body></html>';
  const parsed = parseTeacherProfileHtml(html, 'japanese');
  assert.equal(parsed.verificationStatus, 'unverified');
  assert.equal(parsed.lessons.length, 0);
});

test('summarizeLessonsByDuration excludes trials by default and respects includeTrials', () => {
  const lessons = [
    {
      id: 't1',
      courseId: null,
      courseTitle: 'Trial Lesson',
      language: 'japanese',
      kind: 'trial' as const,
      isTrial: true,
      isIndividual: true,
      isAsyncNonLive: false,
      durationMinutes: 30,
      originalPrice: 3,
      packageLength: 1,
      perLessonPrice: 3,
      currency: 'USD',
      hourlyEquivalent: 6,
      discountPercentage: 0,
      verified: true,
    },
    {
      id: 'r1',
      courseId: 1,
      courseTitle: 'Regular',
      language: 'japanese',
      kind: 'regular' as const,
      isTrial: false,
      isIndividual: true,
      isAsyncNonLive: false,
      durationMinutes: 30,
      originalPrice: 6,
      packageLength: 1,
      perLessonPrice: 6,
      currency: 'USD',
      hourlyEquivalent: 12,
      discountPercentage: 0,
      verified: true,
    },
  ];

  const withoutTrials = summarizeLessonsByDuration(lessons, {
    includeTrials: false,
    includePackages: false,
    targetLanguage: 'japanese',
  });
  assert.equal(withoutTrials.length, 1);
  assert.equal(withoutTrials[0].lowestSinglePrice, 6);

  const withTrials = summarizeLessonsByDuration(lessons, {
    includeTrials: true,
    includePackages: false,
    targetLanguage: 'japanese',
  });
  assert.equal(withTrials.length, 2);
});

test('summarizeLessonsByDuration preserves package length, total price, and discount percentage', async () => {
  const { formatCompactMoney } = await import('./pricing');
  assert.equal(formatCompactMoney(7, 'USD'), '$7');
  assert.equal(formatCompactMoney(6.3, 'USD'), '$6.30');
  assert.equal(formatCompactMoney(13.5, 'USD'), '$13.50');

  const options = buildLessonOptionsFromCourse(
    {
      id: 101,
      title: 'Conversation',
      language: 'japanese',
      has_package: 1,
      price_list: [
        { package_length: 5, package_price: 4000, session_length: 4, session_price: 1000 },
      ],
    },
    'USD'
  );

  const withoutPkg = summarizeLessonsByDuration(options, {
    includeTrials: false,
    includePackages: false,
    targetLanguage: 'japanese',
  });
  assert.equal(withoutPkg.length, 1);
  assert.equal(withoutPkg[0].isPackage, false);

  const withPkg = summarizeLessonsByDuration(options, {
    includeTrials: false,
    includePackages: true,
    targetLanguage: 'japanese',
  });
  assert.equal(withPkg.length, 2);
  const pkgRow = withPkg.find((r) => r.isPackage);
  assert.equal(pkgRow?.packageLength, 5);
  assert.equal(pkgRow?.lowestSinglePrice, 8);
  assert.equal(pkgRow?.packageTotalPrice, 40);
  assert.equal(pkgRow?.discountPercentage, 20);
});

test('parseTeacherProfileHtml handles packed Flight chunks following T<hex>, UTF-8 text without newlines', () => {
  const bioText = '日本語レッスン · nice practice';
  const bioBytes = Buffer.byteLength(bioText, 'utf8').toString(16);
  const packedStream =
    `ca:T${bioBytes},${bioText}` +
    `cc:{"course_id":292811,"course_price_id":1,"package_length":5,"package_price":32100,"session_length":4,"session_price":6500}` +
    `cb:["$cc"]` +
    `c8:{"id":292811,"title":"Japanese Pronunciation","language":"japanese","has_package":1,"price_list":"$cb","session_price":6500}` +
    `ce:I[123,["chunk.js"],"default"]`;

  const html = `<html><body><script>self.__next_f.push([1,${JSON.stringify(packedStream)}])</script></body></html>`;
  const parsed = parseTeacherProfileHtml(html, 'japanese');

  const reg = parsed.lessons.find((l) => l.courseId === 292811 && l.isIndividual);
  const pkg = parsed.lessons.find((l) => l.courseId === 292811 && !l.isIndividual);

  assert.equal(reg?.perLessonPrice, 65);
  assert.equal(pkg?.packageLength, 5);
  assert.equal(pkg?.perLessonPrice, 64.2);
  assert.equal(pkg?.originalPrice, 321);
});

