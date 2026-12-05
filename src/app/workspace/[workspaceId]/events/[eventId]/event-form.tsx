"use client";

import { useActionState, useId, useState } from "react";
import type { EventCommand, EventScope } from "@/modules/events/types";
import { saveEvent } from "./actions";

export interface Field {
  key: string;
  label: string;
  value?: string | null;
  length?: number;
  optional?: boolean;
  type?: "datetime-local" | "text";
  choices?: Array<{ id: string; name: string }>;
}

export function EventForm({ scope, command, request, label, fields = [], hidden = {}, progress = false }: {
  scope: EventScope; command: EventCommand; request: string; label: string;
  fields?: Field[]; hidden?: Record<string, string>; progress?: boolean;
}) {
  const [state, action, pending] = useActionState(saveEvent.bind(null, scope, command), { request });
  const [customRequest, setCustomRequest] = useState<string>();
  const base = useId();

  return (
    <form action={action} className="team-form event-form">
      {Object.entries(hidden).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)}
      {progress && (
        <fieldset key={state.request} className="event-progress-options">
          <legend>Progres yang diajukan</legend>
          <div className="event-options">
            {["0", "25", "50", "75", "100", "custom"].map((value) => (
              <label key={value}>
                <input type="radio" name="progress_mode" value={value} required
                  onChange={() => setCustomRequest(value === "custom" ? state.request : undefined)} />
                <span>{value === "custom" ? "Kustom" : `${value}%`}</span>
              </label>
            ))}
          </div>
          {customRequest === state.request && (
            <div className="team-field event-custom">
              <label htmlFor={base + "custom"}>Progres kustom (%)</label>
              <input id={base + "custom"} name="custom_progress" type="number" min={0} max={100} step={1} required />
            </div>
          )}
        </fieldset>
      )}
      {fields.length > 0 && (
        <div className="team-fields" key={state.request + "fields"}>
          {fields.map((field) => {
            const id = base + field.key;
            return (
              <div className="team-field" key={field.key}>
                <label htmlFor={id}>{field.label}</label>
                {field.choices ? (
                  <select id={id} name={field.key} defaultValue={field.value ?? ""} required={!field.optional}>
                    <option value="">{field.optional ? "Tanpa pilihan" : "Pilih"}</option>
                    {field.choices.map((choice) => <option key={choice.id} value={choice.id}>{choice.name}</option>)}
                  </select>
                ) : (
                  <input id={id} name={field.key} defaultValue={field.value ?? ""} required={!field.optional}
                    maxLength={field.length ?? 120} type={field.type ?? "text"} />
                )}
              </div>
            );
          })}
        </div>
      )}
      {state.error && <p role="alert" className="error">{state.error}</p>}
      {state.message && <p role="status" className="team-success">{state.message}</p>}
      <button disabled={pending} className={command === "STATION_CHECK" || hidden.approve === "false" ? "secondary" : "primary"}>
        {pending ? "Menyimpan…" : label}
      </button>
    </form>
  );
}
