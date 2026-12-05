import { notFound, redirect } from "next/navigation";
import { cache } from "react";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { can, isItsEmail } from "./policy";

export const requireItsSession = cache(async () => {
  const supabase = await createSupabaseServerClient();
  if (!supabase) redirect("/login");
  const { data: { user } } = await supabase.auth.getUser();
  if (!user?.email_confirmed_at || !isItsEmail(user.email ?? "")) redirect("/login");
  return { supabase, user };
});

export const requireWorkspace = cache(async (workspaceId: string) => {
  if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(workspaceId)) notFound();
  const { supabase, user } = await requireItsSession();
  const { data, error } = await supabase.from("workspace_members")
    .select("role, position, workspace_kind, sub_event_id, workspaces!inner(name)")
    .eq("workspace_id", workspaceId).eq("user_id", user.id).maybeSingle();
  if (error) throw new Error("Keanggotaan workspace belum dapat dimuat.");
  if (!data) notFound();

  const membership = { workspaceId, role: data.role, position: data.position, kind: data.workspace_kind };
  if (!can(membership, workspaceId, "workspace.read")) notFound();
  return { supabase, user, membership, name: data.workspaces.name, subEventId: data.sub_event_id };
});
