// Keep the original tab counter so an open session retains its place in the schedule.
const GENERATION_KEY = 'rizz_web_ebook_generations';

export function isWebPremiumDue(count: number): boolean {
  return count >= 2 && (count - 2) % 5 === 0;
}

export function readWebGenerationCount(): number {
  try {
    const count = Number(sessionStorage.getItem(GENERATION_KEY));
    return Number.isSafeInteger(count) && count >= 0 ? count : 0;
  } catch {
    return 0;
  }
}

export function saveWebGenerationCount(count: number): void {
  try {
    sessionStorage.setItem(GENERATION_KEY, String(count));
  } catch {
    // The in-memory count still works when storage is blocked.
  }
}
