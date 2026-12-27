"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { organizationPositions } from "@/modules/access/organization-positions";
import { normalizeItsIdentifier, type OrganizationPosition } from "@/modules/access/policy";
import { requireItsSession } from "@/modules/access/server";

export interface WorkspaceFormState {
  revision?: number;
  value?: string;
  error?: string;
  message?: string;
}

export interface MemberFields {
  email: string;
  position: OrganizationPosition | "";
  subEvent: string;
}

export interface MemberFormState extends WorkspaceFormState {
  values?: MemberFields;
}

function failure(error: { code: string; message: string }): WorkspaceFormState {
  if (error.code === "P0001" || error.code === "42501") return { error: error.message };
  if (error.code === "23505") return { error: "Nama atau anggota sudah terdaftar." };
  return { error: "Perubahan belum tersimpan. Periksa isian dan coba lagi." };
}

export async function createPersonal(previous: WorkspaceFormState, form: FormData): Promise<WorkspaceFormState> {
  const { supabase } = await requireItsSession();
  const revision = (previous.revision ?? 0) + 1;
  const value = String(form.get("name") ?? "").trim();
  const { data, error } = await supabase.rpc("workspace_personal_create", { p_name: value });
  if (error) return { revision, value, ...failure(error) };
  revalidatePath("/workspace");
  redirect(`/workspace/${data}/finance`);
}

export async function createUnitWorkspace(
  parentWorkspace: string,
  unitType: "DIVISION" | "SUB_DIVISION",
  previous: WorkspaceFormState,
  form: FormData,
): Promise<WorkspaceFormState> {
  const { supabase } = await requireItsSession();
  const revision = (previous.revision ?? 0) + 1;
  const value = String(form.get("name") ?? "").trim();
  if (!value) {
    return {
      revision,
      value,
      error: unitType === "DIVISION" ? "Masukkan nama Divisi." : "Masukkan nama Sub-Divisi.",
    };
  }
  const { error } = await supabase.rpc("workspace_unit_create", {
    p_parent_workspace: parentWorkspace,
    p_name: value,
    p_unit_type: unitType,
  });
  if (error) return { revision, value, ...failure(error) };
  // Biarkan aksi klien selesai lalu segarkan halaman lewat router.refresh()
  // agar tidak bentrok dengan transisi useActionState di Next.js App Router.
  return {
    revision,
    message: unitType === "DIVISION" ? "Workspace Divisi dibuat." : "Workspace Sub-Divisi dibuat.",
  };
}

export async function createSubEvent(
  workspace: string,
  previous: WorkspaceFormState,
  form: FormData,
): Promise<WorkspaceFormState> {
  const { supabase } = await requireItsSession();
  const revision = (previous.revision ?? 0) + 1;
  const value = String(form.get("name") ?? "").trim();
  const { error } = await supabase.rpc("workspace_sub_event_create", {
    p_workspace: workspace, p_name: value,
  });
  if (error) return { revision, value, ...failure(error) };
  // Biarkan aksi klien selesai lebih dahulu lalu segarkan daftar lewat router.refresh()
  // agar tidak bentrok dengan transisi useActionState di Next.js App Router.
  return { revision, message: "Sub-event ditambahkan." };
}

export async function changeMember(
  workspace: string,
  member: string | null,
  remove: boolean,
  previous: MemberFormState,
  form: FormData,
): Promise<MemberFormState> {
  const { supabase, user } = await requireItsSession();
  const revision = (previous.revision ?? 0) + 1;
  const position = String(form.get("position") ?? "") as OrganizationPosition;
  const rawEmail = String(form.get("email") ?? "").trim();
  const normalizedEmail = member ? null : normalizeItsIdentifier(rawEmail);
  const values: MemberFields = {
    email: rawEmail,
    position: organizationPositions.includes(position) ? position : "",
    subEvent: position === "STAFF" ? String(form.get("sub_event") ?? "") : "",
  };
  if (!remove && !values.position) return { revision, values, error: "Pilih jabatan organisasi." };
  if (!member && !remove && !normalizedEmail) {
    return { revision, values, error: "Masukkan NRP atau email @student.its.ac.id yang valid." };
  }
  const { error } = await supabase.rpc("workspace_member_write", {
    p_workspace: workspace,
    p_member: member,
    p_email: normalizedEmail,
    p_position: !remove && values.position ? values.position : null,
    p_sub_event: !remove ? values.subEvent || null : null,
    p_remove: remove,
  });
  if (error) return { revision, values, ...failure(error) };

  if (remove && member === user.id) {
    revalidatePath("/workspace");
    redirect("/workspace");
  }
  // Selesaikan mutasi lebih dahulu lalu segarkan daftar anggota di klien lewat router.refresh().
  return { revision, message: remove ? "Akses anggota dicabut." : member ? "Jabatan dan penugasan disimpan." : "Anggota ditambahkan." };
}
