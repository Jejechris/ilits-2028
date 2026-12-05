"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { financeFields, type FinanceAction } from "@/modules/finance/types";

export interface FinanceFormState {
  request: string;
  message?: string;
  error?: string;
}

export async function writeFinance(
  workspaceId: string,
  action: FinanceAction,
  state: FinanceFormState,
  form: FormData,
): Promise<FinanceFormState> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return { request: state.request, error: "Layanan keuangan belum dikonfigurasi." };

  const input = Object.fromEntries(financeFields[action].map((key) => [
    key,
    key === "members" ? form.getAll(key).map(String) : String(form.get(key) ?? "").trim(),
  ]));
  const { error } = await supabase.rpc("finance_write", {
    p_workspace: workspaceId,
    p_action: action,
    p_input: input,
    p_request: state.request,
  });

  if (error) {
    const message = error.code === "P0001" || error.code === "42501"
      ? error.message
      : error.code === "23505" ? "Nama atau data tersebut sudah terdaftar." : "Data belum tersimpan. Periksa isian dan coba lagi.";
    return { request: state.request, error: message };
  }

  revalidatePath(`/workspace/${workspaceId}/finance`);
  return { request: randomUUID(), message: "Perubahan tersimpan." };
}
