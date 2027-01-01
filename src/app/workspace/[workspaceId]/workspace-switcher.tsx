"use client";

import { useId, useMemo, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { WorkspaceSwitcherItem } from "@/lib/supabase/database";
import { orgUnitShortLabels } from "@/modules/access/policy";

interface SwitcherOption {
  id: string;
  label: string;
}

function buildSwitcherOptions(items: WorkspaceSwitcherItem[]): SwitcherOption[] {
  const byId = new Map(items.map((item) => [item.id, item]));
  const executives = items.filter((item) => item.unit_type === "EXECUTIVE" || item.unit_type === null);
  const divisions = items.filter((item) => item.unit_type === "DIVISION");
  const subDivisions = items.filter((item) => item.unit_type === "SUB_DIVISION");

  const divsByExec = new Map<string, WorkspaceSwitcherItem[]>();
  const standaloneDivs: WorkspaceSwitcherItem[] = [];
  for (const div of divisions) {
    if (div.parent_workspace_id && byId.has(div.parent_workspace_id)) {
      const list = divsByExec.get(div.parent_workspace_id) ?? [];
      list.push(div);
      divsByExec.set(div.parent_workspace_id, list);
    } else {
      standaloneDivs.push(div);
    }
  }

  const subsByDiv = new Map<string, WorkspaceSwitcherItem[]>();
  const standaloneSubs: WorkspaceSwitcherItem[] = [];
  for (const sub of subDivisions) {
    if (sub.parent_workspace_id && byId.has(sub.parent_workspace_id)) {
      const list = subsByDiv.get(sub.parent_workspace_id) ?? [];
      list.push(sub);
      subsByDiv.set(sub.parent_workspace_id, list);
    } else {
      standaloneSubs.push(sub);
    }
  }

  const options: SwitcherOption[] = [];
  const formatLabel = (item: WorkspaceSwitcherItem, prefix: string) => {
    const tag = item.unit_type ? orgUnitShortLabels[item.unit_type] : "Organisasi";
    return `${prefix}${item.name} · ${tag}`;
  };

  for (const exec of executives) {
    options.push({ id: exec.id, label: formatLabel(exec, "") });
    for (const div of divsByExec.get(exec.id) ?? []) {
      options.push({ id: div.id, label: formatLabel(div, "↳ ") });
      for (const sub of subsByDiv.get(div.id) ?? []) {
        options.push({ id: sub.id, label: formatLabel(sub, "  ↳ ") });
      }
    }
  }

  for (const div of standaloneDivs) {
    options.push({ id: div.id, label: formatLabel(div, "") });
    for (const sub of subsByDiv.get(div.id) ?? []) {
      options.push({ id: sub.id, label: formatLabel(sub, "↳ ") });
    }
  }

  for (const sub of standaloneSubs) {
    options.push({ id: sub.id, label: formatLabel(sub, "") });
  }

  return options;
}

export function WorkspaceSwitcher({
  currentId,
  items,
}: {
  currentId: string;
  items: WorkspaceSwitcherItem[];
}) {
  const router = useRouter();
  const selectId = useId();
  const [pending, startTransition] = useTransition();
  const options = useMemo(() => buildSwitcherOptions(items), [items]);

  if (options.length <= 1) return null;

  function handleChange(event: React.ChangeEvent<HTMLSelectElement>) {
    const nextId = event.target.value;
    event.currentTarget.blur();
    if (!nextId || nextId === currentId) return;
    startTransition(() => {
      router.push(`/workspace/${nextId}`);
    });
  }

  return (
    <div className="rail-switcher" data-pending={pending ? "true" : "false"}>
      <label htmlFor={selectId} className="sr-only">Pindah unit workspace</label>
      <select
        id={selectId}
        className="rail-switcher-select"
        value={currentId}
        disabled={pending}
        onChange={handleChange}
        aria-label="Pindah unit workspace"
      >
        {options.map((opt) => (
          <option key={opt.id} value={opt.id}>
            {opt.label}
          </option>
        ))}
      </select>
      <span className="rail-switcher-caret" aria-hidden="true">▾</span>
    </div>
  );
}
