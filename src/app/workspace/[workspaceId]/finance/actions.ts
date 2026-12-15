"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { financeFields, type FinanceAction } from "@/modules/finance/types";

export interface FinanceFormState {
  request: string;
  attempt?: number;
  values?: Record<string, string | string[]>;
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
  const failure = { request: state.request, attempt: (state.attempt ?? 0) + 1, values: input };
  const amount = input.amount;
  if (typeof amount === "string" && (!/^\d+([.,]\d{1,2})?$/.test(amount) || !/[1-9]/.test(amount))) {
    return { ...failure, error: "Masukkan nominal di atas Rp 0 dengan maksimal dua angka desimal." };
  }
  const { error } = await supabase.rpc("finance_write", {
    p_workspace: workspaceId,
    p_action: action,
    p_input: typeof amount === "string" ? { ...input, amount: amount.replace(",", ".") } : input,
    p_request: state.request,
  });

  if (error) {
    const message = error.code === "P0001" || error.code === "42501"
      ? error.message
      : error.code === "23505" ? "Nama atau data tersebut sudah terdaftar." : "Data belum tersimpan. Periksa isian dan coba lagi.";
    return { ...failure, error: message };
  }

  if (action === "TRANSACTION_SUBMIT") return { request: state.request, message: "Transaksi tersimpan." };
  revalidatePath(`/workspace/${workspaceId}/finance`);
  return { request: randomUUID(), message: "Perubahan tersimpan." };
}
