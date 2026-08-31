import { Router } from "express";
import { desc, eq } from "drizzle-orm";
import { db, backupsTable, clientesTable, faturasTable, configuracoesTable, historicoMensagensTable } from "@workspace/db";
import { logger } from "../lib/logger";
import { requireAdmin } from "../middleware";

const router = Router();
router.use(requireAdmin);

export async function criarBackupInterno(tipo: "manual" | "automatico" | "agendado") {
  const [clientes, faturas, historico] = await Promise.all([
    db.select().from(clientesTable),
    db.select().from(faturasTable),
    db.select().from(historicoMensagensTable),
  ]);

  const dados = JSON.stringify({
    versao: "1.1",
    criadoEm: new Date().toISOString(),
    tipo,
    clientes,
    faturas,
    historico,
  });

  const tamanhoBytes = Buffer.byteLength(dados, "utf8");

  const [backup] = await db.insert(backupsTable).values({
    tipo,
    totalClientes: clientes.length,
    totalFaturas: faturas.length,
    totalHistorico: historico.length,
    tamanhoBytes,
    dados,
  }).returning();

  logger.info({ tipo, totalClientes: clientes.length, totalFaturas: faturas.length, totalHistorico: historico.length, tamanhoBytes }, "Backup criado");

  // Limpeza de backups antigos conforme política de retenção
  const [config] = await db.select().from(configuracoesTable).limit(1);
  const retencaoDias = config?.backupRetencaoDias ?? 30;
  const dataLimite = new Date();
  dataLimite.setDate(dataLimite.getDate() - retencaoDias);
  const todos = await db.select({ id: backupsTable.id, criadoEm: backupsTable.criadoEm })
    .from(backupsTable)
    .orderBy(desc(backupsTable.criadoEm));
  const antigos = todos.filter(b => b.criadoEm < dataLimite);
  for (const b of antigos) {
    await db.delete(backupsTable).where(eq(backupsTable.id, b.id));
  }

  return backup;
}

router.get("/backups", async (req, res): Promise<void> => {
  const backups = await db
    .select({
      id: backupsTable.id,
      criadoEm: backupsTable.criadoEm,
      tipo: backupsTable.tipo,
      totalClientes: backupsTable.totalClientes,
      totalFaturas: backupsTable.totalFaturas,
      tamanhoBytes: backupsTable.tamanhoBytes,
    })
    .from(backupsTable)
    .orderBy(desc(backupsTable.criadoEm));

  res.json(backups.map(b => ({ ...b, criadoEm: b.criadoEm.toISOString() })));
});

router.post("/backups", async (req, res): Promise<void> => {
  const backup = await criarBackupInterno("manual");
  res.status(201).json({ ...backup, criadoEm: backup.criadoEm.toISOString() });
});

router.post("/backups/auto", async (req, res): Promise<void> => {
  const [config] = await db.select().from(configuracoesTable).limit(1);
  if (!config?.backupAtivo) {
    res.json({ criado: false });
    return;
  }

  const hoje = new Date();
  hoje.setHours(0, 0, 0, 0);

  const backupHoje = await db
    .select({ id: backupsTable.id })
    .from(backupsTable)
    .orderBy(desc(backupsTable.criadoEm))
    .limit(1);

  if (backupHoje.length > 0) {
    const [ultimo] = await db.select().from(backupsTable).where(eq(backupsTable.id, backupHoje[0].id));
    const ultimoData = new Date(ultimo.criadoEm);
    ultimoData.setHours(0, 0, 0, 0);
    if (ultimoData.getTime() === hoje.getTime()) {
      res.json({ criado: false });
      return;
    }
  }

  const backup = await criarBackupInterno("automatico");
  res.json({ criado: true, backup: { ...backup, criadoEm: backup.criadoEm.toISOString() } });
});

router.get("/backups/:id/download", async (req, res): Promise<void> => {
  const id = Number(req.params.id);
  if (isNaN(id)) {
    res.status(400).json({ error: "ID inválido" });
    return;
  }

  const [backup] = await db.select().from(backupsTable).where(eq(backupsTable.id, id));
  if (!backup) {
    res.status(404).json({ error: "Backup não encontrado" });
    return;
  }

  const criadoEmStr = backup.criadoEm.toISOString().slice(0, 10);
  const filename = `cobrawhats-backup-${criadoEmStr}-${backup.tipo}.json`;

  res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
  res.setHeader("Content-Type", "application/json");
  res.send(backup.dados);
});

router.post("/backups/restaurar", async (req, res): Promise<void> => {
  const body = req.body as { clientes?: unknown[]; faturas?: unknown[]; historico?: unknown[] };
  if (!Array.isArray(body.clientes) || !Array.isArray(body.faturas)) {
    res.status(400).json({ error: "Formato de backup inválido: clientes e faturas são obrigatórios" });
    return;
  }

  // Delete historico first (FK to faturas and clientes), then faturas, then clientes
  await db.delete(historicoMensagensTable);
  await db.delete(faturasTable);
  await db.delete(clientesTable);

  // Insert clientes, mapping old ID → new ID
  const clienteIdMap = new Map<number, number>();
  let clientesRestaurados = 0;
  for (const raw of body.clientes) {
    const c = raw as Record<string, unknown>;
    const oldId = typeof c.id === "number" ? c.id : Number(c.id);
    const [inserted] = await db.insert(clientesTable).values({
      nome: String(c.nome ?? ""),
      telefone: String(c.telefone ?? ""),
      codigoExterno: c.codigoExterno != null ? String(c.codigoExterno) : null,
      cnpj: c.cnpj != null ? String(c.cnpj) : null,
      logradouro: c.logradouro != null ? String(c.logradouro) : null,
      numero: c.numero != null ? String(c.numero) : null,
      complemento: c.complemento != null ? String(c.complemento) : null,
      bairro: c.bairro != null ? String(c.bairro) : null,
      cidade: c.cidade != null ? String(c.cidade) : null,
      estado: c.estado != null ? String(c.estado) : null,
      cep: c.cep != null ? String(c.cep) : null,
      pontoReferencia: c.pontoReferencia != null ? String(c.pontoReferencia) : null,
      latitude: c.latitude != null ? String(c.latitude) : null,
      longitude: c.longitude != null ? String(c.longitude) : null,
      consentimento: c.consentimento !== false,
    }).returning({ id: clientesTable.id });
    if (!isNaN(oldId)) clienteIdMap.set(oldId, inserted.id);
    clientesRestaurados++;
  }

  // Insert faturas with remapped clienteId, mapping old fatura ID → new ID
  const faturaIdMap = new Map<number, number>();
  let faturasRestauradas = 0;
  for (const raw of body.faturas) {
    const f = raw as Record<string, unknown>;
    const oldFaturaId = typeof f.id === "number" ? f.id : Number(f.id);
    const oldClienteId = typeof f.clienteId === "number" ? f.clienteId : Number(f.clienteId);
    const newClienteId = clienteIdMap.get(oldClienteId);
    if (!newClienteId) continue;
    const [inserted] = await db.insert(faturasTable).values({
      clienteId: newClienteId,
      descricao: f.descricao != null ? String(f.descricao) : null,
      valor: String(f.valor ?? "0"),
      vencimento: String(f.vencimento ?? new Date().toISOString().slice(0, 10)),
      emissao: f.emissao != null ? String(f.emissao) : null,
      status: (f.status as "pendente" | "atrasado" | "pago") ?? "pendente",
      dataPagamento: f.dataPagamento != null ? new Date(String(f.dataPagamento)) : null,
      pagoR: f.pagoR != null ? String(f.pagoR) : null,
      descontoR: f.descontoR != null ? String(f.descontoR) : null,
      abatimentoR: f.abatimentoR != null ? String(f.abatimentoR) : null,
      multaR: f.multaR != null ? String(f.multaR) : null,
      multaPercent: f.multaPercent != null ? String(f.multaPercent) : null,
      jurosR: f.jurosR != null ? String(f.jurosR) : null,
      jurosMensalPercent: f.jurosMensalPercent != null ? String(f.jurosMensalPercent) : null,
      acrescimoR: f.acrescimoR != null ? String(f.acrescimoR) : null,
      formaPagamento: f.formaPagamento != null ? String(f.formaPagamento) : null,
      categoria: f.categoria != null ? String(f.categoria) : null,
      linkPagamento: f.linkPagamento != null ? String(f.linkPagamento) : null,
      numeroPedido: f.numeroPedido != null ? String(f.numeroPedido) : null,
      emissaoPedido: f.emissaoPedido != null ? String(f.emissaoPedido) : null,
      numeroNfe: f.numeroNfe != null ? String(f.numeroNfe) : null,
      vendedor: f.vendedor != null ? String(f.vendedor) : null,
      representada: f.representada != null ? String(f.representada) : null,
      observacao: f.observacao != null ? String(f.observacao) : null,
      parcelaAtual: f.parcelaAtual != null ? Number(f.parcelaAtual) : null,
      parcelaTotal: f.parcelaTotal != null ? Number(f.parcelaTotal) : null,
      caixaConta: f.caixaConta != null ? String(f.caixaConta) : null,
      detalhePagamento: f.detalhePagamento != null ? String(f.detalhePagamento) : null,
      carteiraCnab: f.carteiraCnab != null ? String(f.carteiraCnab) : null,
      infinitepayLink: f.infinitepayLink != null ? String(f.infinitepayLink) : null,
      infinitepayOrderNsu: f.infinitepayOrderNsu != null ? String(f.infinitepayOrderNsu) : null,
      infinitepaySlug: f.infinitepaySlug != null ? String(f.infinitepaySlug) : null,
      infinitepayStatus: f.infinitepayStatus != null ? String(f.infinitepayStatus) : null,
      infinitepayAddressHash: f.infinitepayAddressHash != null ? String(f.infinitepayAddressHash) : null,
      infinitepayCheckoutCreatedAt: f.infinitepayCheckoutCreatedAt != null
        ? new Date(String(f.infinitepayCheckoutCreatedAt))
        : null,
      infinitepayLinksHistorico: f.infinitepayLinksHistorico != null
        ? String(f.infinitepayLinksHistorico)
        : null,
    }).returning({ id: faturasTable.id });
    if (!isNaN(oldFaturaId)) faturaIdMap.set(oldFaturaId, inserted.id);
    faturasRestauradas++;
  }

  // Insert historico_mensagens with remapped clienteId and faturaId
  let historicoRestaurado = 0;
  const historicoEntries = Array.isArray(body.historico) ? body.historico : [];
  for (const raw of historicoEntries) {
    const h = raw as Record<string, unknown>;
    const oldClienteId = typeof h.clienteId === "number" ? h.clienteId : Number(h.clienteId);
    const newClienteId = clienteIdMap.get(oldClienteId);
    if (!newClienteId) continue;

    const oldFaturaId = h.faturaId != null ? (typeof h.faturaId === "number" ? h.faturaId : Number(h.faturaId)) : null;
    const newFaturaId = oldFaturaId != null ? (faturaIdMap.get(oldFaturaId) ?? null) : null;

    await db.insert(historicoMensagensTable).values({
      clienteId: newClienteId,
      faturaId: newFaturaId ?? null,
      clienteNome: String(h.clienteNome ?? ""),
      tipoMensagem: h.tipoMensagem as "condicao_pagamento" | "preventiva" | "dia_vencimento" | "atraso_curto" | "negociacao" | "formal" | "aviso_vencimento",
      mensagem: String(h.mensagem ?? ""),
    });
    historicoRestaurado++;
  }

  logger.info({ clientesRestaurados, faturasRestauradas, historicoRestaurado }, "Backup restaurado");
  res.json({ clientesRestaurados, faturasRestauradas, historicoRestaurado });
});

router.delete("/backups/:id", async (req, res): Promise<void> => {
  const id = Number(req.params.id);
  if (isNaN(id)) {
    res.status(400).json({ error: "ID inválido" });
    return;
  }

  const [backup] = await db.select({ id: backupsTable.id }).from(backupsTable).where(eq(backupsTable.id, id));
  if (!backup) {
    res.status(404).json({ error: "Backup não encontrado" });
    return;
  }

  await db.delete(backupsTable).where(eq(backupsTable.id, id));
  res.status(204).end();
});

export default router;
