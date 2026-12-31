"use server";

import { randomUUID } from "node:crypto";
import { requireItsSession } from "@/modules/access/server";
import {
  eventFields,
  jukjukDivisions,
  qcFeasibilityStatuses,
  vipStatuses,
  type EventCommand,
  type EventScope,
  type QcFeasibilityStatus,
  type VipStatus,
} from "@/modules/events/types";
import { isValidReferenceUrl } from "@/modules/requests/types";

export interface EventFormState {
  request: string;
  attempt?: number;
  values?: Record<string, string>;
  error?: string;
  message?: string;
}

export interface VipFormState {
  attempt?: number;
  values?: Record<string, string>;
  error?: string;
  message?: string;
}

export async function saveEvent(
  scope: EventScope, command: EventCommand, state: EventFormState, form: FormData,
): Promise<EventFormState> {
  const { supabase } = await requireItsSession();
  if (!Object.hasOwn(eventFields, command)) {
    return { request: state.request, attempt: (state.attempt ?? 0) + 1, error: "Perintah Event Hub tidak dikenali." };
  }
  const values = Object.fromEntries(
    eventFields[command].map((key) => [key, String(form.get(key) ?? "").trim()]),
  );
  const input: Record<string, unknown> = { ...values };
  const failure = { request: state.request, attempt: (state.attempt ?? 0) + 1, values };
  if (command === "RUNDOWN_SAVE") {
    const assignments: Record<string, string> = {};
    for (const div of jukjukDivisions) {
      const val = String(form.get(`div_${div}`) ?? "").trim();
      values[`div_${div}`] = val;
      if (val) {
        assignments[div] = val.slice(0, 350);
      }
    }
    input.division_assignments = assignments;
  }
  if (command === "PROGRESS_PROPOSE") {
    const mode = String(form.get("progress_mode") ?? "");
    values.progress_mode = mode;
    values.custom_progress = String(form.get("custom_progress") ?? "");
    const value = mode === "custom" ? values.custom_progress : mode;
    if (!/^\d{1,3}$/.test(value) || Number(value) > 100) {
      return { ...failure, error: "Masukkan progres bulat dari 0 hingga 100." };
    }
    input.progress = Number(value);
  }
  for (const key of ["ready", "approve"]) {
    if (input[key] === "true" || input[key] === "false") input[key] = input[key] === "true";
  }

  const { error } = await supabase.rpc("event_hub_write", {
    p_workspace: scope.workspace, p_event: scope.event, p_command: command,
    p_input: input, p_request: state.request,
  });
  if (error) {
    const message = ["P0001", "42501"].includes(error.code) ? error.message
      : error.code === "23505" ? "Nama atau pengajuan tersebut sudah terdaftar."
      : "Perubahan belum tersimpan. Periksa isian dan coba lagi.";
    return { ...failure, error: message };
  }
  return { request: randomUUID(), attempt: (state.attempt ?? 0) + 1, message: "Perubahan tersimpan." };
}

export async function saveVip(
  scope: EventScope, state: VipFormState, form: FormData,
): Promise<VipFormState> {
  const { supabase } = await requireItsSession();
  const action = String(form.get("action") ?? "SAVE").trim();
  const id = String(form.get("id") ?? "").trim();
  const name = String(form.get("name") ?? "").trim();
  const role = String(form.get("role") ?? "").trim();
  const loName = String(form.get("lo_name") ?? "").trim();
  const location = String(form.get("location") ?? "").trim();
  const statusRaw = String(form.get("status") ?? "NOT_ARRIVED").trim();
  const values = { id, name, role, lo_name: loName, location, status: statusRaw };
  const failure = { attempt: (state.attempt ?? 0) + 1, values };

  if (action === "DELETE") {
    const { error } = await supabase.rpc("vip_save", {
      p_workspace: scope.workspace,
      p_sub_event: scope.event,
      p_input: { action: "DELETE", id },
    });
    if (error) {
      return { ...failure, error: ["P0001", "42501"].includes(error.code) ? error.message : "Data VIP belum dapat dihapus." };
    }
    return { attempt: (state.attempt ?? 0) + 1, message: "Data VIP dihapus." };
  }

  if (!vipStatuses.includes(statusRaw as VipStatus)) {
    return { ...failure, error: "Pilih status kehadiran VIP yang valid." };
  }

  const payload: Record<string, string | null> = {
    status: statusRaw,
    location: location || null,
    lo_name: loName || null,
  };
  if (id) {
    payload.id = id;
  } else {
    if (!name || !role) {
      return { ...failure, error: "Nama dan jabatan/peran tamu VIP wajib diisi." };
    }
    payload.name = name;
    payload.role = role;
  }

  const { error } = await supabase.rpc("vip_save", {
    p_workspace: scope.workspace,
    p_sub_event: scope.event,
    p_input: payload,
  });
  if (error) {
    const message = ["P0001", "42501"].includes(error.code)
      ? error.message
      : "Perubahan VIP belum tersimpan. Periksa isian dan coba lagi.";
    return { ...failure, error: message };
  }

  return { attempt: (state.attempt ?? 0) + 1, message: id ? "Status VIP diperbarui." : "Tamu VIP ditambahkan." };
}

export async function saveKpi(
  scope: EventScope,
  state: VipFormState,
  form: FormData,
): Promise<VipFormState> {
  const { supabase } = await requireItsSession();
  const action = String(form.get("action") ?? "SAVE").trim().toUpperCase();
  const id = String(form.get("id") ?? "").trim();
  const indicatorName = String(form.get("indicator_name") ?? "").trim();
  const weightPct = String(form.get("weight_pct") ?? "0").trim();
  const targetValue = String(form.get("target_value") ?? "").trim();
  const actualValue = String(form.get("actual_value") ?? "0").trim();
  const unitLabel = String(form.get("unit_label") ?? "unit").trim();
  const notes = String(form.get("notes") ?? "").trim();
  const values = {
    id,
    indicator_name: indicatorName,
    weight_pct: weightPct,
    target_value: targetValue,
    actual_value: actualValue,
    unit_label: unitLabel,
    notes,
  };
  const failure = { attempt: (state.attempt ?? 0) + 1, values };

  if (action === "DELETE") {
    const { error } = await supabase.rpc("event_kpi_save", {
      p_workspace: scope.workspace,
      p_event: scope.event,
      p_input: { action: "DELETE", id },
    });
    if (error) {
      return {
        ...failure,
        error: ["P0001", "42501"].includes(error.code) ? error.message : "Indikator KPI gagal dihapus.",
      };
    }
    return { attempt: (state.attempt ?? 0) + 1, message: "Indikator KPI dihapus." };
  }

  const { error } = await supabase.rpc("event_kpi_save", {
    p_workspace: scope.workspace,
    p_event: scope.event,
    p_input: {
      action: "SAVE",
      id: id || null,
      indicator_name: indicatorName,
      weight_pct: weightPct,
      target_value: targetValue,
      actual_value: actualValue,
      unit_label: unitLabel || "unit",
      notes: notes || null,
    },
  });
  if (error) {
    return {
      ...failure,
      error: ["P0001", "42501"].includes(error.code) ? error.message : "Indikator KPI gagal disimpan.",
    };
  }
  return { attempt: (state.attempt ?? 0) + 1, message: id ? "Indikator KPI diperbarui." : "Indikator KPI ditambahkan." };
}

export async function saveQcLog(
  scope: EventScope,
  state: VipFormState,
  form: FormData,
): Promise<VipFormState> {
  const { supabase } = await requireItsSession();
  const action = String(form.get("action") ?? "SAVE").trim().toUpperCase();
  const id = String(form.get("id") ?? "").trim();
  const departmentOrVendor = String(form.get("department_or_vendor") ?? "").trim();
  const itemName = String(form.get("item_name") ?? "").trim();
  const specification = String(form.get("specification") ?? "").trim();
  const quantity = String(form.get("quantity") ?? "1").trim();
  const conditionBefore = String(form.get("condition_before") ?? "").trim();
  const conditionAfter = String(form.get("condition_after") ?? "").trim();
  const feasibilityStatus = String(form.get("feasibility_status") ?? "LAYAK").trim().toUpperCase();
  const beforePhotoUrl = String(form.get("before_photo_url") ?? "").trim();
  const afterPhotoUrl = String(form.get("after_photo_url") ?? "").trim();

  const values = {
    id,
    department_or_vendor: departmentOrVendor,
    item_name: itemName,
    specification,
    quantity,
    condition_before: conditionBefore,
    condition_after: conditionAfter,
    feasibility_status: feasibilityStatus,
    before_photo_url: beforePhotoUrl,
    after_photo_url: afterPhotoUrl,
  };
  const failure = { attempt: (state.attempt ?? 0) + 1, values };

  if (action === "DELETE") {
    const { error } = await supabase.rpc("event_qc_save", {
      p_workspace: scope.workspace,
      p_event: scope.event,
      p_input: { action: "DELETE", id },
    });
    if (error) {
      return {
        ...failure,
        error: ["P0001", "42501"].includes(error.code) ? error.message : "Log QC gagal dihapus.",
      };
    }
    return { attempt: (state.attempt ?? 0) + 1, message: "Log QC dihapus." };
  }

  if (!qcFeasibilityStatuses.includes(feasibilityStatus as QcFeasibilityStatus)) {
    return { ...failure, error: "Pilih status kelayakan barang yang valid." };
  }
  if (beforePhotoUrl && !isValidReferenceUrl(beforePhotoUrl)) {
    return { ...failure, error: "Tautan foto sebelum pakai harus dari Google Drive, Docs, atau Canva." };
  }
  if (afterPhotoUrl && !isValidReferenceUrl(afterPhotoUrl)) {
    return { ...failure, error: "Tautan foto sesudah pakai harus dari Google Drive, Docs, atau Canva." };
  }

  const { error } = await supabase.rpc("event_qc_save", {
    p_workspace: scope.workspace,
    p_event: scope.event,
    p_input: {
      action: "SAVE",
      id: id || null,
      department_or_vendor: departmentOrVendor,
      item_name: itemName,
      specification: specification || null,
      quantity,
      condition_before: conditionBefore || null,
      condition_after: conditionAfter || null,
      feasibility_status: feasibilityStatus,
      before_photo_url: beforePhotoUrl || null,
      after_photo_url: afterPhotoUrl || null,
    },
  });
  if (error) {
    return {
      ...failure,
      error: ["P0001", "42501"].includes(error.code) ? error.message : "Log QC gagal disimpan.",
    };
  }
  return { attempt: (state.attempt ?? 0) + 1, message: id ? "Log QC diperbarui." : "Log QC dicatat." };
}
