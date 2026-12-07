import { metrics } from "./metrics";

export type WidgetTab = "body" | "training";
export type WidgetItem = { id: string; visible: boolean };
export type WidgetLayouts = Partial<Record<WidgetTab, WidgetItem[]>>;
export type WidgetCatalogEntry = { id: string; label: string; group?: string };

export const bodyWidgets: WidgetCatalogEntry[] = [
  { id: "weight", label: "Weight", group: "Measurements" },
  { id: "body-fat", label: "Body Fat", group: "Measurements" },
  { id: "vo2", label: "VO₂ Max", group: "Health metrics" },
  { id: "resting-hr", label: "Resting heart rate", group: "Health metrics" },
  { id: "hrv", label: "HRV", group: "Health metrics" },
  ...metrics.filter(({ key }) => key !== "weight").map(({ key, label }) => ({ id: key, label, group: "Measurements" })),
  { id: "ratios", label: "Ratios & Recomp", group: "Progress" },
  { id: "physique", label: "Physique Check-ins", group: "Progress" },
  { id: "healthspan", label: "Biological Age & Healthspan", group: "Health metrics" },
];

export const trainingWidgets: WidgetCatalogEntry[] = [
  { id: "strain", label: "Overall Strain" },
  { id: "recovery", label: "Recovery" },
  { id: "walking", label: "Walking & Steps" },
  { id: "cardio", label: "Cardio Load" },
  { id: "muscular", label: "Muscular Load" },
  { id: "muscles", label: "Muscle Map" },
  { id: "activities", label: "Recent Activities" },
  { id: "patterns", label: "Recovery Patterns" },
];

const catalogs = { body: bodyWidgets, training: trainingWidgets };

export function resolveWidgetLayout(tab: WidgetTab, saved?: WidgetItem[], hiddenByDefault: Set<string> = new Set()) {
  const known = new Map<string, WidgetItem>(catalogs[tab].map(({ id }) => [id, { id, visible: !hiddenByDefault.has(id) }]));
  const ordered: WidgetItem[] = [];
  for (const item of saved ?? []) {
    if (known.delete(item.id)) ordered.push(item);
  }
  return [...ordered, ...known.values()];
}
