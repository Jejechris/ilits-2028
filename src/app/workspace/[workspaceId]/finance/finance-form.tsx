"use client";

import { useActionState, useId, useState } from "react";
import { actionLabels, type Category, type FinanceAction, type Named } from "@/modules/finance/types";
import { writeFinance } from "./actions";

export interface Field {
  name: string;
  label: string;
  type?: "text" | "date" | "amount" | "select" | "checkboxes";
  options?: Named[];
  required?: boolean;
  maxLength?: number;
  defaultValue?: string;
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
  const [selected, setSelected] = useState<{ request: string; id: string }>();
  const category = selected?.request === state.request
    ? transaction?.categories.find(({ id }) => id === selected.id)
    : undefined;
  const id = useId();
  const needsGoal = category?.kind === "SETORAN" && Boolean(transaction?.goals.length);

  return (
    <form action={submit} className={compact ? "finance-form compact" : "finance-form"}>
      <div key={state.request} className="finance-fields">
        {hidden && Object.entries(hidden).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)}
        {transaction && (
          <>
            <div className="finance-field">
              <label htmlFor={id + "category"}>Kategori</label>
              <select id={id + "category"} name="category" required defaultValue="" onChange={(event) => setSelected({ request: state.request, id: event.target.value })}>
                <option value="" disabled>Pilih kategori</option>
                {transaction.categories.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
              </select>
            </div>
            {Boolean(category?.details.length) && (
              <div className="finance-field" key={category?.id}>
                <label htmlFor={id + "detail"}>Subkategori</label>
                <select id={id + "detail"} name="detail" defaultValue="">
                  <option value="">Tanpa subkategori</option>
                  {category?.details.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                </select>
              </div>
            )}
            {needsGoal && (
              <div className="finance-field">
                <label htmlFor={id + "goal"}>Target simpanan</label>
                <select id={id + "goal"} name="goal" defaultValue="">
                  <option value="">Tanpa target</option>
                  {transaction.goals.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                </select>
              </div>
            )}
          </>
        )}
        {fields.map((field) => {
          const fieldId = id + field.name;
          if (field.type === "checkboxes") {
            return (
              <fieldset key={field.name}>
                <legend>{field.label}</legend>
                {field.options?.map((option) => (
                  <label className="finance-check" key={option.id}>
                    <input type="checkbox" name={field.name} value={option.id} />{option.name}
                  </label>
                ))}
              </fieldset>
            );
          }
          return (
            <div className="finance-field" key={field.name}>
              <label htmlFor={fieldId}>{field.label}</label>
              {field.type === "select" ? (
                <select id={fieldId} name={field.name} required={field.required ?? true} defaultValue="">
                  <option value="" disabled>Pilih</option>
                  {field.options?.map((option) => <option key={option.id} value={option.id}>{option.name}</option>)}
                </select>
              ) : (
                <input id={fieldId} name={field.name} required={field.required ?? true}
                  type={field.type === "amount" ? "text" : field.type ?? "text"}
                  inputMode={field.type === "amount" ? "decimal" : undefined}
                  pattern={field.type === "amount" ? "[0-9]+([.][0-9]{1,2})?" : undefined}
                  title={field.type === "amount" ? "Gunakan titik untuk desimal, maksimal dua angka." : undefined}
                  defaultValue={field.defaultValue}
                  maxLength={field.maxLength ?? (field.type === "amount" ? 16 : 120)} />
              )}
            </div>
          );
        })}
      </div>
      <div className="finance-submit">
        {state.error && <p role="alert" className="error">{state.error}</p>}
        {state.message && <p role="status" className="finance-success">{state.message}</p>}
        <button className={compact && action !== "APPROVE" ? "secondary" : "primary"} disabled={pending}>
          {pending ? "Menyimpan…" : submitLabel ?? actionLabels[action]}
        </button>
      </div>
    </form>
  );
}
