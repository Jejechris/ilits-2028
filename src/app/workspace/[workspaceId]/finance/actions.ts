"use server";

import { randomUUID } from "node:crypto";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { financeFields, isGoogleReceiptUrl, type FinanceAction } from "@/modules/finance/types";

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
  const receiptUrl = typeof input.receipt_url === "string" ? input.receipt_url : "";
  if (action === "TRANSACTION_SUBMIT" && receiptUrl && !isGoogleReceiptUrl(receiptUrl)) {
    return { ...failure, error: "Tautan bukti nota harus menggunakan domain drive.google.com atau docs.google.com." };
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

  // Selesaikan mutasi lebih dahulu dengan kunci idempoten baru agar soft refresh klien bisa langsung dipakai ulang.
  return {
    request: randomUUID(),
    attempt: (state.attempt ?? 0) + 1,
    message: action === "TRANSACTION_SUBMIT" ? "Transaksi tersimpan." : "Perubahan tersimpan.",
  };
}
