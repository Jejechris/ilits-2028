import { randomUUID } from "node:crypto";
import { jakartaDateTime, type EventDetail, type EventScope, type RundownItem, type Station } from "@/modules/events/types";
import { EventForm } from "./event-form";
import { EventDisclosure } from "./disclosure";

function localDateTime(value: string): string {
  return jakartaDateTime.format(new Date(`${value}:00+07:00`));
}

function RundownForm({ scope, detail, item }: { scope: EventScope; detail: EventDetail; item?: RundownItem }) {
  return <EventForm scope={scope} command="RUNDOWN_SAVE" request={randomUUID()} label="Simpan rundown"
    hidden={item ? { id: item.id } : undefined} fields={[
      { key: "title", label: "Nama agenda", value: item?.title },
      { key: "start", label: "Mulai (WIB)", type: "datetime-local", value: item?.start },
      { key: "end", label: "Selesai (WIB, opsional)", type: "datetime-local", value: item?.end, optional: true },
      { key: "station", label: "Pos lapangan (opsional)", choices: detail.stations, value: item?.station_id, optional: true },
      { key: "note", label: "Catatan rundown (opsional)", value: item?.note, optional: true, length: 500 },
    ]} />;
}

function StationForm({ scope, station }: { scope: EventScope; station?: Station }) {
  return <EventForm scope={scope} command="STATION_SAVE" request={randomUUID()} label="Simpan pos"
    hidden={station ? { id: station.id } : undefined} fields={[
      { key: "name", label: "Nama pos", value: station?.name },
      { key: "location", label: "Lokasi pos (opsional)", value: station?.location, optional: true, length: 180 },
    ]} />;
}

export function Rundown({ scope, detail, admin, opened }: { scope: EventScope; detail: EventDetail; admin: boolean; opened?: string }) {
  return (
    <section className="team-section event-section" aria-labelledby="event-rundown">
      <h2 id="event-rundown">Rundown <span className="event-timezone">WIB</span></h2>
      {detail.rundown.length ? (
        <ol className="team-list event-list">
          {detail.rundown.map((item) => (
            <li key={item.id} className="event-plan-row">
              <div className="event-agenda-time">
                <time dateTime={`${item.start}:00+07:00`}>{localDateTime(item.start)}</time>
                {item.end && <span>Selesai {localDateTime(item.end)}</span>}
              </div>
              <div>
                <h3>{item.title}</h3>
                {item.station && <p className="team-muted">{item.station}</p>}
                {item.note && <p>{item.note}</p>}
                {admin && <EventDisclosure label="Edit agenda" view="rundown" panel={`edit-agenda-${item.id}`} opened={opened} quiet>
                  <RundownForm scope={scope} detail={detail} item={item} />
                </EventDisclosure>}
              </div>
            </li>
          ))}
        </ol>
      ) : <p className="team-muted">Belum ada rundown untuk sub-event ini.</p>}
      {admin && <EventDisclosure label="Tambah agenda" view="rundown" panel="new-agenda" opened={opened}>
        <RundownForm scope={scope} detail={detail} />
      </EventDisclosure>}
    </section>
  );
}

export function Stations({ scope, detail, admin, opened }: { scope: EventScope; detail: EventDetail; admin: boolean; opened?: string }) {
  return (
    <section className="team-section event-section" aria-labelledby="event-stations">
      <h2 id="event-stations">Pos lapangan</h2>
      {detail.stations.length ? <ul className="team-list event-list">
        {detail.stations.map((station) => (
          <li key={station.id} className="event-task">
            <div className="event-row-head">
              <div><h3>{station.name}</h3>{station.location && <p className="team-muted">{station.location}</p>}</div>
              <span className="event-badge" data-ready={station.ready}>{station.ready ? "Siap" : station.checked_at ? "Belum siap" : "Belum dicek"}</span>
            </div>
            {station.checked_at && <p className="team-muted">Dicek {station.checked_by} · {jakartaDateTime.format(new Date(station.checked_at))} WIB</p>}
            {admin && (
              <div className="event-review-actions">
                <EventForm scope={scope} command="STATION_CHECK" request={randomUUID()} label={station.ready ? "Tandai belum siap" : "Tandai siap"}
                  hidden={{ id: station.id, ready: String(!station.ready) }} />
                <EventDisclosure label="Edit pos" view="pos" panel={`edit-station-${station.id}`} opened={opened} quiet>
                  <StationForm scope={scope} station={station} />
                </EventDisclosure>
              </div>
            )}
          </li>
        ))}
      </ul> : <p className="team-muted">Belum ada pos lapangan.</p>}
      {admin && <EventDisclosure label="Tambah pos" view="pos" panel="new-station" opened={opened}>
        <StationForm scope={scope} />
      </EventDisclosure>}
    </section>
  );
}
