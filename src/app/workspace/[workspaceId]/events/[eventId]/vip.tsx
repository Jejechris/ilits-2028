import { jakartaDateTime, vipStatusLabels, type EventScope, type VipStatus, type VipTracker } from "@/modules/events/types";
import { EventDrawerTrigger } from "./event-drawer-trigger";
import { VipCreateForm, VipDeleteForm, VipUpdateForm } from "./vip-form";

const STATUS_PRIORITY: Record<VipStatus, number> = {
  ON_STAGE: 0,
  BACKSTAGE: 1,
  HOLDING_ROOM: 2,
  OTW: 3,
  NOT_ARRIVED: 4,
  DONE: 5,
};

export function VipSection({
  scope,
  vips,
  admin,
  opened,
}: {
  scope: EventScope;
  vips: VipTracker[];
  admin: boolean;
  opened?: string;
}) {
  const sorted = [...vips].sort(
    (a, b) => STATUS_PRIORITY[a.status] - STATUS_PRIORITY[b.status] || a.name.localeCompare(b.name, "id"),
  );
  const onVenue = vips.filter((item) => ["HOLDING_ROOM", "BACKSTAGE", "ON_STAGE"].includes(item.status)).length;
  const doneCount = vips.filter((item) => item.status === "DONE").length;

  return (
    <section className="team-section event-section" aria-labelledby="event-vip">
      <div className="event-section-bar">
        <div>
          <h2 id="event-vip">VIP / VVIP &amp; Pembicara</h2>
          <p className="team-muted">Pantau pergerakan tamu undangan secara langsung bersama LO lapangan.</p>
        </div>
        <div className="event-panel-actions">
          {vips.length > 0 && (
            <div className="vip-mini-stats" aria-label="Ringkasan status VIP">
              <span><strong>{vips.length}</strong> tamu</span>
              <span><strong>{onVenue}</strong> di venue</span>
              <span><strong>{doneCount}</strong> selesai</span>
            </div>
          )}
          {admin && (
            <EventDrawerTrigger
              buttonLabel="+ Tambah Tamu VIP"
              drawerTitle="Tambah Tamu VIP / Pembicara"
              kicker="VIP Tracker"
              variant="primary"
              defaultOpen={opened === "new-vip"}
            >
              <VipCreateForm scope={scope} />
            </EventDrawerTrigger>
          )}
        </div>
      </div>

      {sorted.length ? (
        <ul className="team-list event-list">
          {sorted.map((vip) => (
            <li key={vip.id} className="event-task vip-card">
              <div className="event-row-head">
                <div>
                  <h3>{vip.name}</h3>
                  <p className="team-muted">
                    {vip.role}
                    {vip.lo_name ? ` · LO ${vip.lo_name}` : ""}
                  </p>
                </div>
                <span className="vip-status-pill" data-status={vip.status}>
                  {vipStatusLabels[vip.status]}
                </span>
              </div>
              <p className="vip-meta">
                <span>Lokasi: <strong>{vip.location ?? "Belum tercatat"}</strong></span>
                {vip.updated_at && (
                  <span className="team-muted">
                    Diperbarui {vip.updated_by ? `${vip.updated_by} · ` : ""}
                    {jakartaDateTime.format(new Date(vip.updated_at))} WIB
                  </span>
                )}
              </p>
              <div className="event-review-actions">
                <EventDrawerTrigger
                  buttonLabel="Perbarui status & lokasi"
                  drawerTitle={`Perbarui VIP — ${vip.name}`}
                  kicker="LO Lapangan"
                  variant="quiet"
                  defaultOpen={opened === `vip-edit-${vip.id}`}
                >
                  <VipUpdateForm scope={scope} vip={vip} />
                  {admin && (
                    <div className="vip-danger-zone">
                      <VipDeleteForm scope={scope} vipId={vip.id} />
                    </div>
                  )}
                </EventDrawerTrigger>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <div className="vip-empty-box">
          <strong>Belum ada tamu VIP atau pembicara tercatat</strong>
          <p className="team-muted">
            {admin
              ? "Tambahkan daftar Rektorat, Keynote Speaker, atau tamu VVIP agar LO bisa memperbarui posisi secara real-time saat Hari-H."
              : "Kasubdiv/Wakasubdiv ke atas dapat menambahkan daftar tamu VIP untuk sub-event ini."}
          </p>
        </div>
      )}
    </section>
  );
}
