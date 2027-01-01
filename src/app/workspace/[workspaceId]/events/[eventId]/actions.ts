"use server";

import { randomUUID } from "node:crypto";
import { requireItsSession } from "@/modules/access/server";
import {
  corridorSides,
  eventFields,
  jukjukDivisions,
  mobilizationStatuses,
  mobilizationTransportModes,
  planVariants,
  playbookCategories,
  playbookSeverities,
  qcFeasibilityStatuses,
  screenCueTypes,
  vipStatuses,
  type CorridorSide,
  type EventCommand,
  type EventScope,
  type MobilizationStatus,
  type MobilizationTransportMode,
  type PlanVariant,
  type PlaybookCategory,
  type PlaybookSeverity,
  type QcFeasibilityStatus,
  type ScreenCueType,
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

    const rawCue = (values.screen_cue_type || "NONE").toUpperCase();
    if (!screenCueTypes.includes(rawCue as ScreenCueType)) {
      return { ...failure, error: "Pilih jenis cue layar operator LTE yang valid." };
    }
    input.screen_cue_type = rawCue;
    input.screen_cue_notes = values.screen_cue_notes ? values.screen_cue_notes.slice(0, 300) : null;

    if (values.max_turnaround_minutes) {
      if (!/^\d{1,3}$/.test(values.max_turnaround_minutes)) {
        return { ...failure, error: "Batas durasi turnaround rotasi harus angka bulat antara 1 dan 240 menit." };
      }
      const parsedTurnaround = Number(values.max_turnaround_minutes);
      if (parsedTurnaround < 1 || parsedTurnaround > 240) {
        return { ...failure, error: "Batas durasi turnaround rotasi harus antara 1 dan 240 menit." };
      }
      input.max_turnaround_minutes = parsedTurnaround;
    } else {
      input.max_turnaround_minutes = null;
    }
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

export async function saveFieldZone(
  scope: EventScope,
  state: VipFormState,
  form: FormData,
): Promise<VipFormState> {
  const { supabase } = await requireItsSession();
  const action = String(form.get("action") ?? "SAVE").trim().toUpperCase();
  const id = String(form.get("id") ?? "").trim();
  const zoneCode = String(form.get("zone_code") ?? "").trim().toUpperCase();
  const zoneName = String(form.get("zone_name") ?? "").trim();
  const planVariant = String(form.get("plan_variant") ?? "PLAN_A").trim().toUpperCase();
  const isActivePlan = String(form.get("is_active_plan") ?? "true").trim() !== "false";
  const departmentsRaw = String(form.get("departments") ?? "").trim();
  const picProfileId = String(form.get("pic_profile_id") ?? "").trim();
  const picLabel = String(form.get("pic_label") ?? "").trim();
  const contingencyNotes = String(form.get("contingency_notes") ?? "").trim();

  const values = {
    id,
    zone_code: zoneCode,
    zone_name: zoneName,
    plan_variant: planVariant,
    departments: departmentsRaw,
    pic_profile_id: picProfileId,
    pic_label: picLabel,
    contingency_notes: contingencyNotes,
  };
  const failure = { attempt: (state.attempt ?? 0) + 1, values };

  if (action === "ACTIVATE_PLAN") {
    if (!planVariants.includes(planVariant as PlanVariant)) {
      return { ...failure, error: "Pilih varian Plan yang valid." };
    }
    const { error } = await supabase.rpc("event_field_zone_save", {
      p_workspace: scope.workspace,
      p_event: scope.event,
      p_input: { action: "ACTIVATE_PLAN", plan_variant: planVariant },
    });
    if (error) {
      return {
        ...failure,
        error: ["P0001", "42501"].includes(error.code) ? error.message : "Gagal mengganti plan aktif.",
      };
    }
    return { attempt: (state.attempt ?? 0) + 1, message: `${planVariant} diaktifkan sebagai plan lapangan utama.` };
  }

  if (action === "DELETE") {
    const { error } = await supabase.rpc("event_field_zone_save", {
      p_workspace: scope.workspace,
      p_event: scope.event,
      p_input: { action: "DELETE", id },
    });
    if (error) {
      return {
        ...failure,
        error: ["P0001", "42501"].includes(error.code) ? error.message : "Zona wilayah gagal dihapus.",
      };
    }
    return { attempt: (state.attempt ?? 0) + 1, message: "Zona wilayah dihapus." };
  }

  if (!planVariants.includes(planVariant as PlanVariant)) {
    return { ...failure, error: "Pilih varian Plan yang valid." };
  }

  const departments = departmentsRaw
    .split(/[,\r\n;]+/)
    .map((part) => part.trim())
    .filter(Boolean)
    .slice(0, 30);

  const { error } = await supabase.rpc("event_field_zone_save", {
    p_workspace: scope.workspace,
    p_event: scope.event,
    p_input: {
      action: "SAVE",
      id: id || null,
      zone_code: zoneCode,
      zone_name: zoneName,
      plan_variant: planVariant,
      is_active_plan: isActivePlan,
      departments,
      pic_profile_id: picProfileId || null,
      pic_label: picLabel || null,
      contingency_notes: contingencyNotes || null,
    },
  });
  if (error) {
    return {
      ...failure,
      error: ["P0001", "42501"].includes(error.code) ? error.message : "Zona wilayah gagal disimpan.",
    };
  }
  return { attempt: (state.attempt ?? 0) + 1, message: id ? "Zona wilayah diperbarui." : "Zona wilayah ditambahkan." };
}

export async function saveMobilizationWave(
  scope: EventScope,
  state: VipFormState,
  form: FormData,
): Promise<VipFormState> {
  const { supabase } = await requireItsSession();
  const action = String(form.get("action") ?? "SAVE").trim().toUpperCase();
  const id = String(form.get("id") ?? "").trim();
  const status = String(form.get("status") ?? "BELUM_BERANGKAT").trim().toUpperCase();
  const fieldNotes = String(form.get("field_notes") ?? "").trim();

  if (action === "UPDATE_STATUS") {
    if (!mobilizationStatuses.includes(status as MobilizationStatus)) {
      return { attempt: (state.attempt ?? 0) + 1, error: "Status gelombang tidak valid." };
    }
    const { error } = await supabase.rpc("event_mobilization_save", {
      p_workspace: scope.workspace,
      p_event: scope.event,
      p_input: { action: "UPDATE_STATUS", id, status, field_notes: fieldNotes || null },
    });
    if (error) {
      return {
        attempt: (state.attempt ?? 0) + 1,
        error: ["P0001", "42501"].includes(error.code) ? error.message : "Status gelombang gagal diperbarui.",
      };
    }
    return { attempt: (state.attempt ?? 0) + 1, message: "Status gelombang mobilisasi diperbarui." };
  }

  if (action === "DELETE") {
    const { error } = await supabase.rpc("event_mobilization_save", {
      p_workspace: scope.workspace,
      p_event: scope.event,
      p_input: { action: "DELETE", id },
    });
    if (error) {
      return {
        attempt: (state.attempt ?? 0) + 1,
        error: ["P0001", "42501"].includes(error.code) ? error.message : "Gelombang mobilisasi gagal dihapus.",
      };
    }
    return { attempt: (state.attempt ?? 0) + 1, message: "Gelombang mobilisasi dihapus." };
  }

  const waveOrder = String(form.get("wave_order") ?? "1").trim();
  const corridorSide = String(form.get("corridor_side") ?? "KANAN").trim().toUpperCase();
  const facultyCode = String(form.get("faculty_code") ?? "").trim().toUpperCase();
  const departmentCount = String(form.get("department_count") ?? "1").trim();
  const originPoint = String(form.get("origin_point") ?? "").trim();
  const destinationPoint = String(form.get("destination_point") ?? "").trim();
  const transportMode = String(form.get("transport_mode") ?? "JALAN_KAKI").trim().toUpperCase();
  const vehicleUnits = String(form.get("vehicle_units") ?? "0").trim();
  const scheduledStart = String(form.get("scheduled_start") ?? "").trim();
  const scheduledEnd = String(form.get("scheduled_end") ?? "").trim();

  const values = {
    id,
    wave_order: waveOrder,
    corridor_side: corridorSide,
    faculty_code: facultyCode,
    department_count: departmentCount,
    origin_point: originPoint,
    destination_point: destinationPoint,
    transport_mode: transportMode,
    vehicle_units: vehicleUnits,
    scheduled_start: scheduledStart,
    scheduled_end: scheduledEnd,
    status,
    field_notes: fieldNotes,
  };
  const failure = { attempt: (state.attempt ?? 0) + 1, values };

  if (!corridorSides.includes(corridorSide as CorridorSide)) {
    return { ...failure, error: "Pilih sisi koridor mobilisasi yang valid." };
  }
  if (!mobilizationTransportModes.includes(transportMode as MobilizationTransportMode)) {
    return { ...failure, error: "Pilih moda transportasi mobilisasi yang valid." };
  }
  if (!mobilizationStatuses.includes(status as MobilizationStatus)) {
    return { ...failure, error: "Pilih status gelombang yang valid." };
  }

  const { error } = await supabase.rpc("event_mobilization_save", {
    p_workspace: scope.workspace,
    p_event: scope.event,
    p_input: {
      action: "SAVE",
      id: id || null,
      wave_order: waveOrder,
      corridor_side: corridorSide,
      faculty_code: facultyCode,
      department_count: departmentCount,
      origin_point: originPoint,
      destination_point: destinationPoint,
      transport_mode: transportMode,
      vehicle_units: vehicleUnits,
      scheduled_start: scheduledStart || null,
      scheduled_end: scheduledEnd || null,
      status,
      field_notes: fieldNotes || null,
    },
  });
  if (error) {
    return {
      ...failure,
      error: ["P0001", "42501"].includes(error.code) ? error.message : "Gelombang mobilisasi gagal disimpan.",
    };
  }
  return { attempt: (state.attempt ?? 0) + 1, message: id ? "Gelombang mobilisasi diperbarui." : "Gelombang mobilisasi ditambahkan." };
}

export async function savePlaybook(
  scope: EventScope,
  state: VipFormState,
  form: FormData,
): Promise<VipFormState> {
  const { supabase } = await requireItsSession();
  const action = String(form.get("action") ?? "SAVE").trim().toUpperCase();
  const id = String(form.get("id") ?? "").trim();

  if (action === "DELETE") {
    const { error } = await supabase.rpc("event_playbook_save", {
      p_workspace: scope.workspace,
      p_event: scope.event,
      p_input: { action: "DELETE", id },
    });
    if (error) {
      return {
        attempt: (state.attempt ?? 0) + 1,
        error: ["P0001", "42501"].includes(error.code) ? error.message : "Playbook darurat gagal dihapus.",
      };
    }
    return { attempt: (state.attempt ?? 0) + 1, message: "Playbook darurat dihapus." };
  }

  const category = String(form.get("category") ?? "LAINNYA").trim().toUpperCase();
  const triggerScenario = String(form.get("trigger_scenario") ?? "").trim();
  const severity = String(form.get("severity") ?? "MEDIUM").trim().toUpperCase();
  const ownerDivision = String(form.get("owner_division") ?? "").trim();
  const mitigationSteps = String(form.get("mitigation_steps") ?? "").trim();
  const escalationContactRole = String(form.get("escalation_contact_role") ?? "").trim();

  const values = {
    id,
    category,
    trigger_scenario: triggerScenario,
    severity,
    owner_division: ownerDivision,
    mitigation_steps: mitigationSteps,
    escalation_contact_role: escalationContactRole,
  };
  const failure = { attempt: (state.attempt ?? 0) + 1, values };

  if (!playbookCategories.includes(category as PlaybookCategory)) {
    return { ...failure, error: "Pilih kategori skenario darurat yang valid." };
  }
  if (!playbookSeverities.includes(severity as PlaybookSeverity)) {
    return { ...failure, error: "Pilih tingkat keparahan yang valid." };
  }

  const { error } = await supabase.rpc("event_playbook_save", {
    p_workspace: scope.workspace,
    p_event: scope.event,
    p_input: {
      action: "SAVE",
      id: id || null,
      category,
      trigger_scenario: triggerScenario,
      severity,
      owner_division: ownerDivision,
      mitigation_steps: mitigationSteps,
      escalation_contact_role: escalationContactRole || null,
    },
  });
  if (error) {
    return {
      ...failure,
      error: ["P0001", "42501"].includes(error.code) ? error.message : "Playbook darurat gagal disimpan.",
    };
  }
  return { attempt: (state.attempt ?? 0) + 1, message: id ? "Playbook darurat diperbarui." : "Playbook darurat ditambahkan." };
}
