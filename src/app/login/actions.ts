"use server";

import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { isItsEmail, normalizeItsIdentifier } from "@/modules/access/policy";

export interface PasswordLoginState {
  draftIdentifier?: string;
  attempt?: number;
  error?: string;
}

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

export async function loginWithPassword(
  state: PasswordLoginState,
  form: FormData,
): Promise<PasswordLoginState> {
  const attempt = (state.attempt ?? 0) + 1;
  const rawIdentifier = String(form.get("identifier") ?? "").trim();
  const password = String(form.get("password") ?? "");

  const email = normalizeItsIdentifier(rawIdentifier);
  if (!email) {
    return {
      attempt,
      draftIdentifier: rawIdentifier || undefined,
      error: "Gunakan NRP (misal 5025261204) atau email @student.its.ac.id.",
    };
  }

  if (!password) {
    return {
      attempt,
      draftIdentifier: rawIdentifier || undefined,
      error: "Masukkan password akun kamu.",
    };
  }

  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return {
      attempt,
      draftIdentifier: rawIdentifier || undefined,
      error: "Layanan masuk belum dikonfigurasi.",
    };
  }

  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error || !data.user) {
    return {
      attempt,
      draftIdentifier: rawIdentifier || undefined,
      error: "Username atau password salah. Jika baru pertama kali masuk, buka tab Aktivasi / Atur Password.",
    };
  }

  if (!data.user.email_confirmed_at || !isItsEmail(data.user.email ?? "")) {
    await supabase.auth.signOut({ scope: "local" });
    return {
      attempt,
      draftIdentifier: rawIdentifier || undefined,
      error: "Username atau password salah. Jika baru pertama kali masuk, buka tab Aktivasi / Atur Password.",
    };
  }

  try {
    await supabase.rpc("workspace_claim_invites");
  } catch {
    // Non-fatal: undangan pre-approved tetap dapat diklaim pada sesi berikutnya.
  }

  let needsProfileSetup = false;
  try {
    const { data: profile } = await supabase.rpc("profile_self");
    if (!profile?.full_name?.trim()) {
      needsProfileSetup = true;
    }
  } catch {
    // Non-fatal: jika pembacaan profil gagal sementara, tetap arahkan ke workspace.
  }

  redirect(needsProfileSetup ? "/setup-password" : "/workspace");
}

export async function login(state: LoginState, form: FormData): Promise<LoginState> {
  const attempt = (state.attempt ?? 0) + 1;
  if (form.get("intent") === "reset") {
    const preservedEmail = String(form.get("email") ?? state.email ?? "").trim().toLowerCase();
    return { attempt, draftEmail: preservedEmail || undefined };
  }

  if (!state.email) {
    const rawInput = String(form.get("email") ?? "").trim();
    const email = normalizeItsIdentifier(rawInput);
    if (!email) {
      return {
        attempt,
        draftEmail: rawInput || undefined,
        error: "Gunakan NRP atau email @student.its.ac.id.",
      };
    }

    const supabase = await createSupabaseServerClient();
    if (!supabase) {
      return { attempt, draftEmail: rawInput || undefined, error: "Layanan masuk belum dikonfigurasi." };
    }

    const { error } = await supabase.auth.signInWithOtp({
      email,
      options: { emailRedirectTo: `${resolveAuthCallbackUrl()}?next=/setup-password` },
    });
    return error
      ? {
          attempt,
          draftEmail: rawInput || undefined,
          error: "Kode belum terkirim. Periksa alamat email atau coba lagi sebentar.",
        }
      : { attempt, email };
  }

  const email = state.email.trim().toLowerCase();
  if (!isItsEmail(email)) {
    return { attempt, draftEmail: email, error: "Gunakan NRP atau email @student.its.ac.id." };
  }

  const supabase = await createSupabaseServerClient();
  if (!supabase) return { attempt, email, error: "Layanan masuk belum dikonfigurasi." };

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

  redirect("/setup-password");
}
