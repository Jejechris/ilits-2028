import type { EmailOtpType } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { isItsEmail } from "@/modules/access/policy";

const ALLOWED_OTP_TYPES = new Set<EmailOtpType>(["email", "signup", "magiclink", "recovery", "email_change"]);

function redirectLoginError(requestUrl: string, reason: string) {
  const target = new URL("/login", requestUrl);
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

  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return redirectLoginError(request.url, "Layanan masuk belum dikonfigurasi.");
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
    );
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user?.email_confirmed_at || !isItsEmail(user.email ?? "")) {
    await supabase.auth.signOut();
    return redirectLoginError(request.url, "Gunakan email @student.its.ac.id yang terverifikasi.");
  }

  try {
    await supabase.rpc("workspace_claim_invites");
  } catch {
    // Non-fatal: undangan pre-approved tetap diklaim otomatis pada sesi berikutnya.
  }

  const response = NextResponse.redirect(new URL("/workspace", request.url));
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}
