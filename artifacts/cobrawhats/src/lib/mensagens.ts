import { Fatura } from "@workspace/api-client-react";

export type TipoMensagem = "condicao_pagamento" | "aviso_vencimento" | "preventiva" | "dia_vencimento" | "atraso_curto" | "negociacao" | "formal";

export interface ParcelaInfo {
  vencimento: string;
  valor: number;
  numeroPedido?: string | null;
  parcelaAtual?: number | null;
  parcelaTotal?: number | null;
}

export function gerarMensagemAvisoVencimento(
  nome: string,
  numeroPedido: string | null | undefined,
  parcelaAtual: number | null | undefined,
  parcelaTotal: number | null | undefined,
  emissao: string,
  valor: number,
  vencimento: string,
  link: string,
  nomeEmpresa = "Minha Empresa"
): string {
  const primeiroNome = nome.split(" ")[0];
  const pedidoParcela = numeroPedido
    ? parcelaAtual && parcelaTotal && parcelaTotal > 1
      ? `${numeroPedido}-${parcelaAtual}/${parcelaTotal}`
      : numeroPedido
    : "—";
  return `*Olá, ${primeiroNome}*\n\nAgradecemos por sua compra na *${nomeEmpresa}*. Abaixo está o link com chave Pix para pagamento.\n\n📋 Pedido: ${pedidoParcela}\n📆 Emissão: ${formatDataPtBR(emissao)}\n💰 Valor: ${formatMoeda(valor)}\n📅 Vencimento: *${formatDataPtBR(vencimento)}*\n\nCheckout de Pagamentos👇Pix toque copie.\n${link}`;
}

export function gerarMensagemCondicaoPagamento(
  nome: string,
  numeroPedido: string,
  valorTotal: number,
  dataEmissao: string,
  parcelas: ParcelaInfo[],
  nomeEmpresa = "Minha Empresa"
): string {
  const primeiroNome = nome.split(" ")[0];
  const parcelasStr = parcelas
    .map((p) => {
      const label = p.parcelaAtual && p.parcelaTotal && p.parcelaTotal > 1
        ? `${p.numeroPedido ?? numeroPedido}-${p.parcelaAtual}/${p.parcelaTotal}   `
        : "";
      return `${label}${formatDataPtBR(p.vencimento)}   ${formatMoeda(p.valor)}`;
    })
    .join("\n");

  return `*Olá, ${primeiroNome}*\n\nO vencimento de sua compra *Pedido N° ${numeroPedido} valor total de R$ ${valorTotal.toFixed(2).replace(".", ",")}* emitido em ${formatDataPtBR(dataEmissao)} foi programado para:\n\n*CONDIÇÃO DE PAGAMENTO:*\n\n${parcelasStr}\n\nBom trabalho para você!\n\nFique por dentro das nossas novidades no Instagram:\n👉 @sabbathprofissionalmoc\n—\n${nomeEmpresa}`;
}

export function formatMoeda(valor: number): string {
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(valor);
}

export function formatDataPtBR(data: string): string {
  const d = new Date(data + "T00:00:00");
  return d.toLocaleDateString("pt-BR");
}

export interface CriteriosCobranca {
  critPreventivaDe?: number | null;
  critPreventivaAte?: number | null;
  critAtrasoCurtoDe?: number | null;
  critAtrasoCurtoAte?: number | null;
  critNegociacaoDe?: number | null;
  critNegociacaoAte?: number | null;
  critFormalMinimo?: number | null;
}

export function determinaTipoMensagem(
  diasAtraso: number,
  diasParaVencer: number | null,
  crit?: CriteriosCobranca
): TipoMensagem | null {
  const prevDe  = crit?.critPreventivaDe  ?? 3;
  const prevAte = crit?.critPreventivaAte ?? 5;
  const acDe    = crit?.critAtrasoCurtoDe ?? 1;
  const acAte   = crit?.critAtrasoCurtoAte ?? 2;
  const negDe   = crit?.critNegociacaoDe  ?? 5;
  const negAte  = crit?.critNegociacaoAte ?? 7;
  const formMin = crit?.critFormalMinimo  ?? 15;

  if (diasParaVencer !== null && diasParaVencer >= prevDe && diasParaVencer <= prevAte) return "preventiva";
  if (diasParaVencer === 0) return "dia_vencimento";
  if (diasAtraso >= acDe && diasAtraso <= acAte) return "atraso_curto";
  if (diasAtraso >= negDe && diasAtraso <= negAte) return "negociacao";
  if (diasAtraso >= formMin) return "formal";
  return null;
}

export function gerarMensagemPreventiva(
  nome: string, valor: number, vencimento: string, link: string, descricao: string, nomeEmpresa = "Minha Empresa"
): string {
  return `PREVISAO DE VENCIMENTO\n\nOla ${nome},\n\nLembramos que sua fatura ${descricao} no valor de ${formatMoeda(valor)} vence em ${formatDataPtBR(vencimento)}.\n\nPague antecipadamente:\n${link}\n\nDica: Pagamento antecipado evita esquecimentos e multas.\n\nQualquer duvida, estamos aqui!\n\n---\n${nomeEmpresa} - Cuidando do seu credito`;
}

export function gerarMensagemDiaVencimento(
  nome: string, valor: number, link: string, descricao: string, nomeEmpresa = "Minha Empresa"
): string {
  return `HOJE E O DIA DO VENCIMENTO\n\n${nome}, sua fatura ${descricao} de ${formatMoeda(valor)} vence HOJE!\n\nPague agora:\n${link}\n\nAgradecemos pela preferencia!\n\n---\n${nomeEmpresa}`;
}

export function gerarMensagemAtrasoCurto(
  nome: string,
  valor: number,
  dias: number,
  link: string,
  descricao: string,
  nomeEmpresa = "Minha Empresa",
  numeroPedido?: string | null,
  parcelaAtual?: number | null,
  parcelaTotal?: number | null,
  vencimento?: string | null,
): string {
  const pedido = numeroPedido ?? descricao;
  const parcelaStr = parcelaAtual && parcelaTotal
    ? `*${parcelaAtual}/${parcelaTotal}*`
    : "";
  const vencimentoStr = vencimento ? `*${formatDataPtBR(vencimento)}*` : "";
  return `-- PARCELA EM ATRASO --\n\nOla\n${nome}\n\nSua compra pedido Nº ${pedido} parcela ${parcelaStr} com vencimento em ${vencimentoStr} no Valor de ${formatMoeda(valor)} está em atraso.\n\nProvidencie o pagamento para regularização.\nSe já pagou desconsidere este lembrete.\n\nCheckout Pagamento 👇 Pix Toque Copie\n${link}`;
}

export function gerarMensagemNegociacao(
  nome: string, valor: number, dias: number, link: string, descricao: string, nomeEmpresa = "Minha Empresa"
): string {
  const desconto = valor * 0.1;
  const parcelas = valor / 3;
  return `OPORTUNIDADE DE RENEGOCIACAO\n\nOla ${nome}, sua fatura ${descricao} de ${formatMoeda(valor)} esta ha ${dias} dias em atraso.\n\nPara evitar restricoes no CPF, oferecemos:\n\nOPCAO 1: A vista com 10% OFF - ${formatMoeda(valor - desconto)}\nOPCAO 2: Parcelamento em 3x - ${formatMoeda(parcelas)}/mes\n\nRenegocie agora: ${link}\n\n---\n${nomeEmpresa} - Boa fe sempre`;
}

export function gerarMensagemFormal(
  nome: string, valor: number, dias: number, descricao: string, nomeEmpresa = "Minha Empresa"
): string {
  const valorAtualizado = valor * 1.15;
  return `COMUNICADO FORMAL - PRE-NEGATIVACAO\n\nPrezado(a) ${nome},\n\nSua divida referente a ${descricao} no valor original de ${formatMoeda(valor)} esta ha ${dias} dias em atraso.\n\nSITUACAO ATUAL:\n- Debito total: ${formatMoeda(valorAtualizado)}\n- Status: Pre-negativacao\n\nCONSEQUENCIAS:\n1. Inclusao do CPF no Serasa/SPC\n2. Restricao de credito\n\nULTIMA CHANCE: Entre em contato imediatamente.\n\n---\n${nomeEmpresa} - Recuperacao de Credito`;
}

export function gerarMensagemParaFatura(fatura: Fatura, nomeEmpresa = "Minha Empresa"): { tipo: TipoMensagem | null; mensagem: string } {
  if (fatura.status === "pago") {
    return { tipo: null, mensagem: "" };
  }

  const tipo = determinaTipoMensagem(fatura.diasAtraso, fatura.diasParaVencer ?? null);
  const link = fatura.linkPagamento ?? `https://pagamento.cobrawhats.com/pay/${fatura.id}`;
  const descricao = fatura.descricao ?? "Fatura";

  let mensagem = "";
  if (tipo === "preventiva") mensagem = gerarMensagemPreventiva(fatura.clienteNome, fatura.valor, fatura.vencimento, link, descricao, nomeEmpresa);
  else if (tipo === "dia_vencimento") mensagem = gerarMensagemDiaVencimento(fatura.clienteNome, fatura.valor, link, descricao, nomeEmpresa);
  else if (tipo === "atraso_curto") mensagem = gerarMensagemAtrasoCurto(fatura.clienteNome, fatura.valor, fatura.diasAtraso, link, descricao, nomeEmpresa, fatura.numeroPedido, fatura.parcelaAtual, fatura.parcelaTotal, fatura.vencimento);
  else if (tipo === "negociacao") mensagem = gerarMensagemNegociacao(fatura.clienteNome, fatura.valor, fatura.diasAtraso, link, descricao, nomeEmpresa);
  else if (tipo === "formal") mensagem = gerarMensagemFormal(fatura.clienteNome, fatura.valor, fatura.diasAtraso, descricao, nomeEmpresa);
  else mensagem = gerarMensagemAtrasoCurto(fatura.clienteNome, fatura.valor, fatura.diasAtraso || 1, link, descricao, nomeEmpresa, fatura.numeroPedido, fatura.parcelaAtual, fatura.parcelaTotal, fatura.vencimento);

  return { tipo, mensagem };
}

/** Mapeamento tipo → chave de template nas configurações */
export const TIPO_TEMPLATE_KEY: Record<TipoMensagem, string> = {
  condicao_pagamento: "templateCondicaoPagamento",
  aviso_vencimento: "templateAvisoVencimento",
  preventiva: "templatePreventiva",
  dia_vencimento: "templateDiaVencimento",
  atraso_curto: "templateAtrasoCurto",
  negociacao: "templateNegociacao",
  formal: "templateFormal",
};

/**
 * Aplica um template (string com {variáveis}) usando os dados reais da fatura.
 * Usado quando o usuário salvou um template personalizado em Configurações.
 */
export function resolverTemplate(
  template: string,
  fatura: Fatura,
  nomeEmpresa: string,
  parcelas?: ParcelaInfo[]
): string {
  const link = fatura.linkPagamento ?? `https://pagamento.cobrawhats.com/pay/${fatura.id}`;
  const descricao = fatura.descricao ?? "Fatura";
  const dias = fatura.diasAtraso ?? 1;
  const valor = fatura.valor;
  const emissao = fatura.emissaoPedido ?? fatura.emissao ?? fatura.vencimento;
  const primeiroNome = fatura.clienteNome.split(" ")[0];

  const numeroPedidoParcela = fatura.numeroPedido
    ? fatura.parcelaAtual && fatura.parcelaTotal && fatura.parcelaTotal > 1
      ? `${fatura.numeroPedido}-${fatura.parcelaAtual}/${fatura.parcelaTotal}`
      : fatura.numeroPedido
    : "—";

  const usarParcelas =
    parcelas && parcelas.length > 0
      ? parcelas
      : [{ vencimento: fatura.vencimento, valor: fatura.valor, numeroPedido: fatura.numeroPedido, parcelaAtual: fatura.parcelaAtual, parcelaTotal: fatura.parcelaTotal }];

  const valorTotal = usarParcelas.reduce((s, p) => s + p.valor, 0);

  const listaParcelas = usarParcelas
    .map((p) => {
      const label =
        p.parcelaAtual && p.parcelaTotal && p.parcelaTotal > 1
          ? `${p.numeroPedido ?? fatura.numeroPedido ?? ""}-${p.parcelaAtual}/${p.parcelaTotal}   `
          : "";
      return `${label}${formatDataPtBR(p.vencimento)}   ${formatMoeda(p.valor)}`;
    })
    .join("\n");

  const vars: Record<string, string> = {
    primeiroNome,
    nome: fatura.clienteNome,
    empresa: nomeEmpresa,
    pedido: fatura.numeroPedido ?? "—",
    numeroPedidoParcela,
    valorTotal: formatMoeda(valorTotal),
    emissao: formatDataPtBR(emissao),
    vencimento: formatDataPtBR(fatura.vencimento),
    valor: formatMoeda(valor),
    link,
    descricao,
    dias: String(dias),
    multa: formatMoeda(valor * 0.02),
    multaPercent: "2%",
    desconto: formatMoeda(valor * 0.1),
    valorAtualizado: formatMoeda(valor * 1.15),
    lista_parcelas: listaParcelas,
    parcelas: (() => {
      if (fatura.parcelaAtual && fatura.parcelaTotal) {
        return `${fatura.parcelaAtual}/${fatura.parcelaTotal}`;
      }
      const m = (fatura.descricao ?? "").match(/\bParcela\s+(\d+)\s*\/\s*(\d+)/i);
      return m ? `${m[1]}/${m[2]}` : "";
    })(),
    parcela: (() => {
      const total = fatura.parcelaTotal
        ?? (() => {
          const m = (fatura.descricao ?? "").match(/\bParcela\s+\d+\s*\/\s*(\d+)/i);
          return m ? parseInt(m[1], 10) : null;
        })();
      return formatMoeda(total && total > 1 ? valor / total : valor);
    })(),
  };

  return template.replace(/\{(\w+)\}/g, (_, key) => vars[key] ?? `{${key}}`);
}

/** Template padrão para mensagem PIX */
export const DEFAULT_TEMPLATE_PIX = `*Olá, {primeiroNome}*\n\nAgradecemos por sua compra na *{empresa}*. Abaixo está o link com chave Pix para pagamento.\n\n📋 Pedido: {referente}\n📆 Emissão: {emissao}\n💰 Valor: {valor}\n📅 Vencimento: *{vencimento}*\n\n*Checkout de Pagamentos👇Pix toque copie.*\n{link}`;

export interface PixTemplateVars {
  nome: string;
  primeiroNome: string;
  empresa: string;
  referente: string;
  pedido: string;
  valor: string;
  vencimento: string;
  emissao: string;
  parcelas: string;
  link: string;
}

export function resolverTemplatePix(
  template: string,
  vars: PixTemplateVars
): string {
  const map: Record<string, string> = { ...vars };
  return template.replace(/\{(\w+)\}/g, (_, key) => map[key] ?? `{${key}}`);
}

export interface FaturaAgrupada {
  descricao: string;
  valor: number;
  vencimento: string;
  numeroPedido?: string | null;
  parcelaAtual?: number | null;
  parcelaTotal?: number | null;
  diasAtraso?: number;
}

export function gerarMensagemCobrancaAgrupada(
  nome: string,
  faturas: FaturaAgrupada[],
  link: string,
  nomeEmpresa = "Minha Empresa"
): string {
  const primeiroNome = nome.split(" ")[0];
  const total = faturas.reduce((s, f) => s + f.valor, 0);

  const listaFaturas = faturas
    .map((f) => {
      const pedido = f.numeroPedido ?? f.descricao;
      const parcelaStr = f.parcelaAtual && f.parcelaTotal && f.parcelaTotal > 1
        ? ` Parcela ${f.parcelaAtual}/${f.parcelaTotal}`
        : "";
      return `📦 Pedido ${pedido}${parcelaStr}   ${formatDataPtBR(f.vencimento)}   ${formatMoeda(f.valor)}`;
    })
    .join("\n");

  return `-- COBRANÇAS EM ATRASO --\n\nOlá\n${nome}\n\nIdentificamos ${faturas.length} fatura${faturas.length > 1 ? "s" : ""} em atraso no seu cadastro:\n\n${listaFaturas}\n\n💰 *Total: ${formatMoeda(total)}*\n\nPara quitar todas de uma vez, utilize o link abaixo:\n\nCheckout de Pagamento 👇 Pix Toque Copie\n${link}\n\n_Se já efetuou o pagamento, por favor desconsidere este aviso._\n\n—\n${nomeEmpresa}`;
}

export function resolverTemplateAgrupado(
  template: string,
  nome: string,
  faturas: FaturaAgrupada[],
  link: string,
  nomeEmpresa: string
): string {
  const primeiroNome = nome.split(" ")[0];
  const total = faturas.reduce((s, f) => s + f.valor, 0);
  const listaFaturas = faturas
    .map((f) => {
      const pedido = f.numeroPedido ?? f.descricao;
      const parcelaStr = f.parcelaAtual && f.parcelaTotal && f.parcelaTotal > 1
        ? ` Parcela ${f.parcelaAtual}/${f.parcelaTotal}`
        : "";
      return `📦 Pedido ${pedido}${parcelaStr}   ${formatDataPtBR(f.vencimento)}   ${formatMoeda(f.valor)}`;
    })
    .join("\n");
  const vars: Record<string, string> = {
    nome,
    primeiroNome,
    empresa: nomeEmpresa,
    lista_faturas: listaFaturas,
    total: formatMoeda(total),
    link,
    quantidade: String(faturas.length),
  };
  return template.replace(/\{(\w+)\}/g, (_, key) => vars[key] ?? `{${key}}`);
}

export function gerarMensagemParaCliente(nome: string, telefone: string, nomeEmpresa = "Minha Empresa"): string {
  return `LEMBRETE DE COBRANCA\n\nOla ${nome},\n\nEntramos em contato para informar que existem faturas em aberto vinculadas ao seu cadastro.\n\nPor favor, acesse o portal do cliente ou entre em contato conosco para regularizar sua situacao e evitar multas e juros.\n\nAgradecemos sua atencao.\n\n---\n${nomeEmpresa}`;
}
