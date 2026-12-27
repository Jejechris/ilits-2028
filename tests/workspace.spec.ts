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

test("hierarki workspace PO Eksekutif -> Divisi -> Sub-Divisi dengan cascading akses dan isolasi antar divisi", async () => {
  const { workspace: execWs, po, bph, kadiv, kasubdiv, wakasubdiv, expert, staff } = await fixture();

  const createUnit = (actor: string, parent: string, name: string, unitType: "DIVISION" | "SUB_DIVISION") =>
    queryAs(actor, async (db) =>
      (await db.query("select public.workspace_unit_create($1, $2, $3) as id", [parent, name, unitType])).rows[0].id as string,
    );

  const listAccessible = (actor: string) =>
    queryAs(actor, async (db) =>
      (await db.query("select public.workspace_list_accessible() as result")).rows[0].result as {
        profile: { id: string; email: string; username: string; full_name: string | null; password_configured: boolean };
        workspaces: Array<{
          workspace_id: string;
          name: string;
          unit_type: string | null;
          parent_workspace_id: string | null;
          position: string;
          inherited: boolean;
          can_access_finance: boolean;
          balance: string | null;
        }>;
      },
    );

  const getContext = (actor: string, targetWorkspace: string) =>
    queryAs(actor, async (db) =>
      (await db.query("select public.workspace_context($1) as result", [targetWorkspace])).rows[0].result as {
        workspace_id: string;
        name: string;
        unit_type: string | null;
        parent_workspace_id: string | null;
        executive_workspace_id: string | null;
        position: string;
        inherited: boolean;
      } | null,
    );

  const getFinanceSummary = (actor: string, targetWorkspace: string) =>
    queryAs(actor, async (db) =>
      (await db.query("select public.finance_summary($1) as result", [targetWorkspace])).rows[0].result as {
        balance: string;
        income: string;
        outgoing: string;
      },
    );

  // PO membuat 2 Divisi di bawah workspace Eksekutif
  const divEvent = await createUnit(po.id, execWs, "DEMO Divisi Event", "DIVISION");
  const divSponsor = await createUnit(po.id, execWs, "DEMO Divisi Sponsor", "DIVISION");

  // PO menetapkan BPH di Eksekutif & Kadiv di Divisi Event
  await member(po.id, execWs, { email: bph.email, position: "BPH" });
  await member(po.id, divEvent, { email: kadiv.email, position: "KADIV" });

  // Kadiv dapat membuat Sub-Divisi di bawah divisinya sendiri, tetapi ditolak di Eksekutif maupun Divisi lain
  const subdivSafari = await createUnit(kadiv.id, divEvent, "DEMO Subdiv Safari", "SUB_DIVISION");
  await expect(createUnit(kadiv.id, execWs, "DEMO Divisi Ilegal", "DIVISION")).rejects.toMatchObject({ code: "42501" });
  await expect(createUnit(kadiv.id, divSponsor, "DEMO Subdiv Ilegal", "SUB_DIVISION")).rejects.toMatchObject({ code: "42501" });

  // Kadiv membuat sub-event & menugaskan Kasubdiv, Staff Ahli, dan Staff ke Sub-Divisi Safari via cascading
  const safariEvent = await event(kadiv.id, subdivSafari, "DEMO Safari Event");
  await member(kadiv.id, subdivSafari, { email: kasubdiv.email, position: "KASUBDIV" });
  await member(kadiv.id, subdivSafari, { email: expert.email, position: "STAFF_AHLI" });
  await member(kadiv.id, subdivSafari, { email: staff.email, position: "STAFF", event: safariEvent });

  // PO & BPH dapat mengelola anggota dan membaca/menulis keuangan Sub-Divisi Safari via cascading
  await member(bph.id, subdivSafari, { email: wakasubdiv.email, position: "WAKASUBDIV" });
  await expect(member(bph.id, subdivSafari, { email: po.email, position: "PO" })).rejects.toMatchObject({ code: "42501" });

  const finWrite = (actor: string, targetWorkspace: string, action: string, input: object) =>
    queryAs(actor, async (db) =>
      (await db.query("select public.finance_write($1, $2, $3, $4) as id", [
        targetWorkspace, action, JSON.stringify(input), randomUUID(),
      ])).rows[0].id as string,
    );

  const catIncome = await finWrite(po.id, subdivSafari, "CATEGORY_CREATE", { name: "DEMO Sponsor Safari", kind: "INCOME" });
  const txIncome = await finWrite(po.id, subdivSafari, "TRANSACTION_SUBMIT", {
    category: catIncome,
    amount: "500000",
    day: "2026-12-10",
    note: "DEMO Dana Awal Safari",
  });
  await finWrite(bph.id, subdivSafari, "APPROVE", { id: txIncome });

  // PO & BPH melihat & mengakses seluruh 4 workspace (Eksekutif, 2 Divisi, 1 Sub-Divisi)
  const expectedAllIds = [execWs, divEvent, divSponsor, subdivSafari].sort();
  for (const leader of [
    { actor: po, expectedPos: "PO" },
    { actor: bph, expectedPos: "BPH" },
  ]) {
    const accessible = await listAccessible(leader.actor.id);
    expect(accessible.workspaces.map((w) => w.workspace_id).sort()).toEqual(expectedAllIds);
    const subdivRow = accessible.workspaces.find((w) => w.workspace_id === subdivSafari);
    expect(subdivRow).toEqual(expect.objectContaining({
      position: leader.expectedPos,
      inherited: true,
      can_access_finance: true,
      balance: "500000",
    }));

    const ctx = await getContext(leader.actor.id, subdivSafari);
    expect(ctx).toEqual(expect.objectContaining({
      workspace_id: subdivSafari,
      unit_type: "SUB_DIVISION",
      parent_workspace_id: divEvent,
      executive_workspace_id: execWs,
      position: leader.expectedPos,
      inherited: true,
    }));

    const summary = await getFinanceSummary(leader.actor.id, subdivSafari);
    expect(summary.balance).toBe("500000");
  }

  // Kadiv hanya melihat Divisi Event + Subdiv Safari (akses cascading), diblokir total dari Eksekutif & Divisi Sponsor
  const kadivAccessible = await listAccessible(kadiv.id);
  expect(kadivAccessible.workspaces.map((w) => w.workspace_id).sort()).toEqual([divEvent, subdivSafari].sort());
  expect(await getContext(kadiv.id, subdivSafari)).toEqual(expect.objectContaining({
    workspace_id: subdivSafari,
    position: "KADIV",
    inherited: true,
  }));
  expect((await getFinanceSummary(kadiv.id, subdivSafari)).balance).toBe("500000");
  expect(await getContext(kadiv.id, execWs)).toBeNull();
  expect(await getContext(kadiv.id, divSponsor)).toBeNull();
  await expect(getFinanceSummary(kadiv.id, execWs)).rejects.toMatchObject({ code: "42501" });
  await expect(getFinanceSummary(kadiv.id, divSponsor)).rejects.toMatchObject({ code: "42501" });

  // Kasubdiv hanya melihat Subdiv Safari, dapat membaca kas Subdiv Safari, diblokir dari Divisi Event & Eksekutif
  const kasubdivAccessible = await listAccessible(kasubdiv.id);
  expect(kasubdivAccessible.workspaces.map((w) => w.workspace_id)).toEqual([subdivSafari]);
  expect((await getFinanceSummary(kasubdiv.id, subdivSafari)).balance).toBe("500000");
  expect(await getContext(kasubdiv.id, divEvent)).toBeNull();
  expect(await getContext(kasubdiv.id, execWs)).toBeNull();
  await expect(getFinanceSummary(kasubdiv.id, divEvent)).rejects.toMatchObject({ code: "42501" });
  await expect(getFinanceSummary(kasubdiv.id, execWs)).rejects.toMatchObject({ code: "42501" });

  // Staff Ahli & Staff hanya melihat Subdiv Safari, saldo kas disamarkan (null), dan finance_summary ditolak 42501
  for (const memberActor of [expert, staff]) {
    const accessible = await listAccessible(memberActor.id);
    expect(accessible.workspaces.map((w) => w.workspace_id)).toEqual([subdivSafari]);
    expect(accessible.workspaces[0]).toEqual(expect.objectContaining({
      can_access_finance: false,
      balance: null,
    }));
    expect(await getContext(memberActor.id, divEvent)).toBeNull();
    expect(await getContext(memberActor.id, execWs)).toBeNull();
    await expect(getFinanceSummary(memberActor.id, subdivSafari)).rejects.toMatchObject({ code: "42501" });
  }

  // Uji profile_self, profile_complete_setup, dan keterbacaan full_name pada workspace_roster
  const beforeProfile = await queryAs(kasubdiv.id, async (db) =>
    (await db.query("select public.profile_self() as result")).rows[0].result as {
      username: string;
      full_name: string | null;
      password_configured: boolean;
    },
  );
  expect(beforeProfile).toEqual(expect.objectContaining({
    username: kasubdiv.email.split("@")[0],
    full_name: null,
    password_configured: false,
  }));

  const completedProfile = await queryAs(kasubdiv.id, async (db) =>
    (await db.query("select public.profile_complete_setup($1, true) as result", ["DEMO Kasubdiv Safari"])).rows[0].result as {
      username: string;
      full_name: string | null;
      password_configured: boolean;
    },
  );
  expect(completedProfile).toEqual(expect.objectContaining({
    username: kasubdiv.email.split("@")[0],
    full_name: "DEMO Kasubdiv Safari",
    password_configured: true,
  }));

  const afterProfile = await queryAs(kasubdiv.id, async (db) =>
    (await db.query("select public.profile_self() as result")).rows[0].result as {
      full_name: string | null;
      password_configured: boolean;
    },
  );
  expect(afterProfile).toEqual(expect.objectContaining({
    full_name: "DEMO Kasubdiv Safari",
    password_configured: true,
  }));

  const subdivRoster = await queryAs(kadiv.id, async (db) =>
    (await db.query("select public.workspace_roster($1) as result", [subdivSafari])).rows[0].result as Array<{
      id: string;
      full_name: string | null;
      position: string;
    }>,
  );
  expect(subdivRoster).toContainEqual(expect.objectContaining({
    id: kasubdiv.id,
    full_name: "DEMO Kasubdiv Safari",
    position: "KASUBDIV",
  }));
});
