# Yesterday live usage (Phone Health Score)

## Data source (locked preference)

Main Phone Health Score prefers **yesterday’s live App Group aggregates**, then today live, then demo.

| Priority | Source | UI label |
|---|---|---|
| 1 | `getYesterdayUsage()` with device signal | **Yesterday** |
| 2 | `getTodayUsage()` with device signal | Today |
| 3 | `DEMO_TODAY_METRICS` | Demo |

Live metrics use **real screen minutes + pickups only**. Do **not** fill demo `appCategories` over live data.

## App Group keys

| Key | Role |
|---|---|
| `usage.date` / `usage.screenTimeMinutes` / `usage.pickups` | Today’s bucket |
| `yesterday.date` / `yesterday.screenTimeMinutes` / `yesterday.pickups` | Prior calendar day snapshot |

**Persistence:** On day roll (`ensureTodayBucket`) and at daily `intervalDidEnd`, today is copied into `yesterday.*`. The main module also archives a stale `usage.date` when JS reads usage (covers the gap before the extension wakes after midnight).

## Category minutes gap

DeviceActivity / FamilyControls in this scaffold **does not yet write per-category minutes** into the App Group.

Until category aggregates land:

- Score with live **screen** + **pickups**
- Omit `appCategories` so `appsScore = 50` (neutral), per the locked formula
- Never fall back to demo categories when live screen/pickups exist

## JS API

```ts
import {
  getYesterdayUsage,
  getTodayUsage,
  getUsageForDay,
  hasUsageSignal,
} from './src/lib/deviceUsage';

const y = await getYesterdayUsage();
// { date, screenTimeMinutes, pickups, source: 'device' | 'pending' | ... }
```

## Apply

See `APPLY.md` at the zip root — **cp listed files only**; never wipe the project.
