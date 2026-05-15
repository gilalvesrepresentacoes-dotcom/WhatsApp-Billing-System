import { Router } from "express";
import { randomBytes } from "crypto";
import { db, pixExtracoesTable, clientesTable } from "@workspace/db";
import { eq, desc, ilike, isNull } from "drizzle-orm";
import { logger } from "../lib/logger";

const router = Router();

interface PixSalvarBody {
  pixCode: string;
  clienteNome?: string;
  cedente?: string;
  referente?: string;
  valor?: number;
  vencimento?: string;
  parcela?: number;
  parcelaTotal?: number;
}

interface PixVincularBody {
  clienteId?: number | null;
  faturaId?: number | null;
}

function gerarShortCode(): string {
  return randomBytes(4).toString("hex");
}

async function sugerirCliente(clienteNome: string | null | undefined) {
  if (!clienteNome) return null;
  const words = clienteNome.trim().split(/\s+/).filter(w => w.length > 2);
  if (words.length === 0) return null;

  for (const word of words) {
    const res = await db.select().from(clientesTable)
      .where(ilike(clientesTable.nome, `%${word}%`))
      .limit(5);
    if (res.length === 1) return res[0];
    if (res.length > 1) {
      const exato = res.find(c => c.nome.toLowerCase() === clienteNome.toLowerCase());
      if (exato) return exato;
    }
  }
  return null;
}

function formatExtracao(
  row: typeof pixExtracoesTable.$inferSelect,
  sugestao?: { id: number; nome: string; telefone: string | null; codigoExterno: string | null } | null
) {
  return {
    ...row,
    valor: row.valor != null ? parseFloat(row.valor) : null,
    sugestaoClienteId: sugestao?.id ?? null,
    sugestaoClienteNome: sugestao?.nome ?? null,
    sugestaoClienteTelefone: sugestao?.telefone ?? null,
    sugestaoClienteCodigo: sugestao?.codigoExterno ?? null,
  };
}

/** Redirect short link: /api/px/:code → /pix/:token (frontend page) */
router.get("/px/:code", async (req, res): Promise<void> => {
  try {
    const [row] = await db.select({ token: pixExtracoesTable.token })
      .from(pixExtracoesTable)
      .where(eq(pixExtracoesTable.shortCode, req.params.code));
    if (!row) { res.status(404).send("Link não encontrado"); return; }
    const base = process.env.BASE_PATH?.replace(/\/$/, "") ?? "";
    res.redirect(`${base}/pix/${row.token}`);
  } catch (e) {
    logger.error({ err: e }, "Erro ao redirecionar link curto PIX");
    res.status(500).send("Erro interno");
  }
});

router.get("/pix/link/:token", async (req, res): Promise<void> => {
  try {
    const [row] = await db.select().from(pixExtracoesTable)
      .where(eq(pixExtracoesTable.token, req.params.token));
    if (!row) { res.status(404).json({ error: "Código PIX não encontrado" }); return; }
    res.json(formatExtracao(row));
  } catch (e) {
    logger.error({ err: e }, "Erro ao buscar link PIX");
    res.status(500).json({ error: "Erro interno" });
  }
});

router.get("/pix", async (req, res): Promise<void> => {
  try {
    const rows = await db.select().from(pixExtracoesTable)
      .orderBy(desc(pixExtracoesTable.createdAt))
      .limit(100);

    // Lazy backfill: generate shortCode for rows that don't have one yet
    const semCodigo = rows.filter(r => !r.shortCode);
    if (semCodigo.length > 0) {
      await Promise.all(semCodigo.map(async (r) => {
        const code = gerarShortCode();
        await db.update(pixExtracoesTable)
          .set({ shortCode: code })
          .where(eq(pixExtracoesTable.id, r.id));
        r.shortCode = code;
      }));
    }

    const result = await Promise.all(rows.map(async (row) => {
      if (row.clienteId) return formatExtracao(row);
      const sugestao = await sugerirCliente(row.clienteNome);
      return formatExtracao(row, sugestao);
    }));

    res.json(result);
  } catch (e) {
    logger.error({ err: e }, "Erro ao listar extrações PIX");
    res.status(500).json({ error: "Erro interno" });
  }
});

router.post("/pix/salvar", async (req, res): Promise<void> => {
  const body = req.body as PixSalvarBody;
  if (!body?.pixCode) { res.status(400).json({ error: "pixCode é obrigatório" }); return; }

  const { pixCode, clienteNome, cedente, referente, valor, vencimento, parcela, parcelaTotal } = body;
  const token = randomBytes(24).toString("hex");
  const shortCode = gerarShortCode();

  try {
    const [row] = await db.insert(pixExtracoesTable).values({
      token,
      shortCode,
      pixCode,
      clienteNome: clienteNome ?? null,
      cedente: cedente ?? null,
      referente: referente ?? null,
      valor: valor != null ? String(valor) : null,
      vencimento: vencimento ?? null,
      parcela: parcela ?? null,
      parcelaTotal: parcelaTotal ?? null,
    }).returning();

    const sugestao = await sugerirCliente(clienteNome);
    res.status(201).json(formatExtracao(row, sugestao));
  } catch (e) {
    logger.error({ err: e }, "Erro ao salvar extração PIX");
    res.status(500).json({ error: "Erro ao salvar" });
  }
});

router.delete("/pix/:id", async (req, res): Promise<void> => {
  const id = parseInt(req.params.id, 10);
  if (isNaN(id)) { res.status(400).json({ error: "ID inválido" }); return; }
  try {
    await db.delete(pixExtracoesTable).where(eq(pixExtracoesTable.id, id));
    res.status(204).end();
  } catch (e) {
    logger.error({ err: e }, "Erro ao deletar extração PIX");
    res.status(500).json({ error: "Erro ao deletar" });
  }
});

router.patch("/pix/:id/vincular", async (req, res): Promise<void> => {
  const id = parseInt(req.params.id, 10);
  if (isNaN(id)) { res.status(400).json({ error: "ID inválido" }); return; }

  const body = req.body as PixVincularBody;

  try {
    const [row] = await db.update(pixExtracoesTable)
      .set({
        clienteId: body.clienteId ?? null,
        faturaId: body.faturaId ?? null,
      })
      .where(eq(pixExtracoesTable.id, id))
      .returning();

    if (!row) { res.status(404).json({ error: "Não encontrado" }); return; }
    res.json(formatExtracao(row));
  } catch (e) {
    logger.error({ err: e }, "Erro ao vincular extração PIX");
    res.status(500).json({ error: "Erro ao vincular" });
  }
});

export default router;
