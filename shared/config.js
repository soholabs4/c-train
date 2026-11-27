// Game rules and tuning. Change numbers here; nothing else needs to change.
export const CONFIG = {
  QUESTIONS_PER_SET: 10,
  SETS_PER_RUN: 3,
  PRACTICE_MIX: { hard: 5, medium: 3, easy: 2 },
  FAST_MS: 3000,          // Easy speed threshold
  SCORE_FULL_MS: 2000,    // 100 points at or under
  SCORE_FLOOR_MS: 8000,   // 60 points at or over
  IDK_POINTS: 20,         // "I don't know" beats a blind guess (~16)
  HARD_EXIT_STREAK: 2,    // correct Sight in this many runs in a row to leave Hard
  DUE_DAYS: { 1: 0, 2: 2, 3: 7 },
  UNLOCK_THRESHOLD: 0.7,  // share of current stage in Medium/Easy to unlock the next
  COMPACT_AT: 5000,       // fold the answer log into the baseline past this many answers
  CORRECT_ADVANCE_MS: 600,
  LONG_PRESS_MS: 700,
  RESTORE_LINK_MAX: 2000, // include a tap-to-restore link while the code is this short
};

// Auto-backup to your Google Sheet (see README → "Auto-backup setup").
// Leave URL empty to turn auto-backup off; Send Progress still works.
export const BACKUP = {
  URL: 'https://script.google.com/macros/s/AKfycbxwa6OZN1ED4Z2OYWSFaH2uZdADPhrgWiv-4qXGUM2kohBUQNP7nhzlKw8jt6jfPgvCsQ/exec',
  TOKEN: 'BiJDjTAjq7OYFBVKFGUl',
};
