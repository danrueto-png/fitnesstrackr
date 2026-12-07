"use client";

import * as Dialog from "@radix-ui/react-dialog";
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  Image as ImageIcon,
  Link2,
  Printer,
  Share2,
  ShieldAlert,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  AI_ANALYSIS_TEMPLATES,
  buildAiJsonExport,
  buildAiLaunchUrl,
  buildAiPrompt,
  buildCompactTextSummary,
  buildWorkoutCsv,
  DEFAULT_SHARE_PERMISSIONS,
  formatDistanceKm,
  formatDurationClock,
  formatPaceMinPerKm,
  formatSpeedKmh,
  type AiAnalysisTemplate,
  type WorkoutReportPayload,
  type WorkoutSharePermissions,
} from "../lib/workout-export";
import type { WorkoutShareSummary } from "../lib/workout-sharing";

interface WorkoutShareSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  report: WorkoutReportPayload;
  shares: WorkoutShareSummary[];
  onCreateShare: (opts: {
    permissions: WorkoutSharePermissions;
    expiry: "7d" | "30d" | "never";
    label: string;
  }) => Promise<WorkoutShareSummary | null>;
  onRevokeShare: (token: string) => Promise<boolean>;
}

type ShareTab = "card" | "link" | "ai" | "export";

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function renderShareCardCanvas(
  canvas: HTMLCanvasElement,
  report: WorkoutReportPayload,
  opts: { format: "story" | "square"; bgStyle: "light" | "dark" | "transparent" },
) {
  const width = 1080;
  const height = opts.format === "story" ? 1920 : 1080;
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  ctx.clearRect(0, 0, width, height);

  const isDark = opts.bgStyle === "dark" || opts.bgStyle === "transparent";
  const textPrimary = opts.bgStyle === "light" ? "#2E3040" : "#EEF0F8";
  const textMuted = opts.bgStyle === "light" ? "#585A68" : "#A2A8C2";
  const accent = "#6366F1";
  const orange = "#F97316";
  const teal = "#10B981";

  if (opts.bgStyle !== "transparent") {
    const grad = ctx.createLinearGradient(0, 0, width, height);
    if (opts.bgStyle === "dark") {
      grad.addColorStop(0, "#11131B");
      grad.addColorStop(0.55, "#171B2A");
      grad.addColorStop(1, "#11131B");
    } else {
      grad.addColorStop(0, "#E8EAF0");
      grad.addColorStop(0.5, "#F2F3F8");
      grad.addColorStop(1, "#DFE3EE");
    }
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);

    // Subtle Silk ambient glow
    const glow = ctx.createRadialGradient(width * 0.82, height * 0.14, 20, width * 0.82, height * 0.14, 520);
    glow.addColorStop(0, isDark ? "rgba(99, 102, 241, 0.20)" : "rgba(99, 102, 241, 0.12)");
    glow.addColorStop(1, "rgba(99, 102, 241, 0)");
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, width, height);
  }

  const pad = 88;
  const topY = opts.format === "story" ? 260 : 96;

  // Inner Silk Panel when standard background is selected (or crisp glass panel on transparent)
  const panelTop = topY;
  const panelHeight = opts.format === "story" ? 1320 : 888;
  drawRoundedRect(ctx, pad - 24, panelTop - 24, width - (pad - 24) * 2, panelHeight, 56);
  ctx.fillStyle =
    opts.bgStyle === "transparent"
      ? "rgba(17, 19, 27, 0.72)"
      : opts.bgStyle === "dark"
        ? "rgba(26, 29, 41, 0.94)"
        : "rgba(242, 243, 248, 0.94)";
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = isDark ? "rgba(255,255,255,0.12)" : "rgba(46,48,64,0.08)";
  ctx.stroke();

  // Brand lockup
  drawRoundedRect(ctx, pad + 24, panelTop + 30, 58, 58, 18);
  ctx.fillStyle = accent;
  ctx.fill();
  ctx.fillStyle = "#FFFFFF";
  ctx.font = "700 28px -apple-system, BlinkMacSystemFont, sans-serif";
  ctx.fillText("FT", pad + 37, panelTop + 69);

  ctx.fillStyle = textPrimary;
  ctx.font = "700 34px -apple-system, BlinkMacSystemFont, sans-serif";
  ctx.fillText("FitnessTrackr", pad + 100, panelTop + 68);

  ctx.fillStyle = textMuted;
  ctx.font = "600 26px -apple-system, BlinkMacSystemFont, sans-serif";
  ctx.textAlign = "right";
  ctx.fillText(report.metadata.day, width - pad - 24, panelTop + 66);
  ctx.textAlign = "left";

  // Sport badge & Activity Title
  const sportText = report.metadata.sportKind.toUpperCase();
  ctx.font = "700 24px -apple-system, BlinkMacSystemFont, sans-serif";
  const badgeWidth = ctx.measureText(sportText).width + 44;
  drawRoundedRect(ctx, pad + 24, panelTop + 132, badgeWidth, 48, 999);
  ctx.fillStyle = "rgba(99, 102, 241, 0.18)";
  ctx.fill();
  ctx.fillStyle = isDark ? "#A5B4FC" : "#4F46E5";
  ctx.fillText(sportText, pad + 46, panelTop + 164);

  ctx.fillStyle = textPrimary;
  ctx.font = "800 58px -apple-system, BlinkMacSystemFont, sans-serif";
  const titleTrimmed =
    report.metadata.title.length > 26
      ? `${report.metadata.title.slice(0, 25)}…`
      : report.metadata.title;
  ctx.fillText(titleTrimmed, pad + 24, panelTop + 260);

  // Build up to 4 big crisp stats based on real data
  const s = report.summary;
  const stats: { label: string; value: string; color: string }[] = [];
  if (s.distanceMeters != null && s.distanceMeters > 0) {
    stats.push({ label: "DISTANCE", value: formatDistanceKm(s.distanceMeters), color: accent });
  }
  if (s.movingTimeSeconds != null) {
    stats.push({ label: "MOVING TIME", value: formatDurationClock(s.movingTimeSeconds), color: textPrimary });
  }
  if (report.metadata.sportKind === "cycling" && s.avgSpeedMps != null) {
    stats.push({ label: "AVG SPEED", value: formatSpeedKmh(s.avgSpeedMps), color: orange });
  } else if (s.avgPaceSecPerKm != null) {
    stats.push({ label: "AVG PACE", value: formatPaceMinPerKm(s.avgPaceSecPerKm), color: orange });
  }
  if (s.avgHrBpm != null) {
    stats.push({ label: "AVG HEART RATE", value: `${Math.round(s.avgHrBpm)} bpm`, color: "#EF4444" });
  }
  if (stats.length < 4 && s.elevationGainMeters != null) {
    stats.push({ label: "ELEVATION GAIN", value: `${Math.round(s.elevationGainMeters)} m`, color: teal });
  }
  if (stats.length < 4 && s.avgCadenceSpm != null) {
    stats.push({ label: "AVG CADENCE", value: `${Math.round(s.avgCadenceSpm)} spm`, color: "#8B5CF6" });
  }
  if (stats.length < 4 && s.caloriesKcal != null) {
    stats.push({ label: "CALORIES", value: `${Math.round(s.caloriesKcal)} kcal`, color: orange });
  }

  const gridTop = panelTop + 340;
  const cols = 2;
  const cardW = (width - pad * 2 - 76) / 2;
  const cardH = opts.format === "story" ? 210 : 172;
  const gap = 28;

  stats.slice(0, 4).forEach((st, idx) => {
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const x = pad + 24 + col * (cardW + gap);
    const y = gridTop + row * (cardH + gap);

    drawRoundedRect(ctx, x, y, cardW, cardH, 32);
    ctx.fillStyle = isDark ? "rgba(255,255,255,0.05)" : "rgba(46,48,64,0.045)";
    ctx.fill();

    ctx.fillStyle = textMuted;
    ctx.font = "700 22px -apple-system, BlinkMacSystemFont, sans-serif";
    ctx.fillText(st.label, x + 32, y + 54);

    ctx.fillStyle = st.color;
    ctx.font = `800 ${opts.format === "story" ? 56 : 48}px -apple-system, BlinkMacSystemFont, sans-serif`;
    ctx.fillText(st.value, x + 32, y + (opts.format === "story" ? 142 : 124));
  });

  // Mini HR sparkline visual bar on Story cards when HR samples are available
  const hrPts = report.samples.map((pt) => pt.hrBpm).filter((v): v is number => v != null);
  if (opts.format === "story" && hrPts.length > 4) {
    const chartX = pad + 24;
    const chartY = gridTop + 490;
    const chartW = width - (pad + 24) * 2;
    const chartH = 220;

    ctx.fillStyle = textMuted;
    ctx.font = "700 24px -apple-system, BlinkMacSystemFont, sans-serif";
    ctx.fillText("HEART RATE PROFILE", chartX, chartY - 22);

    const minHr = Math.min(...hrPts);
    const maxHr = Math.max(...hrPts);
    const span = Math.max(10, maxHr - minHr);

    ctx.beginPath();
    hrPts.forEach((bpm, idx) => {
      const px = chartX + (idx / (hrPts.length - 1)) * chartW;
      const py = chartY + chartH - ((bpm - minHr) / span) * (chartH - 20);
      if (idx === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.lineWidth = 6;
    ctx.strokeStyle = "#EF4444";
    ctx.stroke();
  }

  // Footer attribution
  ctx.fillStyle = textMuted;
  ctx.font = "600 24px -apple-system, BlinkMacSystemFont, sans-serif";
  ctx.fillText(`${report.metadata.sourceLabel} · fitnesstrackr.co.uk`, pad + 24, panelTop + panelHeight - 66);
}

function triggerBlobDownload(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function WorkoutShareSheet({
  open,
  onOpenChange,
  report,
  shares,
  onCreateShare,
  onRevokeShare,
}: WorkoutShareSheetProps) {
  const [tab, setTab] = useState<ShareTab>("link");
  const [statusMsg, setStatusMsg] = useState<string>("");

  // Card state
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [cardFormat, setCardFormat] = useState<"story" | "square">("story");
  const [cardBg, setCardBg] = useState<"light" | "dark" | "transparent">("dark");
  const [cardPreviewUrl, setCardPreviewUrl] = useState<string>("");

  // Coaching link state
  const [perms, setPerms] = useState<WorkoutSharePermissions>({ ...DEFAULT_SHARE_PERMISSIONS });
  const [expiry, setExpiry] = useState<"7d" | "30d" | "never">("30d");
  const [label, setLabel] = useState("");
  const [shareBusy, setShareBusy] = useState(false);

  // AI tab state
  const [templateId, setTemplateId] = useState<AiAnalysisTemplate["id"]>("general");
  const [customQuestion, setCustomQuestion] = useState("");
  const [jsonMode, setJsonMode] = useState<"summary" | "full">("full");

  useEffect(() => {
    if (!open || tab !== "card" || !canvasRef.current) return;
    renderShareCardCanvas(canvasRef.current, report, { format: cardFormat, bgStyle: cardBg });
    setCardPreviewUrl(canvasRef.current.toDataURL("image/png"));
  }, [open, tab, report, cardFormat, cardBg]);

  const filenameBase = useMemo(() => {
    const slug = report.metadata.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "workout";
    return `fitnesstrackr-${report.metadata.day}-${slug.slice(0, 40)}`;
  }, [report.metadata.day, report.metadata.title]);

  const promptText = useMemo(
    () => buildAiPrompt(templateId, customQuestion, report),
    [templateId, customQuestion, report],
  );

  const combinedAiText = useMemo(
    () => `${promptText}\n\n${buildCompactTextSummary(report)}`,
    [promptText, report],
  );

  const hasSensitiveEnabled = perms.notes || perms.markers || perms.discomfort || perms.body || perms.recovery;

  async function copyText(text: string, msg: string) {
    try {
      await navigator.clipboard.writeText(text);
      setStatusMsg(msg);
    } catch {
      setStatusMsg("Clipboard blocked — copy manually below.");
    }
  }

  async function handleCardShareOrDownload(mode: "share" | "download") {
    const canvas = canvasRef.current;
    if (!canvas) return;
    renderShareCardCanvas(canvas, report, { format: cardFormat, bgStyle: cardBg });
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
    if (!blob) return;
    const file = new File([blob], `${filenameBase}.png`, { type: "image/png" });
    if (mode === "share" && typeof navigator !== "undefined" && navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({
          files: [file],
          title: report.metadata.title,
          text: `${report.metadata.title} · FitnessTrackr`,
        });
        setStatusMsg("Shared activity card.");
        return;
      } catch {
        // User cancelled or share sheet unavailable -> fall back cleanly
      }
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${filenameBase}-${cardFormat}.png`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setStatusMsg("Activity card PNG downloaded.");
  }

  async function handleCreateLink() {
    setShareBusy(true);
    setStatusMsg("");
    try {
      const created = await onCreateShare({ permissions: perms, expiry, label });
      if (created) {
        const shareUrl = `${window.location.origin}/share/workout/${created.token}`;
        await copyText(shareUrl, "Coaching link created and copied.");
        setLabel("");
      }
    } finally {
      setShareBusy(false);
    }
  }

  function copyForAiLaunch(labelName: string) {
    void navigator.clipboard?.writeText(combinedAiText).catch(() => null);
    setStatusMsg(`Copied prompt + workout summary — opening ${labelName}.`);
  }

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="quick-sheet-overlay" />
        <Dialog.Content className="quick-sheet quick-sheet-editor" aria-describedby="workout-share-desc">
          <div className="quick-sheet-header">
            <div className="sheet-grabber" aria-hidden="true" />
            <div className="split-row">
              <Dialog.Title style={{ display: "inline-flex", alignItems: "center", gap: ".45rem" }}>
                <Share2 size={18} style={{ color: "var(--accent)" }} />
                Share &amp; Analyse
              </Dialog.Title>
              <button
                type="button"
                className="secondary icon-btn"
                aria-label="Close share sheet"
                onClick={() => onOpenChange(false)}
              >
                <X size={18} />
              </button>
            </div>
            <Dialog.Description id="workout-share-desc" className="ow-detail" style={{ margin: 0 }}>
              {report.metadata.title} · {report.metadata.day}
            </Dialog.Description>
            <div className="workout-share-tabs" role="tablist" aria-label="Share options">
              <button
                type="button"
                role="tab"
                aria-selected={tab === "link"}
                className={tab === "link" ? "is-active tone-teal" : undefined}
                onClick={() => { setTab("link"); setStatusMsg(""); }}
              >
                <Link2 size={14} /> Coach Link
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === "card"}
                className={tab === "card" ? "is-active tone-indigo" : undefined}
                onClick={() => { setTab("card"); setStatusMsg(""); }}
              >
                <ImageIcon size={14} /> Story Card
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === "ai"}
                className={tab === "ai" ? "is-active tone-purple" : undefined}
                onClick={() => { setTab("ai"); setStatusMsg(""); }}
              >
                <Sparkles size={14} /> Analyse AI
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === "export"}
                className={tab === "export" ? "is-active tone-cyan" : undefined}
                onClick={() => { setTab("export"); setStatusMsg(""); }}
              >
                <Download size={14} /> Export
              </button>
            </div>
          </div>

          <div className="quick-sheet-body" style={{ display: "grid", gap: ".9rem", alignContent: "start" }}>
            {statusMsg && (
              <div className="chart-takeaway is-good" role="status">
                <Check size={15} style={{ flexShrink: 0, marginTop: 2, color: "var(--teal)" }} />
                <span>{statusMsg}</span>
              </div>
            )}

            {tab === "card" && (
              <div style={{ display: "grid", gap: ".85rem" }}>
                <div className="split-row" style={{ flexWrap: "wrap", gap: ".5rem" }}>
                  <div className="silk-theme-seg" role="group" aria-label="Card format">
                    <button type="button" className={cardFormat === "story" ? "is-active" : undefined} onClick={() => setCardFormat("story")}>
                      Portrait Story
                    </button>
                    <button type="button" className={cardFormat === "square" ? "is-active" : undefined} onClick={() => setCardFormat("square")}>
                      Square
                    </button>
                  </div>
                  <div className="silk-theme-seg" role="group" aria-label="Card background">
                    <button type="button" className={cardBg === "dark" ? "is-active" : undefined} onClick={() => setCardBg("dark")}>
                      Dark
                    </button>
                    <button type="button" className={cardBg === "light" ? "is-active" : undefined} onClick={() => setCardBg("light")}>
                      Light
                    </button>
                    <button type="button" className={cardBg === "transparent" ? "is-active" : undefined} onClick={() => setCardBg("transparent")}>
                      Clear PNG
                    </button>
                  </div>
                </div>

                <canvas ref={canvasRef} style={{ display: "none" }} />
                {cardPreviewUrl && (
                  <div className="share-card-preview">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={cardPreviewUrl}
                      alt={`${report.metadata.title} share card preview`}
                      style={{ maxHeight: cardFormat === "story" ? 320 : 280 }}
                    />
                  </div>
                )}

                <div className="split-row" style={{ gap: ".5rem" }}>
                  <button
                    type="button"
                    className="btn-indigo wide"
                    onClick={() => void handleCardShareOrDownload("share")}
                  >
                    <Share2 size={16} /> Share Image
                  </button>
                  <button
                    type="button"
                    className="btn-cyan wide"
                    onClick={() => void handleCardShareOrDownload("download")}
                  >
                    <Download size={16} /> Download PNG
                  </button>
                </div>
              </div>
            )}

            {tab === "link" && (
              <div style={{ display: "grid", gap: ".85rem" }}>
                <div className="card" style={{ display: "grid", gap: ".4rem" }}>
                  <span className="eyebrow">Privacy permissions for this link</span>
                  <p style={{ fontSize: ".76rem", margin: 0 }}>
                    Enforced on the server across the web report, API, and CSV/JSON exports. Sensitive notes, markers &amp; recovery default to off.
                  </p>
                  {([
                    ["stats", "Performance stats", "Distance, time, pace/speed, elevation, calories"],
                    ["heartRate", "Heart rate & zones", "Avg/max HR, timeline & Z1–Z5 breakdown"],
                    ["cadence", "Cadence & running dynamics", "Step cadence, stride length, oscillation, GCT"],
                    ["splits", "Splits table", "Distance interval splits"],
                    ["notes", "Workout notes", "RPE, fatigue, terrain, weather & athlete comments"],
                    ["markers", "Workout event markers", "Timeline annotations & pacing notes"],
                    ["discomfort", "Discomfort markers (0–10)", "Include discomfort categories and severity"],
                    ["body", "Body weight context", "Latest weight measurement on or before workout day"],
                    ["recovery", "Sleep duration context", "Same-day sleep total"],
                  ] as [keyof WorkoutSharePermissions, string, string][]).map(([key, titleText, subText]) => {
                    const checked = perms[key];
                    const disabled = key === "discomfort" && !perms.markers;
                    return (
                      <div key={key} className="silk-toggle-row" style={{ paddingInline: 0, minHeight: 42, opacity: disabled ? 0.5 : 1 }}>
                        <span className="silk-toggle-copy">
                          <strong>{titleText}</strong>
                          <small>{subText}</small>
                        </span>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={checked}
                          aria-label={titleText}
                          disabled={disabled}
                          className="silk-switch"
                          onClick={() => setPerms((p) => ({ ...p, [key]: !p[key] }))}
                        >
                          <span className="silk-switch-thumb" aria-hidden="true" />
                        </button>
                      </div>
                    );
                  })}
                </div>

                {hasSensitiveEnabled && (
                  <div className="chart-takeaway is-warn">
                    <ShieldAlert size={16} style={{ flexShrink: 0, marginTop: 2, color: "var(--amber)" }} />
                    <span>
                      Anyone with this link can view the enabled notes, markers, discomfort scores, or health context without signing in.
                    </span>
                  </div>
                )}

                <div className="input-grid">
                  <label>
                    Recipient label (optional)
                    <input
                      type="text"
                      placeholder="e.g. Running coach / Physio"
                      value={label}
                      maxLength={120}
                      onChange={(e) => setLabel(e.target.value)}
                    />
                  </label>
                  <label>
                    Link expiration
                    <select value={expiry} onChange={(e) => setExpiry(e.target.value as "7d" | "30d" | "never")}>
                      <option value="7d">Expires in 7 days</option>
                      <option value="30d">Expires in 30 days</option>
                      <option value="never">Permanent until revoked</option>
                    </select>
                  </label>
                </div>

                <button
                  type="button"
                  className="btn-teal wide"
                  disabled={shareBusy}
                  onClick={() => void handleCreateLink()}
                >
                  <Link2 size={16} /> {shareBusy ? "Creating secure link…" : "Create & Copy Coaching Link"}
                </button>

                {shares.length > 0 && (
                  <div style={{ display: "grid", gap: ".5rem" }}>
                    <span className="eyebrow">Active &amp; past links</span>
                    {shares.map((sh) => {
                      const shareUrl = `${typeof window !== "undefined" ? window.location.origin : ""}/share/workout/${sh.token}`;
                      return (
                        <div key={sh.token} className="card" style={{ display: "grid", gap: ".45rem", padding: ".7rem .8rem" }}>
                          <div className="split-row">
                            <strong style={{ fontSize: ".86rem" }}>{sh.label || "Coaching report link"}</strong>
                            <span className={`pill ${sh.active ? "teal-soft" : "danger-soft"}`}>
                              {sh.revokedAt ? "Revoked" : !sh.active ? "Expired" : sh.expiresAt ? `Until ${sh.expiresAt.slice(0, 10)}` : "Permanent"}
                            </span>
                          </div>
                          {sh.active && (
                            <div className="button-row" style={{ marginTop: 0 }}>
                              <button
                                type="button"
                                className="btn-indigo compact"
                                onClick={() => void copyText(shareUrl, "Coaching link copied.")}
                              >
                                <Copy size={13} /> Copy
                              </button>
                              <a
                                className="btn-cyan compact"
                                href={`/share/workout/${sh.token}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                style={{ textDecoration: "none", display: "inline-flex", alignItems: "center", gap: ".32rem", padding: ".4rem .75rem", borderRadius: 12, fontSize: ".8rem", fontWeight: 650 }}
                              >
                                <ExternalLink size={13} /> Preview
                              </a>
                              <button
                                type="button"
                                className="danger compact"
                                onClick={() => {
                                  void onRevokeShare(sh.token).then((ok) => {
                                    if (ok) setStatusMsg("Share link revoked immediately.");
                                  });
                                }}
                              >
                                <Trash2 size={13} /> Revoke
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {tab === "ai" && (
              <div style={{ display: "grid", gap: ".85rem" }}>
                <div style={{ display: "grid", gap: ".4rem" }}>
                  <span className="eyebrow">Analysis objective</span>
                  <div className="reminder-preset-row">
                    {AI_ANALYSIS_TEMPLATES.map((tpl) => (
                      <button
                        key={tpl.id}
                        type="button"
                        className={templateId === tpl.id ? "btn-purple compact" : "reminder-preset-btn"}
                        onClick={() => setTemplateId(tpl.id)}
                      >
                        {tpl.label}
                      </button>
                    ))}
                  </div>
                </div>

                {templateId === "custom" && (
                  <label>
                    Your coaching question
                    <textarea
                      rows={3}
                      placeholder="e.g. Why did my pace fade around 25 minutes?"
                      value={customQuestion}
                      onChange={(e) => setCustomQuestion(e.target.value)}
                    />
                  </label>
                )}

                <label>
                  Prompt preview
                  <textarea rows={4} readOnly value={promptText} style={{ fontSize: ".8rem" }} />
                </label>

                <div className="split-row" style={{ gap: ".5rem", flexWrap: "wrap" }}>
                  <button
                    type="button"
                    className="btn-indigo"
                    style={{ flex: 1 }}
                    onClick={() => void copyText(promptText, "Coaching prompt copied.")}
                  >
                    <Copy size={15} /> Copy Prompt
                  </button>
                  <button
                    type="button"
                    className="btn-teal"
                    style={{ flex: 1 }}
                    onClick={() =>
                      void copyText(`${promptText}\n\n${buildCompactTextSummary(report)}`, "Prompt and compact workout summary copied.")
                    }
                  >
                    <Copy size={15} /> Copy Summary + Prompt
                  </button>
                </div>

                <div className="split-row" style={{ gap: ".5rem", flexWrap: "wrap" }}>
                  <div className="silk-theme-seg" role="group" aria-label="JSON resolution">
                    <button type="button" className={jsonMode === "summary" ? "is-active" : undefined} onClick={() => setJsonMode("summary")}>
                      Summary JSON
                    </button>
                    <button type="button" className={jsonMode === "full" ? "is-active" : undefined} onClick={() => setJsonMode("full")}>
                      Full Stream JSON
                    </button>
                  </div>
                  <button
                    type="button"
                    className="btn-purple compact"
                    onClick={() => {
                      triggerBlobDownload(
                        `${filenameBase}-${jsonMode}.json`,
                        JSON.stringify(buildAiJsonExport(report, jsonMode), null, 2),
                        "application/json",
                      );
                      setStatusMsg(`Downloaded ${jsonMode} AI-ready JSON.`);
                    }}
                  >
                    <Download size={14} /> Download AI JSON
                  </button>
                </div>

                <div style={{ display: "grid", gap: ".4rem" }}>
                  <span className="eyebrow">Open in AI platform (copies prompt + summary)</span>
                  <div className="split-row" style={{ gap: ".45rem", flexWrap: "wrap" }}>
                    <a
                      href={buildAiLaunchUrl("chatgpt", combinedAiText)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn-teal download-link-btn"
                      style={{ flex: 1 }}
                      onClick={() => copyForAiLaunch("ChatGPT")}
                    >
                      ChatGPT <ExternalLink size={13} />
                    </a>
                    <a
                      href={buildAiLaunchUrl("claude", combinedAiText)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn-amber download-link-btn"
                      style={{ flex: 1 }}
                      onClick={() => copyForAiLaunch("Claude")}
                    >
                      Claude <ExternalLink size={13} />
                    </a>
                    <a
                      href={buildAiLaunchUrl("gemini", combinedAiText)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn-cyan download-link-btn"
                      style={{ flex: 1 }}
                      onClick={() => copyForAiLaunch("Gemini")}
                    >
                      Gemini <ExternalLink size={13} />
                    </a>
                  </div>
                </div>
              </div>
            )}

            {tab === "export" && (
              <div style={{ display: "grid", gap: ".75rem" }}>
                <p style={{ fontSize: ".82rem", margin: 0 }}>
                  Self-contained, provider-independent exports with explicit units, provenance, and sample aggregation metadata.
                </p>
                <div className="quicklog-grid">
                  <button
                    type="button"
                    className="btn-indigo"
                    onClick={() => {
                      triggerBlobDownload(`${filenameBase}.csv`, buildWorkoutCsv(report), "text/csv;charset=utf-8");
                      setStatusMsg("CSV downloaded.");
                    }}
                  >
                    <Download size={16} /> Export CSV
                  </button>
                  <button
                    type="button"
                    className="btn-purple"
                    onClick={() => {
                      triggerBlobDownload(
                        `${filenameBase}-full.json`,
                        JSON.stringify(buildAiJsonExport(report, "full"), null, 2),
                        "application/json",
                      );
                      setStatusMsg("Full JSON downloaded.");
                    }}
                  >
                    <Download size={16} /> JSON (Full)
                  </button>
                  <button
                    type="button"
                    className="btn-cyan"
                    onClick={() => {
                      triggerBlobDownload(
                        `${filenameBase}-summary.json`,
                        JSON.stringify(buildAiJsonExport(report, "summary"), null, 2),
                        "application/json",
                      );
                      setStatusMsg("Summary JSON downloaded.");
                    }}
                  >
                    <Download size={16} /> JSON (Summary)
                  </button>
                  <button
                    type="button"
                    className="btn-amber"
                    onClick={() => {
                      onOpenChange(false);
                      window.setTimeout(() => window.print(), 220);
                    }}
                  >
                    <Printer size={16} /> Save / Print PDF
                  </button>
                </div>
              </div>
            )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
