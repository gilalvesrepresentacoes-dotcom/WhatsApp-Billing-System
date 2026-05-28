import { randomBytes } from "crypto";
import { db, pixExtracoesTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import { logger } from "./logger";

function gerarShortCode(): string {
  return randomBytes(4).toString("hex");
}

function getBaseUrl(): string {
  const domains = process.env["REPLIT_DOMAINS"] ?? "";
  const primaryDomain = domains.split(",")[0]?.trim();
  return primaryDomain
    ? `https://${primaryDomain}`
    : `http://localhost:${process.env["PORT"] ?? "8080"}`;
}

/**
 * Cria (ou atualiza) um registro em pix_extracoes com o código PIX da Cora e retorna
 * a URL pública curta (/api/px/:code) para ser usada como link_pagamento.
 * A página pública não exige OTP nem autenticação — o cliente copia o PIX direto.
 */
export async function criarOuAtualizarPixCoraLink(params: {
  pixQrCode: string;
  clienteNome: string;
  clienteId?: number | null;
  valor: number;
  vencimento: string;
  faturaId: number;
}): Promise<string> {
  const [existing] = await db
    .select()
    .from(pixExtracoesTable)
    .where(eq(pixExtracoesTable.faturaId, params.faturaId))
    .limit(1);

  if (existing) {
    const shortCode = existing.shortCode ?? gerarShortCode();
    await db
      .update(pixExtracoesTable)
      .set({ pixCode: params.pixQrCode, shortCode })
      .where(eq(pixExtracoesTable.id, existing.id));
    return `${getBaseUrl()}/api/px/${shortCode}`;
  }

  const token = randomBytes(24).toString("hex");
  const shortCode = gerarShortCode();

  await db.insert(pixExtracoesTable).values({
    token,
    shortCode,
    pixCode: params.pixQrCode,
    clienteNome: params.clienteNome,
    clienteId: params.clienteId ?? null,
    referente: `Fatura #${params.faturaId}`,
    valor: String(params.valor),
    vencimento: params.vencimento,
    faturaId: params.faturaId,
  });

  logger.info({ faturaId: params.faturaId, shortCode }, "Link PIX Cora criado em pix_extracoes");
  return `${getBaseUrl()}/api/px/${shortCode}`;
}
