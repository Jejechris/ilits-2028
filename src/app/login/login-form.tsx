"use client";

import { useActionState } from "react";
import { login, type LoginState } from "./actions";

const initialState: LoginState = {};

export function LoginForm({ configured }: { configured: boolean }) {
  const [state, action, pending] = useActionState(login, initialState);

  return (
    <form action={action} className="login-form">
      {state.email && <p role="status">Kode masuk dikirim ke <strong>{state.email}</strong>.</p>}
      {state.error && <p role="alert" className="error">{state.error}</p>}
      {!configured && <p role="status">Layanan masuk belum dikonfigurasi.</p>}
      <div className="field">
        {state.email ? (
          <>
            <label htmlFor="code">Kode verifikasi</label>
            <input id="code" name="code" inputMode="numeric" autoComplete="one-time-code"
              pattern="[0-9]{6}" maxLength={6} required />
          </>
        ) : (
          <>
            <label htmlFor="email">Email mahasiswa ITS</label>
            <input id="email" name="email" type="email" autoComplete="email"
              placeholder="nama@student.its.ac.id" maxLength={254} required />
          </>
        )}
      </div>
      <button className="primary" disabled={!configured || pending}>
        {pending ? "Memproses…" : state.email ? "Verifikasi dan masuk" : "Kirim kode masuk"}
      </button>
      {state.email && (
        <button className="secondary" name="intent" value="reset" formNoValidate disabled={pending}>
          Ganti email atau minta kode baru
        </button>
      )}
    </form>
  );
}
