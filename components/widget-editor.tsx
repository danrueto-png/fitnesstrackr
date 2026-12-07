"use client";

import * as Dialog from "@radix-ui/react-dialog";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowLeft, Check, ChevronDown, GripVertical, Plus, X } from "lucide-react";
import { closestCenter, DndContext, pointerWithin, PointerSensor, useSensor, useSensors } from "@dnd-kit/core";
import { arrayMove, rectSortingStrategy, SortableContext, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import type { WidgetCatalogEntry, WidgetItem } from "../lib/widget-layout";

interface WidgetEditorProps {
  title: string;
  catalog: WidgetCatalogEntry[];
  initial: WidgetItem[];
  defaults: WidgetItem[];
  previews: Record<string, ReactNode>;
  grid?: boolean;
  isWide?: (id: string) => boolean;
  onSave: (value: WidgetItem[] | null) => Promise<void>;
  onBack: () => void;
}

const dragHintKey = "fitnesstrackr:widget-drag-hint-dismissed";

function SortableWidget({ id, label, preview, wide, disabled, canMove, removing, openMove, remove }: {
  id: string; label: string; preview: ReactNode; wide?: boolean;
  disabled: boolean; canMove: boolean; removing: boolean; openMove: (trigger: HTMLButtonElement) => void;
  remove: (card: HTMLDivElement | null, trigger: HTMLButtonElement) => void;
}) {
  const card = useRef<HTMLDivElement>(null);
  const { listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging, isOver } = useSortable({ id, disabled: disabled || !canMove });

  return (
    <li ref={setNodeRef} className={wide ? "widget-preview-item is-wide" : "widget-preview-item"}
      data-drop-target={isOver && !isDragging ? "true" : undefined}
      style={{ transform: CSS.Translate.toString(transform), transition, zIndex: isDragging || removing ? 2 : undefined }}>
      <div className="widget-preview-controls">
        <button {...listeners} ref={setActivatorNodeRef} type="button" disabled={disabled || !canMove}
          className="secondary widget-drag-handle" data-swipe-ignore aria-label={`Move ${label}`} aria-haspopup="dialog"
          onClick={(event) => openMove(event.currentTarget)}>
          <GripVertical size={17} aria-hidden="true" />
          Move
        </button>
        <button type="button" className="secondary widget-remove" aria-label={`Remove ${label}`} disabled={disabled}
          onClick={(event) => remove(card.current, event.currentTarget)}>
          <X size={17} aria-hidden="true" />
        </button>
      </div>
      <div className="widget-preview-content" ref={card} inert>{preview}</div>
    </li>
  );
}

export function WidgetEditor({ title, catalog, initial, defaults, previews, grid, isWide, onSave, onBack }: WidgetEditorProps) {
  const [draft, setDraft] = useState<WidgetItem[] | null>(initial);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [announcement, setAnnouncement] = useState("");
  const [inventoryOpen, setInventoryOpen] = useState(false);
  const [pickerIds, setPickerIds] = useState<string[]>([]);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [showDragHint, setShowDragHint] = useState(false);
  const [movingId, setMovingId] = useState<string | null>(null);
  const [moveOpen, setMoveOpen] = useState(false);
  const moveTrigger = useRef<HTMLButtonElement>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const inventory = useRef<HTMLButtonElement>(null);
  const pickerTrigger = useRef<HTMLButtonElement>(null);
  const removalAnimation = useRef<Animation | null>(null);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    try { setShowDragHint(localStorage.getItem(dragHintKey) !== "1"); } catch { setShowDragHint(true); }
    return () => { mounted.current = false; removalAnimation.current?.cancel(); };
  }, []);

  const items = draft ?? defaults;
  const visible = items.filter(({ id, visible }) => visible && previews[id]).map(({ id }) => id);
  const addable = items.filter(({ id, visible }) => !visible && previews[id]);
  const unavailable = catalog.filter(({ id }) => !previews[id]);
  const pickerGroups = new Map<string, typeof catalog>();
  for (const widget of catalog) {
    if (!pickerIds.includes(widget.id) || !previews[widget.id]) continue;
    const group = widget.group ?? "";
    if (!pickerGroups.has(group)) pickerGroups.set(group, []);
    pickerGroups.get(group)?.push(widget);
  }
  const labels = new Map(catalog.map(({ id, label }) => [id, label]));
  const movingIndex = movingId == null ? -1 : visible.indexOf(movingId);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 7 } }));

  function move(id: string, target: string) {
    if (id === target) return;
    const from = items.findIndex((item) => item.id === id);
    const to = items.findIndex((item) => item.id === target);
    if (from < 0 || to < 0) return;
    setDraft(arrayMove(items, from, to));
    setAnnouncement(`${labels.get(id)} moved to position ${visible.indexOf(target) + 1} of ${visible.length}.`);
  }

  function setVisibility(id: string, visible: boolean) {
    setDraft((current) => (current ?? defaults).map((item) => item.id === id ? { ...item, visible } : item));
    setAnnouncement(visible ? `${labels.get(id)} added.` : `${labels.get(id)} moved to Add widgets.`);
  }

  function openPicker(trigger: HTMLButtonElement) {
    pickerTrigger.current = trigger;
    setPickerIds(addable.map(({ id }) => id));
    setInventoryOpen(true);
  }

  function removeWidget(id: string, card: HTMLDivElement | null, trigger: HTMLButtonElement) {
    if (removalAnimation.current) return;
    const restoreFocus = document.activeElement === trigger;
    const finish = () => {
      removalAnimation.current = null;
      if (!mounted.current) return;
      setRemovingId(null);
      setVisibility(id, false);
      if (restoreFocus) requestAnimationFrame(() => {
        if (document.activeElement === trigger || document.activeElement === document.body) addButton.current?.focus({ preventScroll: true });
      });
    };
    if (!card?.animate || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      finish();
      return;
    }

    const from = card.getBoundingClientRect();
    const destination = inventory.current?.getBoundingClientRect();
    const viewportBottom = window.visualViewport?.height ?? window.innerHeight;
    const fromY = from.top + from.height / 2;
    const destinationVisible = destination && destination.top < viewportBottom;
    const dx = destinationVisible ? destination.left + destination.width / 2 - (from.left + from.width / 2) : 0;
    const dy = (destinationVisible ? destination.top + destination.height / 2 : viewportBottom) - fromY;
    setRemovingId(id);
    const animation = card.animate([
      { transform: "translate(0, 0) scale(1)", opacity: 1 },
      { transform: `translate(${dx}px, ${Math.max(34, Math.min(dy, 280))}px) scale(.34)`, opacity: 0 },
    ], { duration: 235, easing: "cubic-bezier(.35, 0, .45, 1)", fill: "forwards" });
    removalAnimation.current = animation;
    void animation.finished.then(finish, finish);
  }

  async function save() {
    if (removalAnimation.current) return;
    setSaving(true);
    setError("");
    try {
      await onSave(draft);
      if (mounted.current) onBack();
    } catch {
      if (!mounted.current) return;
      setError("Couldn’t save your widgets. Try again.");
      setSaving(false);
    }
  }

  return (
    <section className="widget-editor" aria-labelledby="widget-editor-heading">
      <div className="page-header sticky-subpage-header">
        <button type="button" className="secondary compact" disabled={saving} onClick={onBack}>
          <ArrowLeft size={16} aria-hidden="true" /> Back
        </button>
        <div className="header-actions">
          <button type="button" ref={addButton} className="secondary compact" disabled={saving || removingId !== null}
            onClick={(event) => openPicker(event.currentTarget)}><Plus size={15} aria-hidden="true" /> Add widgets</button>
          <button type="button" className="compact" disabled={saving || removingId !== null} onClick={() => void save()}>
            {saving ? "Saving…" : "Done"}
          </button>
        </div>
      </div>
      <div className="widget-editor-intro">
        <h1 id="widget-editor-heading">Edit {title} widgets</h1>
        {showDragHint && visible.length > 1 && <div className="widget-drag-tip">
          <GripVertical size={18} aria-hidden="true" />
          <p>Hold the six dots to drag a card. Tap Move to choose a spot.</p>
          <button type="button" className="secondary icon-btn" aria-label="Dismiss widget editing tip" onClick={() => {
            setShowDragHint(false);
            try { localStorage.setItem(dragHintKey, "1"); } catch { /* This editor can still dismiss the tip. */ }
          }}><X size={16} aria-hidden="true" /></button>
        </div>}
      </div>
      <p className="sr-only" role="status">{announcement}</p>
      {error && <p role="alert" className="feedback toast-error">{error}</p>}
      {visible.length > 0 ? (
        <DndContext id={`edit-${title.toLowerCase()}-widgets`} sensors={sensors} collisionDetection={(args) => {
          const pointedAt = pointerWithin(args);
          return pointedAt.length ? pointedAt : closestCenter(args);
        }}
          onDragEnd={({ active, over }) => { if (over) move(String(active.id), String(over.id)); }}>
          <SortableContext items={visible} strategy={grid ? rectSortingStrategy : verticalListSortingStrategy}>
            <ul className={`widget-preview-grid${grid ? " is-two-column" : ""}`} aria-label={`${title} layout preview`}>
              {visible.map((id) => <SortableWidget key={id} id={id} label={labels.get(id) ?? id}
                preview={previews[id]} wide={isWide?.(id)} disabled={saving || removingId === id} removing={removingId === id}
                canMove={visible.length > 1 && removingId === null}
                openMove={(trigger) => { moveTrigger.current = trigger; setMovingId(id); setMoveOpen(true); }}
                remove={(card, trigger) => removeWidget(id, card, trigger)} />)}
            </ul>
          </SortableContext>
        </DndContext>
      ) : <p className="empty">Use Add widgets to choose what appears here.</p>}
      <button type="button" ref={inventory} className="secondary widget-inventory-link" disabled={saving || removingId !== null}
        onClick={(event) => openPicker(event.currentTarget)}>
        <Plus size={17} aria-hidden="true" /> Available widgets
        <span>{addable.length} to add</span>
      </button>
      <button type="button" className="secondary compact widget-reset" disabled={saving || removingId !== null} onClick={() => setDraft(null)}>
        Reset to defaults
      </button>
      <Dialog.Root open={inventoryOpen} onOpenChange={setInventoryOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className="quick-sheet-overlay" />
          <Dialog.Content className="quick-sheet quick-sheet-launcher widget-picker" aria-describedby={undefined}
            onCloseAutoFocus={(event) => { event.preventDefault(); pickerTrigger.current?.focus({ preventScroll: true }); }}>
            <header className="quick-sheet-header">
              <div className="split-row">
                <Dialog.Title>Add widgets</Dialog.Title>
                <Dialog.Close asChild><button type="button" className="secondary icon-btn" aria-label="Close widget picker"><X size={18} aria-hidden="true" /></button></Dialog.Close>
              </div>
            </header>
            <div className="quick-sheet-body widget-picker-body">
              {[...pickerGroups].map(([group, widgets]) => (
                <section key={group} className="widget-picker-group">
                  {group && <h3>{group}</h3>}
                  <ul>
                    {widgets.map(({ id, label }) => {
                      const added = visible.includes(id);
                      return <li key={id}>
                        <button type="button" className="widget-picker-option" data-added={added} aria-disabled={added}
                          aria-label={added ? `${label} added` : `Add ${label}`} onClick={() => { if (!added) setVisibility(id, true); }}>
                          <span>{label}</span>
                          {added ? <Check size={18} aria-hidden="true" /> : <Plus size={18} aria-hidden="true" />}
                        </button>
                      </li>;
                    })}
                  </ul>
                </section>
              ))}
              {pickerGroups.size === 0 && <p className="widget-picker-empty">You’ve added all the widgets available for {title}.</p>}
              {unavailable.length > 0 && <details className="widget-picker-unavailable">
                <summary>Needs data <ChevronDown size={16} aria-hidden="true" /></summary>
                <ul>{unavailable.map(({ id, label }) => <li key={id}>{label}</li>)}</ul>
              </details>}
              <p className="sr-only" role="status">{announcement}</p>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
      <Dialog.Root open={moveOpen && movingIndex !== -1} onOpenChange={setMoveOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className="quick-sheet-overlay" />
          <Dialog.Content className="quick-sheet quick-sheet-launcher widget-move-sheet" aria-describedby={undefined}
            onCloseAutoFocus={(event) => { event.preventDefault(); moveTrigger.current?.focus({ preventScroll: true }); }}>
            <header className="quick-sheet-header">
              <div className="split-row">
                <Dialog.Title>Move {movingId && labels.get(movingId)}</Dialog.Title>
                <Dialog.Close asChild><button type="button" className="secondary compact">Cancel</button></Dialog.Close>
              </div>
            </header>
            <div className="quick-sheet-body widget-move-options">
              {visible.map((target, index) => target !== movingId && (
                <button key={target} type="button" className="secondary" onClick={() => {
                  if (movingId) move(movingId, target);
                  setMoveOpen(false);
                }}>{index < movingIndex ? "Before" : "After"} {labels.get(target) ?? target}</button>
              ))}
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </section>
  );
}
