import { parseTeacherProfileHtml, type ParsedProfilePricing } from '../src/core/pricing';

const MAX_CONCURRENT = 3;
const REQUEST_SPACING_MS = 120;
const REQUEST_TIMEOUT_MS = 10000;

interface QueueJob {
  key: string;
  profileUrl: string;
  targetLanguage: string | null;
  resolve: (res: ParsedProfilePricing) => void;
}

const inFlight = new Map<string, Promise<ParsedProfilePricing>>();
const queue: QueueJob[] = [];
let activeCount = 0;

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

async function runJob(job: QueueJob): Promise<void> {
  activeCount++;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    const urlObj = new URL(job.profileUrl, window.location.origin);
    const response = await fetch(urlObj.pathname + urlObj.search, {
      method: 'GET',
      credentials: 'same-origin',
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (!response.ok) {
      job.resolve({
        currency: 'USD',
        lessons: [],
        verificationStatus: 'error',
        verificationNote: `Profile request returned HTTP ${response.status}`,
      });
      return;
    }

    const html = await response.text();
    const parsed = parseTeacherProfileHtml(html, job.targetLanguage);
    job.resolve(parsed);
  } catch {
    job.resolve({
      currency: 'USD',
      lessons: [],
      verificationStatus: 'error',
      verificationNote: 'Network error or timeout while reading profile.',
    });
  } finally {
    await sleep(REQUEST_SPACING_MS);
    activeCount--;
    pumpQueue();
  }
}

function pumpQueue(): void {
  while (activeCount < MAX_CONCURRENT && queue.length > 0) {
    const next = queue.shift();
    if (next) {
      void runJob(next);
    }
  }
}

export function fetchTeacherPricing(
  teacherId: string,
  profileUrl: string,
  targetLanguage: string | null,
  forceRefresh = false
): Promise<ParsedProfilePricing> {
  const key = `${teacherId}:${(targetLanguage || 'all').toLowerCase()}`;
  if (!forceRefresh && inFlight.has(key)) {
    return inFlight.get(key)!;
  }

  const promise = new Promise<ParsedProfilePricing>((resolve) => {
    queue.push({ key, profileUrl, targetLanguage, resolve });
    pumpQueue();
  }).finally(() => {
    inFlight.delete(key);
  });

  inFlight.set(key, promise);
  return promise;
}
