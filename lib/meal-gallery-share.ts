import { randomBytes } from "node:crypto";
import { and, asc, count, desc, eq, inArray, isNotNull } from "drizzle-orm";
import type { AuthDatabase } from "./auth";
import type { FoodDefinition } from "./food-catalogue-model";
import type { MealItemRecord } from "./nutrition-data";
import {
  DEFAULT_TIMEZONE,
  localTime,
  summarizeItems,
  type EstimationMethod,
  type FoodUnit,
  type MealCategory,
} from "./nutrition-model";
import { scoreMealNutrition } from "./nutrition-score";
import { meal, mealGalleryShare as share, mealGallerySharePhoto as photo, mealItem, nutritionPreference } from "./schema";

export interface SharedMealGalleryItem {
  id: string;
  localDay: string;
  localTime: string;
  name: string;
  category: MealCategory;
  calories: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  fibreG: number;
  qualityScore: number | null;
  qualityGrade: string | null;
  items: { name: string; amount: number | null; unit: string; calories: number | null; proteinG: number | null }[];
}

export const mealGalleryToken = /^[A-Za-z0-9_-]{43}$/;

export function listMealGalleryShares(db: AuthDatabase, userId: string) {
  return db.select({ token: share.token, createdAt: share.createdAt, photoCount: count(photo.mealId) })
    .from(share).leftJoin(photo, eq(photo.token, share.token))
    .where(eq(share.userId, userId)).groupBy(share.token).orderBy(desc(share.createdAt));
}

export function createMealGalleryShare(db: AuthDatabase, userId: string, ids: string[]) {
  const uniqueIds = [...new Set(ids)].sort();
  return db.transaction(async (tx) => {
    const photos = await tx.select({ id: meal.id }).from(meal)
      .where(and(eq(meal.userId, userId), isNotNull(meal.photoData), inArray(meal.id, uniqueIds)))
      .orderBy(meal.id).for("share");
    if (!photos.length || photos.length !== uniqueIds.length) return null;
    const token = randomBytes(32).toString("base64url");
    const [link] = await tx.insert(share).values({ userId, token })
      .returning({ token: share.token, createdAt: share.createdAt });
    await tx.insert(photo).values(photos.map(({ id }) => ({ token, mealId: id })));
    return { ...link, photoCount: photos.length };
  });
}

export async function revokeMealGalleryShare(db: AuthDatabase, userId: string, token: string) {
  const [deleted] = await db.delete(share).where(and(eq(share.userId, userId), eq(share.token, token)))
    .returning({ token: share.token });
  return Boolean(deleted);
}

export async function sharedMealGallery(db: AuthDatabase, token: string) {
  if (!mealGalleryToken.test(token)) return null;
  return db.transaction(async (tx) => {
    const [link] = await tx.select({ token: share.token }).from(share)
      .where(eq(share.token, token)).for("share");
    if (!link) return null;
    return tx.select({ id: meal.id }).from(photo)
      .innerJoin(share, eq(share.token, photo.token))
      .innerJoin(meal, and(eq(meal.id, photo.mealId), eq(meal.userId, share.userId)))
      .where(and(eq(photo.token, token), isNotNull(meal.photoData)))
      .orderBy(desc(meal.consumedAt), meal.id);
  });
}

export async function sharedMealGalleryDetails(db: AuthDatabase, token: string): Promise<SharedMealGalleryItem[] | null> {
  if (!mealGalleryToken.test(token)) return null;
  return db.transaction(async (tx) => {
    const [link] = await tx.select({ token: share.token, userId: share.userId }).from(share)
      .where(eq(share.token, token)).for("share");
    if (!link) return null;

    const [prefRow] = await tx
      .select({ timezone: nutritionPreference.timezone })
      .from(nutritionPreference)
      .where(eq(nutritionPreference.userId, link.userId));
    const timezone = prefRow?.timezone ?? DEFAULT_TIMEZONE;

    const rows = await tx
      .select({
        id: meal.id,
        localDay: meal.localDay,
        consumedAt: meal.consumedAt,
        name: meal.name,
        category: meal.category,
        cookingMethod: meal.cookingMethod,
        ingredients: meal.ingredients,
        notes: meal.notes,
      })
      .from(photo)
      .innerJoin(share, eq(share.token, photo.token))
      .innerJoin(meal, and(eq(meal.id, photo.mealId), eq(meal.userId, share.userId)))
      .where(and(eq(photo.token, token), isNotNull(meal.photoData)))
      .orderBy(desc(meal.consumedAt), meal.id);

    if (rows.length === 0) return [];

    const mealIds = rows.map((r) => r.id);
    const itemRows = await tx
      .select()
      .from(mealItem)
      .where(and(eq(mealItem.userId, link.userId), inArray(mealItem.mealId, mealIds)))
      .orderBy(asc(mealItem.sortOrder));

    const grouped = new Map<string, MealItemRecord[]>();
    for (const item of itemRows) {
      const list = grouped.get(item.mealId) ?? [];
      list.push({
        id: item.id,
        mealId: item.mealId,
        sortOrder: item.sortOrder,
        name: item.name,
        amount: item.amount,
        unit: item.unit as FoodUnit,
        calories: item.calories,
        proteinG: item.proteinG,
        carbsG: item.carbsG,
        fatG: item.fatG,
        fibreG: item.fibreG,
        calMin: item.calMin,
        calMax: item.calMax,
        estimationMethod: item.estimationMethod as EstimationMethod,
        savedFoodId: item.savedFoodId,
        portionLabel: item.portionLabel,
        portionId: item.portionId,
        gramWeight: item.gramWeight,
        millilitreVolume: item.millilitreVolume,
        foodSnapshot: item.foodSnapshot as FoodDefinition | null,
      });
      grouped.set(item.mealId, list);
    }

    return rows.map((m) => {
      const items = (grouped.get(m.id) ?? []).sort((a, b) => a.sortOrder - b.sortOrder);
      const totals = summarizeItems(items);
      const assembled = {
        id: m.id,
        localDay: m.localDay,
        consumedAt: m.consumedAt.toISOString(),
        localTime: localTime(m.consumedAt, timezone),
        name: m.name,
        category: m.category as MealCategory,
        cookingMethod: m.cookingMethod,
        ingredients: m.ingredients,
        notes: m.notes,
        photoData: null,
        items,
        totals,
      };
      const quality = scoreMealNutrition(assembled);
      return {
        id: m.id,
        localDay: m.localDay,
        localTime: assembled.localTime,
        name: m.name,
        category: assembled.category,
        calories: totals.calories,
        proteinG: totals.proteinG,
        carbsG: totals.carbsG,
        fatG: totals.fatG,
        fibreG: totals.fibreG,
        qualityScore: quality.score,
        qualityGrade: quality.grade,
        items: items.map((it) => ({
          name: it.name,
          amount: it.amount,
          unit: it.unit,
          calories: it.calories,
          proteinG: it.proteinG,
        })),
      };
    });
  });
}

export async function mealGalleryImage(db: AuthDatabase, id: string, access: { userId: string } | { token: string }) {
  const [row] = "userId" in access
    ? await db.select({ data: meal.photoData }).from(meal)
      .where(and(eq(meal.id, id), eq(meal.userId, access.userId)))
    : await db.select({ data: meal.photoData }).from(photo)
      .innerJoin(share, eq(share.token, photo.token))
      .innerJoin(meal, and(eq(meal.id, photo.mealId), eq(meal.userId, share.userId)))
      .where(and(eq(meal.id, id), eq(photo.token, access.token)));
  const parts = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(row?.data ?? "");
  const headers = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff", "X-Robots-Tag": "noindex, nofollow" };
  return parts
    ? new Response(Buffer.from(parts[2], "base64"), { headers: { ...headers, "Content-Type": parts[1] } })
    : new Response(null, { status: 404, headers });
}
