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
  const kadiv = randomUUID();
  const kasubdiv = randomUUID();
  const expert = randomUUID();
  const staff = randomUUID();
  const outsider = randomUUID();
  try {
    await db.query("insert into public.workspaces (id, name) values ($1, 'DEMO Phases')", [workspace]);
    await db.query(
      "insert into public.event_sub_events (id, workspace_id, name) values ($1, $3, 'DEMO A'), ($2, $3, 'DEMO B')",
      [first, second, workspace],
    );
    for (const id of [admin, kadiv, kasubdiv, expert, staff, outsider]) {
      await db.query(
        "insert into auth.users (id, email, email_confirmed_at) values ($1, $2, now())",
        [id, `demo_${id}@student.its.ac.id`],
      );
    }
    await db.query(
      `insert into public.workspace_members (workspace_id, user_id, role, position, sub_event_id)
       values ($1, $2, 'ADMIN', 'PO', null), ($1, $3, 'ADMIN', 'KADIV', null), ($1, $4, 'MEMBER', 'KASUBDIV', null), ($1, $5, 'MEMBER', 'STAFF_AHLI', null), ($1, $6, 'MEMBER', 'STAFF', $7)`,
      [workspace, admin, kadiv, kasubdiv, expert, staff, first],
    );
    return { workspace, first, second, admin, kadiv, kasubdiv, expert, staff, outsider };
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
  const { workspace, first, second, admin, kasubdiv, expert, staff, outsider } = await setup();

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

  // Hanya PO/BPH/Kadiv/Wakadiv yang boleh menghapus catatan
  await expect(
    asUser(expert, "select public.ops_save($1, $2, $3) as result", [
      workspace,
      "FORDA",
      JSON.stringify({ action: "DELETE", id: fordaId }),
    ]),
  ).rejects.toThrow();
  await expect(
    asUser(kasubdiv, "select public.ops_save($1, $2, $3) as result", [
      workspace,
      "FORDA",
      JSON.stringify({ action: "DELETE", id: fordaId }),
    ]),
  ).rejects.toThrow();

  // Paket Estafet 2029 tersedia untuk Kasubdiv/Wakasubdiv ke atas, ditolak untuk Staff Ahli, Staff, dan outsider
  await expect(asUser(expert, "select public.handoff_snapshot($1) as result", [workspace])).rejects.toThrow();
  await expect(asUser(expert, "select public.finance_summary($1) as result", [workspace])).rejects.toThrow();
  await expect(asUser(staff, "select public.handoff_snapshot($1) as result", [workspace])).rejects.toThrow();
  await expect(asUser(outsider, "select public.ops_overview($1) as result", [workspace])).rejects.toThrow();

  const snapshot = (await asUser(kasubdiv, "select public.handoff_snapshot($1) as result", [workspace])) as {
    workspace: { name: string };
    ops: { forda: unknown[]; permits: unknown[]; sponsors: unknown[] };
  };
  expect(snapshot.workspace.name).toBe("DEMO Phases");
  expect(snapshot.ops.forda).toHaveLength(1);
  expect(snapshot.ops.permits).toHaveLength(2);
  expect(snapshot.ops.sponsors).toHaveLength(1);

  // PO dapat menghapus catatan Forda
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
  const { workspace, first, admin, kadiv, kasubdiv, expert, outsider } = await setup();
  const futureBphUserId = randomUUID();
  const futureBphEmail = `demo_future_bph_${futureBphUserId}@student.its.ac.id`;
  const futureKasubdivUserId = randomUUID();
  const futureKasubdivEmail = `demo_future_kasubdiv_${futureKasubdivUserId}@student.its.ac.id`;
  const futureStaffUserId = randomUUID();
  const futureStaffEmail = `demo_future_staff_${futureStaffUserId}@student.its.ac.id`;

  // Staff Ahli dan Kasubdiv tidak boleh mengunggah roster
  await expect(
    asUser(expert, "select public.workspace_invites_bulk_save($1, $2) as result", [
      workspace,
      JSON.stringify([{ email: futureStaffEmail, position: "STAFF", sub_event_id: first }]),
    ]),
  ).rejects.toThrow();
  await expect(
    asUser(kasubdiv, "select public.workspace_invites_bulk_save($1, $2) as result", [
      workspace,
      JSON.stringify([{ email: futureStaffEmail, position: "STAFF", sub_event_id: first }]),
    ]),
  ).rejects.toThrow();

  // PO mengimpor BPH, KASUBDIV, STAFF_AHLI (akun terverifikasi outsider), STAFF (antrean), dan 1 email ilegal
  const summary = (await asUser(admin, "select public.workspace_invites_bulk_save($1, $2) as result", [
    workspace,
    JSON.stringify([
      { email: `demo_${outsider}@student.its.ac.id`, position: "STAFF_AHLI", sub_event_id: null },
      { email: futureBphEmail, position: "BPH", sub_event_id: null },
      { email: futureKasubdivEmail, position: "KASUBDIV", sub_event_id: null },
      { email: futureStaffEmail, position: "STAFF", sub_event_id: first },
      { email: "demo_invalid@gmail.com", position: "KADIV", sub_event_id: null },
    ]),
  ])) as { activated: number; queued: number; skipped: number; rejected: unknown[] };

  expect(summary.activated).toBe(1);
  expect(summary.queued).toBe(3);
  expect(summary.skipped).toBe(0);
  expect(summary.rejected).toHaveLength(1);

  const pendingInvites = (await asUser(admin, "select public.workspace_invites_list($1) as result", [workspace])) as Array<{
    id: string; email: string; position: string; sub_event_id: string | null;
  }>;
  expect(pendingInvites).toHaveLength(3);
  expect(pendingInvites).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ email: futureBphEmail, position: "BPH", sub_event_id: null }),
      expect.objectContaining({ email: futureKasubdivEmail, position: "KASUBDIV", sub_event_id: null }),
      expect.objectContaining({ email: futureStaffEmail, position: "STAFF", sub_event_id: first }),
    ]),
  );

  // KADIV yang mencoba mengimpor baris BPH wajib ditolak bersih di array rejected dan tak boleh mencabut undangan BPH
  const blockedBphEmail = `demo_kadiv_blocked_bph_${randomUUID()}@student.its.ac.id`;
  const kadivImport = (await asUser(kadiv, "select public.workspace_invites_bulk_save($1, $2) as result", [
    workspace,
    JSON.stringify([{ email: blockedBphEmail, position: "BPH", sub_event_id: null }]),
  ])) as { activated: number; queued: number; skipped: number; rejected: Array<{ email: string; reason: string }> };
  expect(kadivImport.activated).toBe(0);
  expect(kadivImport.queued).toBe(0);
  expect(kadivImport.rejected).toEqual([
    expect.objectContaining({ email: blockedBphEmail, reason: expect.stringMatching(/wewenang/i) }),
  ]);

  const bphInvite = pendingInvites.find((inv) => inv.email === futureBphEmail)!;
  await expect(
    asUser(kadiv, "select public.workspace_invite_revoke($1, $2) as result", [workspace, bphInvite.id]),
  ).rejects.toThrow(/wewenang/i);

  // Saat akun baru selesai verifikasi OTP di auth.users, trigger otomatis mengaktifkan keanggotaannya
  const db = new Client({ connectionString, statement_timeout: 7000 });
  await db.connect();
  try {
    await db.query(
      "insert into auth.users (id, email, email_confirmed_at) values ($1, $2, now()), ($3, $4, now()), ($5, $6, now())",
      [futureBphUserId, futureBphEmail, futureKasubdivUserId, futureKasubdivEmail, futureStaffUserId, futureStaffEmail],
    );
  } finally {
    await db.end();
  }

  const claimedAgain = (await asUser(futureStaffUserId, "select public.workspace_claim_invites() as result", [])) as number;
  expect(claimedAgain).toBe(0);

  const afterClaimInvites = (await asUser(admin, "select public.workspace_invites_list($1) as result", [workspace])) as unknown[];
  expect(afterClaimInvites).toHaveLength(0);

  const roster = (await asUser(admin, "select public.workspace_roster($1) as result", [workspace])) as Array<{
    id: string; position: string; sub_event_id: string | null;
  }>;
  expect(roster).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ id: outsider, position: "STAFF_AHLI", sub_event_id: null }),
      expect.objectContaining({ id: futureBphUserId, position: "BPH", sub_event_id: null }),
      expect.objectContaining({ id: futureKasubdivUserId, position: "KASUBDIV", sub_event_id: null }),
      expect.objectContaining({ id: futureStaffUserId, position: "STAFF", sub_event_id: first }),
    ]),
  );

  // Uji pencabutan undangan tertunda oleh PO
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

test("Tautan kas sponsor (isolasi STAFF_AHLI & STAFF) dan ringkasan eksekutif lintas workspace", async () => {
  const { workspace, first, admin, kasubdiv, expert, staff } = await setup();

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

  // KASUBDIV dapat mengajukan TRANSACTION_SUBMIT; STAFF_AHLI ditolak
  const incomeTx = (await asUser(kasubdiv, "select public.finance_write($1, $2, $3, $4) as result", [
    workspace,
    "TRANSACTION_SUBMIT",
    JSON.stringify({ category: incomeCat, amount: "12500000", day: "2026-12-20", note: "DEMO Dana Sponsor Platinum" }),
    randomUUID(),
  ])) as string;
  const expenseTx = (await asUser(kasubdiv, "select public.finance_write($1, $2, $3, $4) as result", [
    workspace,
    "TRANSACTION_SUBMIT",
    JSON.stringify({ category: expenseCat, amount: "500000", day: "2026-12-21", note: "DEMO Belanja Spanduk" }),
    randomUUID(),
  ])) as string;
  await expect(
    asUser(expert, "select public.finance_write($1, $2, $3, $4) as result", [
      workspace,
      "TRANSACTION_SUBMIT",
      JSON.stringify({ category: incomeCat, amount: "100000", day: "2026-12-21", note: "DEMO Ditolak SA" }),
      randomUUID(),
    ]),
  ).rejects.toThrow();

  // Transaksi EXPENSE tidak boleh ditautkan ke deliverables sponsor; STAFF_AHLI juga ditolak menautkan transaction_id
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
  await expect(
    asUser(expert, "select public.ops_save($1, $2, $3) as result", [
      workspace,
      "SPONSOR",
      JSON.stringify({
        action: "SAVE",
        sponsor_name: "DEMO Sponsor SA Link",
        obligation: "Logo backdrop",
        pic_name: "DEMO PIC",
        transaction_id: incomeTx,
      }),
    ]),
  ).rejects.toThrow();

  // KASUBDIV dapat menautkan transaksi INCOME valid dan membaca nominal kas sponsor
  const sponsorId = (await asUser(kasubdiv, "select public.ops_save($1, $2, $3) as result", [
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

  const kasubdivOps = (await asUser(kasubdiv, "select public.ops_overview($1) as result", [workspace])) as {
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
  expect(kasubdivOps.sponsor_incomes.some((item) => item.id === incomeTx)).toBe(true);
  expect(kasubdivOps.sponsors[0]).toMatchObject({
    id: sponsorId,
    has_linked_transaction: true,
    transaction_id: incomeTx,
    transaction_note: "DEMO Dana Sponsor Platinum",
    transaction_amount: "12500000",
    transaction_status: "PENDING",
  });

  // STAFF_AHLI dan STAFF tetap melihat deliverable terhubung, tetapi nominal & daftar kas sponsor disembunyikan
  for (const blockedUser of [expert, staff]) {
    const blockedOps = (await asUser(blockedUser, "select public.ops_overview($1) as result", [workspace])) as {
      sponsors: Array<{
        has_linked_transaction: boolean;
        transaction_id: string | null;
        transaction_note: string | null;
        transaction_amount: string | null;
      }>;
      sponsor_incomes: unknown[];
    };
    expect(blockedOps.sponsor_incomes).toEqual([]);
    expect(blockedOps.sponsors[0]).toMatchObject({
      has_linked_transaction: true,
      transaction_id: null,
      transaction_note: null,
      transaction_amount: null,
    });
  }

  // Uji workspace_executive_overview: agregasi pending kas, saldo, pending progres, dan kesiapan pos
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

  type ExecRow = {
    workspace_id: string;
    can_access_finance: boolean;
    balance: string | null;
    pending_finance_count: number;
    pending_progress_count: number;
    stations_total: number;
    stations_ready: number;
  };

  for (const financeUser of [admin, kasubdiv]) {
    const exec = (await asUser(financeUser, "select public.workspace_executive_overview() as result", [])) as ExecRow[];
    expect(exec).toEqual([
      expect.objectContaining({
        workspace_id: workspace,
        can_access_finance: true,
        balance: "0",
        pending_finance_count: 2,
        pending_progress_count: 1,
        stations_total: 1,
        stations_ready: 1,
      }),
    ]);
  }

  // STAFF_AHLI dan STAFF menerima balance: null, can_access_finance: false, pending_finance_count: 0
  for (const noFinanceUser of [expert, staff]) {
    const exec = (await asUser(noFinanceUser, "select public.workspace_executive_overview() as result", [])) as ExecRow[];
    expect(exec).toEqual([
      expect.objectContaining({
        workspace_id: workspace,
        can_access_finance: false,
        balance: null,
        pending_finance_count: 0,
        pending_progress_count: 1,
        stations_total: 1,
        stations_ready: 1,
      }),
    ]);
  }
});

test("Pengumuman Pusat Global: hanya PO/BPH yang dapat menerbitkan, terbaca & terkonfirmasi hingga Staff Sub-Divisi", async () => {
  const db = new Client({ connectionString, statement_timeout: 7000 });
  await db.connect();

  const execWs = randomUUID();
  const divWs = randomUUID();
  const subDivWs = randomUUID();
  const subDivEvent = randomUUID();
  const po = randomUUID();
  const kadiv = randomUUID();
  const staffAhli = randomUUID();
  const subDivStaff = randomUUID();

  try {
    await db.query(
      "insert into public.workspaces (id, name, kind, unit_type, parent_workspace_id) values ($1, 'DEMO Org Global', 'ORGANISASI', 'EXECUTIVE', null)",
      [execWs],
    );
    await db.query(
      "insert into public.workspaces (id, name, kind, unit_type, parent_workspace_id) values ($1, 'DEMO Divisi Operasional', 'ORGANISASI', 'DIVISION', $2)",
      [divWs, execWs],
    );
    await db.query(
      "insert into public.workspaces (id, name, kind, unit_type, parent_workspace_id) values ($1, 'DEMO Sub-Divisi Registrasi', 'ORGANISASI', 'SUB_DIVISION', $2)",
      [subDivWs, divWs],
    );
    await db.query(
      "insert into public.event_sub_events (id, workspace_id, name) values ($1, $2, 'DEMO Sesi Registrasi')",
      [subDivEvent, subDivWs],
    );
    for (const id of [po, kadiv, staffAhli, subDivStaff]) {
      await db.query(
        "insert into auth.users (id, email, email_confirmed_at) values ($1, $2, now())",
        [id, `demo_global_${id}@student.its.ac.id`],
      );
    }
    await db.query(
      `insert into public.workspace_members (workspace_id, user_id, role, position, sub_event_id)
       values
         ($1, $4, 'ADMIN', 'PO', null),
         ($2, $5, 'ADMIN', 'KADIV', null),
         ($2, $6, 'MEMBER', 'STAFF_AHLI', null),
         ($3, $7, 'MEMBER', 'STAFF', $8)`,
      [execWs, divWs, subDivWs, po, kadiv, staffAhli, subDivStaff, subDivEvent],
    );
  } finally {
    await db.end();
  }

  // 1. PO menerbitkan pengumuman global pada workspace EXECUTIVE
  const globalItemId = (await asUser(po, "select public.feed_create($1, $2, $3) as result", [
    execWs,
    JSON.stringify({
      kind: "ANNOUNCEMENT",
      title: "DEMO Pengumuman Pusat PO",
      body: "Seluruh panitia wajib melakukan briefing akbar pukul 07.00 WIB.",
      is_global: true,
    }),
    randomUUID(),
  ])) as string;
  expect(globalItemId).toBeTruthy();

  // 2. Non-PO/BPH (Kadiv & Staff Ahli di Divisi) WAJIB ditolak (42501) saat mencoba mengirim is_global: true
  await expect(
    asUser(kadiv, "select public.feed_create($1, $2, $3) as result", [
      divWs,
      JSON.stringify({
        kind: "ANNOUNCEMENT",
        title: "DEMO Ilegal Global Kadiv",
        body: "Tidak boleh diterbitkan Kadiv.",
        is_global: true,
      }),
      randomUUID(),
    ]),
  ).rejects.toMatchObject({ code: "42501" });

  await expect(
    asUser(staffAhli, "select public.feed_create($1, $2, $3) as result", [
      divWs,
      JSON.stringify({
        kind: "ANNOUNCEMENT",
        title: "DEMO Ilegal Global Staff Ahli",
        body: "Tidak boleh diterbitkan Staff Ahli.",
        is_global: true,
      }),
      randomUUID(),
    ]),
  ).rejects.toMatchObject({ code: "42501" });

  // 3. STAFF biasa di SUB_DIVISION tidak punya akses ke workspace EXECUTIVE, tetapi dapat melihat pengumuman global
  //    melalui feed_global_list() maupun feed_list(subDivWs), dan berhasil konfirmasi via feed_acknowledge_global()
  const execCtxForStaff = await asUser(subDivStaff, "select public.workspace_context($1) as result", [execWs]);
  expect(execCtxForStaff).toBeNull();

  const globalFeed = (await asUser(subDivStaff, "select public.feed_global_list(30) as result", [])) as {
    can_post_global: boolean;
    items: Array<{ id: string; is_global: boolean; title: string }>;
  };
  expect(globalFeed.can_post_global).toBe(false);
  expect(globalFeed.items).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        id: globalItemId,
        is_global: true,
        title: "DEMO Pengumuman Pusat PO",
      }),
    ]),
  );

  const subDivFeed = (await asUser(subDivStaff, "select public.feed_list($1, null, 30) as result", [subDivWs])) as Array<{
    id: string;
    is_global: boolean;
    title: string;
  }>;
  expect(subDivFeed).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        id: globalItemId,
        is_global: true,
        title: "DEMO Pengumuman Pusat PO",
      }),
    ]),
  );

  const ackResult = (await asUser(subDivStaff, "select public.feed_acknowledge_global($1, $2) as result", [
    globalItemId,
    "Pos Registrasi",
  ])) as { feed_item_id: string; user_id: string; pos_label: string | null };
  expect(ackResult).toMatchObject({
    feed_item_id: globalItemId,
    user_id: subDivStaff,
    pos_label: "Pos Registrasi",
  });

  const globalFeedAfterAck = (await asUser(subDivStaff, "select public.feed_global_list(30) as result", [])) as {
    items: Array<{
      id: string;
      acknowledgements: Array<{ user_id: string; pos_label: string | null }>;
    }>;
  };
  const ackedItem = globalFeedAfterAck.items.find((item) => item.id === globalItemId);
  expect(ackedItem?.acknowledgements).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        user_id: subDivStaff,
        pos_label: "Pos Registrasi",
      }),
    ]),
  );
});

test("Request Lintas Divisi: isolasi approval eksklusif ke pimpinan divisi tujuan (PO & divisi lain ditolak 42501)", async () => {
  const db = new Client({ connectionString, statement_timeout: 7000 });
  await db.connect();

  const execWs = randomUUID();
  const divKreatif = randomUUID();
  const divAcara = randomUUID();
  const subEventAcara = randomUUID();
  const po = randomUUID();
  const kadivKreatif = randomUUID();
  const kadivAcara = randomUUID();
  const staffAcara = randomUUID();

  try {
    await db.query(
      "insert into public.workspaces (id, name, kind, unit_type, parent_workspace_id) values ($1, 'DEMO Org Request', 'ORGANISASI', 'EXECUTIVE', null)",
      [execWs],
    );
    await db.query(
      `insert into public.workspaces (id, name, kind, unit_type, parent_workspace_id)
       values
         ($1, 'DEMO Divisi Kreatif', 'ORGANISASI', 'DIVISION', $3),
         ($2, 'DEMO Divisi Acara', 'ORGANISASI', 'DIVISION', $3)`,
      [divKreatif, divAcara, execWs],
    );
    await db.query(
      "insert into public.event_sub_events (id, workspace_id, name) values ($1, $2, 'DEMO Open Campus')",
      [subEventAcara, divAcara],
    );
    for (const id of [po, kadivKreatif, kadivAcara, staffAcara]) {
      await db.query(
        "insert into auth.users (id, email, email_confirmed_at) values ($1, $2, now())",
        [id, `demo_req_${id}@student.its.ac.id`],
      );
    }
    await db.query(
      `insert into public.workspace_members (workspace_id, user_id, role, position, sub_event_id)
       values
         ($1, $4, 'ADMIN', 'PO', null),
         ($2, $5, 'ADMIN', 'KADIV', null),
         ($3, $6, 'ADMIN', 'KADIV', null),
         ($3, $7, 'MEMBER', 'STAFF', $8)`,
      [execWs, divKreatif, divAcara, po, kadivKreatif, kadivAcara, staffAcara, subEventAcara],
    );
  } finally {
    await db.end();
  }

  // 1. PO membuat request desain poster ke Divisi Kreatif
  const poReqId = (await asUser(po, "select public.service_request_create($1) as result", [
    JSON.stringify({
      target_workspace_id: divKreatif,
      source_workspace_id: execWs,
      category: "DESAIN",
      priority: "HIGH",
      title: "DEMO Poster & Logo Safari Faculty",
      description: "Mohon siapkan poster 4:5 dan variasi logo monokrom untuk Safari Faculty.",
      due_date: "2027-01-20",
      brief_url: "https://drive.google.com/drive/folders/1DemoBriefSafari01",
    }),
  ])) as string;
  expect(poReqId).toBeTruthy();

  // 2. PO mencoba APPROVE request yang ditujukan ke Divisi Kreatif -> WAJIB DITOLAK (42501)
  await expect(
    asUser(po, "select public.service_request_transition($1, $2, $3, $4) as result", [
      poReqId,
      "APPROVE",
      "PO mencoba menyetujui langsung",
      null,
    ]),
  ).rejects.toMatchObject({ code: "42501" });

  // Pastikan daftar pantauan PO menandai is_executive=true namun can_approve=false untuk request ke Kreatif
  const poList = (await asUser(po, "select public.service_requests_list('all', null, null) as result", [])) as {
    is_executive: boolean;
    requests: Array<{ id: string; can_approve: boolean; can_cancel: boolean }>;
  };
  expect(poList.is_executive).toBe(true);
  expect(poList.requests.find((r) => r.id === poReqId)).toMatchObject({
    id: poReqId,
    can_approve: false,
    can_cancel: true,
  });

  // 3. Kadiv dari divisi lain (Divisi Acara) mencoba APPROVE -> WAJIB DITOLAK (42501)
  await expect(
    asUser(kadivAcara, "select public.service_request_transition($1, $2, $3, $4) as result", [
      poReqId,
      "APPROVE",
      "Kadiv divisi lain mencoba approve",
      null,
    ]),
  ).rejects.toMatchObject({ code: "42501" });

  // 4. Kadiv Kreatif berhasil APPROVE -> START -> COMPLETE dengan tautan Canva valid
  const approvedStatus = (await asUser(kadivKreatif, "select public.service_request_transition($1, $2, $3, $4) as result", [
    poReqId,
    "APPROVE",
    "Siap dijadwalkan sprint desain minggu ini.",
    null,
  ])) as string;
  expect(approvedStatus).toBe("APPROVED");

  const startedStatus = (await asUser(kadivKreatif, "select public.service_request_transition($1, $2, $3, $4) as result", [
    poReqId,
    "START",
    "Mulai pengerjaan layout poster.",
    null,
  ])) as string;
  expect(startedStatus).toBe("IN_PROGRESS");

  const canvaUrl = "https://www.canva.com/design/DAGDemoSafariPoster/view";
  const completedStatus = (await asUser(kadivKreatif, "select public.service_request_transition($1, $2, $3, $4) as result", [
    poReqId,
    "COMPLETE",
    "Final poster dan logo sudah siap di Canva.",
    canvaUrl,
  ])) as string;
  expect(completedStatus).toBe("COMPLETED");

  const kreatifInbox = (await asUser(kadivKreatif, "select public.service_requests_list('inbox', null, $1) as result", [
    divKreatif,
  ])) as {
    requests: Array<{
      id: string;
      status: string;
      deliverable_url: string | null;
      events: Array<{ event_type: string }>;
    }>;
  };
  const finishedReq = kreatifInbox.requests.find((r) => r.id === poReqId);
  expect(finishedReq).toMatchObject({
    id: poReqId,
    status: "COMPLETED",
    deliverable_url: canvaUrl,
  });
  expect(finishedReq?.events.map((ev) => ev.event_type)).toEqual([
    "CREATED",
    "APPROVED",
    "STARTED",
    "COMPLETED",
  ]);

  // 5. Staff Acara membuat request ke Divisi Kreatif dan berhasil CANCEL saat masih PENDING;
  //    namun ditolak (42501) saat mencoba APPROVE request milik orang lain
  const otherPendingReqId = (await asUser(kadivAcara, "select public.service_request_create($1) as result", [
    JSON.stringify({
      target_workspace_id: divKreatif,
      source_workspace_id: divAcara,
      category: "PUBLIKASI",
      priority: "NORMAL",
      title: "DEMO Feed Pengumuman Rundown",
      description: "Butuh template slide Instagram untuk pengumuman rundown utama.",
    }),
  ])) as string;

  await expect(
    asUser(staffAcara, "select public.service_request_transition($1, $2, $3, $4) as result", [
      otherPendingReqId,
      "APPROVE",
      "Staff mencoba approve request orang lain",
      null,
    ]),
  ).rejects.toMatchObject({ code: "42501" });

  const staffReqId = (await asUser(staffAcara, "select public.service_request_create($1) as result", [
    JSON.stringify({
      target_workspace_id: divKreatif,
      source_workspace_id: divAcara,
      category: "DESAIN",
      priority: "LOW",
      title: "DEMO Signage Meja Registrasi",
      description: "Mohon bantu desain papan nama meja registrasi ukuran A4.",
    }),
  ])) as string;
  expect(staffReqId).toBeTruthy();

  const cancelledStatus = (await asUser(staffAcara, "select public.service_request_transition($1, $2, $3, $4) as result", [
    staffReqId,
    "CANCEL",
    "Digabung ke request paket utama.",
    null,
  ])) as string;
  expect(cancelledStatus).toBe("CANCELLED");
});

test("Request SOP Checklist & Batas Revisi: menyimpan checklist SOP dan menolak putaran revisi ke-3 saat batas maksimal 2x tercapai", async () => {
  const db = new Client({ connectionString, statement_timeout: 7000 });
  await db.connect();

  const execWs = randomUUID();
  const divKreatif = randomUUID();
  const divAcara = randomUUID();
  const subEventAcara = randomUUID();
  const po = randomUUID();
  const kadivKreatif = randomUUID();
  const staffAcara = randomUUID();

  try {
    await db.query(
      "insert into public.workspaces (id, name, kind, unit_type, parent_workspace_id) values ($1, 'DEMO Org SOP', 'ORGANISASI', 'EXECUTIVE', null)",
      [execWs],
    );
    await db.query(
      `insert into public.workspaces (id, name, kind, unit_type, parent_workspace_id)
       values
         ($1, 'DEMO Divisi Kreatif SOP', 'ORGANISASI', 'DIVISION', $3),
         ($2, 'DEMO Divisi Acara SOP', 'ORGANISASI', 'DIVISION', $3)`,
      [divKreatif, divAcara, execWs],
    );
    await db.query(
      "insert into public.event_sub_events (id, workspace_id, name) values ($1, $2, 'DEMO Safari Faculty')",
      [subEventAcara, divAcara],
    );
    for (const id of [po, kadivKreatif, staffAcara]) {
      await db.query(
        "insert into auth.users (id, email, email_confirmed_at) values ($1, $2, now())",
        [id, `demo_sop_${id}@student.its.ac.id`],
      );
    }
    await db.query(
      `insert into public.workspace_members (workspace_id, user_id, role, position, sub_event_id)
       values
         ($1, $4, 'ADMIN', 'PO', null),
         ($2, $5, 'ADMIN', 'KADIV', null),
         ($3, $6, 'MEMBER', 'STAFF', $7)`,
      [execWs, divKreatif, divAcara, po, kadivKreatif, staffAcara, subEventAcara],
    );
  } finally {
    await db.end();
  }

  const checklist = [
    { key: "size_ratio", label: "Ukuran 4:5 Feed & 9:16 Story", checked: true, required: true },
    { key: "copy_final", label: "Copywriting final bebas typo", checked: true, required: true },
  ];

  const reqId = (await asUser(staffAcara, "select public.service_request_create($1) as result", [
    JSON.stringify({
      target_workspace_id: divKreatif,
      source_workspace_id: divAcara,
      category: "DESAIN",
      priority: "HIGH",
      title: "DEMO Poster SOP Batas Revisi",
      description: "Butuh desain poster utama sesuai checklist SOP Kreatif.",
      due_date: "2027-01-25",
      sop_checklist: checklist,
      max_revisions: 2,
    }),
  ])) as string;
  expect(reqId).toBeTruthy();

  // Kadiv Kreatif approve -> start
  expect(
    await asUser(kadivKreatif, "select public.service_request_transition($1, $2, $3, $4) as result", [
      reqId,
      "APPROVE",
      "Checklist SOP lengkap, siap masuk sprint.",
      null,
    ]),
  ).toBe("APPROVED");

  expect(
    await asUser(kadivKreatif, "select public.service_request_transition($1, $2, $3, $4) as result", [
      reqId,
      "START",
      "Draf desain pertama dikerjakan.",
      null,
    ]),
  ).toBe("IN_PROGRESS");

  // Putaran revisi #1 -> RESUBMIT
  expect(
    await asUser(staffAcara, "select public.service_request_transition($1, $2, $3, $4) as result", [
      reqId,
      "REQUEST_REVISION",
      "Revisi #1: perbesar logo ITS di pojok kanan atas.",
      null,
    ]),
  ).toBe("REVISION_REQUESTED");

  expect(
    await asUser(kadivKreatif, "select public.service_request_transition($1, $2, $3, $4) as result", [
      reqId,
      "RESUBMIT",
      "Logo ITS sudah diperbesar pada draf v2.",
      "https://www.canva.com/design/DAGDemoSopV2/view",
    ]),
  ).toBe("IN_PROGRESS");

  // Putaran revisi #2 -> RESUBMIT
  expect(
    await asUser(staffAcara, "select public.service_request_transition($1, $2, $3, $4) as result", [
      reqId,
      "REQUEST_REVISION",
      "Revisi #2: perbaiki typo tanggal pelaksanaan.",
      null,
    ]),
  ).toBe("REVISION_REQUESTED");

  expect(
    await asUser(kadivKreatif, "select public.service_request_transition($1, $2, $3, $4) as result", [
      reqId,
      "RESUBMIT",
      "Typo tanggal sudah diperbaiki pada draf v3.",
      "https://www.canva.com/design/DAGDemoSopV3/view",
    ]),
  ).toBe("IN_PROGRESS");

  // Percobaan putaran revisi #3 WAJIB DITOLAK karena batas maksimal 2x sudah tercapai
  await expect(
    asUser(staffAcara, "select public.service_request_transition($1, $2, $3, $4) as result", [
      reqId,
      "REQUEST_REVISION",
      "Revisi #3: ingin ganti warna latar total.",
      null,
    ]),
  ).rejects.toThrow(/batas maksimal putaran revisi/i);

  const list = (await asUser(staffAcara, "select public.service_requests_list('mine', null, null) as result", [])) as {
    requests: Array<{
      id: string;
      revision_count: number;
      max_revisions: number;
      can_request_revision: boolean;
      sop_checklist: Array<{ key: string; checked: boolean }>;
    }>;
  };
  const updatedReq = list.requests.find((r) => r.id === reqId);
  expect(updatedReq).toMatchObject({
    id: reqId,
    revision_count: 2,
    max_revisions: 2,
    can_request_revision: false,
  });
  expect(updatedReq?.sop_checklist).toHaveLength(2);
});

test("Absensi Rapat QR/6-Digit & Notulensi: check-in Staff sukses, mutasi notulensi Staff ditolak 42501, PO menutup presensi dan menolak check-in susulan", async () => {
  const { workspace, admin, kadiv, expert, staff } = await setup();

  // Kadiv membuat sesi rapat baru dan mendapatkan kode presensi 6 karakter
  const created = (await asUser(kadiv, "select public.meeting_create($1) as result", [
    JSON.stringify({
      workspace_id: workspace,
      title: "DEMO Rapat Koordinasi Mingguan",
      agenda: "Sinkronisasi rundown dan kebutuhan logistik pos.",
      location: "Ruang Rapat SCC Lt. 2",
      starts_at: "2027-01-12T19:00",
    }),
  ])) as { id: string; checkin_code: string };

  expect(created.id).toBeTruthy();
  expect(created.checkin_code).toMatch(/^[A-Z0-9]{6}$/);

  // Staff biasa berhasil check-in dengan kode 6 karakter
  const checkinResult = (await asUser(staff, "select public.meeting_checkin($1, $2) as result", [
    created.checkin_code,
    "Hadir tepat waktu dari sub-event A",
  ])) as { meeting_id: string; title: string; checked_in_at: string };

  expect(checkinResult.meeting_id).toBe(created.id);
  expect(checkinResult.title).toBe("DEMO Rapat Koordinasi Mingguan");
  expect(checkinResult.checked_in_at).toBeTruthy();

  // Daftar rapat bagi Staff menandai checked_in_by_me=true dan menyembunyikan checkin_code
  const staffMeetings = (await asUser(staff, "select public.meetings_list(20) as result", [])) as {
    meetings: Array<{
      id: string;
      checkin_code: string | null;
      can_manage: boolean;
      checked_in_by_me: boolean;
      attendance_count: number;
    }>;
  };
  expect(staffMeetings.meetings.find((m) => m.id === created.id)).toMatchObject({
    id: created.id,
    checkin_code: null,
    can_manage: false,
    checked_in_by_me: true,
    attendance_count: 2,
  });

  // Staff biasa WAJIB ditolak (42501) saat mencoba mengubah notulensi atau menutup presensi
  await expect(
    asUser(staff, "select public.meeting_update($1, $2) as result", [
      created.id,
      JSON.stringify({ minutes_md: "DEMO Ubah ilegal oleh Staff" }),
    ]),
  ).rejects.toMatchObject({ code: "42501" });

  // PO berhasil memperbarui notulensi & action items serta menutup presensi (checkin_open: false)
  const updatedId = (await asUser(admin, "select public.meeting_update($1, $2) as result", [
    created.id,
    JSON.stringify({
      minutes_md: "## Keputusan Rapat\n- Rundown dikunci H-7.\n- Kestari meneruskan surat HMTC.",
      action_items: [
        { id: "act-1", text: "Kirim surat peminjaman gedung ke Dirmawa", owner: "Kestari", done: true },
        { id: "act-2", text: "Finalisasi denah pos registrasi", owner: "Perkap", done: false },
      ],
      checkin_open: false,
    }),
  ])) as string;
  expect(updatedId).toBe(created.id);

  // Check-in setelah sesi presensi ditutup WAJIB DITOLAK
  await expect(
    asUser(expert, "select public.meeting_checkin($1, $2) as result", [
      created.checkin_code,
      "Terlambat mencoba presensi",
    ]),
  ).rejects.toThrow(/sudah ditutup/i);
});

test("Command Timeline & Laporan Kinerja: agregasi radar beban lintas divisi dan isolasi blok Keuangan bagi Staff", async () => {
  const db = new Client({ connectionString, statement_timeout: 7000 });
  await db.connect();

  const execWs = randomUUID();
  const divWs = randomUUID();
  const subEventDiv = randomUUID();
  const po = randomUUID();
  const bph = randomUUID();
  const staff = randomUUID();

  try {
    await db.query(
      "insert into public.workspaces (id, name, kind, unit_type, parent_workspace_id) values ($1, 'DEMO Org Report', 'ORGANISASI', 'EXECUTIVE', null)",
      [execWs],
    );
    await db.query(
      "insert into public.workspaces (id, name, kind, unit_type, parent_workspace_id) values ($1, 'DEMO Divisi Ops Report', 'ORGANISASI', 'DIVISION', $2)",
      [divWs, execWs],
    );
    await db.query(
      "insert into public.event_sub_events (id, workspace_id, name, event_date) values ($1, $2, 'DEMO Expo Kampus', '2027-01-15')",
      [subEventDiv, divWs],
    );
    for (const id of [po, bph, staff]) {
      await db.query(
        "insert into auth.users (id, email, email_confirmed_at) values ($1, $2, now())",
        [id, `demo_rpt_${id}@student.its.ac.id`],
      );
    }
    await db.query(
      `insert into public.workspace_members (workspace_id, user_id, role, position, sub_event_id)
       values
         ($1, $3, 'ADMIN', 'PO', null),
         ($1, $4, 'ADMIN', 'BPH', null),
         ($2, $5, 'MEMBER', 'STAFF', $6)`,
      [execWs, divWs, po, bph, staff, subEventDiv],
    );
  } finally {
    await db.end();
  }

  // Seed data operasional & keuangan nyata untuk diuji oleh org_command_timeline dan org_performance_report
  await asUser(po, "select public.ops_save($1, 'FORDA', $2) as result", [
    divWs,
    JSON.stringify({
      action: "SAVE",
      region_name: "DEMO Forda Surabaya",
      province_code: "JATIM",
      coordinator: "DEMO Bima",
      school_permit_status: "APPROVED",
      target_participants: 200,
      confirmed_participants: 150,
      subsidy_status: "DISBURSED",
    }),
  ]);
  await asUser(po, "select public.ops_save($1, 'PERMIT', $2) as result", [
    divWs,
    JSON.stringify({
      action: "SAVE",
      sub_event_id: subEventDiv,
      unit_name: "DEMO HMTC ITS",
      title: "DEMO Izin Auditorium",
      pic_name: "DEMO Nadia",
      stage: "DIRMAWA",
      target_date: "2027-01-16",
    }),
  ]);
  await asUser(po, "select public.ops_save($1, 'SPONSOR', $2) as result", [
    divWs,
    JSON.stringify({
      action: "SAVE",
      sponsor_name: "DEMO PT Mitra Utama",
      obligation: "Logo panggung & mention MC",
      pic_name: "DEMO Rara",
      due_date: "2027-01-17",
      status: "PROSES",
    }),
  ]);
  await asUser(po, "select public.service_request_create($1) as result", [
    JSON.stringify({
      target_workspace_id: divWs,
      source_workspace_id: execWs,
      category: "LOGISTIK",
      priority: "HIGH",
      title: "DEMO Tenda & Sound System",
      description: "Siapkan tenda registrasi dan sound system lapangan.",
      due_date: "2027-01-18",
    }),
  ]);
  await asUser(po, "select public.meeting_create($1) as result", [
    JSON.stringify({
      workspace_id: execWs,
      title: "DEMO Rapat Pleno Laporan",
      starts_at: "2027-01-10T19:00",
    }),
  ]);

  const incomeCat = (await asUser(po, "select public.finance_write($1, $2, $3, $4) as result", [
    execWs,
    "CATEGORY_CREATE",
    JSON.stringify({ name: "DEMO Pemasukan Sponsor", kind: "INCOME" }),
    randomUUID(),
  ])) as string;
  const expenseCat = (await asUser(po, "select public.finance_write($1, $2, $3, $4) as result", [
    execWs,
    "CATEGORY_CREATE",
    JSON.stringify({ name: "DEMO Belanja Produksi", kind: "EXPENSE" }),
    randomUUID(),
  ])) as string;
  const incomeTx = (await asUser(po, "select public.finance_write($1, $2, $3, $4) as result", [
    execWs,
    "TRANSACTION_SUBMIT",
    JSON.stringify({ category: incomeCat, amount: "10000000", day: "2026-12-22", note: "DEMO Sponsor Masuk" }),
    randomUUID(),
  ])) as string;
  await asUser(bph, "select public.finance_write($1, $2, $3, $4) as result", [
    execWs,
    "APPROVE",
    JSON.stringify({ id: incomeTx }),
    randomUUID(),
  ]);
  await asUser(po, "select public.finance_write($1, $2, $3, $4) as result", [
    execWs,
    "BUDGET_CREATE",
    JSON.stringify({
      name: "DEMO RAB Produksi",
      category: expenseCat,
      start: "2026-12-01",
      end: "2027-02-01",
      amount: "5000000",
    }),
    randomUUID(),
  ]);

  // 1. Verifikasi org_command_timeline() untuk PO
  const timeline = (await asUser(po, "select public.org_command_timeline() as result", [])) as {
    is_executive: boolean;
    units_workload: Array<{ id: string; pending_requests: number; pending_permits: number; pending_sponsors: number; load_score: number }>;
    timeline_items: Array<{ kind: string; target_date: string }>;
    forda_regions: Array<{ region_name: string; province_code: string | null }>;
  };
  expect(timeline.is_executive).toBe(true);
  expect(timeline.units_workload.find((u) => u.id === divWs)).toMatchObject({
    id: divWs,
    pending_requests: 1,
    pending_permits: 1,
    pending_sponsors: 1,
  });
  expect(timeline.timeline_items.map((item) => item.kind)).toEqual(
    expect.arrayContaining(["EVENT", "PERMIT", "SPONSOR", "REQUEST"]),
  );
  expect(timeline.forda_regions).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ region_name: "DEMO Forda Surabaya", province_code: "JATIM" }),
    ]),
  );

  // 2. PO menerima org_performance_report() lengkap dengan can_see_finance: true dan blok finance terisi
  const poReport = (await asUser(po, "select public.org_performance_report() as result", [])) as {
    can_see_finance: boolean;
    finance: {
      total_income: string;
      total_balance: string;
      budgets_total_amount: string;
    } | null;
    requests: { total: number };
    meetings: { total_meetings: number };
    forda: { total_regions: number; permitted_regions: number };
    permits: { total: number };
    sponsors: { total: number };
  };
  expect(poReport.can_see_finance).toBe(true);
  expect(poReport.finance).not.toBeNull();
  expect(poReport.finance).toMatchObject({
    total_income: "10000000",
    total_balance: "10000000",
    budgets_total_amount: "5000000",
  });
  expect(poReport.requests.total).toBeGreaterThanOrEqual(1);
  expect(poReport.meetings.total_meetings).toBeGreaterThanOrEqual(1);
  expect(poReport.forda).toMatchObject({ total_regions: 1, permitted_regions: 1 });
  expect(poReport.permits.total).toBe(1);
  expect(poReport.sponsors.total).toBe(1);

  // 3. Staff WAJIB menerima can_see_finance: false dan finance: null (isolasi total data kas)
  const staffReport = (await asUser(staff, "select public.org_performance_report() as result", [])) as {
    can_see_finance: boolean;
    finance: unknown;
    events: { total_sub_events: number };
    forda: { total_regions: number };
  };
  expect(staffReport.can_see_finance).toBe(false);
  expect(staffReport.finance).toBeNull();
  expect(staffReport.events.total_sub_events).toBe(1);
  expect(staffReport.forda.total_regions).toBe(1);
});

test("Notulensi Oprec Staff & Penilaian Kinerja Staff: blokir total Staff biasa, batasi keputusan & evaluasi ke Kasubdiv+, dan hitung shortlist Farewell Party", async () => {
  const db = new Client({ connectionString, statement_timeout: 7000 });
  await db.connect();

  const execWs = randomUUID();
  const divWs = randomUUID();
  const subDivWs = randomUUID();
  const subEvent = randomUUID();
  const po = randomUUID();
  const kasubdiv = randomUUID();
  const staffAhli = randomUUID();
  const staff = randomUUID();

  try {
    await db.query(
      "insert into public.workspaces (id, name, kind, unit_type, parent_workspace_id) values ($1, 'DEMO Org Oprec', 'ORGANISASI', 'EXECUTIVE', null)",
      [execWs],
    );
    await db.query(
      "insert into public.workspaces (id, name, kind, unit_type, parent_workspace_id) values ($1, 'DEMO Divisi Acara Oprec', 'ORGANISASI', 'DIVISION', $2)",
      [divWs, execWs],
    );
    await db.query(
      "insert into public.workspaces (id, name, kind, unit_type, parent_workspace_id) values ($1, 'DEMO Sub-Divisi LO Oprec', 'ORGANISASI', 'SUB_DIVISION', $2)",
      [subDivWs, divWs],
    );
    await db.query(
      "insert into public.event_sub_events (id, workspace_id, name, event_date) values ($1, $2, 'DEMO Welcome Day LO', '2027-01-15')",
      [subEvent, subDivWs],
    );
    for (const id of [po, kasubdiv, staffAhli, staff]) {
      await db.query(
        "insert into auth.users (id, email, email_confirmed_at) values ($1, $2, now())",
        [id, `demo_oprec_${id}@student.its.ac.id`],
      );
    }
    await db.query(
      `insert into public.workspace_members (workspace_id, user_id, role, position, sub_event_id)
       values
         ($1, $3, 'ADMIN', 'PO', null),
         ($2, $4, 'MEMBER', 'KASUBDIV', null),
         ($2, $5, 'MEMBER', 'STAFF_AHLI', null),
         ($2, $6, 'MEMBER', 'STAFF', $7)`,
      [execWs, subDivWs, po, kasubdiv, staffAhli, staff, subEvent],
    );
  } finally {
    await db.end();
  }

  // Catat 1 kehadiran rapat QR untuk STAFF agar meeting_checkins_count >= 1
  const createdMeeting = (await asUser(kasubdiv, "select public.meeting_create($1) as result", [
    JSON.stringify({
      workspace_id: subDivWs,
      title: "DEMO Rapat Pra-Event Sub-Divisi LO",
      agenda: "Persiapan alur briefing LO dan penilaian kinerja.",
      location: "Ruang Rapat SCC Lt. 3",
      starts_at: "2027-01-12T19:00",
    }),
  ])) as { id: string; checkin_code: string };
  expect(createdMeeting.checkin_code).toMatch(/^[A-Z0-9]{6}$/);

  const staffCheckin = (await asUser(staff, "select public.meeting_checkin($1, $2) as result", [
    createdMeeting.checkin_code,
    "Hadir tepat waktu rapat pra-event LO",
  ])) as { meeting_id: string };
  expect(staffCheckin.meeting_id).toBe(createdMeeting.id);

  // 1. STAFF biasa mencoba memanggil recruitment_overview(), recruitment_candidate_save(),
  //    dan staff_evaluation_save() -> SEMUA WAJIB ditolak (42501)
  await expect(
    asUser(staff, "select public.recruitment_overview(null) as result", []),
  ).rejects.toMatchObject({ code: "42501" });

  await expect(
    asUser(staff, "select public.recruitment_candidate_save($1) as result", [
      JSON.stringify({
        target_workspace_id: subDivWs,
        full_name: "DEMO Kandidat Ilegal Staff",
        stage: "SCREENING",
      }),
    ]),
  ).rejects.toMatchObject({ code: "42501" });

  await expect(
    asUser(staff, "select public.staff_evaluation_save($1) as result", [
      JSON.stringify({
        workspace_id: subDivWs,
        staff_user_id: staffAhli,
        period: "PRA_EVENT",
        attendance_score: 5,
        delivery_score: 5,
        initiative_score: 5,
        communication_score: 5,
      }),
    ]),
  ).rejects.toMatchObject({ code: "42501" });

  // 2. STAFF_AHLI berhasil menyimpan notulensi kandidat Oprec tahap INTERVIEW
  const candidateId = (await asUser(staffAhli, "select public.recruitment_candidate_save($1) as result", [
    JSON.stringify({
      target_workspace_id: subDivWs,
      full_name: "DEMO Nabila Calon Staff",
      nrp: "5025261099",
      department: "Teknik Informatika",
      batch_year: "2026",
      portfolio_url: "https://drive.google.com/file/d/1DemoOprecCv01/view",
      stage: "INTERVIEW",
      interview_at: "2027-01-05T19:30",
      recommendation: "STRONGLY_RECOMMEND",
      score_commitment: 5,
      score_skill: 4,
      minutes_notes: "Sangat siap berkomitmen penuh dan memiliki pengalaman LO kampus.",
      strengths: "Komunikatif, cepat beradaptasi, dan tertib administrasi.",
    }),
  ])) as string;
  expect(candidateId).toBeTruthy();

  // STAFF_AHLI DITOLAK (42501) saat mencoba menetapkan tahap ACCEPTED
  await expect(
    asUser(staffAhli, "select public.recruitment_candidate_save($1) as result", [
      JSON.stringify({
        id: candidateId,
        target_workspace_id: subDivWs,
        full_name: "DEMO Nabila Calon Staff",
        stage: "ACCEPTED",
        score_commitment: 5,
        score_skill: 4,
        minutes_notes: "Percobaan penetapan keputusan akhir oleh Staff Ahli.",
      }),
    ]),
  ).rejects.toMatchObject({ code: "42501" });

  // STAFF_AHLI DITOLAK (42501) saat mencoba memanggil staff_evaluation_save()
  await expect(
    asUser(staffAhli, "select public.staff_evaluation_save($1) as result", [
      JSON.stringify({
        workspace_id: subDivWs,
        staff_user_id: staff,
        period: "PRA_EVENT",
        attendance_score: 5,
        delivery_score: 4,
        initiative_score: 4,
        communication_score: 5,
      }),
    ]),
  ).rejects.toMatchObject({ code: "42501" });

  // STAFF_AHLI menerima can_evaluate_staff: false, evaluations: [], farewell_shortlist: []
  const saOverview = (await asUser(staffAhli, "select public.recruitment_overview(null) as result", [])) as {
    can_decide_oprec: boolean;
    can_evaluate_staff: boolean;
    candidates: Array<{ id: string; stage: string; avg_score: number | null }>;
    evaluable_staff: unknown[];
    evaluations: unknown[];
    farewell_shortlist: unknown[];
  };
  expect(saOverview.can_decide_oprec).toBe(false);
  expect(saOverview.can_evaluate_staff).toBe(false);
  expect(saOverview.evaluable_staff).toEqual([]);
  expect(saOverview.evaluations).toEqual([]);
  expect(saOverview.farewell_shortlist).toEqual([]);
  expect(saOverview.candidates).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        id: candidateId,
        stage: "INTERVIEW",
        avg_score: 4.5,
      }),
    ]),
  );

  // 3. KASUBDIV menetapkan keputusan ACCEPTED pada kandidat Oprec tersebut (avg_score terhitung benar)
  const decidedId = (await asUser(kasubdiv, "select public.recruitment_candidate_save($1) as result", [
    JSON.stringify({
      id: candidateId,
      target_workspace_id: subDivWs,
      full_name: "DEMO Nabila Calon Staff",
      nrp: "5025261099",
      department: "Teknik Informatika",
      batch_year: "2026",
      portfolio_url: "https://drive.google.com/file/d/1DemoOprecCv01/view",
      stage: "ACCEPTED",
      recommendation: "STRONGLY_RECOMMEND",
      score_commitment: 5,
      score_communication: 5,
      score_skill: 4,
      score_teamwork: 5,
      minutes_notes: "Lolos wawancara akhir dan siap bergabung ke Sub-Divisi LO.",
      decision_note: "Diterima sebagai Staff LO ILITS 2028.",
    }),
  ])) as string;
  expect(decidedId).toBe(candidateId);

  // KASUBDIV gagal menilai dirinya sendiri
  await expect(
    asUser(kasubdiv, "select public.staff_evaluation_save($1) as result", [
      JSON.stringify({
        workspace_id: subDivWs,
        staff_user_id: kasubdiv,
        period: "PRA_EVENT",
        attendance_score: 5,
        delivery_score: 5,
        initiative_score: 5,
        communication_score: 5,
      }),
    ]),
  ).rejects.toThrow(/menilai dirinya sendiri/i);

  // KASUBDIV berhasil menginput penilaian kinerja STAFF
  const evalId = (await asUser(kasubdiv, "select public.staff_evaluation_save($1) as result", [
    JSON.stringify({
      workspace_id: subDivWs,
      staff_user_id: staff,
      period: "PRA_EVENT",
      attendance_score: 5,
      delivery_score: 5,
      initiative_score: 4,
      communication_score: 5,
      appreciation_note: "Sangat disiplin hadir rapat QR dan cepat menuntaskan briefing pos.",
      improvement_note: "Pertahankan inisiatif laporan progres mingguan.",
      farewell_nominee: true,
      farewell_award_tag: "Best Staff Divisi",
    }),
  ])) as string;
  expect(evalId).toBeTruthy();

  // KASUBDIV menerima evaluations, evaluable_staff (meeting_checkins_count >= 1),
  // dan farewell_shortlist yang memuat STAFF tersebut dengan nominee_votes: 1
  const kasubdivOverview = (await asUser(kasubdiv, "select public.recruitment_overview(null) as result", [])) as {
    can_decide_oprec: boolean;
    can_evaluate_staff: boolean;
    candidates: Array<{ id: string; stage: string; avg_score: number | null }>;
    evaluable_staff: Array<{ user_id: string; workspace_id: string; meeting_checkins_count: number }>;
    evaluations: Array<{
      id: string;
      staff_user_id: string;
      period: string;
      avg_score: number;
      farewell_nominee: boolean;
      farewell_award_tag: string | null;
      meeting_checkins_count: number;
    }>;
    farewell_shortlist: Array<{
      staff_user_id: string;
      eval_count: number;
      avg_total: number;
      nominee_votes: number;
      award_tags: string[];
      meeting_checkins_count: number;
    }>;
  };
  expect(kasubdivOverview.can_decide_oprec).toBe(true);
  expect(kasubdivOverview.can_evaluate_staff).toBe(true);
  expect(kasubdivOverview.candidates).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        id: candidateId,
        stage: "ACCEPTED",
        avg_score: 4.75,
      }),
    ]),
  );

  const staffRow = kasubdivOverview.evaluable_staff.find((s) => s.user_id === staff);
  expect(staffRow).toBeDefined();
  expect(staffRow!.meeting_checkins_count).toBeGreaterThanOrEqual(1);

  expect(kasubdivOverview.evaluations).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        id: evalId,
        staff_user_id: staff,
        period: "PRA_EVENT",
        avg_score: 4.75,
        farewell_nominee: true,
        farewell_award_tag: "Best Staff Divisi",
      }),
    ]),
  );
  expect(kasubdivOverview.farewell_shortlist).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        staff_user_id: staff,
        eval_count: 1,
        avg_total: 4.75,
        nominee_votes: 1,
        award_tags: ["Best Staff Divisi"],
      }),
    ]),
  );

  // Setelah evaluasi tersimpan, STAFF_AHLI tetap terisolasi total dari evaluations & farewell_shortlist
  const saOverviewAfter = (await asUser(staffAhli, "select public.recruitment_overview(null) as result", [])) as {
    can_evaluate_staff: boolean;
    evaluations: unknown[];
    farewell_shortlist: unknown[];
  };
  expect(saOverviewAfter.can_evaluate_staff).toBe(false);
  expect(saOverviewAfter.evaluations).toEqual([]);
  expect(saOverviewAfter.farewell_shortlist).toEqual([]);

  // PO melihat rekap cascading lintas unit termasuk shortlist Farewell Party
  const poOverview = (await asUser(po, "select public.recruitment_overview(null) as result", [])) as {
    is_executive: boolean;
    can_evaluate_staff: boolean;
    farewell_shortlist: Array<{ staff_user_id: string; nominee_votes: number }>;
  };
  expect(poOverview.is_executive).toBe(true);
  expect(poOverview.can_evaluate_staff).toBe(true);
  expect(poOverview.farewell_shortlist).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ staff_user_id: staff, nominee_votes: 1 }),
    ]),
  );
});

test("Migrasi 28: Kalkulator SLA hari kerja, Persuratan/SPK, dan Pengajuan Dana SPJ menegakkan RBAC ketat", async () => {
  const { workspace, admin, kadiv, kasubdiv, expert, staff } = await setup();

  // 1. Buat request SPK Panitia dengan target_event_date = Senin 2027-01-18, H-14 hari kerja -> Selasa 2026-12-29
  const spkId = (await asUser(staff, "select public.service_request_create($1) as result", [
    JSON.stringify({
      target_workspace_id: workspace,
      source_workspace_id: workspace,
      category: "SURAT",
      request_kind: "SPK_PANITIA",
      priority: "HIGH",
      title: "DEMO SPK Izin Kuliah Gladi Bersih",
      description: "Permohonan surat pengantar kegiatan untuk gladi bersih central event.",
      target_event_date: "2027-01-18",
      lead_time_business_days: 14,
      exclude_weekends: true,
      recipient_name: "Kaprodi Teknik Informatika ITS",
      draft_doc_url: "https://docs.google.com/document/d/1DemoSpkDraft01/edit",
      spk_details: {
        nrp: "5025261099",
        department: "Teknik Informatika",
        event_name: "Gladi Bersih Central Event",
        event_time: "Jumat, 15 Jan 2027 07.00-15.00 WIB",
        excuse_reason: "Penugasan LO utama sub-event",
      },
    }),
  ])) as string;
  expect(spkId).toBeTruthy();

  const listSpk = (await asUser(admin, "select public.service_requests_list('all', null, null, 'PERSURATAN_SPK') as result", [])) as {
    counts: { persuratan_spk: number };
    requests: Array<{
      id: string;
      request_kind: string;
      computed_request_deadline: string | null;
      due_date: string | null;
      letter_stage: string | null;
    }>;
  };
  expect(listSpk.counts.persuratan_spk).toBeGreaterThanOrEqual(1);
  expect(listSpk.requests).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        id: spkId,
        request_kind: "SPK_PANITIA",
        computed_request_deadline: "2026-12-29",
        due_date: "2026-12-29",
        letter_stage: "DRAFT",
      }),
    ]),
  );

  // Target unit admin memperbarui nomor surat & tahap persuratan -> ACC_TTD
  await asUser(admin, "select public.service_request_transition($1, 'UPDATE_LETTER', $2, null, $3) as result", [
    spkId,
    "Surat sudah ditandatangani PO & Dirmawa",
    JSON.stringify({
      letter_number: "028/SPK/ILITS-2028/I/2027",
      letter_stage: "ACC_TTD",
      signed_doc_url: "https://drive.google.com/file/d/1DemoSpkSigned01/view",
    }),
  ]);

  // 2. Pengajuan Dana RAB -> Penurunan -> SPJ: STAFF & STAFF_AHLI WAJIB ditolak (42501)
  for (const blockedUser of [staff, expert]) {
    await expect(
      asUser(blockedUser, "select public.finance_disbursement_list($1) as result", [workspace]),
    ).rejects.toMatchObject({ code: "42501" });

    await expect(
      asUser(blockedUser, "select public.finance_disbursement_save($1, $2) as result", [
        workspace,
        JSON.stringify({
          sub_event_label: "Safari Faculty",
          item_name: "DEMO Percobaan Ilegal",
          purchase_category: "VENDOR",
          disbursement_method: "PENGAJUAN_DANA",
          planned_rab_amount: "1000000",
          requested_amount: "900000",
          status: "SUBMITTED",
        }),
      ]),
    ).rejects.toMatchObject({ code: "42501" });
  }

  // KASUBDIV dapat mengajukan dana (SUBMITTED), tetapi ditolak 42501 bila mencoba langsung VERIFIED
  const disbId = (await asUser(kasubdiv, "select public.finance_disbursement_save($1, $2) as result", [
    workspace,
    JSON.stringify({
      sub_event_label: "Safari Faculty",
      item_name: "DEMO Sewa Mic Wireless & Rigging",
      purchase_category: "VENDOR",
      disbursement_method: "DP_PELUNASAN",
      planned_rab_amount: "5000000",
      requested_amount: "4500000",
      realized_amount: "0",
      needed_on_date: "2027-01-10",
      spj_due_date: "2027-01-20",
      mou_drive_url: "https://drive.google.com/file/d/1DemoMouVendor01/view",
      status: "SUBMITTED",
    }),
  ])) as string;
  expect(disbId).toBeTruthy();

  await expect(
    asUser(kasubdiv, "select public.finance_disbursement_save($1, $2) as result", [
      workspace,
      JSON.stringify({
        id: disbId,
        sub_event_label: "Safari Faculty",
        item_name: "DEMO Sewa Mic Wireless & Rigging",
        purchase_category: "VENDOR",
        disbursement_method: "DP_PELUNASAN",
        planned_rab_amount: "5000000",
        requested_amount: "4500000",
        status: "VERIFIED",
        documents_verified: true,
      }),
    ]),
  ).rejects.toMatchObject({ code: "42501" });

  // KADIV / Admin menyelesaikan siklus hingga SETTLED dengan realisasi, folder SPJ Drive, & checklist SPJ Offline lengkap (7/7)
  await asUser(kadiv, "select public.finance_disbursement_save($1, $2) as result", [
    workspace,
    JSON.stringify({
      id: disbId,
      sub_event_label: "Safari Faculty",
      item_name: "DEMO Sewa Mic Wireless & Rigging",
      purchase_category: "VENDOR",
      purchase_channel: "OFFLINE",
      spj_checklist: {
        has_priced_receipt: true,
        has_blank_receipt: true,
        has_store_stamp_header: true,
        has_gps_activity_photo: true,
        has_gps_item_photo: true,
        has_gps_usage_photo: true,
        has_pkp_or_non_pkp_letter: true,
      },
      disbursement_method: "DP_PELUNASAN",
      planned_rab_amount: "5000000",
      requested_amount: "4500000",
      realized_amount: "4200000",
      needed_on_date: "2027-01-10",
      spj_due_date: "2027-01-20",
      mou_drive_url: "https://drive.google.com/file/d/1DemoMouVendor01/view",
      spj_folder_drive_url: "https://drive.google.com/drive/folders/1DemoSpjFolder01",
      documents_verified: true,
      status: "SETTLED",
    }),
  ]);

  const disbList = (await asUser(admin, "select public.finance_disbursement_list($1) as result", [workspace])) as {
    can_verify: boolean;
    summary: { total_planned_rab: string; total_realized: string; variance_rab_vs_realized: string; settled_count: number };
    items: Array<{ id: string; status: string; documents_verified: boolean }>;
  };
  expect(disbList.can_verify).toBe(true);
  expect(disbList.summary).toMatchObject({
    total_planned_rab: "5000000",
    total_realized: "4200000",
    variance_rab_vs_realized: "800000",
    settled_count: 1,
  });
  expect(disbList.items).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ id: disbId, status: "SETTLED", documents_verified: true }),
    ]),
  );
});

test("Migrasi 29: Matriks Ruangan/Lab 39 Departemen, Direktori Stakeholder, & Asistensi HMD/BEM-F terintegrasi ke Estafet", async () => {
  const { workspace, admin, kasubdiv, expert, staff } = await setup();

  // STAFF biasa ditolak menulis ruangan/asistensi (42501)
  await expect(
    asUser(staff, "select public.ops_venue_save($1, $2) as result", [
      workspace,
      JSON.stringify({
        faculty_code: "FTEIC",
        department_name: "Teknik Informatika",
        sub_event_type: "SAFARI_FACULTY",
        primary_room: "Lab Percobaan Staff",
      }),
    ]),
  ).rejects.toMatchObject({ code: "42501" });

  // STAFF_AHLI dapat menyimpan ruangan, stakeholder, dan asistensi
  const venueId = (await asUser(expert, "select public.ops_venue_save($1, $2) as result", [
    workspace,
    JSON.stringify({
      faculty_code: "FTEIC",
      department_name: "Teknik Informatika",
      sub_event_type: "SAFARI_FACULTY",
      primary_room: "Lab RPL Tower 2",
      backup_room: "Ruang IF-104",
      capacity: 60,
      can_enter_lab: true,
      requires_ppe: true,
      lab_sop_notes: "Wajib sepatu tertutup dan maksimal 20 peserta per kloter.",
      survey_status: "FIKSASI",
    }),
  ])) as string;
  expect(venueId).toBeTruthy();

  const stakeholderId = (await asUser(expert, "select public.ops_assistance_save($1, $2) as result", [
    workspace,
    JSON.stringify({
      record_type: "STAKEHOLDER",
      role_type: "DEKAN",
      full_name_with_title: "Prof. Dr. DEMO Dekan FTEIC, M.T.",
      faculty_code: "FTEIC",
      department_or_org: "Dekanat FTEIC",
      sub_event_type: "ODL",
      confirmation_status: "TERKONFIRMASI",
    }),
  ])) as string;
  expect(stakeholderId).toBeTruthy();

  const assistanceId = (await asUser(expert, "select public.ops_assistance_save($1, $2) as result", [
    workspace,
    JSON.stringify({
      record_type: "ASSISTANCE",
      stakeholder_id: stakeholderId,
      organization_name: "HMTC",
      faculty_code: "FTEIC",
      scheduled_at: "2027-01-06T19:00",
      mode: "OFFLINE",
      location_or_link: "Sekre HMTC",
      staffli_joined: true,
      pic_pr_joined: true,
      pic_odl_joined: true,
      pic_tcp_joined: true,
      pic_spep_joined: true,
      pic_sf_joined: true,
      ppt_canva_url: "https://www.canva.com/design/DAGAssistTest/view",
      minutes_doc_url: "https://docs.google.com/document/d/1DemoAssistMin/edit",
      status: "SELESAI",
    }),
  ])) as string;
  expect(assistanceId).toBeTruthy();

  // STAFF_AHLI ditolak menghapus (42501); hanya admin organisasi
  await expect(
    asUser(expert, "select public.ops_venue_save($1, $2) as result", [
      workspace,
      JSON.stringify({ action: "DELETE", id: venueId }),
    ]),
  ).rejects.toMatchObject({ code: "42501" });

  // ops_overview dan handoff_snapshot mengembalikan seluruh data Migrasi 29
  const overview = (await asUser(staff, "select public.ops_overview($1) as result", [workspace])) as {
    venues: Array<{ id: string; requires_ppe: boolean }>;
    stakeholders: Array<{ id: string }>;
    assistance_sessions: Array<{ id: string; quorum_met: boolean; joined_pic_count: number }>;
  };
  expect(overview.venues).toEqual(expect.arrayContaining([expect.objectContaining({ id: venueId, requires_ppe: true })]));
  expect(overview.stakeholders).toEqual(expect.arrayContaining([expect.objectContaining({ id: stakeholderId })]));
  expect(overview.assistance_sessions).toEqual(
    expect.arrayContaining([expect.objectContaining({ id: assistanceId, quorum_met: true, joined_pic_count: 5 })]),
  );

  const handoff = (await asUser(kasubdiv, "select public.handoff_snapshot($1) as result", [workspace])) as {
    ops: { venues: unknown[]; stakeholders: unknown[]; assistance_sessions: unknown[] };
  };
  expect(handoff.ops.venues).toHaveLength(1);
  expect(handoff.ops.stakeholders).toHaveLength(1);
  expect(handoff.ops.assistance_sessions).toHaveLength(1);

  // Admin dapat menghapus kembali
  await asUser(admin, "select public.ops_venue_save($1, $2) as result", [
    workspace,
    JSON.stringify({ action: "DELETE", id: venueId }),
  ]);
});

test("Migrasi 30: Jukjuk role-matrix lintas divisi, KPI Scorecard berbobot, & QC barang pinjaman terintegrasi ke Reports", async () => {
  const { workspace, first, admin, kasubdiv, staff } = await setup();

  // 1. Simpan rundown dengan division_assignments (MC/LTE/SFS) & rotation_group
  const rdId = (await asUser(kasubdiv, "select public.event_hub_write($1, $2, 'RUNDOWN_SAVE', $3, $4) as result", [
    workspace,
    first,
    JSON.stringify({
      title: "DEMO Sesi Safari Kloter A",
      start: "2027-01-15T09:00",
      end: "2027-01-15T10:00",
      rotation_group: "Kloter A · FTEIC",
      division_assignments: {
        MC: "Arahkan rombongan ke Tower 2",
        LTE: "Siapkan 2 mic wireless & HT ch 2",
        MEDIC: "Standby kotak P3K di lobi",
      },
    }),
    randomUUID(),
  ])) as string;
  expect(rdId).toBeTruthy();

  // 2. KPI Sub-Event: STAFF biasa ditolak 42501, KASUBDIV ke atas berhasil
  await expect(
    asUser(staff, "select public.event_kpi_save($1, $2, $3) as result", [
      workspace,
      first,
      JSON.stringify({
        indicator_name: "DEMO Percobaan Staff",
        weight_pct: 50,
        target_value: 100,
        actual_value: 80,
        unit_label: "peserta",
      }),
    ]),
  ).rejects.toMatchObject({ code: "42501" });

  await asUser(kasubdiv, "select public.event_kpi_save($1, $2, $3) as result", [
    workspace,
    first,
    JSON.stringify({
      indicator_name: "DEMO Peserta Hadir Safari",
      weight_pct: 60,
      target_value: 200,
      actual_value: 200,
      unit_label: "peserta",
    }),
  ]);
  await asUser(kasubdiv, "select public.event_kpi_save($1, $2, $3) as result", [
    workspace,
    first,
    JSON.stringify({
      indicator_name: "DEMO Kepuasan Peserta",
      weight_pct: 40,
      target_value: 100,
      actual_value: 50,
      unit_label: "%",
    }),
  ]);

  // 3. Log QC Barang Pinjaman: STAFF dalam cakupan dapat mencatat, tetapi hanya KASUBDIV+ yang bisa menghapus
  const qcId = (await asUser(staff, "select public.event_qc_save($1, $2, $3) as result", [
    workspace,
    first,
    JSON.stringify({
      department_or_vendor: "HMTC ITS",
      item_name: "DEMO HT Baofeng UV-5R",
      specification: "UHF + Headset",
      quantity: 12,
      condition_before: "Baterai 100%, semua unit menyala",
      condition_after: "Kembali lengkap 12 unit",
      feasibility_status: "LAYAK",
      before_photo_url: "https://drive.google.com/file/d/1DemoQcBefore01/view",
      after_photo_url: "https://drive.google.com/file/d/1DemoQcAfter01/view",
    }),
  ])) as string;
  expect(qcId).toBeTruthy();

  await expect(
    asUser(staff, "select public.event_qc_save($1, $2, $3) as result", [
      workspace,
      first,
      JSON.stringify({ action: "DELETE", id: qcId }),
    ]),
  ).rejects.toMatchObject({ code: "42501" });

  // Verifikasi event_hub_detail dan org_performance_report
  const detail = (await asUser(admin, "select public.event_hub_detail($1, $2) as result", [workspace, first])) as {
    rundown: Array<{ id: string; rotation_group: string | null; division_assignments: Record<string, string> }>;
    kpis: Array<{ indicator_name: string; achievement_pct: number }>;
    qc_logs: Array<{ id: string; feasibility_status: string }>;
  };
  expect(detail.rundown).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        id: rdId,
        rotation_group: "Kloter A · FTEIC",
        division_assignments: expect.objectContaining({ MC: "Arahkan rombongan ke Tower 2" }),
      }),
    ]),
  );
  expect(detail.kpis).toHaveLength(2);
  expect(detail.qc_logs).toEqual(expect.arrayContaining([expect.objectContaining({ id: qcId, feasibility_status: "LAYAK" })]));

  const report = (await asUser(admin, "select public.org_performance_report() as result", [])) as {
    kpi_scorecard: { total_indicators: number; weighted_achievement_pct: number; on_target_count: number };
    qc_summary: { total_items: number; layak_count: number };
  };
  expect(report.kpi_scorecard.total_indicators).toBe(2);
  expect(report.kpi_scorecard.weighted_achievement_pct).toBe(80);
  expect(report.kpi_scorecard.on_target_count).toBe(1);
  expect(report.qc_summary).toMatchObject({ total_items: 1, layak_count: 1 });
});

test("Migrasi 31: Oprec multi-tahap (berkas, bank kode soal LGD, sidang perebutan, onboarding RSVP & isolasi RBAC)", async () => {
  const { workspace, admin, kasubdiv, expert, staff } = await setup();

  // 1. STAFF biasa diblokir total (42501) dari recruitment_overview maupun recruitment_lgd_code_save
  await expect(
    asUser(staff, "select public.recruitment_overview($1) as result", [workspace]),
  ).rejects.toMatchObject({ code: "42501" });

  await expect(
    asUser(staff, "select public.recruitment_lgd_code_save($1) as result", [
      JSON.stringify({
        workspace_id: workspace,
        day_label: "Hari 1",
        question_code: "LGD-D1-STAFF",
        prompt_summary: "Percobaan tidak berwenang oleh Staff.",
      }),
    ]),
  ).rejects.toMatchObject({ code: "42501" });

  // 2. STAFF_AHLI boleh menyusun kode soal LGD & mencatat kandidat tahap screening/wawancara/diperebutkan
  const lgdId = (await asUser(expert, "select public.recruitment_lgd_code_save($1) as result", [
    JSON.stringify({
      workspace_id: workspace,
      day_label: "Hari 1 · Sabtu",
      question_code: "LGD-D1-A",
      prompt_summary: "Mitigasi keterlambatan bus Forda dan perubahan cuaca di Plaza Dr. Angka.",
      criteria_json: [
        { key: "analysis", label: "Analisis Masalah", scale_min: 1, scale_max: 4 },
        { key: "teamwork", label: "Kolaborasi Tim", scale_min: 1, scale_max: 4 },
      ],
      is_active: true,
    }),
  ])) as string;
  expect(lgdId).toBeTruthy();

  const candId = (await asUser(expert, "select public.recruitment_candidate_save($1) as result", [
    JSON.stringify({
      target_workspace_id: workspace,
      full_name: "DEMO Kandidat Multi-Tahap",
      nrp: "5025261099",
      department: "Teknik Informatika",
      batch_year: "2026",
      stage: "INTERVIEW",
      berkas_score: 88.5,
      berkas_status: "LOLOS_BERKAS",
      division_asset_notes: "Memiliki laptop editing dan bersedia mobile antar kampus",
      lgd_code: "LGD-D1-A",
      allocation_status: "DIPEREBUTKAN",
      onboarding_rsvp: "BELUM_KONFIRMASI",
      score_commitment: 5,
      score_communication: 4,
      score_skill: 4,
      score_teamwork: 5,
      minutes_notes: "Aktif memoderasi diskusi LGD dan memberikan solusi realistis.",
    }),
  ])) as string;
  expect(candId).toBeTruthy();

  // 3. STAFF_AHLI diblokir 42501 jika mencoba menetapkan FIKSASI, keputusan ACCEPTED, hapus LGD, atau evaluasi staff
  await expect(
    asUser(expert, "select public.recruitment_candidate_save($1) as result", [
      JSON.stringify({
        id: candId,
        target_workspace_id: workspace,
        full_name: "DEMO Kandidat Multi-Tahap",
        stage: "INTERVIEW",
        allocation_status: "FIKSASI",
      }),
    ]),
  ).rejects.toMatchObject({ code: "42501" });

  await expect(
    asUser(expert, "select public.recruitment_lgd_code_save($1) as result", [
      JSON.stringify({ action: "DELETE", id: lgdId }),
    ]),
  ).rejects.toMatchObject({ code: "42501" });

  await expect(
    asUser(expert, "select public.staff_evaluation_save($1) as result", [
      JSON.stringify({
        workspace_id: workspace,
        staff_user_id: staff,
        period: "PRA_EVENT",
        attendance_score: 4,
        delivery_score: 4,
        initiative_score: 4,
        communication_score: 4,
      }),
    ]),
  ).rejects.toMatchObject({ code: "42501" });

  // 4. KASUBDIV dapat menetapkan FIKSASI + ACCEPTED + RSVP HADIR
  await asUser(kasubdiv, "select public.recruitment_candidate_save($1) as result", [
    JSON.stringify({
      id: candId,
      target_workspace_id: workspace,
      full_name: "DEMO Kandidat Multi-Tahap",
      nrp: "5025261099",
      stage: "ACCEPTED",
      berkas_score: 88.5,
      berkas_status: "LOLOS_BERKAS",
      lgd_code: "LGD-D1-A",
      allocation_status: "FIKSASI",
      onboarding_rsvp: "HADIR",
      onboarding_notes: "Konfirmasi hadir First Gathering tepat waktu.",
      score_commitment: 5,
      score_communication: 4,
      score_skill: 4,
      score_teamwork: 5,
      decision_note: "Fiksasi di Subdiv Operasional setelah sidang perebutan.",
    }),
  ]);

  // Verifikasi recruitment_overview untuk STAFF_AHLI (tetap menyembunyikan evaluasi staff) dan ADMIN
  const expertView = (await asUser(expert, "select public.recruitment_overview($1) as result", [
    workspace,
  ])) as {
    can_evaluate_staff: boolean;
    lgd_codes: Array<{ id: string; question_code: string }>;
    candidates: Array<{
      id: string;
      berkas_score: number;
      berkas_status: string;
      lgd_code: string;
      interview_rubric_avg: number;
      allocation_status: string;
      onboarding_rsvp: string;
    }>;
    evaluations: unknown[];
  };
  expect(expertView.can_evaluate_staff).toBe(false);
  expect(expertView.evaluations).toEqual([]);
  expect(expertView.lgd_codes).toEqual(
    expect.arrayContaining([expect.objectContaining({ id: lgdId, question_code: "LGD-D1-A" })]),
  );
  expect(expertView.candidates).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        id: candId,
        berkas_score: 88.5,
        berkas_status: "LOLOS_BERKAS",
        lgd_code: "LGD-D1-A",
        interview_rubric_avg: 4.5,
        allocation_status: "FIKSASI",
        onboarding_rsvp: "HADIR",
      }),
    ]),
  );

  // Admin dapat menghapus kode soal LGD
  await asUser(admin, "select public.recruitment_lgd_code_save($1) as result", [
    JSON.stringify({ action: "DELETE", id: lgdId }),
  ]);
});

test("Migrasi 32: Audit checklist SPJ Offline/Online ketat, direktori 40 dept + Red Zone/TOA, & lifecycle materi narasumber ODL", async () => {
  const { workspace, admin, kasubdiv, expert, staff } = await setup();

  // 1. STAFF & STAFF_AHLI tetap diblokir 42501 pada SPJ Finance
  for (const blocked of [staff, expert]) {
    await expect(
      asUser(blocked, "select public.finance_disbursement_save($1, $2) as result", [
        workspace,
        JSON.stringify({
          sub_event_label: "ODL",
          item_name: "DEMO Akses Ilegal SPJ",
          purchase_category: "NON_PKP",
          purchase_channel: "ONLINE",
          requested_amount: "150000",
        }),
      ]),
    ).rejects.toMatchObject({ code: "42501" });
  }

  // 2. Pengajuan OFFLINE tanpa checklist lengkap ditolak saat dinaikkan ke VERIFIED / SETTLED dengan pesan spesifik
  const offId = (await asUser(kasubdiv, "select public.finance_disbursement_save($1, $2) as result", [
    workspace,
    JSON.stringify({
      sub_event_label: "Safari Faculty",
      item_name: "DEMO Cetak Banner & Spanduk",
      purchase_category: "PKP_OFFLINE_UNDER_10M",
      purchase_channel: "OFFLINE",
      spj_checklist: { has_priced_receipt: true, has_gps_activity_photo: true },
      disbursement_method: "PENGAJUAN_DANA",
      planned_rab_amount: "1500000",
      requested_amount: "1200000",
      status: "SUBMITTED",
    }),
  ])) as string;

  await expect(
    asUser(admin, "select public.finance_disbursement_save($1, $2) as result", [
      workspace,
      JSON.stringify({
        id: offId,
        sub_event_label: "Safari Faculty",
        item_name: "DEMO Cetak Banner & Spanduk",
        purchase_category: "PKP_OFFLINE_UNDER_10M",
        purchase_channel: "OFFLINE",
        spj_checklist: { has_priced_receipt: true, has_gps_activity_photo: true },
        disbursement_method: "PENGAJUAN_DANA",
        planned_rab_amount: "1500000",
        requested_amount: "1200000",
        documents_verified: true,
        status: "VERIFIED",
      }),
    ]),
  ).rejects.toThrow(/Nota kosong kedua|Kop & stempel toko/);

  // 3. Pembelian ONLINE lulus VERIFIED & SETTLED bila 4 syarat Online lengkap
  const onId = (await asUser(admin, "select public.finance_disbursement_save($1, $2) as result", [
    workspace,
    JSON.stringify({
      sub_event_label: "TCP",
      item_name: "DEMO Komponen Kit Praktikum",
      purchase_category: "NON_PKP",
      purchase_channel: "ONLINE",
      spj_checklist: {
        has_gps_activity_photo: true,
        has_gps_item_photo: true,
        has_courier_tracking_photo: true,
        has_online_invoice: true,
      },
      disbursement_method: "REIMBURSE",
      planned_rab_amount: "800000",
      requested_amount: "750000",
      realized_amount: "750000",
      documents_verified: true,
      status: "SETTLED",
    }),
  ])) as string;
  expect(onId).toBeTruthy();

  const disbList = (await asUser(admin, "select public.finance_disbursement_list($1) as result", [
    workspace,
  ])) as {
    items: Array<{
      id: string;
      purchase_channel: string;
      spj_completed_count: number;
      spj_required_count: number;
      spj_complete: boolean;
    }>;
  };
  expect(disbList.items).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        id: onId,
        purchase_channel: "ONLINE",
        spj_completed_count: 4,
        spj_required_count: 4,
        spj_complete: true,
      }),
      expect.objectContaining({
        id: offId,
        purchase_channel: "OFFLINE",
        spj_completed_count: 2,
        spj_required_count: 7,
        spj_complete: false,
      }),
    ]),
  );

  // 4. Venue 40 Departemen (HMD, prodi, Maps, Red Zone, TOA, max_group_capacity) & ODL Stakeholder lifecycle
  const venueId = (await asUser(expert, "select public.ops_venue_save($1, $2) as result", [
    workspace,
    JSON.stringify({
      faculty_code: "FTEIC",
      department_name: "Teknik Informatika",
      hmd_name: "HMTC",
      study_programs: ["S1 Teknik Informatika", "S1 Rekayasa Kecerdasan Artifisial"],
      sub_event_type: "SAFARI_FACULTY",
      primary_room: "Auditorium Tower 2 Lt. 10",
      backup_room: "IF-105",
      capacity: 120,
      max_group_capacity: 40,
      can_enter_lab: true,
      requires_ppe: false,
      toa_available: true,
      maps_url: "https://maps.app.goo.gl/DemoTower2ITS",
      red_zone_notes: "Area server & lab riset Lt. 3 terlarang bagi peserta.",
      survey_status: "FIKSASI",
    }),
  ])) as string;
  expect(venueId).toBeTruthy();

  const speakerId = (await asUser(expert, "select public.ops_assistance_save($1, $2) as result", [
    workspace,
    JSON.stringify({
      record_type: "STAKEHOLDER",
      role_type: "DOSEN_ODL",
      full_name_with_title: "Dr. DEMO Pemateri ODL, S.Kom., M.Sc.",
      faculty_code: "FTEIC",
      department_or_org: "Teknik Informatika",
      sub_event_type: "ODL",
      contact_status: "KONFIRMASI_HADIR",
      invitation_letter_url: "https://drive.google.com/file/d/1DemoInvOdl/view",
      material_ppt_url: "https://www.canva.com/design/DAGDemoOdlPpt/view",
      backup_speaker_available: true,
      prepost_quiz_url: "https://app.wooclap.com/ILITS28ODL",
      quiz_ready: true,
    }),
  ])) as string;
  expect(speakerId).toBeTruthy();

  const overview = (await asUser(staff, "select public.ops_overview($1) as result", [workspace])) as {
    venues: Array<{ id: string; hmd_name: string; toa_available: boolean; max_group_capacity: number; study_programs: string[] }>;
    stakeholders: Array<{ id: string; contact_status: string; backup_speaker_available: boolean; quiz_ready: boolean }>;
  };
  expect(overview.venues).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        id: venueId,
        hmd_name: "HMTC",
        toa_available: true,
        max_group_capacity: 40,
        study_programs: ["S1 Teknik Informatika", "S1 Rekayasa Kecerdasan Artifisial"],
      }),
    ]),
  );
  expect(overview.stakeholders).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        id: speakerId,
        contact_status: "KONFIRMASI_HADIR",
        backup_speaker_available: true,
        quiz_ready: true,
      }),
    ]),
  );
});

test("Migrasi 33: Field Zones Plan A/B, Mobilization Waves Jalur Gaza, Playbook Darurat, & Matriks Kesibukan Bolo", async () => {
  const { workspace, first, admin, kasubdiv, staff } = await setup();

  // 1. Field Zones Plan A / Plan B: STAFF ditolak 42501; KASUBDIV+ membuat Plan A & Plan B lalu switch aktif
  await expect(
    asUser(staff, "select public.event_field_zone_save($1, $2, $3) as result", [
      workspace,
      first,
      JSON.stringify({ zone_code: "WILAYAH-9", zone_name: "Percobaan Staff" }),
    ]),
  ).rejects.toMatchObject({ code: "42501" });

  const zoneA = (await asUser(kasubdiv, "select public.event_field_zone_save($1, $2, $3) as result", [
    workspace,
    first,
    JSON.stringify({
      zone_code: "WILAYAH-1",
      zone_name: "Klaster SI & IF — Tower 2",
      plan_variant: "PLAN_A",
      is_active_plan: true,
      departments: ["Teknik Informatika", "Sistem Informasi"],
      pic_label: "Korwil 1",
    }),
  ])) as string;
  const zoneB = (await asUser(kasubdiv, "select public.event_field_zone_save($1, $2, $3) as result", [
    workspace,
    first,
    JSON.stringify({
      zone_code: "WILAYAH-1",
      zone_name: "Klaster SI & IF — Indoor TW3",
      plan_variant: "PLAN_B",
      is_active_plan: false,
      departments: ["Teknik Informatika", "Sistem Informasi"],
      contingency_notes: "Pemindahan lab ke TW3 + simulasi Tinkercad saat hujan",
    }),
  ])) as string;
  expect(zoneA).toBeTruthy();
  expect(zoneB).toBeTruthy();

  // Aktifkan Plan B
  await asUser(kasubdiv, "select public.event_field_zone_save($1, $2, $3) as result", [
    workspace,
    first,
    JSON.stringify({ action: "ACTIVATE_PLAN", plan_variant: "PLAN_B" }),
  ]);

  // 2. Mobilization Waves: KASUBDIV membuat gelombang, STAFF dapat UPDATE_STATUS lapangan tapi diblokir DELETE
  const waveId = (await asUser(kasubdiv, "select public.event_mobilization_save($1, $2, $3) as result", [
    workspace,
    first,
    JSON.stringify({
      wave_order: 1,
      corridor_side: "KANAN",
      faculty_code: "FTEIC",
      department_count: 6,
      origin_point: "Tower 2 ITS",
      destination_point: "Graha ITS / Final Show",
      transport_mode: "KERKIL",
      vehicle_units: 3,
      scheduled_start: "14:30 WIB",
      scheduled_end: "14:50 WIB",
    }),
  ])) as string;
  expect(waveId).toBeTruthy();

  await asUser(staff, "select public.event_mobilization_save($1, $2, $3) as result", [
    workspace,
    first,
    JSON.stringify({ action: "UPDATE_STATUS", id: waveId, status: "DALAM_PERJALANAN", field_notes: "Berangkat tepat waktu" }),
  ]);

  await expect(
    asUser(staff, "select public.event_mobilization_save($1, $2, $3) as result", [
      workspace,
      first,
      JSON.stringify({ action: "DELETE", id: waveId }),
    ]),
  ).rejects.toMatchObject({ code: "42501" });

  // 3. Offline Contingency Playbook
  const pbId = (await asUser(kasubdiv, "select public.event_playbook_save($1, $2, $3) as result", [
    workspace,
    first,
    JSON.stringify({
      category: "NARASUMBER",
      trigger_scenario: "Dosen ODL terlambat >10 menit tanpa kabar",
      severity: "CRITICAL",
      owner_division: "PR + HMD",
      mitigation_steps: "1. Aktifkan backup HMD.\n2. MC jalankan Pre-Test Wooclap.",
      escalation_contact_role: "Korlap ODL",
    }),
  ])) as string;
  expect(pbId).toBeTruthy();

  const detail = (await asUser(staff, "select public.event_hub_detail($1, $2) as result", [
    workspace,
    first,
  ])) as {
    field_zones: Array<{ id: string; plan_variant: string; is_active_plan: boolean }>;
    mobilization_waves: Array<{ id: string; status: string }>;
    contingency_playbooks: Array<{ id: string; severity: string }>;
  };
  expect(detail.field_zones).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ id: zoneA, plan_variant: "PLAN_A", is_active_plan: false }),
      expect.objectContaining({ id: zoneB, plan_variant: "PLAN_B", is_active_plan: true }),
    ]),
  );
  expect(detail.mobilization_waves).toEqual(
    expect.arrayContaining([expect.objectContaining({ id: waveId, status: "DALAM_PERJALANAN" })]),
  );
  expect(detail.contingency_playbooks).toEqual(
    expect.arrayContaining([expect.objectContaining({ id: pbId, severity: "CRITICAL" })]),
  );

  // 4. Matriks Kesibukan Bolo: STAFF & KASUBDIV mengisi jadwal sendiri; heatmap hanya terlihat oleh pimpinan unit
  const savedStaff = (await asUser(staff, "select public.meeting_availability_save($1, $2) as result", [
    workspace,
    JSON.stringify([
      { day_of_week: 3, hour_slot: 19, status: "FREE_TIME" },
      { day_of_week: 1, hour_slot: 10, status: "AKADEMIK" },
    ]),
  ])) as number;
  expect(savedStaff).toBe(2);

  await asUser(kasubdiv, "select public.meeting_availability_save($1, $2) as result", [
    workspace,
    JSON.stringify([
      { day_of_week: 3, hour_slot: 19, status: "FREE_TIME" },
      { day_of_week: 1, hour_slot: 10, status: "NON_AKADEMIK" },
    ]),
  ]);

  const staffMatrix = (await asUser(staff, "select public.meeting_availability_matrix($1) as result", [
    workspace,
  ])) as {
    can_view_heatmap: boolean;
    my_slots: Array<{ day_of_week: number; hour_slot: number; status: string }>;
    heatmap: unknown[];
  };
  expect(staffMatrix.can_view_heatmap).toBe(false);
  expect(staffMatrix.heatmap).toEqual([]);
  expect(staffMatrix.my_slots).toHaveLength(2);

  const adminMatrix = (await asUser(admin, "select public.meeting_availability_matrix($1) as result", [
    workspace,
  ])) as {
    can_view_heatmap: boolean;
    respondent_count: number;
    heatmap: Array<{ day_of_week: number; hour_slot: number; free_count: number; akademik_count: number }>;
  };
  expect(adminMatrix.can_view_heatmap).toBe(true);
  expect(adminMatrix.respondent_count).toBe(2);
  expect(adminMatrix.heatmap).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ day_of_week: 3, hour_slot: 19, free_count: 2, akademik_count: 0 }),
    ]),
  );
});

test("Migrasi 34: Jalur Komando & Kuota SDM, Milestone Gate Tracker, 4 TTD BEM ITS, Serah-Terima AV SFSxLTE, Eskalasi/Over-Quota HMD, & Screen Cue Rundown", async () => {
  const { workspace, first, admin, kadiv, kasubdiv, expert, staff } = await setup();

  // 1. Pengaturan jalur komando & kuota SDM pada workspace (hanya ADMIN; STAFF diblokir 42501)
  await expect(
    asUser(staff, "select public.workspace_update_structure($1, $2, $3) as result", [
      workspace,
      "INTERNAL",
      JSON.stringify({ KASUBDIV: 1, WAKASUBDIV: 0, STAFF_AHLI: 9, STAFF: 10 }),
    ]),
  ).rejects.toMatchObject({ code: "42501" });

  const updatedStruct = (await asUser(admin, "select public.workspace_update_structure($1, $2, $3) as result", [
    workspace,
    "INTERNAL",
    JSON.stringify({ KASUBDIV: 1, WAKASUBDIV: 0, STAFF_AHLI: 9, STAFF: 10 }),
  ])) as { command_track: string; headcount_quota_total: number };
  expect(updatedStruct).toMatchObject({
    command_track: "INTERNAL",
    headcount_quota_total: 20,
  });

  // 2. Milestone Gate Tracker (STAFF ditolak 42501, STAFF_AHLI+ dapat menyimpan, ADMIN dapat menghapus)
  await expect(
    asUser(staff, "select public.org_milestone_save($1) as result", [
      JSON.stringify({
        phase_number: 1,
        milestone_title: "DEMO Milestone Staff Ditolak",
        target_workspace_id: workspace,
        task_summary: "Tidak boleh dibuat oleh STAFF biasa.",
      }),
    ]),
  ).rejects.toMatchObject({ code: "42501" });

  const milestoneId = (await asUser(expert, "select public.org_milestone_save($1) as result", [
    JSON.stringify({
      phase_number: 3,
      milestone_title: "DEMO Finalisasi Konsep Central Event",
      start_gate_label: "VPO Internal Terpilih",
      end_gate_label: "Sidang Konsep Dirpen",
      target_workspace_id: workspace,
      task_summary: "Menyelesaikan konsep 4 sub-event & pemetaan 40 departemen.",
      output_doc_url: "https://docs.google.com/document/d/1DemoMilestone34/edit",
      status: "PROSES",
    }),
  ])) as string;
  expect(milestoneId).toBeTruthy();

  const timeline = (await asUser(kadiv, "select public.org_command_timeline() as result", [])) as {
    units_workload: Array<{ id: string; command_track: string; headcount_quota_total: number }>;
    org_milestones: Array<{ id: string; phase_number: number; status: string }>;
  };
  expect(timeline.units_workload).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ id: workspace, command_track: "INTERNAL", headcount_quota_total: 20 }),
    ]),
  );
  expect(timeline.org_milestones).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ id: milestoneId, phase_number: 3, status: "PROSES" }),
    ]),
  );

  // Laporan kinerja memuat agregasi headcount lintas jalur & unit
  const perf = (await asUser(admin, "select public.org_performance_report() as result", [])) as {
    headcount: { total_quota: number; by_track: Array<{ track: string; quota: number }> };
  };
  expect(perf.headcount.total_quota).toBeGreaterThanOrEqual(20);

  // 3. Matriks 4 Tanda Tangan Berjenjang BEM ITS pada service_requests
  const letterReqId = (await asUser(staff, "select public.service_request_create($1) as result", [
    JSON.stringify({
      target_workspace_id: workspace,
      source_workspace_id: workspace,
      category: "SURAT",
      request_kind: "PERSURATAN_BIROKRASI",
      priority: "HIGH",
      title: "DEMO Surat Undangan Dekan End Point",
      description: "Surat resmi undangan Dekan FTEIC untuk sambutan End Point.",
      letter_template_type: "UNDANGAN_DEKAN_ENDPO",
      letter_stage: "SUBMITTED_BIROKRASI",
      signoff_matrix: { ketupel_signed: true, menlu_signed: true, menko_signed: false, presbem_signed: false },
    }),
  ])) as string;
  expect(letterReqId).toBeTruthy();

  await asUser(expert, "select public.service_request_transition($1, $2, $3, $4, $5) as result", [
    letterReqId,
    "UPDATE_LETTER",
    null,
    null,
    JSON.stringify({
      letter_stage: "ACC_TTD",
      signoff_matrix: { ketupel_signed: true, menlu_signed: true, menko_signed: true, presbem_signed: true },
    }),
  ]);

  const reqList = (await asUser(admin, "select public.service_requests_list('all', null, null, 'PERSURATAN_BIROKRASI') as result", [])) as {
    requests: Array<{
      id: string;
      letter_template_type: string;
      signoff_matrix: { ketupel_signed: boolean; menlu_signed: boolean; menko_signed: boolean; presbem_signed: boolean };
    }>;
  };
  expect(reqList.requests.find((r) => r.id === letterReqId)).toMatchObject({
    letter_template_type: "UNDANGAN_DEKAN_ENDPO",
    signoff_matrix: {
      ketupel_signed: true,
      menlu_signed: true,
      menko_signed: true,
      presbem_signed: true,
    },
  });

  // 4. Serah-terima AV SFSxLTE & Eskalasi/Over-Quota Delegasi HMD di ops_core
  const venueId = (await asUser(expert, "select public.ops_venue_save($1, $2) as result", [
    workspace,
    JSON.stringify({
      faculty_code: "FTEIC",
      department_name: "Teknik Informatika",
      primary_room: "Auditorium Tower 2",
      capacity: 150,
      opening_priority_order: 1,
      av_checked_by_lte: false,
      mic_count: 4,
      av_check_notes: "Menunggu cek proyektor & kabel HDMI LTE",
      survey_status: "FIKSASI",
    }),
  ])) as string;
  expect(venueId).toBeTruthy();

  const stId = (await asUser(expert, "select public.ops_assistance_save($1, $2) as result", [
    workspace,
    JSON.stringify({
      record_type: "STAKEHOLDER",
      role_type: "PERWAKILAN_HMD",
      full_name_with_title: "DEMO Ketua HMTC",
      faculty_code: "FTEIC",
      department_or_org: "HMTC",
      sub_event_type: "SAFARI_FACULTY",
      contact_status: "DIHUBUNGI",
      responsiveness_status: "BUTUH_ESKALASI_INTERNAL",
      internal_connector_label: "Staffli SF (warga HMTC)",
      delegation_quota: 7,
      confirmed_delegates_count: 10,
    }),
  ])) as string;
  expect(stId).toBeTruthy();

  const ops = (await asUser(admin, "select public.ops_overview($1) as result", [workspace])) as {
    venues: Array<{ id: string; opening_priority_order: number; av_checked_by_lte: boolean; mic_count: number }>;
    stakeholders: Array<{ id: string; responsiveness_status: string; delegation_quota: number; confirmed_delegates_count: number }>;
  };
  expect(ops.venues.find((v) => v.id === venueId)).toMatchObject({
    opening_priority_order: 1,
    av_checked_by_lte: false,
    mic_count: 4,
  });
  expect(ops.stakeholders.find((s) => s.id === stId)).toMatchObject({
    responsiveness_status: "BUTUH_ESKALASI_INTERNAL",
    delegation_quota: 7,
    confirmed_delegates_count: 10,
  });

  // 5. Screen Cue & Max Turnaround Minutes di event_ops.rundown
  const rundownId = (await asUser(kasubdiv, "select public.event_hub_write($1, $2, $3, $4, $5) as result", [
    workspace,
    first,
    "RUNDOWN_SAVE",
    JSON.stringify({
      title: "DEMO Rotasi Pos Lab Robotika",
      start: "2027-01-15T09:00",
      end: "2027-01-15T09:30",
      rotation_group: "Kloter A · FTEIC",
      screen_cue_type: "QR_PREPOST_TEST",
      screen_cue_notes: "Tampilkan QR Wooclap di layar utama",
      max_turnaround_minutes: 30,
      division_assignments: { LTE: "Tampilkan QR Wooclap", MC: "Pandu pengisian" },
    }),
    randomUUID(),
  ])) as string;
  expect(rundownId).toBeTruthy();

  const hubDetail = (await asUser(staff, "select public.event_hub_detail($1, $2) as result", [
    workspace,
    first,
  ])) as {
    rundown: Array<{
      id: string;
      screen_cue_type: string;
      screen_cue_notes: string;
      max_turnaround_minutes: number;
    }>;
  };
  expect(hubDetail.rundown.find((r) => r.id === rundownId)).toMatchObject({
    screen_cue_type: "QR_PREPOST_TEST",
    screen_cue_notes: "Tampilkan QR Wooclap di layar utama",
    max_turnaround_minutes: 30,
  });
});
