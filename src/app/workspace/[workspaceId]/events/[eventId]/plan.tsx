import { randomUUID } from "node:crypto";
import {
  jakartaDateTime,
  jukjukDivisionLabels,
  jukjukDivisions,
  screenCueLabels,
  screenCueTypes,
  type EventDetail,
  type EventScope,
  type RundownItem,
  type Station,
} from "@/modules/events/types";
import { EventDrawerTrigger } from "./event-drawer-trigger";
import { EventForm } from "./event-form";
import { RundownBoard } from "./rundown-board";

function RundownForm({ scope, detail, item }: { scope: EventScope; detail: EventDetail; item?: RundownItem }) {
  const assignments = item?.division_assignments ?? {};
  return (
    <EventForm
      scope={scope}
      command="RUNDOWN_SAVE"
      request={randomUUID()}
      label="Simpan rundown"
      hidden={item ? { id: item.id } : undefined}
      fields={[
        { key: "title", label: "Nama agenda", value: item?.title },
        { key: "start", label: "Mulai (WIB)", type: "datetime-local", value: item?.start },
        { key: "end", label: "Selesai (WIB, opsional)", type: "datetime-local", value: item?.end, optional: true },
        { key: "station", label: "Pos lapangan (opsional)", choices: detail.stations, value: item?.station_id, optional: true },
        { key: "rotation_group", label: "Grup rotasi paralel (opsional, mis. Kloter A · FTEIC)", value: item?.rotation_group, optional: true, length: 80 },
        { key: "max_turnaround_minutes", label: "Batas durasi per pos rotasi (menit, opsional, 1–240)", type: "number", min: 1, max: 240, value: item?.max_turnaround_minutes != null ? String(item.max_turnaround_minutes) : "", optional: true },
        {
          key: "screen_cue_type",
          label: "Aset media layar operator LTE (Screen Cue)",
          choices: screenCueTypes.map((cue) => ({ id: cue, name: screenCueLabels[cue] })),
          value: item?.screen_cue_type ?? "NONE",
          optional: true,
        },
        { key: "screen_cue_notes", label: "Catatan urutan tampil layar LTE (opsional)", value: item?.screen_cue_notes, optional: true, length: 300 },
        { key: "note", label: "Catatan umum rundown (opsional)", value: item?.note, optional: true, length: 500 },
        ...jukjukDivisions.map((div) => ({
          key: `div_${div}`,
          label: `Jukjuk ${div} (${jukjukDivisionLabels[div]}) — opsional`,
          value: assignments[div] ?? "",
          optional: true,
          length: 350,
        })),
      ]}
    />
  );
}

function StationForm({ scope, station }: { scope: EventScope; station?: Station }) {
  return (
    <EventForm
      scope={scope}
      command="STATION_SAVE"
      request={randomUUID()}
      label="Simpan pos"
      hidden={station ? { id: station.id } : undefined}
      fields={[
        { key: "name", label: "Nama pos", value: station?.name },
        { key: "location", label: "Lokasi pos (opsional)", value: station?.location, optional: true, length: 180 },
      ]}
    />
  );
}

export function Rundown({
  scope,
  eventName,
  detail,
  admin,
  opened,
}: {
  scope: EventScope;
  eventName: string;
  detail: EventDetail;
  admin: boolean;
  opened?: string;
}) {
  const editPanels = Object.fromEntries(
    admin
      ? detail.rundown.map((item) => [
          item.id,
          <div key={item.id} className="event-slot-edit-wrap">
            <EventDrawerTrigger
              buttonLabel="Edit agenda"
              drawerTitle={`Edit Agenda — ${item.title}`}
              kicker="Kelola Rundown & Jukjuk"
              variant="quiet"
              size="lg"
              defaultOpen={opened === `edit-agenda-${item.id}`}
            >
              <RundownForm scope={scope} detail={detail} item={item} />
            </EventDrawerTrigger>
          </div>,
        ])
      : [],
  );

  return (
    <section className="team-section event-section" aria-labelledby="event-rundown">
      <div className="event-section-bar">
        <div>
          <h2 id="event-rundown">
            Rundown &amp; Jukjuk <span className="event-timezone">WIB</span>
          </h2>
          <p className="team-muted">
            Pilih divisimu di bawah untuk membaca instruksi lapangan secara ringkas sambil berdiri.
          </p>
        </div>
        {admin && (
          <EventDrawerTrigger
            buttonLabel="+ Kelola Rundown"
            drawerTitle="Tambah Agenda Rundown"
            drawerSubtitle="Atur waktu WIB, Screen Cue operator LTE, rotasi paralel, dan Jukjuk lintas divisi."
            kicker="Rundown Hari-H"
            variant="primary"
            size="lg"
            defaultOpen={opened === "new-agenda"}
          >
            <RundownForm scope={scope} detail={detail} />
          </EventDrawerTrigger>
        )}
      </div>

      {detail.rundown.length ? (
        <RundownBoard scope={scope} eventName={eventName} items={detail.rundown} editPanels={editPanels} />
      ) : (
        <div className="vip-empty-box">
          <strong>Belum ada agenda rundown untuk sub-event ini</strong>
          <p className="team-muted">Tambahkan slot waktu WIB beserta instruksi divisi agar kru lapangan langsung siap saat Hari-H.</p>
        </div>
      )}
    </section>
  );
}

export function Stations({
  scope,
  detail,
  admin,
  opened,
}: {
  scope: EventScope;
  detail: EventDetail;
  admin: boolean;
  opened?: string;
}) {
  return (
    <section className="team-section event-section" aria-labelledby="event-stations">
      <div className="event-section-bar">
        <div>
          <h2 id="event-stations">Pos lapangan</h2>
          <p className="team-muted">Cek kesiapan fisik tiap pos lapangan secara real-time.</p>
        </div>
        {admin && (
          <EventDrawerTrigger
            buttonLabel="+ Tambah pos"
            drawerTitle="Tambah Pos Lapangan"
            kicker="Pos & Kesiapan"
            variant="primary"
            defaultOpen={opened === "new-station"}
          >
            <StationForm scope={scope} />
          </EventDrawerTrigger>
        )}
      </div>

      {detail.stations.length ? (
        <ul className="team-list event-list">
          {detail.stations.map((station) => (
            <li key={station.id} className="event-task">
              <div className="event-row-head">
                <div>
                  <h3>{station.name}</h3>
                  {station.location && <p className="team-muted">{station.location}</p>}
                </div>
                <span className="event-badge" data-ready={station.ready}>
                  {station.ready ? "Siap" : station.checked_at ? "Belum siap" : "Belum dicek"}
                </span>
              </div>
              {station.checked_at && (
                <p className="team-muted">
                  Dicek {station.checked_by} · {jakartaDateTime.format(new Date(station.checked_at))} WIB
                </p>
              )}
              {admin && (
                <div className="event-review-actions">
                  <EventForm
                    scope={scope}
                    command="STATION_CHECK"
                    request={randomUUID()}
                    label={station.ready ? "Tandai belum siap" : "Tandai siap"}
                    hidden={{ id: station.id, ready: String(!station.ready) }}
                  />
                  <EventDrawerTrigger
                    buttonLabel="Edit pos"
                    drawerTitle={`Edit Pos — ${station.name}`}
                    kicker="Pos Lapangan"
                    variant="quiet"
                    defaultOpen={opened === `edit-station-${station.id}`}
                  >
                    <StationForm scope={scope} station={station} />
                  </EventDrawerTrigger>
                </div>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="team-muted">Belum ada pos lapangan.</p>
      )}
    </section>
  );
}
