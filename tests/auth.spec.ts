import { expect, test } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { Client } from "pg";

const mailpit = "http://127.0.0.1:54324";
const apiUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const publicKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!;

test("Auth menolak domain luar langsung di GoTrue", async () => {
  const auth = createClient(apiUrl, publicKey).auth;
  const { error } = await auth.signInWithOtp({ email: "demo_other@example.test" });
  expect(error?.message).toContain("student.its.ac.id");
});

test("OTP, isolasi workspace, pengajuan transaksi, dan ringkasan Staff", async ({ page }) => {
  test.setTimeout(50_000);
  const email = `demo_kadiv_${randomUUID()}@student.its.ac.id`;
  const permittedWorkspace = randomUUID();
  const foreignWorkspace = randomUUID();
  const db = new Client({ connectionString: process.env.TEST_DATABASE_URL, statement_timeout: 7000 });
  await db.connect();

  try {
    await page.goto("/workspace");
    await expect(page).toHaveURL(/\/login$/);
    await page.getByLabel("Email mahasiswa ITS").fill(email);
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
    await page.getByRole("button", { name: "Verifikasi dan masuk" }).click();
    await expect(page.getByText("DEMO Operasional")).toBeVisible();
    await expect(page.getByText("Kadiv")).toBeVisible();
    await expect(page.getByText("DEMO Workspace Lain")).toHaveCount(0);
    console.log("OTP diterima dan workspace dimuat.");

    await db.query("begin");
    try {
      await db.query("set local role authenticated");
      await db.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: user.rows[0].id })]);
      const visible = await db.query("select id from public.workspaces order by id");
      expect(visible.rows).toEqual([{ id: permittedWorkspace }]);
    } finally {
      await db.query("rollback");
    }

    await page.getByRole("link", { name: "DEMO Operasional" }).click();
    await expect(page.getByRole("heading", { name: "Keuangan" })).toBeVisible();
    await page.getByRole("link", { name: "Kategori", exact: true }).click();
    await page.locator("summary").filter({ hasText: /^Tambah kategori$/ }).click();
    await page.getByLabel("Nama", { exact: true }).fill("DEMO Sponsor");
    await page.getByLabel("Jenis transaksi").selectOption("INCOME");
    await page.getByRole("button", { name: "Tambah kategori", exact: true }).click();
    await expect(page.getByRole("list").getByText("DEMO Sponsor", { exact: true })).toBeVisible();
    console.log("Kategori tersimpan melalui formulir.");

    await page.getByRole("link", { name: "Transaksi", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Transaksi", exact: true })).toBeVisible();
    await page.getByLabel("Kategori", { exact: true }).selectOption({ label: "DEMO Sponsor · Pemasukan" });
    await page.getByLabel("Nominal (Rp)").fill("250000.50");
    await page.getByLabel("Tanggal transaksi").fill("2026-12-05");
    await page.getByLabel("Keterangan").fill("DEMO Pengajuan sponsor");
    await page.getByRole("button", { name: "Ajukan transaksi", exact: true }).click();
    await expect(page.getByText("DEMO Pengajuan sponsor")).toBeVisible();
    await expect(page.getByText("Menunggu admin lain.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Setujui", exact: true })).toHaveCount(0);
    console.log("Pengajuan tersimpan sebagai transaksi menunggu persetujuan.");

    for (const width of [390, 1366]) {
      await page.setViewportSize({ width, height: 850 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
      await page.screenshot({ path: `test-results/layout/finance-${width}.png`, timeout: 8000 });
      console.log(`Tampilan keuangan ${width}px terverifikasi.`);
    }

    const financeUrl = page.url();
    const newMember = randomUUID();
    const newEmail = `demo_staff_${newMember}@student.its.ac.id`;
    await db.query("insert into auth.users (id, email, email_confirmed_at) values ($1, $2, now())", [newMember, newEmail]);
    await page.getByRole("link", { name: "Semua workspace" }).click();
    await page.getByRole("link", { name: "Kelola workspace" }).click();
    await expect(page.getByRole("heading", { name: "DEMO Operasional" })).toBeVisible();

    const subEvent = page.locator("details.team-panel").filter({ hasText: "Tambah sub-event" });
    await subEvent.locator("summary").click();
    await subEvent.getByLabel("Nama sub-event").fill("DEMO Safari");
    await subEvent.getByRole("button", { name: "Tambah sub-event" }).click();
    await expect(page.getByRole("list").getByText("DEMO Safari", { exact: true })).toBeVisible();

    const invite = page.locator("details.team-panel").filter({ hasText: "Tambah anggota" });
    await invite.locator("summary").click();
    await invite.getByLabel("Email ITS anggota").fill(newEmail);
    await invite.getByLabel("Jabatan", { exact: true }).selectOption("STAFF");
    await invite.getByLabel("Sub-event penugasan").selectOption({ label: "DEMO Safari" });
    await invite.getByRole("button", { name: "Tambah anggota" }).click();
    const rosterRow = page.getByRole("listitem").filter({ hasText: newEmail });
    await expect(rosterRow).toContainText("DEMO Safari");
    await expect(invite.getByLabel("Jabatan", { exact: true })).toHaveValue("");
    await expect(invite.getByLabel("Sub-event penugasan")).toHaveCount(0);

    for (const width of [390, 1366]) {
      await page.setViewportSize({ width, height: 850 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
      await page.screenshot({ path: `test-results/layout/workspace-${width}.png`, timeout: 8000 });
    }
    console.log("Admin membuat sub-event dan menugaskan Staff melalui antarmuka.");

    await db.query("update public.workspace_members set role = 'MEMBER', position = 'STAFF' where user_id = $1", [user.rows[0].id]);
    await page.goto(financeUrl);
    await expect(page.getByRole("heading", { name: "Keuangan" })).toBeVisible();
    await expect(page.getByText("Saldo berjalan")).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Modul keuangan" })).toHaveCount(0);
    await expect(page.getByText("DEMO Pengajuan sponsor")).toHaveCount(0);
    console.log("Staff hanya melihat ringkasan kas.");

    await db.query("delete from public.workspace_members where user_id = $1", [user.rows[0].id]);
    await page.goto("/workspace");
    await expect(page.getByText("Belum ada workspace yang ditugaskan")).toBeVisible();
    await page.getByLabel("Nama workspace personal").fill("DEMO Kas pribadi");
    await page.getByRole("button", { name: "Buat workspace personal" }).click();
    await expect(page.getByText("DEMO Kas pribadi · Pemilik")).toBeVisible();
    await expect(page.getByRole("link", { name: "Iuran" })).toHaveCount(0);
    await page.getByRole("link", { name: "Semua workspace" }).click();
    await expect(page.getByRole("link", { name: "DEMO Kas pribadi" })).toBeVisible();
    await page.getByRole("button", { name: "Keluar" }).click();
    await expect(page).toHaveURL(/\/login$/);
  } finally {
    await db.end();
  }
});
