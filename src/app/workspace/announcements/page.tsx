import { RouteLink } from "@/components/route-link";
import { requireItsSession } from "@/modules/access/server";
import type { GlobalFeedResponse } from "@/modules/feed/types";
import { AnnouncementsClient } from "./announcements-client";
import "./announcements.css";

const EMPTY_GLOBAL_FEED: GlobalFeedResponse = {
  can_post_global: false,
  executive_workspaces: [],
  postable_workspaces: [],
  items: [],
};

export default async function AnnouncementsPage() {
  const { supabase, user } = await requireItsSession();
  const { data, error } = await supabase.rpc("feed_global_list", { p_limit: 50 });

  const initialData: GlobalFeedResponse = data ?? EMPTY_GLOBAL_FEED;
  const whatsappConfigured = Boolean(process.env.FONNTE_TOKEN?.trim());
  const telegramConfigured = Boolean(process.env.TELEGRAM_BOT_TOKEN?.trim());

  const accessScopeLabel = initialData.can_post_global
    ? "PO / BPH · Siaran Pusat & Unit"
    : initialData.postable_workspaces.length > 0
      ? "Pengelola Unit · Dapat Menerbitkan"
      : "Panitia · Baca & Konfirmasi 1-Ketukan";

  return (
    <main id="konten" className="announcements-page page-surface" tabIndex={-1}>
      <header className="announcements-hero">
        <div className="announcements-hero-main">
          <div className="announcements-hero-nav">
            <RouteLink href="/workspace" className="announcements-back-link">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="m15 18-6-6 6-6" />
              </svg>
              <span>Kembali ke Workspace</span>
            </RouteLink>
            <span className="announcements-eyebrow">Papan Resmi · ILITS 2028</span>
          </div>

          <h1>Pengumuman Panitia</h1>
          <p className="announcements-hero-desc">
            Kanal terpusat untuk arahan Pusat (PO &amp; BPH), pembaruan divisi, serta konfirmasi baca 1-ketukan bagi seluruh panitia.
          </p>
        </div>

        {!error && (
          <div className="announcements-hero-aside" aria-label="Status akses papan pengumuman">
            <span className="announcements-access-label">Cakupan akses Anda</span>
            <strong className="announcements-access-value">{accessScopeLabel}</strong>
          </div>
        )}
      </header>

      {error ? (
        <p role="alert" className="notice notice-error">
          Pengumuman panitia belum dapat dimuat. Silakan muat ulang halaman.
        </p>
      ) : (
        <AnnouncementsClient
          initialData={initialData}
          currentUserId={user.id}
          whatsappConfigured={whatsappConfigured}
          telegramConfigured={telegramConfigured}
        />
      )}
    </main>
  );
}
