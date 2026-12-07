import { and, eq, or, sql } from "drizzle-orm";
import { barcodeFood, FoodProviderError, searchBrandedFoods } from "./branded-foods";
import { catalogueById, catalogueCount, formatCofidDisplayName, searchCatalogue } from "./food-catalogue";
import { standardMeasures, type FoodDefinition, type FoodMeasure } from "./food-catalogue-model";
import { addDays, DEFAULT_TIMEZONE, localDay, type FoodUnit, type MealItemInput } from "./nutrition-model";
import { meal, mealItem, nutritionPreference, savedFood } from "./schema";
import { foodSearchWords, foodWordScore, normaliseFoodText } from "./search-match";
import { searchUkStaples } from "./uk-foods";
import type { AuthDatabase } from "./auth";

export const foodViews = [
  "all",
  "recent",
  "favourites",
  "favourite-foods",
  "favourite-meals",
  "frequent",
  "mine",
  "recipes",
  "drinks",
] as const;
export type FoodView = typeof foodViews[number];
export const historyWindows = ["7", "30", "90", "365", "all"] as const;
export type HistoryWindow = typeof historyWindows[number];
export type SavedFood = typeof savedFood.$inferSelect;
type DiaryFood = typeof mealItem.$inferSelect;
type HistoryUse = {
  count: number;
  lastConsumed: string;
  lastConsumedAt: string;
  mealItemId: string;
  item: MealItemInput;
  recentPortions: MealItemInput[];
  windows: { days7: number; days30: number; days90: number };
};

export interface FoodResult {
  id: string;
  name: string;
  kind: "food" | "recipe" | "template";
  food: FoodDefinition | null;
  savedFoodId: string | null;
  isFavourite: boolean;
  history: HistoryUse | null;
  templateItems?: MealItemInput[];
  ingredients?: string;
  cookingMethod?: string;
}

export function barcodeOf(food: FoodDefinition) {
  return food.barcode ?? (/^off:\d{8,14}$/.test(food.id) ? food.id.slice(4) : null);
}

function upgradePortionLabels(portions: FoodMeasure[]): FoodMeasure[] {
  return portions.map((p) => {
    if (p.id === "egg-large" && !p.label.startsWith("1 ")) {
      return { ...p, label: "1 large egg (~60 g edible, est.)", estimated: true };
    }
    if (p.id === "egg-medium" && !p.label.startsWith("1 ")) {
      return { ...p, label: "1 medium egg (~50 g edible, est.)", estimated: true };
    }
    if (p.id === "egg-small" && !p.label.startsWith("1 ")) {
      return { ...p, label: "1 small egg (~45 g edible, est.)", estimated: true };
    }
    return p;
  });
}

export function savedFoodDefinition(row: SavedFood): FoodDefinition {
  const basisUnit = row.defaultUnit as FoodUnit;
  const basisAmount = row.batchCookedGrams ?? row.defaultAmount;
  const isCofidRef = row.sourceName === "UK CoFID" || Boolean(row.sourceId?.startsWith("cofid:"));
  const catRef = row.sourceId?.startsWith("cofid:") ? catalogueById(row.sourceId) : null;

  let portions: FoodMeasure[] = Array.isArray(row.portionsJson) && row.portionsJson.length
    ? upgradePortionLabels(row.portionsJson as FoodMeasure[])
    : standardMeasures(basisUnit, row.defaultAmount);

  if (catRef && basisUnit === catRef.basisUnit) {
    const existingIds = new Set(portions.map((p) => p.id));
    const extras = catRef.portions.filter((p) => !existingIds.has(p.id));
    if (extras.length > 0) portions = [...extras, ...portions];
  }

  const displayName = isCofidRef || /^eggs,\s*chicken\b/i.test(row.name)
    ? formatCofidDisplayName(row.name)
    : row.name;

  const usual = row.details.usualPortion;
  return {
    id: row.sourceId ?? row.id,
    name: displayName,
    brand: row.brand,
    foodType: row.foodType === "drink" ? "drink" : "food",
    source: row.kind === "recipe" ? "Saved recipe" : row.sourceName,
    sourceUrl: row.sourceUrl,
    barcode: row.barcode,
    details: {
      ...(row.sourceName === "Open Food Facts" ? { provenance: "community" as const } : {}),
      ...(isCofidRef && !row.details.provenance ? { provenance: "reference" as const } : {}),
      ...(catRef?.details?.aliases && !row.details.aliases ? { aliases: catRef.details.aliases } : {}),
      ...row.details,
    },
    basisUnit,
    basisAmount,
    calories: row.calories,
    proteinG: row.proteinG,
    carbsG: row.carbsG,
    fatG: row.fatG,
    fibreG: row.fibreG,
    portions: portions.map((portion) =>
      usual?.portionId === portion.id ? { ...portion, defaultAmount: usual.amount } : portion,
    ),
    defaultPortionId:
      [usual?.portionId, row.defaultPortionId, catRef?.defaultPortionId].find((id) =>
        portions.some((portion) => portion.id === id),
      ) ?? portions[0].id,
  };
}

export function savedFoodResult(row: SavedFood, history: HistoryUse | null = null): FoodResult {
  const kind = row.kind as FoodResult["kind"];
  const def = savedFoodDefinition(row);
  return {
    id: row.id,
    name: def.name,
    kind,
    food: def,
    savedFoodId: row.id,
    isFavourite: row.isFavourite,
    history,
    templateItems: kind === "template" ? (row.itemsJson as MealItemInput[]) : undefined,
    ingredients: row.ingredients,
    cookingMethod: row.cookingMethod,
  };
}

export function diaryFoodDefinition(
  row: Pick<DiaryFood, "id" | "name" | "amount" | "unit" | "calories" | "proteinG" | "carbsG" | "fatG" | "fibreG" | "foodSnapshot" | "portionLabel">,
): FoodDefinition {
  if (row.foodSnapshot) {
    const snap = row.foodSnapshot as FoodDefinition;
    const isCofidRef = snap.source === "UK CoFID" || snap.id?.startsWith("cofid:");
    return {
      ...snap,
      name: isCofidRef || /^eggs,\s*chicken\b/i.test(snap.name) ? formatCofidDisplayName(snap.name) : snap.name,
      portions: upgradePortionLabels(snap.portions),
    };
  }
  const unit = row.amount ? (row.unit as FoodUnit) : "serving";
  const amount = row.amount && row.amount > 0 ? row.amount : 1;
  const portions = standardMeasures(unit, amount);
  if (row.portionLabel) portions[0].label = row.portionLabel;
  return {
    id: `diary:${row.id}`,
    name: /^eggs,\s*chicken\b/i.test(row.name) ? formatCofidDisplayName(row.name) : row.name,
    brand: "",
    source: "Food diary",
    foodType: unit === "ml" || unit === "l" ? "drink" : "food",
    basisAmount: amount,
    basisUnit: unit,
    calories: row.calories,
    proteinG: row.proteinG,
    carbsG: row.carbsG,
    fatG: row.fatG,
    fibreG: row.fibreG,
    portions,
    defaultPortionId: portions[0].id,
    details: { provenance: "diary" },
  };
}

function historicalItem(row: DiaryFood): MealItemInput {
  const item = { ...row, unit: row.unit as FoodUnit, estimationMethod: row.estimationMethod as MealItemInput["estimationMethod"] };
  return {
    name: item.name,
    amount: item.amount,
    unit: item.unit,
    estimationMethod: item.estimationMethod,
    calories: item.calories,
    proteinG: item.proteinG,
    carbsG: item.carbsG,
    fatG: item.fatG,
    fibreG: item.fibreG,
    calMin: item.calMin,
    calMax: item.calMax,
    portionId: item.portionId,
    portionLabel: item.portionLabel,
    gramWeight: item.gramWeight,
    millilitreVolume: item.millilitreVolume,
    savedFoodId: item.savedFoodId,
    foodSnapshot: item.foodSnapshot as FoodDefinition | null,
  };
}

type HistoryRow = { item: DiaryFood; day: string; consumedAt: string; count: number; days7: number; days30: number; days90: number; identity: string };

async function loadHistory(db: AuthDatabase, userId: string, today: string, window: HistoryWindow) {
  const start = window === "all" ? undefined : addDays(today, 1 - Number(window));
  const result = await db.execute<HistoryRow>(sql`
    WITH diary AS (
      SELECT mi.*, m.local_day, m.consumed_at,
        COALESCE(NULLIF(mi.food_snapshot->>'id', ''), mi.saved_food_id,
          concat(lower(trim(mi.name)), ':', mi.unit, ':',
            round((mi.calories / nullif(mi.amount, 0))::numeric, 2), ':',
            round((mi.protein_g / nullif(mi.amount, 0))::numeric, 2), ':',
            round((mi.carbs_g / nullif(mi.amount, 0))::numeric, 2), ':',
            round((mi.fat_g / nullif(mi.amount, 0))::numeric, 2), ':',
            round((mi.fibre_g / nullif(mi.amount, 0))::numeric, 2))) AS identity
      FROM ${mealItem} mi JOIN ${meal} m ON m.id = mi.meal_id AND m.user_id = mi.user_id
      WHERE mi.user_id = ${userId} AND m.local_day <= ${today}::date
      ${start ? sql`AND m.local_day >= ${start}::date` : sql``}
    ), ranked AS (
      SELECT d.*, row_number() OVER (partition by identity order by consumed_at DESC, id DESC) AS position,
        count(*) OVER tally AS count,
        count(*) FILTER (where local_day >= ${addDays(today, -6)}::date) OVER tally AS days7,
        count(*) FILTER (where local_day >= ${addDays(today, -29)}::date) OVER tally AS days30,
        count(*) FILTER (where local_day >= ${addDays(today, -89)}::date) OVER tally AS days90
      FROM diary d WINDOW tally AS (partition by identity)
    )
    SELECT jsonb_build_object('id', id, 'name', name, 'amount', amount, 'unit', unit, 'calories', calories,
      'proteinG', protein_g, 'carbsG', carbs_g, 'fatG', fat_g, 'fibreG', fibre_g, 'foodSnapshot', food_snapshot,
      'estimationMethod', estimation_method, 'calMin', cal_min, 'calMax', cal_max, 'savedFoodId', saved_food_id,
      'portionId', portion_id, 'portionLabel', portion_label, 'gramWeight', gram_weight, 'millilitreVolume', millilitre_volume) AS item,
      local_day::text AS day, consumed_at::text AS "consumedAt", count::int, days7::int, days30::int, days90::int, identity
    FROM ranked WHERE position <= 4 ORDER BY consumed_at DESC, id DESC`);
  const history = new Map<string, { product: FoodDefinition; use: HistoryUse }>();
  const rows = Array.isArray(result) ? (result as HistoryRow[]) : (result as { rows: HistoryRow[] }).rows;
  for (const row of rows) {
    const item = historicalItem(row.item);
    const found = history.get(row.identity);
    if (found) {
      if (
        item.amount &&
        !found.use.recentPortions.some(
          (portion) => portion.amount === item.amount && portion.unit === item.unit && portion.portionId === item.portionId,
        )
      ) {
        found.use.recentPortions.push(item);
      }
      continue;
    }
    history.set(row.identity, {
      product: diaryFoodDefinition(row.item),
      use: {
        count: row.count,
        lastConsumed: row.day,
        lastConsumedAt: row.consumedAt,
        mealItemId: row.item.id,
        item,
        recentPortions: item.amount ? [item] : [],
        windows: { days7: row.days7, days30: row.days30, days90: row.days90 },
      },
    });
  }
  return [...history.values()];
}

type HistoryCacheEntry = { version: string; expiresAt: number; load: ReturnType<typeof loadHistory> };
const historyCache = new WeakMap<AuthDatabase, Map<string, HistoryCacheEntry>>();

async function currentHistory(db: AuthDatabase, userId: string, today: string, window: HistoryWindow) {
  const [revision] = await db
    .select({
      count: sql<number>`count(*)::int`,
      lastUpdate: sql<string>`max(${meal.updatedAt})::text`,
    })
    .from(meal)
    .where(eq(meal.userId, userId));
  const version = `${revision.count}:${revision.lastUpdate}`;
  const key = JSON.stringify([userId, today, window]);
  let cache = historyCache.get(db);
  if (!cache) {
    cache = new Map();
    historyCache.set(db, cache);
  }
  const now = Date.now();
  for (const [cachedKey, entry] of cache) {
    if (entry.expiresAt <= now) cache.delete(cachedKey);
  }
  const cached = cache.get(key);
  if (cached?.version === version) return cached.load;
  if (cache.size >= 24) cache.delete(cache.keys().next().value!);
  const load = loadHistory(db, userId, today, window);
  const entry = { version, expiresAt: now + 30_000, load };
  cache.set(key, entry);
  try {
    const rows = await load;
    if (rows.length > 1000 && cache.get(key) === entry) cache.delete(key);
    return rows;
  } catch (error) {
    if (cache.get(key) === entry) cache.delete(key);
    throw error;
  }
}

export function productIdentity(food: FoodDefinition) {
  const basis = food.details?.preparation ?? "";
  const variation = normaliseFoodText(food.details?.variant ?? "");
  const barcode = barcodeOf(food);
  if (barcode) return `barcode:${barcode}:${variation}:${basis}:${food.basisUnit}`;
  if (/^[a-z][a-z0-9_-]*:/i.test(food.id) && !/^(diary|custom):/.test(food.id)) {
    return `${food.id}:${variation}:${basis}:${food.basisUnit}`;
  }
  const composition = [food.calories, food.proteinG, food.carbsG, food.fatG, food.fibreG]
    .map((value) => (value == null ? "?" : Math.round((value * 1000) / food.basisAmount) / 10))
    .join(":");
  return [normaliseFoodText(food.name), normaliseFoodText(food.brand), variation, basis, food.basisUnit, composition].join(":");
}

function catalogued(food: FoodDefinition, history: HistoryUse | null = null): FoodResult {
  return {
    id: history ? `history:${history.mealItemId}` : food.id,
    name: food.name,
    kind: "food",
    food,
    savedFoodId: null,
    isFavourite: false,
    history,
  };
}

const CHICKEN_MEAT_WORDS = new Set([
  "breast",
  "thigh",
  "fillet",
  "wing",
  "leg",
  "drumstick",
  "mince",
  "roast",
  "roasted",
  "grilled",
  "curry",
  "tikka",
  "nugget",
  "tender",
  "strip",
  "katsu",
  "shawarma",
  "escalope",
  "schnitzel",
  "carcass",
  "meat",
]);

function evaluateMatch(result: FoodResult, query: string, terms: string[]): { score: number; band: number; brandHit: boolean } {
  if (!terms.length) return { score: 0, band: 0, brandHit: false };
  const { food } = result;
  const rawName = result.name;
  const isLegacyEggName = /^eggs,\s*chicken\b/i.test(rawName);
  const cleanDisplayName =
    isLegacyEggName || food?.source === "UK CoFID" ? formatCofidDisplayName(rawName) : rawName;

  const name = foodSearchWords(cleanDisplayName);
  const rawWords = foodSearchWords(rawName);
  const brand = foodSearchWords(food?.brand ?? "");
  const retailer = foodSearchWords((food?.details?.retailers ?? []).join(" "));
  const variant = foodSearchWords(`${food?.details?.variant ?? ""} ${food?.details?.preparation ?? ""}`);
  const portions = foodSearchWords((food?.portions ?? []).map((p) => p.label).join(" "));
  const aliases = (food?.details?.aliases ?? []).map((alias) => foodSearchWords(alias));
  const mergedAliases = aliases.flat();

  // Critical fix: querying "chicken" (without "egg") must NEVER promote chicken-egg entries
  // ahead of actual chicken foods, even if that egg is a Favourite.
  const isEggItem =
    isLegacyEggName ||
    /^cofid:12-9(?:3[789]|4\d|5\d|6[0-3])\b/.test(food?.id ?? "") ||
    (name.includes("egg") && !name.some((w) => CHICKEN_MEAT_WORDS.has(w)));
  const queryHasChicken = terms.includes("chicken");
  const queryHasEgg = terms.includes("egg");
  if (isEggItem && queryHasChicken && !queryHasEgg) {
    return { score: Infinity, band: 99, brandHit: false };
  }

  const named = name.join(" ");
  const typed = terms.join(" ");
  const isUnverifiedCommunity = food?.details?.provenance === "community" && !food?.details?.ukMarket;
  if (
    !isUnverifiedCommunity &&
    (typed === named ||
      (brand.length && (typed === [...brand, ...name].join(" ") || typed === [...name, ...brand].join(" "))))
  ) {
    return { score: -4, band: -4, brandHit: brand.some((bw) => terms.includes(bw)) };
  }
  if (food?.details?.aliases?.some((alias) => normaliseFoodText(alias) === normaliseFoodText(query))) {
    return { score: -3, band: -3, brandHit: false };
  }

  const brandHit = brand.some((bw) => terms.includes(bw)) || retailer.some((rw) => terms.includes(rw));
  const brandScore = Math.min(
    foodWordScore([...brand, ...name, ...variant], terms),
    retailer.length ? foodWordScore([...retailer, ...brand, ...name, ...variant], terms) + 1 : Infinity,
  );
  const nameOnlyScore = foodWordScore(name, terms);
  const namePortionScore = foodWordScore([...name, ...portions, ...variant], terms);
  const aliasScores = aliases.map((aliasWords) => foodWordScore(aliasWords, terms));
  const combinedWithAliases = foodWordScore(
    [...new Set([...name, ...rawWords, ...mergedAliases, ...portions, ...variant])],
    terms,
  );
  const bestScore = Math.min(brandScore, nameOnlyScore, namePortionScore, ...aliasScores, combinedWithAliases);

  if (!Number.isFinite(bestScore)) return { score: Infinity, band: 99, brandHit: false };

  let band: number;
  if (brandHit && brandScore < 30) {
    band = -2;
  } else if (Math.min(nameOnlyScore, brandScore, namePortionScore, ...aliasScores, combinedWithAliases) < 4) {
    band = 0;
  } else if (bestScore < 30) {
    band = 1;
  } else {
    band = 2;
  }

  return { score: bestScore, band, brandHit };
}

function personalPriority(result: FoodResult, queryHasBrandTerm: boolean, brandHit: boolean) {
  if (queryHasBrandTerm && brandHit && result.food?.details?.provenance !== "reference") return 0;
  if (result.isFavourite) return 1;
  if (result.history?.windows.days7) return 2;
  if (result.history) return 3;
  if (result.savedFoodId) return 4;
  if (result.food?.details?.provenance === "reference") return 5;
  if (result.food?.details?.provenance === "packet_label" || result.food?.details?.ukMarket) return 6;
  return result.food?.details?.provenance === "community" ? 7 : 5;
}

function comparePersonal(a: FoodResult, b: FoodResult, aBrandHit: boolean, bBrandHit: boolean, queryHasBrandTerm: boolean) {
  return (
    personalPriority(a, queryHasBrandTerm, aBrandHit) - personalPriority(b, queryHasBrandTerm, bBrandHit) ||
    Number(b.food?.details?.ukMarket ?? false) - Number(a.food?.details?.ukMarket ?? false) ||
    (b.history?.count ?? 0) - (a.history?.count ?? 0) ||
    (b.history?.lastConsumed ?? "").localeCompare(a.history?.lastConsumed ?? "")
  );
}

function includesView(result: FoodResult, view: FoodView) {
  if (view === "recent" || view === "frequent") return Boolean(result.history);
  if (view === "favourites") return result.isFavourite;
  if (view === "favourite-foods") return result.isFavourite && result.kind === "food";
  if (view === "favourite-meals") return result.kind !== "food";
  if (view === "mine") return Boolean(result.savedFoodId && result.kind === "food");
  if (view === "recipes") return result.kind !== "food";
  if (view === "drinks") return result.food?.foodType === "drink";
  return true;
}

export async function lookupFoodBarcode(db: AuthDatabase, userId: string, barcode: string) {
  const rows = await db
    .select()
    .from(savedFood)
    .where(and(eq(savedFood.userId, userId), or(eq(savedFood.barcode, barcode), eq(savedFood.sourceId, `off:${barcode}`))));
  const owned = rows.sort(
    (a, b) =>
      Number(b.details.provenance === "packet_label") - Number(a.details.provenance === "packet_label") ||
      b.createdAt.getTime() - a.createdAt.getTime(),
  )[0];
  return owned ? savedFoodDefinition(owned) : barcodeFood(db, userId, barcode);
}

const popular = ["cofid:12-940", "cofid:11-980", "cofid:12-313", "cofid:17-833", "cofid:17-169", "cofid:17-175", "cofid:17-377"];
type Options = { limit?: number; includeProducts?: boolean; view?: FoodView; cursor?: string; historyWindow?: HistoryWindow };

export async function discoverFoods(db: AuthDatabase, userId: string, rawQuery = "", options: Options = {}) {
  const { limit = 20, view = "all", includeProducts = false, cursor, historyWindow = "all" } = options;
  const query = rawQuery.trim();
  const barcode = /^\d{8,14}$/.test(query) ? query : null;
  const terms = foodSearchWords(query);
  let providerMessage: string | null = null;
  const savedWork = db.select().from(savedFood).where(eq(savedFood.userId, userId)).execute();
  const external = async () => {
    if (!includeProducts || query.length < 3 || view !== "all") return [];
    try {
      if (barcode) {
        const product = await lookupFoodBarcode(db, userId, barcode);
        return product ? [product] : [];
      }
      const alias = normaliseFoodText(query);
      if ((await savedWork).some((row) => row.details.aliases?.some((value) => normaliseFoodText(value) === alias))) return [];
      return await searchBrandedFoods(db, userId, query);
    } catch (error) {
      providerMessage = error instanceof FoodProviderError ? error.message : "Branded search is unavailable. Your foods still work.";
      return [];
    }
  };
  const historyWork = async () => {
    const [prefs] = await db
      .select({ timezone: nutritionPreference.timezone })
      .from(nutritionPreference)
      .where(eq(nutritionPreference.userId, userId));
    return currentHistory(db, userId, localDay(new Date(), prefs?.timezone ?? DEFAULT_TIMEZONE), historyWindow);
  };
  const [saved, history, products] = await Promise.all([savedWork, historyWork(), external()]);
  const named = new Map<string, FoodResult>();
  const bySaved = new Map<string, FoodResult>();
  const legacySaved = new Map(saved.map((row) => [row.id, row]));
  const bySource = new Map<string, FoodResult>();
  for (const row of saved) {
    const result = savedFoodResult(row);
    bySaved.set(row.id, result);
    if (row.sourceId?.startsWith("diary:")) bySource.set(row.sourceId, result);
    const key = row.kind === "food" ? productIdentity(result.food!) : row.id;
    const found = named.get(key);
    if (!found || result.isFavourite || row.details.provenance === "packet_label") named.set(key, result);
  }
  for (const { product, use: hit } of history) {
    const use = { ...hit, windows: { ...hit.windows } };
    const key = productIdentity(product);
    const found = (use.item.savedFoodId ? bySaved.get(use.item.savedFoodId) : undefined) ?? bySource.get(product.id) ?? named.get(key);
    if (found && found.kind === "food") {
      if (!found.history) found.history = use;
      else {
        found.history.count += use.count;
        found.history.windows.days7 += use.windows.days7;
        found.history.windows.days30 += use.windows.days30;
        found.history.windows.days90 += use.windows.days90;
      }
    } else {
      named.set(key, catalogued(product, use));
    }
  }
  const catalogue = query ? searchCatalogue(query, 120) : popular.flatMap((id) => catalogueById(id) ?? []);
  for (const product of [...catalogue, ...products]) {
    const key = productIdentity(product);
    const code = barcodeOf(product);
    const verified =
      code &&
      [...named.values()].some(
        (value) =>
          value.food &&
          barcodeOf(value.food) === code &&
          value.food.details?.provenance === "packet_label" &&
          value.food.basisUnit === product.basisUnit &&
          (!value.food.details.preparation || !product.details?.preparation || value.food.details.preparation === product.details.preparation) &&
          (!value.food.details.variant || !product.details?.variant || value.food.details.variant === product.details.variant),
      );
    if (!named.has(key) && !verified) named.set(key, catalogued(product));
  }

  const scored = [...named.values()]
    .map((result) => {
      if (barcode) {
        const hit = result.food && barcodeOf(result.food) === barcode;
        return { result, score: hit ? -4 : Infinity, band: hit ? -4 : 99, brandHit: false };
      }
      if (!query) return { result, score: 0, band: 0, brandHit: false };
      const evalRes = evaluateMatch(result, query, terms);
      return { result, ...evalRes };
    })
    .filter(({ score }) => Number.isFinite(score));

  const queryHasBrandTerm = scored.some((entry) => entry.brandHit);

  const matches = scored
    .sort(
      (a, b) =>
        a.band - b.band ||
        (!query && view === "recent"
          ? (b.result.history?.lastConsumedAt ?? "").localeCompare(a.result.history?.lastConsumedAt ?? "")
          : !query && view === "frequent"
            ? (b.result.history?.count ?? 0) - (a.result.history?.count ?? 0)
            : 0) ||
        comparePersonal(a.result, b.result, a.brandHit, b.brandHit, queryHasBrandTerm) ||
        a.score - b.score ||
        a.result.name.localeCompare(b.result.name) ||
        a.result.id.localeCompare(b.result.id),
    )
    .map(({ result }) => result);

  const filtered = matches.filter((result) => includesView(result, view));
  const offset = cursor ? Number(cursor) : 0;
  const results = filtered.slice(offset, offset + limit);
  return {
    results,
    nextCursor: offset + limit < filtered.length ? String(offset + limit) : null,
    saved: matches.flatMap(({ savedFoodId }) => (savedFoodId ? legacySaved.get(savedFoodId) ?? [] : [])).slice(0, limit),
    frequent: matches
      .filter((result) => result.history)
      .slice(0, limit)
      .map(({ history }) => ({ ...history!.item, ...history!, name: history!.item.name })),
    ukStaples: searchUkStaples(query, limit),
    catalogue: catalogue.slice(0, limit),
    products,
    catalogueCount,
    providerMessage,
    historyWindow,
  };
}
