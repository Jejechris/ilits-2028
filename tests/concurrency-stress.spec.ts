import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { Client } from "pg";

const DATABASE = process.env.TEST_DATABASE_URL;

interface PgErrorShape {
  code?: string;
  message?: string;
}

/**
 * Menjalankan N koneksi PostgreSQL secara benar-benar bersamaan setelah semua koneksi
 * siap (barrier connect) agar bentrokan advisory lock terjadi pada milidetik yang sama.
 */
async function runConcurrentAsUsers<T>(
  tasks: Array<{ userId: string; sql: string; params: unknown[] }>,
) {
  const clients = tasks.map(() => new Client({ connectionString: DATABASE, statement_timeout: 10_000 }));
  await Promise.all(clients.map((client) => client.connect()));

  const started = Date.now();
  try {
    const settled = await Promise.allSettled(
      tasks.map(async (task, index) => {
        const db = clients[index];
        await db.query("begin");
        try {
          await db.query("set local role authenticated");
          await db.query("select set_config('request.jwt.claims', $1, true)", [
            JSON.stringify({ sub: task.userId }),
          ]);
          const res = await db.query(task.sql, task.params);
          await db.query("commit");
          return res.rows[0]?.result as T;
        } catch (error) {
          await db.query("rollback").catch(() => {});
          throw error;
        }
      }),
    );

    const fulfilled = settled.filter((r) => r.status === "fulfilled").length;
    const rejected = settled.filter((r): r is PromiseRejectedResult => r.status === "rejected");
    const deadlocks = rejected.filter((r) => (r.reason as PgErrorShape)?.code === "40P01").length;
    const timeouts = rejected.filter((r) => (r.reason as PgErrorShape)?.code === "57014").length;
    const sampleErrors = [...new Set(rejected.map((r) => {
      const err = r.reason as PgErrorShape;
      return `${err?.code ?? "ERR"}:${(err?.message ?? String(r.reason)).slice(0, 90)}`;
    }))];

    return {
      total: tasks.length,
      fulfilled,
      rejected: rejected.length,
      deadlocks,
      timeouts,
      durationMs: Date.now() - started,
      sampleErrors,
    };
  } finally {
    await Promise.allSettled(clients.map((client) => client.end()));
  }
}

async function execAs<T>(userId: string, sql: string, params: unknown[]): Promise<T> {
  const db = new Client({ connectionString: DATABASE, statement_timeout: 10_000 });
  await db.connect();
  try {
    await db.query("begin");
    await db.query("set local role authenticated");
    await db.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: userId })]);
    const res = await db.query(sql, params);
    await db.query("commit");
    return res.rows[0]?.result as T;
  } finally {
    await db.end();
  }
}

test("Stress-test 10x concurrent: approval kas, transfer limit + anti-deadlock bolak-balik, progres Event Hub, dan admin terakhir", async () => {
  const db = new Client({ connectionString: DATABASE, statement_timeout: 10_000 });
  await db.connect();

  const workspace = randomUUID();
  const subEvent = randomUUID();
  const admins = Array.from({ length: 10 }, () => randomUUID());
  const kasubdiv = randomUUID();
  const expert = randomUUID();
  const staff = randomUUID();

  try {
    await db.query("insert into public.workspaces (id, name) values ($1, 'DEMO Stress Concurrency')", [workspace]);
    await db.query("insert into public.event_sub_events (id, workspace_id, name) values ($1, $2, 'DEMO Stress Event')", [
      subEvent, workspace,
    ]);
    for (const id of [...admins, kasubdiv, expert, staff]) {
      await db.query("insert into auth.users (id, email, email_confirmed_at) values ($1, $2, now())", [
        id, `demo_stress_${id}@student.its.ac.id`,
      ]);
    }
    const adminPositions = ["PO", "BPH", "KADIV", "WAKADIV"] as const;
    for (let i = 0; i < admins.length; i++) {
      await db.query(
        "insert into public.workspace_members (workspace_id, user_id, role, position) values ($1, $2, 'ADMIN', $3)",
        [workspace, admins[i], adminPositions[i % adminPositions.length]],
      );
    }
    await db.query(
      `insert into public.workspace_members (workspace_id, user_id, role, position, sub_event_id)
       values ($1, $2, 'MEMBER', 'KASUBDIV', null), ($1, $3, 'MEMBER', 'STAFF_AHLI', null), ($1, $4, 'MEMBER', 'STAFF', $5)`,
      [workspace, kasubdiv, expert, staff, subEvent],
    );

    // 1) 10x concurrent APPROVE / REJECT terhadap 1 transaksi PENDING yang sama
    const catIncome = await execAs<string>(
      admins[0],
      "select public.finance_write($1, 'CATEGORY_CREATE', $2, $3) as result",
      [workspace, JSON.stringify({ name: "DEMO Sponsor", kind: "INCOME" }), randomUUID()],
    );
    const pendingTx = await execAs<string>(
      kasubdiv,
      "select public.finance_write($1, 'TRANSACTION_SUBMIT', $2, $3) as result",
      [workspace, JSON.stringify({ category: catIncome, amount: "500000", day: "2026-12-26", note: "DEMO Stress Tx" }), randomUUID()],
    );

    const approvalRace = await runConcurrentAsUsers(
      admins.map((adminId, idx) => ({
        userId: adminId,
        sql: "select public.finance_write($1, $2, $3, $4) as result",
        params: [
          workspace,
          idx % 2 === 0 ? "APPROVE" : "REJECT",
          JSON.stringify(idx % 2 === 0 ? { id: pendingTx } : { id: pendingTx, reason: `DEMO reject #${idx}` }),
          randomUUID(),
        ],
      })),
    );
    console.log("[concurrency-stress] approval_10x:", JSON.stringify(approvalRace));
    expect(approvalRace.fulfilled).toBe(1);
    expect(approvalRace.rejected).toBe(9);
    expect(approvalRace.deadlocks).toBe(0);
    expect(approvalRace.timeouts).toBe(0);

    const txAudit = await db.query(
      "select count(*)::int as cnt from finance.audit where entity_id = $1 and action in ('APPROVE', 'REJECT')",
      [pendingTx],
    );
    expect(txAudit.rows[0].cnt).toBe(1);

    // 2) 10x concurrent BUDGET_TRANSFER (hanya 1 dari 10 transfer 40 yang boleh lolos saat saldo tersedia 70)
    const catA = await execAs<string>(
      admins[0],
      "select public.finance_write($1, 'CATEGORY_CREATE', $2, $3) as result",
      [workspace, JSON.stringify({ name: "DEMO Logistik A", kind: "EXPENSE" }), randomUUID()],
    );
    const catB = await execAs<string>(
      admins[0],
      "select public.finance_write($1, 'CATEGORY_CREATE', $2, $3) as result",
      [workspace, JSON.stringify({ name: "DEMO Logistik B", kind: "EXPENSE" }), randomUUID()],
    );
    const budgetA = await execAs<string>(
      admins[0],
      "select public.finance_write($1, 'BUDGET_CREATE', $2, $3) as result",
      [workspace, JSON.stringify({ category: catA, name: "DEMO RAB A", start: "2026-12-01", end: "2026-12-31", amount: "100" }), randomUUID()],
    );
    const budgetB = await execAs<string>(
      admins[0],
      "select public.finance_write($1, 'BUDGET_CREATE', $2, $3) as result",
      [workspace, JSON.stringify({ category: catB, name: "DEMO RAB B", start: "2026-12-01", end: "2026-12-31", amount: "100" }), randomUUID()],
    );
    const spendTx = await execAs<string>(
      kasubdiv,
      "select public.finance_write($1, 'TRANSACTION_SUBMIT', $2, $3) as result",
      [workspace, JSON.stringify({ category: catA, amount: "30", day: "2026-12-26", note: "DEMO Belanja" }), randomUUID()],
    );
    await execAs<string>(
      admins[1],
      "select public.finance_write($1, 'APPROVE', $2, $3) as result",
      [workspace, JSON.stringify({ id: spendTx }), randomUUID()],
    );

    const transferLimitRace = await runConcurrentAsUsers(
      admins.map((adminId) => ({
        userId: adminId,
        sql: "select public.finance_write($1, 'BUDGET_TRANSFER', $2, $3) as result",
        params: [workspace, JSON.stringify({ source: budgetA, destination: budgetB, amount: "40" }), randomUUID()],
      })),
    );
    console.log("[concurrency-stress] transfer_limit_10x:", JSON.stringify(transferLimitRace));
    expect(transferLimitRace.fulfilled).toBe(1);
    expect(transferLimitRace.rejected).toBe(9);
    expect(transferLimitRace.deadlocks).toBe(0);
    expect(transferLimitRace.timeouts).toBe(0);

    // 2b) 10x concurrent transfer bolak-balik A->B (5x) & B->A (5x) untuk menguji anti-deadlock advisory lock
    const bidirectionalRace = await runConcurrentAsUsers(
      admins.map((adminId, idx) => ({
        userId: adminId,
        sql: "select public.finance_write($1, 'BUDGET_TRANSFER', $2, $3) as result",
        params: [
          workspace,
          JSON.stringify(
            idx % 2 === 0
              ? { source: budgetA, destination: budgetB, amount: "5" }
              : { source: budgetB, destination: budgetA, amount: "5" },
          ),
          randomUUID(),
        ],
      })),
    );
    console.log("[concurrency-stress] transfer_bidirectional_10x:", JSON.stringify(bidirectionalRace));
    expect(bidirectionalRace.fulfilled).toBe(10);
    expect(bidirectionalRace.rejected).toBe(0);
    expect(bidirectionalRace.deadlocks).toBe(0);
    expect(bidirectionalRace.timeouts).toBe(0);

    const budgetSum = await db.query(
      "select sum(amount)::numeric::text as total from finance.budgets where id in ($1, $2)",
      [budgetA, budgetB],
    );
    expect(Number(budgetSum.rows[0].total)).toBe(200);

    // 3) 10x concurrent PROGRESS_PROPOSE & 10x concurrent PROGRESS_REVIEW pada tugas yang sama
    const taskId = await execAs<string>(
      admins[0],
      "select public.event_hub_write($1, $2, 'TASK_SAVE', $3, $4) as result",
      [workspace, subEvent, JSON.stringify({ title: "DEMO Stress Task", owner: staff }), randomUUID()],
    );

    const proposeRace = await runConcurrentAsUsers(
      Array.from({ length: 10 }, (_, idx) => ({
        userId: idx % 2 === 0 ? staff : expert,
        sql: "select public.event_hub_write($1, $2, 'PROGRESS_PROPOSE', $3, $4) as result",
        params: [workspace, subEvent, JSON.stringify({ task: taskId, progress: 25 + (idx % 3) * 25, note: `DEMO #${idx}` }), randomUUID()],
      })),
    );
    console.log("[concurrency-stress] progress_propose_10x:", JSON.stringify(proposeRace));
    expect(proposeRace.fulfilled).toBe(1);
    expect(proposeRace.rejected).toBe(9);
    expect(proposeRace.deadlocks).toBe(0);
    expect(proposeRace.timeouts).toBe(0);

    const pendingProposal = await db.query(
      "select id from event_ops.progress_updates where task_id = $1 and status = 'PENDING'",
      [taskId],
    );
    expect(pendingProposal.rowCount).toBe(1);
    const proposalId = pendingProposal.rows[0].id as string;

    const reviewRace = await runConcurrentAsUsers(
      admins.map((adminId, idx) => ({
        userId: adminId,
        sql: "select public.event_hub_write($1, $2, 'PROGRESS_REVIEW', $3, $4) as result",
        params: [
          workspace,
          subEvent,
          JSON.stringify(idx % 2 === 0 ? { id: proposalId, approve: true } : { id: proposalId, approve: false, note: `DEMO #${idx}` }),
          randomUUID(),
        ],
      })),
    );
    console.log("[concurrency-stress] progress_review_10x:", JSON.stringify(reviewRace));
    expect(reviewRace.fulfilled).toBe(1);
    expect(reviewRace.rejected).toBe(9);
    expect(reviewRace.deadlocks).toBe(0);
    expect(reviewRace.timeouts).toBe(0);

    // 4) 8x concurrent pencabutan 2 admin terakhir di workspace terpisah (minimal 1 admin wajib tersisa)
    const wsAdminRace = randomUUID();
    const leadA = randomUUID();
    const leadB = randomUUID();
    await db.query("insert into auth.users (id, email, email_confirmed_at) values ($1, $2, now()), ($3, $4, now())", [
      leadA, `demo_leadA_${leadA}@student.its.ac.id`,
      leadB, `demo_leadB_${leadB}@student.its.ac.id`,
    ]);
    await db.query("insert into public.workspaces (id, name) values ($1, 'DEMO Admin Race')", [wsAdminRace]);
    await db.query(
      `insert into public.workspace_members (workspace_id, user_id, role, position)
       values ($1, $2, 'ADMIN', 'PO'), ($1, $3, 'ADMIN', 'PO')`,
      [wsAdminRace, leadA, leadB],
    );

    const adminRemoveRace = await runConcurrentAsUsers(
      Array.from({ length: 8 }, (_, idx) => ({
        userId: idx % 2 === 0 ? leadA : leadB,
        sql: "select public.workspace_member_write($1, $2, null, null, null, true) as result",
        params: [wsAdminRace, idx % 2 === 0 ? leadB : leadA],
      })),
    );
    console.log("[concurrency-stress] last_admin_remove_8x:", JSON.stringify(adminRemoveRace));
    expect(adminRemoveRace.fulfilled).toBe(1);
    expect(adminRemoveRace.rejected).toBe(7);
    expect(adminRemoveRace.deadlocks).toBe(0);
    expect(adminRemoveRace.timeouts).toBe(0);

    const survivingAdmins = await db.query(
      "select count(*)::int as cnt from public.workspace_members where workspace_id = $1 and role = 'ADMIN'",
      [wsAdminRace],
    );
    expect(survivingAdmins.rows[0].cnt).toBe(1);
  } finally {
    await db.end();
  }
});
