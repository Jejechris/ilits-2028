"use server";

import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { isItsEmail } from "@/modules/access/policy";

export interface LoginState {
  email?: string;
  error?: string;
}

export async function login(state: LoginState, form: FormData): Promise<LoginState> {
  if (form.get("intent") === "reset") return {};

  const email = (state.email ?? String(form.get("email") ?? "")).trim().toLowerCase();
  if (!isItsEmail(email)) return { error: "Gunakan email @student.its.ac.id." };

  const supabase = await createSupabaseServerClient();
  if (!supabase) return { error: "Layanan masuk belum dikonfigurasi." };

  if (!state.email) {
    const { error } = await supabase.auth.signInWithOtp({ email });
    return error
      ? { error: "Kode belum terkirim. Periksa alamat email atau coba lagi sebentar." }
      : { email };
  }

  const token = String(form.get("code") ?? "").trim();
  if (!/^\d{6}$/.test(token)) return { email, error: "Masukkan kode enam digit." };

  const { data, error } = await supabase.auth.verifyOtp({ email, token, type: "email" });
  if (error || !data.user?.email_confirmed_at || !isItsEmail(data.user.email ?? "")) {
    return { email, error: "Kode salah atau kedaluwarsa. Periksa kode atau minta kode baru." };
  }

  redirect("/workspace");
}
