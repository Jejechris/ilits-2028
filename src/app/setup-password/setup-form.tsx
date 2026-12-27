"use client";

import { useActionState, useState } from "react";
import { FormNotice } from "@/components/form-notice";
import { completeAccountSetup, type SetupAccountState } from "./actions";

const initialState: SetupAccountState = {};

export function SetupForm({
  defaultFullName,
  passwordConfigured,
}: {
  defaultFullName: string;
  passwordConfigured: boolean;
}) {
  const [state, action, pending] = useActionState(completeAccountSetup, initialState);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  return (
    <form action={action} className="setup-form">
      <FormNotice error={state.error} revision={state.attempt} />

      <div className="field" key={`name-${state.attempt ?? 0}`}>
        <label htmlFor="full_name">Nama lengkap</label>
        <input
          id="full_name"
          name="full_name"
          type="text"
          autoComplete="name"
          required
          minLength={2}
          maxLength={120}
          defaultValue={state.draftFullName ?? defaultFullName}
          aria-invalid={Boolean(state.error)}
          aria-describedby="full-name-hint"
          placeholder="Contoh: Jesen Christofer Sonbai"
        />
        <p id="full-name-hint" className="field-hint">
          Nama lengkap ini tampil di roster divisi, Event Hub, dan catatan operasional panitia.
        </p>
      </div>

      <div className="field">
        <label htmlFor="password">Password baru</label>
        <div className="password-field-wrap">
          <input
            id="password"
            name="password"
            type={showPassword ? "text" : "password"}
            autoComplete="new-password"
            minLength={8}
            maxLength={128}
            required={!passwordConfigured}
            aria-invalid={Boolean(state.error)}
            aria-describedby="new-password-hint"
            placeholder={passwordConfigured ? "Kosongkan bila tidak mengganti password" : "Minimal 8 karakter"}
          />
          <button
            type="button"
            className="password-toggle"
            onClick={() => setShowPassword((prev) => !prev)}
            aria-label={showPassword ? "Sembunyikan password baru" : "Tampilkan password baru"}
            aria-pressed={showPassword}
          >
            {showPassword ? "Sembunyikan" : "Tampilkan"}
          </button>
        </div>
        <p id="new-password-hint" className="field-hint">
          {passwordConfigured
            ? "Opsional: kosongkan jika hanya ingin mengubah nama lengkap. Minimal 8 karakter jika diisi."
            : "Minimal 8 karakter agar login harian berikutnya cukup pakai NRP dan password tanpa kode OTP."}
        </p>
      </div>

      <div className="field">
        <label htmlFor="confirm_password">Konfirmasi password</label>
        <div className="password-field-wrap">
          <input
            id="confirm_password"
            name="confirm_password"
            type={showConfirmPassword ? "text" : "password"}
            autoComplete="new-password"
            minLength={8}
            maxLength={128}
            required={!passwordConfigured}
            aria-invalid={Boolean(state.error)}
            placeholder={passwordConfigured ? "Ulangi password baru bila mengganti" : "Ulangi password baru"}
          />
          <button
            type="button"
            className="password-toggle"
            onClick={() => setShowConfirmPassword((prev) => !prev)}
            aria-label={showConfirmPassword ? "Sembunyikan konfirmasi password" : "Tampilkan konfirmasi password"}
            aria-pressed={showConfirmPassword}
          >
            {showConfirmPassword ? "Sembunyikan" : "Tampilkan"}
          </button>
        </div>
      </div>

      <button type="submit" className="primary" disabled={pending}>
        {pending ? "Menyimpan…" : passwordConfigured ? "Simpan perubahan" : "Simpan & masuk workspace"}
      </button>
    </form>
  );
}
