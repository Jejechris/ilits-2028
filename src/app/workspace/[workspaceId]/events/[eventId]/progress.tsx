import { randomUUID } from "node:crypto";
import { jakartaDateTime, progressStatus, type EventDetail, type EventScope, type EventTask } from "@/modules/events/types";
import { EventForm, type Field } from "./event-form";
import { EventDisclosure } from "./disclosure";

function TaskForm({ scope, detail, task }: { scope: EventScope; detail: EventDetail; task?: EventTask }) {
  const fields: Field[] = [
    { key: "title", label: "Nama tugas", value: task?.title },
    { key: "owner", label: "Penanggung jawab", value: task?.owner_id,
      choices: detail.members.map(({ id, label }) => ({ id, name: label })) },
    { key: "station", label: "Pos tugas (opsional)", value: task?.station_id, choices: detail.stations, optional: true },
  ];
  return <EventForm scope={scope} command="TASK_SAVE" request={randomUUID()} label="Simpan tugas"
    fields={fields} hidden={task ? { id: task.id } : undefined} />;
}

function TaskRow({ scope, task, detail, admin, opened }: {
  scope: EventScope; task: EventTask; detail: EventDetail; admin: boolean; opened?: string;
}) {
  const waiting = task.history.find((update) => update.status === "PENDING");
  return (
    <li className="event-task">
      <div className="event-row-head">
        <div><h3>{task.title}</h3>
          <p className="team-muted">PIC {task.owner}{task.station ? ` · ${task.station}` : ""}</p>
        </div>
        <span className="event-percent">{task.progress}%</span>
      </div>
      <progress aria-label={`Progres disetujui untuk ${task.title}`} value={task.progress} max={100} />
      {waiting ? (
        <div className="event-review">
          <div>
            <strong>Usulan {waiting.progress}%</strong>
            <p className="team-muted">{progressStatus.PENDING} · {waiting.proposed_by}</p>
            {waiting.note && <p>{waiting.note}</p>}
          </div>
          {admin && (
            <div className="event-review-actions">
              <EventForm scope={scope} command="PROGRESS_REVIEW" request={randomUUID()} label="Setujui progres"
                hidden={{ id: waiting.id, approve: "true" }} />
              <EventDisclosure label="Tolak pengajuan" view="progres" panel={`reject-${task.id}`} opened={opened}>
                <EventForm scope={scope} command="PROGRESS_REVIEW" request={randomUUID()} label="Tolak progres"
                  hidden={{ id: waiting.id, approve: "false" }} fields={[{ key: "note", label: "Alasan penolakan", length: 500 }]} />
              </EventDisclosure>
            </div>
          )}
        </div>
      ) : (
        <EventDisclosure label="Ajukan progres" view="progres" panel={`progress-${task.id}`} opened={opened}>
          <EventForm scope={scope} command="PROGRESS_PROPOSE" request={randomUUID()} label="Kirim pengajuan"
            progress hidden={{ task: task.id }}
            fields={[{ key: "note", label: "Catatan progres (opsional)", optional: true, length: 500 }]} />
        </EventDisclosure>
      )}
      {task.history.length > 0 && (
        <EventDisclosure label="Riwayat progres" view="progres" panel={`history-${task.id}`} opened={opened} quiet>
          <ol className="event-history">
            {task.history.map((update) => (
              <li key={update.id}>
                <strong>{update.previous_progress}% → {update.progress}% · {progressStatus[update.status]}</strong>
                <p className="team-muted">{update.proposed_by} · {jakartaDateTime.format(new Date(update.proposed_at))} WIB</p>
                {update.note && <p>{update.note}</p>}
                {update.reviewed_at && (
                  <p className="team-muted">Ditinjau {update.reviewed_by} · {jakartaDateTime.format(new Date(update.reviewed_at))} WIB</p>
                )}
                {update.review_note && <p>{update.review_note}</p>}
              </li>
            ))}
          </ol>
        </EventDisclosure>
      )}
      {admin && <EventDisclosure label="Edit tugas" view="progres" panel={`edit-task-${task.id}`} opened={opened} quiet>
        <TaskForm scope={scope} detail={detail} task={task} />
      </EventDisclosure>}
    </li>
  );
}

export function Progress({ scope, detail, admin, opened }: { scope: EventScope; detail: EventDetail; admin: boolean; opened?: string }) {
  const tasks = [...detail.tasks].sort((left, right) =>
    Number(right.history.some(({ status }) => status === "PENDING")) - Number(left.history.some(({ status }) => status === "PENDING")));
  return (
    <section aria-labelledby="event-progress" className="team-section event-section">
      <h2 id="event-progress">Progres tugas</h2>
      {tasks.length ? (
        <ul className="team-list event-list">
          {tasks.map((task) => <TaskRow key={task.id} scope={scope} task={task} detail={detail} admin={admin} opened={opened} />)}
        </ul>
      ) : <p className="team-muted">Belum ada tugas untuk sub-event ini.</p>}
      {admin && <EventDisclosure label="Tambah tugas" view="progres" panel="new-task" opened={opened}>
        <TaskForm scope={scope} detail={detail} />
      </EventDisclosure>}
    </section>
  );
}
