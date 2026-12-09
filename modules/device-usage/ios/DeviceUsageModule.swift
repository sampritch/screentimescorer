import ExpoModulesCore
import Foundation
import FamilyControls
import DeviceActivity

final class SimulatorUnsupportedException: Exception {
  override var reason: String {
    "FamilyControls requires a real iPhone/iPad. Simulator cannot authorize Screen Time."
  }
}

final class AuthorizationFailedException: GenericException<String> {
  override var reason: String {
    "FamilyControls authorization failed: \(param)"
  }
}

final class NotAuthorizedException: Exception {
  override var reason: String {
    "Call requestPermission() before starting DeviceActivity monitoring."
  }
}

final class ScheduleException: Exception {
  override var reason: String {
    "Could not compute or start the DeviceActivity daily schedule."
  }
}

/**
 * Bridge for Apple FamilyControls authorization + DeviceActivity daily aggregates.
 *
 * Screen Time minutes / pickup proxies are written by the DeviceActivityMonitor
 * app extension into the shared App Group defaults. This module starts the
 * daily monitoring schedule and reads those aggregates back into JS.
 *
 * App Group keys:
 *   usage.date / usage.screenTimeMinutes / usage.pickups / usage.intervalStartedAt
 *   yesterday.date / yesterday.screenTimeMinutes / yesterday.pickups
 *
 * On calendar-day roll (or when the main app notices `usage.date` is stale),
 * today's bucket is archived into yesterday.* so `getYesterdayUsage()` survives midnight.
 *
 * Simulator: FamilyControls authorization is unavailable — expect failures.
 * Real device + approved entitlement required.
 *
 * Category minutes: DeviceActivity does not yet expose a reliable per-category
 * breakdown into this App Group. Scoring should use neutral appsScore (50) until
 * that lands — see docs/YESTERDAY-USAGE.md.
 */
public class DeviceUsageModule: Module {
  static let appGroupId = "group.com.sampritchard.screentimescorer"
  static let activityName = DeviceActivityName("screentimescorer.daily")

  public func definition() -> ModuleDefinition {
    Name("DeviceUsage")

    AsyncFunction("requestPermission") { () -> [String: Any] in
      #if targetEnvironment(simulator)
      throw SimulatorUnsupportedException()
      #else
      do {
        try await AuthorizationCenter.shared.requestAuthorization(for: .individual)
        let status = Self.statusString(AuthorizationCenter.shared.authorizationStatus)
        if status == "approved" {
          try Self.startDailyMonitoring()
        }
        return [
          "status": status,
          "platform": "ios",
        ]
      } catch let error as Exception {
        throw error
      } catch {
        throw AuthorizationFailedException(error.localizedDescription)
      }
      #endif
    }

    AsyncFunction("isAuthorized") { () -> Bool in
      #if targetEnvironment(simulator)
      return false
      #else
      return AuthorizationCenter.shared.authorizationStatus == .approved
      #endif
    }

    AsyncFunction("getAuthorizationStatus") { () -> String in
      #if targetEnvironment(simulator)
      return "notDetermined"
      #else
      return Self.statusString(AuthorizationCenter.shared.authorizationStatus)
      #endif
    }

    AsyncFunction("getTodayUsage") { () -> [String: Any] in
      let authorized = Self.isApproved()
      let defaults = UserDefaults(suiteName: Self.appGroupId)
      Self.archiveStaleTodayIfNeeded(defaults: defaults)

      let dateKey = Self.todayKey()
      let payload = Self.readDayPayload(
        defaults: defaults,
        dateKey: dateKey,
        prefix: "usage",
        authorized: authorized
      )

      if authorized {
        try? Self.startDailyMonitoring()
      }

      return payload
    }

    AsyncFunction("getYesterdayUsage") { () -> [String: Any] in
      let authorized = Self.isApproved()
      let defaults = UserDefaults(suiteName: Self.appGroupId)
      // If the extension has not woken yet after midnight, promote stale today → yesterday.
      Self.archiveStaleTodayIfNeeded(defaults: defaults)

      let dateKey = Self.yesterdayKey()
      return Self.readDayPayload(
        defaults: defaults,
        dateKey: dateKey,
        prefix: "yesterday",
        authorized: authorized
      )
    }

    AsyncFunction("getUsageForDay") { (date: String) -> [String: Any] in
      let authorized = Self.isApproved()
      let defaults = UserDefaults(suiteName: Self.appGroupId)
      Self.archiveStaleTodayIfNeeded(defaults: defaults)

      let today = Self.todayKey()
      let yesterday = Self.yesterdayKey()

      if date == today {
        return Self.readDayPayload(
          defaults: defaults,
          dateKey: today,
          prefix: "usage",
          authorized: authorized
        )
      }
      if date == yesterday {
        return Self.readDayPayload(
          defaults: defaults,
          dateKey: yesterday,
          prefix: "yesterday",
          authorized: authorized
        )
      }

      // Only today + yesterday are persisted in the App Group for now.
      return [
        "date": date,
        "screenTimeMinutes": 0,
        "pickups": NSNull(),
        "platform": "ios",
        "source": "unavailable",
        "authorized": authorized,
        "appGroupId": Self.appGroupId,
      ]
    }

    AsyncFunction("startDailyMonitoring") { () -> Bool in
      #if targetEnvironment(simulator)
      throw SimulatorUnsupportedException()
      #else
      guard AuthorizationCenter.shared.authorizationStatus == .approved else {
        throw NotAuthorizedException()
      }
      try Self.startDailyMonitoring()
      return true
      #endif
    }
  }

  private static func isApproved() -> Bool {
    #if targetEnvironment(simulator)
    return false
    #else
    return AuthorizationCenter.shared.authorizationStatus == .approved
    #endif
  }

  private static func statusString(_ status: AuthorizationStatus) -> String {
    switch status {
    case .approved:
      return "approved"
    case .denied:
      return "denied"
    case .notDetermined:
      return "notDetermined"
    @unknown default:
      return "unknown"
    }
  }

  private static func dateKey(for date: Date) -> String {
    let formatter = DateFormatter()
    formatter.calendar = Calendar.current
    formatter.locale = Locale(identifier: "en_US_POSIX")
    formatter.timeZone = TimeZone.current
    formatter.dateFormat = "yyyy-MM-dd"
    return formatter.string(from: date)
  }

  private static func todayKey() -> String {
    dateKey(for: Date())
  }

  private static func yesterdayKey() -> String {
    let yesterday = Calendar.current.date(byAdding: .day, value: -1, to: Date()) ?? Date()
    return dateKey(for: yesterday)
  }

  /**
   * When `usage.date` is a prior calendar day, copy it into yesterday.* then clear today.
   * Safe to call from the main app (covers the gap before the extension wakes after midnight).
   */
  private static func archiveStaleTodayIfNeeded(defaults: UserDefaults?) {
    guard let defaults else { return }
    let today = todayKey()
    guard let storedDate = defaults.string(forKey: "usage.date"), !storedDate.isEmpty else {
      return
    }
    if storedDate == today {
      return
    }

    // Archive only if we don't already have a newer/equal yesterday snapshot for that day.
    let existingYesterday = defaults.string(forKey: "yesterday.date")
    if existingYesterday != storedDate {
      defaults.set(storedDate, forKey: "yesterday.date")
      defaults.set(defaults.integer(forKey: "usage.screenTimeMinutes"), forKey: "yesterday.screenTimeMinutes")
      if let pickups = defaults.object(forKey: "usage.pickups") as? Int {
        defaults.set(pickups, forKey: "yesterday.pickups")
      } else {
        defaults.removeObject(forKey: "yesterday.pickups")
      }
    }

    defaults.set(today, forKey: "usage.date")
    defaults.set(0, forKey: "usage.screenTimeMinutes")
    defaults.set(0, forKey: "usage.pickups")
    defaults.removeObject(forKey: "usage.intervalStartedAt")
  }

  private static func readDayPayload(
    defaults: UserDefaults?,
    dateKey: String,
    prefix: String,
    authorized: Bool
  ) -> [String: Any] {
    let storedDate = defaults?.string(forKey: "\(prefix).date")
    let minutes = defaults?.integer(forKey: "\(prefix).screenTimeMinutes") ?? 0
    let pickupsValue = defaults?.object(forKey: "\(prefix).pickups") as? Int

    let matches = storedDate == dateKey
    let screenTimeMinutes = matches ? minutes : 0
    let pickups: Any = matches ? (pickupsValue as Any? ?? NSNull()) : NSNull()
    let hasSignal = matches && (screenTimeMinutes > 0 || pickupsValue != nil)

    return [
      "date": dateKey,
      "screenTimeMinutes": screenTimeMinutes,
      "pickups": pickups,
      "platform": "ios",
      "source": hasSignal ? "device" : "pending",
      "authorized": authorized,
      "appGroupId": appGroupId,
    ]
  }

  /// Schedule DeviceActivity monitoring for the local calendar day (00:00–23:59).
  private static func startDailyMonitoring() throws {
    var startComponents = DateComponents()
    startComponents.hour = 0
    startComponents.minute = 0
    startComponents.second = 0

    var endComponents = DateComponents()
    endComponents.hour = 23
    endComponents.minute = 59
    endComponents.second = 59

    let schedule = DeviceActivitySchedule(
      intervalStart: startComponents,
      intervalEnd: endComponents,
      repeats: true
    )

    let center = DeviceActivityCenter()
    center.stopMonitoring([activityName])
    do {
      try center.startMonitoring(activityName, during: schedule)
    } catch {
      throw ScheduleException()
    }
  }
}
