import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { Client } from "pg";

const connectionString = process.env.TEST_DATABASE_URL;

async function asUser(id: string, sql: string, parameters: unknown[]) {
  const db = new Client({ connectionString, statement_timeout: 7000 });
  await db.connect();
  try {
    await db.query("begin");
    await db.query("set local role authenticated");
    await db.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: id })]);
    const result = await db.query(sql, parameters);
    await db.query("commit");
    return result.rows[0]?.result;
  } finally {
    await db.end();
  }
}

async function setup() {
  const db = new Client({ connectionString, statement_timeout: 7000 });
  await db.connect();
  const workspace = randomUUID();
  const first = randomUUID();
  const second = randomUUID();
  const admin = randomUUID();
  const expert = randomUUID();
  const staff = randomUUID();
  const outsider = randomUUID();
  try {
    await db.query("insert into public.workspaces (id, name) values ($1, 'DEMO Phases')", [workspace]);
    await db.query(
      "insert into public.event_sub_events (id, workspace_id, name) values ($1, $3, 'DEMO A'), ($2, $3, 'DEMO B')",
      [first, second, workspace],
    );
    for (const id of [admin, expert, staff, outsider]) {
      await db.query(
        "insert into auth.users (id, email, email_confirmed_at) values ($1, $2, now())",
        [id, `demo_${id}@student.its.ac.id`],
      );
    }
    await db.query(
      `insert into public.workspace_members (workspace_id, user_id, role, position, sub_event_id)
       values ($1, $2, 'ADMIN', 'KADIV', null), ($1, $3, 'MEMBER', 'STAFF_AHLI', null), ($1, $4, 'MEMBER', 'STAFF', $5)`,
      [workspace, admin, expert, staff, first],
    );
    return { workspace, first, second, admin, expert, staff, outsider };
  } finally {
    await db.end();
  }
}

test("Dokumen membatasi pengelolaan ke admin dan menyaring cakupan sub-event untuk Staff", async () => {
  const { workspace, first, second, admin, staff, outsider } = await setup();

  await asUser(admin, "select public.docs_save($1, $2) as result", [
    workspace,
    JSON.stringify({
      action: "SAVE",
      kind: "DRIVE_FOLDER",
      title: "DEMO Folder A",
      external_id: "1AbCdEfGhIjKlMnOpQrSt",
      url: "https://drive.google.com/drive/folders/1AbCdEfGhIjKlMnOpQrSt",
      sub_event_id: first,
    }),
  ]);
  await asUser(admin, "select public.docs_save($1, $2) as result", [
    workspace,
    JSON.stringify({
      action: "SAVE",
      kind: "SPREADSHEET",
      title: "DEMO Sheet B",
      external_id: "1ZyXwVuTsRqPoNmLkJiHg",
      url: "https://docs.google.com/spreadsheets/d/1ZyXwVuTsRqPoNmLkJiHg/edit",
      sub_event_id: second,
    }),
  ]);

  const adminDocs = (await asUser(admin, "select public.docs_list($1) as result", [workspace])) as Array<{ title: string }>;
  const staffDocs = (await asUser(staff, "select public.docs_list($1) as result", [workspace])) as Array<{ title: string }>;

  expect(adminDocs.map((item) => item.title)).toEqual(["DEMO Folder A", "DEMO Sheet B"]);
  expect(staffDocs.map((item) => item.title)).toEqual(["DEMO Folder A"]);

  await expect(
    asUser(staff, "select public.docs_save($1, $2) as result", [
      workspace,
      JSON.stringify({
        action: "SAVE",
        kind: "DRIVE_FOLDER",
        title: "DEMO Unauthorized",
        external_id: "1QwErTyUiOpAsDfGhJkLz",
        url: "https://drive.google.com/drive/folders/1QwErTyUiOpAsDfGhJkLz",
      }),
    ]),
  ).rejects.toThrow();

  await expect(asUser(outsider, "select public.docs_list($1) as result", [workspace])).rejects.toThrow();
});

test("Pengumuman idempoten, membatasi hak terbit, dan mencatat log fan-out searah", async () => {
  const { workspace, first, second, admin, expert, staff } = await setup();

  const requestId = randomUUID();
  const payload = JSON.stringify({
    kind: "DELAY_ALERT",
    title: "DEMO Registrasi mundur",
    body: "Tahan antrean 15 menit.",
    sub_event_id: first,
  });

  const itemId = (await asUser(expert, "select public.feed_create($1, $2, $3) as result", [
    workspace,
    payload,
    requestId,
  ])) as string;
  const replayId = (await asUser(expert, "select public.feed_create($1, $2, $3) as result", [
    workspace,
    payload,
    requestId,
  ])) as string;
  expect(replayId).toBe(itemId);

  await asUser(admin, "select public.feed_create($1, $2, $3) as result", [
    workspace,
    JSON.stringify({
      kind: "ANNOUNCEMENT",
      title: "DEMO Khusus B",
      body: "Hanya untuk sub-event B.",
      sub_event_id: second,
    }),
    randomUUID(),
  ]);

  const itemB = (await asUser(admin, "select public.feed_list($1, $2, 10) as result", [workspace, second])) as Array<{ id: string }>;

  await asUser(expert, "select public.feed_record_delivery($1, $2, $3, $4, $5, $6) as result", [
    workspace,
    itemId,
    "WHATSAPP",
    "belum-diatur",
    "SKIPPED",
    "FONNTE_TOKEN belum dikonfigurasi.",
  ]);

  await asUser(staff, "select public.feed_acknowledge($1, $2, $3) as result", [
    workspace,
    itemId,
    "Pos Gerbang A",
  ]);
  await asUser(staff, "select public.feed_acknowledge($1, $2, $3) as result", [
    workspace,
    itemId,
    "Pos Registrasi Utama",
  ]);
  await expect(
    asUser(staff, "select public.feed_acknowledge($1, $2, $3) as result", [
      workspace,
      itemB[0].id,
      "Pos Lain",
    ]),
  ).rejects.toThrow();

  const staffFeed = (await asUser(staff, "select public.feed_list($1, null, 20) as result", [workspace])) as Array<{
    title: string;
    deliveries: Array<{ channel: string; status: string }>;
    acknowledgements: Array<{ user_id: string; pos_label: string | null }>;
  }>;
  expect(staffFeed).toHaveLength(1);
  expect(staffFeed[0].title).toBe("DEMO Registrasi mundur");
  expect(staffFeed[0].deliveries[0]).toMatchObject({ channel: "WHATSAPP", status: "SKIPPED" });
  expect(staffFeed[0].acknowledgements).toHaveLength(1);
  expect(staffFeed[0].acknowledgements[0]).toMatchObject({
    user_id: staff,
    pos_label: "Pos Registrasi Utama",
  });

  await expect(
    asUser(staff, "select public.feed_create($1, $2, $3) as result", [
      workspace,
      JSON.stringify({
        kind: "ANNOUNCEMENT",
        title: "DEMO Staff Post",
        body: "Tidak boleh.",
      }),
      randomUUID(),
    ]),
  ).rejects.toThrow();
});

test("Koordinasi Forda, Perizinan 39 HMD, Sponsor Deliverables, dan Paket Estafet menghormati peran & validasi", async () => {
  const { workspace, first, second, admin, expert, staff, outsider } = await setup();

  const fordaId = (await asUser(expert, "select public.ops_save($1, $2, $3) as result", [
    workspace,
    "FORDA",
    JSON.stringify({
      action: "SAVE",
      region_name: "DEMO Forda Malang",
      coordinator: "Raka",
      school_permit_status: "IN_PROGRESS",
      target_participants: 250,
      confirmed_participants: 180,
      subsidy_status: "APPROVED",
      drive_url: "https://drive.google.com/drive/folders/1AbCdEfGhIjKlMnOpQrSt",
    }),
  ])) as string;

  await asUser(expert, "select public.ops_save($1, $2, $3) as result", [
    workspace,
    "PERMIT",
    JSON.stringify({
      action: "SAVE",
      sub_event_id: first,
      unit_name: "HMTC / Tower 2",
      title: "DEMO Peminjaman ruang A",
      pic_name: "Nadia",
      stage: "DIRMAWA",
      target_date: "2027-01-08",
      doc_url: "https://docs.google.com/document/d/1AbCdEfGhIjKlMnOpQrSt/edit",
    }),
  ]);

  await asUser(expert, "select public.ops_save($1, $2, $3) as result", [
    workspace,
    "PERMIT",
    JSON.stringify({
      action: "SAVE",
      sub_event_id: second,
      unit_name: "HMTI / Gedung B",
      title: "DEMO Peminjaman ruang B",
      pic_name: "Budi",
      stage: "DRAFT",
    }),
  ]);

  await asUser(expert, "select public.ops_save($1, $2, $3) as result", [
    workspace,
    "SPONSOR",
    JSON.stringify({
      action: "SAVE",
      sponsor_name: "DEMO PT Mitra Kampus",
      tier_label: "Platinum",
      obligation: "Logo backdrop utama & 3x ad-libs MC",
      pic_name: "Lina",
      due_date: "2027-01-09",
      status: "PROSES",
      proof_url: "https://www.canva.com/design/DAG123456789/view",
    }),
  ]);

  // Validasi domain URL menolak domain asing
  await expect(
    asUser(expert, "select public.ops_save($1, $2, $3) as result", [
      workspace,
      "FORDA",
      JSON.stringify({
        action: "SAVE",
        region_name: "DEMO Invalid URL",
        coordinator: "X",
        drive_url: "https://evil.example.com/phishing",
      }),
    ]),
  ).rejects.toThrow();

  // Staff hanya dapat membaca (permits disaring sesuai sub-event penugasan) dan ditolak saat menulis
  const staffOps = (await asUser(staff, "select public.ops_overview($1) as result", [workspace])) as {
    forda: Array<{ region_name: string }>;
    permits: Array<{ unit_name: string }>;
    sponsors: Array<{ sponsor_name: string }>;
  };
  expect(staffOps.forda.map((item) => item.region_name)).toEqual(["DEMO Forda Malang"]);
  expect(staffOps.permits.map((item) => item.unit_name)).toEqual(["HMTC / Tower 2"]);
  expect(staffOps.sponsors.map((item) => item.sponsor_name)).toEqual(["DEMO PT Mitra Kampus"]);

  await expect(
    asUser(staff, "select public.ops_save($1, $2, $3) as result", [
      workspace,
      "FORDA",
      JSON.stringify({ action: "SAVE", region_name: "DEMO Ditolak", coordinator: "Staff" }),
    ]),
  ).rejects.toThrow();

  // Hanya Kadiv/Wakadiv yang boleh menghapus catatan
  await expect(
    asUser(expert, "select public.ops_save($1, $2, $3) as result", [
      workspace,
      "FORDA",
      JSON.stringify({ action: "DELETE", id: fordaId }),
    ]),
  ).rejects.toThrow();

  // Paket Estafet 2029 tersedia untuk Staff Ahli & Kadiv, tetapi ditolak untuk Staff & outsider
  await expect(asUser(staff, "select public.handoff_snapshot($1) as result", [workspace])).rejects.toThrow();
  await expect(asUser(outsider, "select public.ops_overview($1) as result", [workspace])).rejects.toThrow();

  const snapshot = (await asUser(expert, "select public.handoff_snapshot($1) as result", [workspace])) as {
    workspace: { name: string };
    ops: { forda: unknown[]; permits: unknown[]; sponsors: unknown[] };
  };
  expect(snapshot.workspace.name).toBe("DEMO Phases");
  expect(snapshot.ops.forda).toHaveLength(1);
  expect(snapshot.ops.permits).toHaveLength(2);
  expect(snapshot.ops.sponsors).toHaveLength(1);

  // Kadiv dapat menghapus catatan Forda
  await asUser(admin, "select public.ops_save($1, $2, $3) as result", [
    workspace,
    "FORDA",
    JSON.stringify({ action: "DELETE", id: fordaId }),
  ]);
  const afterDelete = (await asUser(admin, "select public.ops_overview($1) as result", [workspace])) as {
    forda: unknown[];
  };
  expect(afterDelete.forda).toHaveLength(0);
});
