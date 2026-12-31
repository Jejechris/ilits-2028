import { RouteLink } from "@/components/route-link";
import { randomUUID } from "node:crypto";
import { notFound } from "next/navigation";
import { ViewNav } from "@/components/view-nav";
import { can, positionLabels } from "@/modules/access/policy";
import { requireItsSession, requireWorkspace } from "@/modules/access/server";
import { getJakartaCountdown } from "@/modules/event/rundown-utils";
import { buildEventFieldSnapshot } from "@/modules/events/offline-cache";
import { computeWeightedKpiSummary } from "@/modules/events/types";
import { EventDisclosure } from "./disclosure";
import { EventForm } from "./event-form";
import { ContingencyPlaybookSection, FieldZonesAndMobilizationSection } from "./field-ops-panels";
import { KpiScorecardSection, LogisticsQcSection } from "./kpi-qc-panels";
import { EventOfflineSync } from "./offline-sync";
import { Progress } from "./progress";
import { Rundown, Stations } from "./plan";
import { VipSection } from "./vip";
import "./event.css";

const tabs = [
  { id: "progres", label: "Progres tugas" },
  { id: "rundown", label: "Rundown & Jukjuk" },
  { id: "pos", label: "Pos lapangan" },
  { id: "zona", label: "Zona & Mobilisasi" },
  { id: "playbook", label: "Playbook Darurat" },
  { id: "vip", label: "VIP & Tamu" },
  { id: "kpi", label: "KPI Capaian" },
  { id: "qc", label: "QC Logistik" },
] as const;

const eventDateFormatter = new Intl.DateTimeFormat("id-ID", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "Asia/Jakarta",
});

const UUID_PATTERN = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export default async function EventPage({ params, searchParams }: {
  params: Promise<{ workspaceId: string; eventId: string }>;
  searchParams: Promise<{ view?: string; open?: string }>;
}) {
  const [{ workspaceId, eventId }, { view, open }] = await Promise.all([params, searchParams]);
  if (!UUID_PATTERN.test(workspaceId) || !UUID_PATTERN.test(eventId)) notFound();
  const { supabase } = await requireItsSession();
  const scope = { workspace: workspaceId, event: eventId };
  const [{ membership, name }, event, result, vipResult] = await Promise.all([
    requireWorkspace(workspaceId),
    supabase.from("event_sub_events").select("name, event_date").eq("workspace_id", workspaceId).eq("id", eventId).maybeSingle(),
    supabase.rpc("event_hub_detail", { p_workspace: workspaceId, p_event: eventId }),
    supabase.rpc("vip_list", { p_workspace: workspaceId, p_sub_event: eventId }),
  ]);
  if (event.error) throw new Error("Sub-event belum dapat dimuat.");
  if (!event.data || result.error?.code === "42501") notFound();

  const tab = tabs.find(({ id }) => id === view)?.id ?? "progres";
  const detail = result.data;
  const vips = vipResult.data ?? [];
  const admin = can(membership, workspaceId, "event.manage");
  const complete = detail?.tasks.filter(({ progress }) => progress === 100).length ?? 0;
  const ready = detail?.stations.filter((station) => station.ready).length ?? 0;
  const pending = detail?.tasks.filter((task) => task.history.some(({ status }) => status === "PENDING")).length ?? 0;
  const kpis = detail?.kpis ?? [];
  const qcLogs = detail?.qc_logs ?? [];
  const fieldZones = detail?.field_zones ?? [];
  const mobilizationWaves = detail?.mobilization_waves ?? [];
  const playbooks = detail?.contingency_playbooks ?? [];
  const kpiSummary = computeWeightedKpiSummary(kpis);
  const countdown = event.data.event_date ? getJakartaCountdown(event.data.event_date) : null;

  return (
    <main id="konten" className="team event-shell page-surface" tabIndex={-1}>
      <header className="event-header page-heading">
        <RouteLink className="workspace-link" href={`/workspace/${workspaceId}#sub-event`}>{name}</RouteLink>
        <div className="heading-title-row">
          <h1>{event.data.name}</h1>
          {countdown ? (
            <span className="event-countdown" data-today={countdown.daysLeft === 0}>
              {countdown.label} · {eventDateFormatter.format(new Date(`${event.data.event_date}T00:00:00+07:00`))}
            </span>
          ) : (
            <span className="event-countdown event-countdown-unset">Tanggal belum diatur</span>
          )}
        </div>
        <div className="event-header-meta">
          <p className="team-muted">{positionLabels[membership.position]}</p>
          {detail && (
            <EventOfflineSync
              snapshot={buildEventFieldSnapshot({
                workspaceId,
                workspaceName: name,
                eventId,
                eventName: event.data.name,
                eventDate: event.data.event_date,
                detail,
                vips,
              })}
            />
          )}
          {admin && (
            <EventDisclosure
              label={event.data.event_date ? "Ubah tanggal acara" : "Atur tanggal acara"}
              view={tab}
              panel="event-date"
              opened={open}
              quiet
            >
              <EventForm
                scope={scope}
                command="EVENT_DATE_SET"
                request={randomUUID()}
                label="Simpan tanggal"
                fields={[
                  {
                    key: "event_date",
                    label: "Tanggal pelaksanaan (WIB, kosongkan untuk hapus)",
                    type: "date",
                    value: event.data.event_date,
                    optional: true,
                  },
                ]}
              />
            </EventDisclosure>
          )}
        </div>
      </header>
      {detail && <dl className="event-overview stagger-children" aria-label="Ringkasan sub-event">
        <div><dt>Tugas selesai</dt><dd>{complete}/{detail.tasks.length}</dd></div>
        <div><dt>Pos siap</dt><dd>{ready}/{detail.stations.length}</dd></div>
        <div data-alert={pending > 0 ? "true" : undefined}><dt>Menunggu tinjauan</dt><dd>{pending}</dd></div>
        <div><dt>KPI Berbobot</dt><dd>{kpis.length > 0 ? `${kpiSummary.weightedAchievementPct.toFixed(0)}%` : `${vips.length} VIP`}</dd></div>
      </dl>}
      <ViewNav label="Event Hub" current={tab} views={tabs} />
      {detail ? (
        tab === "rundown" ? <Rundown scope={scope} eventName={event.data.name} detail={detail} admin={admin} opened={open} /> :
        tab === "pos" ? <Stations scope={scope} detail={detail} admin={admin} opened={open} /> :
        tab === "zona" ? <FieldZonesAndMobilizationSection scope={scope} zones={fieldZones} waves={mobilizationWaves} members={detail.members} admin={admin} /> :
        tab === "playbook" ? <ContingencyPlaybookSection scope={scope} playbooks={playbooks} admin={admin} /> :
        tab === "vip" ? <VipSection scope={scope} vips={vips} admin={admin} opened={open} /> :
        tab === "kpi" ? <KpiScorecardSection scope={scope} kpis={kpis} admin={admin} /> :
        tab === "qc" ? <LogisticsQcSection scope={scope} logs={qcLogs} admin={admin} /> :
        <Progress scope={scope} detail={detail} admin={admin} opened={open} />
      ) : <p role="alert" className="error">Event Hub belum dapat dimuat. Muat ulang halaman.</p>}
    </main>
  );
}
