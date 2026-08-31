import type { Fatura, Cliente } from "@workspace/db/schema";
import { createHash } from "node:crypto";
// Cliente é mantido na assinatura para compatibilidade com chamadores existentes
import { logger } from "../lib/logger";

const API_BASE = "https://api.checkout.infinitepay.io";

export function isInfinitepayConfigured(): boolean {
  return !!process.env["INFINITEPAY_HANDLE"];
}

export function getInfinitepayHandle(): string | undefined {
  return process.env["INFINITEPAY_HANDLE"];
}

export interface InfinitepayLinkResult {
  link: string;
  orderNsu: string;
  slug?: string;
  addressHash: string | null;
}

export const INVALID_CUSTOMER_EMAIL_CODE = "INVALID_CUSTOMER_EMAIL";
export const INVALID_CUSTOMER_EMAIL_MESSAGE =
  "O cliente não possui um e-mail válido para o checkout InfinitePay. Corrija o e-mail no cadastro do cliente e tente novamente.";

export class InfinitepayValidationError extends Error {
  readonly code = INVALID_CUSTOMER_EMAIL_CODE;
  readonly statusCode = 422;

  constructor(message: string = INVALID_CUSTOMER_EMAIL_MESSAGE) {
    super(message);
    this.name = "InfinitepayValidationError";
  }
}

// InfinitePay usa phone_number no formato E.164: +5511999887766
function formatarTelefoneE164(telefone: string): string {
  const digits = telefone.replace(/\D/g, "");
  if (digits.startsWith("55") && digits.length >= 12) return `+${digits}`;
  return `+55${digits}`;
}

function normalizarEmail(email: string | null | undefined): string | null {
  if (!email) return null;

  const normalizado = email
    .replace(/[\u200B-\u200D\uFEFF]/g, "")
    .trim()
    .toLowerCase();

  if (
    normalizado.length > 254 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizado)
  ) {
    return null;
  }

  return normalizado;
}

function obterEmailInfinitepay(cliente: Cliente): string | null {
  return normalizarEmail(cliente.email) ?? normalizarEmail(cliente.emailXmlNfe);
}

function exigirEmailInfinitepay(cliente: Cliente): string {
  const email = obterEmailInfinitepay(cliente);
  if (!email) {
    throw new InfinitepayValidationError();
  }
  return email;
}

function mensagemErroInfinitepay(status: number): string {
  if (status >= 400 && status < 500) {
    return "A InfinitePay rejeitou os dados do checkout. Revise o cadastro do cliente e tente novamente.";
  }
  if (status >= 500) {
    return "A InfinitePay está indisponível no momento. Tente novamente mais tarde.";
  }
  return "Não foi possível comunicar com a InfinitePay. Tente novamente.";
}

type InfinitepayAddress = {
  data: Record<string, string>;
  hash: string;
};

type AddressSource = {
  cep: string | null;
  street: string | null;
  number: string | null;
  complement: string | null;
  neighborhood: string | null;
};

function montarEnderecoDeFonte(fonte: AddressSource): InfinitepayAddress | null {
  const cep = fonte.cep?.replace(/\D/g, "");
  const street = fonte.street?.trim();
  const number = fonte.number?.trim();
  const neighborhood = fonte.neighborhood?.trim();

  if (!cep || cep.length !== 8 || !street || street.length < 2 || !number || !neighborhood) {
    return null;
  }

  const data: Record<string, string> = {
    cep,
    street,
    neighborhood,
    number,
    complement: fonte.complement?.trim() ?? "",
  };

  return {
    data,
    hash: createHash("sha256").update(JSON.stringify(data)).digest("hex"),
  };
}

function montarEnderecoInfinitepay(cliente: Cliente): InfinitepayAddress | null {
  const enderecoCobranca: AddressSource = {
    cep: cliente.cepCobranca,
    street: cliente.logradouroCobranca,
    number: cliente.numeroCobranca,
    complement: cliente.complementoCobranca,
    neighborhood: cliente.bairroCobranca,
  };
  const enderecoPrincipal: AddressSource = {
    cep: cliente.cep,
    street: cliente.logradouro,
    number: cliente.numero,
    complement: cliente.complemento,
    neighborhood: cliente.bairro,
  };

  // O endereço de cobrança só tem prioridade quando está completo. Caso seu
  // CEP esteja em branco, usa o endereço principal do cliente.
  const completo = montarEnderecoDeFonte(enderecoCobranca) ??
    montarEnderecoDeFonte(enderecoPrincipal);
  if (completo) return completo;

  const cepInformado = enderecoCobranca.cep?.replace(/\D/g, "") ||
    enderecoPrincipal.cep?.replace(/\D/g, "");
  if (!cepInformado) return null;

  if (cepInformado.length !== 8) {
    throw new Error("CEP do cliente inválido: informe um CEP com 8 dígitos");
  }

  throw new Error("Endereço do cliente incompleto: informe logradouro, bairro e número");
}

export function obterHashEnderecoInfinitepay(cliente: Cliente): string | null {
  return montarEnderecoInfinitepay(cliente)?.hash ?? null;
}

/**
 * Calcula o valor efetivo a cobrar considerando todos os ajustes da fatura:
 * Valor a Receber = valor − desconto − abatimento + multa + juros + acréscimo
 *
 * Regras:
 * - Multa e juros SOMENTE se vencimento < hoje (fatura vencida).
 * - Se multaR está null/0 mas multaPercent está definido, calcula: valor * multaPercent / 100.
 * - Se jurosR está null/0 mas jurosMensalPercent está definido, calcula a taxa mensal
 *   proporcionalmente aos dias de atraso (jurosMensalPercent / 100 * diasAtraso / 30).
 * - Desconto e abatimento são sempre aplicados.
 */
/** Formata valor em R$ para exibição compacta: "R$8,82" */
function fmtBRL(v: number): string {
  return "R$" + v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/**
 * Aplica juros mensais de forma linear e proporcional aos dias de atraso.
 * Um mês financeiro equivale a 30 dias: 15 dias geram meia taxa, 60 dias
 * geram duas taxas. JurosR, quando informado, continua sendo o valor fixo
 * previamente calculado e tem precedência sobre esta regra.
 */
function calcularJurosMensalProRata(
  base: number,
  jurosMensalPercent: number,
  diasAtraso: number,
): number {
  if (jurosMensalPercent <= 0 || diasAtraso <= 0) return 0;
  return base * jurosMensalPercent / 100 * diasAtraso / 30;
}

/**
 * Calcula os componentes individuais do valor efetivo (mesma lógica de calcularValorEfetivo)
 * e retorna também diasAtraso para exibição na descrição do item.
 */
export function calcularDetalhesEfetivos(fatura: {
  valor: string;
  vencimento?: string | null;
  descontoR?: string | null;
  abatimentoR?: string | null;
  multaR?: string | null;
  multaPercent?: string | null;
  jurosR?: string | null;
  jurosMensalPercent?: string | null;
  acrescimoR?: string | null;
}): {
  base: number; desconto: number; abatimento: number;
  multa: number; juros: number; acrescimo: number;
  efetivo: number; estaVencida: boolean; diasAtraso: number;
} {
  const base       = parseFloat(fatura.valor)               || 0;
  const desconto   = parseFloat(fatura.descontoR   ?? "0")  || 0;
  const abatimento = parseFloat(fatura.abatimentoR ?? "0")  || 0;
  const acrescimo  = parseFloat(fatura.acrescimoR  ?? "0")  || 0;

  const hoje = new Date();
  hoje.setHours(0, 0, 0, 0);
  const venc = fatura.vencimento ? new Date(fatura.vencimento + "T00:00:00") : null;
  const estaVencida = venc !== null && venc < hoje;
  const diasAtraso  = estaVencida && venc
    ? Math.round((hoje.getTime() - venc.getTime()) / 86400000)
    : 0;

  let multa = 0;
  let juros  = 0;
  if (estaVencida) {
    const multaRVal = parseFloat(fatura.multaR ?? "0") || 0;
    multa = multaRVal > 0 ? multaRVal : ((parseFloat(fatura.multaPercent ?? "0") || 0) > 0 ? base * (parseFloat(fatura.multaPercent ?? "0") || 0) / 100 : 0);
    const jurosRVal = parseFloat(fatura.jurosR ?? "0") || 0;
    juros  = jurosRVal > 0
      ? jurosRVal
      : calcularJurosMensalProRata(base, parseFloat(fatura.jurosMensalPercent ?? "0") || 0, diasAtraso);
  }

  const efetivo = Math.max(Math.round((base - desconto - abatimento + multa + juros + acrescimo) * 100) / 100, 0.01);
  return { base, desconto, abatimento, multa, juros, acrescimo, efetivo, estaVencida, diasAtraso };
}

/**
 * Compacta a descrição base para caber no checkout InfinitePay junto com encargos.
 * Ex: "Pedido #2206 – Parcela 1/2" → "#2206 P.1/2"
 *     "Pedido #2205"               → "#2205"
 */
function comprimirBase(descricao: string): string {
  const comParcela = descricao.match(/#(\d+).*[Pp]arcela\s*(\d+\/\d+)/);
  if (comParcela) return `#${comParcela[1]} P.${comParcela[2]}`;
  const soPedido = descricao.match(/#(\d+)/);
  if (soPedido) return `#${soPedido[1]}`;
  // fallback: trunca em limite de palavra
  return descricao.length <= 15 ? descricao : descricao.slice(0, 15).replace(/\s+\S*$/, "");
}

/**
 * Monta descrição do item para exibição na página de checkout da InfinitePay.
 * InfinitePay exibe ~55 chars antes de truncar com "...".
 * Se a fatura está vencida, acrescenta dias de atraso e os valores aplicados.
 */
function montarDescricaoItem(
  descricaoBase: string,
  det: ReturnType<typeof calcularDetalhesEfetivos>
): string {
  if (!det.estaVencida) return descricaoBase.slice(0, 100);

  const partes: string[] = [];
  if (det.diasAtraso > 0)  partes.push(`🔴${det.diasAtraso}d`);
  if (det.multa      > 0)  partes.push(`M.${fmtBRL(det.multa)}`);
  if (det.juros      > 0)  partes.push(`J.${fmtBRL(det.juros)}`);
  if (det.desconto   > 0)  partes.push(`Desc.-${fmtBRL(det.desconto)}`);
  if (det.acrescimo  > 0)  partes.push(`Acrés.${fmtBRL(det.acrescimo)}`);

  if (partes.length === 0) return descricaoBase.slice(0, 100);

  const sufixo = " | " + partes.join(" | ");
  const base = comprimirBase(descricaoBase);
  return (base + sufixo).slice(0, 100);
}

export function calcularValorEfetivo(fatura: {
  valor: string;
  vencimento?: string | null;
  descontoR?: string | null;
  abatimentoR?: string | null;
  multaR?: string | null;
  multaPercent?: string | null;
  jurosR?: string | null;
  jurosMensalPercent?: string | null;
  acrescimoR?: string | null;
}): number {
  // Mantém o total individual e o total agrupado com a mesma regra de encargos.
  return calcularDetalhesEfetivos(fatura).efetivo;
}

export async function emitirLinkInfinitepay(
  fatura: Fatura,
  cliente: Cliente,
  handle: string,
  webhookUrl: string,
  redirectUrl?: string
): Promise<InfinitepayLinkResult> {
  const email = exigirEmailInfinitepay(cliente);
  const det = calcularDetalhesEfetivos(fatura);
  const valorCentavos = Math.round(det.efetivo * 100);
  const orderNsu = `fatura-${fatura.id}-${Date.now()}`;

  const descricaoBase = fatura.descricao
    ? fatura.descricao
    : `Fatura #${fatura.id}`;
  const descricao = montarDescricaoItem(descricaoBase, det);

  const payload: Record<string, unknown> = {
    handle,
    items: [
      {
        quantity: 1,
        price: valorCentavos,
        description: descricao,
      },
    ],
    order_nsu: orderNsu,
    webhook_url: webhookUrl,
  };

  // Inclui dados do cliente para pular a etapa de Contato no checkout
  // phone_number em formato E.164 é obrigatório para pré-preenchimento
  const customerData: Record<string, string> = {
    name: cliente.nome,
  };
  const telDigits = cliente.telefone?.replace(/\D/g, "");
  if (telDigits && telDigits !== "00000000000" && telDigits.length >= 10) {
    customerData.phone_number = formatarTelefoneE164(cliente.telefone);
  }
  customerData.email = email;
  const documento = cliente.documento ?? cliente.cnpj ?? null;
  if (documento) {
    customerData.document = documento.replace(/\D/g, "");
  }
  payload.customer = customerData;

  const address = montarEnderecoInfinitepay(cliente);
  if (address) payload.address = address.data;

  if (redirectUrl) {
    payload.redirect_url = redirectUrl;
  }

  const resp = await fetch(`${API_BASE}/links`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });

  if (!resp.ok) {
    const body = await resp.text().catch(() => "");
    logger.error({ status: resp.status, body }, "Erro InfinitePay ao emitir link");
    throw new Error(mensagemErroInfinitepay(resp.status));
  }

  const data = (await resp.json()) as {
    link?: string;
    url?: string;
    payment_link?: string;
    slug?: string;
    order_nsu?: string;
  };

  const link = data.link ?? data.url ?? data.payment_link;
  if (!link) {
    logger.error({ data }, "InfinitePay não retornou link na resposta");
    throw new Error("InfinitePay não retornou o link de pagamento");
  }

  return {
    link,
    orderNsu: data.order_nsu ?? orderNsu,
    slug: data.slug,
    addressHash: address?.hash ?? null,
  };
}

export interface FaturaItemAgrupado {
  id: number;
  descricao: string | null;
  valor: string;
  vencimento?: string | null;
  descontoR?: string | null;
  abatimentoR?: string | null;
  multaR?: string | null;
  multaPercent?: string | null;
  jurosR?: string | null;
  jurosMensalPercent?: string | null;
  acrescimoR?: string | null;
}

export async function emitirLinkAgrupadoInfinitepay(
  faturas: FaturaItemAgrupado[],
  cliente: Cliente,
  handle: string,
  webhookUrl: string
): Promise<InfinitepayLinkResult & { total: number }> {
  const email = exigirEmailInfinitepay(cliente);
  const total = faturas.reduce((s, f) => s + calcularValorEfetivo(f), 0);
  const ids = faturas.map((f) => f.id).join("_");
  const orderNsu = `grupo-${ids}-${Date.now()}`;

  const items = faturas.map((f) => {
    const det = calcularDetalhesEfetivos(f);
    const descBase = f.descricao ?? `Fatura #${f.id}`;
    return {
      quantity: 1,
      price: Math.round(det.efetivo * 100),
      description: montarDescricaoItem(descBase, det),
    };
  });

  const payload: Record<string, unknown> = {
    handle,
    items,
    order_nsu: orderNsu,
    webhook_url: webhookUrl,
  };

  const customerData: Record<string, string> = { name: cliente.nome };
  const telDigits = cliente.telefone?.replace(/\D/g, "");
  if (telDigits && telDigits !== "00000000000" && telDigits.length >= 10) {
    customerData.phone_number = `+55${telDigits.startsWith("55") ? telDigits.slice(2) : telDigits}`;
  }
  customerData.email = email;
  const documento = cliente.documento ?? cliente.cnpj ?? null;
  if (documento) customerData.document = documento.replace(/\D/g, "");
  payload.customer = customerData;

  const address = montarEnderecoInfinitepay(cliente);
  if (address) payload.address = address.data;

  const resp = await fetch(`${API_BASE}/links`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });

  if (!resp.ok) {
    const body = await resp.text().catch(() => "");
    logger.error({ status: resp.status, body }, "Erro InfinitePay ao emitir link agrupado");
    throw new Error(mensagemErroInfinitepay(resp.status));
  }

  const data = (await resp.json()) as {
    link?: string;
    url?: string;
    payment_link?: string;
    slug?: string;
    order_nsu?: string;
  };

  const link = data.link ?? data.url ?? data.payment_link;
  if (!link) {
    throw new Error("InfinitePay não retornou o link de pagamento");
  }

  return {
    link,
    orderNsu: data.order_nsu ?? orderNsu,
    slug: data.slug,
    addressHash: address?.hash ?? null,
    total,
  };
}

export async function consultarPagamentoInfinitepay(
  handle: string,
  orderNsu: string,
  slug?: string,
  transactionNsu?: string,
): Promise<{ paid: boolean; captureMethod?: string; paidAmount?: number }> {
  const payload: Record<string, string> = { handle, order_nsu: orderNsu };
  if (slug) payload.slug = slug;
  if (transactionNsu) payload.transaction_nsu = transactionNsu;

  const resp = await fetch(`${API_BASE}/payment_check`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });

  if (!resp.ok) {
    const body = await resp.text().catch(() => "");
    throw new Error(`InfinitePay payment_check retornou ${resp.status}: ${body}`);
  }

  const data = (await resp.json()) as {
    paid?: boolean;
    capture_method?: string;
    paid_amount?: number;
  };

  return {
    paid: data.paid ?? false,
    captureMethod: data.capture_method,
    paidAmount: data.paid_amount,
  };
}

