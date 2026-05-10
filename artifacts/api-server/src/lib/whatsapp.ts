import { db, faturasTable, clientesTable, enviosTable, configuracoesTable } from "@workspace/db";
import { eq, inArray } from "drizzle-orm";
import { logger } from "./logger";

function formatMoeda(valor: number): string {
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(valor);
}

function formatData(data: string): string {
  const d = new Date(data + "T00:00:00");
  return d.toLocaleDateString("pt-BR");
}

export function mensagemPreventiva(
  nome: string,
  valor: number,
  vencimento: string,
  link: string,
  descricao: string,
  nomeEmpresa: string
): string {
  return `PREVISAO DE VENCIMENTO\n\nOla ${nome},\n\nLembramos que sua fatura ${descricao} no valor de ${formatMoeda(valor)} vence em ${formatData(vencimento)}.\n\nPague antecipadamente:\n${link}\n\n---\n${nomeEmpresa}`;
}

export function mensagemDiaVencimento(
  nome: string,
  valor: number,
  link: string,
  descricao: string,
  nomeEmpresa: string
): string {
  return `HOJE E O DIA DO VENCIMENTO\n\n${nome}, sua fatura ${descricao} de ${formatMoeda(valor)} vence HOJE!\n\nPague agora:\n${link}\n\n---\n${nomeEmpresa}`;
}

export function mensagemAtrasoCurto(
  nome: string,
  valor: number,
  dias: number,
  link: string,
  descricao: string,
  nomeEmpresa: string
): string {
  const multa = valor * 0.02;
  return `FATURA EM ATRASO\n\n${nome}, sua fatura ${descricao} de ${formatMoeda(valor)} esta ha ${dias} dia(s) em atraso.\n\nRegularize agora:\n${link}\n\nMulta atual: ${formatMoeda(multa)} (2%)\n\n---\n${nomeEmpresa}`;
}

export function mensagemNegociacao(
  nome: string,
  valor: number,
  dias: number,
  link: string,
  descricao: string,
  nomeEmpresa: string
): string {
  const desconto = valor * 0.1;
  const parcelas = valor / 3;
  return `OPORTUNIDADE DE RENEGOCIACAO\n\n${nome}, sua fatura ${descricao} de ${formatMoeda(valor)} esta ha ${dias} dias em atraso.\n\nOPCAO 1: A vista com 10% OFF - ${formatMoeda(valor - desconto)}\nOPCAO 2: Parcelamento em 3x - ${formatMoeda(parcelas)}/mes\n\nRenegocie agora: ${link}\n\n---\n${nomeEmpresa}`;
}

export function mensagemFormal(
  nome: string,
  valor: number,
  dias: number,
  descricao: string,
  nomeEmpresa: string
): string {
  const valorAtualizado = valor * 1.15;
  return `COMUNICADO FORMAL\n\nPrezado(a) ${nome},\n\nSua divida referente a ${descricao} no valor original de ${formatMoeda(valor)} esta ha ${dias} dias em atraso.\n\nDebito total: ${formatMoeda(valorAtualizado)}\nStatus: Pre-negativacao\n\n---\n${nomeEmpresa} - Recuperacao de Credito`;
}

export type TipoMensagem = "preventiva" | "dia_vencimento" | "atraso_curto" | "negociacao" | "formal";

export function determinaTipoMensagem(
  diasAtraso: number,
  diasParaVencer: number | null
): TipoMensagem | null {
  if (diasParaVencer !== null && diasParaVencer >= 3 && diasParaVencer <= 5) return "preventiva";
  if (diasParaVencer === 0) return "dia_vencimento";
  if (diasAtraso >= 1 && diasAtraso <= 2) return "atraso_curto";
  if (diasAtraso >= 5 && diasAtraso <= 7) return "negociacao";
  if (diasAtraso >= 15) return "formal";
  return null;
}

export async function enviarMensagemWhatsApp(
  telefone: string,
  mensagem: string,
  config: { whatsappToken?: string | null; whatsappApiUrl?: string | null }
): Promise<"enviado" | "simulado" | "erro"> {
  if (config.whatsappToken && config.whatsappApiUrl) {
    try {
      const resp = await fetch(config.whatsappApiUrl, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${config.whatsappToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          messaging_product: "whatsapp",
          to: telefone,
          type: "text",
          text: { body: mensagem },
        }),
      });
      if (resp.ok) return "enviado";
      return "erro";
    } catch (e) {
      logger.warn({ err: e }, "Erro ao enviar WhatsApp");
      return "erro";
    }
  }
  logger.info({ telefone }, "WhatsApp simulado (sem token configurado)");
  return "simulado";
}

export async function processarCobrancasInterno(): Promise<{ enviados: number; erros: number; total: number }> {
  const [config] = await db.select().from(configuracoesTable).limit(1);
  const nomeEmpresa = config?.nomeEmpresa ?? "Minha Empresa";

  const hoje = new Date();
  hoje.setHours(0, 0, 0, 0);

  const faturas = await db.select().from(faturasTable).where(
    inArray(faturasTable.status, ["pendente", "atrasado"])
  );

  let enviados = 0;
  let erros = 0;

  for (const fatura of faturas) {
    const [cliente] = await db.select().from(clientesTable).where(eq(clientesTable.id, fatura.clienteId));
    if (!cliente || !cliente.consentimento) continue;

    const vencimento = fatura.vencimento;
    const venc = new Date(vencimento + "T00:00:00");
    const diffMs = hoje.getTime() - venc.getTime();
    const diasAtraso = diffMs > 0 ? Math.floor(diffMs / (1000 * 60 * 60 * 24)) : 0;
    const diasParaVencer = diffMs <= 0 ? Math.floor(-diffMs / (1000 * 60 * 60 * 24)) : null;

    const tipo = determinaTipoMensagem(diasAtraso, diasParaVencer);
    if (!tipo) continue;

    const valor = parseFloat(fatura.valor);
    const link = fatura.linkPagamento ?? `https://pagamento.cobrawhats.com/pay/${fatura.id}`;
    const descricao = fatura.descricao ?? "Fatura";

    let mensagem = "";
    if (tipo === "preventiva") mensagem = mensagemPreventiva(cliente.nome, valor, vencimento, link, descricao, nomeEmpresa);
    else if (tipo === "dia_vencimento") mensagem = mensagemDiaVencimento(cliente.nome, valor, link, descricao, nomeEmpresa);
    else if (tipo === "atraso_curto") mensagem = mensagemAtrasoCurto(cliente.nome, valor, diasAtraso, link, descricao, nomeEmpresa);
    else if (tipo === "negociacao") mensagem = mensagemNegociacao(cliente.nome, valor, diasAtraso, link, descricao, nomeEmpresa);
    else if (tipo === "formal") mensagem = mensagemFormal(cliente.nome, valor, diasAtraso, descricao, nomeEmpresa);

    const statusEnvio = await enviarMensagemWhatsApp(cliente.telefone, mensagem, {
      whatsappToken: config?.whatsappToken,
      whatsappApiUrl: config?.whatsappApiUrl,
    });

    await db.insert(enviosTable).values({
      faturaId: fatura.id,
      clienteNome: cliente.nome,
      telefone: cliente.telefone,
      tipoMensagem: tipo,
      mensagem,
      status: statusEnvio,
    });

    if (statusEnvio === "erro") erros++;
    else enviados++;
  }

  return { enviados, erros, total: faturas.length };
}
