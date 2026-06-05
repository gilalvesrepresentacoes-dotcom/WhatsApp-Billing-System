import { Router } from "express";
import { randomBytes } from "crypto";
import { eq, or } from "drizzle-orm";
import { db, clientesTable, configuracoesTable } from "@workspace/db";

const router = Router();

async function getApiKey(): Promise<string | null> {
  const [config] = await db.select({ integracaoApiKey: configuracoesTable.integracaoApiKey }).from(configuracoesTable).limit(1);
  return config?.integracaoApiKey ?? null;
}

async function requireApiKey(req: import("express").Request, res: import("express").Response, next: import("express").NextFunction): Promise<void> {
  const auth = req.headers.authorization;
  const headerKey = req.headers["x-api-key"];
  const provided = auth?.startsWith("Bearer ") ? auth.slice(7) : (typeof headerKey === "string" ? headerKey : null);

  if (!provided) {
    res.status(401).json({ error: "API key obrigatória. Use o header Authorization: Bearer <key> ou X-Api-Key: <key>" });
    return;
  }

  const stored = await getApiKey();
  if (!stored || provided !== stored) {
    res.status(401).json({ error: "API key inválida" });
    return;
  }

  next();
}

/**
 * POST /api/sync/clientes
 * Upsert em massa de clientes — apenas sentido de entrada (VisitFlow → CobraWhats).
 * Autenticado por API key estática (não por sessão de usuário).
 *
 * Body: array de clientes ou objeto único.
 * Deduplicação por codigoExterno (se fornecido), senão por cnpj/documento, senão cria novo.
 */
router.post("/sync/clientes", requireApiKey, async (req, res): Promise<void> => {
  const body = req.body;
  const items: unknown[] = Array.isArray(body) ? body : [body];

  if (items.length === 0) {
    res.status(400).json({ error: "Nenhum cliente enviado" });
    return;
  }

  let criados = 0;
  let atualizados = 0;
  const erros: { indice: number; erro: string }[] = [];

  for (let i = 0; i < items.length; i++) {
    const raw = items[i] as Record<string, unknown>;
    if (!raw || typeof raw !== "object") {
      erros.push({ indice: i, erro: "Item inválido" });
      continue;
    }

    const nome = typeof raw.nome === "string" ? raw.nome.trim() : "";
    const telefone = typeof raw.telefone === "string" ? raw.telefone.replace(/\D/g, "") : "";

    if (!nome || !telefone) {
      erros.push({ indice: i, erro: "nome e telefone são obrigatórios" });
      continue;
    }

    const codigoExterno = typeof raw.codigoExterno === "string" ? raw.codigoExterno.trim() || null : null;
    const cnpj = typeof raw.cnpj === "string" ? raw.cnpj.replace(/\D/g, "") || null : null;
    const documento = typeof raw.documento === "string" ? raw.documento.replace(/\D/g, "") || null : null;

    // Tenta encontrar cliente existente por codigoExterno > cnpj/documento
    let existing: typeof clientesTable.$inferSelect | undefined;
    if (codigoExterno) {
      const rows = await db.select().from(clientesTable).where(eq(clientesTable.codigoExterno, codigoExterno)).limit(1);
      existing = rows[0];
    }
    if (!existing && (cnpj || documento)) {
      const conditions = [];
      if (cnpj) conditions.push(eq(clientesTable.cnpj, cnpj));
      if (documento) conditions.push(eq(clientesTable.documento, documento));
      const rows = await db.select().from(clientesTable).where(or(...conditions)).limit(1);
      existing = rows[0];
    }

    const dados: Partial<typeof clientesTable.$inferInsert> = {
      nome,
      telefone,
      ...(codigoExterno !== null ? { codigoExterno } : {}),
      ...(raw.fantasia != null ? { fantasia: String(raw.fantasia) } : {}),
      ...(cnpj ? { cnpj } : {}),
      ...(documento ? { documento } : {}),
      ...(raw.email != null ? { email: String(raw.email) } : {}),
      ...(raw.emailXmlNfe != null ? { emailXmlNfe: String(raw.emailXmlNfe) } : {}),
      ...(raw.ieRg != null ? { ieRg: String(raw.ieRg) } : {}),
      ...(raw.segmento != null ? { segmento: String(raw.segmento) } : {}),
      ...(raw.atendimento != null ? { atendimento: String(raw.atendimento) } : {}),
      ...(raw.observacao != null ? { observacao: String(raw.observacao) } : {}),
      ...(raw.cep != null ? { cep: String(raw.cep).replace(/\D/g, "") } : {}),
      ...(raw.logradouro != null ? { logradouro: String(raw.logradouro) } : {}),
      ...(raw.numero != null ? { numero: String(raw.numero) } : {}),
      ...(raw.complemento != null ? { complemento: String(raw.complemento) } : {}),
      ...(raw.bairro != null ? { bairro: String(raw.bairro) } : {}),
      ...(raw.cidade != null ? { cidade: String(raw.cidade) } : {}),
      ...(raw.estado != null ? { estado: String(raw.estado) } : {}),
      ...(raw.limiteCredito != null ? { limiteCredito: String(raw.limiteCredito) } : {}),
      ...(raw.contribuinte != null ? { contribuinte: String(raw.contribuinte) } : {}),
      ...(raw.regimeTributario != null ? { regimeTributario: String(raw.regimeTributario) } : {}),
    };

    try {
      if (existing) {
        await db.update(clientesTable).set(dados).where(eq(clientesTable.id, existing.id));
        atualizados++;
      } else {
        await db.insert(clientesTable).values(dados as typeof clientesTable.$inferInsert);
        criados++;
      }
    } catch (e) {
      erros.push({ indice: i, erro: e instanceof Error ? e.message : "Erro desconhecido" });
    }
  }

  res.status(200).json({
    ok: true,
    criados,
    atualizados,
    erros: erros.length > 0 ? erros : undefined,
    total: items.length,
  });
});

/**
 * POST /api/configuracoes/regenerar-api-key
 * Gera (ou regenera) a chave de API de integração. Requer sessão admin.
 */
export async function gerarApiKeySeNaoExistir(): Promise<string> {
  const [config] = await db.select().from(configuracoesTable).limit(1);
  if (config?.integracaoApiKey) return config.integracaoApiKey;
  const key = randomBytes(32).toString("hex");
  if (config) {
    await db.update(configuracoesTable).set({ integracaoApiKey: key }).where(eq(configuracoesTable.id, config.id));
  } else {
    await db.insert(configuracoesTable).values({ integracaoApiKey: key });
  }
  return key;
}

export async function regenerarApiKey(): Promise<string> {
  const key = randomBytes(32).toString("hex");
  const [config] = await db.select().from(configuracoesTable).limit(1);
  if (config) {
    await db.update(configuracoesTable).set({ integracaoApiKey: key }).where(eq(configuracoesTable.id, config.id));
  } else {
    await db.insert(configuracoesTable).values({ integracaoApiKey: key });
  }
  return key;
}

export default router;
