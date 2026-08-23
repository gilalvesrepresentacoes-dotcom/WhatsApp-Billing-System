import { Router } from "express";
import { eq } from "drizzle-orm";
import {
  db,
  enviosTable,
  faturasTable,
  clientesTable,
  configuracoesTable,
  historicoMensagensTable,
} from "@workspace/db";
import { ListEnviosQueryParams, EnviarMensagemFaturaParams, CreateEnvioBody } from "@workspace/api-zod";
import {
  processarCobrancasInterno,
  determinaTipoMensagem,
  mensagemPreventiva,
  mensagemDiaVencimento,
  mensagemAtrasoCurto,
  mensagemNegociacao,
  mensagemFormal,
  enviarMensagemWhatsApp,
} from "../lib/whatsapp";
import { requireAuth } from "../middleware";

const router = Router();
router.use(requireAuth);

router.post("/envios", async (req, res): Promise<void> => {
  const body = CreateEnvioBody.safeParse(req.body);
  if (!body.success) {
    res.status(400).json({ error: body.error.message });
    return;
  }
  const { clienteNome, telefone, tipoMensagem, mensagem, status } = body.data;
  const faturaId = body.data.faturaId && body.data.faturaId > 0 ? body.data.faturaId : null;

  let cliente: typeof clientesTable.$inferSelect | undefined;
  if (faturaId) {
    const [fatura] = await db.select().from(faturasTable).where(eq(faturasTable.id, faturaId));
    if (!fatura) {
      res.status(404).json({ error: "Fatura não encontrada" });
      return;
    }
    [cliente] = await db.select().from(clientesTable).where(eq(clientesTable.id, fatura.clienteId));
    if (!cliente) {
      res.status(404).json({ error: "Cliente não encontrado" });
      return;
    }
  }

  // Um registro de envio associado a uma fatura também precisa aparecer no
  // histórico do cliente. Mantemos as duas gravações atômicas para que a
  // última ação e as telas de histórico nunca fiquem divergentes.
  const envio = await db.transaction(async (tx) => {
    const [created] = await tx.insert(enviosTable).values({
      faturaId,
      clienteNome: cliente?.nome ?? clienteNome,
      telefone: cliente?.telefone ?? telefone,
      tipoMensagem,
      mensagem: mensagem ?? null,
      status: status ?? "simulado",
    }).returning();

    if (cliente && faturaId) {
      await tx.insert(historicoMensagensTable).values({
        clienteId: cliente.id,
        faturaId,
        clienteNome: cliente.nome,
        tipoMensagem,
        mensagem: mensagem ?? "",
      });
    }

    return created;
  });
  res.status(201).json({ ...envio, criadoEm: envio.criadoEm.toISOString() });
});

router.get("/envios", async (req, res): Promise<void> => {
  const query = ListEnviosQueryParams.safeParse(req.query);
  if (!query.success) {
    res.status(400).json({ error: query.error.message });
    return;
  }

  let rows = await db.select().from(enviosTable).orderBy(enviosTable.criadoEm);

  if (query.data.faturaId) {
    rows = rows.filter((e) => e.faturaId === query.data.faturaId);
  }

  if (query.data.tipoMensagem) {
    rows = rows.filter((e) => e.tipoMensagem === query.data.tipoMensagem);
  }

  if (query.data.status) {
    rows = rows.filter((e) => e.status === query.data.status);
  }

  if (query.data.dataInicio) {
    const ini = new Date(query.data.dataInicio + "T00:00:00");
    rows = rows.filter((e) => e.criadoEm >= ini);
  }

  if (query.data.dataFim) {
    const fim = new Date(query.data.dataFim + "T23:59:59");
    rows = rows.filter((e) => e.criadoEm <= fim);
  }

  const enriched = rows.map((e) => ({ ...e, criadoEm: e.criadoEm.toISOString() })).reverse();

  if (query.data.search) {
    const q = query.data.search.toLowerCase();
    const filtered = enriched.filter((e) => e.clienteNome.toLowerCase().includes(q));
    res.json(filtered);
    return;
  }

  res.json(enriched);
});

router.post("/envios/processar", async (req, res): Promise<void> => {
  const result = await processarCobrancasInterno();
  res.json({
    ...result,
    mensagem: `Processamento concluído: ${result.enviados} mensagens enviadas, ${result.erros} erros.`,
  });
});

router.post("/envios/fatura/:faturaId", async (req, res): Promise<void> => {
  const params = EnviarMensagemFaturaParams.safeParse({ faturaId: Number(req.params.faturaId) });
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }

  const [fatura] = await db.select().from(faturasTable).where(eq(faturasTable.id, params.data.faturaId));
  if (!fatura) {
    res.status(404).json({ error: "Fatura não encontrada" });
    return;
  }

  const [cliente] = await db.select().from(clientesTable).where(eq(clientesTable.id, fatura.clienteId));
  if (!cliente) {
    res.status(404).json({ error: "Cliente não encontrado" });
    return;
  }

  const [config] = await db.select().from(configuracoesTable).limit(1);
  const nomeEmpresa = config?.nomeEmpresa ?? "Minha Empresa";

  const hoje = new Date();
  hoje.setHours(0, 0, 0, 0);
  const vencimento = fatura.vencimento;
  const venc = new Date(vencimento + "T00:00:00");
  const diffMs = hoje.getTime() - venc.getTime();
  const diasAtraso = diffMs > 0 ? Math.floor(diffMs / (1000 * 60 * 60 * 24)) : 0;
  const diasParaVencer = diffMs <= 0 ? Math.floor(-diffMs / (1000 * 60 * 60 * 24)) : null;

  const tipo = determinaTipoMensagem(diasAtraso, diasParaVencer) ?? "atraso_curto";

  let mensagem = "";
  const lojaUrl = config?.pedidookLojaUrl ?? null;
  if (tipo === "preventiva") mensagem = mensagemPreventiva(fatura, cliente, nomeEmpresa, diasParaVencer, config?.templatePreventiva, lojaUrl);
  else if (tipo === "dia_vencimento") mensagem = mensagemDiaVencimento(fatura, cliente, nomeEmpresa, config?.templateDiaVencimento, lojaUrl);
  else if (tipo === "atraso_curto") mensagem = mensagemAtrasoCurto(fatura, cliente, nomeEmpresa, diasAtraso, config?.templateAtrasoCurto, lojaUrl);
  else if (tipo === "negociacao") mensagem = mensagemNegociacao(fatura, cliente, nomeEmpresa, diasAtraso, config?.templateNegociacao, lojaUrl);
  else if (tipo === "formal") mensagem = mensagemFormal(fatura, cliente, nomeEmpresa, diasAtraso, config?.templateFormal, lojaUrl);

  const statusEnvio = await enviarMensagemWhatsApp(cliente.telefone, mensagem, {
    whatsappToken: config?.whatsappToken,
    whatsappApiUrl: config?.whatsappApiUrl,
  });

  const [envio] = await db.insert(enviosTable).values({
    faturaId: fatura.id,
    clienteNome: cliente.nome,
    telefone: cliente.telefone,
    tipoMensagem: tipo,
    mensagem,
    status: statusEnvio,
  }).returning();

  res.json({ ...envio, criadoEm: envio.criadoEm.toISOString() });
});

export default router;
