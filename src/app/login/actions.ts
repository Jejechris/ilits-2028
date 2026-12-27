"use server";

import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { isItsEmail } from "@/modules/access/policy";

export interface LoginState {
  email?: string;
  draftEmail?: string;
  attempt?: number;
  error?: string;
}

function resolveAuthCallbackUrl(): string {
  const configured = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (configured) return `${configured.replace(/\/+$/, "")}/auth/callback`;
  const vercelProd = process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim();
  if (vercelProd) return `https://${vercelProd.replace(/^https?:\/\//, "").replace(/\/+$/, "")}/auth/callback`;
  return "http://127.0.0.1:3000/auth/callback";
}

export async function login(state: LoginState, form: FormData): Promise<LoginState> {
  const attempt = (state.attempt ?? 0) + 1;
  if (form.get("intent") === "reset") {
    const preservedEmail = String(form.get("email") ?? state.email ?? "").trim().toLowerCase();
    return { attempt, draftEmail: preservedEmail || undefined };
  }

  const email = (state.email ?? String(form.get("email") ?? "")).trim().toLowerCase();
  if (!isItsEmail(email)) return { attempt, draftEmail: email, error: "Gunakan email @student.its.ac.id." };

  const supabase = await createSupabaseServerClient();
  if (!supabase) return { attempt, draftEmail: email, error: "Layanan masuk belum dikonfigurasi." };

  if (!state.email) {
    const { error } = await supabase.auth.signInWithOtp({
      email,
      options: { emailRedirectTo: resolveAuthCallbackUrl() },
    });
    return error
      ? { attempt, draftEmail: email, error: "Kode belum terkirim. Periksa alamat email atau coba lagi sebentar." }
      : { attempt, email };
  }

  const token = String(form.get("code") ?? "").trim();
  if (!/^\d{6}$/.test(token)) return { attempt, email, error: "Masukkan kode enam digit." };

  const { data, error } = await supabase.auth.verifyOtp({ email, token, type: "email" });
  if (error || !data.user?.email_confirmed_at || !isItsEmail(data.user.email ?? "")) {
    return { attempt, email, error: "Kode salah atau kedaluwarsa. Periksa kode atau minta kode baru." };
  }

  try {
    await supabase.rpc("workspace_claim_invites");
  } catch {
    // Non-fatal: undangan pre-approved tetap dapat diklaim pada sesi berikutnya.
  }

  redirect("/workspace");
}
