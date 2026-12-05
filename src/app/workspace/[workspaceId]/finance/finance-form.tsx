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
}

interface Props {
  workspace: string;
  action: FinanceAction;
  request: string;
  fields?: Field[];
  hidden?: Record<string, string>;
  transaction?: { categories: Category[]; goals: Named[] };
  compact?: boolean;
}

export function FinanceForm({ workspace, action, request, fields = [], hidden, transaction, compact }: Props) {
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
            <label>Kategori
              <select name="category" required defaultValue="" onChange={(event) => setSelected({ request: state.request, id: event.target.value })}>
                <option value="" disabled>Pilih kategori</option>
                {transaction.categories.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
              </select>
            </label>
            {Boolean(category?.details.length) && (
              <label key={category?.id}>Subkategori
                <select name="detail" defaultValue="">
                  <option value="">Tanpa subkategori</option>
                  {category?.details.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                </select>
              </label>
            )}
            {needsGoal && (
              <label>Target simpanan
                <select name="goal" defaultValue="">
                  <option value="">Tanpa target</option>
                  {transaction.goals.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                </select>
              </label>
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
            <label htmlFor={fieldId} key={field.name}>{field.label}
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
                  maxLength={field.maxLength ?? (field.type === "amount" ? 16 : 120)} />
              )}
            </label>
          );
        })}
      </div>
      <div className="finance-submit">
        {state.error && <p role="alert" className="error">{state.error}</p>}
        {state.message && <p role="status" className="finance-success">{state.message}</p>}
        <button className={compact && action !== "APPROVE" ? "secondary" : "primary"} disabled={pending}>
          {pending ? "Menyimpan…" : actionLabels[action]}
        </button>
      </div>
    </form>
  );
}
