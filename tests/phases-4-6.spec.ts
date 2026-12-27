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
      coordinator: "DEMO Raka",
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
      unit_name: "DEMO HMTC / Tower 2",
      title: "DEMO Peminjaman ruang A",
      pic_name: "DEMO Nadia",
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
      unit_name: "DEMO HMTI / Gedung B",
      title: "DEMO Peminjaman ruang B",
      pic_name: "DEMO Budi",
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
      obligation: "DEMO Logo backdrop utama & 3x ad-libs MC",
      pic_name: "DEMO Lina",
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
  expect(staffOps.permits.map((item) => item.unit_name)).toEqual(["DEMO HMTC / Tower 2"]);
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

test("Pre-Approved Roster CSV mengaktifkan akun terverifikasi, mengantre akun baru, dan otomatis klaim saat OTP", async () => {
  const { workspace, first, admin, expert, outsider } = await setup();
  const futureUserId = randomUUID();
  const futureEmail = `demo_future_${futureUserId}@student.its.ac.id`;

  // Staff Ahli tidak boleh mengunggah roster
  await expect(
    asUser(expert, "select public.workspace_invites_bulk_save($1, $2) as result", [
      workspace,
      JSON.stringify([{ email: futureEmail, position: "STAFF", sub_event_id: first }]),
    ]),
  ).rejects.toThrow();

  // Admin mengimpor 1 akun sudah terverifikasi (outsider) + 1 akun belum pernah login (futureEmail) + 1 email ilegal
  const summary = (await asUser(admin, "select public.workspace_invites_bulk_save($1, $2) as result", [
    workspace,
    JSON.stringify([
      { email: `demo_${outsider}@student.its.ac.id`, position: "STAFF_AHLI", sub_event_id: null },
      { email: futureEmail, position: "STAFF", sub_event_id: first },
      { email: "demo_invalid@gmail.com", position: "KADIV", sub_event_id: null },
    ]),
  ])) as { activated: number; queued: number; skipped: number; rejected: unknown[] };

  expect(summary.activated).toBe(1);
  expect(summary.queued).toBe(1);
  expect(summary.skipped).toBe(0);
  expect(summary.rejected).toHaveLength(1);

  const pendingInvites = (await asUser(admin, "select public.workspace_invites_list($1) as result", [workspace])) as Array<{
    id: string; email: string; position: string; sub_event_id: string | null;
  }>;
  expect(pendingInvites).toHaveLength(1);
  expect(pendingInvites[0]).toMatchObject({ email: futureEmail, position: "STAFF", sub_event_id: first });

  // Saat futureEmail selesai verifikasi OTP di auth.users, trigger otomatis mengaktifkan keanggotaannya
  const db = new Client({ connectionString, statement_timeout: 7000 });
  await db.connect();
  try {
    await db.query(
      "insert into auth.users (id, email, email_confirmed_at) values ($1, $2, now())",
      [futureUserId, futureEmail],
    );
  } finally {
    await db.end();
  }

  const claimedAgain = (await asUser(futureUserId, "select public.workspace_claim_invites() as result", [])) as number;
  expect(claimedAgain).toBe(0);

  const afterClaimInvites = (await asUser(admin, "select public.workspace_invites_list($1) as result", [workspace])) as unknown[];
  expect(afterClaimInvites).toHaveLength(0);

  const roster = (await asUser(admin, "select public.workspace_roster($1) as result", [workspace])) as Array<{
    id: string; position: string; sub_event_id: string | null;
  }>;
  expect(roster).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ id: outsider, position: "STAFF_AHLI", sub_event_id: null }),
      expect.objectContaining({ id: futureUserId, position: "STAFF", sub_event_id: first }),
    ]),
  );

  // Uji pencabutan undangan tertunda
  const revokableEmail = `demo_revoke_${randomUUID()}@student.its.ac.id`;
  await asUser(admin, "select public.workspace_invites_bulk_save($1, $2) as result", [
    workspace,
    JSON.stringify([{ email: revokableEmail, position: "WAKADIV", sub_event_id: null }]),
  ]);
  const toRevoke = (await asUser(admin, "select public.workspace_invites_list($1) as result", [workspace])) as Array<{ id: string }>;
  expect(toRevoke).toHaveLength(1);
  await asUser(admin, "select public.workspace_invite_revoke($1, $2) as result", [workspace, toRevoke[0].id]);
  expect(await asUser(admin, "select public.workspace_invites_list($1) as result", [workspace])).toEqual([]);
});

test("Tautan kas sponsor (isolasi STAFF) dan ringkasan eksekutif lintas workspace", async () => {
  const { workspace, first, admin, expert, staff } = await setup();

  const incomeCat = (await asUser(admin, "select public.finance_write($1, $2, $3, $4) as result", [
    workspace,
    "CATEGORY_CREATE",
    JSON.stringify({ name: "DEMO Sponsor Utama", kind: "INCOME" }),
    randomUUID(),
  ])) as string;
  const expenseCat = (await asUser(admin, "select public.finance_write($1, $2, $3, $4) as result", [
    workspace,
    "CATEGORY_CREATE",
    JSON.stringify({ name: "DEMO Konsumsi", kind: "EXPENSE" }),
    randomUUID(),
  ])) as string;

  const incomeTx = (await asUser(expert, "select public.finance_write($1, $2, $3, $4) as result", [
    workspace,
    "TRANSACTION_SUBMIT",
    JSON.stringify({ category: incomeCat, amount: "12500000", day: "2026-12-20", note: "DEMO Dana Sponsor Platinum" }),
    randomUUID(),
  ])) as string;
  const expenseTx = (await asUser(expert, "select public.finance_write($1, $2, $3, $4) as result", [
    workspace,
    "TRANSACTION_SUBMIT",
    JSON.stringify({ category: expenseCat, amount: "500000", day: "2026-12-21", note: "DEMO Belanja Spanduk" }),
    randomUUID(),
  ])) as string;

  // Transaksi EXPENSE tidak boleh ditautkan ke deliverables sponsor
  await expect(
    asUser(admin, "select public.ops_save($1, $2, $3) as result", [
      workspace,
      "SPONSOR",
      JSON.stringify({
        action: "SAVE",
        sponsor_name: "DEMO Sponsor Invalid",
        obligation: "Logo backdrop",
        pic_name: "DEMO PIC",
        transaction_id: expenseTx,
      }),
    ]),
  ).rejects.toThrow();

  // Transaksi INCOME valid berhasil ditautkan
  const sponsorId = (await asUser(admin, "select public.ops_save($1, $2, $3) as result", [
    workspace,
    "SPONSOR",
    JSON.stringify({
      action: "SAVE",
      sponsor_name: "DEMO PT Mitra ITS",
      tier_label: "Platinum",
      obligation: "Logo utama & 3x ad-libs MC",
      pic_name: "DEMO Nadia",
      status: "PROSES",
      transaction_id: incomeTx,
    }),
  ])) as string;
  expect(sponsorId).toBeTruthy();

  const kadivOps = (await asUser(admin, "select public.ops_overview($1) as result", [workspace])) as {
    sponsors: Array<{
      id: string;
      has_linked_transaction: boolean;
      transaction_id: string | null;
      transaction_note: string | null;
      transaction_amount: string | null;
      transaction_status: string | null;
    }>;
    sponsor_incomes: Array<{ id: string }>;
  };
  expect(kadivOps.sponsor_incomes.some((item) => item.id === incomeTx)).toBe(true);
  expect(kadivOps.sponsors[0]).toMatchObject({
    id: sponsorId,
    has_linked_transaction: true,
    transaction_id: incomeTx,
    transaction_note: "DEMO Dana Sponsor Platinum",
    transaction_amount: "12500000",
    transaction_status: "PENDING",
  });

  // STAFF tetap melihat bahwa deliverable terhubung, tetapi nominal & catatan kas disembunyikan
  const staffOps = (await asUser(staff, "select public.ops_overview($1) as result", [workspace])) as {
    sponsors: Array<{
      has_linked_transaction: boolean;
      transaction_id: string | null;
      transaction_note: string | null;
      transaction_amount: string | null;
    }>;
    sponsor_incomes: unknown[];
  };
  expect(staffOps.sponsor_incomes).toEqual([]);
  expect(staffOps.sponsors[0]).toMatchObject({
    has_linked_transaction: true,
    transaction_id: null,
    transaction_note: null,
    transaction_amount: null,
  });

  // Uji workspace_executive_overview: agregasi pending kas, pending progres, dan kesiapan pos
  const posId = (await asUser(admin, "select public.event_hub_write($1,$2,$3,$4,$5) as result", [
    workspace, first, "STATION_SAVE", JSON.stringify({ name: "DEMO Pos Gerbang", location: "Bundaran ITS" }), randomUUID(),
  ])) as string;
  await asUser(admin, "select public.event_hub_write($1,$2,$3,$4,$5) as result", [
    workspace, first, "STATION_CHECK", JSON.stringify({ id: posId, ready: true }), randomUUID(),
  ]);
  const taskId = (await asUser(admin, "select public.event_hub_write($1,$2,$3,$4,$5) as result", [
    workspace, first, "TASK_SAVE", JSON.stringify({ title: "DEMO Briefing LO", owner: staff, station: posId }), randomUUID(),
  ])) as string;
  await asUser(staff, "select public.event_hub_write($1,$2,$3,$4,$5) as result", [
    workspace, first, "PROGRESS_PROPOSE", JSON.stringify({ task: taskId, progress: 50, note: "DEMO Siap separuh" }), randomUUID(),
  ]);

  const kadivExec = (await asUser(admin, "select public.workspace_executive_overview() as result", [])) as Array<{
    workspace_id: string;
    pending_finance_count: number;
    pending_progress_count: number;
    stations_total: number;
    stations_ready: number;
  }>;
  expect(kadivExec).toEqual([
    expect.objectContaining({
      workspace_id: workspace,
      pending_finance_count: 2,
      pending_progress_count: 1,
      stations_total: 1,
      stations_ready: 1,
    }),
  ]);

  // STAFF tidak melihat pending_finance_count (0), tetapi melihat pending_progress_count di sub-event penugasan
  const staffExec = (await asUser(staff, "select public.workspace_executive_overview() as result", [])) as Array<{
    workspace_id: string;
    pending_finance_count: number;
    pending_progress_count: number;
    stations_total: number;
    stations_ready: number;
  }>;
  expect(staffExec).toEqual([
    expect.objectContaining({
      workspace_id: workspace,
      pending_finance_count: 0,
      pending_progress_count: 1,
      stations_total: 1,
      stations_ready: 1,
    }),
  ]);
});
