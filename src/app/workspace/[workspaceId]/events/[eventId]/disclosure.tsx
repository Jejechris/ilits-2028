import type { ReactNode } from "react";

export function EventDisclosure({ label, children, quiet = false, view, panel, opened }: {
  label: string; children: ReactNode; quiet?: boolean; view: string; panel: string; opened?: string;
}) {
  const open = opened === panel;
  const id = `event-panel-${panel}`;
  const href = `?view=${view}${open ? "" : `&open=${panel}`}`;

  return (
    <div className={quiet ? "event-disclosure event-disclosure-quiet" : "team-panel event-disclosure"}>
      <a href={open ? href : `${href}#${id}`} className="event-disclosure-toggle" aria-expanded={open} aria-controls={id}>
        <span aria-hidden="true">{open ? "−" : "+"}</span>{label}
      </a>
      <div id={id} hidden={!open}>{open ? children : null}</div>
    </div>
  );
}
