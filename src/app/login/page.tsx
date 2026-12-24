import Link from "next/link";
import { supabaseConfig } from "@/lib/supabase/config";
import { Brand } from "@/components/brand";
import { LoginForm } from "./login-form";

export default function LoginPage() {
  return (
    <main id="konten" className="login">
      <section className="identity" aria-label="INI LHO ITS! 2028">
        <Brand />
        <p className="identity-copy">Operasional panitia<br />INI LHO ITS! 2028</p>
      </section>
      <section className="login-content">
        <div>
          <span className="login-accent" aria-hidden="true" />
          <h1>Masuk ke workspace</h1>
          <p className="description">Gunakan email mahasiswa ITS untuk menerima kode masuk.</p>
          <LoginForm configured={Boolean(supabaseConfig())} />
          <div className="login-demo-action">
            <Link className="secondary" href="/demo">Masuk Mode Demo</Link>
            <p className="field-hint">Lihat tampilan &amp; semua modul dengan data contoh tanpa login.</p>
          </div>
        </div>
      </section>
    </main>
  );
}
