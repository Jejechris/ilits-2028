import { expect, test } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { Client } from "pg";

const mailpit = "http://127.0.0.1:24324";
const apiUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const publicKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!;

test("Auth menolak domain luar langsung di GoTrue", async () => {
  const auth = createClient(apiUrl, publicKey).auth;
  const { error } = await auth.signInWithOtp({ email: "demo_other@example.test" });
  expect(error?.message).toContain("student.its.ac.id");
});

test("Aktivasi OTP + password, login NRP + password, isolasi workspace, Keuangan, Event Hub, dan blokir Staff", async ({ page }) => {
  test.setTimeout(90_000);
  const email = `demo_kadiv_${randomUUID()}@student.its.ac.id`;
  const permittedWorkspace = randomUUID();
  const foreignWorkspace = randomUUID();
  const db = new Client({ connectionString: process.env.TEST_DATABASE_URL, statement_timeout: 7000 });
  await db.connect();

  const failedResponses: string[] = [];
  const recentResponses: string[] = [];
  const consoleMessages: string[] = [];
  const rscResponses: string[] = [];
  const pendingRequests = new Map<unknown, string>();
  page.on("pageerror", (err) => console.error("[pageerror]", err.message));
  page.on("console", (msg) => {
    if (msg.type() === "error" || msg.type() === "warning") {
      consoleMessages.push(`[${msg.type()}] ${msg.text()}`);
    }
  });
  page.on("request", (req) => pendingRequests.set(req, `${req.method()} ${req.url()}`));
  page.on("requestfinished", (req) => pendingRequests.delete(req));
  page.on("requestfailed", (req) => {
    pendingRequests.delete(req);
    failedResponses.push(`FAILED ${req.method()} ${req.url()} (${req.failure()?.errorText ?? "unknown"})`);
  });
  page.on("response", (res) => {
    const entry = `${res.status()} ${res.request().method()} ${res.url()}`;
    recentResponses.push(entry);
    if (recentResponses.length > 15) recentResponses.shift();
    if (res.status() >= 400) failedResponses.push(entry);
    if (res.url().includes("_rsc=")) {
      const reqHeaders = res.request().headers();
      const ct = res.headers()["content-type"] ?? "";
      void res.text().then((body) => {
        const clean = body.replace(/\s+/g, " ");
        rscResponses.push(
          `${res.status()} ${res.url()} [ct=${ct}, prefetch=${reqHeaders["next-router-prefetch"] ?? "0"}, len=${body.length}] ${clean.slice(0, 120)} ... ${clean.slice(-160)}`,
        );
        if (rscResponses.length > 6) rscResponses.shift();
      }).catch(() => {});
    }
  });

  try {
    await page.goto("/workspace");
    await expect(page).toHaveURL(/\/login$/);
    await page.getByRole("tab", { name: /Aktivasi/i }).click();
    await page.getByLabel("Email mahasiswa ITS atau NRP").fill("demo_wrong@example.test");
    await page.getByRole("button", { name: "Kirim kode masuk" }).click();
    await expect(page.locator("form").getByRole("alert")).toBeFocused();
    await expect(page.getByLabel("Email mahasiswa ITS atau NRP")).toHaveValue("demo_wrong@example.test");
    await page.screenshot({ path: "test-results/layout/login-desktop.png", timeout: 8000 });
    await page.setViewportSize({ width: 390, height: 850 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
    await page.screenshot({ path: "test-results/layout/login-mobile.png", timeout: 8000 });
    await page.setViewportSize({ width: 1366, height: 850 });
    await page.getByLabel("Email mahasiswa ITS atau NRP").fill(email);
    await page.getByRole("button", { name: "Kirim kode masuk" }).click();
    await expect(page.getByRole("status")).toContainText("Kode masuk dikirim");

    let code: string | undefined;
    await expect.poll(async () => {
      const inbox = await (await fetch(`${mailpit}/api/v1/search?query=${encodeURIComponent(`to:${email}`)}`)).json();
      const message = inbox.messages?.[0];
      if (!message) return undefined;
      const detail = await (await fetch(`${mailpit}/api/v1/message/${message.ID}`)).json();
      code = detail.Text?.match(/\b\d{6}\b/)?.[0] ?? detail.HTML?.match(/\b\d{6}\b/)?.[0];
      return code;
    }).toMatch(/^\d{6}$/);

    const user = await db.query("select id from auth.users where email = $1", [email]);
    expect(user.rowCount).toBe(1);
    await db.query("insert into public.workspaces (id, name) values ($1, $2), ($3, $4)", [
      permittedWorkspace, "DEMO Operasional",
      foreignWorkspace, "DEMO Workspace Lain",
    ]);
    await db.query("insert into public.workspace_members (workspace_id, user_id, role, position) values ($1, $2, 'ADMIN', 'KADIV')", [
      permittedWorkspace, user.rows[0].id,
    ]);

    await page.getByLabel("Kode verifikasi").fill(code!);
    await page.getByRole("button", { name: "Verifikasi dan lanjut" }).click();
    await expect(page).toHaveURL(/\/setup-password$/);
    await page.getByLabel("Nama lengkap", { exact: true }).fill("DEMO Jesen PO");
    await page.getByLabel("Password baru", { exact: true }).fill("Ilits2028!Aman");
    await page.getByLabel("Konfirmasi password", { exact: true }).fill("Ilits2028!Aman");
    await page.getByRole("button", { name: /Simpan/i }).click();
    await expect(page).toHaveURL(/\/workspace$/);
    await expect(page.getByText("DEMO Jesen PO").first()).toBeVisible();
    await expect(page.getByText("DEMO Operasional").first()).toBeVisible();
    await expect(page.getByText("Kadiv").first()).toBeVisible();
    await expect(page.getByText("DEMO Workspace Lain")).toHaveCount(0);
    await page.getByRole("link", { name: "Lewati ke konten" }).focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("main")).toBeFocused();
    console.log("OTP aktivasi + setup profil/password selesai dan workspace dimuat.");

    // Uji login harian tanpa OTP menggunakan Username (NRP saja, tanpa @student.its.ac.id) + Password
    await page.getByRole("button", { name: /Menu akun dan keluar/i }).click();
    await page.getByRole("button", { name: "Keluar" }).click();
    await expect(page).toHaveURL(/\/login$/);
    const usernamePrefix = email.split("@")[0];
    await page.getByLabel("Username (NRP) atau Email ITS").fill(usernamePrefix);
    await page.getByLabel("Password", { exact: true }).fill("Ilits2028!Aman");
    await page.getByRole("button", { name: "Masuk", exact: true }).click();
    await expect(page).toHaveURL(/\/workspace$/);
    await expect(page.getByText("DEMO Operasional").first()).toBeVisible();
    await expect(page.getByText("DEMO Jesen PO").first()).toBeVisible();
    console.log("Login ulang via Username (NRP) + Password tanpa OTP berhasil.");

    await db.query("begin");
    try {
      await db.query("set local role authenticated");
      await db.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: user.rows[0].id })]);
      const visible = await db.query("select id from public.workspaces order by id");
      expect(visible.rows).toEqual([{ id: permittedWorkspace }]);
    } finally {
      await db.query("rollback");
    }

    await page.getByRole("main").getByRole("link", { name: /DEMO Operasional/ }).first().click();
    await page.getByRole("navigation", { name: "Workspace organisasi" }).getByRole("link", { name: "Keuangan" }).click();
    await expect(page.getByRole("heading", { name: "Keuangan" })).toBeVisible();
    await page.getByRole("navigation", { name: "Modul keuangan" }).getByRole("link", { name: /Anggaran, Iuran & LPJ/i }).click();
    await page.getByRole("link", { name: "Kategori", exact: true }).click();
    await page.getByRole("button", { name: "Tambah kategori", exact: true }).click();
    const catDialog = page.getByRole("dialog");
    await catDialog.getByLabel("Nama", { exact: true }).fill("DEMO Sponsor");
    await catDialog.getByLabel("Jenis transaksi").selectOption("INCOME");
    await catDialog.getByRole("button", { name: "Tambah kategori", exact: true }).click();
    await expect(page.getByRole("list").getByText("DEMO Sponsor", { exact: true })).toBeVisible();
    console.log("Kategori tersimpan melalui formulir.");

    await page.getByRole("navigation", { name: "Modul keuangan" }).getByRole("link", { name: /Buku Kas & Approval/i }).click();
    await expect(page.getByRole("heading", { name: "Transaksi", exact: true })).toBeVisible();
    await expect(page.getByLabel("Kategori", { exact: true })).toHaveCount(0);
    await page.getByRole("button", { name: "Pengajuan baru" }).click();
    const txDialog = page.getByRole("dialog");
    await txDialog.getByLabel("Kategori", { exact: true }).selectOption({ label: "DEMO Sponsor · Pemasukan" });
    await txDialog.getByLabel("Nominal (Rp)").fill("0");
    await txDialog.getByLabel("Tanggal transaksi").fill("2026-12-05");
    await txDialog.getByLabel("Keterangan").fill("DEMO Pengajuan sponsor");
    await txDialog.getByRole("button", { name: "Ajukan transaksi", exact: true }).click();
    await expect(txDialog.locator("form").getByRole("alert")).toBeFocused();
    await expect(txDialog.getByLabel("Keterangan")).toHaveValue("DEMO Pengajuan sponsor");
    await expect(txDialog.getByLabel("Tanggal transaksi")).toHaveValue("2026-12-05");
    await txDialog.getByLabel("Nominal (Rp)").fill("250000,50");
    await txDialog.getByRole("button", { name: "Ajukan transaksi", exact: true }).click();
    await expect(page).toHaveURL(/\?view=transaksi$/);
    await page.waitForLoadState("networkidle");
    const entry = page.getByRole("listitem").filter({ hasText: "DEMO Pengajuan sponsor" });
    await expect(entry.getByText("Menunggu admin lain.")).toBeVisible();
    await expect(entry.getByRole("button", { name: "Setujui", exact: true })).toHaveCount(0);
    console.log("Pengajuan tersimpan sebagai transaksi menunggu persetujuan.");

    await expect(page.getByLabel("Kategori", { exact: true })).toHaveCount(0);

    for (const width of [320, 390, 1366]) {
      await page.setViewportSize({ width, height: 850 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
      await page.screenshot({ path: `test-results/layout/finance-${width}.png`, timeout: 8000 });
      console.log(`Tampilan keuangan ${width}px terverifikasi.`);
    }

    const newMember = randomUUID();
    const newEmail = `demo_staff_${newMember}@student.its.ac.id`;
    await db.query("insert into auth.users (id, email, email_confirmed_at) values ($1, $2, now())", [newMember, newEmail]);
    await page.getByRole("link", { name: "Beranda workspace" }).click();
    await expect(page.getByRole("heading", { name: "DEMO Operasional" })).toBeVisible();

    const subEvent = page.locator("details.team-panel").filter({ hasText: "Tambah sub-event" });
    await subEvent.locator("summary").click();
    await subEvent.getByLabel("Nama sub-event").fill("DEMO Safari");
    const [subEventResponse] = await Promise.all([
      page.waitForResponse((res) => res.request().method() === "POST" && res.url().includes("/workspace/")),
      subEvent.getByRole("button", { name: "Tambah sub-event" }).click(),
    ]);
    expect(subEventResponse.ok()).toBeTruthy();
    const eventLink = page.getByRole("list").getByRole("link", { name: /DEMO Safari/ }).first();
    await expect(eventLink.or(subEvent.getByRole("alert"))).toBeVisible();
    await expect(subEvent.getByRole("alert")).toHaveCount(0);
    await expect(eventLink).toBeVisible();
    await page.waitForLoadState("networkidle");

    await page.getByRole("tab", { name: /Anggota & Roster/i }).click();
    const invite = page.locator("details.team-panel").filter({ hasText: "Tambah anggota" });
    await invite.locator("summary").click();
    await invite.getByLabel("Email ITS anggota").fill(newEmail);
    await invite.getByLabel("Jabatan", { exact: true }).selectOption("STAFF");
    await invite.getByLabel("Sub-event penugasan").selectOption({ label: "DEMO Safari" });
    const [inviteResponse] = await Promise.all([
      page.waitForResponse((res) => res.request().method() === "POST" && res.url().includes("/workspace/")),
      invite.getByRole("button", { name: "Tambah anggota" }).click(),
    ]);
    expect(inviteResponse.ok()).toBeTruthy();
    const rosterRow = page.getByRole("listitem").filter({ hasText: newEmail.split("@")[0] });
    await expect(rosterRow.or(invite.getByRole("alert"))).toBeVisible();
    await expect(invite.getByRole("alert")).toHaveCount(0);
    await expect(rosterRow).toContainText("DEMO Safari");
    await page.waitForLoadState("networkidle");
    await expect(invite.getByLabel("Jabatan", { exact: true })).toHaveValue("");
    await expect(invite.getByLabel("Sub-event penugasan")).toHaveCount(0);
    await page.getByRole("tab", { name: /Ringkasan Unit/i }).click();

    for (const width of [320, 390, 1366]) {
      await page.setViewportSize({ width, height: 850 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.screenshot({ path: `test-results/layout/workspace-${width}.png`, timeout: 8000 });
    }
    console.log("Admin membuat sub-event dan menugaskan Staff melalui antarmuka.");

    await eventLink.click();
    await expect(page.getByRole("heading", { name: "DEMO Safari" })).toBeVisible();
    const eventUrl = page.url();
    const hub = page.getByRole("navigation", { name: "Event Hub" });
    await hub.getByRole("link", { name: /Lapangan & Mobilisasi/ }).click();
    await expect(page.getByRole("heading", { name: "Pos lapangan" })).toBeVisible();
    await page.getByRole("button", { name: /Tambah pos/i }).click();
    await page.getByLabel("Nama pos", { exact: true }).fill("DEMO Registrasi");
    await page.getByLabel("Lokasi pos (opsional)").fill("DEMO Pintu utama");
    await page.getByRole("button", { name: "Simpan pos" }).click();
    await expect(page.getByRole("heading", { name: "DEMO Registrasi" })).toBeVisible();
    await page.getByRole("button", { name: "Tandai siap" }).click();
    await expect(page.getByText("Siap", { exact: true })).toBeVisible();

    await hub.getByRole("link", { name: /Tugas & VIP/ }).click();
    await expect(page.getByRole("heading", { name: "Progres tugas" })).toBeVisible();
    await page.getByRole("button", { name: /Tambah tugas/i }).click();
    await page.getByLabel("Nama tugas").fill("DEMO Siapkan meja");
    await page.getByLabel("Penanggung jawab").selectOption(newMember);
    await page.getByLabel("Pos tugas (opsional)").selectOption({ label: "DEMO Registrasi" });
    await page.getByRole("button", { name: "Simpan tugas" }).click();
    await expect(page.getByRole("heading", { name: "DEMO Siapkan meja" })).toBeVisible();
    await page.waitForLoadState("networkidle");
    await page.getByRole("link", { name: "Ajukan progres" }).click();
    await page.getByRole("radio", { name: "Kustom" }).check();
    await page.getByLabel("Progres kustom (%)").fill("82");
    const submitProgress = async (percent: number) => {
      try {
        const [response] = await Promise.all([
          page.waitForResponse((res) => res.request().method() === "POST" && res.url().includes("/events/"), { timeout: 8000 }),
          page.getByRole("button", { name: "Kirim pengajuan" }).click(),
        ]);
        expect(response.ok()).toBeTruthy();
        const proposal = page.getByText(`Usulan ${percent}%`);
        const formError = page.locator("form").getByRole("alert");
        await expect(proposal.or(formError)).toBeVisible();
        await expect(formError).toHaveCount(0);
        await expect(proposal).toBeVisible();
        await expect(page).toHaveURL(/\?view=tugas#event-progress$/);
      } catch (error) {
        await page.screenshot({ path: "test-results/layout/event-submit-error.png", fullPage: true });
        throw error;
      }
    };
    await submitProgress(82);
    await page.getByRole("button", { name: "Setujui progres" }).click();
    await expect(page.getByRole("progressbar")).toHaveAttribute("value", "82");
    await page.getByRole("link", { name: "Riwayat progres" }).click();
    await expect(page.getByText("0% → 82% · Disetujui")).toBeVisible();

    for (const width of [320, 390, 1366]) {
      await page.setViewportSize({ width, height: 850 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.screenshot({ path: `test-results/layout/event-${width}.png`, timeout: 8000 });
    }
    console.log("Admin mengecek pos, menyetujui progres, dan melihat riwayat di Event Hub.");

    const eventId = new URL(eventUrl).pathname.split("/").at(-1);
    await db.query("update public.workspace_members set role = 'MEMBER', position = 'STAFF', sub_event_id = $2 where user_id = $1", [user.rows[0].id, eventId]);
    await page.goto(`${eventUrl}?view=tugas`);
    await expect(page.getByRole("heading", { name: "DEMO Siapkan meja" })).toBeVisible();
    await expect(page.getByRole("button", { name: /Tambah tugas/i })).toHaveCount(0);
    await page.getByRole("link", { name: "Ajukan progres", exact: true }).click();
    const completed = page.getByRole("radio", { name: "100%", exact: true });
    await completed.check();
    await expect(completed).toBeChecked();
    await submitProgress(100);
    await expect(page.getByRole("progressbar")).toHaveAttribute("value", "82");
    await expect(page.getByRole("button", { name: "Setujui progres" })).toHaveCount(0);
    const staffNav = page.getByRole("navigation", { name: "Workspace organisasi" });
    await expect(staffNav.getByRole("link", { name: "Keuangan" })).toHaveCount(0);

    await page.goto(`/workspace/${permittedWorkspace}/finance`);
    await expect(page).toHaveURL(new RegExp(`/workspace/${permittedWorkspace}$`));
    await expect(page.getByRole("heading", { name: "DEMO Operasional" })).toBeVisible();
    await expect(staffNav.getByRole("link", { name: "Keuangan" })).toHaveCount(0);
    await expect(page.getByText("Saldo berjalan")).toHaveCount(0);
    await expect(page.getByRole("navigation", { name: "Modul keuangan" })).toHaveCount(0);
    await expect(page.getByText("DEMO Pengajuan sponsor")).toHaveCount(0);
    console.log("Staff diblokir total dari modul Keuangan dan arus cash flow.");

    await db.query("delete from public.workspace_members where user_id = $1", [user.rows[0].id]);
    await page.goto("/workspace");
    await expect(page.getByText("Belum ada workspace yang ditugaskan")).toBeVisible();
    await page.getByLabel("Nama workspace personal").fill("DEMO Kas pribadi");
    await page.getByRole("button", { name: "Buat workspace personal" }).click();
    await expect(page.getByText("DEMO Kas pribadi · Pemilik")).toBeVisible();
    await expect(page.getByRole("link", { name: "Iuran" })).toHaveCount(0);
    await page.getByRole("link", { name: "Semua workspace" }).click();
    await expect(page.getByRole("link", { name: /DEMO Kas pribadi/ }).first()).toBeVisible();
    await page.getByRole("button", { name: /Menu akun dan keluar/i }).click();
    await page.getByRole("button", { name: "Keluar" }).click();
    await expect(page).toHaveURL(/\/login$/);
  } catch (error) {
    const mainText = await page.locator("main").innerText().catch(() => "");
    const readyState = await page.evaluate(() => document.readyState).catch(() => "unknown");
    const historyInfo = await page.evaluate(() => ({
      length: window.history.length,
      hasNA: Boolean(window.history.state?.__NA),
      hasTree: Boolean(window.history.state?.__PRIVATE_NEXTJS_INTERNALS_TREE),
    })).catch(() => null);
    console.error("[auth-test-failure]", {
      url: page.url(),
      readyState,
      historyInfo,
      consoleMessages: consoleMessages.slice(-10),
      pendingRequests: [...pendingRequests.values()],
      failedResponses: failedResponses.slice(-10),
      rscResponses,
      recentResponses,
      mainPreview: mainText.replace(/\s+/g, " ").slice(0, 300),
    });
    throw error;
  } finally {
    await db.end();
  }
});
