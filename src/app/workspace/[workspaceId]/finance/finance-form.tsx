"use client";

import { useActionState, useEffect, useId, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { FormNotice } from "@/components/form-notice";
import { actionLabels, type Category, type FinanceAction, type Named } from "@/modules/finance/types";
import { writeFinance } from "./actions";

export interface Field {
  name: string;
  label: string;
  type?: "text" | "date" | "amount" | "select" | "checkboxes" | "url";
  options?: Named[];
  required?: boolean;
  maxLength?: number;
  defaultValue?: string;
  placeholder?: string;
}

interface Props {
  workspace: string;
  action: FinanceAction;
  request: string;
  fields?: Field[];
  hidden?: Record<string, string>;
  transaction?: { categories: Category[]; goals: Named[] };
  compact?: boolean;
  submitLabel?: string;
}

export function FinanceForm({ workspace, action, request, fields = [], hidden, transaction, compact, submitLabel }: Props) {
  const [state, submit, pending] = useActionState(writeFinance.bind(null, workspace, action), { request });
  const revision = `${state.request}:${state.attempt ?? 0}`;
  const fieldsSignature = fields.map((f) => `${f.name}=${f.defaultValue ?? ""}`).join("|");
  const [selected, setSelected] = useState<{ revision: string; id: string }>();
  const category = transaction?.categories.find(({ id }) =>
    id === (selected?.revision === revision ? selected.id : state.values?.category));
  const router = useRouter();
  const [refreshing, startTransition] = useTransition();
  const lastRefreshed = useRef<string | undefined>(undefined);
  const id = useId();
  const needsGoal = category?.kind === "SETORAN" && Boolean(transaction?.goals.length);
  useEffect(() => {
    if (!state.message || lastRefreshed.current === revision) return;
    lastRefreshed.current = revision;
    window.dispatchEvent(new CustomEvent("ilits:finance-form-saved"));
    startTransition(() => {
      if (action === "TRANSACTION_SUBMIT") {
        router.replace("?view=transaksi");
      } else {
        router.refresh();
      }
    });
  }, [state.message, revision, action, router]);

  return (
    <form action={submit} className={compact ? "finance-form compact" : "finance-form"}>
      <div key={`${revision}:${fieldsSignature}`} className="finance-fields">
        {hidden && Object.entries(hidden).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)}
        {transaction && (
          <>
            <div className="finance-field">
              <label htmlFor={id + "category"}>Kategori</label>
              <select id={id + "category"} name="category" required defaultValue={category?.id ?? ""}
                onChange={(event) => setSelected({ revision, id: event.target.value })}>
                <option value="">Pilih kategori</option>
                {transaction.categories.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
              </select>
            </div>
            {Boolean(category?.details.length) && (
              <div className="finance-field" key={category?.id}>
                <label htmlFor={id + "detail"}>Subkategori</label>
                <select id={id + "detail"} name="detail" defaultValue={String(state.values?.detail ?? "")}>
                  <option value="">Tanpa subkategori</option>
                  {category?.details.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                </select>
              </div>
            )}
            {needsGoal && (
              <div className="finance-field">
                <label htmlFor={id + "goal"}>Target simpanan</label>
                <select id={id + "goal"} name="goal" defaultValue={String(state.values?.goal ?? "")}>
                  <option value="">Tanpa target</option>
                  {transaction.goals.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                </select>
              </div>
            )}
          </>
        )}
        {fields.map((field) => {
          const fieldId = id + field.name;
          const stored = state.values?.[field.name];
          const value = typeof stored === "string" ? stored : field.defaultValue;
          if (field.type === "checkboxes") {
            return (
              <fieldset key={field.name}>
                <legend>{field.label}</legend>
                {field.options?.map((option) => (
                  <label className="finance-check" key={option.id}>
                    <input type="checkbox" name={field.name} value={option.id}
                      defaultChecked={Array.isArray(stored) && stored.includes(option.id)} />{option.name}
                  </label>
                ))}
              </fieldset>
            );
          }
          return (
            <div className="finance-field" key={field.name}>
              <label htmlFor={fieldId}>{field.label}</label>
              {field.type === "select" ? (
                <select id={fieldId} name={field.name} required={field.required ?? true} defaultValue={value ?? ""}>
                  <option value="">Pilih</option>
                  {field.options?.map((option) => <option key={option.id} value={option.id}>{option.name}</option>)}
                </select>
              ) : field.maxLength === 500 && field.type !== "url" ? (
                <textarea id={fieldId} name={field.name} required={field.required ?? true}
                  defaultValue={value} rows={2} maxLength={field.maxLength} />
              ) : (
                <input id={fieldId} name={field.name} required={field.required ?? true}
                  type={field.type === "amount" ? "text" : field.type ?? "text"}
                  inputMode={field.type === "amount" ? "decimal" : undefined}
                  pattern={field.type === "amount" ? "([0-9]{1,3}(\\.[0-9]{3})+(,[0-9]{1,2})?|[0-9]+([.,][0-9]{1,2})?)" : undefined}
                  title={field.type === "amount" ? "Contoh: 1500000, 1.500.000, atau 250000,50 (maksimal dua angka desimal)." : undefined}
                  placeholder={field.placeholder}
                  defaultValue={value}
                  maxLength={field.maxLength ?? (field.type === "amount" ? 20 : 120)} />
              )}
            </div>
          );
        })}
      </div>
      <div className="finance-submit">
        <FormNotice error={state.error} message={state.message} revision={state.attempt} />
        <button className={compact && action !== "APPROVE" ? "secondary" : "primary"} disabled={pending || refreshing}>
          {pending ? "Menyimpan…" : submitLabel ?? actionLabels[action]}
        </button>
      </div>
    </form>
  );
}
