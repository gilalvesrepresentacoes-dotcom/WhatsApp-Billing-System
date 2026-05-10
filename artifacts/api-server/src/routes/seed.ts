import { Router } from "express";
import { db } from "@workspace/db";
import { sql } from "drizzle-orm";

const router = Router();

router.post("/admin/seed", async (req, res) => {
  const token = req.headers["x-seed-token"];
  if (!process.env.SEED_TOKEN || token !== process.env.SEED_TOKEN) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }

  const { statements } = req.body as { statements: string[] };
  if (!Array.isArray(statements) || statements.length === 0) {
    res.status(400).json({ error: "No statements provided" });
    return;
  }

  try {
    for (const statement of statements) {
      await db.execute(sql.raw(statement));
    }
    res.json({ ok: true, count: statements.length });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    res.status(500).json({ error: message });
  }
});

export default router;
