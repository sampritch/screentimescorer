/**
 * Phone Health daily scoring (Samuel locked).
 * Higher score = worse (redder). Final dailyScore clamped to 0–100.
 *
 * Weights: pickups 40%, screen 35%, apps 25%.
 * Screen avg 270 min → 50. Pickup avg 90 → 50.
 * Percent-distance scaling from average (more usage = worse).
 */

export const WEIGHT_PICKUPS = 0.4;
export const WEIGHT_SCREEN = 0.35;
export const WEIGHT_APPS = 0.25;

/** Minutes of screen time that map to component score 50. */
export const SCREEN_AVERAGE_MINUTES = 270;

/** Pickup count that maps to component score 50. */
export const PICKUP_AVERAGE = 90;

/**
 * Effective (multiplier-weighted) app minutes that map to appsScore 50.
 * Chosen so ~75 min of social (×1.2 = 90) lands at neutral.
 */
export const APPS_AVERAGE_EFFECTIVE_MINUTES = 90;

/**
 * Category multipliers for appsScore only.
 * Movie / Netflix / sport contribute 0× here — they affect the day only via screenScore.
 */
export const CATEGORY_MULTIPLIERS = {
  social: 1.2,
  entertainment: 0,
  movies: 0,
  streaming: 0,
  sports: 0,
  sport: 0,
  games: 1.0,
  messaging: 0.7,
  communication: 0.7,
  browsing: 0.8,
  news: 0.6,
  reading: 0.4,
  productivity: 0.2,
  utilities: 0.1,
  system: 0.05,
  health: 0.1,
  fitness: 0.1,
  education: 0.15,
  creativity: 0.3,
  shopping: 0.9,
  finance: 0.2,
  travel: 0.4,
  food: 0.5,
  other: 0.5,
  unknown: 0.5,
} as const;

export type AppCategory = keyof typeof CATEGORY_MULTIPLIERS;

export type AppCategoryUsage = {
  category: string;
  minutes: number;
};

export type DailyScoreInput = {
  screenTimeMinutes: number;
  pickups: number;
  /** Optional per-category minutes. Missing → appsScore defaults to 50 (neutral). */
  appCategories?: AppCategoryUsage[];
};

export type DailyScoreBreakdown = {
  pickupScore: number;
  screenScore: number;
  appsScore: number;
  effectiveAppMinutes: number;
  dailyScore: number;
  weights: {
    pickups: number;
    screen: number;
    apps: number;
  };
};

export function clamp(n: number, min: number, max: number): number {
  if (Number.isNaN(n) || !Number.isFinite(n)) return min;
  return Math.min(max, Math.max(min, n));
}

/**
 * Percent-distance from average → 0–100 component score.
 * average → 50; 0 → 0; 2× average → 100; above that clamps to 100.
 */
export function percentDistanceScore(
  value: number,
  average: number,
  scoreAtAverage = 50
): number {
  const safeValue = Math.max(0, value);
  if (average <= 0) return clamp(scoreAtAverage, 0, 100);
  return clamp(scoreAtAverage * (safeValue / average), 0, 100);
}

export function normalizeCategory(raw: string): AppCategory {
  const key = raw.trim().toLowerCase().replace(/[\s-]+/g, '_');
  const aliases: Record<string, AppCategory> = {
    social_networking: 'social',
    socialnetworking: 'social',
    photo_video: 'creativity',
    video: 'streaming',
    video_players: 'streaming',
    music: 'entertainment',
    media: 'entertainment',
    netflix: 'streaming',
    youtube: 'streaming',
    sports: 'sports',
    sport: 'sport',
    game: 'games',
    gaming: 'games',
    messages: 'messaging',
    sms: 'messaging',
    chat: 'messaging',
    browser: 'browsing',
    web: 'browsing',
    safari: 'browsing',
    chrome: 'browsing',
    work: 'productivity',
    business: 'productivity',
    office: 'productivity',
    utility: 'utilities',
    tools: 'utilities',
    reference: 'education',
    books: 'reading',
    book: 'reading',
    medical: 'health',
    lifestyle: 'other',
    maps: 'travel',
    navigation: 'travel',
    weather: 'utilities',
  };

  if (key in CATEGORY_MULTIPLIERS) {
    return key as AppCategory;
  }
  if (key in aliases) {
    return aliases[key];
  }
  return 'unknown';
}

export function categoryMultiplier(category: string): number {
  return CATEGORY_MULTIPLIERS[normalizeCategory(category)];
}

export function effectiveAppMinutes(
  categories: AppCategoryUsage[] | undefined
): number {
  if (!categories || categories.length === 0) return 0;
  return categories.reduce((sum, row) => {
    const minutes = Math.max(0, row.minutes || 0);
    return sum + minutes * categoryMultiplier(row.category);
  }, 0);
}

export function computePickupScore(pickups: number): number {
  return percentDistanceScore(pickups, PICKUP_AVERAGE);
}

export function computeScreenScore(screenTimeMinutes: number): number {
  return percentDistanceScore(screenTimeMinutes, SCREEN_AVERAGE_MINUTES);
}

/**
 * Apps component. No category breakdown → neutral 50 (screen still carries total time).
 * Movie/Netflix/sport minutes contribute 0 here by design.
 */
export function computeAppsScore(
  categories: AppCategoryUsage[] | undefined
): { appsScore: number; effectiveAppMinutes: number } {
  if (!categories || categories.length === 0) {
    return { appsScore: 50, effectiveAppMinutes: 0 };
  }
  const effective = effectiveAppMinutes(categories);
  return {
    appsScore: percentDistanceScore(effective, APPS_AVERAGE_EFFECTIVE_MINUTES),
    effectiveAppMinutes: effective,
  };
}

export function computeDailyScore(input: DailyScoreInput): DailyScoreBreakdown {
  const pickupScore = computePickupScore(input.pickups);
  const screenScore = computeScreenScore(input.screenTimeMinutes);
  const { appsScore, effectiveAppMinutes: effective } = computeAppsScore(
    input.appCategories
  );

  const dailyScore = clamp(
    WEIGHT_PICKUPS * pickupScore +
      WEIGHT_SCREEN * screenScore +
      WEIGHT_APPS * appsScore,
    0,
    100
  );

  return {
    pickupScore,
    screenScore,
    appsScore,
    effectiveAppMinutes: effective,
    dailyScore,
    weights: {
      pickups: WEIGHT_PICKUPS,
      screen: WEIGHT_SCREEN,
      apps: WEIGHT_APPS,
    },
  };
}

/** Rounded integer for UI / history rows. */
export function computeDailyScoreInt(input: DailyScoreInput): number {
  return Math.round(computeDailyScore(input).dailyScore);
}
