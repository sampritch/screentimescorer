import { Platform } from 'react-native';
import { requireNativeModule } from 'expo-modules-core';
import type {
  DayUsage,
  DeviceUsageNativeModule,
  PermissionResult,
  TodayUsage,
  UsagePermissionStatus,
} from './DeviceUsage.types';

export type {
  DayUsage,
  DeviceUsageNativeModule,
  PermissionResult,
  TodayUsage,
  UsagePermissionStatus,
} from './DeviceUsage.types';

const NOT_IMPLEMENTED =
  'Android UsageStats device linking is not implemented yet.';

function todayDateKey(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function yesterdayDateKey(): string {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function getNativeOrNull(): DeviceUsageNativeModule | null {
  try {
    return requireNativeModule<DeviceUsageNativeModule>('DeviceUsage');
  } catch {
    return null;
  }
}

function asStatus(value: string | undefined): UsagePermissionStatus {
  switch (value) {
    case 'approved':
    case 'denied':
    case 'notDetermined':
    case 'notImplemented':
    case 'unknown':
      return value;
    default:
      return 'unknown';
  }
}

function mapDayUsage(raw: Record<string, unknown>, fallbackDate: string): DayUsage {
  const pickupsRaw = raw.pickups;
  const pickups =
    pickupsRaw === null || pickupsRaw === undefined
      ? null
      : typeof pickupsRaw === 'number'
        ? pickupsRaw
        : Number(pickupsRaw);

  return {
    date: String(raw.date ?? fallbackDate),
    screenTimeMinutes: Number(raw.screenTimeMinutes ?? 0),
    pickups: Number.isFinite(pickups as number) ? (pickups as number) : null,
    platform: (raw.platform as DayUsage['platform']) ?? 'ios',
    source: (raw.source as DayUsage['source']) ?? 'pending',
    authorized: Boolean(raw.authorized),
    appGroupId:
      typeof raw.appGroupId === 'string' ? raw.appGroupId : undefined,
  };
}

function stubUsage(
  date: string,
  platform: DayUsage['platform'],
  source: DayUsage['source']
): DayUsage {
  return {
    date,
    screenTimeMinutes: 0,
    pickups: null,
    platform,
    source,
    authorized: false,
  };
}

/**
 * Request Screen Time / FamilyControls authorization (iOS).
 * Android returns a not-implemented result (does not throw by default).
 */
export async function requestPermission(): Promise<PermissionResult> {
  if (Platform.OS === 'android') {
    return {
      status: 'notImplemented',
      platform: 'android',
      message: NOT_IMPLEMENTED,
    };
  }
  if (Platform.OS !== 'ios') {
    return {
      status: 'notImplemented',
      platform: 'web',
      message: 'Device usage linking is only available on iOS (and later Android).',
    };
  }

  const native = getNativeOrNull();
  if (!native) {
    return {
      status: 'notDetermined',
      platform: 'ios',
      message:
        'Native DeviceUsage module missing. Use a development build (`npx expo run:ios`), not Expo Go.',
    };
  }

  const result = await native.requestPermission();
  return {
    status: asStatus(result.status),
    platform: 'ios',
  };
}

/** True when FamilyControls authorizationStatus === approved (iOS only). */
export async function isAuthorized(): Promise<boolean> {
  if (Platform.OS !== 'ios') {
    return false;
  }
  const native = getNativeOrNull();
  if (!native) return false;
  return native.isAuthorized();
}

export async function getAuthorizationStatus(): Promise<UsagePermissionStatus> {
  if (Platform.OS === 'android') return 'notImplemented';
  if (Platform.OS !== 'ios') return 'notImplemented';
  const native = getNativeOrNull();
  if (!native) return 'notDetermined';
  return asStatus(await native.getAuthorizationStatus());
}

/**
 * Today's aggregates from the DeviceActivity monitor App Group (iOS).
 * Android returns a not-implemented shaped result (no throw).
 */
export async function getTodayUsage(): Promise<DayUsage> {
  if (Platform.OS === 'android') {
    return stubUsage(todayDateKey(), 'android', 'not_implemented');
  }
  if (Platform.OS !== 'ios') {
    return stubUsage(todayDateKey(), 'web', 'not_implemented');
  }

  const native = getNativeOrNull();
  if (!native) {
    return stubUsage(todayDateKey(), 'ios', 'unavailable');
  }

  const raw = await native.getTodayUsage();
  return mapDayUsage(raw, todayDateKey());
}

/**
 * Yesterday's aggregates from App Group `yesterday.*` keys (iOS).
 * Prefer this for the main Phone Health Score (complete prior calendar day).
 * Android / missing native → not_implemented / unavailable stub.
 */
export async function getYesterdayUsage(): Promise<DayUsage> {
  if (Platform.OS === 'android') {
    return stubUsage(yesterdayDateKey(), 'android', 'not_implemented');
  }
  if (Platform.OS !== 'ios') {
    return stubUsage(yesterdayDateKey(), 'web', 'not_implemented');
  }

  const native = getNativeOrNull();
  if (!native) {
    return stubUsage(yesterdayDateKey(), 'ios', 'unavailable');
  }

  if (typeof native.getYesterdayUsage !== 'function') {
    return stubUsage(yesterdayDateKey(), 'ios', 'unavailable');
  }

  const raw = await native.getYesterdayUsage();
  return mapDayUsage(raw, yesterdayDateKey());
}

/**
 * Read today or yesterday by `yyyy-MM-dd`. Other dates return `source: unavailable`.
 */
export async function getUsageForDay(date: string): Promise<DayUsage> {
  if (Platform.OS === 'android') {
    return stubUsage(date, 'android', 'not_implemented');
  }
  if (Platform.OS !== 'ios') {
    return stubUsage(date, 'web', 'not_implemented');
  }

  const native = getNativeOrNull();
  if (!native) {
    return stubUsage(date, 'ios', 'unavailable');
  }

  if (typeof native.getUsageForDay !== 'function') {
    if (date === todayDateKey()) return getTodayUsage();
    if (date === yesterdayDateKey()) return getYesterdayUsage();
    return stubUsage(date, 'ios', 'unavailable');
  }

  const raw = await native.getUsageForDay(date);
  return mapDayUsage(raw, date);
}

/** True when App Group has a usable device signal for scoring. */
export function hasUsageSignal(usage: DayUsage): boolean {
  return (
    usage.source === 'device' ||
    usage.screenTimeMinutes > 0 ||
    usage.pickups != null
  );
}

export async function startDailyMonitoring(): Promise<boolean> {
  if (Platform.OS !== 'ios') {
    return false;
  }
  const native = getNativeOrNull();
  if (!native) return false;
  return native.startDailyMonitoring();
}

const DeviceUsage = {
  requestPermission,
  isAuthorized,
  getAuthorizationStatus,
  getTodayUsage,
  getYesterdayUsage,
  getUsageForDay,
  hasUsageSignal,
  startDailyMonitoring,
};

export default DeviceUsage;
