import type { EmailOtpType } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { isItsEmail } from "@/modules/access/policy";

const ALLOWED_OTP_TYPES = new Set<EmailOtpType>(["email", "signup", "magiclink", "recovery", "email_change"]);
type AllowedNextPath = "/workspace" | "/setup-password";

function resolveAllowedNext(raw: string | null): AllowedNextPath | null {
  const candidate = raw?.trim();
  if (candidate === "/workspace" || candidate === "/setup-password") {
    return candidate;
  }
  return null;
}

function redirectLoginError(requestUrl: string, reason: string, nextPath: AllowedNextPath | null) {
  const target = new URL("/login", requestUrl);
  if (nextPath === "/setup-password") {
    target.searchParams.set("mode", "activate");
  }
  target.searchParams.set("error", reason);
  const response = NextResponse.redirect(target);
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}

/**
 * Callback autentikasi email Supabase (mendukung PKCE ?code= dan ?token_hash=&type=).
 * Menjadi fallback aman apabila panitia mengklik tautan verifikasi pada email, selain kode OTP 6 digit.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code")?.trim();
  const tokenHash = url.searchParams.get("token_hash")?.trim();
  const rawType = url.searchParams.get("type")?.trim() as EmailOtpType | undefined;
  const nextPath = resolveAllowedNext(url.searchParams.get("next"));

  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return redirectLoginError(request.url, "Layanan masuk belum dikonfigurasi.", nextPath);
  }

  let verified = false;
  let pkceMismatch = false;
  if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    verified = !error;
    if (error && /code verifier|pkce/i.test(error.message)) pkceMismatch = true;
  } else if (tokenHash && rawType && ALLOWED_OTP_TYPES.has(rawType)) {
    const { error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type: rawType });
    verified = !error;
  }

  if (!verified) {
    return redirectLoginError(
      request.url,
      pkceMismatch
        ? "Buka tautan masuk dari browser yang sama saat kamu meminta kode, atau minta tautan masuk baru."
        : "Tautan verifikasi tidak valid atau sudah kedaluwarsa. Minta kode masuk baru.",
      nextPath,
    );
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user?.email_confirmed_at || !isItsEmail(user.email ?? "")) {
    await supabase.auth.signOut({ scope: "local" });
    return redirectLoginError(request.url, "Gunakan email @student.its.ac.id yang terverifikasi.", nextPath);
  }

  try {
    await supabase.rpc("workspace_claim_invites");
  } catch {
    // Non-fatal: undangan pre-approved tetap diklaim otomatis pada sesi berikutnya.
  }

  let profile: { full_name: string | null; password_configured: boolean } | null = null;
  try {
    const { data } = await supabase.rpc("profile_self");
    profile = data ?? null;
  } catch {
    profile = null;
  }

  const destination: AllowedNextPath =
    nextPath === "/setup-password" || !profile?.password_configured || !profile?.full_name?.trim()
      ? "/setup-password"
      : "/workspace";

  const response = NextResponse.redirect(new URL(destination, request.url));
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}
