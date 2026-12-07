import { notFound } from "next/navigation";
import { SharedFoodGalleryView } from "../../../../components/shared-food-gallery-view";
import { SharedFitnessFooter } from "../../../../components/shared-fitness-footer";
import { sharedMealGalleryDetails } from "../../../../lib/meal-gallery-share";
import { authConfigured, getDatabase } from "../../../../lib/runtime";

export const dynamic = "force-dynamic";
export const metadata = {
  title: "Shared Food Gallery · FitnessTrackr",
  description: "Read-only meal photo & macro log shared from FitnessTrackr.",
  robots: { index: false, follow: false },
};

export default async function SharedFoodGallery({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const photos = authConfigured() ? await sharedMealGalleryDetails(getDatabase(), token) : null;
  if (!photos) notFound();

  return (
    <main className="shell" style={{ maxWidth: 820, paddingBottom: "3rem" }}>
      <SharedFoodGalleryView token={token} photos={photos} />
      <SharedFitnessFooter />
    </main>
  );
}
