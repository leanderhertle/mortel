import { CornerDownLeft, PenLine } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Kbd } from "@/components/ui";
import { entries } from "@/lib/repo";
import { cn } from "@/lib/utils";

/**
 * Das Kritzelfeld. Enter speichert sofort (Shift+Enter = neue Zeile).
 * Der Text landet unverändert im Logbuch, die KI sortiert danach.
 */
export function CaptureBox({
  onSaved,
  onCancel,
  autoFocus,
  variant = "inline",
  topicId,
  placeholder = "kurz reinkritzeln, ich sortier das …",
}: {
  onSaved?: (id: number) => void;
  onCancel?: () => void;
  autoFocus?: boolean;
  variant?: "inline" | "float";
  topicId?: number | null;
  placeholder?: string;
}) {
  const [text, setText] = useState("");
  const [saved, setSaved] = useState(false);
  const ref = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (autoFocus) setTimeout(() => ref.current?.focus(), 30);
  }, [autoFocus]);

  // automatisch mitwachsen
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = Math.min(el.scrollHeight, 220) + "px";
  }, [text]);

  async function save() {
    const t = text.trim();
    if (!t) return;
    const id = await entries.create({
      original: t,
      topic_id: topicId ?? null,
      source: variant === "float" ? "schnellerfassung" : "erfassen",
      ai_state: topicId ? "uebernommen" : "neu",
    });
    setText("");
    setSaved(true);
    setTimeout(() => setSaved(false), 1600);
    onSaved?.(id);
  }

  const float = variant === "float";
  return (
    <div
      className={cn(
        "border border-line bg-card",
        float ? "rounded-[18px] px-4 py-3.5 shadow-[0_24px_60px_#000c] animate-pop" : "rounded-2xl px-4 pb-2.5 pt-3",
      )}
    >
      <div className="flex items-start gap-3">
        {float && <PenLine size={20} className="mt-1.5 shrink-0 text-acc" />}
        <textarea
          ref={ref}
          rows={1}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              save();
            }
            if (e.key === "Escape") onCancel?.();
          }}
          placeholder={placeholder}
          className={cn(
            "font-hand w-full resize-none bg-transparent leading-[1.25] text-ink outline-none focus-visible:outline-none placeholder:text-dim",
            float ? "text-[1.85rem]" : "text-[1.6rem]",
          )}
        />
        {float && (
          <span className="mt-2 shrink-0">
            <Kbd>Enter</Kbd>
          </span>
        )}
      </div>
      {!float && (
        <div className="mt-1.5 flex items-center justify-between text-[0.86rem] text-dim">
          <span className={cn("transition-colors", saved && "text-ok")}>
            {saved ? "✓ Gespeichert, wird gleich einsortiert" : topicId ? "Landet direkt in diesem Thema" : "Wird automatisch einem Thema zugeordnet"}
          </span>
          {text.trim() ? (
            <button onClick={save} className="flex items-center gap-1.5 rounded-lg px-2 py-0.5 text-acc hover:bg-hover">
              Speichern <CornerDownLeft size={13} />
            </button>
          ) : (
            <span className="flex items-center gap-1">
              <Kbd>Strg</Kbd> <Kbd>K</Kbd> Suchen
            </span>
          )}
        </div>
      )}
      {float && (
        <div className={cn("mt-1.5 pl-8 text-[0.86rem]", saved ? "text-ok" : "text-dim")}>
          {saved ? "✓ Gespeichert. Wird gleich einsortiert." : "Esc schließt · Shift+Enter neue Zeile · landet sofort im Logbuch"}
        </div>
      )}
    </div>
  );
}
