"use client";

import { GoogleAccessPanel } from "./google-access-panel";
import { useEffect, useMemo, useRef, useState, type ChangeEvent } from "react";
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Dumbbell,
  ExternalLink,
  Sparkles,
  Upload,
  X,
} from "lucide-react";
import { CopyButton } from "../components/copy-button";
import { GoogleConnectLink } from "../components/google-connect-link";
import {
  AppleHealthIcon,
  ChatGptBrandIcon,
  ClaudeBrandIcon,
  FitbitBrandIcon,
  GarminBrandIcon,
  GeminiBrandIcon,
  ManualTdeeIcon,
  MetaMuseBrandIcon,
} from "../components/icons";
import {
  ACTIVITY_LEVELS,
  buildChatGptTdeePrompt,
  buildClaudeCliCommand,
  buildGeminiCliCommand,
  buildMuseSetupPrompt,
  estimateMifflinTdee,
  LLM_INSTRUCTION_PLACEMENT,
  LLM_MCP_INSTRUCTIONS,
} from "../lib/onboarding";
import { formatSourceLabel, linkedWearableProviders } from "../lib/source-priority";
import { isValidTimezone, type TdeeSourceMode, type TrackingMode } from "../lib/nutrition-model";
import { CALORIE_GOAL_LABELS, CALORIE_GOAL_MODES, calorieGoalMode, type CalorieGoalMode } from "../lib/calorie-goal";
import { OpenWearablesGuide } from "./open-wearables-guide";
import { MAX_WALKING_STEPS } from "../lib/strain-engine";
import type {
  GoogleIntegrationStatus,
  HevyIntegrationStatus,
  NutritionSettings,
  OpenWearablesIntegrationStatus,
  TrackerSnapshot,
} from "./types";

interface OnboardingWizardProps {
  open: boolean;
  userName?: string | null;
  today: string;
  tracker: TrackerSnapshot;
  settings: NutritionSettings;
  walkingStepThreshold: number;
  google: GoogleIntegrationStatus;
  openWearables?: OpenWearablesIntegrationStatus;
  hevy?: HevyIntegrationStatus;
  mcpEnabled: boolean;
  mcpUrl?: string;
  busy: boolean;
  initialStep?: number;
  onClose: () => void;
  onSaveTracker: (action: object, successMessage: string) => Promise<boolean | void>;
  onNutritionAction: (action: object, successMessage: string) => Promise<boolean>;
  onSaveWalkingThreshold: (steps: number) => Promise<boolean>;
  onImportHevy?: (rawText: string) => Promise<boolean>;
  onCreateOpenWearablesInvite?: (reset?: boolean) => Promise<{ code: string; expiresAt: string | null; apiUrl: string | null } | null>;
  onMessage: (msg: string) => void;
}

const TOTAL_STEPS = 5;
const assistants = [
  { id: "chatgpt", label: "ChatGPT", Icon: ChatGptBrandIcon },
  { id: "claude", label: "Claude", Icon: ClaudeBrandIcon },
  { id: "gemini", label: "Gemini", Icon: GeminiBrandIcon },
  { id: "muse", label: "Meta Muse", Icon: MetaMuseBrandIcon },
] as const;

function targetFromTdee(tdee: number, goal: CalorieGoalMode) {
  if (goal === "bulk") return Math.round(tdee + 250);
  if (goal === "cut") return Math.max(1200, Math.round(tdee - 400));
  return Math.round(tdee);
}

function detectBrowserTimezone(fallback: string): string {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return tz && tz.includes("/") ? tz : fallback;
  } catch {
    return fallback;
  }
}

export function OnboardingWizard({
  open,
  userName,
  today,
  tracker,
  settings,
  walkingStepThreshold,
  google,
  openWearables,
  hevy,
  mcpEnabled,
  mcpUrl: configuredMcpUrl,
  busy,
  initialStep = 1,
  onClose,
  onSaveTracker,
  onNutritionAction,
  onSaveWalkingThreshold,
  onImportHevy,
  onCreateOpenWearablesInvite,
  onMessage,
}: OnboardingWizardProps) {
  const [step, setStep] = useState(1);
  const [saving, setSaving] = useState(false);

  // Step 1: Wearable tracking
  const linked = linkedWearableProviders(openWearables);
  const defaultSource = settings.wearableProfile === "none" ? "manual" : google.connected ? "fitbit"
    : linked.apple ? "apple"
    : linked.other.length ? "other_wearable"
    : settings.trackingMode === "fitbit" ? "fitbit" : "manual";
  const [sourceChoice, setSourceChoice] = useState<"apple" | "fitbit" | "other_wearable" | "manual">(defaultSource);
  const trackingMode: TrackingMode = sourceChoice === "manual" ? "manual" : "fitbit";
  const [wearsToSleep, setWearsToSleep] = useState(settings.wearableProfile !== "daytime");
  const defaultPhoneSteps = settings.wearableProfile !== "none" || Boolean(settings.phoneStepsEnabled);
  const [wantsPhoneSteps, setWantsPhoneSteps] = useState(defaultPhoneSteps);
  const [owInvite, setOwInvite] = useState<{ code: string; expiresAt: string | null; apiUrl: string | null } | null>(null);
  const [burnChoice, setBurnChoice] = useState<TdeeSourceMode | "skip">("skip");
  const savedManualTdee = settings.manualTdees?.find((entry) => entry.effectiveFrom <= today)?.totalKcal;
  const [manualTdee, setManualTdee] = useState(savedManualTdee != null ? String(savedManualTdee) : "");
  const canUseWearableTdee = sourceChoice !== "manual" && (google.connected || linked.apple || linked.other.length > 0);
  const [estWeight, setEstWeight] = useState("");
  const [estHeight, setEstHeight] = useState(
    tracker.settings.heightCm != null ? String(tracker.settings.heightCm) : "",
  );
  const [estAge, setEstAge] = useState("");
  const [estSex, setEstSex] = useState<"" | "male" | "female" | "other">(
    tracker.settings.biologicalSex === "female" || tracker.settings.biologicalSex === "male"
      ? tracker.settings.biologicalSex
      : "",
  );
  const [estActivityId, setEstActivityId] = useState("");
  const [selectedLlm, setSelectedLlm] = useState<(typeof assistants)[number]["id"]>("chatgpt");
  const [walkingThreshold, setWalkingThreshold] = useState<string | null>(walkingStepThreshold ? String(walkingStepThreshold) : null);

  // Step 2: Calorie burn, goal and profile
  const [goalMode, setGoalMode] = useState(calorieGoalMode(settings));
  const [targetCalories, setTargetCalories] = useState(String(settings.targetToday || 2200));
  const [sleepGoalHours, setSleepGoalHours] = useState(
    String((settings.sleepGoalMinutes ?? 480) / 60),
  );
  const [timezone, setTimezone] = useState(() =>
    settings.targets.length === 0 && !settings.onboardingCompletedAt
      ? detectBrowserTimezone(settings.timezone)
      : settings.timezone,
  );
  const [heightCm, setHeightCm] = useState(
    tracker.settings.heightCm != null ? String(tracker.settings.heightCm) : "",
  );
  const [birthDate, setBirthDate] = useState(tracker.settings.birthDate ?? "");
  const [biologicalSex, setBiologicalSex] = useState(tracker.settings.biologicalSex ?? "");
  const [units, setUnits] = useState<"metric" | "imperial">(
    tracker.settings.units === "imperial" ? "imperial" : "metric",
  );

  const safeInitialStep = Math.min(TOTAL_STEPS, Math.max(1, initialStep));
  const wasOpenRef = useRef(false);

  useEffect(() => {
    const opened = open && !wasOpenRef.current;
    wasOpenRef.current = open;
    if (!opened) return;
    setStep(safeInitialStep);
    setSourceChoice(defaultSource);
    setGoalMode(calorieGoalMode(settings));
    setWearsToSleep(settings.wearableProfile !== "daytime");
    setWantsPhoneSteps(defaultPhoneSteps);
    setWalkingThreshold(walkingStepThreshold ? String(walkingStepThreshold) : null);
    setTargetCalories(String(settings.targetToday || 2200));
    setSleepGoalHours(String((settings.sleepGoalMinutes ?? 480) / 60));
    setTimezone(
      settings.targets.length === 0 && !settings.onboardingCompletedAt
        ? detectBrowserTimezone(settings.timezone)
        : settings.timezone,
    );
    setHeightCm(tracker.settings.heightCm != null ? String(tracker.settings.heightCm) : "");
    setBurnChoice("skip");
    setManualTdee(savedManualTdee != null ? String(savedManualTdee) : "");
    setEstWeight("");
    setOwInvite(null);
    setBirthDate(tracker.settings.birthDate ?? "");
    setBiologicalSex(tracker.settings.biologicalSex ?? "");
    setUnits(tracker.settings.units === "imperial" ? "imperial" : "metric");
  }, [open, safeInitialStep, defaultSource, savedManualTdee, settings.bulkMode, settings.goalMode, settings.wearableProfile, defaultPhoneSteps, settings.targetToday, settings.sleepGoalMinutes, settings.timezone, settings.targets.length, settings.onboardingCompletedAt, tracker.settings.heightCm, tracker.settings.birthDate, tracker.settings.biologicalSex, tracker.settings.units, walkingStepThreshold]);

  useEffect(() => {
    if (open) setStep(safeInitialStep);
  }, [open, safeInitialStep]);

  const selectedActivity = useMemo(
    () => ACTIVITY_LEVELS.find((a) => a.id === estActivityId),
    [estActivityId],
  );

  const tdeeEstimate = useMemo(() => {
    if (!estSex || !selectedActivity) return null;
    const w = Number(estWeight);
    const h = Number(estHeight || heightCm);
    const age = Number(estAge);
    return estimateMifflinTdee({
      weightKg: w,
      heightCm: h,
      ageYears: age,
      sex: estSex,
      activityMultiplier: selectedActivity.multiplier,
    });
  }, [estWeight, estHeight, heightCm, estAge, estSex, selectedActivity]);

  const chatGptTdeePrompt = useMemo(
    () =>
      buildChatGptTdeePrompt({
        weightKg: estWeight,
        heightCm: estHeight || heightCm,
        ageYears: estAge,
        sex: estSex,
        activityLabel: selectedActivity ? `${selectedActivity.label} (${selectedActivity.detail})` : undefined,
        goal: goalMode,
      }),
    [estWeight, estHeight, heightCm, estAge, estSex, selectedActivity, goalMode],
  );

  const mcpUrl = configuredMcpUrl || (typeof window !== "undefined" ? `${window.location.origin}/mcp` : "/mcp");
  const parsedManualTdee = Number(manualTdee.replace(",", "."));
  const hasValidManualTdee = burnChoice === "manual" && Number.isFinite(parsedManualTdee) && parsedManualTdee >= 800 && parsedManualTdee <= 10000;

  if (!open) return null;

  async function handleSkipSetup() {
    setSaving(true);
    try {
      await onNutritionAction(
        { action: "preferences", data: { onboardingCompleted: true } },
        "Setup skipped — reopen anytime in Settings.",
      );
      onClose();
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveStep2AndContinue() {
    const cal = Math.round(Number(targetCalories));
    if (!Number.isInteger(cal) || cal < 500 || cal > 15000) {
      onMessage("Enter a daily calorie target between 500 and 15,000 kcal.");
      return;
    }
    const sleepMins = Math.round(Number(sleepGoalHours.replace(",", ".")) * 60);
    if (!Number.isFinite(sleepMins) || sleepMins < 240 || sleepMins > 720) {
      onMessage("Enter a sleep goal between 4 and 12 hours.");
      return;
    }

    if (burnChoice === "manual" && !hasValidManualTdee) {
      onMessage("Enter a daily calorie burn between 800 and 10,000 kcal or choose Skip for now.");
      return;
    }

    const parsedHeight = heightCm.trim() ? Number(heightCm.replace(",", ".")) : null;
    if (parsedHeight != null && (!Number.isFinite(parsedHeight) || parsedHeight < 50 || parsedHeight > 280)) {
      onMessage("Enter a valid height in cm or leave it blank.");
      return;
    }

    const trimmedBirthDate = birthDate.trim();
    if (trimmedBirthDate && (!/^\d{4}-\d{2}-\d{2}$/.test(trimmedBirthDate) || trimmedBirthDate > today)) {
      onMessage("Enter a valid birth date or leave it blank.");
      return;
    }

    const resolvedTimezone = timezone.trim() || settings.timezone;
    if (!isValidTimezone(resolvedTimezone)) {
      onMessage("Enter a valid IANA timezone (e.g. Europe/London).");
      return;
    }

    setSaving(true);
    try {
      const resolvedWearableProfile = sourceChoice === "manual" ? "none" : (wearsToSleep ? "full" : "daytime");
      const prefOk = await onNutritionAction(
        {
          action: "preferences",
          data: {
            timezone: resolvedTimezone,
            trackingMode,
            preferredEnergySource: trackingMode === "fitbit" ? "google" : "manual",
            wearableProfile: resolvedWearableProfile,
            phoneStepsEnabled: sourceChoice === "manual" && wantsPhoneSteps,
            goalMode,
            sleepGoalMinutes: sleepMins,
            sleepGoalEffectiveFrom: today,
          },
        },
        "Tracking preferences saved.",
      );
      if (!prefOk) return;

      const targetOk = await onNutritionAction(
        { action: "target", data: { effectiveFrom: today, calories: cal } },
        "Calorie target saved.",
      );
      if (!targetOk) return;

      if (hasValidManualTdee || (burnChoice === "wearable" && canUseWearableTdee)) {
        const energyOk = await onNutritionAction(
          {
            action: "tdee-source",
            data: hasValidManualTdee
              ? { mode: "manual", day: today, totalKcal: Math.round(parsedManualTdee) }
              : { mode: "wearable", day: today },
          },
          "Daily calorie burn saved.",
        );
        if (!energyOk) return;
      }

      if (parsedHeight != null || trimmedBirthDate || biologicalSex || units !== tracker.settings.units) {
        const profileOk = await onSaveTracker(
          {
            action: "settings",
            data: {
              heightCm: parsedHeight,
              units,
              goals: tracker.settings.goals,
              birthDate: trimmedBirthDate || null,
              biologicalSex:
                biologicalSex === "male" || biologicalSex === "female" ? biologicalSex : null,
            },
          },
          "Body profile saved.",
        );
        if (profileOk === false) return;
      }

      setStep(3);
    } finally {
      setSaving(false);
    }
  }

  async function handleFinishOnboarding() {
    const threshold = walkingThreshold === null ? 0 : Number(walkingThreshold);
    if (walkingThreshold !== null && (!Number.isInteger(threshold) || threshold < 1 || threshold > MAX_WALKING_STEPS)) {
      onMessage("Enter a walking threshold from 1 to 25,000 steps.");
      return;
    }
    setSaving(true);
    try {
      if (threshold !== walkingStepThreshold && !(await onSaveWalkingThreshold(threshold))) return;
      const ok = await onNutritionAction(
        { action: "preferences", data: { onboardingCompleted: true } },
        "Welcome to FitnessTrackr — you're all set!",
      );
      if (ok) onClose();
    } finally {
      setSaving(false);
    }
  }

  async function handleHevyFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !onImportHevy) return;
    const text = await file.text();
    await onImportHevy(text);
  }

  return (
    <div className="silk-overlay" role="dialog" aria-modal="true" aria-label="FitnessTrackr Setup Walkthrough">
      <div className="silk-overlay-inner onboarding-sheet">
        {/* Top Bar */}
        <div className="split-row" style={{ alignItems: "center", gap: ".5rem" }}>
          <span className="pill accent-soft num">Step {step} of {TOTAL_STEPS}</span>
          <strong style={{ fontSize: ".95rem", flex: 1, textAlign: "center" }}>
            {userName ? `Welcome, ${userName.split(" ")[0]}` : "Account Setup"}
          </strong>
          <button
            type="button"
            className="secondary compact"
            disabled={busy || saving}
            onClick={() => void handleSkipSetup()}
          >
            <X size={14} /> Skip setup
          </button>
        </div>

        <div className="onboarding-progress-track" aria-hidden="true">
          <div
            className="onboarding-progress-fill"
            style={{ width: `${Math.round((step / TOTAL_STEPS) * 100)}%` }}
          />
        </div>

        {/* STEP 1: Watch */}
        {step === 1 && (
          <section className="card" style={{ display: "grid", gap: ".85rem" }}>
            <div>
              <h2>1. Connect your watch</h2>
              <p style={{ fontSize: ".82rem", marginTop: ".2rem" }}>
                Pick what you wear, or track manually.
              </p>
            </div>

            <div className="onboarding-choice-grid">
              <button
                type="button"
                className={`onboarding-choice${sourceChoice === "apple" ? " is-active" : ""}`}
                onClick={() => setSourceChoice("apple")}
              >
                <div className="onboarding-choice-row">
                  <span className="onboarding-choice-title">
                    <span className="device-logo-tile" aria-hidden="true">
                      <AppleHealthIcon size={21} />
                    </span>
                    Apple Watch / Health
                  </span>
                  {linked.apple && <span className="pill teal-soft">Connected</span>}
                </div>
                <p>Sleep, HRV, workouts &amp; steps</p>
              </button>

              <button
                type="button"
                className={`onboarding-choice${sourceChoice === "fitbit" ? " is-active" : ""}`}
                onClick={() => setSourceChoice("fitbit")}
              >
                <div className="onboarding-choice-row">
                  <span className="onboarding-choice-title">
                    <span className="device-logo-tile" aria-hidden="true">
                      <FitbitBrandIcon size={21} />
                    </span>
                    Fitbit / Google Health
                  </span>
                  {google.connected && <span className="pill teal-soft">Connected</span>}
                </div>
                <p>TDEE, sleep, vitals &amp; meal sync</p>
              </button>

              <button
                type="button"
                className={`onboarding-choice${sourceChoice === "other_wearable" ? " is-active" : ""}`}
                onClick={() => setSourceChoice("other_wearable")}
              >
                <div className="onboarding-choice-row">
                  <span className="onboarding-choice-title">
                    <span className="device-logo-tile" aria-hidden="true">
                      <GarminBrandIcon size={21} />
                    </span>
                    Garmin, Oura &amp; Android
                  </span>
                  {linked.other.length > 0 && (
                    <span className="pill teal-soft" aria-label={linked.other.map(formatSourceLabel).join(", ") + " connected"}>
                      {linked.other.length === 1 ? formatSourceLabel(linked.other[0]) + " connected" : `${linked.other.length} connected`}
                    </span>
                  )}
                </div>
                <p>Health Connect, Whoop &amp; Strava</p>
              </button>

              <button
                type="button"
                className={`onboarding-choice${sourceChoice === "manual" ? " is-active" : ""}`}
                onClick={() => setSourceChoice("manual")}
              >
                <div className="onboarding-choice-row">
                  <span className="onboarding-choice-title">
                    <span className="device-logo-tile" aria-hidden="true">
                      <ManualTdeeIcon size={21} />
                    </span>
                    No watch
                  </span>
                  {sourceChoice === "manual" && <span className="pill accent-soft">Selected</span>}
                </div>
                <p>Log meals, workouts &amp; body measurements</p>
              </button>
            </div>

            <p className="ow-detail">Choose a source to follow its setup guide. You can connect Google Health and Open Wearables to the same account; choosing a guide does not disconnect your other sources.</p>

            {sourceChoice === "fitbit" && (
              <div className="card" style={{ background: "var(--surface-soft)", display: "grid", gap: ".6rem" }}>
                <div style={{ display: "flex", alignItems: "center", gap: ".55rem" }}>
                  <span className="device-logo-tile" aria-hidden="true">
                    <FitbitBrandIcon size={21} />
                  </span>
                  <div style={{ minWidth: 0 }}>
                    <strong style={{ fontSize: ".88rem", display: "block" }}>Fitbit / Google Health</strong>
                    <span style={{ fontSize: ".76rem", color: "var(--muted)" }}>
                      One-tap Google sign-in syncs TDEE, sleep, HRV &amp; workouts.
                    </span>
                  </div>
                </div>
                {google.connected ? (
                  google.status === "reconnect_required"
                    ? <GoogleConnectLink href={`/api/integrations/google/connect?returnTo=onboarding-1${google.canWriteNutrition || google.canWriteWeights ? "&write=1" : ""}`}
                        className="unlock-btn">Reconnect Google Health</GoogleConnectLink>
                    : <div className="pill teal-soft" style={{ justifySelf: "start" }}>
                        <CheckCircle2 size={14} /> Connected{google.accountLabel ? ` · ${google.accountLabel}` : ""}
                      </div>
                ) : <GoogleAccessPanel google={google} connectHref="/api/integrations/google/connect?returnTo=onboarding-1" />}
              </div>
            )}

            {(sourceChoice === "apple" || sourceChoice === "other_wearable") && (
              <div className="card" style={{ background: "var(--surface-soft)", display: "grid", gap: ".6rem", minWidth: 0 }}>
                {openWearables?.connected && (sourceChoice === "apple" ? linked.apple : linked.other.length > 0) && (
                  <p className="ow-detail" role="status">
                    {sourceChoice === "apple" ? "Apple Health is connected." : `Connected through Open Wearables: ${linked.other.map(formatSourceLabel).join(", ")}.`}
                  </p>
                )}
                {openWearables?.connected && (sourceChoice === "apple" ? !linked.apple : linked.other.length === 0) && (
                  <p className="ow-detail" role="status">Add {sourceChoice === "apple" ? "Apple Health" : "a device"} from your existing Open Wearables setup. Your pairing code is already in use.</p>
                )}
                <OpenWearablesGuide
                  openWearables={openWearables}
                  invite={owInvite}
                  busy={saving || busy}

                  initialPlatform={sourceChoice === "apple" ? "apple" : "cloud"}
                  hideSourcePicker={sourceChoice === "apple"}
                  onGenerateInvite={
                    onCreateOpenWearablesInvite
                      ? async (reset?: boolean) => {
                          const invite = await onCreateOpenWearablesInvite(reset);
                          if (invite) setOwInvite(invite);
                        }
                      : undefined
                  }
                  onMessage={onMessage}
                />
                {!openWearables?.available && (
                  <p style={{ fontSize: ".77rem", margin: 0 }}>
                    Live sync isn’t configured on this host yet. You can continue manually for now.
                  </p>
                )}
              </div>
            )}

            {sourceChoice !== "manual" && (
              <div className="card" style={{ background: "var(--surface-soft)", display: "grid", gap: ".45rem" }}>
                <strong style={{ fontSize: ".85rem" }}>Do you wear any of your devices to sleep?</strong>
                <div className="segments" role="group" aria-label="Wear watch while sleeping">
                  <button type="button" aria-pressed={wearsToSleep} onClick={() => setWearsToSleep(true)}>
                    Yes (Sleep &amp; Recovery)
                  </button>
                  <button type="button" aria-pressed={!wearsToSleep} onClick={() => setWearsToSleep(false)}>
                    No (Daytime only)
                  </button>
                </div>
                <ul className="settings-compact-bullets" style={{ margin: 0 }}>
                  <li><strong>Yes:</strong> Show Sleep and Recovery from your connected sources.</li>
                  <li><strong>No:</strong> Show Strain and Steps for daytime tracking.</li>
                </ul>
              </div>
            )}

            {sourceChoice === "manual" && (
              <div style={{ display: "grid", gap: ".8rem" }}>
                <div className="card" style={{ background: "var(--surface-soft)", display: "grid", gap: ".5rem" }}>
                  <strong style={{ fontSize: ".85rem" }}>Track daily steps from your phone?</strong>
                  <div className="segments" role="group" aria-label="Track daily steps from your phone">
                    <button type="button" aria-pressed={!wantsPhoneSteps} onClick={() => setWantsPhoneSteps(false)}>
                      No (Food &amp; Body only)
                    </button>
                    <button type="button" aria-pressed={wantsPhoneSteps} onClick={() => setWantsPhoneSteps(true)}>
                      Yes (Use phone steps)
                    </button>
                  </div>
                  <ul className="settings-compact-bullets" style={{ margin: 0 }}>
                    <li><strong>No:</strong> Simple <strong>Food, Macros, Weight &amp; Energy Balance</strong> with zero watch clutter (Hevy workouts still work if connected).</li>
                    <li><strong>Yes:</strong> Syncs your pocket steps from <strong>iPhone or Android</strong> (no watch needed) so Home shows a <strong>Daily Steps</strong> ring.</li>
                  </ul>
                  {wantsPhoneSteps && openWearables?.available && !openWearables.connected && (
                    <div style={{ marginTop: ".3rem" }}>
                      <OpenWearablesGuide
                        openWearables={openWearables}
                        invite={owInvite}
                        busy={saving || busy}
                        phoneSteps
                        onGenerateInvite={
                          onCreateOpenWearablesInvite
                            ? async (reset?: boolean) => {
                                const invite = await onCreateOpenWearablesInvite(reset);
                                if (invite) setOwInvite(invite);
                              }
                            : undefined
                        }
                        onMessage={onMessage}
                      />
                    </div>
                  )}
                </div>

              </div>
            )}

            <div className="split-row" style={{ justifyContent: "flex-end" }}>
              <button type="button" onClick={() => setStep(2)}>
                Next: Calorie burn &amp; goals <ChevronRight size={16} />
              </button>
            </div>
          </section>
        )}

        {/* STEP 2: Calorie burn and goals */}
        {step === 2 && (
          <section className="card" style={{ display: "grid", gap: ".9rem" }}>
            <div>
              <h2>2. Calorie burn &amp; goals</h2>
            </div>

            <div className="card" style={{ background: "var(--surface-soft)", display: "grid", gap: ".55rem" }}>
              <strong>Daily calorie burn (TDEE)</strong>
              <ul className="settings-compact-bullets" style={{ margin: 0 }}>
                <li><strong>Wearable estimate</strong> updates daily from Fitbit or a compatible watch. Watches can overestimate calorie burn.</li>
                <li><strong>Manual estimate</strong> uses the same number each day for Energy Balance. Sleep, steps and workouts still sync.</li>
                <li><strong>Skip for now</strong> keeps the current default. Change it later in Settings → Goals &amp; Profile → Calorie burn.</li>
              </ul>
              <div className="segments" role="group" aria-label="Daily calorie burn source">
                <button type="button" disabled={!canUseWearableTdee} aria-pressed={burnChoice === "wearable"}
                  onClick={() => setBurnChoice("wearable")}>
                  Use wearable estimate
                </button>
                <button type="button" aria-pressed={burnChoice === "manual"} onClick={() => setBurnChoice("manual")}>
                  Enter my own
                </button>
                <button type="button" aria-pressed={burnChoice === "skip"} onClick={() => setBurnChoice("skip")}>
                  Skip for now
                </button>
              </div>
              {!canUseWearableTdee && <p className="metric-provenance">Connect a wearable in Step 1 to use its estimate.</p>}
              {burnChoice === "manual" && (
                <div style={{ display: "grid", gap: ".65rem" }}>
                  <label>
                    My daily calorie burn (kcal/day)
                    <input
                      inputMode="numeric"
                      value={manualTdee}
                      onChange={(e) => setManualTdee(e.target.value)}
                      placeholder="e.g. 2450"
                    />
                  </label>

                  <p className="search-hint">Use the calculator or paste the prompt into your AI assistant. Enter the maintenance estimate here.</p>
                  <div className="button-row">
                    <CopyButton text={chatGptTdeePrompt} label="Copy AI prompt"
                      onError={() => onMessage("Could not copy the prompt. You can still use the calculator.")} />
                    <a href="https://tdeecalculator.net/" target="_blank" rel="noreferrer" className="download-link-btn secondary">
                      Open TDEE calculator <ExternalLink size={14} aria-hidden="true" />
                    </a>
                  </div>
                  <details className="card" style={{ background: "var(--surface-soft)", padding: ".85rem" }}>
                    <summary style={{ fontWeight: 650, fontSize: ".86rem", cursor: "pointer" }}>
                      Use the built-in calculator
                    </summary>
                    <div style={{ display: "grid", gap: ".65rem", marginTop: ".65rem" }}>
                      <div className="input-grid" style={{ gridTemplateColumns: "repeat(2, minmax(0, 1fr))" }}>
                        <label>
                          Sex
                          <select value={estSex} onChange={(e) => setEstSex(e.target.value as typeof estSex)}>
                            <option value="">Select</option>
                            <option value="male">Male</option>
                            <option value="female">Female</option>
                            <option value="other">Other / Neutral</option>
                          </select>
                        </label>
                        <label>
                          Age (years)
                          <input
                            type="number"
                            inputMode="numeric"
                            min={13}
                            max={100}
                            value={estAge}
                            onChange={(e) => setEstAge(e.target.value)}
                            placeholder="e.g. 25"
                          />
                        </label>
                        <label>
                          Height (cm)
                          <input
                            type="number"
                            inputMode="decimal"
                            min={100}
                            max={250}
                            value={estHeight}
                            onChange={(e) => {
                              setEstHeight(e.target.value);
                              setHeightCm(e.target.value);
                            }}
                            placeholder="e.g. 175"
                          />
                        </label>
                        <label>
                          Weight (kg)
                          <input
                            type="number"
                            inputMode="decimal"
                            min={25}
                            max={350}
                            value={estWeight}
                            onChange={(e) => setEstWeight(e.target.value)}
                            placeholder="e.g. 74"
                          />
                        </label>
                      </div>
                      <label>
                        Activity Level
                        <select value={estActivityId} onChange={(e) => setEstActivityId(e.target.value)}>
                          <option value="">Select</option>
                          {ACTIVITY_LEVELS.map((lvl) => (
                            <option key={lvl.id} value={lvl.id}>
                              {lvl.label} ({lvl.detail})
                            </option>
                          ))}
                        </select>
                      </label>
                      {tdeeEstimate ? (
                        <div className="split-row" style={{ gap: ".5rem", flexWrap: "wrap" }}>
                          <span style={{ fontSize: ".8rem" }}>
                            Est. BMR <strong className="num">{tdeeEstimate.bmr}</strong> · Maintenance{" "}
                            <strong className="num">{tdeeEstimate.tdee} kcal/day</strong>
                          </span>
                          <button
                            type="button"
                            className="compact"
                            onClick={() => {
                              setManualTdee(String(tdeeEstimate.tdee));
                              setTargetCalories(String(targetFromTdee(tdeeEstimate.tdee, goalMode)));
                              onMessage(`Applied ${tdeeEstimate.tdee} kcal maintenance TDEE.`);
                            }}
                          >
                            Use ~{tdeeEstimate.tdee} kcal
                          </button>
                        </div>
                      ) : (
                        <p style={{ fontSize: ".76rem" }}>Complete the calculator to preview your maintenance TDEE.</p>
                      )}
                    </div>
                  </details>

                </div>
              )}
            </div>

            <div>
              <h3>Calorie goal</h3>
              <p className="metric-provenance">Your target is how much you plan to eat. Your TDEE is how much you burn.</p>
            </div>
            <div className="segments" role="group" aria-label="Calorie goal mode">
              {CALORIE_GOAL_MODES.map((mode) => (
                <button
                  key={mode}
                  type="button"
                  aria-pressed={goalMode === mode}
                  onClick={() => {
                    setGoalMode(mode);
                    if (hasValidManualTdee) setTargetCalories(String(targetFromTdee(parsedManualTdee, mode)));
                  }}
                >
                  {CALORIE_GOAL_LABELS[mode]}
                </button>
              ))}
            </div>

            {hasValidManualTdee && (
              <div style={{ display: "grid", gap: ".35rem" }}>
                <div className="button-row">
                  <button type="button" className="secondary compact"
                    onClick={() => setTargetCalories(String(targetFromTdee(parsedManualTdee, goalMode)))}>
                    Use suggested target · {targetFromTdee(parsedManualTdee, goalMode).toLocaleString("en-GB")} kcal
                  </button>
                </div>
              </div>
            )}

            <div className="input-grid" style={{ gridTemplateColumns: "repeat(2, minmax(0, 1fr))" }}>
              <label>
                Daily Calorie Target (kcal)
                <input
                  type="number"
                  inputMode="numeric"
                  min={500}
                  max={15000}
                  value={targetCalories}
                  onChange={(e) => setTargetCalories(e.target.value)}
                  required
                />
              </label>
              <label>
                Sleep Goal (hours)
                <input
                  type="number"
                  inputMode="decimal"
                  min={4}
                  max={12}
                  step="0.25"
                  value={sleepGoalHours}
                  onChange={(e) => setSleepGoalHours(e.target.value)}
                  required
                />
              </label>
            </div>

            <details>
              <summary>Optional profile &amp; preferences</summary>
              <div className="input-grid" style={{ marginTop: ".55rem", gridTemplateColumns: "repeat(2, minmax(0, 1fr))" }}>
                <label>
                  Height (cm, optional)
                  <input
                    type="number"
                    inputMode="decimal"
                    min={50}
                    max={280}
                    step="0.1"
                    value={heightCm}
                    onChange={(e) => setHeightCm(e.target.value)}
                    placeholder="e.g. 175"
                  />
                </label>
                <label>
                  Birth Date (optional)
                  <input type="date" max={today} value={birthDate} onChange={(e) => setBirthDate(e.target.value)} />
                </label>
                <label>
                  Biological Sex (optional)
                  <select value={biologicalSex} onChange={(e) => setBiologicalSex(e.target.value)}>
                    <option value="">Prefer not to say</option>
                    <option value="male">Male</option>
                    <option value="female">Female</option>
                  </select>
                </label>
                <label>
                  Units
                  <select value={units} onChange={(e) => setUnits(e.target.value as "metric" | "imperial")}>
                    <option value="metric">Metric (kg, cm)</option>
                    <option value="imperial">Imperial (lb, in)</option>
                  </select>
                </label>
                <label>
                  Timezone (IANA)
                  <input value={timezone} onChange={(e) => setTimezone(e.target.value)} placeholder="Europe/London" />
                </label>
              </div>
            </details>

            <div className="split-row" style={{ gap: ".5rem" }}>
              <button type="button" className="secondary" disabled={saving || busy} onClick={() => setStep(1)}>
                <ChevronLeft size={16} /> Back
              </button>
              <button type="button" disabled={saving || busy} onClick={() => void handleSaveStep2AndContinue()}>
                {saving ? "Saving…" : "Save & Continue"} <ChevronRight size={16} />
              </button>
            </div>
          </section>
        )}

        {/* STEP 3: Hevy Strength Integration */}
        {step === 3 && (
          <section className="card" style={{ display: "grid", gap: ".9rem" }}>
            <div style={{ display: "flex", alignItems: "center", gap: ".5rem" }}>
              <Dumbbell size={19} />
              <h2>3. Strength training</h2>
            </div>
            <p style={{ fontSize: ".83rem" }}>
              <strong>Hevy is a workout log for sets, reps and weights.</strong> Connect it to see which muscles you trained and track your lifting over time.
            </p>

            {hevy?.connected ? (
              <div className="pill teal-soft" style={{ justifySelf: "start" }}>
                <CheckCircle2 size={14} /> Connected{hevy.accountLabel ? ` · ${hevy.accountLabel}` : ""} ({hevy.workoutCount} workouts)
              </div>
            ) : (
              <div style={{ display: "grid", gap: ".65rem" }}>
                {(hevy?.workoutCount ?? 0) > 0 && (
                  <div className="pill" style={{ justifySelf: "start" }}>
                    {hevy!.workoutCount} workouts stored · Connect Hevy to sync new sessions
                  </div>
                )}
                <a href="https://apps.apple.com/us/app/hevy-workout-tracker-gym-log/id1458862350"
                  target="_blank" rel="noreferrer" className="download-link-btn">
                  Get Hevy on the App Store <ExternalLink size={14} aria-hidden="true" />
                </a>
                {hevy?.oauthAvailable && (
                  <a className="unlock-btn" href="/api/integrations/hevy/connect?returnTo=onboarding-3">
                    Connect Hevy Account
                  </a>
                )}
                {onImportHevy && (
                  <details className="card" style={{ background: "var(--surface-soft)" }}>
                    <summary>Import workouts from Hevy Free</summary>
                    <p style={{ fontSize: ".77rem" }}>
                      In Hevy: <strong>Profile → Settings → Export Data</strong>, then select the file below.
                    </p>
                    <label className="drop-zone">
                      <span style={{ display: "inline-flex", alignItems: "center", gap: ".4rem", fontSize: ".82rem" }}>
                        <Upload size={15} /> Choose Hevy .csv or .json file
                      </span>
                      <input type="file" accept=".csv,.json,text/csv,application/json" onChange={(e) => void handleHevyFile(e)} />
                    </label>
                  </details>
                )}
              </div>
            )}

            <details className="card" style={{ background: "var(--surface-soft)" }}>
              <summary>Optional AI workout tools</summary>
              <ul className="settings-compact-bullets">
                <li>
                  Connect <strong>Hevy&apos;s own MCP</strong> in ChatGPT or Claude for workout recommendations, full lifting history, and editing routines directly in Hevy.
                </li>
                <li>
                  <a href="https://www.hevyapp.com/hevy-mcp/" target="_blank" rel="noreferrer" style={{ display: "inline-flex", alignItems: "center", gap: ".28rem" }}>
                    View Hevy&apos;s official MCP setup guide <ExternalLink size={12} />
                  </a>
                </li>
              </ul>
            </details>

            <div className="split-row" style={{ gap: ".5rem" }}>
              <button type="button" className="secondary" onClick={() => setStep(2)}>
                <ChevronLeft size={16} /> Back
              </button>
              <button type="button" onClick={() => setStep(4)}>
                {hevy?.connected ? "Continue" : "Skip Hevy"} <ChevronRight size={16} />
              </button>
            </div>
          </section>
        )}

        {/* STEP 4: AI Assistant (LLMs · MCP) Connector */}
        {step === 4 && (
          <section className="card" style={{ display: "grid", gap: ".9rem" }}>
            <div style={{ display: "flex", alignItems: "center", gap: ".5rem" }}>
              <Sparkles size={19} />
              <h2>4. Connect an AI assistant</h2>
            </div>
            <ul className="connector-steps" style={{ listStyle: "disc", marginBlock: 0 }}>
              <li>Log meals from food photos and ask about sleep, calories, and workouts.</li>
              <li>Choose your assistant below to see its setup guide.{!mcpEnabled && " Your host has disabled AI connections."}</li>
            </ul>

            <div className="onboarding-assistant-options" role="group" aria-label="Choose your AI assistant">
              {assistants.map(({ id, label, Icon }) => (
                <button key={id} type="button" aria-pressed={selectedLlm === id} onClick={() => setSelectedLlm(id)}>
                  <Icon size={19} aria-hidden="true" />
                  <span>{label}</span>
                </button>
              ))}
            </div>

            <div style={{ display: "grid", gap: ".45rem", minWidth: 0 }}>
              <span style={{ fontSize: ".78rem", fontWeight: 620 }}>Your Private MCP Server URL</span>
              <div className="mono-copy-row">
                <div className="mono-box">{mcpUrl}</div>
                <CopyButton
                  text={mcpUrl}
                  label="Copy"
                  copiedLabel="Copied ✓"
                  onCopied={() => onMessage("MCP URL copied.")}
                  onError={() => onMessage("Copy blocked — select the URL above.")}
                />
              </div>
            </div>

            {selectedLlm === "chatgpt" ? (
              <ul className="connector-steps" style={{ listStyle: "disc" }}>
                <li>Open <a href="https://chatgpt.com/plugins" target="_blank" rel="noreferrer">ChatGPT Plugins</a> on the web → <strong>+</strong> → <strong>Add custom MCP server</strong>.</li>
                <li>Paste <code>{mcpUrl}</code> and choose <strong>OAuth</strong>.</li>
                <li>Sign in to FitnessTrackr and approve permissions.</li>
                <li>Enable <strong>FitnessTrackr</strong> in any web or mobile chat.</li>
              </ul>
            ) : selectedLlm === "claude" ? (
              <div style={{ display: "grid", gap: ".55rem", minWidth: 0 }}>
                <ul className="connector-steps" style={{ listStyle: "disc" }}>
                  <li><strong>Web / Desktop / Mobile:</strong> Open <a href="https://claude.ai/settings/connectors" target="_blank" rel="noreferrer">claude.ai/settings/connectors</a> → <strong>Add custom connector</strong>.</li>
                  <li>Paste <code>{mcpUrl}</code>, sign in to FitnessTrackr, and approve permissions.</li>
                  <li><strong>Claude Code CLI:</strong> Run the command below and finish browser sign-in:</li>
                </ul>
                <div className="prompt-copy-block">
                  <pre className="prompt-preview-box">{buildClaudeCliCommand(mcpUrl)}</pre>
                  <CopyButton
                    text={buildClaudeCliCommand(mcpUrl)}
                    label="Copy Claude CLI Command"
                    copiedLabel="Copied ✓"
                    onCopied={() => onMessage("Claude CLI command copied.")}
                    onError={() => onMessage("Copy blocked — select the command above.")}
                  />
                </div>
              </div>
            ) : selectedLlm === "gemini" ? (
              <div style={{ display: "grid", gap: ".55rem", minWidth: 0 }}>
                <ul className="connector-steps" style={{ listStyle: "disc" }}>
                  <li><strong>Gemini Web:</strong> Open <a href="https://gemini.google.com" target="_blank" rel="noreferrer">gemini.google.com</a> → <strong>Customise → Connectors → Add a custom app</strong>.</li>
                  <li>Paste <code>{mcpUrl}</code> and sign in with OAuth (personal Google account + Keep Activity on).</li>
                  <li><strong>Gemini CLI:</strong> Run the command below, open <code>gemini</code>, then run <code>/mcp auth fitnesstrackr</code>:</li>
                </ul>
                <div className="prompt-copy-block">
                  <pre className="prompt-preview-box">{buildGeminiCliCommand(mcpUrl)}</pre>
                  <CopyButton
                    text={buildGeminiCliCommand(mcpUrl)}
                    label="Copy Gemini CLI Command"
                    copiedLabel="Copied ✓"
                    onCopied={() => onMessage("Gemini CLI command copied.")}
                    onError={() => onMessage("Copy blocked — select the command above.")}
                  />
                </div>
              </div>
            ) : (
              <div style={{ display: "grid", gap: ".55rem", minWidth: 0 }}>
                <ul className="connector-steps" style={{ listStyle: "disc" }}>
                  <li><strong>Fastest (Muse chat):</strong> Open <a href="https://ai.meta.com/muse/" target="_blank" rel="noreferrer">Meta Muse</a> and paste the prompt below.</li>
                  <li><strong>Muse Settings:</strong> Go to <strong>Settings → Connectors → Add custom connector</strong> → paste <code>{mcpUrl}</code> → choose <strong>OAuth</strong>.</li>
                  <li>Sign in to FitnessTrackr and approve permissions.</li>
                </ul>
                <div className="prompt-copy-block">
                  <pre className="prompt-preview-box">{buildMuseSetupPrompt(mcpUrl)}</pre>
                  <CopyButton
                    text={buildMuseSetupPrompt(mcpUrl)}
                    label="Copy Muse Setup Prompt"
                    copiedLabel="Copied ✓"
                    onCopied={() => onMessage("Meta Muse setup prompt copied.")}
                    onError={() => onMessage("Copy blocked — select the prompt above.")}
                  />
                </div>
              </div>
            )}

            <details style={{ minWidth: 0 }}>
              <summary style={{ fontSize: ".83rem", fontWeight: 600, cursor: "pointer" }}>
                Meal-logging instructions (optional)
              </summary>
              <ul className="settings-compact-bullets" style={{ marginTop: ".45rem" }}>
                <li><strong>Where to paste:</strong> {LLM_INSTRUCTION_PLACEMENT[selectedLlm]}</li>
                <li><strong>Why:</strong> Checks your saved foods first, accounts for oils/sauces, and prevents duplicate logs.</li>
              </ul>
              <div className="prompt-copy-block" style={{ marginTop: ".5rem" }}>
                <pre className="prompt-preview-box">{LLM_MCP_INSTRUCTIONS}</pre>
                <CopyButton
                  text={LLM_MCP_INSTRUCTIONS}
                  label="Copy Meal-Logging Instructions"
                  copiedLabel="Copied ✓"
                  onCopied={() => onMessage("Meal-logging instructions copied.")}
                  onError={() => onMessage("Copy blocked — see Settings → AI Assistants.")}
                />
              </div>
            </details>

            <a href="/connect" target="_blank" rel="noreferrer" style={{ fontSize: ".8rem" }}>
              Open full AI assistant connection guide ↗
            </a>

            <div className="split-row" style={{ gap: ".5rem" }}>
              <button type="button" className="secondary" onClick={() => setStep(3)}>
                <ChevronLeft size={16} /> Back
              </button>
              <button type="button" onClick={() => setStep(5)}>
                Continue <ChevronRight size={16} />
              </button>
            </div>
          </section>
        )}

        {/* STEP 5: Ready Summary */}
        {step === 5 && (
          <section className="card" style={{ display: "grid", gap: ".9rem" }}>
            <div style={{ display: "flex", alignItems: "center", gap: ".5rem" }}>
              <CheckCircle2 size={20} style={{ color: "var(--teal)" }} />
              <h2>5. Finish setup</h2>
            </div>

            <fieldset className="onboarding-walking-choice">
              <legend>When should walking count toward Strain?</legend>
              <p className="search-hint">Steps already included in a workout are excluded.</p>
              <label className="check-row">
                <input type="radio" name="walking-strain-threshold" checked={walkingThreshold === null}
                  onChange={() => setWalkingThreshold(null)} />
                <span>Count from the first step <small>(default)</small></span>
              </label>
              <label className="check-row">
                <input type="radio" name="walking-strain-threshold" checked={walkingThreshold !== null}
                  onChange={() => setWalkingThreshold(walkingStepThreshold ? String(walkingStepThreshold) : "")} />
                <span>Only count after a step threshold</span>
              </label>
              {walkingThreshold !== null && <label>
                Walking Strain threshold (steps)
                <input type="number" inputMode="numeric" min={1} max={MAX_WALKING_STEPS} placeholder="e.g. 5000"
                  value={walkingThreshold} onChange={(event) => setWalkingThreshold(event.target.value)} />
              </label>}
            </fieldset>

            <div className="onboarding-checklist">
              <div className="list-item">
                <span>Workout and health tracking</span>
                <strong>
                  {sourceChoice === "apple"
                    ? "Apple Watch / Apple Health"
                    : sourceChoice === "other_wearable"
                      ? "Garmin / Oura / Health Connect"
                      : sourceChoice === "fitbit"
                        ? "Fitbit / Google Health"
                        : "No watch"}
                </strong>
              </div>
              <div className="list-item">
                <span>Daily calorie burn</span>
                <strong>{hasValidManualTdee
                  ? `${Math.round(parsedManualTdee).toLocaleString("en-GB")} kcal · manual`
                  : burnChoice === "wearable" && canUseWearableTdee
                    ? "Wearable estimate"
                    : "Default · change in Settings"}</strong>
              </div>
              <div className="list-item">
                <span>Daily goal</span>
                <strong className="num">
                  {Number(targetCalories || 2200).toLocaleString("en-GB")} kcal · {CALORIE_GOAL_LABELS[goalMode]}
                </strong>
              </div>
              <div className="list-item">
                <span>Sleep goal</span>
                <strong className="num">{sleepGoalHours}h / night</strong>
              </div>
              <div className="list-item">
                <span>Wearable link</span>
                <strong>
                  {google.connected && openWearables?.connected
                    ? "Google Health + Open Wearables"
                    : google.connected
                      ? "Google Health connected"
                      : openWearables?.connected
                        ? `Open Wearables (${openWearables.accountLabel || "Connected"})`
                        : trackingMode === "fitbit"
                          ? "Link in Settings anytime"
                          : "Manual mode"}
                </strong>
              </div>
              <div className="list-item">
                <span>Hevy strength</span>
                <strong>{hevy?.connected ? `Connected (${hevy.workoutCount} workouts)` : "Optional · CSV or OAuth in Settings"}</strong>
              </div>
              <div className="list-item">
                <span>ChatGPT MCP</span>
                <strong>{mcpEnabled ? "Ready to link via /mcp" : "Disabled by host"}</strong>
              </div>
            </div>

            <details>
              <summary>Where to find things</summary>
              <ul className="settings-compact-bullets">
                <li><strong>Today</strong> shows your daily numbers. Open the calendar to revisit a day.</li>
                <li><strong>+</strong> logs a meal. <strong>Nutrition</strong> shows your diary and trends.</li>
                <li><strong>Training</strong> shows recent activities. <strong>Body</strong> is where you can log weight.</li>
                <li><strong>Settings → Data Sources</strong> lets you choose which provider takes priority when devices overlap.</li>
                <li><strong>iPhone</strong> users can tap Share → Add to Home Screen in Safari to install FitnessTrackr and turn on reminders.</li>
              </ul>
            </details>

            <div className="split-row" style={{ gap: ".5rem" }}>
              <button type="button" className="secondary" disabled={saving || busy} onClick={() => setStep(4)}>
                <ChevronLeft size={16} /> Back
              </button>
              <button type="button" disabled={saving || busy} onClick={() => void handleFinishOnboarding()}>
                {saving ? "Finishing…" : "Finish Setup"}
              </button>
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
