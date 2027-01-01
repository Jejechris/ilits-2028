import { notFound, redirect } from "next/navigation";
import { cache } from "react";
import type { WorkspaceContextData } from "@/lib/supabase/database";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { can, isItsEmail, type Membership } from "./policy";

export interface SessionActor {
  id: string;
  email: string;
}

const UUID_PATTERN = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/**
 * Memverifikasi sesi ITS dari JWT secara lokal (`getClaims`) untuk menghindari
 * round-trip jaringan tambahan ke GoTrue pada tiap klik menu. Seluruh RPC DB tetap
 * memverifikasi `auth.users.email_confirmed_at` via `private.has_verified_its_email()`.
 */
async function resolveSessionActor(
  supabase: NonNullable<Awaited<ReturnType<typeof createSupabaseServerClient>>>,
): Promise<SessionActor | null> {
  const { data: claimsData } = await supabase.auth.getClaims();
  const claims = claimsData?.claims as { sub?: unknown; email?: unknown } | undefined;
  if (typeof claims?.sub === "string" && typeof claims?.email === "string" && isItsEmail(claims.email)) {
    return { id: claims.sub, email: claims.email.toLowerCase() };
  }

  const { data: { user } } = await supabase.auth.getUser();
  if (!user?.email_confirmed_at || !isItsEmail(user.email ?? "")) {
    return null;
  }
  return { id: user.id, email: (user.email ?? "").toLowerCase() };
}

export const requireItsSession = cache(async () => {
  const supabase = await createSupabaseServerClient();
  if (!supabase) redirect("/login");
  const user = await resolveSessionActor(supabase);
  if (!user) redirect("/login");
  return { supabase, user };
});

/**
 * Mengambil daftar workspace yang dapat diakses beserta profil & sorotan secara
 * terdeduplikasi per request (`React.cache`), sehingga `workspace/layout.tsx`
 * dan `workspace/page.tsx` berbagi satu kali RPC tanpa round-trip ganda.
 */
export const fetchAccessibleWorkspaces = cache(async () => {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return null;
  const user = await resolveSessionActor(supabase);
  if (!user) return null;
  const { data, error } = await supabase.rpc("workspace_list_accessible");
  return { supabase, user, data: data ?? null, error };
});

export interface ResolvedWorkspace {
  supabase: NonNullable<Awaited<ReturnType<typeof createSupabaseServerClient>>>;
  user: SessionActor;
  membership: Membership;
  name: string;
  subEventId: string | null;
  context: WorkspaceContextData;
}

export const requireWorkspace = cache(async (workspaceId: string): Promise<ResolvedWorkspace> => {
  if (!UUID_PATTERN.test(workspaceId)) notFound();
  const { supabase, user } = await requireItsSession();
  const { data, error } = await supabase.rpc("workspace_context", { p_workspace: workspaceId });
  if (error) {
    if (error.code === "42501") redirect("/login");
    console.error("[requireWorkspace]", error.code, error.message);
    throw new Error("Keanggotaan workspace belum dapat dimuat.");
  }
  if (!data) notFound();

  const membership: Membership = {
    workspaceId,
    role: data.role,
    position: data.position,
    kind: data.kind,
  };
  if (!can(membership, workspaceId, "workspace.read")) notFound();
  return {
    supabase,
    user,
    membership,
    name: data.name,
    subEventId: data.sub_event_id,
    context: data,
  };
});

export type ApiSessionResult =
  | {
      ok: true;
      supabase: NonNullable<Awaited<ReturnType<typeof createSupabaseServerClient>>>;
      user: SessionActor;
    }
  | { ok: false; status: 401 | 503; error: string };

/**
 * Helper sesi ITS untuk API lintas workspace (`/api/announcements`, `/api/requests`).
 */
export async function resolveApiSession(): Promise<ApiSessionResult> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return { ok: false, status: 503, error: "Supabase belum dikonfigurasi." };
  }
  const user = await resolveSessionActor(supabase);
  if (!user) {
    return { ok: false, status: 401, error: "Sesi ITS terverifikasi diperlukan." };
  }
  return { ok: true, supabase, user };
}

export type ApiWorkspaceResult =
  | {
      ok: true;
      supabase: NonNullable<Awaited<ReturnType<typeof createSupabaseServerClient>>>;
      user: SessionActor;
      membership: Membership;
      context: WorkspaceContextData;
    }
  | { ok: false; status: 400 | 401 | 403 | 500 | 503; error: string };

/**
 * Helper terpusat untuk API Route Handler agar mendukung cascading PO/BPH/Kadiv
 * dan bebas round-trip ganda.
 */
export async function resolveApiWorkspace(workspaceId: string): Promise<ApiWorkspaceResult> {
  if (!UUID_PATTERN.test(workspaceId)) {
    return { ok: false, status: 400, error: "Workspace tidak valid." };
  }
  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return { ok: false, status: 503, error: "Supabase belum dikonfigurasi." };
  }
  const user = await resolveSessionActor(supabase);
  if (!user) {
    return { ok: false, status: 401, error: "Sesi ITS terverifikasi diperlukan." };
  }
  const { data, error } = await supabase.rpc("workspace_context", { p_workspace: workspaceId });
  if (error) {
    if (error.code === "42501") {
      return { ok: false, status: 401, error: "Sesi ITS terverifikasi diperlukan." };
    }
    return { ok: false, status: 500, error: "Gagal memuat konteks workspace." };
  }
  if (!data) {
    return { ok: false, status: 403, error: "Akses workspace ditolak." };
  }
  const membership: Membership = {
    workspaceId,
    role: data.role,
    position: data.position,
    kind: data.kind,
  };
  if (!can(membership, workspaceId, "workspace.read")) {
    return { ok: false, status: 403, error: "Akses workspace ditolak." };
  }
  return { ok: true, supabase, user, membership, context: data };
}
