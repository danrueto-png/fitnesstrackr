import { addDays } from "./nutrition-model";
import { computeFitnessLevel, foldBaselineSeries, PULSE_METRIC_CFG, type BiologicalSex } from "./pulse-engine";

export type InsightTone = "positive" | "attention" | "neutral";
export type MetricPoint = { day: string; value: number; source?: string };
export type InsightLabel = { label: string; tone: InsightTone };
type WearableMetric = "vo2" | "bodyfat" | "resting-hr" | "hrv";

export const metricReferences = {
  fitness: "https://pubmed.ncbi.nlm.nih.gov/34809986/",
  bodyFat: "https://pubmed.ncbi.nlm.nih.gov/10966886/",
  smartScales: "https://pubmed.ncbi.nlm.nih.gov/33929337/",
  restingHr: "https://www.heart.org/en/health-topics/high-blood-pressure/the-facts-about-high-blood-pressure/all-about-heart-rate-pulse",
  hrv: "https://my.clevelandclinic.org/health/diseases/21773-heart-rate-variability-hrv",
  waist: "https://www.nice.org.uk/guidance/ng246/chapter/Recommendations",
};

export function ageOnDay(birthDate: string | null | undefined, day: string): number | null {
  if (!birthDate || !/^\d{4}-\d{2}-\d{2}$/.test(birthDate) || birthDate > day) return null;
  return Number(day.slice(0, 4)) - Number(birthDate.slice(0, 4)) - Number(day.slice(5) < birthDate.slice(5));
}

export function metricHistory(points: readonly MetricPoint[], through: string) {
  const byDay = new Map<string, MetricPoint>();
  for (const point of points) {
    if (point.day <= through && Number.isFinite(point.value)) byDay.set(point.day, point);
  }
  const series = [...byDay.values()].sort((a, b) => a.day.localeCompare(b.day));
  const latest = series.at(-1);
  const comparable = latest ? series.filter((point) => point.source === latest.source) : [];
  const prior = comparable.slice(0, -1);
  const recent = latest ? prior.filter((point) => point.day >= addDays(latest.day, -30)) : [];
  const ordered = recent.map(({ value }) => value).sort((a, b) => a - b);
  const middle = Math.floor(ordered.length / 2);
  const baseline = ordered.length < 3 ? null : ordered.length % 2 ? ordered[middle] : (ordered[middle - 1] + ordered[middle]) / 2;
  return { latest, previous: prior.at(-1), baseline, sampleCount: recent.length, comparable, recent };
}

export function formatMetricChange(delta: number, unit: string, precision = 1) {
  const amount = Number(Math.abs(delta).toFixed(precision));
  if (amount === 0) return "Unchanged";
  return `${delta > 0 ? "+" : "−"}${amount}${unit ? ` ${unit}` : ""}`;
}

export function formatFitnessPercentile(result: Pick<ReturnType<typeof computeFitnessLevel>, "percentile"> & {
  bound?: "above" | "below" | null;
}) {
  if (result.percentile == null) return null;
  const percentile = result.percentile;
  const suffix = percentile % 100 >= 11 && percentile % 100 <= 13 ? "th" : ({ 1: "st", 2: "nd", 3: "rd" }[percentile % 10] ?? "th");
  return `${result.bound === "above" ? ">" : result.bound === "below" ? "<" : ""}${percentile}${suffix}`;
}

// Gallagher et al. Table 4, BMI-linked reference boundaries for Black and White adults.
const BODY_FAT_REFERENCE = { male: [[8, 20], [11, 22], [13, 25]], female: [[21, 33], [23, 34], [24, 36]] } as const;

export function bodyFatReference(age: number | null, sex: BiologicalSex | null) {
  if (age == null || !Number.isFinite(age) || age < 20 || age >= 80 || !sex) return null;
  const band = Math.floor((age - 20) / 20);
  const [low, high] = BODY_FAT_REFERENCE[sex][band];
  return { low, high, ageBand: `${20 + band * 20}–${39 + band * 20}` };
}

export function waistHeightReference(waistCm: number, heightCm: number, weightKg: number | undefined, age: number | null): InsightLabel | null {
  if (age == null || age < 18 || !weightKg || heightCm <= 0 || weightKg / (heightCm / 100) ** 2 >= 35) return null;
  const ratio = waistCm / heightCm;
  if (ratio >= .6) return { label: "Waist-to-height ≥ 0.60", tone: "attention" };
  if (ratio >= .5) return { label: "Above the 0.50 guide", tone: "attention" };
  if (ratio >= .4) return { label: "Within the waist guide", tone: "positive" };
  return { label: "Waist-to-height below 0.40", tone: "neutral" };
}

export function wearableMetricInsight(key: WearableMetric, history: ReturnType<typeof metricHistory>, age: number | null, sex: BiologicalSex | null) {
  const value = history.latest?.value ?? null;
  let status: InsightLabel = { label: "Personal trend", tone: "neutral" };
  let reference: string | null = null;
  if (key === "vo2") {
    const fitness = computeFitnessLevel(value, age, sex);
    if (fitness.percentile != null) {
      status = fitness.percentile >= 60 ? { label: "Above age median", tone: "positive" }
        : fitness.percentile < 40 ? { label: "Below age median", tone: fitness.percentile < 20 ? "attention" : "neutral" }
          : { label: "Near age median", tone: "neutral" };
      const rank = fitness.bound ? `${fitness.bound === "above" ? "Above" : "Below"} the ${fitness.percentile}th percentile` : `About the ${formatFitnessPercentile(fitness)} percentile`;
      reference = `${rank} in the FRIEND treadmill dataset for ${sex === "male" ? "men" : "women"} aged ${fitness.ageBand}. The median is ${fitness.median} mL/kg/min.`;
    }
  } else if (key === "bodyfat") {
    const band = bodyFatReference(age, sex);
    if (value != null && band) {
      status = value >= band.high ? { label: "Above reference", tone: "attention" } : value < band.low
        ? { label: "Below reference", tone: "attention" } : { label: "Within reference", tone: "positive" };
      reference = `The published BMI-linked reference is ${band.low}–${band.high}% for ${sex === "male" ? "men" : "women"} aged ${band.ageBand} in the study’s Black and White groups. This is a broad comparison. Body fat estimates vary by device, method and population.`;
    }
  } else if (value != null) {
    const cfg = key === "resting-hr" ? PULSE_METRIC_CFG.restingHr : PULSE_METRIC_CFG.hrv;
    const byDay = new Map(history.recent.map((point) => [point.day, point.value]));
    const baseline = foldBaselineSeries(Array.from({ length: 28 }, (_, i) => byDay.get(addDays(history.latest!.day, i - 28))), cfg);
    if (baseline && baseline.nValid >= 4 && baseline.status !== "stale") {
      const low = value < baseline.baseline - 2 * baseline.spread;
      const high = value > baseline.baseline + 2 * baseline.spread;
      status = low ? { label: "Below your usual range", tone: key === "hrv" ? "attention" : "neutral" }
        : high ? { label: "Above your usual range", tone: key === "resting-hr" ? "attention" : "neutral" }
          : { label: "Within your usual range", tone: "positive" };
    } else {
      status = { label: "Building your baseline", tone: "neutral" };
    }
    if (key === "resting-hr" && (age == null || age >= 18)) {
      reference = "A resting pulse of 60–100 bpm is typical for most adults. Trained people can sit below that range. Use repeated readings and your usual range for context.";
      if (value > 100 || value < 40) {
        status = { label: "Outside common adult range", tone: "attention" };
        reference += " If readings taken at rest keep falling this far outside the typical range, discuss them with a health professional.";
      }
    }
  }
  return { status, reference };
}
