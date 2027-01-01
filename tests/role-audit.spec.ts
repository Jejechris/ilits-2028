import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { Client } from "pg";

const MAILPIT = "http://127.0.0.1:24324";
const DATABASE = process.env.TEST_DATABASE_URL;

type RoleKey = "PO" | "BPH" | "KADIV" | "KASUBDIV" | "STAFF_AHLI" | "STAFF";

interface RouteAudit {
  role: RoleKey;
  module: string;
  url: string;
  loadMs: number;
  heading: string;
  consoleErrors: string[];
  pageErrors: string[];
  httpErrors: string[];
  prefetchRequests: number;
  duplicateRequests: string[];
  pendingAtEnd: number;
  blankMutations: number;
  scrollOverflowPx: number;
}

/**
 * Mendaftar & masuk lewat alur OTP GoTrue asli (identik dengan auth.spec.ts),
 * lalu memasangkan keanggotaan workspace untuk user ID yang dibuat GoTrue.
 */
async function signupAndLoginViaOtp(
  page: Page,
  db: Client,
  email: string,
  workspace: string,
  role: "ADMIN" | "MEMBER",
  position: RoleKey,
  subEventId: string | null,
  captureLogin = false,
): Promise<string> {
  await page.goto("/login");
  if (captureLogin) {
    await page.waitForLoadState("networkidle");
    await page.screenshot({ path: "test-results/layout/preview-01-login.png", fullPage: true, timeout: 8000 });
  }
  await page.getByRole("tab", { name: /Aktivasi/i }).click();
  await page.getByLabel("Email mahasiswa ITS atau NRP").fill(email);
  await page.getByRole("button", { name: "Kirim kode masuk" }).click();
  await expect(page.getByRole("status")).toContainText("Kode masuk dikirim");

  let code: string | undefined;
  await expect.poll(async () => {
    const res = await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:${email}`)}`);
    const inbox = (await res.json()) as { messages?: Array<{ ID: string }> };
    const message = inbox.messages?.[0];
    if (!message) return undefined;
    const detail = (await (await fetch(`${MAILPIT}/api/v1/message/${message.ID}`)).json()) as {
      Text?: string;
      HTML?: string;
    };
    code = detail.Text?.match(/\b\d{6}\b/)?.[0] ?? detail.HTML?.match(/\b\d{6}\b/)?.[0];
    return code;
  }).toMatch(/^\d{6}$/);

  const userRes = await db.query("select id from auth.users where email = $1", [email]);
  expect(userRes.rowCount).toBe(1);
  const userId = userRes.rows[0].id as string;

  await db.query(
    "insert into public.workspace_members (workspace_id, user_id, role, position, sub_event_id) values ($1, $2, $3, $4, $5)",
    [workspace, userId, role, position, subEventId],
  );

  await page.getByLabel("Kode verifikasi").fill(code!);
  await page.getByRole("button", { name: "Verifikasi dan lanjut" }).click();
  await expect(page).toHaveURL(/\/setup-password$/);
  await page.getByLabel("Nama lengkap", { exact: true }).fill(`DEMO ${position}`);
  await page.getByLabel("Password baru", { exact: true }).fill("Ilits2028!Audit");
  await page.getByLabel("Konfirmasi password", { exact: true }).fill("Ilits2028!Audit");
  await page.getByRole("button", { name: /Simpan/i }).click();
  await expect(page).toHaveURL(/\/workspace$/);
  await expect(page.getByText("DEMO Audit Matrix").first()).toBeVisible();
  await page.waitForLoadState("networkidle");
  return userId;
}

async function auditStep(
  page: Page,
  role: RoleKey,
  module: string,
  expectedHeading: RegExp,
  navigate: () => Promise<void>,
): Promise<RouteAudit> {
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  const httpErrors: string[] = [];
  const pending = new Set<unknown>();
  const requestCounts = new Map<string, number>();
  let prefetchRequests = 0;

  const onConsole = (msg: { type: () => string; text: () => string }) => {
    if (msg.type() === "error") consoleErrors.push(msg.text());
  };
  const onPageError = (err: Error) => pageErrors.push(err.message);
  const onRequest = (req: { method: () => string; url: () => string; headers: () => Record<string, string>; resourceType: () => string }) => {
    pending.add(req);
    const headers = req.headers();
    if (headers["next-router-prefetch"] === "1" || headers["purpose"] === "prefetch") {
      prefetchRequests++;
    }
    const type = req.resourceType();
    if (type === "document" || type === "fetch" || type === "xhr") {
      const parsed = new URL(req.url());
      parsed.searchParams.delete("_rsc");
      const key = `${req.method()} ${parsed.pathname}${parsed.search}`;
      requestCounts.set(key, (requestCounts.get(key) ?? 0) + 1);
    }
  };
  const onDone = (req: unknown) => pending.delete(req);
  const onRequestFailed = (req: { method: () => string; url: () => string; failure: () => { errorText?: string } | null }) => {
    pending.delete(req);
    const reason = req.failure()?.errorText ?? "failed";
    if (reason !== "net::ERR_ABORTED") {
      httpErrors.push(`FAILED(${reason}) ${req.method()} ${req.url()}`);
    }
  };
  const onResponse = (res: { status: () => number; url: () => string; request: () => { method: () => string } }) => {
    if (res.status() >= 400) {
      httpErrors.push(`${res.status()} ${res.request().method()} ${res.url()}`);
    }
  };

  page.on("console", onConsole);
  page.on("pageerror", onPageError);
  page.on("request", onRequest);
  page.on("requestfinished", onDone);
  page.on("requestfailed", onRequestFailed);
  page.on("response", onResponse);

  const started = Date.now();
  try {
    // Pantau DOM sepanjang transisi rute untuk memastikan <main> tidak pernah hilang/nge-blank.
    await page.evaluate(() => {
      const w = window as unknown as { __ilitsBlankCount?: number; __ilitsBlankObs?: MutationObserver };
      w.__ilitsBlankObs?.disconnect();
      w.__ilitsBlankCount = 0;
      const obs = new MutationObserver(() => {
        const main = document.querySelector("main");
        if (!main || main.innerText.trim().length === 0) {
          w.__ilitsBlankCount = (w.__ilitsBlankCount ?? 0) + 1;
        }
      });
      obs.observe(document.body, { childList: true, subtree: true });
      w.__ilitsBlankObs = obs;
    });

    await navigate();
    const headingLocator = page.locator("main h1").first();
    await expect(headingLocator).toBeVisible();
    await expect(headingLocator).toContainText(expectedHeading);
    await page.waitForLoadState("networkidle");
    await page.waitForTimeout(250);

    const blankMutations = await page.evaluate(() => {
      const w = window as unknown as { __ilitsBlankCount?: number; __ilitsBlankObs?: MutationObserver };
      w.__ilitsBlankObs?.disconnect();
      return w.__ilitsBlankCount ?? 0;
    });

    const heading = (await headingLocator.innerText()).trim();
    const mainTextLen = await page.locator("main").innerText().then((t) => t.trim().length);
    expect(mainTextLen).toBeGreaterThan(20);

    const scrollOverflowPx = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );

    const duplicateRequests = [...requestCounts.entries()]
      .filter(([, count]) => count > 1)
      .map(([key, count]) => `${key} (x${count})`);

    return {
      role,
      module,
      url: new URL(page.url()).pathname,
      loadMs: Date.now() - started,
      heading,
      consoleErrors,
      pageErrors,
      httpErrors,
      prefetchRequests,
      duplicateRequests,
      pendingAtEnd: pending.size,
      blankMutations,
      scrollOverflowPx,
    };
  } finally {
    page.off("console", onConsole);
    page.off("pageerror", onPageError);
    page.off("request", onRequest);
    page.off("requestfinished", onDone);
    page.off("requestfailed", onRequestFailed);
    page.off("response", onResponse);
  }
}

async function movePointerOffRailAndAssertCollapsed(page: Page, label: string): Promise<void> {
  await page.mouse.move(700, 100);
  await page.waitForTimeout(300);
  await expect
    .poll(
      async () => (await page.locator("aside.workspace-rail").boundingBox())?.width ?? Infinity,
      { message: `${label}: aside.workspace-rail harus menutup kembali (~72px, < 100px)`, timeout: 2_000 },
    )
    .toBeLessThan(100);
}

test("Audit 6 jabatan x 7 modul: console, network/prefetch storm, loading/render, isolasi Keuangan, fixed sidebar scroll, dan halaman lintas divisi", async ({ browser }) => {
  test.setTimeout(210_000);
  const db = new Client({ connectionString: DATABASE, statement_timeout: 10_000 });
  await db.connect();

  const workspace = randomUUID();
  const subEvent = randomUUID();
  const roles: Array<{ key: RoleKey; role: "ADMIN" | "MEMBER"; canFinance: boolean; email: string }> = [
    { key: "PO", role: "ADMIN", canFinance: true, email: `demo_audit_po_${randomUUID()}@student.its.ac.id` },
    { key: "BPH", role: "ADMIN", canFinance: true, email: `demo_audit_bph_${randomUUID()}@student.its.ac.id` },
    { key: "KADIV", role: "ADMIN", canFinance: true, email: `demo_audit_kadiv_${randomUUID()}@student.its.ac.id` },
    { key: "KASUBDIV", role: "MEMBER", canFinance: true, email: `demo_audit_kasubdiv_${randomUUID()}@student.its.ac.id` },
    { key: "STAFF_AHLI", role: "MEMBER", canFinance: false, email: `demo_audit_expert_${randomUUID()}@student.its.ac.id` },
    { key: "STAFF", role: "MEMBER", canFinance: false, email: `demo_audit_staff_${randomUUID()}@student.its.ac.id` },
  ];

  const allResults: RouteAudit[] = [];

  try {
    await db.query("insert into public.workspaces (id, name) values ($1, 'DEMO Audit Matrix')", [workspace]);
    await db.query(
      "insert into public.event_sub_events (id, workspace_id, name, event_date) values ($1, $2, 'DEMO Audit Event', '2027-01-15')",
      [subEvent, workspace],
    );

    for (const actor of roles) {
      const context = await browser.newContext({ viewport: { width: 1366, height: 850 } });
      const page = await context.newPage();

      try {
        const userId = await signupAndLoginViaOtp(
          page,
          db,
          actor.email,
          workspace,
          actor.role,
          actor.key,
          actor.key === "STAFF" ? subEvent : null,
          actor.key === "PO",
        );

        // Seed data uji realistis berlabel DEMO memakai akun PO terverifikasi (+ BPH checker) agar setiap modul & pratinjau UI terisi nyata
        if (actor.key === "PO") {
          const checkerId = randomUUID();
          await db.query(
            "insert into auth.users (id, email, email_confirmed_at) values ($1, $2, now())",
            [checkerId, `demo_audit_checker_${checkerId}@student.its.ac.id`],
          );
          await db.query(
            "insert into public.workspace_members (workspace_id, user_id, role, position, sub_event_id) values ($1, $2, 'ADMIN', 'BPH', null)",
            [workspace, checkerId],
          );

          await db.query("begin");
          await db.query("set local role authenticated");
          await db.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: userId })]);
          const catSponsor = (await db.query("select public.finance_write($1, $2, $3, $4) as id", [
            workspace,
            "CATEGORY_CREATE",
            JSON.stringify({ name: "DEMO Sponsor & Mitra", kind: "INCOME" }),
            randomUUID(),
          ])).rows[0].id as string;
          const catProd = (await db.query("select public.finance_write($1, $2, $3, $4) as id", [
            workspace,
            "CATEGORY_CREATE",
            JSON.stringify({ name: "DEMO Produksi & Venue", kind: "EXPENSE" }),
            randomUUID(),
          ])).rows[0].id as string;
          const txSponsor = (await db.query("select public.finance_write($1, $2, $3, $4) as id", [
            workspace,
            "TRANSACTION_SUBMIT",
            JSON.stringify({
              category: catSponsor,
              amount: "18500000",
              day: "2026-12-20",
              note: "DEMO Termin 1 Sponsor Utama",
              receipt_url: "https://drive.google.com/file/d/1DemoReceiptAudit01/view",
            }),
            randomUUID(),
          ])).rows[0].id as string;
          const txApprovedExp = (await db.query("select public.finance_write($1, $2, $3, $4) as id", [
            workspace,
            "TRANSACTION_SUBMIT",
            JSON.stringify({
              category: catProd,
              amount: "4500000",
              day: "2026-12-21",
              note: "DEMO DP Venue & Perkap",
              receipt_url: "https://drive.google.com/file/d/1DemoReceiptAudit02/view",
            }),
            randomUUID(),
          ])).rows[0].id as string;
          await db.query("select public.finance_write($1, $2, $3, $4)", [
            workspace,
            "TRANSACTION_SUBMIT",
            JSON.stringify({
              category: catProd,
              amount: "3250000",
              day: "2026-12-22",
              note: "DEMO Sewa Sound & Panggung",
            }),
            randomUUID(),
          ]);
          const posMain = (await db.query("select public.event_hub_write($1, $2, $3, $4, $5) as id", [
            workspace,
            subEvent,
            "STATION_SAVE",
            JSON.stringify({ name: "DEMO Pos Registrasi Utama", location: "Plaza Dr. Angka ITS" }),
            randomUUID(),
          ])).rows[0].id as string;
          await db.query("select public.event_hub_write($1, $2, $3, $4, $5)", [
            workspace,
            subEvent,
            "STATION_CHECK",
            JSON.stringify({ id: posMain, ready: true }),
            randomUUID(),
          ]);
          await db.query("select public.event_hub_write($1, $2, $3, $4, $5)", [
            workspace,
            subEvent,
            "STATION_SAVE",
            JSON.stringify({ name: "DEMO Pos Lab FT-EIC", location: "Tower 2 Lt. 3" }),
            randomUUID(),
          ]);
          await db.query("select public.event_hub_write($1, $2, $3, $4, $5)", [
            workspace,
            subEvent,
            "RUNDOWN_SAVE",
            JSON.stringify({
              title: "DEMO Briefing Panitia & Cek Sound",
              start: "2027-01-15T07:00",
              end: "2027-01-15T08:00",
              station: posMain,
              note: "Pastikan HT channel 1 aktif.",
            }),
            randomUUID(),
          ]);
          await db.query("select public.event_hub_write($1, $2, $3, $4, $5)", [
            workspace,
            subEvent,
            "RUNDOWN_SAVE",
            JSON.stringify({
              title: "DEMO Open Gate & Registrasi Peserta",
              start: "2027-01-15T08:00",
              end: "2027-01-15T09:15",
              station: posMain,
            }),
            randomUUID(),
          ]);
          await db.query("select public.event_hub_write($1, $2, $3, $4, $5)", [
            workspace,
            subEvent,
            "TASK_SAVE",
            JSON.stringify({ title: "DEMO Verifikasi Meja Registrasi & QR", owner: userId, station: posMain }),
            randomUUID(),
          ]);
          await db.query("select public.vip_save($1, $2, $3)", [
            workspace,
            subEvent,
            JSON.stringify({
              name: "DEMO Prof. Keynote ITS",
              role: "Rektorat / Keynote Speaker",
              lo_name: "Dimas (LO)",
              status: "HOLDING_ROOM",
              location: "Ruang VIP Graha ITS",
            }),
          ]);
          await db.query("select public.docs_save($1, $2)", [
            workspace,
            JSON.stringify({
              action: "SAVE",
              kind: "DRIVE_FOLDER",
              title: "DEMO Master Drive",
              external_id: "1DemoAuditFolderId12345",
              url: "https://drive.google.com/drive/folders/1DemoAuditFolderId12345",
              sub_event_id: subEvent,
            }),
          ]);
          await db.query("select public.docs_save($1, $2)", [
            workspace,
            JSON.stringify({
              action: "SAVE",
              kind: "SPREADSHEET",
              title: "DEMO Master Rundown Sheet",
              external_id: "1DemoAuditSheetId67890",
              url: "https://docs.google.com/spreadsheets/d/1DemoAuditSheetId67890/edit",
              sub_event_id: subEvent,
            }),
          ]);
          await db.query("select public.feed_create($1, $2, $3)", [
            workspace,
            JSON.stringify({
              kind: "DELAY_ALERT",
              title: "DEMO Alert Audit",
              body: "Uji konfirmasi pos lapangan: open gate bergeser +10 menit karena hujan ringan.",
              sub_event_id: subEvent,
            }),
            randomUUID(),
          ]);
          await db.query("select public.feed_create($1, $2, $3)", [
            workspace,
            JSON.stringify({
              kind: "ANNOUNCEMENT",
              title: "DEMO Pengumuman Pusat Audit",
              body: "Pengumuman global resmi seluruh panitia ILITS 2028 untuk verifikasi halaman pusat.",
              is_global: true,
            }),
            randomUUID(),
          ]);
          await db.query("select public.service_request_create($1)", [
            JSON.stringify({
              target_workspace_id: workspace,
              source_workspace_id: workspace,
              category: "DESAIN",
              priority: "HIGH",
              title: "DEMO Poster & Logo Safari Faculty",
              description: "Uji tampilan antrean request lintas divisi untuk PO dan Staff.",
              due_date: "2027-01-20",
              brief_url: "https://drive.google.com/drive/folders/1DemoAuditBrief01",
            }),
          ]);
          await db.query("select public.ops_save($1, 'FORDA', $2)", [
            workspace,
            JSON.stringify({
              action: "SAVE",
              region_name: "DEMO Forda Audit",
              coordinator: "DEMO PIC",
              school_permit_status: "IN_PROGRESS",
              subsidy_status: "PROPOSED",
              target_participants: 150,
              confirmed_participants: 95,
            }),
          ]);
          await db.query("select public.ops_save($1, 'PERMIT', $2)", [
            workspace,
            JSON.stringify({
              action: "SAVE",
              sub_event_id: subEvent,
              unit_name: "DEMO Teknik Informatika (HMTC)",
              title: "DEMO Peminjaman Ruang & Lab Open Campus",
              pic_name: "DEMO Nadia",
              stage: "DIRMAWA",
              target_date: "2027-01-10",
            }),
          ]);
          await db.query("select public.ops_save($1, 'SPONSOR', $2)", [
            workspace,
            JSON.stringify({
              action: "SAVE",
              sponsor_name: "DEMO PT Mitra Teknologi",
              tier_label: "Platinum",
              obligation: "Logo backdrop utama + 3x ad-libs MC",
              pic_name: "DEMO Rizky",
              status: "PROSES",
              transaction_id: txSponsor,
            }),
          ]);
          await db.query("select public.ops_venue_save($1, $2)", [
            workspace,
            JSON.stringify({
              faculty_code: "FTEIC",
              department_name: "DEMO Teknik Informatika",
              hmd_name: "HMTC",
              study_programs: ["S1 Teknik Informatika", "S1 Rekayasa Kecerdasan Artifisial"],
              sub_event_type: "SAFARI_FACULTY",
              primary_room: "DEMO Auditorium Tower 2",
              backup_room: "IF-105",
              capacity: 120,
              max_group_capacity: 40,
              can_enter_lab: true,
              requires_ppe: false,
              toa_available: true,
              maps_url: "https://maps.app.goo.gl/DemoTower2Audit",
              red_zone_notes: "Area server Lt. 3 terlarang bagi non-warga departemen.",
              survey_status: "FIKSASI",
            }),
          ]);
          await db.query("select public.ops_assistance_save($1, $2)", [
            workspace,
            JSON.stringify({
              record_type: "STAKEHOLDER",
              role_type: "DOSEN_ODL",
              full_name_with_title: "Dr. DEMO Pemateri ODL, M.T.",
              faculty_code: "FTEIC",
              department_or_org: "Teknik Informatika",
              sub_event_type: "ODL",
              contact_status: "KONFIRMASI_HADIR",
              invitation_letter_url: "https://drive.google.com/file/d/1DemoUndanganAudit/view",
              material_ppt_url: "https://www.canva.com/design/DAGDemoAuditPpt/view",
              backup_speaker_available: true,
              prepost_quiz_url: "https://app.wooclap.com/ILITSAUDIT",
              quiz_ready: true,
            }),
          ]);
          await db.query("select public.finance_disbursement_save($1, $2)", [
            workspace,
            JSON.stringify({
              sub_event_label: "Safari Faculty",
              item_name: "DEMO Perlengkapan Audit SPJ",
              purchase_category: "NON_PKP",
              purchase_channel: "ONLINE",
              spj_checklist: {
                has_gps_activity_photo: true,
                has_gps_item_photo: true,
                has_courier_tracking_photo: true,
                has_online_invoice: true,
              },
              disbursement_method: "REIMBURSE",
              planned_rab_amount: "1200000",
              requested_amount: "950000",
              realized_amount: "950000",
              documents_verified: true,
              status: "SETTLED",
            }),
          ]);
          await db.query("select public.meeting_create($1)", [
            JSON.stringify({
              workspace_id: workspace,
              title: "DEMO Rapat Pleno Audit",
              agenda: "Verifikasi kesiapan pos, rapat QR, dan laporan kinerja.",
              location: "Ruang Pleno SCC ITS",
              starts_at: "2027-01-14T19:00",
            }),
          ]);
          await db.query("select public.meeting_availability_save($1, $2)", [
            workspace,
            JSON.stringify([
              { day_of_week: 3, hour_slot: 19, status: "FREE_TIME" },
              { day_of_week: 5, hour_slot: 20, status: "FREE_TIME" },
              { day_of_week: 1, hour_slot: 9, status: "AKADEMIK" },
            ]),
          ]);
          await db.query("select public.event_field_zone_save($1, $2, $3)", [
            workspace,
            subEvent,
            JSON.stringify({
              zone_code: "WILAYAH-1",
              zone_name: "DEMO Klaster SI & IF — Tower 2",
              plan_variant: "PLAN_A",
              is_active_plan: true,
              departments: ["Teknik Informatika", "Sistem Informasi"],
              pic_label: "DEMO Korwil 1",
              contingency_notes: "Plan B: pindah indoor TW3 + Tinkercad",
            }),
          ]);
          await db.query("select public.event_mobilization_save($1, $2, $3)", [
            workspace,
            subEvent,
            JSON.stringify({
              wave_order: 1,
              corridor_side: "KANAN",
              faculty_code: "FTEIC",
              department_count: 6,
              origin_point: "DEMO Tower 2 ITS",
              destination_point: "Graha ITS / Final Show",
              transport_mode: "KERKIL",
              vehicle_units: 3,
              scheduled_start: "14:30 WIB",
              scheduled_end: "14:50 WIB",
              status: "BELUM_BERANGKAT",
            }),
          ]);
          await db.query("select public.event_playbook_save($1, $2, $3)", [
            workspace,
            subEvent,
            JSON.stringify({
              category: "NARASUMBER",
              trigger_scenario: "DEMO Dosen ODL terlambat > 10 menit tanpa kabar",
              severity: "CRITICAL",
              owner_division: "PR + HMD",
              mitigation_steps: "1. Aktifkan pembicara backup HMD.\n2. MC buka Pre-Test Wooclap.",
              escalation_contact_role: "Korlap ODL",
            }),
          ]);
          await db.query("select public.recruitment_lgd_code_save($1)", [
            JSON.stringify({
              workspace_id: workspace,
              day_label: "Hari 1 · Sabtu",
              question_code: "LGD-D1-A",
              prompt_summary: "DEMO Studi kasus mitigasi kepadatan peserta Safari Faculty.",
              criteria_json: [
                { key: "analysis", label: "Analisis Masalah", scale_min: 1, scale_max: 4 },
                { key: "teamwork", label: "Kolaborasi Tim", scale_min: 1, scale_max: 4 },
              ],
              is_active: true,
            }),
          ]);
          await db.query("select public.recruitment_candidate_save($1)", [
            JSON.stringify({
              target_workspace_id: workspace,
              full_name: "DEMO Kandidat Oprec Audit",
              nrp: "5025261001",
              department: "Teknik Informatika",
              batch_year: "2026",
              stage: "INTERVIEW",
              berkas_score: 86.5,
              berkas_status: "LOLOS_BERKAS",
              division_asset_notes: "DEMO Laptop editing tersedia",
              lgd_code: "LGD-D1-A",
              allocation_status: "DIPEREBUTKAN",
              onboarding_rsvp: "BELUM_KONFIRMASI",
              recommendation: "RECOMMEND",
              score_commitment: 5,
              score_communication: 4,
              score_skill: 4,
              score_teamwork: 5,
              minutes_notes: "Uji tampilan notulensi wawancara Oprec pada audit UI.",
            }),
          ]);
          await db.query("commit");

          // Setujui pemasukan sponsor & DP venue lewat admin kedua (maker-checker) agar grafik kas & saldo terisi
          await db.query("begin");
          await db.query("set local role authenticated");
          await db.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: checkerId })]);
          await db.query("select public.finance_write($1, $2, $3, $4)", [
            workspace,
            "APPROVE",
            JSON.stringify({ id: txSponsor }),
            randomUUID(),
          ]);
          await db.query("select public.finance_write($1, $2, $3, $4)", [
            workspace,
            "APPROVE",
            JSON.stringify({ id: txApprovedExp }),
            randomUUID(),
          ]);
          await db.query("commit");

          // Muat ulang /workspace setelah seed agar strip Ringkasan Eksekutif tampil dengan angka nyata untuk pratinjau UI
          await page.reload({ waitUntil: "networkidle" });
          await page.screenshot({ path: "test-results/layout/preview-02-workspace-hub.png", fullPage: true, timeout: 8000 });
        }

        // 1. Workspace Overview
        const overview = await auditStep(page, actor.key, "overview", /DEMO Audit Matrix/, async () => {
          await page.getByRole("main").getByRole("link", { name: /DEMO Audit Matrix/ }).first().click();
        });
        allResults.push(overview);
        if (actor.key === "PO") {
          await page.screenshot({ path: "test-results/layout/preview-03-org-overview.png", fullPage: true, timeout: 8000 });
        }

        // Bukti mekanis Point 1: ukur posisi Y tiap tautan sidebar sebelum vs sesudah hover pada PO
        if (actor.key === "PO") {
          const navLinks = page.locator("nav.rail-nav a");
          const count = await navLinks.count();
          const beforeY: number[] = [];
          for (let i = 0; i < count; i++) {
            const box = await navLinks.nth(i).boundingBox();
            beforeY.push(box?.y ?? -1);
          }
          await page.locator("aside.workspace-rail").hover();
          await page.waitForTimeout(350);
          const afterY: number[] = [];
          for (let i = 0; i < count; i++) {
            const box = await navLinks.nth(i).boundingBox();
            afterY.push(box?.y ?? -1);
          }
          const maxDeltaY = Math.max(...beforeY.map((y, idx) => Math.abs(afterY[idx] - y)));
          console.log("[sidebar-hover-proof]", JSON.stringify({ linkCount: count, beforeY, afterY, maxDeltaY }));
          expect(maxDeltaY).toBeLessThanOrEqual(0.5);
          await page.mouse.move(700, 100);
          await page.waitForTimeout(300);

          // Bukti mekanis Fixed Sidebar Scroll: pada desktop 1366x900, aside.workspace-rail tetap terkunci saat halaman discroll
          await page.setViewportSize({ width: 1366, height: 900 });
          await page.waitForTimeout(150);
          let openedDetailsCount = 0;
          const closedSummaries = page.locator("main details:not([open]) > summary");
          while (
            openedDetailsCount < 8
            && (await page.evaluate(() => document.documentElement.scrollHeight < window.innerHeight + 450))
            && (await closedSummaries.count()) > 0
          ) {
            await closedSummaries.first().click();
            openedDetailsCount++;
            await page.waitForTimeout(80);
          }
          await page.evaluate(() => window.scrollTo(0, 0));
          await page.waitForTimeout(100);
          const railBeforeScroll = await page.locator("aside.workspace-rail").boundingBox();
          expect(railBeforeScroll).not.toBeNull();
          const scrolledY = await page.evaluate(() => {
            window.scrollTo(0, 400);
            return window.scrollY;
          });
          await page.waitForTimeout(150);
          const railAfterScroll = await page.locator("aside.workspace-rail").boundingBox();
          expect(railAfterScroll).not.toBeNull();
          const scrollDeltaY = Math.abs((railAfterScroll?.y ?? -1) - (railBeforeScroll?.y ?? -1));
          console.log("[sidebar-scroll-proof]", JSON.stringify({
            beforeY: railBeforeScroll?.y,
            afterY: railAfterScroll?.y,
            scrolledY,
            scrollDeltaY,
          }));
          expect(scrolledY).toBeGreaterThan(100);
          expect(scrollDeltaY).toBeLessThanOrEqual(1.5);
          await page.evaluate(() => {
            window.scrollTo(0, 0);
            for (const el of document.querySelectorAll("main details[open]")) {
              el.removeAttribute("open");
            }
          });
          await page.setViewportSize({ width: 1366, height: 850 });
          await page.waitForTimeout(120);
        }

        const rail = page.getByRole("navigation", { name: "Workspace organisasi" });

        // 2. Keuangan (PO, BPH, KADIV, KASUBDIV dapat akses penuh; STAFF_AHLI & STAFF diblokir total)
        if (actor.canFinance) {
          await expect(rail.getByRole("link", { name: "Keuangan" })).toBeVisible();
          const finance = await auditStep(page, actor.key, "keuangan", /Keuangan/, async () => {
            await rail.getByRole("link", { name: "Keuangan" }).click();
          });
          allResults.push(finance);
          await expect(page.getByRole("navigation", { name: "Modul keuangan" })).toBeVisible();
          const financeDisb = await auditStep(page, actor.key, "keuangan-pengajuan-spj", /Keuangan/, async () => {
            await page.getByRole("navigation", { name: "Modul keuangan" }).getByRole("link", { name: "Pengajuan Dana & SPJ" }).click();
          });
          allResults.push(financeDisb);
          await expect(page.getByRole("heading", { name: /Pengajuan Dana/i })).toBeVisible();
          if (actor.key === "PO") {
            await movePointerOffRailAndAssertCollapsed(page, "preview-04-finance");
            await page.screenshot({ path: "test-results/layout/preview-04-finance.png", fullPage: true, timeout: 8000 });
          }
        } else {
          await expect(rail.getByRole("link", { name: "Keuangan" })).toHaveCount(0);
          await expect(page.getByText("Saldo berjalan")).toHaveCount(0);
          const financeBlocked = await auditStep(page, actor.key, "keuangan-blocked", /DEMO Audit Matrix/, async () => {
            await page.goto(`/workspace/${workspace}/finance`);
          });
          allResults.push(financeBlocked);
          expect(new URL(page.url()).pathname).toBe(`/workspace/${workspace}`);
          await expect(rail.getByRole("link", { name: "Keuangan" })).toHaveCount(0);
          await expect(page.getByText("Saldo berjalan")).toHaveCount(0);
          await expect(page.getByRole("navigation", { name: "Modul keuangan" })).toHaveCount(0);
        }

        // 3. Event Hub
        const eventHub = await auditStep(page, actor.key, "event-hub", /DEMO Audit Event/, async () => {
          if (actor.canFinance) {
            await rail.getByRole("link", { name: "Ringkasan Unit" }).click();
            await expect(page.getByRole("heading", { name: "DEMO Audit Matrix" })).toBeVisible();
          }
          await page.getByRole("list").getByRole("link", { name: /DEMO Audit Event/ }).click();
        });
        allResults.push(eventHub);
        if (actor.key === "PO") {
          await page.screenshot({ path: "test-results/layout/preview-05-event-hub.png", fullPage: true, timeout: 8000 });
        }

        // 4. Dokumen & Sheets
        const docs = await auditStep(page, actor.key, "docs", /Dokumen/, async () => {
          await rail.getByRole("link", { name: "Dokumen" }).click();
        });
        allResults.push(docs);
        if (actor.key === "PO") {
          await movePointerOffRailAndAssertCollapsed(page, "preview-06-docs");
          await page.screenshot({ path: "test-results/layout/preview-06-docs.png", fullPage: true, timeout: 8000 });
        }

        // 5. Pengumuman & Feed Unit
        const feed = await auditStep(page, actor.key, "feed", /Pengumuman/, async () => {
          await rail.getByRole("link", { name: "Feed Unit" }).click();
        });
        allResults.push(feed);
        if (actor.key === "PO") {
          await movePointerOffRailAndAssertCollapsed(page, "preview-07-feed");
          await page.screenshot({ path: "test-results/layout/preview-07-feed.png", fullPage: true, timeout: 8000 });
        }

        // 6. Koordinasi Ops & Estafet
        const ops = await auditStep(page, actor.key, "ops", /Koordinasi/, async () => {
          await rail.getByRole("link", { name: "Koordinasi Ops" }).click();
        });
        allResults.push(ops);
        if (actor.key === "PO") {
          await movePointerOffRailAndAssertCollapsed(page, "preview-08-ops");
          await page.screenshot({ path: "test-results/layout/preview-08-ops.png", fullPage: true, timeout: 8000 });
          await page.getByRole("tab", { name: /Sponsor/i }).click();
          await page.waitForTimeout(150);
          await page.screenshot({ path: "test-results/layout/preview-09-ops-sponsor.png", fullPage: true, timeout: 8000 });
        }

        // 7. AI Copilot
        const copilot = await auditStep(page, actor.key, "copilot", /AI Copilot/, async () => {
          await rail.getByRole("link", { name: "AI Copilot" }).click();
        });
        allResults.push(copilot);
        if (actor.key === "PO") {
          await movePointerOffRailAndAssertCollapsed(page, "preview-10-copilot");
          await page.screenshot({ path: "test-results/layout/preview-10-copilot.png", fullPage: true, timeout: 8000 });
        }

        // Bukti mekanis Isu #1: pastikan indikator loading tipis useLinkStatus benar-benar muncul saat
        // respons RSC dingin (belum tersimpan di Router Cache) tertahan, tidak nge-blank, lalu hilang setelah selesai.
        if (actor.key === "PO") {
          await rail.getByRole("link", { name: "Keuangan" }).click();
          await expect(page.getByRole("navigation", { name: "Modul keuangan" })).toBeVisible();
          let releaseRoute: () => void = () => {};
          let intercepted = false;
          const delayHandler = async (route: Parameters<Parameters<Page["route"]>[1]>[0]) => {
            if (!intercepted && route.request().url().includes("_rsc=")) {
              intercepted = true;
              await new Promise<void>((resolve) => {
                releaseRoute = resolve;
                setTimeout(resolve, 4_000);
              });
            }
            await route.continue();
          };
          await page.route(`**/workspace/${workspace}/finance*view=laporan*`, delayHandler);
          try {
            const clickPromise = page
              .getByRole("navigation", { name: "Modul keuangan" })
              .getByRole("link", { name: /Anggaran, Iuran & LPJ|Laporan/i })
              .click();
            await expect(page.locator('[data-route-loading="true"]')).toBeVisible({ timeout: 5_000 });
            const mainVisibleWhilePending = await page.locator("main h1").first().isVisible();
            expect(mainVisibleWhilePending).toBe(true);
            releaseRoute();
            await clickPromise;
            await expect(page.getByRole("heading", { name: "Laporan kas" })).toBeVisible();
            await expect(page.locator('[data-route-loading="true"]')).toHaveCount(0);
            console.log("[route-loading-proof]", JSON.stringify({
              routeProgressShown: true,
              mainVisibleWhilePending,
              routeProgressCleared: true,
            }));
          } finally {
            releaseRoute();
            await page.unroute(`**/workspace/${workspace}/finance*view=laporan*`, delayHandler);
          }

          // 8–13. Halaman Lintas Divisi untuk PO (0 error, 0 failed request, 0px overflow)
          await expect(
            page.getByRole("navigation", { name: "Workspace organisasi" }).getByRole("link", { name: /Oprec & Penilaian/i }),
          ).toHaveCount(1);

          const announcementsPo = await auditStep(page, actor.key, "announcements", /Pengumuman Panitia/, async () => {
            await page.goto("/workspace/announcements");
          });
          allResults.push(announcementsPo);

          const requestsPo = await auditStep(page, actor.key, "requests", /Request Lintas Divisi/, async () => {
            await page.goto("/workspace/requests");
          });
          allResults.push(requestsPo);

          const meetingsPo = await auditStep(page, actor.key, "meetings", /Rapat QR & Notulensi/, async () => {
            await page.goto("/workspace/meetings");
          });
          allResults.push(meetingsPo);

          const timelinePo = await auditStep(page, actor.key, "timeline", /Timeline & Radar Beban/, async () => {
            await page.goto("/workspace/timeline");
          });
          allResults.push(timelinePo);

          const reportsPo = await auditStep(page, actor.key, "reports", /Laporan Kinerja/, async () => {
            await page.goto("/workspace/reports");
          });
          allResults.push(reportsPo);
          await expect(page.getByText("Kesehatan Kas & Realisasi Anggaran")).toBeVisible();

          const recruitmentPo = await auditStep(page, actor.key, "recruitment", /Oprec & Penilaian Staff/, async () => {
            await page.goto("/workspace/recruitment");
          });
          allResults.push(recruitmentPo);

          // Pratinjau Mode Baca Offline PWA (snapshot Event Hub sudah tersimpan di localStorage) & tampilan mobile 390px
          await page.goto("/offline.html", { waitUntil: "networkidle" });
          await page.waitForTimeout(200);
          await page.screenshot({ path: "test-results/layout/preview-11-offline.png", fullPage: true, timeout: 8000 });

          // Cek 4 viewport wajib (320px, 390px, 1024px, 1366px) tanpa horizontal overflow di seluruh modul upgrade (Migrasi 28–34)
          for (const width of [320, 390, 1024, 1366]) {
            await page.setViewportSize({ width, height: 850 });
            for (const targetUrl of [
              "/workspace",
              "/workspace/timeline",
              "/workspace/requests",
              `/workspace/${workspace}/finance?view=pengajuan`,
              `/workspace/${workspace}/ops?tab=ruangan`,
              `/workspace/${workspace}/ops?tab=asistensi`,
              `/workspace/${workspace}/events/${subEvent}?view=rundown`,
              `/workspace/${workspace}/events/${subEvent}?view=lapangan`,
              `/workspace/${workspace}/events/${subEvent}?view=tugas`,
              `/workspace/${workspace}/events/${subEvent}?view=kpi`,
              `/workspace/${workspace}/events/${subEvent}?view=playbook`,
              "/workspace/meetings",
              "/workspace/reports",
              "/workspace/recruitment",
            ]) {
              await page.goto(targetUrl, { waitUntil: "networkidle" });
              const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
              expect(overflow, `Viewport ${width}px pada ${targetUrl} tidak boleh overflow`).toBeLessThanOrEqual(0);
            }
          }

          await page.setViewportSize({ width: 390, height: 850 });
          await page.goto(`/workspace/${workspace}`, { waitUntil: "networkidle" });
          await expect(page.getByRole("navigation", { name: "Navigasi bawah mobile" })).toBeVisible();
          await page.screenshot({ path: "test-results/layout/preview-12-mobile-overview.png", fullPage: true, timeout: 8000 });
        } else if (actor.key === "KASUBDIV") {
          await expect(
            page.getByRole("navigation", { name: "Workspace organisasi" }).getByRole("link", { name: /Oprec & Penilaian/i }),
          ).toHaveCount(1);

          const recruitmentKasubdiv = await auditStep(page, actor.key, "recruitment", /Oprec & Penilaian Staff/, async () => {
            await page.goto("/workspace/recruitment");
          });
          allResults.push(recruitmentKasubdiv);
          await expect(page.getByRole("tab", { name: /4\. Penilaian & Farewell/i })).toBeVisible();
        } else if (actor.key === "STAFF_AHLI") {
          const recruitmentStaffAhli = await auditStep(page, actor.key, "recruitment", /Oprec & Penilaian Staff/, async () => {
            await page.goto("/workspace/recruitment");
          });
          allResults.push(recruitmentStaffAhli);
          await expect(page.getByRole("tab", { name: /2\. Interview & Kode LGD/i })).toBeVisible();
          await expect(page.getByRole("tab", { name: /4\. Penilaian & Farewell/i })).toHaveCount(0);
        } else if (actor.key === "STAFF") {
          // Pastikan tautan Oprec & Penilaian tidak dirender di sidebar untuk Staff biasa
          const staffRail = page.getByRole("navigation", { name: "Workspace organisasi" });
          await expect(staffRail.getByRole("link", { name: /Oprec & Penilaian/i })).toHaveCount(0);

          // 8–13. Halaman Lintas Divisi untuk Staff biasa (0 error, 0 failed request, 0px overflow, isolasi Keuangan & Oprec)
          const announcementsStaff = await auditStep(page, actor.key, "announcements", /Pengumuman Panitia/, async () => {
            await page.goto("/workspace/announcements");
          });
          allResults.push(announcementsStaff);

          const requestsStaff = await auditStep(page, actor.key, "requests", /Request Lintas Divisi/, async () => {
            await page.goto("/workspace/requests");
          });
          allResults.push(requestsStaff);

          const meetingsStaff = await auditStep(page, actor.key, "meetings", /Rapat QR & Notulensi/, async () => {
            await page.goto("/workspace/meetings");
          });
          allResults.push(meetingsStaff);

          const timelineStaff = await auditStep(page, actor.key, "timeline", /Timeline & Radar Beban/, async () => {
            await page.goto("/workspace/timeline");
          });
          allResults.push(timelineStaff);

          const reportsStaff = await auditStep(page, actor.key, "reports", /Laporan Kinerja/, async () => {
            await page.goto("/workspace/reports");
          });
          allResults.push(reportsStaff);
          await expect(page.getByText("Kesehatan Kas & Realisasi Anggaran")).toHaveCount(0);

          // Navigasi langsung ke /workspace/recruitment oleh Staff biasa wajib redirect bersih ke /workspace
          const recruitmentBlockedStaff = await auditStep(page, actor.key, "recruitment-blocked", /Halo,|Workspace panitia/i, async () => {
            await page.goto("/workspace/recruitment");
          });
          allResults.push(recruitmentBlockedStaff);
          expect(new URL(page.url()).pathname).toBe("/workspace");
          await expect(page.getByRole("link", { name: /Oprec & Penilaian/i })).toHaveCount(0);
        }
      } finally {
        await context.close();
      }
    }

    console.log("[role-audit-summary]", JSON.stringify(allResults));

    for (const row of allResults) {
      expect(row.consoleErrors, `${row.role}/${row.module} consoleErrors`).toEqual([]);
      expect(row.pageErrors, `${row.role}/${row.module} pageErrors`).toEqual([]);
      expect(row.httpErrors, `${row.role}/${row.module} httpErrors`).toEqual([]);
      expect(row.prefetchRequests, `${row.role}/${row.module} prefetchRequests`).toBe(0);
      expect(row.pendingAtEnd, `${row.role}/${row.module} pendingAtEnd`).toBe(0);
      expect(row.blankMutations, `${row.role}/${row.module} blankMutations`).toBe(0);
      expect(row.scrollOverflowPx, `${row.role}/${row.module} scrollOverflowPx`).toBe(0);
    }
  } finally {
    await db.end();
  }
});
