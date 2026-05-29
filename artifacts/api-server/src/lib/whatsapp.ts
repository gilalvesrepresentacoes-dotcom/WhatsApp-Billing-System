import { db, faturasTable, clientesTable, enviosTable, configuracoesTable } from "@workspace/db";
import type { Fatura, Cliente } from "@workspace/db/schema";
import { eq, inArray } from "drizzle-orm";
import { logger } from "./logger";

function formatMoeda(valor: number): string {
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(valor);
}

function formatData(data: string): string {
  const d = new Date(data + "T00:00:00");
  return d.toLocaleDateString("pt-BR");
}

function aplicarTemplate(template: string, vars: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (_, key) => vars[key] ?? `{${key}}`);
}

export function buildTemplateVars(
  fatura: Fatura,
  cliente: Cliente,
  nomeEmpresa: string,
  diasAtraso: number,
  diasParaVencer: number | null,
  lojaUrl?: string | null
): Record<string, string> {
  const valor = parseFloat(fatura.valor);
  const multaRaw = fatura.multaR ? parseFloat(fatura.multaR) : 0;
  const multaCalc = multaRaw > 0 ? multaRaw : valor * 0.02;
  const jurosR = fatura.jurosR ? parseFloat(fatura.jurosR) : 0;
  const acrescimoR = fatura.acrescimoR ? parseFloat(fatura.acrescimoR) : 0;
  const abatimentoR = fatura.abatimentoR ? parseFloat(fatura.abatimentoR) : 0;
  const multaPercent = fatura.multaPercent ? parseFloat(fatura.multaPercent) : 2;
  const jurosMensalPercent = fatura.jurosMensalPercent ? parseFloat(fatura.jurosMensalPercent) : 1;
  const valorAtualizado = valor + multaCalc + jurosR + acrescimoR - abatimentoR;
  const descontoNegociacao = valor * 0.1;
  const parcelaCalc = valor / 3;

  return {
    // Cliente
    nome: cliente.nome,
    cnpj: cliente.cnpj ?? "",
    codigo: cliente.codigoExterno ?? "",
    cidade: cliente.cidade ?? "",
    estado: cliente.estado ?? "",
    telefone: cliente.telefone,
    // Empresa
    empresa: nomeEmpresa,
    // Fatura
    valor: formatMoeda(valor),
    descricao: fatura.descricao ?? "Fatura",
    link: fatura.infinitepayLink ?? fatura.linkPagamento ?? `https://pagamento.cobrawhats.com/pay/${fatura.id}`,
    pedido: fatura.numeroPedido ?? "",
    nfe: fatura.numeroNfe ?? "",
    vendedor: fatura.vendedor ?? "",
    representada: fatura.representada ?? "",
    formaPagamento: fatura.formaPagamento ?? "",
    categoria: fatura.categoria ?? "",
    parcelas: fatura.parcelaAtual && fatura.parcelaTotal
      ? `${fatura.parcelaAtual}/${fatura.parcelaTotal}`
      : "",
    observacao: fatura.observacao ?? "",
    // Datas
    vencimento: formatData(fatura.vencimento),
    emissao: fatura.emissao ? formatData(fatura.emissao) : "",
    dias: String(diasAtraso),
    diasParaVencer: diasParaVencer !== null ? String(diasParaVencer) : "",
    // Financeiro
    multa: formatMoeda(multaCalc),
    multaPercent: `${multaPercent}%`,
    juros: formatMoeda(jurosR),
    jurosMensalPercent: `${jurosMensalPercent}%`,
    acrescimo: formatMoeda(acrescimoR),
    abatimento: formatMoeda(abatimentoR),
    desconto: formatMoeda(valor - descontoNegociacao),
    parcela: formatMoeda(parcelaCalc),
    valorAtualizado: formatMoeda(valorAtualizado),
    // Loja B2B
    loja_link: lojaUrl ?? "",
    loja_senha: cliente.lojaSenha ?? "",
  };
}

export function mensagemPreventiva(
  fatura: Fatura,
  cliente: Cliente,
  nomeEmpresa: string,
  diasParaVencer: number | null,
  template?: string | null,
  lojaUrl?: string | null
): string {
  const vars = buildTemplateVars(fatura, cliente, nomeEmpresa, 0, diasParaVencer, lojaUrl);
  if (template) return aplicarTemplate(template, vars);
  return `PREVISAO DE VENCIMENTO\n\nOla ${vars.nome},\n\nLembramos que sua fatura ${vars.descricao} no valor de ${vars.valor} vence em ${vars.vencimento}.\n\nPague antecipadamente:\n${vars.link}\n\nDica: Pagamento antecipado evita esquecimentos e multas.\n\n---\n${vars.empresa} - Cuidando do seu credito`;
}

export function mensagemDiaVencimento(
  fatura: Fatura,
  cliente: Cliente,
  nomeEmpresa: string,
  template?: string | null,
  lojaUrl?: string | null
): string {
  const vars = buildTemplateVars(fatura, cliente, nomeEmpresa, 0, 0, lojaUrl);
  if (template) return aplicarTemplate(template, vars);
  return `HOJE E O DIA DO VENCIMENTO\n\n${vars.nome}, sua fatura ${vars.descricao} de ${vars.valor} vence HOJE!\n\nPague agora:\n${vars.link}\n\nAgradecemos pela preferencia!\n\n---\n${vars.empresa}`;
}

export function mensagemAtrasoCurto(
  fatura: Fatura,
  cliente: Cliente,
  nomeEmpresa: string,
  diasAtraso: number,
  template?: string | null,
  lojaUrl?: string | null
): string {
  const vars = buildTemplateVars(fatura, cliente, nomeEmpresa, diasAtraso, null, lojaUrl);
  if (template) return aplicarTemplate(template, vars);
  return `FATURA EM ATRASO\n\n${vars.nome}, sua fatura ${vars.descricao} de ${vars.valor} esta ha ${vars.dias} dia(s) em atraso.\n\nRegularize agora:\n${vars.link}\n\nMulta atual: ${vars.multa} (${vars.multaPercent})\n\nSe ja pagou, desconsidere esta mensagem.\n\n---\n${vars.empresa} - Evite juros`;
}

export function mensagemNegociacao(
  fatura: Fatura,
  cliente: Cliente,
  nomeEmpresa: string,
  diasAtraso: number,
  template?: string | null,
  lojaUrl?: string | null
): string {
  const vars = buildTemplateVars(fatura, cliente, nomeEmpresa, diasAtraso, null, lojaUrl);
  if (template) return aplicarTemplate(template, vars);
  return `OPORTUNIDADE DE RENEGOCIACAO\n\n${vars.nome}, sua fatura ${vars.descricao} de ${vars.valor} esta ha ${vars.dias} dias em atraso.\n\nPara evitar restricoes no CPF, oferecemos:\n\nOPCAO 1: A vista com 10% OFF - ${vars.desconto}\nOPCAO 2: Parcelamento em 3x - ${vars.parcela}/mes\n\nRenegocie agora: ${vars.link}\n\n---\n${vars.empresa} - Boa fe sempre`;
}

export function mensagemFormal(
  fatura: Fatura,
  cliente: Cliente,
  nomeEmpresa: string,
  diasAtraso: number,
  template?: string | null,
  lojaUrl?: string | null
): string {
  const vars = buildTemplateVars(fatura, cliente, nomeEmpresa, diasAtraso, null, lojaUrl);
  if (template) return aplicarTemplate(template, vars);
  return `COMUNICADO FORMAL - PRE-NEGATIVACAO\n\nPrezado(a) ${vars.nome},\n\nSua divida referente a ${vars.descricao} no valor original de ${vars.valor} esta ha ${vars.dias} dias em atraso.\n\nSITUACAO ATUAL:\n- Debito total: ${vars.valorAtualizado}\n- Status: Pre-negativacao\n\nCONSEQUENCIAS:\n1. Inclusao do CPF no Serasa/SPC\n2. Restricao de credito\n\nULTIMA CHANCE: Entre em contato imediatamente.\n\n---\n${vars.empresa} - Recuperacao de Credito`;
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
