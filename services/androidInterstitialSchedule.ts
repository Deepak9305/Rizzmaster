const STORAGE_PREFIX = 'rizz_android_interstitial_v1';
const FIRST_GENERATION = 3;
const GENERATIONS_BETWEEN_ADS = 5;
const PRELOAD_GENERATIONS = 1;
const ACTIVITY_WINDOW_MS = 60_000;

export interface AndroidInterstitialState {
  utcDay: string;
  count: number;
  nextAdAt: number;
}

const memoryStore = new Map<string, string>();

const getUtcDay = (now: number = Date.now()): string => new Date(now).toISOString().slice(0, 10);

const getStorageKey = (identity: string): string => `${STORAGE_PREFIX}:${encodeURIComponent(identity)}`;

const readStoredValue = (key: string): string | null => {
  try {
    if (typeof globalThis.localStorage !== 'undefined') return globalThis.localStorage.getItem(key);
  } catch {
    // Fall through to the in-memory backup when WebView storage is unavailable.
  }
  return memoryStore.get(key) ?? null;
};

const writeStoredValue = (key: string, value: string): void => {
  memoryStore.set(key, value);
  try {
    if (typeof globalThis.localStorage !== 'undefined') globalThis.localStorage.setItem(key, value);
  } catch {
    // The in-memory copy still protects the current process from duplicate prompts.
  }
};

const emptyState = (utcDay: string): AndroidInterstitialState => ({ utcDay, count: 0, nextAdAt: FIRST_GENERATION });

const parseState = (raw: string | null, utcDay: string): AndroidInterstitialState => {
  if (!raw) return emptyState(utcDay);

  try {
    const parsed = JSON.parse(raw) as AndroidInterstitialState;
    if (
      parsed.utcDay === utcDay &&
      Number.isSafeInteger(parsed.count) &&
      parsed.count >= 0 &&
      Number.isSafeInteger(parsed.nextAdAt) &&
      parsed.nextAdAt >= FIRST_GENERATION
    ) {
      return { utcDay, count: parsed.count, nextAdAt: parsed.nextAdAt };
    }
  } catch {
    // Invalid or stale state is treated as a fresh UTC day.
  }

  return emptyState(utcDay);
};

export const readAndroidInterstitialState = (
  identity: string,
  now: number = Date.now(),
): AndroidInterstitialState => parseState(readStoredValue(getStorageKey(identity)), getUtcDay(now));

// A persisted count alone is not demand. Only warm the next ad while the
// user is generating replies, including a fresh attempt at an overdue break.
export const shouldPreloadAndroidInterstitial = (
  { count, nextAdAt }: AndroidInterstitialState,
  lastActivityAt: number | null,
  now = Date.now(),
): boolean =>
  lastActivityAt !== null && now >= lastActivityAt && now - lastActivityAt < ACTIVITY_WINDOW_MS &&
  count >= nextAdAt - PRELOAD_GENERATIONS;

export const recordAndroidSuccessfulGeneration = (
  identity: string,
  now: number = Date.now(),
): AndroidInterstitialState => {
  const current = readAndroidInterstitialState(identity, now);
  const next = { ...current, count: current.count + 1 };
  writeStoredValue(getStorageKey(identity), JSON.stringify(next));
  return next;
};

export const recordAndroidInterstitialShown = (
  identity: string,
  opportunity: AndroidInterstitialState,
  now: number = Date.now(),
): void => {
  const current = readAndroidInterstitialState(identity, now);
  if (current.utcDay !== opportunity.utcDay || current.nextAdAt !== opportunity.nextAdAt) return;
  // Space ads from the actual show even when several generations missed the original milestone.
  const nextAdAt = Math.max(current.count, opportunity.count) + GENERATIONS_BETWEEN_ADS;
  writeStoredValue(getStorageKey(identity), JSON.stringify({ ...current, nextAdAt }));
};
