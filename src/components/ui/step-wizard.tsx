"use client";

import type { ReactNode } from "react";

export interface WizardStepMeta {
  id: string;
  title: string;
  subtitle?: string;
}

export interface StepWizardProps {
  steps: ReadonlyArray<WizardStepMeta>;
  currentStep: number;
  onStepChange: (nextStep: number) => void;
  onNext: () => void;
  onCancel?: () => void;
  submitLabel?: string;
  submittingLabel?: string;
  isSubmitting?: boolean;
  canSubmit?: boolean;
  error?: string | null;
  children: ReactNode;
}

/**
 * Kerangka wizard multi-langkah (1–2–3) yang menjaga nilai input saat navigasi maupun
 * ketika validasi gagal, dengan target sentuh >= 44px dan indikator progres jelas.
 */
export function StepWizard({
  steps,
  currentStep,
  onStepChange,
  onNext,
  onCancel,
  submitLabel = "Kirim",
  submittingLabel = "Mengirim...",
  isSubmitting = false,
  canSubmit = true,
  error,
  children,
}: StepWizardProps) {
  const isFirst = currentStep <= 0;
  const isLast = currentStep >= steps.length - 1;
  const activeMeta = steps[currentStep] ?? steps[0];

  return (
    <div className="ui-wizard">
      <ol className="ui-wizard-steps" aria-label="Tahapan formulir">
        {steps.map((step, index) => {
          const state =
            index < currentStep ? "done" : index === currentStep ? "active" : "upcoming";
          const clickable = index < currentStep && !isSubmitting;
          return (
            <li key={step.id} className="ui-wizard-step" data-state={state}>
              <button
                type="button"
                className="ui-wizard-step-btn"
                disabled={!clickable}
                aria-current={state === "active" ? "step" : undefined}
                onClick={() => {
                  if (clickable) onStepChange(index);
                }}
              >
                <span className="ui-wizard-num" aria-hidden="true">
                  {state === "done" ? "✓" : index + 1}
                </span>
                <span className="ui-wizard-label">
                  <strong>{step.title}</strong>
                  {step.subtitle && <small>{step.subtitle}</small>}
                </span>
              </button>
            </li>
          );
        })}
      </ol>

      {activeMeta && (
        <div className="ui-wizard-banner">
          <span className="ui-wizard-progress-text">
            Langkah {currentStep + 1} dari {steps.length}
          </span>
          {activeMeta.subtitle && (
            <span className="ui-wizard-banner-sub">{activeMeta.subtitle}</span>
          )}
        </div>
      )}

      {error && (
        <p role="alert" className="notice notice-error ui-wizard-error">
          {error}
        </p>
      )}

      <div className="ui-wizard-content">{children}</div>

      <div className="ui-wizard-footer">
        <div className="ui-wizard-footer-left">
          {!isFirst ? (
            <button
              type="button"
              className="secondary"
              disabled={isSubmitting}
              onClick={() => onStepChange(currentStep - 1)}
            >
              ← Kembali
            </button>
          ) : onCancel ? (
            <button
              type="button"
              className="secondary"
              disabled={isSubmitting}
              onClick={onCancel}
            >
              Batal
            </button>
          ) : null}
        </div>

        <div className="ui-wizard-footer-right">
          {!isLast ? (
            <button
              type="button"
              className="primary"
              disabled={isSubmitting}
              onClick={onNext}
            >
              Lanjut →
            </button>
          ) : (
            <button
              type="submit"
              className="primary"
              disabled={isSubmitting || !canSubmit}
            >
              {isSubmitting ? submittingLabel : submitLabel}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
