"use client";

import { useActionState, useEffect, useRef } from "react";
import { login, type LoginState } from "./actions";
import { FormNotice } from "@/components/form-notice";

const initialState: LoginState = {};

export function LoginForm({
  configured,
  initialError,
}: {
  configured: boolean;
  initialError?: string;
}) {
  const [state, action, pending] = useActionState(login, initialState);
  const code = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (state.email) code.current?.focus();
  }, [state.email]);
  const displayError = state.attempt ? state.error : initialError;

  return (
    <form action={action} className="login-form">
      {state.email && <p role="status" className="notice notice-info">Kode masuk dikirim ke <strong>{state.email}</strong>.</p>}
      <FormNotice error={displayError} revision={state.attempt} />
      {!configured && <p role="status" className="notice notice-info">Layanan masuk belum dikonfigurasi.</p>}
      <div className="field" key={state.attempt ?? 0}>
        {state.email ? (
          <>
            <label htmlFor="code">Kode verifikasi</label>
            <input ref={code} id="code" name="code" inputMode="numeric" autoComplete="one-time-code"
              aria-invalid={Boolean(state.error)} aria-describedby="otp-hint" pattern="[0-9]{6}" maxLength={6} required />
            <p id="otp-hint" className="field-hint">
              Masukkan kode 6 digit dari email, atau klik langsung tautan masuk di email pada browser yang sama.
            </p>
          </>
        ) : (
          <>
            <label htmlFor="email">Email mahasiswa ITS</label>
            <input id="email" name="email" type="email" autoComplete="email" disabled={!configured}
              aria-invalid={Boolean(state.error)} defaultValue={state.draftEmail}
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
