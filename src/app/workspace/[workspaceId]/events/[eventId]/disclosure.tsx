"use client";

import { useId, useState, type ReactNode } from "react";

export function EventDisclosure({ label, children, quiet = false }: {
  label: string; children: ReactNode; quiet?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const id = useId();

  return (
    <div className={quiet ? "event-disclosure event-disclosure-quiet" : "team-panel event-disclosure"}>
      <button type="button" className="event-disclosure-toggle" aria-expanded={open} aria-controls={id}
        onClick={() => setOpen((previous) => !previous)}>
        <span aria-hidden="true">{open ? "−" : "+"}</span>{label}
      </button>
      <div id={id} hidden={!open}>{open ? children : null}</div>
    </div>
  );
}
