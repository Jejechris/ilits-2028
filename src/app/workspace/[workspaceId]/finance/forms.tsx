import { randomUUID } from "node:crypto";
import type { ReactNode } from "react";
import { FinanceForm, type Field } from "./finance-form";
import type { FinanceAction, Named } from "@/modules/finance/types";

export const amount: Field = { name: "amount", label: "Nominal (Rp)", type: "amount" };
export const day: Field = { name: "day", label: "Tanggal transaksi", type: "date" };
export const name: Field = { name: "name", label: "Nama" };
export const reason: Field = { name: "reason", label: "Alasan", maxLength: 500 };

export function selection(name: string, label: string, options: Named[]): Field {
  return { name, label, type: "select", options };
}

export function ChangeForm({
  workspace, action, fields, hidden, compact,
}: {
  workspace: string;
  action: FinanceAction;
  fields?: Field[];
  hidden?: Record<string, string>;
  compact?: boolean;
}) {
  return <FinanceForm workspace={workspace} action={action} request={randomUUID()}
    fields={fields} hidden={hidden} compact={compact} />;
}

export function Expand({ label, children }: { label: string; children: ReactNode }) {
  return <details className="finance-expand"><summary>{label}</summary>{children}</details>;
}
