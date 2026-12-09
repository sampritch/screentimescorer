# Daily Phone Health Score (Samuel locked)

Higher score = worse (redder). Final `dailyScore` is clamped to **0–100**.

## Formula

```
pickupScore  = clamp(50 × (pickups / 90), 0, 100)
screenScore  = clamp(50 × (screenMinutes / 270), 0, 100)
appsScore    = clamp(50 × (effectiveAppMinutes / 90), 0, 100)
               // if no category data → appsScore = 50 (neutral)

dailyScore   = clamp(
                 0.40 × pickupScore
               + 0.35 × screenScore
               + 0.25 × appsScore,
                 0, 100
               )
```

### Percent-distance scaling

Each component uses the same shape: **average → 50**, **0 → 0**, **2× average → 100**, then clamp.

| Component | Average (→ 50) | Weight |
|---|---|---|
| Pickups | 90 pickups / day | 40% |
| Screen | 270 minutes / day | 35% |
| Apps (effective minutes) | 90 effective minutes / day | 25% |

```
effectiveAppMinutes = Σ (categoryMinutes × multiplier)
```

Movie / Netflix / sport categories use **0×** in `appsScore` — they only affect the day through **screen time**.

## Category multipliers (appsScore only)

| Category | Multiplier | Notes |
|---|---|---|
| social | **1.2** | Instagram, TikTok, Facebook, X, Snapchat, etc. |
| entertainment | **0** | General entertainment / media |
| movies | **0** | Cinema / movie apps |
| streaming | **0** | Netflix, YouTube, Disney+, etc. |
| sports / sport | **0** | Sports apps & live scores |
| games | 1.0 | |
| shopping | 0.9 | |
| browsing | 0.8 | Safari / Chrome / generic web |
| messaging / communication | 0.7 | SMS, WhatsApp, iMessage-style |
| news | 0.6 | |
| food | 0.5 | |
| other / unknown | 0.5 | Default when unmapped |
| travel | 0.4 | Maps / rideshare |
| reading | 0.4 | Books / long-form |
| creativity | 0.3 | Photo / video editors |
| finance | 0.2 | Banking |
| productivity | 0.2 | Office / work |
| education | 0.15 | |
| health / fitness | 0.1 | |
| utilities | 0.1 | Clock, calculator, settings-adjacent |
| system | 0.05 | OS chrome when reported |

Aliases (examples): `Social Networking` → social; `YouTube` / `Netflix` → streaming; `game` → games.

**Missing category breakdown:** `appsScore = 50`. Screen and pickups still drive the day.

## Examples

### 1. Exactly average day

- Pickups 90 → pickupScore **50**
- Screen 270 min → screenScore **50**
- 75 min social → effective 75 × 1.2 = **90** → appsScore **50**

`dailyScore = 0.40×50 + 0.35×50 + 0.25×50 = **50**`

### 2. Light day

- Pickups 45 → **25**
- Screen 270 → **50**
- No categories → appsScore **50**

`dailyScore = 0.40×25 + 0.35×50 + 0.25×50 = **40**`

### 3. Heavy social, normal screen

- Pickups 90 → **50**
- Screen 270 → **50**
- Social 150 min → effective 180 → appsScore **100** (clamped)

`dailyScore = 0.40×50 + 0.35×50 + 0.25×100 = **62.5**` → UI shows **63** when rounded

### 4. Long Netflix night (apps should not double-count)

- Pickups 40 → ≈ **22.2**
- Screen 400 min → ≈ **74.1**
- Streaming 300 + sports 50 → effective **0** → appsScore **0**

`dailyScore ≈ 0.40×22.2 + 0.35×74.1 + 0.25×0 ≈ **34.8**`

Streaming hurt only via screen time, not via apps.

### 5. Clamp extremes

- Pickups 0, screen 0, apps empty → **0**
- Pickups 300, screen 800, social 400 → each component **100** → dailyScore **100**

## UI

- Color: low = green, mid = amber, high = red (`scoreGood` / `scoreOk` / `scoreBad`).
- Labels: ≤35 Healthy · ≤65 Needs attention · else Heavy use.
- Caption: **higher is worse**.

## Code

- Pure module: `src/lib/scoring.ts` (added by zip)
- UI helpers / tips: `src/lib/score.ts` — **merge in place** via BEFORE/AFTER in `APPLY-SCORING-PATCH.md` (not replaced by the zip)
- Home UI: `src/screens/HomeScreen.tsx` — same; merge only
- Tests: `src/lib/scoring.test.ts` → `npm test`
- Apply: `APPLY-SCORING-PATCH.md` at zip root

## Zip safety (important)

`scoring-algorithm-patch.zip` is **additive only**: new `scoring.ts` / `scoring.test.ts` / docs + apply instructions.  
It does **not** ship auth, navigation, or a full `src/` tree. Unzip to a **temp** folder, then `cp` the listed files into the app. Never treat the unzipped folder as a replacement for `~/Documents/Code/screentimescorer`. If `git status` shows mass deletions, restore with `git checkout -- .` before continuing.
