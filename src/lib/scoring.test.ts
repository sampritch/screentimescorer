/**
 * Pure unit tests for Samuel’s locked scoring formula.
 * Run: npm test   (or: node --experimental-strip-types --test src/lib/scoring.test.ts)
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  APPS_AVERAGE_EFFECTIVE_MINUTES,
  CATEGORY_MULTIPLIERS,
  PICKUP_AVERAGE,
  SCREEN_AVERAGE_MINUTES,
  WEIGHT_APPS,
  WEIGHT_PICKUPS,
  WEIGHT_SCREEN,
  categoryMultiplier,
  clamp,
  computeAppsScore,
  computeDailyScore,
  computeDailyScoreInt,
  computePickupScore,
  computeScreenScore,
  effectiveAppMinutes,
  normalizeCategory,
  percentDistanceScore,
} from './scoring.ts';

describe('clamp', () => {
  it('bounds values', () => {
    assert.equal(clamp(-1, 0, 100), 0);
    assert.equal(clamp(50, 0, 100), 50);
    assert.equal(clamp(150, 0, 100), 100);
  });
});

describe('percentDistanceScore', () => {
  it('average → 50, zero → 0, 2× → 100', () => {
    assert.equal(percentDistanceScore(270, 270), 50);
    assert.equal(percentDistanceScore(0, 270), 0);
    assert.equal(percentDistanceScore(540, 270), 100);
  });

  it('clamps above 2× average', () => {
    assert.equal(percentDistanceScore(1000, 270), 100);
  });
});

describe('pickup + screen components', () => {
  it('locked averages map to 50', () => {
    assert.equal(computePickupScore(PICKUP_AVERAGE), 50);
    assert.equal(computeScreenScore(SCREEN_AVERAGE_MINUTES), 50);
  });

  it('more usage is worse', () => {
    assert.ok(computePickupScore(180) > computePickupScore(90));
    assert.ok(computeScreenScore(400) > computeScreenScore(270));
  });
});

describe('category multipliers', () => {
  it('social is ~1.2×; movie/netflix/sport are 0×', () => {
    assert.equal(CATEGORY_MULTIPLIERS.social, 1.2);
    assert.equal(categoryMultiplier('social'), 1.2);
    assert.equal(categoryMultiplier('movies'), 0);
    assert.equal(categoryMultiplier('streaming'), 0);
    assert.equal(categoryMultiplier('Netflix'), 0);
    assert.equal(categoryMultiplier('sports'), 0);
    assert.equal(categoryMultiplier('sport'), 0);
  });

  it('normalizes aliases', () => {
    assert.equal(normalizeCategory('Social Networking'), 'social');
    assert.equal(normalizeCategory('YouTube'), 'streaming');
  });
});

describe('appsScore', () => {
  it('missing categories → neutral 50', () => {
    assert.deepEqual(computeAppsScore(undefined), {
      appsScore: 50,
      effectiveAppMinutes: 0,
    });
    assert.deepEqual(computeAppsScore([]), {
      appsScore: 50,
      effectiveAppMinutes: 0,
    });
  });

  it('streaming-only time does not raise appsScore', () => {
    const { appsScore, effectiveAppMinutes: eff } = computeAppsScore([
      { category: 'streaming', minutes: 300 },
      { category: 'sports', minutes: 120 },
    ]);
    assert.equal(eff, 0);
    assert.equal(appsScore, 0);
  });

  it('75 min social → 90 effective → 50', () => {
    const eff = effectiveAppMinutes([{ category: 'social', minutes: 75 }]);
    assert.equal(eff, APPS_AVERAGE_EFFECTIVE_MINUTES);
    assert.equal(computeAppsScore([{ category: 'social', minutes: 75 }]).appsScore, 50);
  });
});

describe('dailyScore', () => {
  it('uses locked weights and clamps 0–100', () => {
    assert.equal(WEIGHT_PICKUPS, 0.4);
    assert.equal(WEIGHT_SCREEN, 0.35);
    assert.equal(WEIGHT_APPS, 0.25);

    const mid = computeDailyScore({
      pickups: 90,
      screenTimeMinutes: 270,
      appCategories: [{ category: 'social', minutes: 75 }],
    });
    assert.equal(mid.pickupScore, 50);
    assert.equal(mid.screenScore, 50);
    assert.equal(mid.appsScore, 50);
    assert.equal(mid.dailyScore, 50);

    const zero = computeDailyScore({
      pickups: 0,
      screenTimeMinutes: 0,
      appCategories: [{ category: 'streaming', minutes: 0 }],
    });
    assert.equal(zero.dailyScore, 0);

    const heavy = computeDailyScoreInt({
      pickups: 300,
      screenTimeMinutes: 800,
      appCategories: [{ category: 'social', minutes: 400 }],
    });
    assert.equal(heavy, 100);
  });

  it('matches weighted blend example', () => {
    // pickups 45 → 25; screen 270 → 50; apps neutral 50
    // 0.4*25 + 0.35*50 + 0.25*50 = 10 + 17.5 + 12.5 = 40
    const result = computeDailyScore({
      pickups: 45,
      screenTimeMinutes: 270,
    });
    assert.equal(result.pickupScore, 25);
    assert.equal(result.screenScore, 50);
    assert.equal(result.appsScore, 50);
    assert.equal(result.dailyScore, 40);
  });
});
