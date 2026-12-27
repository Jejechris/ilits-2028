import { RouteLink } from "@/components/route-link";
import { redirect } from "next/navigation";
import { can, positionLabels } from "@/modules/access/policy";
import { requireWorkspace } from "@/modules/access/server";
import { FeedClient } from "./feed-client";
import "./feed.css";

export default async function FeedPage({ params }: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await params;
  const { supabase, user, membership, name } = await requireWorkspace(workspaceId);
  if (membership.kind === "PERSONAL") redirect(`/workspace/${workspaceId}/finance`);
  if (!can(membership, workspaceId, "feed.read")) redirect(`/workspace/${workspaceId}`);

  const canPost = can(membership, workspaceId, "feed.post");
  const canAck = can(membership, workspaceId, "feed.ack");
  const [feedResult, subEventsResult] = await Promise.all([
    supabase.rpc("feed_list", { p_workspace: workspaceId, p_limit: 30 }),
    supabase.from("event_sub_events").select("id, name").eq("workspace_id", workspaceId).order("name"),
  ]);

  const whatsappConfigured = Boolean(process.env.FONNTE_TOKEN?.trim());
  const telegramConfigured = Boolean(process.env.TELEGRAM_BOT_TOKEN?.trim());

  return (
    <main id="konten" className="team page-surface" tabIndex={-1}>
      <header className="team-header page-heading">
        <RouteLink className="workspace-link" href={`/workspace/${workspaceId}`}>{name}</RouteLink>
        <h1>Pengumuman &amp; Feed</h1>
        <p className="team-muted">{positionLabels[membership.position]} · Kanal tunggal dengan konfirmasi pos &amp; notifikasi searah</p>
      </header>

      {feedResult.error ? (
        <p role="alert" className="notice notice-error">Pengumuman belum dapat dimuat.</p>
      ) : (
        <FeedClient
          workspaceId={workspaceId}
          currentUserId={user.id}
          initialItems={feedResult.data ?? []}
          subEvents={subEventsResult.data ?? []}
          canPost={canPost}
          canAck={canAck}
          whatsappConfigured={whatsappConfigured}
          telegramConfigured={telegramConfigured}
        />
      )}
    </main>
  );
}
