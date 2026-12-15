"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { requireItsSession } from "@/modules/access/server";
import { eventFields, type EventCommand, type EventScope } from "@/modules/events/types";

export interface EventFormState {
  request: string;
  attempt?: number;
  values?: Record<string, string>;
  error?: string;
  message?: string;
  savedProgress?: boolean;
}

export async function saveEvent(
  scope: EventScope, command: EventCommand, state: EventFormState, form: FormData,
): Promise<EventFormState> {
  const { supabase } = await requireItsSession();
  const values = Object.fromEntries(
    eventFields[command].map((key) => [key, String(form.get(key) ?? "").trim()]),
  );
  const input: Record<string, string | boolean | number> = { ...values };
  const failure = { request: state.request, attempt: (state.attempt ?? 0) + 1, values };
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
  // A successful proposal replaces its own form with the pending review.
  // Let the client finish the action before loading that new task list.
  if (command === "PROGRESS_PROPOSE") return { request: state.request, savedProgress: true };
  revalidatePath(`/workspace/${scope.workspace}/events/${scope.event}`);
  return { request: randomUUID(), message: "Perubahan tersimpan." };
}
