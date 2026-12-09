/**
 * Score surface for UI: daily scoring + tip helpers.
 * Algorithm lives in ./scoring (Samuel locked formula).
 * Higher score = worse (redder).
 */

export {
  computeDailyScore,
  computeDailyScoreInt,
  computePickupScore,
  computeScreenScore,
  computeAppsScore,
  percentDistanceScore,
  categoryMultiplier,
  normalizeCategory,
  clamp,
  WEIGHT_PICKUPS,
  WEIGHT_SCREEN,
  WEIGHT_APPS,
  SCREEN_AVERAGE_MINUTES,
  PICKUP_AVERAGE,
  APPS_AVERAGE_EFFECTIVE_MINUTES,
  CATEGORY_MULTIPLIERS,
  type DailyScoreInput,
  type DailyScoreBreakdown,
  type AppCategoryUsage,
  type AppCategory,
} from './scoring';

import {
  computeDailyScoreInt,
  type AppCategoryUsage,
  type DailyScoreInput,
} from './scoring';

export type DailyMetrics = {
  screenTimeMinutes: number;
  pickups: number;
  /** Optional category breakdown when the OS / bridge exposes it. */
  appCategories?: AppCategoryUsage[];
  /** @deprecated Unused by locked formula; kept for older call sites. */
  nightShare?: number;
  /** @deprecated Unused by locked formula; kept for older call sites. */
  fragmentation?: number;
};

export type Tip = {
  id: string;
  title: string;
  body: string;
  why: string;
  expert?: boolean;
};

/** Alias used by Home / History — higher = worse. */
export function computeHealthScore(metrics: DailyMetrics): number {
  const input: DailyScoreInput = {
    screenTimeMinutes: metrics.screenTimeMinutes,
    pickups: metrics.pickups,
    appCategories: metrics.appCategories,
  };
  return computeDailyScoreInt(input);
}

export function scoreLabel(score: number): string {
  if (score <= 35) return 'Healthy';
  if (score <= 65) return 'Needs attention';
  return 'Heavy use';
}

/** Demo metrics until UsageStats / FamilyControls bridges ship. */
export const DEMO_TODAY_METRICS: DailyMetrics = {
  screenTimeMinutes: 210,
  pickups: 52,
  appCategories: [
    { category: 'social', minutes: 80 },
    { category: 'streaming', minutes: 60 },
    { category: 'productivity', minutes: 40 },
    { category: 'messaging', minutes: 30 },
  ],
};

export const DEMO_TIPS: Tip[] = [
  {
    id: 'batch-checks',
    title: 'Batch your checks',
    body: 'Leave your phone in another room for 25 minutes, then check messages in one pass.',
    why: 'Driven by elevated pickup count vs your daily budget.',
  },
  {
    id: 'cap-social',
    title: 'Cap social after dinner',
    body: 'Set a hard stop on social apps after 7pm to reclaim evening attention.',
    why: 'Driven by high screen time with social-heavy patterns.',
  },
  {
    id: 'charge-elsewhere',
    title: 'Charge outside the bedroom',
    body: 'Plug in overnight in the kitchen or hallway so night pickups drop naturally.',
    why: 'Driven by night usage share.',
  },
  {
    id: 'expert-focus',
    title: 'Expert focus block',
    body: 'Our expert team recommends two 45-minute focus blocks with phone in another room before noon.',
    why: 'Personalized coaching available on paid plans.',
    expert: true,
  },
];

export function freeTip(tips: Tip[] = DEMO_TIPS): Tip {
  return tips.find((t) => !t.expert) ?? tips[0];
}

export function paidTips(tips: Tip[] = DEMO_TIPS): Tip[] {
  return tips.filter((t) => !t.expert);
}

export function expertTips(tips: Tip[] = DEMO_TIPS): Tip[] {
  return tips.filter((t) => t.expert);
}
