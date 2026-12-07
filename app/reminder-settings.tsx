"use client";
import { Plus, X } from "lucide-react";
import { useEffect, useState } from "react";

interface Settings {
  enabled: boolean;
  times: string[];
  timezone: string;
  deviceCount: number;
  available: boolean;
  publicKey: string | null;
  streakEnabled: boolean;
  streakTime: string;
}

const MAX_REMINDER_TIMES = 4;
const PRESET_TIMES = ["09:00", "12:30", "18:30", "21:00"];

function normalizeTimes(values: string[]): string[] {
  return [...new Set(values.map((v) => v.trim()).filter((v) => /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(v)))].sort();
}

export function ReminderSettings() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [selectedTimes, setSelectedTimes] = useState<string[]>(["18:30"]);
  const [draftTime, setDraftTime] = useState("12:30");
  const [streakTime, setStreakTime] = useState("18:30");
  const [streakMessage, setStreakMessage] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const supported =
    typeof window !== "undefined" &&
    "PushManager" in window &&
    "Notification" in window &&
    "serviceWorker" in navigator;

  useEffect(() => {
    let active = true;
    const load = () => {
      fetch("/api/reminders", { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .then((v) => {
          if (active && v) {
            const loaded = normalizeTimes(Array.isArray(v.times) ? v.times : []);
            setSettings(v);
            setSelectedTimes(loaded.length ? loaded : ["18:30"]);
            setStreakTime(v.streakTime ?? "18:30");
          }
        })
        .catch(() => {
          if (active) setMessage("Could not load reminders. Reopen Settings to retry.");
        });
    };
    load();
    window.addEventListener("fitnesstrackr:sync", load);
    return () => {
      active = false;
      window.removeEventListener("fitnesstrackr:sync", load);
    };
  }, []);

  async function post(value: unknown): Promise<Settings> {
    const response = await fetch("/api/reminders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(value),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.message ?? "Could not update reminders.");
    return result;
  }

  async function subscribeOnDevice(publicKey: string) {
    const permission = await Notification.requestPermission();
    if (permission !== "granted") {
      throw new Error("Notifications are not allowed. You can enable them in your phone's app settings.");
    }
    const registration = await navigator.serviceWorker.ready;
    const old = await registration.pushManager.getSubscription();
    const key = Uint8Array.from(
      atob(publicKey.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(publicKey.length / 4) * 4, "=")),
      (char) => char.charCodeAt(0),
    );
    const subscription =
      old ?? (await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key }));
    return post({ action: "subscribe", subscription: subscription.toJSON() });
  }

  function addTime(time: string) {
    if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)) return;
    if (selectedTimes.includes(time) || selectedTimes.length >= MAX_REMINDER_TIMES) return;
    const next = normalizeTimes([...selectedTimes, time]);
    setSelectedTimes(next);
    setMessage("");
    const unusedPreset = PRESET_TIMES.find((p) => !next.includes(p));
    if (unusedPreset) setDraftTime(unusedPreset);
  }

  function removeTime(time: string) {
    setSelectedTimes((prev) => prev.filter((item) => item !== time));
    setMessage("");
  }

  async function enablePhone() {
    if (!settings?.publicKey || selectedTimes.length === 0) return;
    setBusy(true);
    setMessage("");
    try {
      await subscribeOnDevice(settings.publicKey);
      setSettings(await post({ action: "settings", data: { enabled: true, times: selectedTimes } }));
      setMessage("Phone reminders enabled for your account on this device.");
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Could not enable phone reminders.");
    } finally {
      setBusy(false);
    }
  }

  async function saveStreak(enabled: boolean, register = false) {
    if (!settings) return;
    setBusy(true);
    setStreakMessage("");
    try {
      if (register) {
        if (!settings.publicKey) throw new Error("Phone notifications are not configured.");
        await subscribeOnDevice(settings.publicKey);
      }
      setSettings(await post({ action: "streak-settings", data: { enabled, time: streakTime } }));
      setStreakMessage(enabled ? "Daily streak notification saved." : "Daily streak notifications paused.");
    } catch (error) {
      setStreakMessage(error instanceof Error ? error.message : "Could not save streak notifications.");
    } finally {
      setBusy(false);
    }
  }

  async function save(enabled: boolean) {
    if (selectedTimes.length === 0) return;
    setBusy(true);
    setMessage("");
    try {
      setSettings(await post({ action: "settings", data: { enabled, times: selectedTimes } }));
      setMessage(enabled ? "Your reminder schedule is saved." : "Your reminders are paused.");
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Could not save reminders.");
    } finally {
      setBusy(false);
    }
  }

  async function removeDevice() {
    setBusy(true);
    setMessage("");
    try {
      const registration = await navigator.serviceWorker.ready;
      const subscription = await registration.pushManager.getSubscription();
      if (subscription) {
        setSettings(await post({ action: "unsubscribe", endpoint: subscription.endpoint }));
        await subscription.unsubscribe();
      }
      setMessage("Notifications removed from this device.");
    } catch {
      setMessage("Could not remove this device. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  const unusedPresets = PRESET_TIMES.filter((p) => !selectedTimes.includes(p));

  return (
    <>
      <section className="card">
        <h2>Meal reminders</h2>
        <ul className="settings-compact-bullets" style={{ marginBottom: ".65rem" }}>
          <li>Sent in your account timezone ({settings?.timezone ?? "local"}).</li>
          <li>On iPhone, add FitnessTrackr to your Home Screen in Safari and open it from there first.</li>
        </ul>
        {settings && (
          <div style={{ display: "grid", gap: ".65rem" }}>
            <div style={{ display: "grid", gap: ".38rem" }}>
              <span style={{ fontSize: ".85rem", fontWeight: 560 }}>Reminder times ({settings.timezone})</span>
              <div className="reminder-time-chips" aria-label="Selected reminder times">
                {selectedTimes.map((time) => (
                  <span key={time} className="reminder-time-chip">
                    <span className="num">{time}</span>
                    <button
                      type="button"
                      className="reminder-time-remove"
                      aria-label={`Remove ${time}`}
                      onClick={() => removeTime(time)}
                    >
                      <X size={13} aria-hidden="true" />
                    </button>
                  </span>
                ))}
                {selectedTimes.length === 0 && (
                  <span className="search-hint">Pick at least 1 reminder time below.</span>
                )}
              </div>
            </div>

            {selectedTimes.length < MAX_REMINDER_TIMES && (
              <div style={{ display: "grid", gap: ".45rem" }}>
                <div className="reminder-time-adder">
                  <input
                    type="time"
                    aria-label="Choose reminder time"
                    value={draftTime}
                    onChange={(e) => setDraftTime(e.target.value)}
                  />
                  <button
                    type="button"
                    className="secondary compact"
                    disabled={!draftTime || selectedTimes.includes(draftTime)}
                    onClick={() => addTime(draftTime)}
                  >
                    <Plus size={14} aria-hidden="true" /> Add time
                  </button>
                </div>

                {unusedPresets.length > 0 && (
                  <div className="reminder-preset-row">
                    <span className="search-hint">Quick add:</span>
                    {unusedPresets.map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        className="reminder-preset-btn num"
                        onClick={() => addTime(preset)}
                      >
                        + {preset}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            <p className="search-hint">
              {selectedTimes.length}/4 times selected · {settings.deviceCount} device(s) · {settings.enabled ? "On" : "Paused"}
            </p>
            {!settings.available && <p>Phone notifications aren&apos;t configured on this server yet.</p>}
            {!supported && <p>Open FitnessTrackr from your iPhone Home Screen to enable phone push.</p>}
            <div className="button-row">
              <button
                type="button"
                disabled={busy || !supported || !settings.available || selectedTimes.length === 0}
                onClick={() => void enablePhone()}
              >
                Enable on this phone
              </button>
              <button
                type="button"
                className="secondary"
                disabled={busy || selectedTimes.length === 0}
                onClick={() => void save(true)}
              >
                Save schedule
              </button>
              <button
                type="button"
                className="secondary"
                disabled={busy || !settings.enabled || selectedTimes.length === 0}
                onClick={() => void save(false)}
              >
                Pause reminders
              </button>
              <button
                type="button"
                className="secondary"
                disabled={busy || !supported}
                onClick={() => void removeDevice()}
              >
                Remove this device
              </button>
            </div>
          </div>
        )}
        {message && <p role="status">{message}</p>}
      </section>

      <section className="streak-notification-settings" aria-label="Daily streak notifications">
        <h2>Daily streak notification</h2>
        <p className="search-hint">One daily lock-screen ping with your food &amp; alcohol-free streaks.</p>
        {settings && (
          <>
            <label>
              Streak notification time ({settings.timezone})
              <input type="time" value={streakTime} onChange={(event) => setStreakTime(event.target.value)} />
            </label>
            <div className="button-row">
              <button
                type="button"
                disabled={busy || !settings.available || !streakTime || (!supported && !settings.deviceCount)}
                onClick={() => void saveStreak(true, supported)}
              >
                {settings.streakEnabled ? "Save streak time" : "Enable daily streaks"}
              </button>
              {settings.streakEnabled && (
                <button type="button" className="secondary" disabled={busy} onClick={() => void saveStreak(false)}>
                  Pause streak notifications
                </button>
              )}
            </div>
          </>
        )}
        {streakMessage && <p role="status">{streakMessage}</p>}
      </section>
    </>
  );
}
