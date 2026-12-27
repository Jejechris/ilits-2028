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
  const kasubdiv = randomUUID();
  const expert = randomUUID();
  const staff = randomUUID();
  const outsider = randomUUID();
  try {
    await db.query("insert into public.workspaces (id, name) values ($1, 'DEMO Event')", [workspace]);
    await db.query("insert into public.event_sub_events (id, workspace_id, name) values ($1, $3, 'DEMO A'), ($2, $3, 'DEMO B')", [first, second, workspace]);
    for (const id of [admin, kasubdiv, expert, staff, outsider]) {
      await db.query("insert into auth.users (id, email, email_confirmed_at) values ($1, $2, now())", [id, `demo_${id}@student.its.ac.id`]);
    }
    await db.query(`insert into public.workspace_members (workspace_id, user_id, role, position, sub_event_id)
      values ($1, $2, 'ADMIN', 'KADIV', null), ($1, $3, 'MEMBER', 'KASUBDIV', null), ($1, $4, 'MEMBER', 'STAFF_AHLI', null), ($1, $5, 'MEMBER', 'STAFF', $6)`,
      [workspace, admin, kasubdiv, expert, staff, first]);
    return { workspace, first, second, admin, kasubdiv, expert, staff, outsider };
  } finally {
    await db.end();
  }
}

type EventInput = Record<string, string | number | boolean>;
function write(user: string, workspace: string, event: string, command: string, input: EventInput, request = randomUUID()) {
  return asUser(user, "select public.event_hub_write($1,$2,$3,$4,$5) as result",
    [workspace, event, command, JSON.stringify(input), request]);
}

function hub(user: string, workspace: string, event: string) {
  return asUser(user, "select public.event_hub_detail($1,$2) as result", [workspace, event]);
}

test("Event Hub mengisolasi sub-event dan membatasi perubahan rundown serta pos", async () => {
  const { workspace, first, second, admin, kasubdiv, expert, staff, outsider } = await setup();
  // KASUBDIV dapat mengelola pos, rundown, target tanggal, dan VIP
  const pos = await write(kasubdiv, workspace, first, "STATION_SAVE", { name: "DEMO Registrasi", location: "DEMO Pintu A" });
  await write(kasubdiv, workspace, first, "STATION_CHECK", { id: pos, ready: true });
  await expect(write(expert, workspace, first, "STATION_SAVE", { name: "DEMO Pos Ilegal" })).rejects.toThrow();
  await expect(write(expert, workspace, first, "STATION_CHECK", { id: pos, ready: false })).rejects.toThrow();
  await expect(write(staff, workspace, first, "STATION_CHECK", { id: pos, ready: false })).rejects.toThrow();
  const item = await write(kasubdiv, workspace, first, "RUNDOWN_SAVE", {
    title: "DEMO Pembukaan", start: "2026-12-06T09:00", end: "2026-12-06T09:30", station: pos,
  });
  await expect(write(expert, workspace, first, "RUNDOWN_SAVE", {
    title: "DEMO Rundown Ilegal", start: "2026-12-06T09:30", end: "2026-12-06T10:00",
  })).rejects.toThrow();
  await expect(write(admin, workspace, first, "RUNDOWN_SAVE", {
    title: "DEMO Terbalik", start: "2026-12-06T10:00", end: "2026-12-06T09:00",
  })).rejects.toThrow();
  await expect(write(admin, workspace, second, "TASK_SAVE", { title: "DEMO Lintas pos", station: pos, owner: admin })).rejects.toThrow();
  await expect(write(admin, workspace, second, "TASK_SAVE", { title: "DEMO Lintas Staff", owner: staff })).rejects.toThrow();

  const staffView = await hub(staff, workspace, first);
  expect(staffView.stations).toEqual([expect.objectContaining({ id: pos, ready: true })]);
  expect(staffView.rundown).toEqual([expect.objectContaining({
    id: item, start: "2026-12-06T09:00", end: "2026-12-06T09:30", station: "DEMO Registrasi",
  })]);
  await expect(hub(staff, workspace, second)).rejects.toThrow();
  await expect(hub(outsider, workspace, first)).rejects.toThrow();
  expect((await hub(expert, workspace, second)).rundown).toEqual([]);

  // Target tanggal acara (EVENT_DATE_SET) & VIP Live Tracker
  await write(kasubdiv, workspace, first, "EVENT_DATE_SET", { event_date: "2027-01-10" });
  await expect(write(expert, workspace, first, "EVENT_DATE_SET", { event_date: "2027-01-11" })).rejects.toThrow();
  await expect(write(staff, workspace, first, "EVENT_DATE_SET", { event_date: "2027-01-12" })).rejects.toThrow();
  await expect(write(admin, workspace, first, "EVENT_DATE_SET", { event_date: "10-01-2027" })).rejects.toThrow();

  const vipId = await asUser(kasubdiv, "select public.vip_save($1, $2, $3) as result", [
    workspace, first, JSON.stringify({ name: "DEMO Rektor", role: "Rektor ITS", lo_name: "Dimas", status: "NOT_ARRIVED" }),
  ]);
  await expect(asUser(expert, "select public.vip_save($1, $2, $3) as result", [
    workspace, first, JSON.stringify({ name: "DEMO Ilegal SA", role: "Tamu" }),
  ])).rejects.toThrow();
  await expect(asUser(staff, "select public.vip_save($1, $2, $3) as result", [
    workspace, first, JSON.stringify({ name: "DEMO Ilegal", role: "Tamu" }),
  ])).rejects.toThrow();
  await asUser(expert, "select public.vip_save($1, $2, $3) as result", [
    workspace, first, JSON.stringify({ id: vipId, status: "OTW", location: "Gerbang Utama" }),
  ]);
  await asUser(staff, "select public.vip_save($1, $2, $3) as result", [
    workspace, first, JSON.stringify({ id: vipId, status: "HOLDING_ROOM", location: "Gedung A" }),
  ]);
  const vips = (await asUser(staff, "select public.vip_list($1, $2) as result", [workspace, first])) as Array<{
    id: string; status: string; location: string | null;
  }>;
  expect(vips).toEqual([expect.objectContaining({ id: vipId, status: "HOLDING_ROOM", location: "Gedung A" })]);
  await expect(asUser(expert, "select public.vip_save($1, $2, $3) as result", [
    workspace, first, JSON.stringify({ action: "DELETE", id: vipId }),
  ])).rejects.toThrow();
  await expect(asUser(staff, "select public.vip_save($1, $2, $3) as result", [
    workspace, first, JSON.stringify({ action: "DELETE", id: vipId }),
  ])).rejects.toThrow();
  await asUser(kasubdiv, "select public.vip_save($1, $2, $3) as result", [
    workspace, first, JSON.stringify({ action: "DELETE", id: vipId }),
  ]);
  expect(await asUser(admin, "select public.vip_list($1, $2) as result", [workspace, first])).toEqual([]);
});

test("progress diajukan, ditinjau sekali, dan dicatat dalam histori", async () => {
  const { workspace, first, second, admin, kasubdiv, expert, staff } = await setup();
  const task = await write(kasubdiv, workspace, first, "TASK_SAVE", { title: "DEMO Siapkan ruangan", owner: staff });
  await expect(write(expert, workspace, first, "TASK_SAVE", { title: "DEMO Tugas Ilegal", owner: staff })).rejects.toThrow();
  const request = randomUUID();
  const proposal = { task, progress: 75, note: "DEMO Pemeriksaan ruangan" };
  const update = await write(staff, workspace, first, "PROGRESS_PROPOSE", proposal, request);
  expect(await write(staff, workspace, first, "PROGRESS_PROPOSE", proposal, request)).toBe(update);
  await expect(write(staff, workspace, first, "PROGRESS_PROPOSE", { ...proposal, progress: 101 })).rejects.toThrow();
  await expect(write(expert, workspace, first, "PROGRESS_PROPOSE", { ...proposal, progress: 50 })).rejects.toThrow();
  await expect(write(staff, workspace, second, "PROGRESS_PROPOSE", proposal)).rejects.toThrow();
  await expect(write(expert, workspace, first, "PROGRESS_REVIEW", { id: update, approve: true })).rejects.toThrow();
  await expect(write(staff, workspace, first, "PROGRESS_REVIEW", { id: update, approve: true })).rejects.toThrow();
  expect((await hub(staff, workspace, first)).tasks[0].progress).toBe(0);

  const decisions = await Promise.allSettled([
    write(admin, workspace, first, "PROGRESS_REVIEW", { id: update, approve: true }),
    write(kasubdiv, workspace, first, "PROGRESS_REVIEW", { id: update, approve: true }),
  ]);
  expect(decisions.filter(({ status }) => status === "fulfilled")).toHaveLength(1);
  await expect(write(admin, workspace, first, "PROGRESS_REVIEW", { id: update, approve: false, note: "DEMO ulang" })).rejects.toThrow();
  const custom = await write(expert, workspace, first, "PROGRESS_PROPOSE", { task, progress: 82 });
  await expect(write(kasubdiv, workspace, first, "PROGRESS_REVIEW", { id: custom, approve: false })).rejects.toThrow();
  await write(kasubdiv, workspace, first, "PROGRESS_REVIEW", { id: custom, approve: false, note: "DEMO Verifikasi ulang" });
  expect((await hub(expert, workspace, first)).tasks).toEqual([expect.objectContaining({
    progress: 75,
    history: [
      expect.objectContaining({ progress: 82, status: "REJECTED", review_note: "DEMO Verifikasi ulang" }),
      expect.objectContaining({ progress: 75, status: "APPROVED" }),
    ],
  })]);
});
