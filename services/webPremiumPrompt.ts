const memory = new Map<string, string>();

export function isWebPremiumDue(count: number): boolean {
  return count >= 2 && (count - 2) % 5 === 0;
}

export function readWebGenerationCount(identity: string, now = Date.now()): number {
  const key = `rizz_web_premium:${identity}`;
  let raw = memory.get(key);
  try {
    raw = localStorage.getItem(key) ?? raw;
  } catch {
    // Storage can be unavailable in private browsing.
  }
  const [day, value] = (raw ?? '').split(':');
  const count = Number(value);
  return day === new Date(now).toISOString().slice(0, 10) && Number.isSafeInteger(count) && count >= 0 ? count : 0;
}

export function recordWebGeneration(identity: string, now = Date.now()): number {
  const count = readWebGenerationCount(identity, now) + 1;
  const key = `rizz_web_premium:${identity}`;
  const value = `${new Date(now).toISOString().slice(0, 10)}:${count}`;
  memory.set(key, value);
  try {
    localStorage.setItem(key, value);
  } catch {
    // The in-memory count still works when storage is blocked.
  }
  return count;
}
