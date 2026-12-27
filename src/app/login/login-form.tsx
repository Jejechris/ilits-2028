"use client";

import { useActionState, useEffect, useRef, useState, type KeyboardEvent } from "react";
import { login, loginWithPassword, type LoginState, type PasswordLoginState } from "./actions";
import { FormNotice } from "@/components/form-notice";

export type LoginMode = "password" | "activate";

const initialPasswordState: PasswordLoginState = {};
const initialOtpState: LoginState = {};

export function LoginForm({
  configured,
  initialError,
  initialMode = "password",
}: {
  configured: boolean;
  initialError?: string;
  initialMode?: LoginMode;
}) {
  const [mode, setMode] = useState<LoginMode>(initialMode);
  const [showPassword, setShowPassword] = useState(false);

  const [passwordState, passwordAction, passwordPending] = useActionState(loginWithPassword, initialPasswordState);
  const [otpState, otpAction, otpPending] = useActionState(login, initialOtpState);

  const passwordTabRef = useRef<HTMLButtonElement>(null);
  const activateTabRef = useRef<HTMLButtonElement>(null);
  const codeRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (mode === "activate" && otpState.email) {
      codeRef.current?.focus();
    }
  }, [mode, otpState.email]);

  const hasSubmittedAny = Boolean(passwordState.attempt || otpState.attempt);
  const displayPasswordError = passwordState.attempt
    ? passwordState.error
    : !hasSubmittedAny
      ? initialError
      : undefined;
  const displayOtpError = otpState.attempt
    ? otpState.error
    : !hasSubmittedAny
      ? initialError
      : undefined;

  function handleTabKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
      event.preventDefault();
      const next: LoginMode = mode === "password" ? "activate" : "password";
      setMode(next);
      (next === "password" ? passwordTabRef : activateTabRef).current?.focus();
    } else if (event.key === "Home") {
      event.preventDefault();
      setMode("password");
      passwordTabRef.current?.focus();
    } else if (event.key === "End") {
      event.preventDefault();
      setMode("activate");
      activateTabRef.current?.focus();
    }
  }

  return (
    <div className="login-switcher">
      <div className="login-tabs" role="tablist" aria-label="Metode masuk">
        <button
          ref={passwordTabRef}
          type="button"
          role="tab"
          id="tab-password"
          className="login-tab"
          aria-selected={mode === "password"}
          aria-controls="panel-password"
          tabIndex={mode === "password" ? 0 : -1}
          onClick={() => setMode("password")}
          onKeyDown={handleTabKeyDown}
        >
          Masuk
        </button>
        <button
          ref={activateTabRef}
          type="button"
          role="tab"
          id="tab-activate"
          className="login-tab"
          aria-selected={mode === "activate"}
          aria-controls="panel-activate"
          tabIndex={mode === "activate" ? 0 : -1}
          onClick={() => setMode("activate")}
          onKeyDown={handleTabKeyDown}
        >
          Aktivasi / Atur Password
        </button>
      </div>

      {mode === "password" ? (
        <div id="panel-password" role="tabpanel" aria-labelledby="tab-password">
          <form action={passwordAction} className="login-form">
            <FormNotice error={displayPasswordError} revision={passwordState.attempt} />
            {!configured && <p role="status" className="notice notice-info">Layanan masuk belum dikonfigurasi.</p>}

            <div className="field" key={passwordState.attempt ?? 0}>
              <label htmlFor="identifier">Username (NRP) atau Email ITS</label>
              <input
                id="identifier"
                name="identifier"
                type="text"
                inputMode="email"
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
                disabled={!configured}
                aria-invalid={Boolean(passwordState.error)}
                aria-describedby="identifier-hint"
                defaultValue={passwordState.draftIdentifier}
                placeholder="5025261204 atau 5025261204@student.its.ac.id"
                maxLength={254}
                required
              />
              <p id="identifier-hint" className="field-hint">
                Ketik NRP saja (misal 5025261204), domain @student.its.ac.id ditambahkan otomatis.
              </p>
            </div>

            <div className="field">
              <label htmlFor="password">Password</label>
              <div className="password-field-wrap">
                <input
                  id="password"
                  name="password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  disabled={!configured}
                  aria-invalid={Boolean(passwordState.error)}
                  placeholder="Masukkan password akun"
                  maxLength={128}
                  required
                />
                <button
                  type="button"
                  className="password-toggle"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? "Sembunyikan password" : "Tampilkan password"}
                  aria-pressed={showPassword}
                  disabled={!configured}
                >
                  {showPassword ? "Sembunyikan" : "Tampilkan"}
                </button>
              </div>
            </div>

            <button type="submit" className="primary" disabled={!configured || passwordPending}>
              {passwordPending ? "Memproses…" : "Masuk"}
            </button>
          </form>

          <p className="field-hint login-help">
            Baru pertama kali masuk atau lupa password?{" "}
            <button type="button" className="inline-link-button" onClick={() => setMode("activate")}>
              Buka tab Aktivasi / Atur Password
            </button>
            .
          </p>
        </div>
      ) : (
        <div id="panel-activate" role="tabpanel" aria-labelledby="tab-activate">
          <form action={otpAction} className="login-form">
            {otpState.email && (
              <p role="status" className="notice notice-info">
                Kode masuk dikirim ke <strong>{otpState.email}</strong>.
              </p>
            )}
            <FormNotice error={displayOtpError} revision={otpState.attempt} />
            {!configured && <p role="status" className="notice notice-info">Layanan masuk belum dikonfigurasi.</p>}

            <div className="field" key={otpState.attempt ?? 0}>
              {otpState.email ? (
                <>
                  <label htmlFor="code">Kode verifikasi</label>
                  <input
                    ref={codeRef}
                    id="code"
                    name="code"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    aria-invalid={Boolean(otpState.error)}
                    aria-describedby="otp-hint"
                    pattern="[0-9]{6}"
                    maxLength={6}
                    required
                  />
                  <p id="otp-hint" className="field-hint">
                    Masukkan kode 6 digit dari email, atau klik langsung tautan masuk di email pada browser yang sama.
                  </p>
                </>
              ) : (
                <>
                  <label htmlFor="email">Email mahasiswa ITS atau NRP</label>
                  <input
                    id="email"
                    name="email"
                    type="text"
                    inputMode="email"
                    autoComplete="username"
                    autoCapitalize="none"
                    spellCheck={false}
                    disabled={!configured}
                    aria-invalid={Boolean(otpState.error)}
                    aria-describedby="activate-email-hint"
                    defaultValue={otpState.draftEmail}
                    placeholder="5025261204@student.its.ac.id"
                    maxLength={254}
                    required
                  />
                  <p id="activate-email-hint" className="field-hint">
                    Verifikasi 1x lewat email ITS untuk mengaktifkan akun baru atau mengatur ulang password.
                  </p>
                </>
              )}
            </div>

            <button type="submit" className="primary" disabled={!configured || otpPending}>
              {otpPending ? "Memproses…" : otpState.email ? "Verifikasi dan lanjut" : "Kirim kode masuk"}
            </button>

            {otpState.email && (
              <button type="submit" className="secondary" name="intent" value="reset" formNoValidate disabled={otpPending}>
                Ganti email atau minta kode baru
              </button>
            )}
          </form>

          <p className="field-hint login-help">
            Belum menerima kode masuk? Periksa folder Spam atau Junk pada email ITS kamu.
          </p>
        </div>
      )}
    </div>
  );
}
