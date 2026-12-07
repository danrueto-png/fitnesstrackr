"use client";

import dynamic from "next/dynamic";
import { SlidersHorizontal } from "lucide-react";

export const WidgetEditor = dynamic(() => import("./widget-editor").then((module) => module.WidgetEditor), {
  loading: () => <p role="status">Loading widgets…</p>,
});

export function EditWidgetsButton({ onClick }: { onClick: () => void }) {
  return <button type="button" className="secondary widgets-edit-button" onClick={onClick}>
    <SlidersHorizontal size={16} aria-hidden="true" /> Edit widgets
  </button>;
}
