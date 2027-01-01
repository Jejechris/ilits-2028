"use client";

import { useActionState, useEffect, useId, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { FormNotice } from "@/components/form-notice";
import type { EventCommand, EventScope } from "@/modules/events/types";
import { saveEvent } from "./actions";

export interface Field {
  key: string;
  label: string;
  value?: string | null;
  length?: number;
  optional?: boolean;
  type?: "datetime-local" | "date" | "text" | "number";
  min?: number;
  max?: number;
  choices?: Array<{ id: string; name: string }>;
}

export function EventForm({ scope, command, request, label, fields = [], hidden = {}, progress = false }: {
  scope: EventScope; command: EventCommand; request: string; label: string;
  fields?: Field[]; hidden?: Record<string, string>; progress?: boolean;
}) {
  const [state, action, pending] = useActionState(saveEvent.bind(null, scope, command), { request });
  const revision = `${state.request}:${state.attempt ?? 0}`;
  const [selection, setSelection] = useState<{ revision: string; value: string }>();
  const selected = selection?.revision === revision ? selection.value : state.values?.progress_mode;
  const router = useRouter();
  const [refreshing, startTransition] = useTransition();
  const lastRefreshed = useRef<string | undefined>(undefined);
  const base = useId();
  useEffect(() => {
    if (!state.message || lastRefreshed.current === revision) return;
    lastRefreshed.current = revision;
    window.dispatchEvent(new CustomEvent("ilits:event-form-saved"));
    startTransition(() => {
      const search = new URLSearchParams(window.location.search);
      if (search.has("open")) {
        if (command === "EVENT_DATE_SET") {
          const currentView = search.get("view");
          router.replace(currentView ? `?view=${encodeURIComponent(currentView)}` : window.location.pathname);
        } else {
          const destination = command === "RUNDOWN_SAVE" ? "rundown#event-rundown"
            : command.startsWith("STATION_") ? "lapangan#event-stations" : "tugas#event-progress";
          router.replace(`?view=${destination}`);
        }
      } else {
        router.refresh();
      }
    });
  }, [state.message, revision, command, router]);

  return (
    <form action={action} className="team-form event-form">
      {Object.entries(hidden).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)}
      {progress && (
        <fieldset key={revision} className="event-progress-options">
          <legend>Progres yang diajukan</legend>
          <div className="event-options">
            {["0", "25", "50", "75", "100", "custom"].map((value) => (
              <label key={value}>
                <input type="radio" name="progress_mode" value={value} required
                  checked={selected === value} onChange={() => setSelection({ revision, value })} />
                <span>{value === "custom" ? "Kustom" : `${value}%`}</span>
              </label>
            ))}
          </div>
          {selected === "custom" && (
            <div className="team-field event-custom">
              <label htmlFor={base + "custom"}>Progres kustom (%)</label>
              <input id={base + "custom"} name="custom_progress" type="number" min={0} max={100} step={1}
                defaultValue={state.values?.custom_progress} required />
            </div>
          )}
        </fieldset>
      )}
      {fields.length > 0 && (
        <div className="team-fields" key={revision + "fields"}>
          {fields.map((field) => {
            const id = base + field.key;
            const value = state.values?.[field.key] ?? field.value ?? "";
            return (
              <div className="team-field" key={field.key}>
                <label htmlFor={id}>{field.label}</label>
                {field.choices ? (
                  <select id={id} name={field.key} defaultValue={value} required={!field.optional}>
                    <option value="">{field.optional ? "Tanpa pilihan" : "Pilih"}</option>
                    {field.choices.map((choice) => <option key={choice.id} value={choice.id}>{choice.name}</option>)}
                  </select>
                ) : field.length === 500 ? (
                  <textarea id={id} name={field.key} defaultValue={value} required={!field.optional} rows={2} maxLength={500} />
                ) : (
                  <input id={id} name={field.key} defaultValue={value} required={!field.optional}
                    maxLength={field.length ?? 120} type={field.type ?? "text"}
                    min={field.min} max={field.max} />
                )}
              </div>
            );
          })}
        </div>
      )}
      <FormNotice error={state.error} message={state.message} revision={state.attempt} />
      <button disabled={pending || refreshing} className={command === "STATION_CHECK" || hidden.approve === "false" ? "secondary" : "primary"}>
        {pending ? "Menyimpan…" : label}
      </button>
    </form>
  );
}
