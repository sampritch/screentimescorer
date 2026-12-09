import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { colors } from '../theme/colors';
import { PrimaryButton } from '../components/PrimaryButton';
import { useSubscription } from '../context/SubscriptionContext';
import {
  DEMO_TODAY_METRICS,
  computeDailyScore,
  computeHealthScore,
  freeTip,
  scoreLabel,
  type DailyMetrics,
} from '../lib/score';
import {
  getTodayUsage,
  getYesterdayUsage,
  hasUsageSignal,
  isAuthorized,
  requestPermission,
  startDailyMonitoring,
  type DayUsage,
} from '../lib/deviceUsage';
import { loadDeviceLink, saveDeviceLink } from '../lib/deviceLinkStorage';
import type { RootStackParamList } from '../navigation/types';

type MetricsSource = 'yesterday' | 'today' | 'demo';

const MONTHS_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

/** London-friendly calendar day from YYYY-MM-DD (e.g. "8 Dec 2026"). */
function formatCalendarDate(dateKey: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey.trim());
  if (!match) return dateKey;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return dateKey;
  return `${day} ${MONTHS_SHORT[month - 1]} ${year}`;
}

/** Live screen + pickups only — omit categories so appsScore stays neutral (50). */
function metricsFromUsage(usage: DayUsage): DailyMetrics {
  return {
    screenTimeMinutes: usage.screenTimeMinutes,
    pickups: usage.pickups ?? 0,
    // No appCategories: DeviceActivity does not yet write category minutes.
  };
}

function formatDumpField(value: unknown): string {
  if (value === null) return 'null';
  if (value === undefined) return 'undefined';
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  return String(value);
}

export function HomeScreen() {
  const { isPaid, planLabel } = useSubscription();
  const navigation =
    useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const [metrics, setMetrics] = useState<DailyMetrics>(DEMO_TODAY_METRICS);
  const [metricsSource, setMetricsSource] = useState<MetricsSource>('demo');
  const [usageDate, setUsageDate] = useState<string | null>(null);
  const [deviceLinked, setDeviceLinked] = useState(false);
  const [yesterdayDump, setYesterdayDump] = useState<DayUsage | null>(null);
  const [todayDump, setTodayDump] = useState<DayUsage | null>(null);
  const [dumpError, setDumpError] = useState<string | null>(null);
  const [forceBusy, setForceBusy] = useState(false);
  const [forceStatus, setForceStatus] = useState<string | null>(null);

  const refreshUsage = useCallback(async () => {
    const link = await loadDeviceLink();
    let authorized = false;
    try {
      authorized = await isAuthorized();
    } catch {
      authorized = false;
    }
    const linked = link.linked || authorized;
    setDeviceLinked(linked);

    // Always probe both APIs for the debug panel (even when unauthorized).
    let yesterday: DayUsage | null = null;
    let today: DayUsage | null = null;
    let probeError: string | null = null;
    try {
      yesterday = await getYesterdayUsage();
      setYesterdayDump(yesterday);
    } catch (err) {
      setYesterdayDump(null);
      probeError = err instanceof Error ? err.message : String(err);
    }
    try {
      today = await getTodayUsage();
      setTodayDump(today);
    } catch (err) {
      setTodayDump(null);
      const msg = err instanceof Error ? err.message : String(err);
      probeError = probeError ? `${probeError}; ${msg}` : msg;
    }
    setDumpError(probeError);

    if (!authorized) {
      setMetricsSource('demo');
      setUsageDate(null);
      setMetrics(DEMO_TODAY_METRICS);
      return;
    }

    try {
      // Prefer yesterday (complete prior calendar day) for the main score.
      if (yesterday && hasUsageSignal(yesterday)) {
        setMetrics(metricsFromUsage(yesterday));
        setMetricsSource('yesterday');
        setUsageDate(yesterday.date);
        return;
      }

      if (today && hasUsageSignal(today)) {
        setMetrics(metricsFromUsage(today));
        setMetricsSource('today');
        setUsageDate(today.date);
        return;
      }

      // Authorized but monitor has not written aggregates yet — keep demo with note.
      setMetricsSource('demo');
      setUsageDate(null);
      setMetrics(DEMO_TODAY_METRICS);
    } catch {
      setMetricsSource('demo');
      setUsageDate(null);
      setMetrics(DEMO_TODAY_METRICS);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void refreshUsage();
    }, [refreshUsage])
  );

  useEffect(() => {
    void refreshUsage();
  }, [refreshUsage]);

  const onForceRefresh = useCallback(async () => {
    setForceBusy(true);
    setForceStatus(null);
    try {
      let authorized = false;
      try {
        authorized = await isAuthorized();
      } catch {
        authorized = false;
      }

      if (!authorized) {
        const result = await requestPermission();
        if (result.status !== 'approved') {
          setForceStatus(
            `Error: ${result.message ?? `FamilyControls status: ${result.status}`}`
          );
          await refreshUsage();
          return;
        }
        await saveDeviceLink({
          linked: true,
          platform: 'ios',
          linkedAt: new Date().toISOString(),
          lastStatus: result.status,
        });
      }

      const started = await startDailyMonitoring();
      if (!started) {
        setForceStatus(
          'Error: could not start DeviceActivity monitoring (native module missing or not iOS).'
        );
        await refreshUsage();
        return;
      }

      await refreshUsage();
      setForceStatus(
        'Monitoring started — re-read getYesterdayUsage / getTodayUsage below.'
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setForceStatus(`Error: ${msg}`);
      try {
        await refreshUsage();
      } catch {
        // keep force error as primary status
      }
    } finally {
      setForceBusy(false);
    }
  }, [refreshUsage]);

  const breakdown = useMemo(
    () =>
      computeDailyScore({
        screenTimeMinutes: metrics.screenTimeMinutes,
        pickups: metrics.pickups,
        appCategories: metrics.appCategories,
      }),
    [metrics]
  );
  const score = useMemo(() => computeHealthScore(metrics), [metrics]);
  const tip = useMemo(() => freeTip(), []);
  const label = scoreLabel(score);
  // Higher score = worse = redder
  const scoreColor =
    score <= 35 ? colors.scoreGood : score <= 65 ? colors.scoreOk : colors.scoreBad;

  const formattedDate = usageDate ? formatCalendarDate(usageDate) : null;

  const dayCaption =
    metricsSource === 'yesterday' && formattedDate
      ? `Yesterday · ${formattedDate}`
      : metricsSource === 'today' && formattedDate
        ? `Today · ${formattedDate}`
        : 'Demo · not live';

  const scoredForLine =
    metricsSource === 'yesterday' && formattedDate
      ? `Scored for Yesterday · ${formattedDate}`
      : metricsSource === 'today' && formattedDate
        ? `Scored for Today · ${formattedDate}`
        : 'Demo sample metrics — not yesterday’s device data';

  const dataNote =
    metricsSource === 'yesterday' && formattedDate
      ? `Fetched live aggregates for ${formattedDate}. Apps mix neutral (50) until category minutes ship.`
      : metricsSource === 'today' && formattedDate
        ? `Fetched today’s live aggregates (${formattedDate}, partial day). Apps mix neutral (50) until category minutes ship.`
        : deviceLinked
          ? 'Demo metrics (not live) — waiting on DeviceActivity monitor aggregates. Not yesterday’s score.'
          : 'Demo metrics (not live) until you link this device (Account → Link this device).';

  const forceStatusIsError = forceStatus?.startsWith('Error:') ?? false;

  return (
    <ScrollView style={styles.root} contentContainerStyle={styles.content}>
      <Text style={styles.brand}>Screen Time Scorer</Text>
      <Text style={styles.plan}>
        {planLabel} · {dayCaption}
      </Text>

      <View style={styles.scoreBlock}>
        <Text style={[styles.score, { color: scoreColor }]}>{score}</Text>
        <Text style={styles.scoreCaption}>Phone Health Score</Text>
        <Text style={styles.scoreLabel}>
          {label} · higher is worse · {dayCaption}
        </Text>
        <Text style={styles.scoredFor}>{scoredForLine}</Text>
      </View>

      <View style={styles.metrics}>
        <Metric
          label="Screen time"
          value={`${metrics.screenTimeMinutes} min`}
        />
        <Metric label="Pickups" value={`${metrics.pickups}`} />
      </View>

      <View style={styles.breakdown}>
        <Text style={styles.breakdownTitle}>Score mix</Text>
        <Text style={styles.breakdownRow}>
          Pickups 40% · {Math.round(breakdown.pickupScore)}
        </Text>
        <Text style={styles.breakdownRow}>
          Screen 35% · {Math.round(breakdown.screenScore)}
        </Text>
        <Text style={styles.breakdownRow}>
          Apps 25% · {Math.round(breakdown.appsScore)}
        </Text>
      </View>

      <Text style={styles.demoNote}>{dataNote}</Text>

      <View style={styles.forceBlock}>
        <PrimaryButton
          label="Force refresh / start monitoring"
          onPress={() => {
            void onForceRefresh();
          }}
          loading={forceBusy}
          style={{ marginBottom: 8 }}
        />
        {forceStatus ? (
          <Text
            style={
              forceStatusIsError ? styles.forceStatusError : styles.forceStatusOk
            }
          >
            {forceStatus}
          </Text>
        ) : (
          <Text style={styles.forceHint}>
            Requests Screen Time if needed, starts the DeviceActivity schedule,
            then re-reads usage for the dump + score.
          </Text>
        )}
      </View>

      <View style={styles.debugPanel}>
        <Text style={styles.debugTitle}>Usage debug dump</Text>
        <Text style={styles.debugHint}>
          Raw getYesterdayUsage() / getTodayUsage() — not the scored demo fallback.
        </Text>
        {dumpError ? (
          <Text style={styles.debugError}>Probe error: {dumpError}</Text>
        ) : null}
        <UsageDumpBlock label="getYesterdayUsage()" usage={yesterdayDump} />
        <UsageDumpBlock label="getTodayUsage()" usage={todayDump} />
      </View>

      {!deviceLinked ? (
        <PrimaryButton
          label="Link this device"
          onPress={() => navigation.navigate('LinkDevice')}
          style={{ marginBottom: 16 }}
        />
      ) : null}

      <View style={styles.tipCard}>
        <Text style={styles.tipEyebrow}>Today’s tip</Text>
        <Text style={styles.tipTitle}>{tip.title}</Text>
        <Text style={styles.tipBody}>{tip.body}</Text>
        <Text style={styles.tipWhy}>{tip.why}</Text>
      </View>

      {!isPaid ? (
        <PrimaryButton
          label="Unlock trends & more tips"
          onPress={() => navigation.navigate('Paywall')}
          style={{ marginTop: 20 }}
        />
      ) : (
        <Text style={styles.paidNote}>
          Paid unlocks: trends, history, multiple tips, expert-team advice.
        </Text>
      )}
    </ScrollView>
  );
}

function UsageDumpBlock({
  label,
  usage,
}: {
  label: string;
  usage: DayUsage | null;
}) {
  return (
    <View style={styles.dumpBlock}>
      <Text style={styles.dumpLabel}>{label}</Text>
      {usage ? (
        <>
          <Text style={styles.dumpRow}>
            date: {formatDumpField(usage.date)}
          </Text>
          <Text style={styles.dumpRow}>
            screenTimeMinutes: {formatDumpField(usage.screenTimeMinutes)}
          </Text>
          <Text style={styles.dumpRow}>
            pickups: {formatDumpField(usage.pickups)}
          </Text>
          <Text style={styles.dumpRow}>
            source: {formatDumpField(usage.source)}
          </Text>
          <Text style={styles.dumpRow}>
            authorized: {formatDumpField(usage.authorized)}
          </Text>
        </>
      ) : (
        <Text style={styles.dumpRow}>null (call failed or not yet run)</Text>
      )}
    </View>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.metric}>
      <Text style={styles.metricValue}>{value}</Text>
      <Text style={styles.metricLabel}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 24, paddingBottom: 40 },
  brand: {
    color: colors.accent,
    fontSize: 22,
    fontWeight: '800',
  },
  plan: {
    color: colors.textMuted,
    marginTop: 4,
    marginBottom: 24,
  },
  scoreBlock: {
    alignItems: 'center',
    marginBottom: 20,
  },
  score: {
    fontSize: 72,
    fontWeight: '800',
    lineHeight: 80,
  },
  scoreCaption: {
    color: colors.text,
    fontSize: 18,
    fontWeight: '600',
  },
  scoreLabel: {
    color: colors.textMuted,
    marginTop: 4,
  },
  scoredFor: {
    color: colors.textMuted,
    marginTop: 6,
    fontSize: 13,
    fontWeight: '600',
  },
  metrics: {
    flexDirection: 'row',
    gap: 12,
    marginBottom: 8,
  },
  metric: {
    flex: 1,
    backgroundColor: colors.bgElevated,
    borderRadius: 12,
    padding: 14,
    borderWidth: 1,
    borderColor: colors.border,
  },
  metricValue: {
    color: colors.text,
    fontSize: 20,
    fontWeight: '700',
  },
  metricLabel: {
    color: colors.textMuted,
    marginTop: 4,
    fontSize: 13,
  },
  breakdown: {
    marginBottom: 12,
    paddingVertical: 8,
  },
  breakdownTitle: {
    color: colors.textMuted,
    fontSize: 12,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
    marginBottom: 6,
  },
  breakdownRow: {
    color: colors.text,
    fontSize: 14,
    lineHeight: 22,
  },
  demoNote: {
    color: colors.textMuted,
    fontSize: 12,
    marginBottom: 16,
  },
  forceBlock: {
    marginBottom: 16,
  },
  forceHint: {
    color: colors.textMuted,
    fontSize: 12,
    lineHeight: 17,
  },
  forceStatusOk: {
    color: colors.scoreGood,
    fontSize: 13,
    fontWeight: '600',
    lineHeight: 18,
  },
  forceStatusError: {
    color: colors.scoreBad,
    fontSize: 13,
    fontWeight: '600',
    lineHeight: 18,
  },
  debugPanel: {
    backgroundColor: colors.bgElevated,
    borderRadius: 12,
    padding: 14,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: 20,
  },
  debugTitle: {
    color: colors.text,
    fontSize: 13,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
    marginBottom: 4,
  },
  debugHint: {
    color: colors.textMuted,
    fontSize: 11,
    lineHeight: 16,
    marginBottom: 10,
  },
  debugError: {
    color: colors.scoreBad,
    fontSize: 12,
    marginBottom: 8,
  },
  dumpBlock: {
    marginBottom: 10,
  },
  dumpLabel: {
    color: colors.accent,
    fontSize: 12,
    fontWeight: '700',
    marginBottom: 4,
  },
  dumpRow: {
    color: colors.text,
    fontFamily: 'Courier',
    fontSize: 12,
    lineHeight: 18,
  },
  tipCard: {
    backgroundColor: colors.surface,
    borderRadius: 16,
    padding: 18,
    borderWidth: 1,
    borderColor: colors.border,
  },
  tipEyebrow: {
    color: colors.accent,
    fontSize: 12,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: 8,
  },
  tipTitle: {
    color: colors.text,
    fontSize: 20,
    fontWeight: '700',
    marginBottom: 8,
  },
  tipBody: {
    color: colors.text,
    fontSize: 15,
    lineHeight: 22,
    marginBottom: 10,
  },
  tipWhy: {
    color: colors.textMuted,
    fontSize: 13,
    lineHeight: 18,
  },
  paidNote: {
    color: colors.textMuted,
    marginTop: 20,
    fontSize: 14,
  },
});
