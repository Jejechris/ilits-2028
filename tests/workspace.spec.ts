import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { Client } from "pg";

const connectionString = process.env.TEST_DATABASE_URL;
type Db = Client;

async function queryAs<T>(id: string, operation: (db: Db) => Promise<T>): Promise<T> {
  const db = new Client({ connectionString, statement_timeout: 7000 });
  await db.connect();
  try {
    await db.query("begin");
    await db.query("set local role authenticated");
    await db.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: id })]);
    const result = await operation(db);
    await db.query("commit");
    return result;
  } finally {
    await db.end();
  }
}

async function fixture() {
  const db = new Client({ connectionString, statement_timeout: 7000 });
  await db.connect();
  const keys = ["lead", "deputy", "expert", "staff", "outsider", "unverified"] as const;
  const people = Object.fromEntries(keys.map((key) => {
    const id = randomUUID();
    return [key, { id, email: `demo_${id}@student.its.ac.id` }];
  })) as Record<typeof keys[number], { id: string; email: string }>;
  try {
    for (const [key, user] of Object.entries(people)) {
      await db.query("insert into auth.users (id, email, email_confirmed_at) values ($1, $2, $3)", [
        user.id, user.email, key === "unverified" ? null : new Date(),
      ]);
    }
    const workspace = (await db.query("select private.bootstrap_organization($1, $2) as id", ["DEMO Organisasi", people.lead.email])).rows[0].id as string;
    const foreign = (await db.query("select private.bootstrap_organization($1, $2) as id", ["DEMO Organisasi Lain", people.outsider.email])).rows[0].id as string;
    return { workspace, foreign, ...people };
  } finally {
    await db.end();
  }
}

async function member(actor: string, workspace: string, params: { id?: string; email?: string; position?: string; event?: string; remove?: boolean }) {
  return queryAs(actor, async (db) => (await db.query(
    "select public.workspace_member_write($1, $2, $3, $4, $5, $6) as id",
    [workspace, params.id ?? null, params.email ?? null, params.position ?? null, params.event ?? null, params.remove ?? false],
  )).rows[0].id);
}

async function event(actor: string, workspace: string, name: string) {
  return queryAs(actor, async (db) => (await db.query("select public.workspace_sub_event_create($1, $2) as id", [workspace, name])).rows[0].id);
}

async function visibleEvents(actor: string, workspace: string) {
  return queryAs(actor, async (db) => (await db.query(
    "select name from public.event_sub_events where workspace_id = $1 order by name", [workspace],
  )).rows.map(({ name }) => name));
}

test("perubahan jabatan, penugasan Staff, dan admin terakhir", async () => {
  const { workspace, foreign, lead, deputy, expert, staff, outsider, unverified } = await fixture();
  await expect(member(lead.id, workspace, { id: lead.id, remove: true })).rejects.toThrow(/admin terakhir/i);
  await expect(member(lead.id, workspace, { email: unverified.email, position: "STAFF_AHLI" })).rejects.toThrow(/terverifikasi/i);
  await member(lead.id, workspace, { email: deputy.email, position: "WAKADIV" });
  await member(deputy.id, workspace, { email: expert.email, position: "STAFF_AHLI" });
  const first = await event(lead.id, workspace, "DEMO A");
  const second = await event(deputy.id, workspace, "DEMO B");
  const cross = await event(outsider.id, foreign, "DEMO Rahasia");
  await expect(member(lead.id, workspace, { email: staff.email, position: "STAFF" })).rejects.toThrow();
  await expect(member(lead.id, workspace, { email: staff.email, position: "STAFF", event: cross })).rejects.toThrow();
  expect(await member(lead.id, workspace, { email: staff.email, position: "STAFF", event: first })).toBe(staff.id);
  expect(await visibleEvents(staff.id, workspace)).toEqual(["DEMO A"]);
  expect(await visibleEvents(expert.id, workspace)).toEqual(["DEMO A", "DEMO B"]);
  expect(await visibleEvents(staff.id, foreign)).toEqual([]);
  await expect(event(expert.id, workspace, "DEMO Ditolak")).rejects.toThrow();
  await expect(queryAs(staff.id, (db) => db.query("select public.workspace_roster($1)", [workspace]))).rejects.toThrow();

  await member(deputy.id, workspace, { id: staff.id, position: "STAFF", event: second });
  expect(await visibleEvents(staff.id, workspace)).toEqual(["DEMO B"]);
  await member(lead.id, workspace, { id: staff.id, remove: true });
  expect(await visibleEvents(staff.id, workspace)).toEqual([]);

  const race = await Promise.allSettled([
    member(lead.id, workspace, { id: deputy.id, remove: true }),
    member(deputy.id, workspace, { id: lead.id, remove: true }),
  ]);
  expect(race.filter(({ status }) => status === "fulfilled")).toHaveLength(1);
});

test("workspace personal privat dan pemilik dapat mencatat kas langsung", async () => {
  const { lead, outsider, unverified } = await fixture();
  const create = (id: string) => queryAs(id, async (db) => (await db.query(
    "select public.workspace_personal_create($1) as id", ["DEMO Kas pribadi"],
  )).rows[0].id as string);
  await expect(create(unverified.id)).rejects.toThrow();
  const [personal, replay] = await Promise.all([create(lead.id), create(lead.id)]);
  expect(personal).toBe(replay);
  await expect(event(lead.id, personal, "DEMO Ditolak")).rejects.toThrow();
  await expect(member(lead.id, personal, { email: outsider.email, position: "STAFF_AHLI" })).rejects.toThrow();

  const write = (action: string, input: object, request = randomUUID()) => queryAs(lead.id, async (db) =>
    (await db.query("select public.finance_write($1, $2, $3, $4) as id", [personal, action, JSON.stringify(input), request])).rows[0].id,
  );
  const category = await write("CATEGORY_CREATE", { name: "DEMO Masuk", kind: "INCOME" });
  const request = randomUUID();
  const input = { category, amount: "1500", day: "2026-12-05", note: "DEMO Pencatatan pribadi" };
  const recorded = await write("TRANSACTION_SUBMIT", input, request);
  expect(await write("TRANSACTION_SUBMIT", input, request)).toBe(recorded);
  const detail = await queryAs(lead.id, async (db) => (await db.query("select public.finance_detail($1) as result", [personal])).rows[0].result);
  expect(detail.transactions).toEqual([expect.objectContaining({
    status: "APPROVED", self_approved: false, audit: [
      expect.objectContaining({ action: "TRANSACTION_SUBMIT" }),
      expect.objectContaining({ action: "PERSONAL_RECORD", self_approved: false }),
    ],
  })]);
  await expect(queryAs(outsider.id, (db) => db.query("select public.finance_summary($1)", [personal]))).rejects.toThrow();
});
