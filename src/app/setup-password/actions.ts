"use server";

import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { requireItsSession } from "@/modules/access/server";

export interface SetupAccountState {
  draftFullName?: string;
  attempt?: number;
  error?: string;
}

export async function completeAccountSetup(
  state: SetupAccountState,
  form: FormData,
): Promise<SetupAccountState> {
  const attempt = (state.attempt ?? 0) + 1;
  const fullName = String(form.get("full_name") ?? "").trim();
  const password = String(form.get("password") ?? "");
  const confirmPassword = String(form.get("confirm_password") ?? "");

  const { supabase } = await requireItsSession();

  const { data: currentProfile, error: profileError } = await supabase.rpc("profile_self");
  if (profileError) {
    return {
      attempt,
      draftFullName: fullName || undefined,
      error: "Data profil belum dapat dimuat. Muat ulang halaman lalu coba lagi.",
    };
  }

  const passwordConfigured = Boolean(currentProfile?.password_configured);

  if (fullName.length < 2 || fullName.length > 120) {
    return {
      attempt,
      draftFullName: fullName || undefined,
      error: "Nama lengkap harus diisi antara 2 sampai 120 karakter.",
    };
  }

  const shouldUpdatePassword = !passwordConfigured || password.length > 0 || confirmPassword.length > 0;

  if (shouldUpdatePassword) {
    if (password.length < 8) {
      return {
        attempt,
        draftFullName: fullName,
        error: "Password baru minimal 8 karakter.",
      };
    }

    if (password.length > 128) {
      return {
        attempt,
        draftFullName: fullName,
        error: "Password baru maksimal 128 karakter.",
      };
    }

    if (password !== confirmPassword) {
      return {
        attempt,
        draftFullName: fullName,
        error: "Konfirmasi password tidak cocok.",
      };
    }

    const { error: updateError } = await supabase.auth.updateUser({
      password,
      data: { full_name: fullName },
    });

    if (updateError) {
      const lowerMessage = updateError.message.toLowerCase();
      const friendlyError =
        lowerMessage.includes("different from the old password") || lowerMessage.includes("same password")
          ? "Password baru harus berbeda dari password sebelumnya."
          : "Password atau profil belum berhasil diperbarui. Coba lagi sebentar.";
      return {
        attempt,
        draftFullName: fullName,
        error: friendlyError,
      };
    }
  } else {
    const { error: updateError } = await supabase.auth.updateUser({
      data: { full_name: fullName },
    });

    if (updateError) {
      return {
        attempt,
        draftFullName: fullName,
        error: "Profil belum berhasil diperbarui. Coba lagi sebentar.",
      };
    }
  }

  const { error: rpcError } = await supabase.rpc("profile_complete_setup", {
    p_full_name: fullName,
    p_mark_password: !passwordConfigured || password.length > 0,
  });

  if (rpcError) {
    return {
      attempt,
      draftFullName: fullName,
      error: "Profil belum tersimpan ke database. Silakan coba lagi.",
    };
  }

  try {
    await supabase.rpc("workspace_claim_invites");
  } catch {
    // Non-fatal: undangan pre-approved tetap dapat diklaim pada sesi berikutnya.
  }

  redirect("/workspace");
}

export async function signOutFromSetup() {
  const supabase = await createSupabaseServerClient();
  if (supabase) await supabase.auth.signOut({ scope: "local" });
  redirect("/login");
}
