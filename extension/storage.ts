import { DEFAULT_FILTER_CONFIG } from '../src/core/filterSort';
import type { FilterConfig, LessonOption, VerificationStatus } from '../src/core/types';

export interface CachedTeacherEntry {
  teacherId: string;
  targetLanguage: string;
  currency: string;
  lessons: LessonOption[];
  verificationStatus: VerificationStatus;
  verificationNote?: string;
  extractedAt: number;
}

const FILTER_STORAGE_KEY = 'itas_filter_config_v1';
const CACHE_STORAGE_KEY = 'itas_teacher_cache_v1';
const CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
const MAX_CACHED_TEACHERS = 400;

function hasChromeStorage(): boolean {
  return typeof chrome !== 'undefined' && Boolean(chrome.storage?.local);
}

export async function loadFilterConfig(): Promise<FilterConfig> {
  try {
    if (hasChromeStorage()) {
      const res = await chrome.storage.local.get(FILTER_STORAGE_KEY);
      if (res && res[FILTER_STORAGE_KEY]) {
        return { ...DEFAULT_FILTER_CONFIG, ...(res[FILTER_STORAGE_KEY] as Partial<FilterConfig>) };
      }
    } else {
      const raw = localStorage.getItem(FILTER_STORAGE_KEY);
      if (raw) return { ...DEFAULT_FILTER_CONFIG, ...JSON.parse(raw) };
    }
  } catch {
    // Fallback to default on storage error
  }
  return { ...DEFAULT_FILTER_CONFIG };
}

export async function saveFilterConfig(config: FilterConfig): Promise<void> {
  try {
    if (hasChromeStorage()) {
      await chrome.storage.local.set({ [FILTER_STORAGE_KEY]: config });
    } else {
      localStorage.setItem(FILTER_STORAGE_KEY, JSON.stringify(config));
    }
  } catch {
    // Ignore storage quota errors
  }
}

export async function loadTeacherCache(): Promise<Record<string, CachedTeacherEntry>> {
  try {
    if (hasChromeStorage()) {
      const res = await chrome.storage.local.get(CACHE_STORAGE_KEY);
      if (res && res[CACHE_STORAGE_KEY]) {
        return res[CACHE_STORAGE_KEY] as Record<string, CachedTeacherEntry>;
      }
    } else {
      const raw = localStorage.getItem(CACHE_STORAGE_KEY);
      if (raw) return JSON.parse(raw) as Record<string, CachedTeacherEntry>;
    }
  } catch {
    // Ignore
  }
  return {};
}

export function makeCacheKey(teacherId: string, language: string | null): string {
  return `${teacherId}:${(language || 'all').toLowerCase()}`;
}

export function isCacheEntryFresh(entry: CachedTeacherEntry | undefined, now = Date.now()): boolean {
  if (!entry) return false;
  if (entry.verificationStatus === 'error' || entry.verificationStatus === 'fetching') return false;
  return now - entry.extractedAt < CACHE_TTL_MS;
}

export async function saveTeacherCache(cache: Record<string, CachedTeacherEntry>): Promise<void> {
  try {
    const entries = Object.entries(cache);
    if (entries.length > MAX_CACHED_TEACHERS) {
      entries.sort((a, b) => b[1].extractedAt - a[1].extractedAt);
      cache = Object.fromEntries(entries.slice(0, MAX_CACHED_TEACHERS));
    }
    if (hasChromeStorage()) {
      await chrome.storage.local.set({ [CACHE_STORAGE_KEY]: cache });
    } else {
      localStorage.setItem(CACHE_STORAGE_KEY, JSON.stringify(cache));
    }
  } catch {
    // Ignore quota errors
  }
}

export async function clearTeacherCache(): Promise<void> {
  try {
    if (hasChromeStorage()) {
      await chrome.storage.local.remove(CACHE_STORAGE_KEY);
    } else {
      localStorage.removeItem(CACHE_STORAGE_KEY);
    }
  } catch {
    // Ignore
  }
}
