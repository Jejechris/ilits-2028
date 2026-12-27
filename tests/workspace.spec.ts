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
  const keys = [
    "po", "po2", "bph", "bph2", "kadiv", "wakadiv", "kasubdiv", "wakasubdiv", "expert", "staff", "outsider", "unverified",
  ] as const;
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
    const workspace = (await db.query("select private.bootstrap_organization($1, $2) as id", ["DEMO Organisasi", people.po.email])).rows[0].id as string;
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

test("hierarki 8 jabatan, penugasan Staff, dan admin terakhir", async () => {
  const { workspace, foreign, po, po2, bph, bph2, kadiv, wakadiv, kasubdiv, wakasubdiv, expert, staff, outsider, unverified } = await fixture();

  // bootstrap_organization mengangkat pendiri sebagai PO (ADMIN)
  const initialRoster = await queryAs(po.id, async (db) =>
    (await db.query("select public.workspace_roster($1) as result", [workspace])).rows[0].result as Array<{ id: string; role: string; position: string }>,
  );
  expect(initialRoster).toEqual([expect.objectContaining({ id: po.id, role: "ADMIN", position: "PO" })]);

  await expect(member(po.id, workspace, { id: po.id, remove: true })).rejects.toThrow(/admin terakhir/i);
  await expect(member(po.id, workspace, { email: unverified.email, position: "STAFF_AHLI" })).rejects.toThrow(/terverifikasi/i);

  // PO dapat menambahkan BPH dan WAKADIV
  await member(po.id, workspace, { email: bph.email, position: "BPH" });
  await member(po.id, workspace, { email: wakadiv.email, position: "WAKADIV" });

  // BPH dapat menambahkan KADIV dan KASUBDIV, tetapi ditolak menyentuh PO atau menambah BPH lain
  await member(bph.id, workspace, { email: kadiv.email, position: "KADIV" });
  await member(bph.id, workspace, { email: kasubdiv.email, position: "KASUBDIV" });
  await expect(member(bph.id, workspace, { id: po.id, position: "KADIV" })).rejects.toThrow(/wewenang/i);
  await expect(member(bph.id, workspace, { id: po.id, remove: true })).rejects.toThrow(/wewenang/i);
  await expect(member(bph.id, workspace, { email: bph2.email, position: "BPH" })).rejects.toThrow(/wewenang/i);
  await expect(member(bph.id, workspace, { email: po2.email, position: "PO" })).rejects.toThrow(/wewenang/i);

  const first = await event(po.id, workspace, "DEMO A");
  const second = await event(wakadiv.id, workspace, "DEMO B");
  const cross = await event(outsider.id, foreign, "DEMO Rahasia");

  // KADIV/WAKADIV dapat menambahkan WAKASUBDIV, STAFF_AHLI, STAFF
  await member(kadiv.id, workspace, { email: wakasubdiv.email, position: "WAKASUBDIV" });
  await member(wakadiv.id, workspace, { email: expert.email, position: "STAFF_AHLI" });
  await expect(member(kadiv.id, workspace, { email: staff.email, position: "STAFF" })).rejects.toThrow();
  await expect(member(kadiv.id, workspace, { email: staff.email, position: "STAFF", event: cross })).rejects.toThrow();
  expect(await member(kadiv.id, workspace, { email: staff.email, position: "STAFF", event: first })).toBe(staff.id);

  // KADIV/WAKADIV ditolak menyentuh PO, BPH, KADIV, atau WAKADIV
  await expect(member(kadiv.id, workspace, { id: po.id, remove: true })).rejects.toThrow(/wewenang/i);
  await expect(member(kadiv.id, workspace, { id: bph.id, position: "KASUBDIV" })).rejects.toThrow(/wewenang/i);
  await expect(member(kadiv.id, workspace, { id: wakadiv.id, remove: true })).rejects.toThrow(/wewenang/i);
  await expect(member(wakadiv.id, workspace, { id: kadiv.id, position: "KASUBDIV" })).rejects.toThrow(/wewenang/i);
  await expect(member(kadiv.id, workspace, { email: bph2.email, position: "KADIV" })).rejects.toThrow(/wewenang/i);
  await expect(member(wakadiv.id, workspace, { email: bph2.email, position: "WAKADIV" })).rejects.toThrow(/wewenang/i);

  // Visibilitas sub-event lintas jabatan
  expect(await visibleEvents(staff.id, workspace)).toEqual(["DEMO A"]);
  expect(await visibleEvents(expert.id, workspace)).toEqual(["DEMO A", "DEMO B"]);
  expect(await visibleEvents(kasubdiv.id, workspace)).toEqual(["DEMO A", "DEMO B"]);
  expect(await visibleEvents(wakasubdiv.id, workspace)).toEqual(["DEMO A", "DEMO B"]);
  expect(await visibleEvents(staff.id, foreign)).toEqual([]);

  // KASUBDIV (MEMBER) dan STAFF/STAFF_AHLI ditolak pada workspace_member_write, workspace_roster, dan workspace_sub_event_create
  await expect(event(kasubdiv.id, workspace, "DEMO Ditolak Kasubdiv")).rejects.toThrow();
  await expect(event(expert.id, workspace, "DEMO Ditolak")).rejects.toThrow();
  await expect(member(kasubdiv.id, workspace, { id: staff.id, remove: true })).rejects.toThrow();
  await expect(member(kasubdiv.id, workspace, { email: bph2.email, position: "STAFF_AHLI" })).rejects.toThrow();
  await expect(queryAs(kasubdiv.id, (db) => db.query("select public.workspace_roster($1)", [workspace]))).rejects.toThrow();
  await expect(queryAs(staff.id, (db) => db.query("select public.workspace_roster($1)", [workspace]))).rejects.toThrow();

  await member(wakadiv.id, workspace, { id: staff.id, position: "STAFF", event: second });
  expect(await visibleEvents(staff.id, workspace)).toEqual(["DEMO B"]);
  await member(po.id, workspace, { id: staff.id, remove: true });
  expect(await visibleEvents(staff.id, workspace)).toEqual([]);

  // Uji balapan admin terakhir antara 2 PO: tepat 1 PO wajib bertahan
  await member(po.id, workspace, { email: po2.email, position: "PO" });
  await member(po.id, workspace, { id: bph.id, remove: true });
  await member(po.id, workspace, { id: kadiv.id, remove: true });
  await member(po.id, workspace, { id: wakadiv.id, remove: true });

  const race = await Promise.allSettled([
    member(po.id, workspace, { id: po2.id, remove: true }),
    member(po2.id, workspace, { id: po.id, remove: true }),
  ]);
  expect(race.filter(({ status }) => status === "fulfilled")).toHaveLength(1);
});

test("workspace personal privat dan pemilik dapat mencatat kas langsung", async () => {
  const { po, outsider, unverified } = await fixture();
  const create = (id: string) => queryAs(id, async (db) => (await db.query(
    "select public.workspace_personal_create($1) as id", ["DEMO Kas pribadi"],
  )).rows[0].id as string);
  await expect(create(unverified.id)).rejects.toThrow();
  const [personal, replay] = await Promise.all([create(po.id), create(po.id)]);
  expect(personal).toBe(replay);
  await expect(event(po.id, personal, "DEMO Ditolak")).rejects.toThrow();
  await expect(member(po.id, personal, { email: outsider.email, position: "STAFF_AHLI" })).rejects.toThrow();

  const write = (action: string, input: object, request = randomUUID()) => queryAs(po.id, async (db) =>
    (await db.query("select public.finance_write($1, $2, $3, $4) as id", [personal, action, JSON.stringify(input), request])).rows[0].id,
  );
  const category = await write("CATEGORY_CREATE", { name: "DEMO Masuk", kind: "INCOME" });
  const request = randomUUID();
  const input = { category, amount: "1500", day: "2026-12-05", note: "DEMO Pencatatan pribadi" };
  const recorded = await write("TRANSACTION_SUBMIT", input, request);
  expect(await write("TRANSACTION_SUBMIT", input, request)).toBe(recorded);
  const detail = await queryAs(po.id, async (db) => (await db.query("select public.finance_detail($1) as result", [personal])).rows[0].result);
  expect(detail.transactions).toEqual([expect.objectContaining({
    status: "APPROVED", self_approved: false, audit: [
      expect.objectContaining({ action: "TRANSACTION_SUBMIT" }),
      expect.objectContaining({ action: "PERSONAL_RECORD", self_approved: false }),
    ],
  })]);
  await expect(queryAs(outsider.id, (db) => db.query("select public.finance_summary($1)", [personal]))).rejects.toThrow();
});
