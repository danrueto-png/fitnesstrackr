"use client";

import { Activity } from "lucide-react";
import { parseWorkoutSourceBadges, type WorkoutSourceKey } from "../lib/workout-display";
import {
  AppleHealthIcon,
  GarminBrandIcon,
  GoogleHealthBrandIcon,
  HealthConnectIcon,
  HevyBrandIcon,
} from "./icons";

function SourceLogo({ sourceKey, size = 14 }: { sourceKey: WorkoutSourceKey; size?: number }) {
  switch (sourceKey) {
    case "apple":
      return <AppleHealthIcon size={size} />;
    case "hevy":
      return <HevyBrandIcon size={size} />;
    case "google":
      return <GoogleHealthBrandIcon size={size} />;
    case "garmin":
      return <GarminBrandIcon size={size} />;
    case "health_connect":
      return <HealthConnectIcon size={size} />;
    case "other":
    default:
      return <Activity size={size} aria-hidden="true" />;
  }
}

export function WorkoutSourceBadge({
  source,
  id,
  size = 14,
  hideLabelOnCompact = false,
}: {
  source: string;
  id?: string;
  size?: number;
  hideLabelOnCompact?: boolean;
}) {
  const badges = parseWorkoutSourceBadges(source, id);
  return (
    <span className="workout-source-badges">
      {badges.map((badge) => (
        <span
          key={`${badge.key}:${badge.label}`}
          className="workout-source-badge"
          aria-label={badge.label}
          title={badge.label}
        >
          <SourceLogo sourceKey={badge.key} size={size} />
          <span className={hideLabelOnCompact ? "sr-only" : undefined}>{badge.label}</span>
        </span>
      ))}
    </span>
  );
}
