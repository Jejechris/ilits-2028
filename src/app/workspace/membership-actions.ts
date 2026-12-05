"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { organizationPositions } from "@/modules/access/organization-positions";
import type { OrganizationPosition } from "@/modules/access/policy";
import { requireItsSession } from "@/modules/access/server";

export interface WorkspaceFormState {
  error?: string;
  message?: string;
}

function failure(error: { code: string; message: string }): WorkspaceFormState {
  if (error.code === "P0001" || error.code === "42501") return { error: error.message };
  if (error.code === "23505") return { error: "Nama atau anggota sudah terdaftar." };
  return { error: "Perubahan belum tersimpan. Periksa isian dan coba lagi." };
}

export async function createPersonal(_: WorkspaceFormState, form: FormData): Promise<WorkspaceFormState> {
  const { supabase } = await requireItsSession();
  const { data, error } = await supabase.rpc("workspace_personal_create", { p_name: String(form.get("name") ?? "").trim() });
  if (error) return failure(error);
  revalidatePath("/workspace");
  redirect(`/workspace/${data}/finance`);
}

export async function createSubEvent(workspace: string, _: WorkspaceFormState, form: FormData): Promise<WorkspaceFormState> {
  const { supabase } = await requireItsSession();
  const { error } = await supabase.rpc("workspace_sub_event_create", {
    p_workspace: workspace, p_name: String(form.get("name") ?? "").trim(),
  });
  if (error) return failure(error);
  revalidatePath(`/workspace/${workspace}`);
  return { message: "Sub-event ditambahkan." };
}

export async function changeMember(
  workspace: string,
  member: string | null,
  remove: boolean,
  _: WorkspaceFormState,
  form: FormData,
): Promise<WorkspaceFormState> {
  const { supabase, user } = await requireItsSession();
  const position = String(form.get("position") ?? "") as OrganizationPosition;
  if (!remove && !organizationPositions.includes(position)) return { error: "Pilih jabatan organisasi." };
  const { error } = await supabase.rpc("workspace_member_write", {
    p_workspace: workspace,
    p_member: member,
    p_email: member ? null : String(form.get("email") ?? "").trim(),
    p_position: remove ? null : position,
    p_sub_event: !remove && position === "STAFF" ? String(form.get("sub_event") ?? "") || null : null,
    p_remove: remove,
  });
  if (error) return failure(error);

  revalidatePath("/workspace");
  revalidatePath(`/workspace/${workspace}`, "layout");
  if (remove && member === user.id) redirect("/workspace");
  return { message: remove ? "Akses anggota dicabut." : member ? "Jabatan dan penugasan disimpan." : "Anggota ditambahkan." };
}
