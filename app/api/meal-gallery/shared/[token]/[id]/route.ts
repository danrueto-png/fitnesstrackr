import { mealGalleryImage, mealGalleryToken } from "../../../../../../lib/meal-gallery-share";
import { authConfigured, getDatabase } from "../../../../../../lib/runtime";

export async function GET(_request: Request, context: { params: Promise<{ token: string; id: string }> }) {
  const { token, id } = await context.params;
  if (!mealGalleryToken.test(token) || !authConfigured()) return new Response(null, { status: 404 });
  return mealGalleryImage(getDatabase(), id, { token });
}
