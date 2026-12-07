"use client";

import { CALORIE_GOAL_LABELS, CALORIE_GOAL_MODES, CALORIE_TOLERANCE_KCAL, calorieGoalMode } from "../lib/calorie-goal";
import { clearBrowserCache } from "../lib/browser-cache";

import { DataSourcesView } from "./data-sources-view";
import { GoogleAccessPanel } from "./google-access-panel";
import type { DailyNutritionView } from "../lib/nutrition-data";
import type { PulseInsightsView } from "./types";
import { ReminderSettings } from "./reminder-settings";
import { MacroTargetEditor, type EditingMacroTarget } from "./macro-target-editor";
import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent, type ReactNode, type Ref } from "react";
import { CopyButton } from "../components/copy-button";
import { AskChatGptTdee } from "../components/ask-chatgpt-tdee";
import { GoogleConnectLink } from "../components/google-connect-link";
import { McpRefreshGuideButton } from "../components/mcp-refresh-guide";
import {
  AlertTriangle,
  ArrowDownToLine,
  Bell,
  BookOpen,
  Bug,
  ChevronDown,
  ChevronRight,
  Database,
  ExternalLink,
  Fingerprint,
  Flame,
  Layers,
  Pencil,
  Plus,
  RefreshCw,
  ShieldCheck,
  SlidersHorizontal,
  Snowflake,
  Sparkles,
  Upload,
  Watch,
  X,
} from "lucide-react";
import { MoonThemeIcon, SunThemeIcon, TwoWaySyncIcon } from "../components/icons";
import {
  APPEARANCE_EVENT,
  applyThemePreference,
  getStoredSnowEnabled,
  getStoredTheme,
  getStoredThemePreference,
  setSnowEnabled as saveSnowEnabled,
  type ThemePreference,
} from "../lib/appearance";
import { Button } from "../components/ui/button";
import { authClient } from "../lib/auth-client";
import { STEP_GOAL_TOLERANCE_PERCENT } from "../lib/consistency-calendar";
import { DEFAULT_DAILY_STEP_GOAL, MAX_WALKING_STEPS } from "../lib/strain-engine";
import { buildInsightCheckInPrompt, insightCheckInDays, type InsightCheckInFrequency } from "../lib/insight-model";
import { displayUnit, displayValue, metrics, type Reading } from "../lib/metrics";
import { type TdeeSourceMode, type TrackingMode, type WearableProfile } from "../lib/nutrition-model";
import { buildClaudeCliCommand, buildGeminiCliCommand, buildMuseSetupPrompt, LLM_INSTRUCTION_PLACEMENT, LLM_MCP_INSTRUCTIONS } from "../lib/onboarding";
import { formatSourceLabel } from "../lib/source-priority";
import type { HolidayPreviewControls } from "../components/holiday-effects";
import { OpenWearablesGuide } from "./open-wearables-guide";
import {
  fmtRelativeSync,
  type AuditEntry,
  type GoogleIntegrationStatus,
  type HevyIntegrationStatus,
  type NutritionSettings,
  type OpenWearablesIntegrationStatus,
  type StrainSettings,
  type TrackerSnapshot,
} from "./types";

const FALLBACK_TIMEZONES = [
  "UTC",
  "Europe/London",
  "Europe/Dublin",
  "Europe/Paris",
  "Europe/Berlin",
  "Europe/Madrid",
  "Europe/Rome",
  "Europe/Amsterdam",
  "Europe/Zurich",
  "Europe/Stockholm",
  "Europe/Athens",
  "America/New_York",
  "America/Chicago",
  "America/Denver",
  "America/Los_Angeles",
  "America/Toronto",
  "America/Vancouver",
  "America/Sao_Paulo",
  "Asia/Dubai",
  "Asia/Kolkata",
  "Asia/Singapore",
  "Asia/Hong_Kong",
  "Asia/Tokyo",
  "Asia/Seoul",
  "Australia/Sydney",
  "Australia/Melbourne",
  "Pacific/Auckland",
  "Africa/Johannesburg",
];

const TIMEZONE_GROUP_ORDER = ["Europe", "America", "Asia", "Australia", "Pacific", "Africa", "Atlantic", "Indian", "Other"];

function buildTimezoneGroups(currentTz: string): { group: string; zones: string[] }[] {
  const intl = Intl as typeof Intl & { supportedValuesOf?: (key: string) => string[] };
  const raw = typeof intl.supportedValuesOf === "function" ? intl.supportedValuesOf("timeZone") : FALLBACK_TIMEZONES;
  const set = new Set<string>(raw.length ? raw : FALLBACK_TIMEZONES);
  if (currentTz.trim()) set.add(currentTz.trim());
  const buckets = new Map<string, string[]>();
  for (const tz of Array.from(set).sort((a, b) => a.localeCompare(b))) {
    const prefix = tz.includes("/") ? tz.split("/")[0] : "Other";
    const group = TIMEZONE_GROUP_ORDER.includes(prefix) ? prefix : "Other";
    const list = buckets.get(group) ?? [];
    list.push(tz);
    buckets.set(group, list);
  }
  return TIMEZONE_GROUP_ORDER.flatMap((group) => {
    const zones = buckets.get(group);
    return zones?.length ? [{ group, zones }] : [];
  });
}

interface SettingsViewProps {
  openNotifications?: boolean;
  openGoogle?: boolean;
  openPhoneSteps?: boolean;
  openPasskeys?: boolean;
  openStepGoal?: boolean;
  openCalorieBurn?: boolean;
  openConnectorGuide?: boolean;
  openInsightCheckIns?: boolean;
  today: string;
  day?: DailyNutritionView;
  pulse?: PulseInsightsView | null;
  dataSourcesOpen: boolean;
  setDataSourcesOpen: (open: boolean) => void;
  userName?: string | null;
  isOwner?: boolean;
  holidayControls?: HolidayPreviewControls;
  garminPersonalAvailable?: boolean;
  tracker: TrackerSnapshot;
  settings: NutritionSettings;
  google: GoogleIntegrationStatus;
  openWearables?: OpenWearablesIntegrationStatus;
  hevy?: HevyIntegrationStatus;
  strainSettings?: StrainSettings;
  audit: AuditEntry[];
  mcpEnabled: boolean;
  aiInsightsEnabled?: boolean;
  onSaveInsightPreference?: (enabled: boolean) => Promise<void>;
  mcpUrl?: string;
  emailResetEnabled?: boolean;
  busy: boolean;
  googleSyncPct?: number | null;
  onSaveTracker: (action: object, successMessage: string) => Promise<void>;
  onNutritionAction: (action: object, successMessage: string) => Promise<boolean>;
  onSaveStrainSettings?: (data: Partial<StrainSettings>) => Promise<boolean>;
  onImportHevy?: (rawText: string) => Promise<boolean>;
  onSyncHevy?: () => Promise<void>;
  onDisconnectHevy?: () => Promise<void>;
  onSyncGoogle: (days?: number) => Promise<void>;
  onPushGoogle: (days?: number) => Promise<void>;
  onDisconnectGoogle: () => Promise<void>;
  onCreateOpenWearablesInvite?: (reset?: boolean) => Promise<{ code: string; expiresAt: string | null; apiUrl: string | null } | null>;
  onSyncOpenWearables?: (days?: number) => Promise<void>;
  onDisconnectOpenWearables?: () => Promise<void>;
  onOpenOnboarding?: () => void;
  onMessage: (msg: string) => void;
}

export function SettingsView({
  openNotifications,
  openGoogle,
  openPhoneSteps,
  openPasskeys,
  openStepGoal,
  openCalorieBurn,
  openConnectorGuide,
  openInsightCheckIns,
  today,
  day,
  pulse,
  dataSourcesOpen,
  setDataSourcesOpen,
  userName,
  isOwner = false,
  holidayControls,
  garminPersonalAvailable = false,
  tracker,
  settings,
  google,
  openWearables,
  hevy,
  strainSettings,
  audit,
  mcpEnabled,
  aiInsightsEnabled = false,
  onSaveInsightPreference,
  mcpUrl: configuredMcpUrl,
  emailResetEnabled = false,
  busy,
  googleSyncPct = null,
  onSaveTracker,
  onNutritionAction,
  onSaveStrainSettings,
  onImportHevy,
  onSyncHevy,
  onDisconnectHevy,
  onSyncGoogle,
  onPushGoogle,
  onDisconnectGoogle,
  onCreateOpenWearablesInvite,
  onSyncOpenWearables,
  onDisconnectOpenWearables,
  onOpenOnboarding,
  onMessage,
}: SettingsViewProps) {
  const notifications = useRef<HTMLDetailsElement>(null);
  const googlePanel = useRef<HTMLDetailsElement>(null);
  const passkeyPanel = useRef<HTMLDetailsElement>(null);
  const stepGoalInput = useRef<HTMLInputElement>(null);
  const calorieBurnSettings = useRef<HTMLHeadingElement>(null);
  const connectorGuide = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    if (openNotifications) notifications.current?.scrollIntoView({ block: "start" });
  }, [openNotifications]);
  useEffect(() => {
    if (openGoogle) {
      setAppTab("google");
      googlePanel.current?.scrollIntoView({ block: "start" });
    }
    if (openPhoneSteps) {
      setAppTab("no_wearable");
      googlePanel.current?.scrollIntoView({ block: "start" });
    }
  }, [openGoogle, openPhoneSteps]);
  useEffect(() => {
    if (openStepGoal) {
      setGoalTab("steps");
      stepGoalInput.current?.scrollIntoView({ block: "center" });
    }
  }, [openStepGoal]);
  useEffect(() => {
    if (openCalorieBurn) calorieBurnSettings.current?.scrollIntoView({ block: "start" });
  }, [openCalorieBurn]);
  useEffect(() => {
    if (openConnectorGuide || openInsightCheckIns) connectorGuide.current?.scrollIntoView({ block: "start" });
  }, [openConnectorGuide, openInsightCheckIns]);
  useEffect(() => {
    if (openPasskeys) {
      setAccountTab("passkeys");
      passkeyPanel.current?.scrollIntoView({ block: "start" });
    }
  }, [openPasskeys]);
  const resolvedInitialMode: TrackingMode =
    settings.trackingMode ?? (settings.preferredEnergySource === "google" ? "fitbit" : "manual");
  const [targetCalories, setTargetCalories] = useState(String(settings.targetToday));
  const [effectiveFrom, setEffectiveFrom] = useState(today);
  const [timezone, setTimezone] = useState(settings.timezone);
  const [sleepGoalHours, setSleepGoalHours] = useState(String((settings.sleepGoalMinutes ?? 480) / 60));
  const [sleepGoalFrom, setSleepGoalFrom] = useState(today);
  const [trackingMode, setTrackingMode] = useState<TrackingMode>(resolvedInitialMode);
  const [twoWaySync, setTwoWaySync] = useState(Boolean(settings.googleTwoWaySync));
  const goalMode = calorieGoalMode(settings);
  const [primaryRecoverySource, setPrimaryRecoverySource] = useState(settings.primaryRecoverySource ?? "auto");
  const [primaryWorkoutSource, setPrimaryWorkoutSource] = useState(settings.primaryWorkoutSource ?? "auto");
  const [autoSyncEnabled, setAutoSyncEnabled] = useState(settings.autoSyncEnabled !== false);
  const [stepDayMode, setStepDayMode] = useState<"calendar" | "sleep">(settings.stepDayMode === "sleep" ? "sleep" : "calendar");
  const [mealPhotosEnabled, setMealPhotosEnabled] = useState(Boolean(settings.mealPhotosEnabled));
  const [wearableProfile, setWearableProfile] = useState<WearableProfile>(settings.wearableProfile ?? "full");
  const [phoneStepsEnabled, setPhoneStepsEnabled] = useState(Boolean(settings.phoneStepsEnabled));
  const [goalTab, setGoalTab] = useState<"macros" | "sleep" | "steps" | "tdee" | "profile">(openCalorieBurn ? "tdee" : openStepGoal ? "steps" : "macros");
  const [appTab, setAppTab] = useState<"wearables" | "no_wearable" | "google" | "hevy" | "mfp" | "garmin">(openPhoneSteps ? "no_wearable" : "google");
  const [accountTab, setAccountTab] = useState<"passkeys" | "password">(openPasskeys ? "passkeys" : "passkeys");
  const [selectedLlm, setSelectedLlm] = useState<"chatgpt" | "claude" | "gemini" | "muse">("chatgpt");
  const [owInvite, setOwInvite] = useState<{ code: string; expiresAt: string | null; apiUrl: string | null } | null>(null);
  const [themePref, setThemePref] = useState<ThemePreference>("system");
  const [resolvedDark, setResolvedDark] = useState(false);
  const [snowEnabled, setSnowEnabledState] = useState(true);
  const seasonalEffectsEnabled = snowEnabled || Boolean(holidayControls?.enabled);
  const seasonalEffectsLabel = holidayControls ? "Holiday effects" : "Festive snowfall";

  useEffect(() => {
    const syncAppearance = () => {
      setThemePref(getStoredThemePreference());
      setResolvedDark(getStoredTheme() === "dark");
      setSnowEnabledState(getStoredSnowEnabled());
    };
    syncAppearance();
    const mql = window.matchMedia?.("(prefers-color-scheme: dark)");
    window.addEventListener(APPEARANCE_EVENT, syncAppearance);
    window.addEventListener("storage", syncAppearance);
    mql?.addEventListener("change", syncAppearance);
    return () => {
      window.removeEventListener(APPEARANCE_EVENT, syncAppearance);
      window.removeEventListener("storage", syncAppearance);
      mql?.removeEventListener("change", syncAppearance);
    };
  }, []);

  const [walkingEnabled, setWalkingEnabled] = useState(strainSettings?.walkingEnabled ?? true);
  const [dailyStepGoal, setDailyStepGoal] = useState(String(strainSettings?.dailyStepGoal ?? DEFAULT_DAILY_STEP_GOAL));
  const [walkingStepThreshold, setWalkingStepThreshold] = useState(
    strainSettings?.walkingStepThreshold ? String(strainSettings.walkingStepThreshold) : "",
  );
  const [walkingSensitivity, setWalkingSensitivity] = useState<"low" | "normal" | "high">(
    strainSettings?.walkingSensitivity ?? "normal",
  );
  const [walkingMaxPoints, setWalkingMaxPoints] = useState(
    String(strainSettings?.walkingMaxPoints ?? 5),
  );
  const [maxHrBpm, setMaxHrBpm] = useState(
    strainSettings?.maxHrIsEstimated === false ? String(strainSettings.maxHrBpm) : "",
  );
  const [hrAge, setHrAge] = useState(strainSettings?.age != null ? String(strainSettings.age) : "");
  const [hevyRawText, setHevyRawText] = useState("");

  useEffect(() => {
    const nextMode: TrackingMode =
      settings.trackingMode ?? (settings.preferredEnergySource === "google" ? "fitbit" : "manual");
    setTimezone(settings.timezone);
    setTrackingMode(nextMode);
    setTwoWaySync(Boolean(settings.googleTwoWaySync));
    setPrimaryRecoverySource(settings.primaryRecoverySource ?? "auto");
    setPrimaryWorkoutSource(settings.primaryWorkoutSource ?? "auto");
    setAutoSyncEnabled(settings.autoSyncEnabled !== false);
    setStepDayMode(settings.stepDayMode === "sleep" ? "sleep" : "calendar");
    setMealPhotosEnabled(Boolean(settings.mealPhotosEnabled));
    setWearableProfile(settings.wearableProfile ?? "full");
    setPhoneStepsEnabled(Boolean(settings.phoneStepsEnabled));
    setTargetCalories(String(settings.targetToday));
    setSleepGoalHours(String((settings.sleepGoalMinutes ?? 480) / 60));
  }, [
    settings.timezone,
    settings.sleepGoalMinutes,
    settings.trackingMode,
    settings.preferredEnergySource,
    settings.googleTwoWaySync,
    settings.primaryRecoverySource,
    settings.primaryWorkoutSource,
    settings.autoSyncEnabled,
    settings.stepDayMode,
    settings.mealPhotosEnabled,
    settings.wearableProfile,
    settings.phoneStepsEnabled,
    settings.targetToday,
  ]);

  useEffect(() => {
    if (!strainSettings) return;
    setWalkingEnabled(strainSettings.walkingEnabled);
    setDailyStepGoal(String(strainSettings.dailyStepGoal ?? DEFAULT_DAILY_STEP_GOAL));
    setWalkingStepThreshold(strainSettings.walkingStepThreshold ? String(strainSettings.walkingStepThreshold) : "");
    setWalkingSensitivity(strainSettings.walkingSensitivity);
    setWalkingMaxPoints(String(strainSettings.walkingMaxPoints));
    setMaxHrBpm(strainSettings.maxHrIsEstimated ? "" : String(strainSettings.maxHrBpm));
    setHrAge(strainSettings.age != null ? String(strainSettings.age) : "");
  }, [strainSettings]);

  useEffect(() => {
    if (!openWearables?.owUserId) setOwInvite(null);
  }, [openWearables?.owUserId]);

  const [manualDay, setManualDay] = useState(today);
  const [tdeeMode, setTdeeMode] = useState<TdeeSourceMode>(settings.tdeeMode ?? (resolvedInitialMode === "fitbit" ? "wearable" : "manual"));
  const canUseWearableTdee = wearableProfile !== "none" && (trackingMode === "fitbit" || google.connected || openWearables?.connected);
  const [manualTotal, setManualTotal] = useState(() => String(settings.manualTdees?.find((entry) => entry.effectiveFrom <= today)?.totalKcal ?? ""));
  const [manualActive, setManualActive] = useState("");
  const [manualSteps, setManualSteps] = useState("");
  const [editingTarget, setEditingTarget] = useState<EditingMacroTarget | null>(null);
  const [editingTdeeDay, setEditingTdeeDay] = useState<string | null>(null);
  const timezoneGroups = useMemo(() => buildTimezoneGroups(timezone), [timezone]);
  const deviceTimezone = useMemo(() => {
    try {
      return Intl.DateTimeFormat().resolvedOptions().timeZone || "";
    } catch {
      return "";
    }
  }, []);
  const [importText, setImportText] = useState("");
  const [importFileName, setImportFileName] = useState("");
  const [showDelete, setShowDelete] = useState(false);

  const waistMetric = metrics[0];
  const mcpUrl = configuredMcpUrl || (typeof window !== "undefined" ? `${window.location.origin}/mcp` : "/mcp");

  function submitTarget(e: FormEvent) {
    e.preventDefault();
    const cal = Number(targetCalories);
    if (!Number.isInteger(cal) || cal < 500 || cal > 15000) {
      onMessage("Enter a whole-number target between 500 and 15,000 kcal.");
      return;
    }
    void onNutritionAction({ action: "target", data: { effectiveFrom, calories: cal } }, "Calorie target saved.");
  }

  function submitPreferences(e: FormEvent) {
    e.preventDefault();
    void onNutritionAction(
      {
        action: "preferences",
        data: {
          timezone: timezone.trim(),
          googleTwoWaySync: twoWaySync,
          primaryRecoverySource,
          primaryWorkoutSource,
          autoSyncEnabled,
          stepDayMode,
        },
      },
      "Preferences updated.",
    );
  }

  async function submitTdeeSource(e: FormEvent) {
    e.preventDefault();
    if (tdeeMode === "wearable") {
      if (canUseWearableTdee) await onNutritionAction(
        { action: "tdee-source", data: { mode: "wearable", day: manualDay } },
        "Wearable calorie burn selected.",
      );
      return;
    }

    const optionalNumber = (value: string) => value.trim() ? Number(value) : undefined;
    const totalKcal = Number(manualTotal);
    if (!Number.isFinite(totalKcal) || totalKcal < 500 || totalKcal > 20000) {
      onMessage("Enter a daily calorie burn between 500 and 20,000 kcal.");
      return;
    }
    const ok = await onNutritionAction({
      action: "tdee-source",
      data: {
        mode: "manual",
        day: manualDay,
        totalKcal,
        activeKcal: optionalNumber(manualActive),
        steps: optionalNumber(manualSteps),
        replacesDay: editingTdeeDay ?? undefined,
      },
    }, "Manual calorie burn saved.");
    if (ok) setEditingTdeeDay(null);
  }

  async function handleFileSelect(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 2_000_000) {
      onMessage("Select a JSON or CSV export smaller than 2 MB.");
      return;
    }
    const text = await file.text();
    setImportFileName(file.name);
    setImportText(text);
  }

  async function submitHealthFileImport(e: FormEvent) {
    e.preventDefault();
    if (!importText.trim()) {
      onMessage("Select a Google Health / Takeout / Fitbit file or paste saved JSON/CSV.");
      return;
    }
    const saved = await onNutritionAction(
      { action: "import-health-file", rawText: importText },
      "Saved health data imported.",
    );
    if (saved) { setImportText(""); setImportFileName(""); }
  }

  function submitProfile(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fields = new FormData(e.currentTarget);
    const rawBirthDate = String(fields.get("birthDate") ?? "").trim();
    const rawSex = String(fields.get("biologicalSex") ?? "").trim();
    void onSaveTracker(
      {
        action: "settings",
        data: {
          heightCm: fields.get("height") ? Number(fields.get("height")) : null,
          units: fields.get("units"),
          goals: fields.get("goals"),
          birthDate: rawBirthDate || null,
          biologicalSex: rawSex === "male" || rawSex === "female" ? rawSex : null,
        },
      },
      "Body profile saved.",
    );
  }

  async function downloadAll(format: "json" | "csv") {
    if (format === "json") {
      const res = await fetch("/api/nutrition?export=json");
      if (!res.ok) { onMessage("Could not download your export. Please try again."); return; }
      const full = await res.json();
      triggerDownload(JSON.stringify(full, null, 2), "application/json", "mcplogger-export.json");
      return;
    }
    const csvCell = (cell: unknown) => {
      const value = String(cell ?? "");
      const safe = /^[\s]*[=+\-@]|^[\t\r]/.test(value) ? "'" + value : value;
      return '"' + safe.replaceAll('"', '""') + '"';
    };
    const data = [
      "date,metric,side,value,unit,note",
      ...tracker.readings.map((row: Reading) =>
        [row.date, row.metric, row.side, row.value, row.metric === "weight" ? "kg" : "cm", row.note]
          .map(csvCell)
          .join(","),
      ),
    ].join("\r\n");
    triggerDownload(data, "text/csv", "mcplogger-measurements.csv");
  }

  const missingWriteScopes = google.connected && (!google.canWriteNutrition || !google.canWriteWeights || !google.canReadSleep);

  if (dataSourcesOpen) {
    return <DataSourcesView settings={settings} day={day} pulse={pulse} busy={busy}
      connected={[...(google.connected ? ["google"] : []), ...(openWearables?.providers ?? []), ...(garminPersonalAvailable ? ["garmin_personal"] : []), ...(hevy?.connected || hevy?.workoutCount ? ["hevy"] : [])]}
      onBack={() => setDataSourcesOpen(false)} onSave={(sourceSettings) =>
        onNutritionAction({ action: "preferences", data: { sourceSettings } }, "Data source settings saved.")} />;
  }

  const hasQuickSync = Boolean(
    (google.connected && google.status !== "reconnect_required") ||
    (openWearables?.owUserId && onSyncOpenWearables) ||
    (hevy?.connected && onSyncHevy),
  );
  async function handleQuickSync() {
    const jobs: Promise<unknown>[] = [];
    if (google.connected && google.status !== "reconnect_required") jobs.push(onSyncGoogle(3));
    if (openWearables?.owUserId && onSyncOpenWearables) jobs.push(onSyncOpenWearables(3));
    if (hevy?.connected && onSyncHevy) jobs.push(onSyncHevy());
    await Promise.all(jobs);
  }
  const linkedCount = [
    Boolean(openWearables?.connected),
    Boolean(google.connected),
    Boolean(hevy?.connected),
  ].filter(Boolean).length;

  return (
    <>
      <section className="card" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: ".75rem", flexWrap: "wrap", padding: ".75rem .9rem" }}>
        <div style={{ minWidth: 0 }}>
          <strong style={{ fontSize: ".96rem", overflowWrap: "anywhere" }}>{userName || "Member"}</strong>
          <div style={{ fontSize: ".74rem", color: "var(--muted)" }}>
            {google.connected && openWearables?.connected
              ? "Google Health + Open Wearables"
              : google.connected
                ? "Google Health connected"
                : openWearables?.connected
                  ? `Open Wearables (${openWearables.accountLabel || "Connected"})`
                  : "No wearable connected"}
            {hevy?.connected ? " · Hevy connected" : ""}
          </div>
        </div>
        <div style={{ display: "inline-flex", alignItems: "center", gap: ".4rem", flexWrap: "wrap" }}>
          {hasQuickSync && (
            <button
              type="button"
              className="secondary compact"
              disabled={busy || googleSyncPct != null}
              onClick={() => void handleQuickSync()}
            >
              <RefreshCw size={13} className={googleSyncPct != null ? "spin" : undefined} />
              {googleSyncPct != null ? `${googleSyncPct}%` : "Sync"}
            </button>
          )}
          {onOpenOnboarding && (
            <button type="button" className="secondary compact" onClick={onOpenOnboarding}>
              Setup guide
            </button>
          )}
          {isOwner && <span className="pill teal-soft">Owner</span>}
          <span className="pill accent-soft">Pro</span>
        </div>
      </section>

      <SettingsGroup label="Goals & Profile">
      <SettingsDropdown
        id="strain-walking-settings"
        title="Goals & Profile"
        icon={<Flame size={15} />}
        iconTone="amber"
        defaultOpen={openStepGoal || openCalorieBurn}
        badge={`${settings.targetToday.toLocaleString("en-GB")} kcal · ${Number(sleepGoalHours || 8)}h`}
        badgeClass={goalMode === "bulk" ? "accent-soft" : "teal-soft"}
      >
        <div className="pill-tabs" role="tablist" aria-label="Goal and profile settings">
          <button type="button" role="tab" aria-selected={goalTab === "macros"} onClick={() => setGoalTab("macros")}>
            Calories &amp; Macros
          </button>
          <button type="button" role="tab" aria-selected={goalTab === "tdee"} onClick={() => setGoalTab("tdee")}>
            Calorie burn
          </button>
          <button type="button" role="tab" aria-selected={goalTab === "sleep"} onClick={() => setGoalTab("sleep")}>
            Sleep
          </button>
          <button type="button" role="tab" aria-selected={goalTab === "steps"} onClick={() => setGoalTab("steps")}>
            Steps &amp; HR
          </button>
          <button type="button" role="tab" aria-selected={goalTab === "profile"} onClick={() => setGoalTab("profile")}>
            Body Profile
          </button>
        </div>

        {goalTab === "macros" && (
          <>
            <div className="segments" role="group" aria-label="Calorie goal mode">
              {CALORIE_GOAL_MODES.map((mode) => (
                <button key={mode} type="button" aria-pressed={goalMode === mode} disabled={busy}
                  onClick={() => void onNutritionAction(
                    { action: "preferences", data: { goalMode: mode } },
                    `${CALORIE_GOAL_LABELS[mode]} goal selected.`,
                  )}>
                  {CALORIE_GOAL_LABELS[mode]}
                </button>
              ))}
            </div>
            {goalMode === "maintain" && <p className="search-hint">Within {CALORIE_TOLERANCE_KCAL} kcal of your target counts as on track.</p>}
            <MacroTargetEditor
              initial={settings.macroTargets}
              today={today}
              busy={busy}
              onSave={onNutritionAction}
              editing={editingTarget}
              onCancelEdit={() => setEditingTarget(null)}
            />
            {settings.targets.length > 0 && (
              <div>
                <h3 style={{ fontSize: ".84rem", color: "var(--muted)", marginBottom: ".3rem" }}>Historical targets</h3>
                {settings.targets.map((t) => (
                  <div className="list-item" key={t.id}>
                    <div>
                      <span className="num">From {t.effectiveFrom}</span>
                      <strong className="num" style={{ marginLeft: ".5rem" }}>{t.calories.toLocaleString("en-GB")} kcal</strong>
                    </div>
                    <span style={{ display: "inline-flex", alignItems: "center", gap: ".25rem" }}>
                      <button
                        type="button"
                        className="secondary compact"
                        aria-label={`Edit target from ${t.effectiveFrom}`}
                        disabled={busy}
                        onClick={() =>
                          setEditingTarget({
                            id: t.id,
                            effectiveFrom: t.effectiveFrom,
                            plan: {
                              calories: t.calories,
                              proteinG: t.proteinG ?? settings.macroTargets.proteinG,
                              carbsG: t.carbsG ?? settings.macroTargets.carbsG,
                              fatG: t.fatG ?? settings.macroTargets.fatG,
                              fibreG: t.fibreG ?? settings.macroTargets.fibreG,
                            },
                          })
                        }
                      >
                        <Pencil size={12} aria-hidden="true" /> Edit
                      </button>
                      <button
                        type="button"
                        className="secondary compact"
                        aria-label={`Delete target from ${t.effectiveFrom}`}
                        disabled={busy}
                        onClick={() => {
                          if (editingTarget?.id === t.id) setEditingTarget(null);
                          void onNutritionAction({ action: "delete-target", id: t.id }, "Target removed.");
                        }}
                      >
                        <X size={13} aria-hidden="true" />
                      </button>
                    </span>
                  </div>
                ))}
              </div>
            )}
          </>
        )}

        {goalTab === "sleep" && (
          <>
            <label className="check-row">
              <input type="checkbox" checked={wearableProfile === "full" && canUseWearableTdee}
                disabled={busy || !canUseWearableTdee}
                onChange={(e) => void onNutritionAction(
                  { action: "preferences", data: { wearableProfile: e.target.checked ? "full" : "daytime" } },
                  e.target.checked ? "Sleep and Recovery enabled." : "Daytime tracking selected.",
                )}
              />
              <span>I wear a device to sleep</span>
            </label>
            <p className="search-hint">
              {canUseWearableTdee
                ? "Applies across your connected devices. Turn it off for a daytime summary of Strain and Steps."
                : "Connect a wearable to see Sleep and Recovery."}
            </p>
            <form onSubmit={(event) => {
              event.preventDefault();
              const minutes = Math.round(Number(sleepGoalHours) * 60);
              if (!Number.isFinite(minutes) || minutes < 240 || minutes > 720 || !sleepGoalFrom) {
                onMessage("Enter a sleep goal from 4 to 12 hours and an effective date.");
                return;
              }
              void onNutritionAction({ action: "preferences", data: { sleepGoalMinutes: minutes, sleepGoalEffectiveFrom: sleepGoalFrom } }, "Sleep goal saved.");
            }}>
              <div className="input-grid">
                <label>Sleep goal (hours)<input type="number" min="4" max="12" step="0.25" inputMode="decimal" value={sleepGoalHours} onChange={(event) => setSleepGoalHours(event.target.value)} required /></label>
                <label>Effective from<input type="date" value={sleepGoalFrom} onChange={(event) => setSleepGoalFrom(event.target.value)} required /></label>
              </div>
              <p className="search-hint">Applied from this date forward — earlier history keeps its old goal.</p>
              <Button type="submit" disabled={busy}>Save sleep goal</Button>
            </form>
            {(settings.sleepGoals?.length ?? 0) > 0 && <div>{settings.sleepGoals?.map((goal) => <div className="list-item" key={goal.effectiveFrom}><span>From {goal.effectiveFrom}</span><strong>{Number((goal.goalMinutes / 60).toFixed(2))}h</strong></div>)}</div>}
          </>
        )}

        {goalTab === "steps" && (
          <form
            style={{ display: "grid", gap: ".75rem" }}
            onSubmit={async (e: FormEvent) => {
              e.preventDefault();
              if (!onSaveStrainSettings) return;
              const age = hrAge.trim() ? Number(hrAge) : null;
              await onSaveStrainSettings({
                walkingEnabled,
                dailyStepGoal: Number(dailyStepGoal),
                walkingStepThreshold: Number(walkingStepThreshold),
                walkingSensitivity,
                walkingMaxPoints: walkingMaxPoints.trim() ? Number(walkingMaxPoints) : 5,
                maxHrBpm: maxHrBpm.trim() ? Number(maxHrBpm) : undefined,
                maxHrIsEstimated: !maxHrBpm.trim(),
                age,
              });
            }}
          >
            <label className="check-row" style={{ display: "flex", alignItems: "center", gap: ".5rem" }}>
              <input
                type="checkbox"
                checked={walkingEnabled}
                onChange={(e) => setWalkingEnabled(e.target.checked)}
              />
              <span>Include eligible non-workout walking in Overall Strain</span>
            </label>

            <div className="field-grid">
              <label>
                Daily step goal ({Number(dailyStepGoal || 0).toLocaleString("en-GB")} steps)
                <input
                  type="range"
                  min={0}
                  max={MAX_WALKING_STEPS}
                  step={500}
                  value={dailyStepGoal}
                  onChange={(e) => setDailyStepGoal(e.target.value)}
                />
                <input
                  ref={stepGoalInput}
                  type="number"
                  min={0}
                  max={MAX_WALKING_STEPS}
                  step={1}
                  required
                  value={dailyStepGoal}
                  onChange={(e) => setDailyStepGoal(e.target.value)}
                  aria-label="Daily step goal"
                  aria-describedby="step-goal-help"
                />
              </label>

              <label>
                Walking Strain threshold (optional)
                <input type="number" min={0} max={MAX_WALKING_STEPS} step={1} inputMode="numeric"
                  placeholder="No threshold" value={walkingStepThreshold} disabled={!walkingEnabled}
                  onChange={(e) => setWalkingStepThreshold(e.target.value)} aria-describedby="walking-threshold-help" />
                <small id="walking-threshold-help">Leave blank to count eligible steps from the first step.</small>
              </label>

              <label>
                Walking Sensitivity
                <select
                  value={walkingSensitivity}
                  onChange={(e) => setWalkingSensitivity(e.target.value as "low" | "normal" | "high")}
                >
                  <option value="low">Low</option>
                  <option value="normal">Normal (Default)</option>
                  <option value="high">High</option>
                </select>
              </label>

              <label>
                Max Walking Points Cap (0–15)
                <input
                  type="number"
                  min={0}
                  max={15}
                  step={0.5}
                  value={walkingMaxPoints}
                  onChange={(e) => setWalkingMaxPoints(e.target.value)}
                />
              </label>

              <label>
                Known Max HR (bpm, optional)
                <input
                  type="number"
                  min={120}
                  max={230}
                  placeholder="e.g. 192"
                  value={maxHrBpm}
                  onChange={(e) => setMaxHrBpm(e.target.value)}
                />
              </label>

              <label>
                Age (for HR zone estimate if Max HR unset)
                <input
                  type="number"
                  min={13}
                  max={100}
                  placeholder="e.g. 28"
                  value={hrAge}
                  onChange={(e) => setHrAge(e.target.value)}
                />
              </label>
            </div>

            <ul className="settings-compact-bullets" id="step-goal-help">
              <li>Days within {STEP_GOAL_TOLERANCE_PERCENT}% of your step goal stay green in the Calendar.</li>
              <li>Walking counts toward Strain up to {walkingMaxPoints.trim() || "5"} points. Steps already included in a workout are excluded.</li>
              <li>If Max HR is blank, zones fall back to 220 − age (or 190 bpm).</li>
            </ul>

            <div className="button-row">
              <Button type="submit" disabled={busy || !onSaveStrainSettings}>
                Save strain &amp; walking settings
              </Button>
            </div>
          </form>
        )}

        {goalTab === "tdee" && (
          <>
            <form onSubmit={submitTdeeSource}>
              <h3 ref={calorieBurnSettings} style={{ scrollMarginTop: "4rem" }}>Daily calorie burn (TDEE)</h3>
              <p className="search-hint calorie-burn-hint">Your watch can be a bit generous with calories burned. If the number looks high, you can set your own daily estimate for Energy Balance.</p>
              <div className="segments" role="group" aria-label="Daily calorie burn source">
                <button type="button" disabled={!canUseWearableTdee || busy} aria-pressed={tdeeMode === "wearable"} onClick={() => {
                  setTdeeMode("wearable");
                  setEditingTdeeDay(null);
                  setManualDay(today);
                }}>Use wearable estimate</button>
                <button type="button" disabled={busy} aria-pressed={tdeeMode === "manual"} onClick={() => {
                  setTdeeMode("manual");
                  if (!manualTotal && settings.latestManualTdee != null) setManualTotal(String(settings.latestManualTdee));
                }}>Enter my own estimate</button>
              </div>
              {!canUseWearableTdee && <p className="search-hint">{wearableProfile === "none"
                ? "Phone steps are tracked separately from your daily calorie burn."
                : "Connect a wearable to use its calorie-burn estimate."}</p>}
              <label>Effective from<input type="date" value={manualDay} onChange={(e) => e.target.value && setManualDay(e.target.value)} required /></label>
              {tdeeMode === "manual" && <>
                {editingTdeeDay && (
                  <div className="split-row" style={{ marginBottom: ".45rem", padding: ".35rem .55rem", borderRadius: ".5rem", background: "var(--surface-2, rgba(0,0,0,.04))" }}>
                    <span style={{ fontSize: ".8rem" }}>Editing TDEE from <strong className="num">{editingTdeeDay}</strong></span>
                    <button
                      type="button"
                      className="secondary compact"
                      onClick={() => {
                        setEditingTdeeDay(null);
                        setManualDay(today);
                        setManualTotal("");
                      }}
                    >
                      Cancel
                    </button>
                  </div>
                )}
                <div className="input-grid">
                  <label>Total TDEE (kcal/day)<input type="number" min={500} max={20000} value={manualTotal} onChange={(e) => setManualTotal(e.target.value)} placeholder="e.g. 2400" required /></label>
                </div>
                <AskChatGptTdee />
                <details style={{ margin: ".55rem 0 .75rem" }}>
                  <summary>Optional active burn &amp; steps</summary>
                  <div className="input-grid" style={{ marginTop: ".5rem" }}>
                    <label>Active burn (kcal, optional)<input inputMode="decimal" value={manualActive} onChange={(e) => setManualActive(e.target.value)} placeholder="e.g. 480" /></label>
                    <label>Steps (optional)<input inputMode="numeric" value={manualSteps} onChange={(e) => setManualSteps(e.target.value)} placeholder="e.g. 9200" /></label>
                  </div>
                </details>
              </>}
              <p className="search-hint">Applies from the selected date until your next saved calorie-burn change.</p>
              <Button variant="secondary" disabled={busy || (tdeeMode === "wearable" && !canUseWearableTdee)} type="submit">
                Save calorie burn
              </Button>
            </form>
            {(settings.manualTdees?.length ?? 0) > 0 && (
              <div>
                <h3 style={{ fontSize: ".84rem", color: "var(--muted)", marginBottom: ".3rem" }}>Historical TDEE</h3>
                {settings.manualTdees?.map((t) => (
                  <div className="list-item" key={t.effectiveFrom}>
                    <div>
                      <span className="num">From {t.effectiveFrom}</span>
                      <strong className="num" style={{ marginLeft: ".5rem" }}>{t.totalKcal.toLocaleString("en-GB")} kcal</strong>
                    </div>
                    <span style={{ display: "inline-flex", alignItems: "center", gap: ".25rem" }}>
                      <button
                        type="button"
                        className="secondary compact"
                        aria-label={`Edit TDEE from ${t.effectiveFrom}`}
                        disabled={busy}
                        onClick={() => {
                          setTdeeMode("manual");
                          setManualDay(t.effectiveFrom);
                          setManualTotal(String(t.totalKcal));
                          setEditingTdeeDay(t.effectiveFrom);
                        }}
                      >
                        <Pencil size={12} aria-hidden="true" /> Edit
                      </button>
                      <button
                        type="button"
                        className="secondary compact"
                        aria-label={`Delete TDEE from ${t.effectiveFrom}`}
                        disabled={busy}
                        onClick={() => {
                          if (editingTdeeDay === t.effectiveFrom) setEditingTdeeDay(null);
                          void onNutritionAction({ action: "delete-manual-tdee", day: t.effectiveFrom }, "Manual TDEE removed.");
                        }}
                      >
                        <X size={13} aria-hidden="true" />
                      </button>
                    </span>
                  </div>
                ))}
              </div>
            )}
          </>
        )}

        {goalTab === "profile" && (
          <form onSubmit={submitProfile} method="post">
            <div className="input-grid">
              <label>
                Height (cm)
                <input name="height" type="number" inputMode="decimal" min="1" max="300" step="0.1" defaultValue={tracker.settings.heightCm ?? ""} />
              </label>
              <label>
                Measurement units
                <select name="units" defaultValue={tracker.settings.units}>
                  <option value="metric">Metric (cm, kg)</option>
                  <option value="imperial">Imperial (in, lb)</option>
                </select>
              </label>
              <label>
                Birth date (for Biological Age)
                <input name="birthDate" type="date" max={today} defaultValue={tracker.settings.birthDate ?? ""} />
              </label>
              <label>
                Biological sex (for VO2 &amp; Healthspan)
                <select name="biologicalSex" defaultValue={tracker.settings.biologicalSex ?? ""}>
                  <option value="">Not set</option>
                  <option value="male">Male</option>
                  <option value="female">Female</option>
                </select>
              </label>
            </div>
            <label>
              Goals
              <textarea name="goals" maxLength={2000} rows={2} defaultValue={tracker.settings.goals} />
            </label>
            {tracker.settings.heightCm && (
              <p style={{ fontSize: ".82rem" }}>
                Waist target (½ height) ·{" "}
                <strong className="num">
                  {displayValue(tracker.settings.heightCm / 2, waistMetric, tracker.settings.units).toFixed(1)}{" "}
                  {displayUnit(waistMetric, tracker.settings.units)}
                </strong>
              </p>
            )}
            <Button disabled={busy} type="submit">Save profile</Button>
          </form>
        )}
      </SettingsDropdown>
      </SettingsGroup>

      <SettingsGroup label="Wearables & Data">
      <SettingsDropdown
        id="open-wearables-settings"
        title="Connected Apps & Wearables"
        detailsRef={googlePanel}
        defaultOpen={openGoogle || openPhoneSteps}
        icon={<Watch size={15} />}
        iconTone="accent"
        badge={
          google.status === "reconnect_required"
            ? "Reconnect"
            : linkedCount > 0
              ? `${linkedCount} linked`
              : "Connect"
        }
        badgeClass={
          google.status === "reconnect_required"
            ? "amber-soft"
            : linkedCount > 0
              ? "teal-soft"
              : ""
        }
      >
        <div className="pill-tabs" role="tablist" aria-label="Wearables and connected apps">
          <button type="button" role="tab" aria-selected={appTab === "google"} onClick={() => setAppTab("google")}>
            {google.connected && <span className="tab-dot" aria-hidden="true" />}
            Fitbit (Google)
          </button>
          <button type="button" role="tab" aria-selected={appTab === "wearables"} onClick={() => setAppTab("wearables")}>
            {openWearables?.connected && <span className="tab-dot" aria-hidden="true" />}
            Garmin / Apple / Android
          </button>
          <button type="button" role="tab" aria-selected={appTab === "no_wearable"} onClick={() => setAppTab("no_wearable")}>
            {wearableProfile === "none" && <span className="tab-dot" aria-hidden="true" />}
            No Wearable
          </button>
          <button type="button" role="tab" aria-selected={appTab === "hevy"} onClick={() => setAppTab("hevy")}>
            {hevy?.connected && <span className="tab-dot" aria-hidden="true" />}
            Hevy
          </button>
          <button type="button" role="tab" aria-selected={appTab === "mfp"} onClick={() => setAppTab("mfp")}>
            MyFitnessPal
          </button>
          {isOwner && garminPersonalAvailable && (
            <button type="button" role="tab" aria-selected={appTab === "garmin"} onClick={() => setAppTab("garmin")}>
              Garmin
            </button>
          )}
        </div>

        {appTab === "wearables" && (
          <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: ".65rem", minWidth: 0 }}>
            {!openWearables?.available && (
              <p style={{ fontSize: ".82rem" }}>Wearable sync is unavailable right now.</p>
            )}

            {openWearables?.available && (
              <>
                {openWearables.owUserId && (
                  <div style={{ display: "grid", gap: ".4rem", fontSize: ".82rem", color: "var(--muted)", minWidth: 0 }}>
                    <div>
                      Status: <strong style={{ color: "var(--text)" }}>{openWearables.status ?? "pending"}</strong> · Last sync:{" "}
                      <strong style={{ color: "var(--text)" }}>{fmtRelativeSync(openWearables.lastSync)}</strong>
                    </div>
                    {openWearables.providers.length > 0 && (
                      <div className="button-row">
                        {openWearables.providers.map((p) => (
                          <span key={p} className="pill teal-soft">
                            {formatSourceLabel(p)}
                          </span>
                        ))}
                      </div>
                    )}
                    {openWearables.lastError && (
                      <div style={{ color: "var(--danger-fg)", overflowWrap: "anywhere" }}>
                        Last error: {openWearables.lastError}
                      </div>
                    )}
                  </div>
                )}

                {!openWearables.connected && <OpenWearablesGuide
                  openWearables={openWearables}
                  invite={owInvite}
                  busy={busy}
                  onGenerateInvite={
                    onCreateOpenWearablesInvite
                      ? async (reset?: boolean) => {
                          const invite = await onCreateOpenWearablesInvite(reset);
                          if (invite) setOwInvite(invite);
                        }
                      : undefined
                  }
                  onMessage={onMessage}
                  formatExpiry={fmtRelativeSync}
                />}

                <details className="ow-guide-box">
                  <summary>Set up a Garmin watch</summary>
                  <ul className="settings-compact-bullets" style={{ marginTop: ".4rem" }}>
                    <li>Sync your watch in Garmin Connect first.</li>
                    <li>In Garmin Connect → <strong>More → Settings → Connected Apps</strong>, enable <strong>Apple Health</strong> or <strong>Health Connect</strong>.</li>
                    <li>Complete Apple / Android pairing above, then sync.</li>
                  </ul>
                  <div className="button-row" style={{ marginTop: ".45rem" }}>
                    <a href="https://support.garmin.com/en-GB/?faq=lK5FPB9iPF5PXFkIpFlFPA" target="_blank" rel="noreferrer">Garmin iPhone guide</a>
                    <a href="https://support.garmin.com/en-GB/?faq=JToBEy0jfe6pIygark2Ui5" target="_blank" rel="noreferrer">Garmin Android guide</a>
                  </div>
                </details>

                {openWearables.connected && <p className="search-hint">For your first upload, sync the <strong>last 90 days</strong> in the Open Wearables phone app if that range is available.</p>}
                {openWearables.owUserId && onSyncOpenWearables && (
                  <div className="button-row">
                    <button type="button" className="secondary compact" disabled={busy} onClick={() => void onSyncOpenWearables(3)}>
                      <RefreshCw size={14} /> Sync now (3d)
                    </button>
                    <button type="button" className="secondary compact" disabled={busy} onClick={() => void onSyncOpenWearables(14)}>
                      Pull 14 days
                    </button>
                  </div>
                )}

                {openWearables.owUserId && onDisconnectOpenWearables && (
                  <button
                    type="button"
                    className="danger compact"
                    style={{ justifySelf: "start" }}
                    disabled={busy}
                    onClick={() => void onDisconnectOpenWearables()}
                  >
                    Disconnect Open Wearables
                  </button>
                )}
              </>
            )}

          </div>
        )}

        {appTab === "no_wearable" && (
          <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: ".7rem", minWidth: 0 }}>
            <div style={{ display: "grid", gap: ".35rem", padding: ".65rem .8rem", borderRadius: ".65rem", border: "1px solid var(--border)", background: "var(--surface-soft)" }}>
              <label className="check-row" style={{ margin: 0, fontWeight: 600 }}>
                <input
                  type="checkbox"
                  checked={wearableProfile === "none"}
                  disabled={busy}
                  onChange={(e) => {
                    const isNone = e.target.checked;
                    const nextProfile: WearableProfile = isNone ? "none" : "full";
                    setWearableProfile(nextProfile);
                    if (isNone) {
                      setTrackingMode("manual");
                      setPhoneStepsEnabled(true);
                      void onNutritionAction(
                        { action: "preferences", data: { wearableProfile: "none", trackingMode: "manual", preferredEnergySource: "manual", phoneStepsEnabled: true } },
                        "Switched to No Wearable mode.",
                      );
                    } else {
                      void onNutritionAction(
                        { action: "preferences", data: { wearableProfile: "full", phoneStepsEnabled: false } },
                        "Wearable features re-enabled.",
                      );
                    }
                  }}
                />
                <span>I don&apos;t wear a fitness watch</span>
              </label>
              <ul className="settings-compact-bullets" style={{ margin: 0 }}>
                <li>See phone steps from Apple Health or Health Connect, plus workouts from your connected apps.</li>
                <li>Set your daily calorie burn estimate in <strong>Goals &amp; Profile → Calorie burn</strong>.</li>
              </ul>
            </div>

            {wearableProfile === "none" && (
              <>
                <div style={{ display: "grid", gap: ".45rem" }}>
                  <strong style={{ fontSize: ".84rem" }}>Use phone steps?</strong>
                  <div className="segments" role="group" aria-label="Use phone steps">
                    <button
                      type="button"
                      aria-pressed={!phoneStepsEnabled}
                      disabled={busy}
                      onClick={() => {
                        setPhoneStepsEnabled(false);
                        void onNutritionAction(
                          { action: "preferences", data: { wearableProfile: "none", trackingMode: "manual", phoneStepsEnabled: false } },
                          "Phone steps turned off (food & body mode).",
                        );
                      }}
                    >
                      No (Food &amp; Body only)
                    </button>
                    <button
                      type="button"
                      aria-pressed={phoneStepsEnabled}
                      disabled={busy}
                      onClick={() => {
                        setPhoneStepsEnabled(true);
                        void onNutritionAction(
                          { action: "preferences", data: { wearableProfile: "none", trackingMode: "manual", phoneStepsEnabled: true } },
                          "Phone steps enabled.",
                        );
                      }}
                    >
                      Yes (Track phone steps)
                    </button>
                  </div>
                  <p className="search-hint" style={{ margin: 0 }}>See Daily Steps on Today and walking history in Training.</p>
                </div>

                {phoneStepsEnabled && (
                  <div style={{ display: "grid", gap: ".55rem", padding: ".7rem", borderRadius: ".7rem", border: "1px solid var(--border)", background: "var(--surface-soft)" }}>
                    <div>
                      <strong style={{ fontSize: ".85rem", display: "block" }}>Connect Phone Steps (no watch needed)</strong>
                      <p className="search-hint" style={{ margin: ".15rem 0 0" }}>
                        Links <strong>Apple Health (iPhone)</strong> or <strong>Health Connect (Android)</strong> to sync your pocket step count.
                      </p>
                    </div>
                    {openWearables?.available ? (
                      openWearables.connected ? (
                        <>
                          <div className="pill teal-soft" style={{ justifySelf: "start" }}>
                            Open Wearables connected · {fmtRelativeSync(openWearables.lastSync)}
                          </div>
                          <p className="search-hint" style={{ margin: 0 }}>Allow Steps and sync in Open Wearables on your phone first.</p>
                          {onSyncOpenWearables && <button type="button" className="secondary compact"
                            disabled={busy} style={{ justifySelf: "start" }} onClick={() => void onSyncOpenWearables()}>
                            Sync steps &amp; activity
                          </button>}
                        </>
                      ) : (
                        <OpenWearablesGuide
                          phoneSteps
                          openWearables={openWearables}
                          invite={owInvite}
                          busy={busy}
                          onGenerateInvite={
                            onCreateOpenWearablesInvite
                              ? async (reset?: boolean) => {
                                  const invite = await onCreateOpenWearablesInvite(reset);
                                  if (invite) setOwInvite(invite);
                                }
                              : undefined
                          }
                          onMessage={onMessage}
                          formatExpiry={fmtRelativeSync}
                        />
                      )
                    ) : (
                      <p className="search-hint" style={{ margin: 0 }}>
                        Open Wearables sync is unavailable on this server right now.
                      </p>
                    )}
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {appTab === "google" && (
          <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: ".75rem", minWidth: 0 }}>
            {google.connected && (
              <div style={{ display: "grid", gap: ".45rem", fontSize: ".82rem", color: "var(--muted)" }}>
                <div>
                  {google.accountLabel && (
                    <>
                      Account: <strong style={{ color: "var(--text)" }}>{google.accountLabel}</strong> ·{" "}
                    </>
                  )}
                  Status: <strong style={{ color: "var(--text)" }}>{google.status === "reconnect_required" ? "Reconnect needed" : google.status}</strong> · Last sync:{" "}
                  <strong style={{ color: "var(--text)" }}>{fmtRelativeSync(google.lastSync)}</strong>
                </div>
                <div className="button-row">
                  <span className="pill accent-soft">Read TDEE &amp; Steps</span>
                  <span className={`pill ${google.canReadSleep ? "teal-soft" : "amber-soft"}`}>
                    {google.canReadSleep ? "Read Sleep (Fitbit Air)" : "Sleep read needs reconnect"}
                  </span>
                  <span className={`pill ${google.canReadWeights ? "teal-soft" : ""}`}>
                    {google.canReadWeights ? "Read Weights & Height" : "Weights read off"}
                  </span>
                  <span className={`pill ${google.canWriteWeights ? "teal-soft" : "amber-soft"}`}>
                    {google.canWriteWeights ? "Write Weights" : "Write Weights needs reconnect"}
                  </span>
                  <span className={`pill ${google.canWriteNutrition ? "teal-soft" : "amber-soft"}`}>
                    {google.canWriteNutrition ? "Write Meals" : "Write Meals needs reconnect"}
                  </span>
                </div>
                {google.mealSync && <div aria-live="polite" role="status">
                  <p>Meal sync: {google.mealSync.pending} queued · {google.mealSync.failed} need attention · {google.mealSync.verified ?? 0} verified in Google</p>
                  {google.mealSync.lastVerifiedAt && <p>Last verified: {new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: settings.timezone }).format(new Date(google.mealSync.lastVerifiedAt))}</p>}
                  {google.mealSync.lastError && google.status !== "reconnect_required" && <p style={{ color: "var(--danger-fg)" }}>{google.mealSync.lastError} Use Sync Now to retry.</p>}
                </div>}
                {google.status === "reconnect_required"
                  ? <p role="status">Google sign-in expired or was revoked. Reconnect with the same account to resume sync — your saved history stays intact.</p>
                  : google.lastError && <div style={{ color: "var(--danger-fg)" }}>Last error: {google.lastError}</div>}
              </div>
            )}

            {!google.connected && <GoogleAccessPanel
              google={google}
              connectHref={twoWaySync ? "/api/integrations/google/connect?write=1" : "/api/integrations/google/connect"}
            />}

            {google.connected && (
              <div style={{ display: "grid", gap: ".75rem" }}>
                {google.status !== "reconnect_required" && <div className="button-row">
                  <button
                    type="button"
                    className="secondary compact"
                    disabled={busy || googleSyncPct != null}
                    onClick={() => void onSyncGoogle(3)}
                  >
                    <RefreshCw size={14} className={googleSyncPct != null ? "spin" : undefined} />{" "}
                    {googleSyncPct != null ? (
                      <>
                        Syncing <span className="num">{googleSyncPct}%</span>
                      </>
                    ) : (
                      "Sync last 3 days"
                    )}
                  </button>
                  <button type="button" className="secondary compact" disabled={busy || googleSyncPct != null}
                    onClick={() => void onSyncGoogle(14)}>
                    Pull 14 days
                  </button>
                  <button
                    type="button"
                    className="secondary compact"
                    disabled={busy || googleSyncPct != null}
                    onClick={() => void onSyncGoogle(30)}
                  >
                    Pull 30 days
                  </button>
                  {google.canWriteNutrition && (
                    <>
                      <button type="button" className="secondary compact" disabled={busy} onClick={() => void onPushGoogle(14)}>
                        <TwoWaySyncIcon size={14} /> {busy ? "Working…" : "Sync Now"}
                      </button>
                      <button type="button" className="secondary compact" disabled={busy} onClick={() => void onPushGoogle(0)}>
                        Backfill all meals
                      </button>
                    </>
                  )}
                </div>}

                {google.available && (
                  <div style={{ display: "grid", gap: ".32rem" }}>
                    <GoogleConnectLink
                      href={
                        missingWriteScopes || twoWaySync || google.canWriteNutrition || google.canWriteWeights
                          ? "/api/integrations/google/connect?write=1"
                          : "/api/integrations/google/connect"
                      }
                      className="success-btn wide"
                    >
                      <RefreshCw size={15} />
                      {missingWriteScopes && google.status !== "reconnect_required"
                        ? "Reconnect for sleep & 2-way permissions (keep data)"
                        : "Reconnect Google Health (keep data)"}
                    </GoogleConnectLink>
                    <p className="muted" style={{ fontSize: ".74rem", margin: 0 }}>
                      Refreshes Google sign-in &amp; scopes without deleting history.
                    </p>
                  </div>
                )}

                <div className="danger-zone-box" role="region" aria-label="Remove Google Health connection">
                  <div className="danger-zone-head">
                    <AlertTriangle size={15} aria-hidden="true" />
                    <span>Danger zone</span>
                  </div>
                  <p className="danger-zone-copy">
                    Removes your Google link and deletes all synced Google calories, sleep, vitals, HR samples, and workouts.
                  </p>
                  <button
                    type="button"
                    className="danger wide"
                    style={{ marginTop: 0 }}
                    disabled={busy}
                    onClick={() => void onDisconnectGoogle()}
                  >
                    Remove connection &amp; delete all Google Health data
                  </button>
                </div>
              </div>
            )}


            <form onSubmit={submitHealthFileImport} style={{ borderTop: "1px solid var(--border)", paddingTop: ".85rem" }}>
              <div>
                <h3>Import Saved Export (Google / Takeout / Fitbit)</h3>
                <p className="search-hint">Upload or paste JSON/CSV — synced weights won’t overwrite manual scale entries.</p>
              </div>
              <label className="drop-zone">
                <span style={{ display: "inline-flex", alignItems: "center", gap: ".4rem" }}>
                  <Upload size={15} /> {importFileName ? `Selected: ${importFileName}` : "Choose saved .json or .csv file"}
                </span>
                <input type="file" accept=".json,.csv,application/json,text/csv" onChange={(e) => void handleFileSelect(e)} />
              </label>
              <label>
                Or paste JSON / CSV payload
                <textarea
                  rows={3}
                  value={importText}
                  onChange={(e) => setImportText(e.target.value)}
                  placeholder="Date,Calories Burned,Active Calories,Steps,Weight kg"
                />
              </label>
              <Button variant="secondary" disabled={busy} type="submit">Import saved health data</Button>
            </form>
          </div>
        )}

        {appTab === "hevy" && (
          <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: ".65rem", minWidth: 0 }}>
            <div className="muted" style={{ fontSize: ".82rem" }}>
              {hevy?.accountLabel && (
                <>
                  Account: <strong style={{ color: "var(--text)" }}>{hevy.accountLabel}</strong> ·{" "}
                </>
              )}
              Workouts stored: <strong style={{ color: "var(--text)" }}>{hevy?.workoutCount ?? 0}</strong>
              {hevy?.lastSync && (
                <>
                  {" "}· Last sync: <strong style={{ color: "var(--text)" }}>{fmtRelativeSync(hevy.lastSync)}</strong>
                </>
              )}
              {hevy?.lastError && (
                <div style={{ color: "var(--danger-fg)", marginTop: ".25rem" }}>Last error: {hevy.lastError}</div>
              )}
            </div>

            <div className="button-row">
              {hevy?.oauthAvailable && !hevy.connected && (
                <a className="unlock-btn" href="/api/integrations/hevy/connect">
                  Connect Hevy OAuth
                </a>
              )}
              {hevy?.connected && onSyncHevy && (
                <button type="button" className="secondary compact" disabled={busy} onClick={() => void onSyncHevy()}>
                  <RefreshCw size={14} /> Sync Hevy
                </button>
              )}
              {hevy?.connected && onDisconnectHevy && (
                <button type="button" className="danger compact" disabled={busy} onClick={() => void onDisconnectHevy()}>
                  Disconnect Hevy
                </button>
              )}
            </div>

            <div className="card" style={{ background: "var(--surface-soft)", display: "grid", gap: ".4rem", padding: ".75rem .9rem" }}>
              <strong style={{ fontSize: ".82rem" }}>Use Hevy&apos;s official MCP for AI workout advice</strong>
              <ul className="settings-compact-bullets">
                <li>
                  Connect <strong>Hevy&apos;s own MCP</strong> alongside FitnessTrackr for tailored workout recommendations, full lifting history, and editing routines directly in Hevy.
                </li>
                <li>
                  <a href="https://www.hevyapp.com/hevy-mcp/" target="_blank" rel="noreferrer" style={{ display: "inline-flex", alignItems: "center", gap: ".28rem" }}>
                    Official Hevy MCP setup guide <ExternalLink size={12} />
                  </a>
                </li>
              </ul>
            </div>

            {onImportHevy && (
              <div style={{ display: "grid", gap: ".55rem", borderTop: "1px solid var(--border)", paddingTop: ".75rem" }}>
                <strong style={{ fontSize: ".84rem" }}>Import Hevy CSV or JSON export (works on Hevy Free)</strong>
                <input
                  type="file"
                  accept=".csv,.json,text/csv,application/json"
                  onChange={async (e: ChangeEvent<HTMLInputElement>) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    const text = await file.text();
                    setHevyRawText(text);
                    await onImportHevy(text);
                    e.target.value = "";
                  }}
                />
                <textarea
                  rows={3}
                  placeholder="Or paste Hevy CSV / JSON export here…"
                  value={hevyRawText}
                  onChange={(e) => setHevyRawText(e.target.value)}
                />
                <button
                  type="button"
                  className="secondary compact"
                  disabled={busy || !hevyRawText.trim()}
                  onClick={async () => {
                    const ok = await onImportHevy(hevyRawText);
                    if (ok) setHevyRawText("");
                  }}
                >
                  <Upload size={14} /> Import pasted Hevy data
                </button>
              </div>
            )}
          </div>
        )}

        {appTab === "mfp" && (
          <form onSubmit={async (event) => {
            event.preventDefault();
            const form = event.currentTarget;
            const file = new FormData(form).get("nutritionCsv");
            if (!(file instanceof File) || !file.size || file.size > 500_000) {
              onMessage("Choose a Nutrition CSV file under 500 KB.");
              return;
            }
            try {
              if (await onNutritionAction({ action: "import-myfitnesspal", rawText: await file.text() }, "MyFitnessPal import complete.")) form.reset();
            } catch {
              onMessage("Could not read the Nutrition CSV.");
            }
          }}>
            <ul className="settings-compact-bullets">
              <li>Export <strong>Nutrition CSV</strong> from MyFitnessPal Premium (More/Reports → Export).</li>
              <li>Upload the CSV below — existing logged dates stay untouched.</li>
            </ul>
            <label className="drop-zone">
              <span>Choose Nutrition CSV</span>
              <input type="file" name="nutritionCsv" accept=".csv,text/csv" required />
            </label>
            <div className="button-row">
              <Button variant="secondary" disabled={busy} type="submit">Import meal summaries</Button>
              <a href="https://support.myfitnesspal.com/hc/en-us/articles/360032273352" target="_blank" rel="noreferrer">Export instructions</a>
            </div>
          </form>
        )}

        {appTab === "garmin" && isOwner && garminPersonalAvailable && (
          <div style={{ display: "grid", gap: ".65rem" }}>
            <ul className="settings-compact-bullets">
              <li>Pulls the last 14 days of Garmin workouts, activity, and sleep.</li>
              <li>Connect a wearable to show these metrics and pick your primary watch in Data Sources.</li>
            </ul>
            <div className="button-row">
              <Button variant="secondary" disabled={busy} type="button" onClick={() => void onNutritionAction({ action: "sync-garmin-personal" }, "No Garmin records found in the last 14 days.")}>Sync Garmin Personal</Button>
              <a href="https://developer.garmin.com/gc-developer-program/personal/personal-faq/" target="_blank" rel="noreferrer">Get a Personal API key</a>
            </div>
          </div>
        )}
      </SettingsDropdown>

      <button type="button" className="settings-row-btn" onClick={(event) => { event.currentTarget.closest(".silk-overlay")?.scrollTo({ top: 0 }); setDataSourcesOpen(true); }}>
        <span className="settings-row-lead">
          <span className="settings-row-icon tone-teal" aria-hidden="true"><Layers size={15} /></span>
          <span>Data Sources</span>
        </span>
        <span className="settings-accordion-right">
          <ChevronRight size={16} className="settings-accordion-chevron" aria-hidden="true" />
        </span>
      </button>

      {/* Expenditure Source, Multi-Wearable Priority & Timezone */}
      <SettingsDropdown
        title="Sync, Timezone & Step Window"
        icon={<SlidersHorizontal size={15} />}
        iconTone="teal"
        badge={autoSyncEnabled && canUseWearableTdee ? "Auto-sync on" : undefined}
        badgeClass="teal-soft"
      >
        <form onSubmit={submitPreferences} style={{ display: "grid", gap: ".75rem", minWidth: 0 }}>
          <div className="input-grid">
            <label>
              Timezone <small>(DST-aware)</small>
              <select value={timezone} onChange={(e) => setTimezone(e.target.value)} aria-label="Timezone">
                {timezoneGroups.map((grp) => (
                  <optgroup key={grp.group} label={grp.group}>
                    {grp.zones.map((tz) => (
                      <option key={tz} value={tz}>{tz.replaceAll("_", " ")}</option>
                    ))}
                  </optgroup>
                ))}
              </select>
              {deviceTimezone && deviceTimezone !== timezone && (
                <button
                  type="button"
                  className="secondary compact"
                  style={{ marginTop: ".3rem", justifySelf: "start" }}
                  onClick={() => setTimezone(deviceTimezone)}
                >
                  Use device timezone ({deviceTimezone.replaceAll("_", " ")})
                </button>
              )}
            </label>
            <label>
              Primary Sleep &amp; Recovery watch
              <select value={primaryRecoverySource} onChange={(e) => setPrimaryRecoverySource(e.target.value)}>
                <option value="auto">Auto (Fitbit &gt; Oura &gt; Whoop &gt; Apple &gt; Garmin)</option>
                <option value="google">Fitbit Air / Google Health</option>
                <option value="apple">Apple Watch (Apple Health)</option>
                <option value="garmin">Garmin</option>
                {garminPersonalAvailable && <option value="garmin_personal">Garmin Personal</option>}
                <option value="oura">Oura Ring</option>
                <option value="whoop">WHOOP</option>
                <option value="health_connect">Android Health Connect</option>
                <option value="samsung">Samsung Health</option>
                <option value="polar">Polar</option>
              </select>
            </label>
            <label>
              Primary Workout &amp; HR watch
              <select value={primaryWorkoutSource} onChange={(e) => setPrimaryWorkoutSource(e.target.value)}>
                <option value="auto">Auto (Apple &gt; Garmin &gt; Polar &gt; Fitbit)</option>
                <option value="apple">Apple Watch (Apple Health)</option>
                <option value="garmin">Garmin</option>
                {garminPersonalAvailable && <option value="garmin_personal">Garmin Personal</option>}
                <option value="google">Fitbit Air / Google Health</option>
                <option value="polar">Polar</option>
                <option value="suunto">Suunto</option>
                <option value="whoop">WHOOP</option>
                <option value="strava">Strava</option>
              </select>
            </label>
            <label>
              Step counting window
              <select value={stepDayMode} onChange={(e) => setStepDayMode(e.target.value as "calendar" | "sleep")}>
                <option value="calendar">Day-to-day (midnight reset)</option>
                <option value="sleep">Sleep-to-sleep (4:00 AM fallback if no sleep)</option>
              </select>
            </label>
          </div>
          {stepDayMode === "sleep" && (
            <p className="search-hint" style={{ margin: 0 }}>
              Steps walked after midnight before you fall asleep (or up to 4:00 AM if no sleep recorded) count toward the previous day.
            </p>
          )}
          <label className="check-row">
            <input
              type="checkbox"
              checked={autoSyncEnabled}
              onChange={(e) => setAutoSyncEnabled(e.target.checked)}
            />
            Auto-sync wearables quietly on app open, every 15 min &amp; morning rollover
          </label>
          {google.connected && trackingMode === "fitbit" && (
            <label className="check-row">
              <input
                type="checkbox"
                checked={twoWaySync}
                onChange={(e) => setTwoWaySync(e.target.checked)}
              />
              Auto-push logged meals &amp; weights to Google Health (two-way write)
            </label>
          )}
          <details style={{ minWidth: 0 }}>
            <summary style={{ fontSize: ".82rem", fontWeight: 600, cursor: "pointer" }}>
              Wearing two watches?
            </summary>
            <ul className="settings-compact-bullets" style={{ marginTop: ".4rem" }}>
              <li><strong>Swap watches:</strong> fills in workouts &amp; HR seamlessly.</li>
              <li><strong>Wear both at once:</strong> overlaps dedupe automatically using your Primary Workout watch so steps &amp; strain don’t double-count.</li>
              <li><strong>Sleep:</strong> wear the same sleep watch overnight for a consistent 28-day HRV/RHR baseline.</li>
            </ul>
          </details>
          <Button variant="secondary" disabled={busy} type="submit">Save preferences</Button>
        </form>
      </SettingsDropdown>
      </SettingsGroup>

      <SettingsGroup label="AI & Alerts">
      {/* Meal & Weigh-in Reminders */}
      <SettingsDropdown
        detailsRef={notifications}
        defaultOpen={openNotifications}
        title="Reminders & Streaks"
        icon={<Bell size={15} />}
        iconTone="amber"
        badge="Push"
      >
        <ReminderSettings />
      </SettingsDropdown>

      {/* Private MCP / AI Assistants (LLMs) */}
      <SettingsDropdown
        id="ai-connectors-settings"
        detailsRef={connectorGuide}
        defaultOpen={openConnectorGuide || openInsightCheckIns}
        title="AI Assistants (LLMs)"
        icon={<Sparkles size={15} />}
        iconTone="accent"
        badge={mcpEnabled ? "Enabled" : "Off"}
        badgeClass={mcpEnabled ? "accent-soft" : ""}
      >
        <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: ".65rem", minWidth: 0 }}>
          {mcpEnabled && selectedLlm === "chatgpt" && onSaveInsightPreference && <AiInsightControls
            enabled={aiInsightsEnabled} timezone={settings.timezone} openSchedule={openInsightCheckIns} onSave={onSaveInsightPreference} />}
          <div className="pill-tabs" role="tablist" aria-label="Choose AI assistant">
            <button
              type="button"
              role="tab"
              aria-selected={selectedLlm === "chatgpt"}
              onClick={() => setSelectedLlm("chatgpt")}
            >
              ChatGPT
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={selectedLlm === "claude"}
              onClick={() => setSelectedLlm("claude")}
            >
              Claude
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={selectedLlm === "gemini"}
              onClick={() => setSelectedLlm("gemini")}
            >
              Gemini
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={selectedLlm === "muse"}
              onClick={() => setSelectedLlm("muse")}
            >
              Meta Muse
            </button>
          </div>
          <div className="mono-copy-row">
            <div className="mono-box">{mcpUrl}</div>
            <CopyButton
              text={mcpUrl}
              label="Copy URL"
              onCopied={() => onMessage("MCP URL copied.")}
              onError={() => onMessage("Copy was blocked. Select the MCP URL above and copy it.")}
            />
          </div>
          <div className="button-row">
            <McpRefreshGuideButton />
          </div>
          {selectedLlm === "chatgpt" ? (
            <details open style={{ minWidth: 0 }}>
              <summary>ChatGPT setup steps</summary>
              <ul className="connector-steps" style={{ listStyle: "disc" }}>
                <li>Open <a href="https://chatgpt.com/plugins" target="_blank" rel="noreferrer">ChatGPT Plugins</a> on the web → <strong>+</strong> → <strong>Add custom MCP server</strong>.</li>
                <li>Paste <code>{mcpUrl}</code> and choose <strong>OAuth</strong> (automatic client registration).</li>
                <li>Sign in to FitnessTrackr and approve read/write permissions.</li>
                <li>Enable <strong>FitnessTrackr</strong> in any ChatGPT web or phone chat.</li>
                <li>Test: send a meal photo and ask “Estimate this meal, then log it.”</li>
                <li><a href="/connect" target="_blank" rel="noreferrer">Full connection guide</a> · <a href="https://learn.chatgpt.com/docs/plugins" target="_blank" rel="noreferrer">ChatGPT plugin docs</a></li>
              </ul>
            </details>
          ) : selectedLlm === "claude" ? (
            <details open style={{ minWidth: 0 }}>
              <summary>Claude setup steps</summary>
              <ul className="connector-steps" style={{ listStyle: "disc" }}>
                <li><strong>Web / Desktop / Mobile:</strong> Open <a href="https://claude.ai/settings/connectors" target="_blank" rel="noreferrer">claude.ai/settings/connectors</a> → <strong>Add custom connector</strong>.</li>
                <li>Paste <code>{mcpUrl}</code>, sign in to FitnessTrackr, and approve permissions.</li>
                <li>Turn on <strong>FitnessTrackr</strong> in any Claude web, desktop, or phone chat.</li>
                <li><strong>Claude Code CLI:</strong> Run the command below and finish browser sign-in:</li>
              </ul>
              <div className="prompt-copy-block" style={{ marginTop: ".45rem" }}>
                <pre className="prompt-preview-box">{buildClaudeCliCommand(mcpUrl)}</pre>
                <CopyButton
                  text={buildClaudeCliCommand(mcpUrl)}
                  label="Copy Claude CLI command"
                  onCopied={() => onMessage("Claude CLI command copied.")}
                  onError={() => onMessage("Copy was blocked. Copy the command box above manually.")}
                />
              </div>
              <ul className="connector-steps" style={{ listStyle: "disc" }}>
                <li><a href="/connect" target="_blank" rel="noreferrer">Full connection guide</a></li>
              </ul>
            </details>
          ) : selectedLlm === "gemini" ? (
            <details open style={{ minWidth: 0 }}>
              <summary>Gemini setup steps</summary>
              <ul className="connector-steps" style={{ listStyle: "disc" }}>
                <li><strong>Gemini Web:</strong> Open <a href="https://gemini.google.com" target="_blank" rel="noreferrer">gemini.google.com</a> → <strong>Customise → Connectors → Add a custom app</strong>.</li>
                <li>Paste <code>{mcpUrl}</code> and complete OAuth (personal Google account + Keep Activity on).</li>
                <li><strong>Gemini CLI:</strong> Run the command below, open <code>gemini</code>, and run <code>/mcp auth fitnesstrackr</code>:</li>
              </ul>
              <div className="prompt-copy-block" style={{ marginTop: ".45rem" }}>
                <pre className="prompt-preview-box">{buildGeminiCliCommand(mcpUrl)}</pre>
                <CopyButton
                  text={buildGeminiCliCommand(mcpUrl)}
                  label="Copy Gemini CLI command"
                  onCopied={() => onMessage("Gemini CLI command copied.")}
                  onError={() => onMessage("Copy was blocked. Copy the command box above manually.")}
                />
              </div>
              <ul className="connector-steps" style={{ listStyle: "disc" }}>
                <li><strong>Gemini Enterprise:</strong> Google Cloud Console → <strong>Gemini Enterprise → Data stores → Custom MCP Server</strong> → paste <code>{mcpUrl}</code>.</li>
                <li><a href="/connect" target="_blank" rel="noreferrer">Full connection guide</a></li>
              </ul>
            </details>
          ) : (
            <details open style={{ minWidth: 0 }}>
              <summary>Meta Muse setup steps</summary>
              <ul className="connector-steps" style={{ listStyle: "disc" }}>
                <li><strong>Fastest (Muse chat):</strong> Open <a href="https://ai.meta.com/muse/" target="_blank" rel="noreferrer">Meta Muse</a> and paste the setup prompt below.</li>
                <li><strong>Muse Settings:</strong> Go to <strong>Settings → Connectors → Add custom connector</strong> → paste <code>{mcpUrl}</code> → choose <strong>OAuth</strong>.</li>
                <li>Sign in to FitnessTrackr and approve permissions (<code>fitness:read</code>, <code>fitness:write</code>, <code>offline_access</code>).</li>
                <li>Test: ask “What have I eaten today?” or send a meal photo.</li>
                <li><strong>Public directory (optional):</strong> Submit <code>{mcpUrl}</code> at <a href="https://platform.muse.ai" target="_blank" rel="noreferrer">platform.muse.ai</a>.</li>
                <li><a href="/connect" target="_blank" rel="noreferrer">Full connection guide</a></li>
              </ul>
              <div className="prompt-copy-block" style={{ marginTop: ".45rem" }}>
                <pre className="prompt-preview-box">{buildMuseSetupPrompt(mcpUrl)}</pre>
                <CopyButton
                  text={buildMuseSetupPrompt(mcpUrl)}
                  label="Copy Muse setup prompt"
                  onCopied={() => onMessage("Meta Muse setup prompt copied.")}
                  onError={() => onMessage("Copy was blocked. Copy the prompt box above manually.")}
                />
              </div>
            </details>
          )}
          <div style={{ display: "grid", gap: ".35rem", padding: ".6rem .7rem", borderRadius: ".65rem", border: "1px solid var(--border)", background: "var(--surface-2, rgba(0,0,0,.03))" }}>
            {selectedLlm === "chatgpt" ? (
              <>
                <label className="check-row" style={{ margin: 0, fontWeight: 600 }}>
                  <input
                    type="checkbox"
                    checked={mealPhotosEnabled}
                    disabled={busy}
                    onChange={(e) => {
                      const next = e.target.checked;
                      setMealPhotosEnabled(next);
                      void onNutritionAction(
                        { action: "preferences", data: { mealPhotosEnabled: next } },
                        next ? "Meal plate photos enabled for ChatGPT." : "Meal plate photos turned off.",
                      );
                    }}
                  />
                  <span>Save meal plate photos from ChatGPT</span>
                </label>
                <p className="search-hint" style={{ margin: 0 }}>
                  ChatGPT asks before saving actual food photos — plates, bowls, pots, takeaways &amp; prepared meals (skips nutrition labels &amp; screenshots).
                </p>
              </>
            ) : (
              <div style={{ display: "grid", gap: ".3rem" }}>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: ".4rem", flexWrap: "wrap" }}>
                  <span style={{ fontSize: ".8rem", fontWeight: 600 }}>Save meal plate photos</span>
                  <span className="pill" style={{ fontSize: ".7rem" }}>
                    Feature not available on {selectedLlm === "claude" ? "Claude" : selectedLlm === "gemini" ? "Gemini" : "Meta Muse"} yet (ChatGPT only)
                  </span>
                </div>
                <div aria-hidden="true" style={{ opacity: 0.42, filter: "blur(0.85px)", pointerEvents: "none", userSelect: "none" }}>
                  <label className="check-row" style={{ margin: 0 }}>
                    <input type="checkbox" checked={false} readOnly tabIndex={-1} />
                    <span>Save meal plate photos automatically to Nutrition Gallery</span>
                  </label>
                </div>
              </div>
            )}
          </div>
          <details style={{ minWidth: 0 }}>
            <summary>Meal-logging instructions (optional)</summary>
            <ul className="settings-compact-bullets" style={{ marginTop: ".45rem" }}>
              <li><strong>Where to paste:</strong> {LLM_INSTRUCTION_PLACEMENT[selectedLlm]}</li>
              <li><strong>Why:</strong> Checks your saved foods first, accounts for oils/sauces, and avoids duplicate logs.</li>
            </ul>
            <div className="prompt-copy-block" style={{ marginTop: ".5rem" }}>
              <pre className="prompt-preview-box">{LLM_MCP_INSTRUCTIONS}</pre>
              <CopyButton
                text={LLM_MCP_INSTRUCTIONS}
                label="Copy meal-logging instructions"
                onCopied={() => onMessage("Meal-logging instructions copied.")}
                onError={() => onMessage("Copy was blocked. Copy the box above manually.")}
              />
            </div>
          </details>
          <div className="button-row">
            <button
              type="button"
              className="danger compact"
              disabled={busy}
              onClick={() => {
                if (window.confirm("Revoke all active AI assistant (ChatGPT / Claude / Gemini / Meta Muse / MCP) tokens and consents?")) {
                  void onNutritionAction({ action: "revoke-mcp" }, "All MCP tokens and consents revoked.");
                }
              }}
            >
              Revoke MCP access
            </button>
          </div>
          {audit.length > 0 && (
            <details style={{ minWidth: 0 }}>
              <summary>Recent MCP tool activity ({audit.length})</summary>
              {audit.map((ev) => (
                <div className="list-item" key={ev.id}>
                  <span>
                    <code>{ev.tool}</code>
                    {ev.summary && <small className="row-note">{ev.summary}</small>}
                  </span>
                  <span style={{ fontSize: ".75rem", color: "var(--muted)" }}>{fmtRelativeSync(ev.createdAt)}</span>
                </div>
              ))}
            </details>
          )}
        </div>
      </SettingsDropdown>
      </SettingsGroup>

      <SettingsGroup label="Account & Help">
      <div className="silk-toggle-row" style={{ flexWrap: "wrap" }}>
        <span className="settings-row-lead">
          <span className="settings-row-icon tone-accent" aria-hidden="true">
            {resolvedDark ? <MoonThemeIcon size={15} /> : <SunThemeIcon size={15} />}
          </span>
          <span className="silk-toggle-copy">
            <strong>Appearance</strong>
            <small>
              {themePref === "system"
                ? `Auto (matches device: ${resolvedDark ? "Dark" : "Light"})`
                : themePref === "dark"
                  ? "Always Silk Dark"
                  : "Always Silk Light"}
            </small>
          </span>
        </span>
        <div className="silk-theme-seg" role="radiogroup" aria-label="Appearance mode">
          {([
            ["system", "Auto"],
            ["light", "Light"],
            ["dark", "Dark"],
          ] as const).map(([value, label]) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={themePref === value}
              className={themePref === value ? "is-active" : undefined}
              onClick={() => {
                const prevDark = resolvedDark;
                applyThemePreference(value);
                const nextDark = getStoredTheme() === "dark";
                setThemePref(value);
                setResolvedDark(nextDark);
                if (prevDark !== nextDark) {
                  onMessage("Theme updated. Close and reopen the app or refresh to update the top bar.");
                }
              }}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <SettingsDropdown
        title="Security & Sign-in"
        detailsRef={passkeyPanel}
        defaultOpen={openPasskeys}
        icon={<ShieldCheck size={15} />}
        iconTone="teal"
        badge="Passkeys"
      >
        <div className="pill-tabs" role="tablist" aria-label="Security sections">
          <button type="button" role="tab" aria-selected={accountTab === "passkeys"} onClick={() => setAccountTab("passkeys")}>
            Passkeys
          </button>
          <button type="button" role="tab" aria-selected={accountTab === "password"} onClick={() => setAccountTab("password")}>
            Password
          </button>
        </div>

        {accountTab === "passkeys" && <PasskeysPanel onMessage={onMessage} />}
        {accountTab === "password" && <PasswordSecurityPanel emailResetEnabled={Boolean(emailResetEnabled)} onMessage={onMessage} />}
      </SettingsDropdown>

      {/* Data Export & Account */}
      <SettingsDropdown
        title="Data & Account"
        icon={<Database size={15} />}
        iconTone="rose"
        badge="Export"
      >
        <div className="button-row">
          <button type="button" className="secondary" onClick={() => void downloadAll("json")}>
            <ArrowDownToLine size={17} /> Full Export (JSON)
          </button>
          <button type="button" className="secondary" onClick={() => void downloadAll("csv")}>
            <ArrowDownToLine size={17} /> Measurements (CSV)
          </button>
        </div>
        <button type="button" className="secondary wide" onClick={async () => { await clearBrowserCache(); onMessage("Saved data cleared from this device. Your server records are unchanged."); }}>Clear this device’s cache</button>
        <button
          type="button"
          className="secondary wide"
          onClick={async () => {
            const result = await authClient.signOut({});
            if (result.error) onMessage("Could not sign out.");
            else { await clearBrowserCache(); location.reload(); }
          }}
        >
          Sign out
        </button>
        <button type="button" className="danger wide" onClick={() => setShowDelete(!showDelete)}>
          Delete my account and data
        </button>
        {showDelete && (
          <form
            style={{ marginTop: ".75rem" }}
            onSubmit={(event) => {
              event.preventDefault();
              const confirmation = new FormData(event.currentTarget).get("confirmation");
              void onSaveTracker({ action: "delete-account", confirmation }, "");
            }}
            method="post"
          >
            <label>
              Type DELETE to permanently remove your account and all data.
              <input name="confirmation" required pattern="DELETE" autoComplete="off" />
            </label>
            <Button variant="destructive" disabled={busy} type="submit">
              Confirm deletion
            </Button>
          </form>
        )}
      </SettingsDropdown>

      {/* Methodology & Calculation Guide */}
      <SettingsDropdown
        title="How Scores Work"
        icon={<BookOpen size={15} />}
        badge="Guide"
      >
        <div className="calc-guide-list">
          <div className="calc-guide-item">
            <strong>Readiness</strong>
            <ul className="settings-compact-bullets">
              <li>Needs main sleep, HRV, resting HR, and recent baseline days — missing data stays blank.</li>
              <li>Product estimate only, not a medical measure. Previous sleep keeps its original date.</li>
            </ul>
          </div>
          <div className="calc-guide-item">
            <strong>Body metrics and comparisons</strong>
            <ul className="settings-compact-bullets">
              <li>Open a Body metric to see its source, previous readings and your usual level.</li>
              <li>VO₂ max and body fat use published comparison groups when your profile matches. RHR and HRV also show how your readings compare with your own history.</li>
            </ul>
          </div>
          <div className="calc-guide-item">
            <strong>Daily strain &amp; guidance</strong>
            <ul className="settings-compact-bullets">
              <li>Blends working sets, observed HR load, and non-workout steps into a 0–100 index.</li>
              <li>Walking counts from the first eligible step. Set a threshold under Goals &amp; Profile → Steps &amp; HR if you want one.</li>
              <li>Guidance pauses if readiness isn’t available yet.</li>
            </ul>
          </div>
          <div className="calc-guide-item">
            <strong>Training load &amp; muscle map</strong>
            <ul className="settings-compact-bullets">
              <li>Compares short-term vs 42-day workload; missing days aren’t treated as rest.</li>
              <li>Muscle map tracks exercises you logged — unmapped movements stay blank and don’t measure tissue recovery.</li>
            </ul>
          </div>
          <div className="calc-guide-item">
            <strong>Sleep, debt &amp; schedule</strong>
            <ul className="settings-compact-bullets">
              <li>Uses your dated sleep goal, duration, and awake time in your chosen timezone.</li>
              <li>Missing sleep stages stay hidden; extra sleep targets are planning guides, not medical claims.</li>
            </ul>
          </div>
          <div className="calc-guide-item">
            <strong>Energy bank &amp; HR elevation</strong>
            <ul className="settings-compact-bullets">
              <li>Needs sleep, readiness, and watch HR; wear gaps stay blank.</li>
              <li>HR elevation tracks non-workout/non-sleep beats against your baseline — not psychological stress or illness.</li>
            </ul>
          </div>
          <div className="calc-guide-item">
            <strong>VO₂ max, Biological Age &amp; Habits</strong>
            <ul className="settings-compact-bullets">
              <li>VO₂ max comes from your watch provider; habit links are early associations, not cause-and-effect proof.</li>
              <li>Biological Age, Pace of Ageing, and future readiness predictions stay off pending validation.</li>
            </ul>
          </div>
        </div>
      </SettingsDropdown>

      {isOwner && (
        <a className="settings-support-link" href="/support#google-access">
          <span className="settings-row-lead">
            <span className="settings-row-icon tone-teal" aria-hidden="true"><ShieldCheck size={15} /></span>
            <span>Google Health Access</span>
          </span>
          <span className="settings-accordion-right">
            <ChevronRight size={16} className="settings-accordion-chevron" aria-hidden="true" />
          </span>
        </a>
      )}
      <a className="settings-support-link" href="/support">
        <span className="settings-row-lead">
          <span className="settings-row-icon tone-accent" aria-hidden="true"><Bug size={15} /></span>
          <span>Support &amp; Feedback</span>
        </span>
        <span className="settings-accordion-right">
          <ChevronRight size={16} className="settings-accordion-chevron" aria-hidden="true" />
        </span>
      </a>
      </SettingsGroup>

      <div className="card settings-snow-card">
        <span className="settings-row-lead">
          <span className="settings-row-icon tone-accent" aria-hidden="true">
            <Snowflake size={15} />
          </span>
          <span className="silk-toggle-copy">
            <strong>{seasonalEffectsLabel}</strong>
            {!holidayControls && <small>Subtle winter snow across the app</small>}
          </span>
        </span>
        <button
          type="button"
          role="switch"
          aria-checked={seasonalEffectsEnabled}
          aria-label={seasonalEffectsLabel}
          className="silk-switch"
          onClick={() => {
            const next = !seasonalEffectsEnabled;
            saveSnowEnabled(next);
            setSnowEnabledState(next);
            if (holidayControls && holidayControls.enabled !== next) holidayControls.onToggle();
          }}
        >
          <span className="silk-switch-thumb" aria-hidden="true" />
        </button>
        {holidayControls && <div className="settings-fireworks-preview">
          <button type="button" className="secondary compact" disabled={!holidayControls.enabled}
            onClick={holidayControls.onPreview}>Preview</button>
          <small className="settings-holiday-schedule" aria-label="Holiday schedule in local time">
            <span>Santa hat until <time dateTime="2026-12-31">31 Dec</time></span>
            <span>Fireworks on <time dateTime="2027-01-01">1 Jan</time></span>
          </small>
        </div>}
      </div>
    </>
  );
}

function SettingsGroup({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="settings-group-wrap">
      <div className="settings-group-label">{label}</div>
      <div className="card settings-group">{children}</div>
    </div>
  );
}

function AiInsightControls({ enabled, timezone, openSchedule, onSave }: {
  enabled: boolean;
  timezone: string;
  openSchedule?: boolean;
  onSave: (enabled: boolean) => Promise<void>;
}) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [connected, setConnected] = useState<boolean | null>(null);
  const [frequency, setFrequency] = useState<InsightCheckInFrequency>("daily");
  const [times, setTimes] = useState([{ id: 0, value: "09:00" }]);
  const nextTimeId = useRef(1);
  const timeValues = times.map(({ value }) => value);
  const repeats = frequency !== "once";
  const hasDuplicateTimes = new Set(timeValues).size !== timeValues.length;
  const canCopy = !repeats || (timeValues.every(Boolean) && !hasDuplicateTimes);
  const prompt = buildInsightCheckInPrompt(frequency, timeValues, timezone);

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/mcp-status", { cache: "no-store", signal: controller.signal })
      .then(async (res) => { if (!controller.signal.aborted) setConnected(res.ok && (await res.json()).chatGptInsights === true); })
      .catch(() => { if (!controller.signal.aborted) setConnected(false); });
    return () => controller.abort();
  }, []);

  async function save(next: boolean) {
    setSaving(true);
    setError("");
    try { await onSave(next); }
    catch (error) { setError(error instanceof Error ? error.message : "Couldn’t change AI insights. Try again."); }
    finally { setSaving(false); }
  }

  return <div className="ai-insight-settings">
    <div className="split-row">
      <strong>Insights</strong>
      <button type="button" role="switch" aria-label="Insights" aria-checked={enabled} disabled={saving || (!enabled && connected !== true)}
        className="silk-switch" onClick={() => void save(!enabled)}><span className="silk-switch-thumb" aria-hidden="true" /></button>
    </div>
    <p className="metric-provenance">{connected === false ? "Connect ChatGPT and allow it to save changes to turn on insights." : "Let ChatGPT add short insights where they’re useful. Turning this off clears its saved insights."}</p>
    {error && <p className="metric-provenance" role="alert">{error}</p>}
    {enabled && connected && <details open={openSchedule}>
      <summary>Run or schedule insights</summary>
      <p className="metric-provenance">Copy the prompt and paste it into the ChatGPT chat where you talk about your goals. It asks ChatGPT for insights straight away and sets up any repeats you pick. If you already scheduled insights, paste the prompt into that task’s chat to update it.</p>
      <div className="ai-insight-schedule">
        <label>Repeat <select value={frequency} onChange={(event) => setFrequency(event.target.value as InsightCheckInFrequency)}>
          <option value="once">Just this once</option>
          <option value="daily">Every day</option>
          {insightCheckInDays.map((day) => <option value={day} key={day}>Every {day}</option>)}
        </select></label>
        {repeats && <>
          <span className="metric-provenance">Times in {timezone.replaceAll("_", " ")}</span>
          <div className="ai-insight-times">
            {times.map(({ id, value }, index) => (
              <div className="ai-insight-time" key={id}>
                <input type="time" aria-label={`Insight time ${index + 1}`} value={value} required
                  onChange={(event) => {
                    const updated = event.target.value;
                    setTimes((current) => current.map((time) => time.id === id ? { ...time, value: updated } : time));
                  }} />
                {times.length > 1 && <button type="button" className="secondary compact" aria-label={`Remove time ${index + 1}`}
                  onClick={() => setTimes((current) => current.filter((time) => time.id !== id))}><X size={16} aria-hidden="true" /></button>}
              </div>
            ))}
          </div>
          {hasDuplicateTimes && <p className="metric-provenance" role="status">Choose a different time for each run.</p>}
          <button type="button" className="secondary compact" onClick={() => {
            const id = nextTimeId.current++;
            setTimes((current) => [...current, { id, value: "" }]);
          }}><Plus size={15} aria-hidden="true" /> Add a time</button>
          <p className="metric-provenance">Scheduled connector access depends on your ChatGPT plan. ChatGPT may ask you to approve saves.</p>
        </>}
      </div>
      <CopyButton text={prompt} label="Copy insights prompt" className="primary" disabled={!canCopy}
        onCopied={() => setError("")} onError={() => setError("The prompt couldn’t be copied. Check your clipboard permissions.")} />
    </details>}
  </div>;
}

function SettingsDropdown({
  id,
  detailsRef,
  title,
  subtitle,
  icon,
  iconTone,
  badge,
  badgeClass = "",
  defaultOpen = false,
  children,
}: {
  id?: string;
  detailsRef?: Ref<HTMLDetailsElement>;
  title: string;
  subtitle?: string;
  icon?: ReactNode;
  iconTone?: "accent" | "teal" | "amber" | "rose";
  badge?: string;
  badgeClass?: string;
  defaultOpen?: boolean;
  children: ReactNode;
}) {
  return (
    <details className="card settings-accordion" name="settings-drawer" id={id} ref={detailsRef} open={defaultOpen}>
      <summary className="settings-accordion-summary">
        <div className="settings-row-lead">
          {icon && <span className={`settings-row-icon ${iconTone ? `tone-${iconTone}` : ""}`} aria-hidden="true">{icon}</span>}
          <div className="settings-accordion-title">
            <h2>{title}</h2>
            {subtitle && <p>{subtitle}</p>}
          </div>
        </div>
        <div className="settings-accordion-right">
          {badge && <span className={`pill ${badgeClass}`}>{badge}</span>}
          <ChevronDown size={16} className="settings-accordion-chevron" aria-hidden="true" />
        </div>
      </summary>
      <div className="settings-accordion-body">{children}</div>
    </details>
  );
}

function PasskeysPanel({ onMessage }: { onMessage: (message: string) => void }) {
  const keys = authClient.useListPasskeys();
  const [adding, setAdding] = useState(false);
  const [needsSignIn, setNeedsSignIn] = useState(false);
  const [error, setError] = useState("");

  async function addPasskey() {
    setError("");
    setNeedsSignIn(false);
    if (!window.isSecureContext || !window.PublicKeyCredential) {
      setError("Open FitnessTrackr in Safari or Chrome to add a passkey.");
      return;
    }
    setAdding(true);
    try {
      const result = await authClient.passkey.addPasskey({});
      const code = result?.error && "code" in result.error ? result.error.code : undefined;
      if (code === "SESSION_NOT_FRESH" || code === "SESSION_REQUIRED" || result?.error?.status === 401) {
        setNeedsSignIn(true);
      } else if (code === "ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED" || code === "PREVIOUSLY_REGISTERED") {
        setError("This passkey is already saved.");
      } else if (code === "CHALLENGE_NOT_FOUND" || code === "ERROR_CEREMONY_ABORTED") {
        setError("Passkey setup ended. Tap Add passkey to start again.");
      } else if (code === "ERROR_INVALID_RP_ID" || code === "ERROR_INVALID_DOMAIN") {
        setError("Open FitnessTrackr in Safari or Chrome at the address you use to sign in.");
      } else if (result?.error || !result?.data) {
        setError("Could not add the passkey. Try again or open FitnessTrackr in Safari or Chrome.");
      } else {
        onMessage("Passkey added.");
      }
    } catch {
      setError("Could not reach FitnessTrackr. Try again.");
    } finally {
      setAdding(false);
    }
  }

  return (
    <div style={{ display: "grid", gap: ".65rem" }}>
      {keys.isPending && <p>Loading passkeys…</p>}
      {keys.error && <p>Could not load passkeys.</p>}
      {keys.data?.map((key) => (
        <div className="list-item" key={key.id}>
          <span>{key.name || "Passkey"}</span>
          <button
            type="button"
            className="secondary compact"
            onClick={async () => {
              if (!window.confirm("Remove this passkey?")) return;
              const result = await authClient.passkey.deletePasskey({ id: key.id });
              onMessage(result.error ? "Could not remove passkey." : "Passkey removed.");
            }}
          >
            Remove
          </button>
        </div>
      ))}
      {needsSignIn ? (
        <div role="status">
          <p>Sign in again to confirm it’s you before adding a passkey.</p>
          <a className="unlock-btn" href="/sign-in?for=passkey">Sign in again</a>
        </div>
      ) : (
        <button type="button" className="secondary wide" disabled={adding} onClick={() => void addPasskey()}>
          <Fingerprint size={18} /> {adding ? "Adding passkey…" : "Add passkey"}
        </button>
      )}
      {error && <p className="form-error" role="alert">{error}</p>}
    </div>
  );
}

function PasswordSecurityPanel({
  emailResetEnabled,
  onMessage,
}: {
  emailResetEnabled: boolean;
  onMessage: (message: string) => void;
}) {
  const session = authClient.useSession();
  const userEmail = (session.data as unknown as { user?: { email?: string | null } } | null)?.user?.email ?? null;
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);

  async function handleChangePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const currentPassword = String(form.get("currentPassword") ?? "");
    const newPassword = String(form.get("newPassword") ?? "");
    const confirmPassword = String(form.get("confirmPassword") ?? "");
    const revokeOtherSessions = form.get("revokeOtherSessions") === "on";

    if (newPassword.length < 8) {
      setStatus("New password must be at least 8 characters.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setStatus("New passwords do not match.");
      return;
    }

    setBusy(true);
    setStatus("");
    try {
      const result = await authClient.changePassword({
        currentPassword,
        newPassword,
        revokeOtherSessions,
      });
      if (result.error) {
        setStatus(result.error.message || "Could not update password. Check your current password.");
        return;
      }
      formElement.reset();
      setStatus("Password updated.");
      onMessage("Password updated.");
    } catch {
      setStatus("Could not reach FitnessTrackr.");
    } finally {
      setBusy(false);
    }
  }

  async function handleSendResetEmail() {
    if (!userEmail) return;
    setBusy(true);
    setStatus("");
    try {
      const result = await authClient.requestPasswordReset({
        email: userEmail,
        redirectTo: `${window.location.origin}/reset-password`,
      });
      if (result.error) {
        setStatus(result.error.message || "Could not send a password reset email.");
        return;
      }
      setStatus("Password reset link sent to your email.");
      onMessage("Password reset link sent to your email.");
    } catch {
      setStatus("Could not reach FitnessTrackr.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div style={{ display: "grid", gap: ".65rem" }}>
      <form onSubmit={handleChangePassword} method="post">
        <label>
          Current password
          <input type="password" name="currentPassword" autoComplete="current-password" required />
        </label>
        <label>
          New password
          <input type="password" name="newPassword" autoComplete="new-password" minLength={8} required />
        </label>
        <label>
          Confirm new password
          <input type="password" name="confirmPassword" autoComplete="new-password" minLength={8} required />
        </label>
        <label className="checkbox-row">
          <input type="checkbox" name="revokeOtherSessions" defaultChecked />
          <span>Sign out other devices</span>
        </label>
        <Button disabled={busy} type="submit">Update password</Button>
      </form>
      {emailResetEnabled && userEmail && (
        <div>
          <p className="search-hint">Signed in with a passkey or forgot your current password?</p>
          <button
            type="button"
            className="secondary wide"
            disabled={busy}
            onClick={() => void handleSendResetEmail()}
          >
            Email me a password reset link
          </button>
        </div>
      )}
      {status && <p role="status">{status}</p>}
    </div>
  );
}

function triggerDownload(content: string, mime: string, filename: string) {
  const url = URL.createObjectURL(new Blob([content], { type: mime }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
