import Link from "next/link";
import { notFound } from "next/navigation";
import { can, positionLabels } from "@/modules/access/policy";
import { requireWorkspace } from "@/modules/access/server";
import { Progress } from "./progress";
import { Rundown, Stations } from "./plan";
import "./event.css";

const tabs = [
  { id: "progres", label: "Progres tugas" },
  { id: "rundown", label: "Rundown" },
  { id: "pos", label: "Pos lapangan" },
] as const;

export default async function EventPage({ params, searchParams }: {
  params: Promise<{ workspaceId: string; eventId: string }>;
  searchParams: Promise<{ view?: string; open?: string }>;
}) {
  const [{ workspaceId, eventId }, { view, open }] = await Promise.all([params, searchParams]);
  if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(eventId)) notFound();
  const { supabase, membership, name } = await requireWorkspace(workspaceId);
  const scope = { workspace: workspaceId, event: eventId };
  const [event, result] = await Promise.all([
    supabase.from("event_sub_events").select("name").eq("workspace_id", workspaceId).eq("id", eventId).maybeSingle(),
    supabase.rpc("event_hub_detail", { p_workspace: workspaceId, p_event: eventId }),
  ]);
  if (event.error) throw new Error("Sub-event belum dapat dimuat.");
  if (!event.data || result.error?.code === "42501") notFound();

  const tab = tabs.find(({ id }) => id === view)?.id ?? "progres";
  const detail = result.data;
  const admin = can(membership, workspaceId, "workspace.manage");
  const complete = detail?.tasks.filter(({ progress }) => progress === 100).length;
  const ready = detail?.stations.filter((station) => station.ready).length;
  const pending = detail?.tasks.filter((task) => task.history.some(({ status }) => status === "PENDING")).length;

  return (
    <main className="team event-shell">
      <header className="event-header">
        <Link className="workspace-link" href={`/workspace/${workspaceId}#sub-event`}>{name}</Link>
        <h1>{event.data.name}</h1>
        <p className="team-muted">{positionLabels[membership.position]}</p>
      </header>
      {detail && <dl className="event-overview" aria-label="Ringkasan sub-event">
        <div><dt>Tugas selesai</dt><dd>{complete}/{detail.tasks.length}</dd></div>
        <div><dt>Pos siap</dt><dd>{ready}/{detail.stations.length}</dd></div>
        <div><dt>Menunggu tinjauan</dt><dd>{pending}</dd></div>
      </dl>}
      <nav className="event-tabs" aria-label="Event Hub">
        {tabs.map(({ id, label }) => <Link key={id} href={`?view=${id}`} aria-current={tab === id ? "page" : undefined}>{label}</Link>)}
      </nav>
      {detail ? (
        tab === "rundown" ? <Rundown scope={scope} detail={detail} admin={admin} opened={open} /> :
        tab === "pos" ? <Stations scope={scope} detail={detail} admin={admin} opened={open} /> :
        <Progress scope={scope} detail={detail} admin={admin} opened={open} />
      ) : <p role="alert" className="error">Event Hub belum dapat dimuat. Muat ulang halaman.</p>}
    </main>
  );
}
