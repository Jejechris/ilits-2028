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
