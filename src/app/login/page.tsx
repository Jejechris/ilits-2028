import { supabaseConfig } from "@/lib/supabase/config";
import { Brand } from "@/components/brand";
import { LoginForm } from "./login-form";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const { error: callbackError } = await searchParams;
  return (
    <main id="konten" className="login">
      <section className="identity" aria-label="INI LHO ITS! 2028">
        <Brand />
        <p className="identity-copy">Operasional panitia<br />INI LHO ITS! 2028</p>
      </section>
      <section className="login-content">
        <div className="login-card">
          <span className="login-accent" aria-hidden="true" />
          <h1>Masuk ke workspace</h1>
          <p className="description">Gunakan email mahasiswa ITS untuk menerima kode masuk.</p>
          <div className="login-badges" aria-label="Modul platform">
            <span>Keuangan</span>
            <span>Event Hub</span>
            <span>Explorer</span>
            <span>AI Copilot</span>
          </div>
          <LoginForm configured={Boolean(supabaseConfig())} initialError={callbackError} />
          <p className="field-hint login-help">Belum menerima kode masuk? Periksa folder Spam atau Junk pada email ITS kamu.</p>
        </div>
      </section>
    </main>
  );
}
