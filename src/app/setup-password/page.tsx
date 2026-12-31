import { Brand } from "@/components/brand";
import { RouteLink } from "@/components/route-link";
import { extractItsUsername } from "@/modules/access/policy";
import { requireItsSession } from "@/modules/access/server";
import { signOutFromSetup } from "./actions";
import { SetupForm } from "./setup-form";

export default async function SetupPasswordPage() {
  const { supabase, user } = await requireItsSession();
  const { data: profile } = await supabase.rpc("profile_self");

  const email = profile?.email ?? user.email;
  const username = profile?.username || extractItsUsername(email);
  const fullName = profile?.full_name ?? "";
  const passwordConfigured = Boolean(profile?.password_configured);

  return (
    <main id="konten" className="setup-page" tabIndex={-1}>
      <div className="bezel-shell" style={{ width: "min(100%, 34.5rem)" }}>
        <section
          className="setup-card bezel-core"
          style={{ width: "100%" }}
          aria-labelledby="setup-heading"
        >
          <div className="setup-card-top">
            <Brand />
            <form action={signOutFromSetup}>
              <button type="submit" className="plain-button">
                Keluar
              </button>
            </form>
          </div>

          <span className="login-accent" aria-hidden="true" />
          <h1 id="setup-heading">
            {passwordConfigured ? "Pengaturan profil & password" : "Lengkapi profil & password"}
          </h1>
          <p className="description">
            {passwordConfigured
              ? "Perbarui nama lengkap panitia atau ganti password akun kamu kapan saja."
              : "Atur nama lengkap dan password satu kali agar login berikutnya cukup memakai NRP dan password tanpa kode OTP."}
          </p>

          <dl className="setup-identity" aria-label="Identitas akun ITS">
            <div className="setup-identity-item">
              <dt>Username (NRP)</dt>
              <dd>
                <code>{username}</code>
              </dd>
            </div>
            <div className="setup-identity-item">
              <dt>Email ITS</dt>
              <dd>{email}</dd>
            </div>
          </dl>

          <SetupForm defaultFullName={fullName} passwordConfigured={passwordConfigured} />

          {passwordConfigured && (
            <div className="setup-footer">
              <RouteLink href="/workspace" className="secondary">
                ← Kembali ke workspace
              </RouteLink>
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
