import type { Metadata } from "next";
import Image from "next/image";
import { notFound } from "next/navigation";
import { WorkoutReportView } from "../../../../components/workout-report-view";
import { SharedFitnessFooter } from "../../../../components/shared-fitness-footer";
import { authConfigured, getDatabase } from "../../../../lib/runtime";
import { loadPublicWorkoutReport } from "../../../../lib/workout-sharing";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Workout Coaching Report · FitnessTrackr",
  description: "Read-only performance analysis shared from FitnessTrackr.",
  robots: { index: false, follow: false },
};

export default async function SharedWorkoutPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  if (!authConfigured()) notFound();
  const { token } = await params;
  const loaded = await loadPublicWorkoutReport(getDatabase(), token);
  if (!loaded) notFound();

  const { share, report } = loaded;

  return (
    <main className="shell public-workout-report" style={{ maxWidth: 820, paddingBottom: "3rem" }}>
      <header className="page-header" style={{ marginBottom: ".75rem" }}>
        <div style={{ display: "flex", alignItems: "center", gap: ".6rem", minWidth: 0 }}>
          <Image src="/icon-192.png" alt="FitnessTrackr" width={44} height={44} unoptimized style={{ borderRadius: 11, flexShrink: 0 }} />
          <div style={{ minWidth: 0 }}>
            <h1 style={{ fontSize: "clamp(1.25rem, 4vw, 1.7rem)", margin: 0 }}>{report.metadata.title}</h1>
            <div style={{ fontSize: ".78rem", color: "var(--muted)" }}>
              {report.metadata.day} · {report.metadata.sourceLabel}
              {share.label ? ` · Shared for ${share.label}` : ""}
              {share.expiresAt ? ` · Expires ${share.expiresAt.slice(0, 10)}` : ""}
            </div>
          </div>
        </div>
      </header>

      <WorkoutReportView mode="public" report={report} publicToken={token} />
      <SharedFitnessFooter />
    </main>
  );
}
