const INTRO_SEEN_KEY = 'al_musawareen_intro_seen';
let seenInThisTab = false;

export function hasSeenLandingIntro(): boolean {
  if (seenInThisTab) return true;
  try {
    return window.localStorage.getItem(INTRO_SEEN_KEY) === 'true';
  } catch {
    return false;
  }
}

export function rememberLandingIntro(): void {
  // Still remember SPA navigation when browser storage is unavailable.
  seenInThisTab = true;
  try {
    window.localStorage.setItem(INTRO_SEEN_KEY, 'true');
  } catch {
    // The in-memory flag keeps the intro from restarting in this tab.
  }
}
