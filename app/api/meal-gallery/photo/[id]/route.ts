import { mealGalleryImage } from "../../../../../lib/meal-gallery-share";
import { authConfigured, getAuth, getDatabase } from "../../../../../lib/runtime";

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  if (!authConfigured()) return new Response(null, { status: 503 });
  const session = await getAuth().api.getSession({ headers: request.headers });
  if (!session) return new Response(null, { status: 401 });
  return mealGalleryImage(getDatabase(), (await context.params).id, { userId: session.user.id });
}
