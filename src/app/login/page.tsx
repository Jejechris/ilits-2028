import { supabaseConfig } from "@/lib/supabase/config";
import { LoginForm } from "./login-form";

export default function LoginPage() {
  return (
    <main className="login">
      <section className="identity" aria-label="INI LHO ITS! 2028">
        <p>INI LHO ITS!</p>
        <span aria-hidden="true">2028</span>
      </section>
      <section className="login-content">
        <div>
          <h1>Masuk ke workspace</h1>
          <p className="description">Gunakan email mahasiswa ITS untuk menerima kode masuk.</p>
          <LoginForm configured={Boolean(supabaseConfig())} />
        </div>
      </section>
    </main>
  );
}
