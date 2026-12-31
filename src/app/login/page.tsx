import { supabaseConfig } from "@/lib/supabase/config";
import { Brand } from "@/components/brand";
import { LoginForm } from "./login-form";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; mode?: string }>;
}) {
  const { error: callbackError, mode } = await searchParams;
  const initialMode = mode === "activate" ? "activate" : "password";

  return (
    <main id="konten" className="login">
      <section className="identity" aria-label="INI LHO ITS! 2028">
        <Brand />
        <div className="identity-copy">
          <span className="identity-copy-kicker">Sistem Terpadu · ITS</span>
          <p>Operasional panitia<br />INI LHO ITS! 2028</p>
        </div>
      </section>
      <section className="login-content">
        <div className="bezel-shell login-bezel">
          <div className="bezel-core login-card">
            <span className="login-accent" aria-hidden="true" />
            <h1>Masuk ke workspace</h1>
            <p className="description">
              Masuk harian dengan NRP dan password, atau aktivasi akun panitia ITS pertama kali.
            </p>
            <div className="login-badges" aria-label="Modul platform">
              <span>Keuangan</span>
              <span>Event Hub</span>
              <span>Explorer</span>
              <span>AI Copilot</span>
            </div>
            <LoginForm
              configured={Boolean(supabaseConfig())}
              initialError={callbackError}
              initialMode={initialMode}
            />
          </div>
        </div>
      </section>
    </main>
  );
}
