// Probe tests: what D1 does with the schema the Demo HIS relies on (his/migrations/0001_init.sql).
// The D1 docs say a batch is a transaction that rolls back if a statement fails, but don't mention
// triggers or RAISE(ABORT). The whole double-booking story on the live site depends on both, so
// these prove them before anything is built on them (docs/PLAN.md, decision 5).

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";

const db = env.HIS_DB;

const insertSlot = (id: string, version = 1) =>
  db
    .prepare(
      "INSERT INTO slots (id, version_id, last_updated, schedule_id, status, start_text, end_text, start_utc) VALUES (?, ?, 'now', 's', 'free', 'a', 'b', 'c')",
    )
    .bind(id, version);

/** An update that expects the slot to be at `expected` and moves it to `expected + 1`. */
const updateSlot = (id: string, expected: number, status: string) =>
  db.prepare("UPDATE slots SET version_id = ?, status = ? WHERE id = ?").bind(expected + 1, status, id);

const versionOf = async (id: string) =>
  (await db.prepare("SELECT version_id, status FROM slots WHERE id = ?").bind(id).first<{ version_id: number; status: string }>()) ?? null;

beforeEach(async () => {
  await db.prepare("DELETE FROM slots").run();
});

describe("the version trigger", () => {
  it("lets an update move a version forward by exactly one", async () => {
    await insertSlot("slot-1").run();
    await updateSlot("slot-1", 1, "busy").run();
    expect(await versionOf("slot-1")).toEqual({ version_id: 2, status: "busy" });
  });

  it("aborts an update made against a version that has already moved on", async () => {
    await insertSlot("slot-1").run();
    await updateSlot("slot-1", 1, "busy").run(); // someone else: version 2

    await expect(updateSlot("slot-1", 1, "busy").run()).rejects.toThrow(/version_conflict/);
    expect(await versionOf("slot-1")).toEqual({ version_id: 2, status: "busy" });
  });
});

describe("a batch with a stale update", () => {
  it("rolls back every statement in it, including the ones that ran before the failure", async () => {
    await insertSlot("slot-1").run();
    await updateSlot("slot-1", 1, "busy").run(); // version 2

    // Like a booking transaction: first create something, then update the slot with a stale version.
    await expect(db.batch([insertSlot("slot-created-in-batch"), updateSlot("slot-1", 1, "busy")])).rejects.toThrow(/version_conflict/);

    expect(await versionOf("slot-created-in-batch")).toBeNull();
    expect(await versionOf("slot-1")).toEqual({ version_id: 2, status: "busy" });
  });

  it("commits everything when the versions are current", async () => {
    await insertSlot("slot-1").run();
    await db.batch([insertSlot("slot-2"), updateSlot("slot-1", 1, "busy")]);
    expect(await versionOf("slot-2")).toEqual({ version_id: 1, status: "free" });
    expect(await versionOf("slot-1")).toEqual({ version_id: 2, status: "busy" });
  });
});
