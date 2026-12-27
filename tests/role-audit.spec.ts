import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { Client } from "pg";

const MAILPIT = "http://127.0.0.1:24324";
const DATABASE = process.env.TEST_DATABASE_URL;

type RoleKey = "KADIV" | "WAKADIV" | "STAFF_AHLI" | "STAFF";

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
): Promise<string> {
  await page.goto("/login");
  await page.getByLabel("Email mahasiswa ITS").fill(email);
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
  await page.getByRole("button", { name: "Verifikasi dan masuk" }).click();
  await expect(page).toHaveURL(/\/workspace$/);
  await expect(page.getByText("DEMO Audit Matrix")).toBeVisible();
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
  const onResponse = (res: { status: () => number; url: () => string; request: () => { method: () => string } }) => {
    if (res.status() >= 400) {
      httpErrors.push(`${res.status()} ${res.request().method()} ${res.url()}`);
    }
  };

  page.on("console", onConsole);
  page.on("pageerror", onPageError);
  page.on("request", onRequest);
  page.on("requestfinished", onDone);
  page.on("requestfailed", onDone);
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
    page.off("requestfailed", onDone);
    page.off("response", onResponse);
  }
}

test("Audit 4 jabatan x 7 modul: console, network/prefetch storm, loading/render, dan sidebar hover shift 0px", async ({ browser }) => {
  test.setTimeout(90_000);
  const db = new Client({ connectionString: DATABASE, statement_timeout: 10_000 });
  await db.connect();

  const workspace = randomUUID();
  const subEvent = randomUUID();
  const roles: Array<{ key: RoleKey; role: "ADMIN" | "MEMBER"; email: string }> = [
    { key: "KADIV", role: "ADMIN", email: `demo_audit_kadiv_${randomUUID()}@student.its.ac.id` },
    { key: "WAKADIV", role: "ADMIN", email: `demo_audit_wakadiv_${randomUUID()}@student.its.ac.id` },
    { key: "STAFF_AHLI", role: "MEMBER", email: `demo_audit_expert_${randomUUID()}@student.its.ac.id` },
    { key: "STAFF", role: "MEMBER", email: `demo_audit_staff_${randomUUID()}@student.its.ac.id` },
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
        );

        // Seed minimal data uji berlabel DEMO memakai akun KADIV terverifikasi agar setiap modul terisi nyata
        if (actor.key === "KADIV") {
          await db.query("begin");
          await db.query("set local role authenticated");
          await db.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: userId })]);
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
          await db.query("select public.feed_create($1, $2, $3)", [
            workspace,
            JSON.stringify({
              kind: "DELAY_ALERT",
              title: "DEMO Alert Audit",
              body: "Uji konfirmasi pos lapangan.",
              sub_event_id: subEvent,
            }),
            randomUUID(),
          ]);
          await db.query("select public.ops_save($1, 'FORDA', $2)", [
            workspace,
            JSON.stringify({
              action: "SAVE",
              region_name: "DEMO Forda Audit",
              coordinator: "DEMO PIC",
              target_participants: 100,
              confirmed_participants: 60,
            }),
          ]);
          await db.query("commit");
        }

        // 1. Workspace Overview
        const overview = await auditStep(page, actor.key, "overview", /DEMO Audit Matrix/, async () => {
          await page.getByRole("link", { name: "DEMO Audit Matrix" }).click();
        });
        allResults.push(overview);

        // Bukti mekanis Point 1: ukur posisi Y tiap tautan sidebar sebelum vs sesudah hover pada KADIV
        if (actor.key === "KADIV") {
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
        }

        const rail = page.getByRole("navigation", { name: "Workspace organisasi" });

        // 2. Keuangan
        const finance = await auditStep(page, actor.key, "keuangan", /Keuangan/, async () => {
          await rail.getByRole("link", { name: "Keuangan" }).click();
        });
        allResults.push(finance);
        if (actor.key === "STAFF") {
          await expect(page.getByRole("navigation", { name: "Modul keuangan" })).toHaveCount(0);
        } else {
          await expect(page.getByRole("navigation", { name: "Modul keuangan" })).toBeVisible();
        }

        // 3. Event Hub
        const eventHub = await auditStep(page, actor.key, "event-hub", /DEMO Audit Event/, async () => {
          await rail.getByRole("link", { name: "Ringkasan" }).click();
          await expect(page.getByRole("heading", { name: "DEMO Audit Matrix" })).toBeVisible();
          await page.getByRole("list").getByRole("link", { name: /DEMO Audit Event/ }).click();
        });
        allResults.push(eventHub);

        // 4. Dokumen & Sheets
        const docs = await auditStep(page, actor.key, "docs", /Dokumen/, async () => {
          await rail.getByRole("link", { name: "Dokumen" }).click();
        });
        allResults.push(docs);

        // 5. Pengumuman & Feed
        const feed = await auditStep(page, actor.key, "feed", /Pengumuman/, async () => {
          await rail.getByRole("link", { name: "Pengumuman" }).click();
        });
        allResults.push(feed);

        // 6. Koordinasi & Estafet
        const ops = await auditStep(page, actor.key, "ops", /Koordinasi/, async () => {
          await rail.getByRole("link", { name: "Koordinasi" }).click();
        });
        allResults.push(ops);

        // 7. AI Copilot
        const copilot = await auditStep(page, actor.key, "copilot", /AI Copilot/, async () => {
          await rail.getByRole("link", { name: "AI Copilot" }).click();
        });
        allResults.push(copilot);

        // Bukti mekanis Isu #1: pastikan indikator loading tipis useLinkStatus benar-benar muncul saat
        // respons RSC tertahan singkat, tidak membuat halaman nge-blank, lalu hilang setelah selesai.
        if (actor.key === "KADIV") {
          let delayed = false;
          const delayHandler = async (route: Parameters<Parameters<Page["route"]>[1]>[0]) => {
            if (!delayed && route.request().url().includes("_rsc=")) {
              delayed = true;
              await new Promise((resolve) => setTimeout(resolve, 400));
            }
            await route.continue();
          };
          await page.route(`**/workspace/${workspace}/finance*`, delayHandler);
          try {
            const clickPromise = rail.getByRole("link", { name: "Keuangan" }).click();
            await expect(page.locator('[data-route-loading="true"]')).toBeVisible({ timeout: 5_000 });
            const mainVisibleWhilePending = await page.locator("main h1").first().isVisible();
            expect(mainVisibleWhilePending).toBe(true);
            await clickPromise;
            await expect(page.locator("main h1").first()).toContainText(/Keuangan/);
            await expect(page.locator('[data-route-loading="true"]')).toHaveCount(0);
            console.log("[route-loading-proof]", JSON.stringify({
              routeProgressShown: true,
              mainVisibleWhilePending,
              routeProgressCleared: true,
            }));
          } finally {
            await page.unroute(`**/workspace/${workspace}/finance*`, delayHandler);
          }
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
