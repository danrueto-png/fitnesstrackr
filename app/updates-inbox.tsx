"use client";

import * as Dialog from "@radix-ui/react-dialog";
import { ArrowLeft, ArrowRight, Bell, CalendarDays, Link2, Share2, SlidersHorizontal, Sparkles } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { AiInsightNote, InsightDot } from "../components/metric-insight";
import { insightRetentionDays, insightTopics, isInsightRead, type AiInsights, type MetricInsight } from "../lib/insight-model";
import { addDays } from "../lib/nutrition-model";
import type { InboxUpdate, UpdateDestination } from "../lib/app-updates";

const dayFormatter = new Intl.DateTimeFormat("en-GB", {
  day: "numeric", month: "short", year: "numeric", timeZone: "UTC",
});

const tabs = ["Unread", "Read", "Insights"] as const;
type UpdatesTab = typeof tabs[number];

const destinations = {
  "insight-check-ins": { label: "Set up insights", icon: Sparkles },
  "connector-guide": { label: "Open connector guide", icon: Link2 },
  "calorie-burn": { label: "Calorie burn settings", icon: SlidersHorizontal },
  calendar: { label: "Open calendar", icon: CalendarDays },
  reminders: { label: "Set up reminders", icon: Bell },
  training: { label: "Open Training", icon: Share2 },
};

export function UpdatesInbox({ open, onOpenChange, onAction, insights, insightDay, onMarkInsightRead }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onAction: (destination: UpdateDestination) => void;
  insights?: AiInsights;
  insightDay: string;
  onMarkInsightRead: (insight: MetricInsight) => Promise<void>;
}) {
  const [updates, setUpdates] = useState<InboxUpdate[] | null>(null);
  const [mealRemindersEnabled, setMealRemindersEnabled] = useState<boolean | null>(null);
  const [reload, setReload] = useState(0);
  const [loadingError, setLoadingError] = useState(false);
  const [markingId, setMarkingId] = useState<string | null>(null);
  const [failedId, setFailedId] = useState<string | null>(null);
  const [tab, setTab] = useState<UpdatesTab>("Unread");
  const [insightFilter, setInsightFilter] = useState<"Unread" | "Read">("Unread");
  const tabsId = useId();
  const tabButtons = useRef<Partial<Record<UpdatesTab, HTMLButtonElement | null>>>({});
  const availableTabs = insights ? tabs : tabs.slice(0, 2);
  const activeTab = !insights && tab === "Insights" ? "Unread" : tab;
  const visibleUpdates = updates?.filter((update) => update.read === (activeTab === "Read"));
  const unread = updates?.filter((update) => !update.read).length ?? 0;
  const firstInsightDay = addDays(insightDay, 1 - insightRetentionDays);
  const recentInsights = insightTopics.flatMap((topic) => {
    const insight = insights?.[topic];
    return insight && insight.day >= firstInsightDay && insight.day <= insightDay
      ? [{ ...insight, topic }]
      : [];
  }).sort((a, b) => b.day.localeCompare(a.day) || b.savedAt.localeCompare(a.savedAt));
  const unreadInsights = recentInsights.filter((insight) => !isInsightRead(insight)).length;
  const visibleInsights = recentInsights.filter((insight) => isInsightRead(insight) === (insightFilter === "Read"));
  const totalUnread = unread + unreadInsights;

  useEffect(() => {
    const request = new AbortController();
    setLoadingError(false);
    void fetch("/api/updates", { cache: "no-store", signal: request.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error("Could not load updates.");
        const { updates: loaded, mealRemindersEnabled }: { updates: InboxUpdate[]; mealRemindersEnabled: boolean } = await response.json();
        if (request.signal.aborted) return;
        setMealRemindersEnabled(mealRemindersEnabled);
        setUpdates((current) => {
          const readIds = new Set(current?.filter((update) => update.read).map((update) => update.id));
          return loaded.map((update) => readIds.has(update.id) ? { ...update, read: true } : update);
        });
      }).catch(() => {
        if (!request.signal.aborted) setLoadingError(true);
      });
    return () => request.abort();
  }, [reload]);

  async function markRead(id: string, trigger: HTMLButtonElement, insight?: MetricInsight) {
    setMarkingId(id);
    setFailedId(null);
    try {
      if (insight) {
        await onMarkInsightRead(insight);
      } else {
        const response = await fetch("/api/updates", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id }),
        });
        if (!response.ok) throw new Error("Could not mark this update as read.");
        setUpdates((current) => current?.map((update) => update.id === id ? { ...update, read: true } : update) ?? null);
      }
      if (document.activeElement === trigger || document.activeElement === document.body) {
        tabButtons.current[activeTab]?.focus({ preventScroll: true });
      }
    } catch {
      setFailedId(id);
    } finally {
      setMarkingId(null);
    }
  }

  return (
    <Dialog.Root open={open} onOpenChange={(nextOpen) => {
      if (nextOpen) {
        setTab(unread === 0 && unreadInsights > 0 ? "Insights" : "Unread");
        setInsightFilter("Unread");
        setMealRemindersEnabled(null);
        setReload((current) => current + 1);
      }
      onOpenChange(nextOpen);
    }}>
      <Dialog.Trigger asChild>
        <button type="button" className="icon-btn updates-bell" aria-label={totalUnread ? `Open updates, ${totalUnread} unread` : "Open updates"}>
          <Bell size={18} aria-hidden="true" />
          {totalUnread > 0 && <span className="updates-count" aria-hidden="true">{totalUnread > 9 ? "9+" : totalUnread}</span>}
        </button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="quick-sheet-overlay" />
        <Dialog.Content className="updates-dialog" data-dashboard-back="updates" aria-describedby={undefined}>
          <header className="updates-header">
            <Dialog.Close asChild>
              <button type="button" className="updates-back"><ArrowLeft size={18} aria-hidden="true" /> Back</button>
            </Dialog.Close>
            <Dialog.Title>Updates</Dialog.Title>
          </header>
          <div className="updates-tabs" role="tablist" aria-label="Updates and insights" onKeyDown={(event) => {
            const current = availableTabs.indexOf(activeTab);
            let next = current;
            if (event.key === "Home") next = 0;
            else if (event.key === "End") next = availableTabs.length - 1;
            else if (event.key === "ArrowLeft") next = (current + availableTabs.length - 1) % availableTabs.length;
            else if (event.key === "ArrowRight") next = (current + 1) % availableTabs.length;
            else return;
            event.preventDefault();
            const nextTab = availableTabs[next];
            setTab(nextTab);
            tabButtons.current[nextTab]?.focus();
          }}>
            {availableTabs.map((name) => (
              <button key={name} type="button" role="tab" id={`${tabsId}-${name}`}
                ref={(element) => { tabButtons.current[name] = element; }}
                aria-selected={activeTab === name} aria-controls={`${tabsId}-panel`} tabIndex={activeTab === name ? 0 : -1}
                onClick={() => setTab(name)}>
                {name === "Insights" && <img src="/openai-blossom.svg" width={23} height={23} alt="" />}
                {name}
                {name === "Unread" && unread > 0 && <span aria-hidden="true">{unread}</span>}
                {name === "Insights" && unreadInsights > 0 && <InsightDot className="updates-insight-dot" />}
              </button>
            ))}
          </div>
          <div className="updates-list" id={`${tabsId}-panel`} role="tabpanel" aria-labelledby={`${tabsId}-${activeTab}`}>
            {activeTab === "Insights" && <>
              <div className="updates-insight-filters" role="group" aria-label="Filter insights">
                <button type="button" className="secondary compact" aria-pressed={insightFilter === "Unread"} onClick={() => setInsightFilter("Unread")}>Unread{unreadInsights > 0 && <InsightDot />}</button>
                <button type="button" className="secondary compact" aria-pressed={insightFilter === "Read"} onClick={() => setInsightFilter("Read")}>Read</button>
              </div>
              {visibleInsights.length > 0 && (
                <div className="updates-insight-list">
                  {visibleInsights.map((insight) => (
                    <AiInsightNote insight={insight} dismissible={false} key={insight.id}>
                      {insightFilter === "Unread" && <div className="updates-actions updates-insight-actions">
                        <button type="button" className="updates-read" aria-label={`Mark as read — ${insight.title ?? insight.topic}`}
                          disabled={markingId !== null} onClick={(event) => void markRead(insight.id, event.currentTarget, insight)}>
                          {markingId === insight.id ? "Saving…" : "Mark as read"}
                        </button>
                      </div>}
                      {failedId === insight.id && <p className="updates-error" role="alert">Could not mark this insight as read. Try again.</p>}
                    </AiInsightNote>
                  ))}
                </div>
              )}
              {visibleInsights.length === 0 && <p className="updates-notice" role="status">{insightFilter === "Read" ? "No read insights yet." : "No unread insights."}</p>}
            </>}
            {activeTab !== "Insights" && <>
              {loadingError && (
                <div className="updates-notice">
                  <p role="status">Could not load updates.</p>
                  <button type="button" className="secondary compact" onClick={() => setReload((current) => current + 1)}>Retry</button>
                </div>
              )}
              {!updates && !loadingError && <p className="updates-notice" role="status">Loading updates…</p>}
              {visibleUpdates?.length === 0 && <p className="updates-notice" role="status">
                {activeTab === "Read" ? "No read updates yet." : "You’re all caught up."}
              </p>}
              {activeTab === "Unread" && mealRemindersEnabled === false && (
                <aside className="updates-reminder" aria-labelledby="updates-reminder-heading">
                  <Bell size={18} aria-hidden="true" />
                  <div>
                    <h3 id="updates-reminder-heading">A reminder to log your meals</h3>
                    <p>Start with 6:30 pm in your account timezone. You can change the time or add more in Settings.</p>
                    <button type="button" className="updates-action" onClick={() => {
                      onOpenChange(false);
                      onAction("reminders");
                    }}>Set up reminders <ArrowRight size={15} aria-hidden="true" /></button>
                  </div>
                </aside>
              )}
              {visibleUpdates?.map((update) => {
                const { action } = update;
                const { label, icon: Icon } = destinations[action];
                return (
                  <article className="updates-message" data-topic={action} data-unread={!update.read} key={update.id}>
                    <div className="updates-message-heading">
                      <span className="updates-topic-icon"><Icon size={18} aria-hidden="true" /></span>
                      <div>
                        <div className="updates-meta">
                          <span>{action === "connector-guide" ? "ChatGPT setup" : update.read ? "Product update" : "New update"}</span>
                          <time dateTime={update.day}>{dayFormatter.format(new Date(update.day))}</time>
                          {!update.read && <span className="updates-unread" aria-label="Unread" />}
                        </div>
                        <h3>{update.title}</h3>
                      </div>
                    </div>
                    <p className="updates-summary">{update.details[0]}</p>
                    {update.details.length > 1 && (
                      <details className="updates-details">
                        <summary>{action === "insight-check-ins" ? "How to set it up" : "What changed"}</summary>
                        <ul className="settings-compact-bullets">
                          {update.details.slice(1).map((detail) => <li key={detail}>{detail}</li>)}
                        </ul>
                      </details>
                    )}
                    <div className="updates-actions">
                      <button type="button" className="updates-action" onClick={() => {
                        onOpenChange(false);
                        onAction(action);
                      }}>
                        {label} <ArrowRight size={15} aria-hidden="true" />
                      </button>
                      {!update.read && <button type="button" className="updates-read" disabled={markingId !== null}
                        aria-label={`Mark as read — ${update.title}`} onClick={(event) => void markRead(update.id, event.currentTarget)}>
                        {markingId === update.id ? "Saving…" : "Mark as read"}
                      </button>}
                    </div>
                    {failedId === update.id && <p className="updates-error" role="alert">Could not mark this update as read. Try again.</p>}
                  </article>
                );
              })}
            </>}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
