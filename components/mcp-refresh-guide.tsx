"use client";

import * as Dialog from "@radix-ui/react-dialog";
import { RefreshCw, X } from "lucide-react";
import { useState } from "react";
import { MCP_RELEASE_INFO } from "../lib/mcp-config";

export function McpRefreshSteps() {
  return (
    <ul className="settings-compact-bullets" style={{ margin: 0 }}>
      <li>In ChatGPT, open <strong>Settings → Apps</strong> and select <strong>FitnessTrackr</strong>.</li>
      <li>For a custom connector, open its settings and choose <strong>Refresh</strong> if available.</li>
      <li>If you need to sign in again, choose <strong>Reconnect</strong>, or disconnect and connect again.</li>
      <li>In Claude or other assistants, open your Connectors settings and refresh the FitnessTrackr connection there.</li>
    </ul>
  );
}

function McpRefreshGuideSheet({
  open,
  onOpenChange,
  version,
  summary,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  version: string;
  summary: string;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="quick-sheet-overlay" />
        <Dialog.Content className="quick-sheet quick-sheet-launcher" aria-describedby="mcp-refresh-desc">
          <div className="quick-sheet-header">
            <div className="sheet-grabber" aria-hidden="true" />
            <div className="split-row">
              <Dialog.Title>Refresh your AI Connector</Dialog.Title>
              <button
                type="button"
                className="secondary icon-btn"
                aria-label="Close connector refresh guide"
                onClick={() => onOpenChange(false)}
              >
                <X size={18} />
              </button>
            </div>
            <Dialog.Description id="mcp-refresh-desc" className="ow-detail">
              Update v{version}: {summary}
            </Dialog.Description>
          </div>
          <div className="quick-sheet-body" style={{ display: "grid", gap: ".85rem" }}>
            <McpRefreshSteps />
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export function McpRefreshGuideButton() {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button type="button" className="secondary compact" onClick={() => setOpen(true)}>
        <RefreshCw size={14} aria-hidden="true" /> How to refresh connector in ChatGPT / AI
      </button>
      <McpRefreshGuideSheet
        open={open}
        onOpenChange={setOpen}
        version={MCP_RELEASE_INFO.version}
        summary={MCP_RELEASE_INFO.summary}
      />
    </>
  );
}
