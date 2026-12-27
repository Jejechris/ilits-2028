import { expect, test } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { Client } from "pg";

type Input = Record<string, string | string[]>;
const DATABASE = process.env.TEST_DATABASE_URL;

async function asUser<T>(user: string, operation: (db: Client) => Promise<T>): Promise<T> {
  const db = new Client({ connectionString: DATABASE });
  await db.connect();
  try {
    await db.query("begin");
    await db.query("set local role authenticated");
    await db.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: user })]);
    const result = await operation(db);
    await db.query("commit");
    return result;
  } finally {
    await db.end();
  }
}

async function command(user: string, workspace: string, action: string, input: Input, request = randomUUID()) {
  return asUser(user, async (db) => (await db.query(
    "select public.finance_write($1, $2, $3, $4) as id",
    [workspace, action, JSON.stringify(input), request],
  )).rows[0].id as string);
}

async function read(user: string, workspace: string, detail = false) {
  return asUser(user, async (db) => (await db.query(
    detail
      ? "select public.finance_detail($1, 0) as result"
      : "select public.finance_summary($1) as result",
    [workspace],
  )).rows[0].result);
}

async function fixture() {
  const db = new Client({ connectionString: DATABASE });
  await db.connect();
  try {
    const workspace = randomUUID();
    const otherWorkspace = randomUUID();
    const users = {
      po: randomUUID(),
      bph: randomUUID(),
      kasubdiv: randomUUID(),
      expert: randomUUID(),
      staff: randomUUID(),
    };
    const assignments = {
      po: { role: "ADMIN", position: "PO" },
      bph: { role: "ADMIN", position: "BPH" },
      kasubdiv: { role: "MEMBER", position: "KASUBDIV" },
      expert: { role: "MEMBER", position: "STAFF_AHLI" },
      staff: { role: "MEMBER", position: "STAFF" },
    } as const;
    await db.query("insert into public.workspaces (id, name) values ($1, 'DEMO Kas'), ($2, 'DEMO Lain')", [workspace, otherWorkspace]);
    for (const [key, id] of Object.entries(users) as Array<[keyof typeof users, string]>) {
      await db.query("insert into auth.users (id, email, email_confirmed_at) values ($1, $2, now())", [id, `demo_${id}@student.its.ac.id`]);
      const { role, position } = assignments[key];
      await db.query("insert into public.workspace_members (workspace_id, user_id, role, position) values ($1, $2, $3, $4)", [
        workspace, id, role, position,
      ]);
    }
    return { workspace, otherWorkspace, ...users };
  } finally {
    await db.end();
  }
}

test("maker-checker, idempotensi, isolasi, audit VOID, fallback 24 jam, dan blokir keuangan Staff Ahli/Staff", async () => {
  const { workspace, otherWorkspace, po, bph, kasubdiv, expert, staff } = await fixture();
  const category = await command(po, workspace, "CATEGORY_CREATE", { name: "DEMO Sponsor", kind: "INCOME" });
  await expect(command(kasubdiv, workspace, "CATEGORY_CREATE", { name: "DEMO Ditolak", kind: "INCOME" })).rejects.toThrow();
  const request = randomUUID();
  const receiptUrl = "https://drive.google.com/file/d/1DemoReceiptLink/view";
  const entry = { category, amount: "100000.25", day: "2026-12-05", note: "DEMO Sponsor", receipt_url: receiptUrl };
  await expect(command(kasubdiv, workspace, "TRANSACTION_SUBMIT", {
    ...entry, receipt_url: "https://example.test/nota.pdf",
  })).rejects.toThrow();
  const pending = await command(kasubdiv, workspace, "TRANSACTION_SUBMIT", entry, request);
  expect(await command(kasubdiv, workspace, "TRANSACTION_SUBMIT", entry, request)).toBe(pending);
  expect((await read(kasubdiv, workspace, true)).transactions).toEqual(expect.arrayContaining([
    expect.objectContaining({ id: pending, receipt_url: receiptUrl }),
  ]));
  expect(await read(kasubdiv, workspace)).toEqual({ income: "0", outgoing: "0", balance: "0" });
  await expect(command(kasubdiv, workspace, "TRANSACTION_SUBMIT", { ...entry, amount: "10" }, request)).rejects.toThrow();
  await expect(command(kasubdiv, workspace, "APPROVE", { id: pending })).rejects.toThrow();

  // STAFF_AHLI dan STAFF diblokir total dari finance_summary, finance_detail, dan finance_write
  await expect(command(expert, workspace, "TRANSACTION_SUBMIT", entry)).rejects.toThrow();
  await expect(read(expert, workspace, false)).rejects.toThrow();
  await expect(read(expert, workspace, true)).rejects.toThrow();
  await expect(command(staff, workspace, "TRANSACTION_SUBMIT", entry)).rejects.toThrow();
  await expect(read(staff, workspace, false)).rejects.toThrow();
  await expect(read(staff, workspace, true)).rejects.toThrow();
  await expect(read(kasubdiv, otherWorkspace)).rejects.toThrow();
  await expect(read(staff, otherWorkspace)).rejects.toThrow();
  await expect(asUser(expert, (db) => db.query("select * from finance.transactions"))).rejects.toThrow();
  await expect(asUser(staff, (db) => db.query("select * from finance.transactions"))).rejects.toThrow();

  const results = await Promise.allSettled([
    command(po, workspace, "APPROVE", { id: pending }),
    command(bph, workspace, "REJECT", { id: pending, reason: "DEMO review" }),
  ]);
  expect(results.filter(({ status }) => status === "fulfilled")).toHaveLength(1);

  const own = await command(po, workspace, "TRANSACTION_SUBMIT", entry);
  await expect(command(po, workspace, "APPROVE", { id: own })).rejects.toThrow();
  await expect(command(po, workspace, "SELF_APPROVE", { id: own, reason: "Admin lain belum merespons" })).rejects.toThrow();

  const db = new Client({ connectionString: DATABASE });
  await db.connect();
  try {
    await db.query("update finance.transactions set created_at = now() - interval '25 hours' where id = $1", [own]);
  } finally { await db.end(); }

  await expect(command(po, workspace, "SELF_APPROVE", { id: own })).rejects.toThrow();
  await command(po, workspace, "SELF_APPROVE", { id: own, reason: "Admin lain belum merespons" });
  const detail = await read(kasubdiv, workspace, true);
  expect(detail.transactions.find((item: { id: string }) => item.id === own)).toMatchObject({
    status: "APPROVED",
    audit: expect.arrayContaining([expect.objectContaining({ action: "SELF_APPROVE", self_approved: true })]),
  });
  await expect(command(kasubdiv, workspace, "VOID", { id: own, reason: "DEMO ditolak" })).rejects.toThrow();
  const before = await read(kasubdiv, workspace);
  await command(bph, workspace, "VOID", { id: own, reason: "DEMO koreksi" });
  const after = await read(kasubdiv, workspace);
  expect(Number(before.balance) - Number(after.balance)).toBe(100000.25);
  expect((await read(kasubdiv, workspace, true)).transactions).toEqual(expect.arrayContaining([
    expect.objectContaining({ id: own, status: "VOID" }),
  ]));
});

test("transfer serentak, target simpanan, dan pencatatan iuran", async () => {
  const { workspace, po, bph, kasubdiv } = await fixture();
  const expense = await command(po, workspace, "CATEGORY_CREATE", { name: "DEMO Logistik", kind: "EXPENSE" });
  const other = await command(po, workspace, "CATEGORY_CREATE", { name: "DEMO Perjalanan", kind: "EXPENSE" });
  const income = await command(po, workspace, "CATEGORY_CREATE", { name: "DEMO Iuran", kind: "INCOME" });
  const saving = await command(po, workspace, "CATEGORY_CREATE", { name: "DEMO Simpanan", kind: "SETORAN" });
  const period = { start: "2026-12-01", end: "2026-12-31", amount: "100" };
  const source = await command(po, workspace, "BUDGET_CREATE", { ...period, category: expense, name: "DEMO Logistik" });
  const destination = await command(po, workspace, "BUDGET_CREATE", { ...period, category: other, name: "DEMO Perjalanan" });
  await expect(command(po, workspace, "BUDGET_CREATE", { ...period, category: expense, name: "DEMO Tumpang tindih" })).rejects.toThrow();
  const spend = await command(kasubdiv, workspace, "TRANSACTION_SUBMIT", { category: expense, amount: "30", day: "2026-12-05", note: "DEMO belanja" });
  await command(bph, workspace, "APPROVE", { id: spend });
  const results = await Promise.allSettled([1, 2].map(() =>
    command(po, workspace, "BUDGET_TRANSFER", { source, destination, amount: "40" })));
  expect(results.filter(({ status }) => status === "fulfilled")).toHaveLength(1);

  const goal = await command(po, workspace, "GOAL_CREATE", { name: "DEMO Cadangan", amount: "200" });
  const contribution = await command(kasubdiv, workspace, "TRANSACTION_SUBMIT", { category: saving, goal, amount: "25", day: "2026-12-05", note: "DEMO setoran" });
  await command(bph, workspace, "APPROVE", { id: contribution });
  const due = await command(po, workspace, "DUES_CREATE", { category: income, name: "DEMO Kas", amount: "50", members: [kasubdiv] });
  const payment = { dues: due, member: kasubdiv, day: "2026-12-05" };
  const pending = await command(po, workspace, "DUES_PAYMENT", payment);
  await expect(command(po, workspace, "DUES_PAYMENT", payment)).rejects.toThrow();
  await command(bph, workspace, "APPROVE", { id: pending });
  const report = await read(kasubdiv, workspace, true);

  expect(report.budgets).toEqual(expect.arrayContaining([
    expect.objectContaining({ id: source, amount: "60", realized: "30" }),
    expect.objectContaining({ id: destination, amount: "140" }),
  ]));
  expect(report.goals).toEqual([expect.objectContaining({ id: goal, collected: "25" })]);
  expect(report.dues).toEqual([expect.objectContaining({ id: due, paid: 1, participants: 1 })]);
  expect(report.monthly).toEqual([{ month: "2026-12", income: "50", outgoing: "55", balance: "-5" }]);
  expect(report.status_counts).toEqual({ APPROVED: 3 });
  expect(await read(kasubdiv, workspace)).toEqual({ income: "50", outgoing: "55", balance: "-5" });

  const finalContribution = { category: saving, goal, amount: "175", day: "2026-12-05", note: "DEMO setoran akhir" };
  const finalEntry = await command(kasubdiv, workspace, "TRANSACTION_SUBMIT", finalContribution);
  await command(bph, workspace, "APPROVE", { id: finalEntry });
  expect((await read(kasubdiv, workspace, true)).goals).toEqual([expect.objectContaining({ id: goal, completed: true })]);
  await expect(command(kasubdiv, workspace, "TRANSACTION_SUBMIT", finalContribution)).rejects.toThrow();
  await command(bph, workspace, "VOID", { id: finalEntry, reason: "DEMO koreksi setoran" });
  expect((await read(kasubdiv, workspace, true)).goals).toEqual([expect.objectContaining({ id: goal, completed: false })]);

  await expect(command(po, workspace, "BUDGET_UPDATE", { id: source, name: "DEMO Revisi", amount: "29" })).rejects.toThrow();
  await command(po, workspace, "BUDGET_UPDATE", { id: source, name: "DEMO Revisi", amount: "65" });
  await command(po, workspace, "BUDGET_ARCHIVE", { id: source });
  await expect(command(po, workspace, "BUDGET_TRANSFER", { source, destination, amount: "1" })).rejects.toThrow();
  const detail = await command(po, workspace, "DETAIL_CREATE", { category: expense, name: "DEMO Konsumsi" });
  await command(po, workspace, "DETAIL_ARCHIVE", { id: detail });
  await expect(command(kasubdiv, workspace, "TRANSACTION_SUBMIT", {
    category: expense, detail, amount: "5", day: "2026-12-05", note: "DEMO arsip",
  })).rejects.toThrow();
  await command(po, workspace, "CATEGORY_ARCHIVE", { id: expense });
  await expect(command(kasubdiv, workspace, "TRANSACTION_SUBMIT", {
    category: expense, amount: "5", day: "2026-12-05", note: "DEMO arsip",
  })).rejects.toThrow();
  expect(await read(kasubdiv, workspace)).toEqual({ income: "50", outgoing: "55", balance: "-5" });
});
