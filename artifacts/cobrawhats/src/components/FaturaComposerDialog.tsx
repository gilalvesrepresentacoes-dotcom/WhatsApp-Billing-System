import { useState, useEffect, useMemo, useRef, useCallback } from "react";
import {
  type Fatura,
  type ChavePix,
  useRegistrarHistoricoMensagem,
  useGetConfiguracoes,
  getListHistoricoMensagensQueryKey,
  getListFaturasQueryKey,
  useListFaturas,
  useCreateEnvio,
  getListEnviosQueryKey,
  useSalvarPixExtracao,
  useUpdateFatura,
} from "@workspace/api-client-react";
import { gerarPixBrCode } from "@/lib/pix-brcode";
import { useQueryClient } from "@tanstack/react-query";
import {
  type TipoMensagem,
  type ParcelaInfo,
  type FaturaAgrupada,
  gerarMensagemParaFatura,
  gerarMensagemAvisoVencimento,
  gerarMensagemPreventiva,
  gerarMensagemDiaVencimento,
  gerarMensagemAtrasoCurto,
  gerarMensagemNegociacao,
  gerarMensagemFormal,
  gerarMensagemCondicaoPagamento,
  gerarMensagemCobrancaAgrupada,
  resolverTemplate,
  resolverTemplatePix,
  resolverTemplateAgrupado,
  DEFAULT_TEMPLATE_PIX,
  formatMoeda,
  formatDataPtBR,
  TIPO_TEMPLATE_KEY,
} from "@/lib/mensagens";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { Copy, Check, RotateCcw, ExternalLink, MessageCircle, Sparkles, BookTemplate, QrCode, Link2, ArrowRight, AlertTriangle } from "lucide-react";
import { useToast } from "@/hooks/use-toast";

async function copiarTexto(texto: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(texto);
      return true;
    }
  } catch { /* fallback */ }
  // Fallback: textarea trick (funciona mesmo em iframes sem permissão de clipboard)
  try {
    const el = document.createElement("textarea");
    el.value = texto;
    el.style.cssText = "position:fixed;top:-9999px;left:-9999px;opacity:0";
    document.body.appendChild(el);
    el.focus();
    el.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(el);
    return ok;
  } catch { return false; }
}

type ExtendedTipo = TipoMensagem | "pix" | "agrupada" | "pix_copia_cola";

const TIPOS: ExtendedTipo[] = [
  "condicao_pagamento",
  "aviso_vencimento",
  "preventiva",
  "dia_vencimento",
  "atraso_curto",
  "negociacao",
  "formal",
  "pix",
  "agrupada",
  "pix_copia_cola",
];

const TIPO_LABELS: Record<ExtendedTipo, string> = {
  condicao_pagamento: "Condição Pagamento",
  aviso_vencimento: "Aviso Vencimento",
  preventiva: "Preventiva",
  dia_vencimento: "Dia do Vencimento",
  atraso_curto: "Atraso Curto",
  negociacao: "Negociação",
  formal: "Formal",
  pix: "Boleto/CNAB",
  agrupada: "Cobrança Agrupada",
  pix_copia_cola: "PIX Copia e Cola",
};

const TIPO_COLORS: Record<ExtendedTipo, string> = {
  condicao_pagamento: "border-emerald-200 bg-white text-emerald-500 hover:bg-emerald-50 hover:border-emerald-300",
  aviso_vencimento:   "border-emerald-300 bg-white text-emerald-600 hover:bg-emerald-50 hover:border-emerald-400",
  preventiva:         "border-green-300   bg-white text-green-600   hover:bg-green-50   hover:border-green-400",
  dia_vencimento:     "border-green-400   bg-white text-green-700   hover:bg-green-50   hover:border-green-500",
  atraso_curto:       "border-green-500   bg-white text-green-700   hover:bg-green-100  hover:border-green-600",
  negociacao:         "border-green-600   bg-white text-green-800   hover:bg-green-100  hover:border-green-700",
  formal:             "border-green-700   bg-white text-green-900   hover:bg-green-100  hover:border-green-800",
  pix:                "border-blue-400    bg-white text-blue-700   hover:bg-blue-50    hover:border-blue-500",
  agrupada:           "border-orange-400  bg-white text-orange-700  hover:bg-orange-50  hover:border-orange-500",
  pix_copia_cola:     "border-violet-400  bg-white text-violet-700  hover:bg-violet-50  hover:border-violet-500",
};

const TIPO_SELECTED: Record<ExtendedTipo, string> = {
  condicao_pagamento: "bg-emerald-500 border-emerald-500 text-white",
  aviso_vencimento:   "bg-emerald-600 border-emerald-600 text-white",
  preventiva:         "bg-green-600   border-green-600   text-white",
  dia_vencimento:     "bg-green-700   border-green-700   text-white",
  atraso_curto:       "bg-green-700   border-green-700   text-white",
  negociacao:         "bg-green-800   border-green-800   text-white",
  formal:             "bg-green-900   border-green-900   text-white",
  pix:                "bg-blue-600    border-blue-600    text-white",
  agrupada:           "bg-orange-500  border-orange-500  text-white",
  pix_copia_cola:     "bg-violet-600  border-violet-600  text-white",
};

function gerarPorTipoFallback(
  tipo: TipoMensagem,
  fatura: Fatura,
  nomeEmpresa: string,
  parcelas?: ParcelaInfo[]
): string {
  const link = fatura.linkPagamento ?? `https://pagamento.cobrawhats.com/pay/${fatura.id}`;
  const descricao = fatura.descricao ?? "Fatura";
  const dias = fatura.diasAtraso ?? 1;

  switch (tipo) {
    case "aviso_vencimento": {
      const emissao = fatura.emissaoPedido ?? fatura.emissao ?? fatura.vencimento;
      return gerarMensagemAvisoVencimento(
        fatura.clienteNome,
        fatura.numeroPedido,
        fatura.parcelaAtual,
        fatura.parcelaTotal,
        emissao,
        fatura.valor,
        fatura.vencimento,
        link,
        nomeEmpresa
      );
    }
    case "condicao_pagamento": {
      const numeroPedido = fatura.numeroPedido ?? `#${fatura.id}`;
      const emissao = fatura.emissaoPedido ?? fatura.emissao ?? fatura.vencimento;
      const usarParcelas: ParcelaInfo[] =
        parcelas && parcelas.length > 0
          ? parcelas
          : [
              {
                vencimento: fatura.vencimento,
                valor: fatura.valor,
                numeroPedido: fatura.numeroPedido,
                parcelaAtual: fatura.parcelaAtual,
                parcelaTotal: fatura.parcelaTotal,
              },
            ];
      const total = usarParcelas.reduce((s, p) => s + p.valor, 0);
      return gerarMensagemCondicaoPagamento(
        fatura.clienteNome,
        numeroPedido,
        total,
        emissao,
        usarParcelas,
        nomeEmpresa
      );
    }
    case "preventiva":
      return gerarMensagemPreventiva(fatura.clienteNome, fatura.valor, fatura.vencimento, link, descricao, nomeEmpresa);
    case "dia_vencimento":
      return gerarMensagemDiaVencimento(fatura.clienteNome, fatura.valor, link, descricao, nomeEmpresa);
    case "atraso_curto":
      return gerarMensagemAtrasoCurto(fatura.clienteNome, fatura.valor, dias, link, descricao, nomeEmpresa, fatura.numeroPedido, fatura.parcelaAtual, fatura.parcelaTotal, fatura.vencimento);
    case "negociacao":
      return gerarMensagemNegociacao(fatura.clienteNome, fatura.valor, dias, link, descricao, nomeEmpresa);
    case "formal":
      return gerarMensagemFormal(fatura.clienteNome, fatura.valor, dias, descricao, nomeEmpresa);
  }
}

interface FaturaComposerDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  fatura: Fatura;
  nomeEmpresa?: string;
  tipoInicial?: ExtendedTipo;
  /** Se true, garante que o link de pagamento aparece no final da mensagem */
  appendLink?: boolean;
  /** Chamado quando o operador aceita avançar para a próxima parcela */
  onProximaFatura?: (proxima: Fatura, tipo: ExtendedTipo) => void;
}

export function FaturaComposerDialog({
  open,
  onOpenChange,
  fatura,
  nomeEmpresa = "Minha Empresa",
  tipoInicial,
  appendLink = false,
  onProximaFatura,
}: FaturaComposerDialogProps) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const registrar = useRegistrarHistoricoMensagem();

  const { data: config } = useGetConfiguracoes();
  const { data: todasFaturas } = useListFaturas({ clienteId: fatura.clienteId });

  const parcelasDoPedido = useMemo((): ParcelaInfo[] => {
    if (!todasFaturas || !fatura.numeroPedido) return [];
    return todasFaturas
      .filter((f) => f.numeroPedido === fatura.numeroPedido)
      .sort((a, b) => a.vencimento.localeCompare(b.vencimento))
      .map((f) => ({
        vencimento: f.vencimento,
        valor: f.valor,
        numeroPedido: f.numeroPedido,
        parcelaAtual: f.parcelaAtual,
        parcelaTotal: f.parcelaTotal,
      }));
  }, [todasFaturas, fatura.numeroPedido]);

  /** Próxima parcela não paga do mesmo pedido, ordenada por parcelaAtual */
  const proximaParcela = useMemo((): Fatura | null => {
    if (!todasFaturas || !fatura.numeroPedido || !onProximaFatura) return null;
    const candidatas = todasFaturas
      .filter((f) =>
        f.numeroPedido === fatura.numeroPedido &&
        f.id !== fatura.id &&
        f.status !== "pago"
      )
      .sort((a, b) => (a.parcelaAtual ?? 0) - (b.parcelaAtual ?? 0));
    return candidatas[0] ?? null;
  }, [todasFaturas, fatura.numeroPedido, fatura.id, onProximaFatura]);

  const empresa = config?.nomeEmpresa ?? nomeEmpresa;

  /** Gera mensagem de cobrança agrupada com todas as faturas não pagas do cliente */
  function calcAgrupadaMsg(): { texto: string; usouTemplate: boolean } {
    const link = fatura.infinitepayLink ?? fatura.linkPagamento ?? "";
    const faturasNaoPagas = (todasFaturas ?? []).filter((f) => f.status !== "pago");
    const faturasAgrupadas: FaturaAgrupada[] = (faturasNaoPagas.length > 0 ? faturasNaoPagas : [fatura]).map((f) => ({
      descricao: f.descricao ?? f.numeroPedido ?? `#${f.id}`,
      valor: f.valor,
      vencimento: f.vencimento,
      numeroPedido: f.numeroPedido,
      parcelaAtual: f.parcelaAtual,
      parcelaTotal: f.parcelaTotal,
      diasAtraso: f.diasAtraso ?? undefined,
    }));
    const templatePersonalizado = config?.templateCobrancaAgrupada;
    const texto = templatePersonalizado
      ? resolverTemplateAgrupado(templatePersonalizado, fatura.clienteNome, faturasAgrupadas, link, empresa)
      : gerarMensagemCobrancaAgrupada(fatura.clienteNome, faturasAgrupadas, link, empresa);
    return { texto, usouTemplate: !!templatePersonalizado };
  }

  /** Gera mensagem PIX Copia e Cola com BR Code EMV embutido */
  function calcPixCopiaColaMsg(): { texto: string; usouTemplate: boolean; brcode: string | null } {
    const chavesPixList: ChavePix[] = (() => {
      if (!config?.chavesPixConfig) return [];
      try { return JSON.parse(config.chavesPixConfig) as ChavePix[]; } catch { return []; }
    })();

    if (chavesPixList.length === 0) {
      return {
        texto: "⚠️ Nenhuma chave PIX configurada.\n\nAcesse Configurações → PIX para cadastrar suas chaves antes de gerar mensagens PIX Copia e Cola.",
        usouTemplate: false,
        brcode: null,
      };
    }

    // Calcula valor efetivo (com multa/juros se vencido)
    const pNum = (v: unknown) => {
      if (v == null) return 0;
      const n = typeof v === "number" ? v : parseFloat(String(v).replace(",", "."));
      return isNaN(n) ? 0 : n;
    };
    const hoje = new Date(); hoje.setHours(0, 0, 0, 0);
    const venc = new Date(fatura.vencimento + "T00:00:00");
    const atrasado = venc < hoje && fatura.status !== "pago";
    const diasAtr = atrasado ? Math.floor((hoje.getTime() - venc.getTime()) / 86400000) : 0;
    const valorOriginal = pNum(fatura.valor);
    const desconto = pNum(fatura.descontoR);
    const abatimento = pNum(fatura.abatimentoR);
    const acrescimo = pNum(fatura.acrescimoR);
    let multa = 0, juros = 0;
    if (atrasado) {
      const multaR = pNum(fatura.multaR); const multaPct = pNum(fatura.multaPercent);
      multa = multaR > 0 ? multaR : (multaPct > 0 ? Math.round(valorOriginal * multaPct / 100 * 100) / 100 : 0);
      const jurosR = pNum(fatura.jurosR); const jurosMensal = pNum(fatura.jurosMensalPercent);
      juros = jurosR > 0 ? jurosR : (jurosMensal > 0 ? Math.round(valorOriginal * jurosMensal / 100 * diasAtr / 30 * 100) / 100 : 0);
    }
    const total = Math.round(Math.max(0, valorOriginal - desconto - abatimento + multa + juros + acrescimo) * 100) / 100;

    const chave = chavesPixList[0];
    const nomeRecebedor = (config?.nomeEmpresa ?? empresa).toUpperCase().slice(0, 25);
    const cidadeRecebedor = (config?.cidadeEmpresa ?? "CIDADE").toUpperCase().slice(0, 15);
    const txid = String(fatura.numeroPedido ?? fatura.id).replace(/[^a-zA-Z0-9]/g, "").slice(0, 25) || "FAT";

    const parcelaDesc = fatura.parcelaAtual && fatura.parcelaTotal
      ? ` ${fatura.parcelaAtual}/${fatura.parcelaTotal}`
      : "";
    const pedidoDesc = fatura.numeroPedido
      ? `Pedido ${fatura.numeroPedido}${parcelaDesc}`
      : `Fatura ${fatura.id}${parcelaDesc}`;

    const brcode = gerarPixBrCode({
      chave: chave.valor,
      valor: total,
      nomeRecebedor,
      cidadeRecebedor,
      txid,
      descricao: pedidoDesc.slice(0, 72),
    });

    const link = fatura.pixExtracaoLink ?? fatura.infinitepayLink ?? fatura.coraBoletoUrl ?? fatura.linkPagamento ?? `https://pagamento.cobrawhats.com/pay/${fatura.id}`;

    const moeda = (v: number) => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(v);
    const fmtD = (d: string) => { const [y, m, dia] = d.split("-"); return `${dia}/${m}/${y}`; };
    const primeiroNome = fatura.clienteNome.split(" ")[0];
    const pedidoRef = fatura.numeroPedido ? `#${fatura.numeroPedido}` : `#${fatura.id}`;

    // Usa template personalizado se configurado
    const templateSalvo = config?.templatePixCola || null;
    if (templateSalvo) {
      const parcelasStr = fatura.parcelaAtual && fatura.parcelaTotal
        ? `${fatura.parcelaAtual}/${fatura.parcelaTotal}`
        : "";
      const vars: Record<string, string> = {
        nome: fatura.clienteNome,
        primeiroNome,
        pedido: pedidoRef,
        valor: moeda(total),
        vencimento: fmtD(fatura.vencimento),
        descricao: fatura.descricao ?? "",
        parcelas: parcelasStr,
        nfe: (fatura as any).numeroNfe ?? "",
        vendedor: fatura.vendedor ?? "",
        representada: fatura.representada ?? "",
        formaPagamento: fatura.formaPagamento ?? "",
        categoria: fatura.categoria ?? "",
        observacao: fatura.observacao ?? "",
        link,
        brcode,
        empresa,
      };
      const texto = templateSalvo.replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? `{${k}}`);
      return { texto, usouTemplate: true, brcode };
    }

    let linhasExtras = "";
    if (diasAtr > 0) linhasExtras += `\n⏰ Em atraso: *${diasAtr} dias*`;
    if (multa > 0) linhasExtras += `\n🔴 Multa: *${moeda(multa)}*`;
    if (juros > 0) linhasExtras += `\n🔴 Juros: *${moeda(juros)}*`;

    const texto =
`*Olá, ${primeiroNome}!* 👋

Segue o código *PIX Copia e Cola* para pagamento:

📋 Pedido: *${pedidoRef}*
💰 Valor: *${moeda(total)}*
📅 Vencimento: *${fmtD(fatura.vencimento)}*${linhasExtras}

*Checkout de Pagamentos 👇 Pix toque copie.*
${link}

👇 *Ou copie o código PIX abaixo e cole no seu banco:*

${brcode}

_Basta copiar o código acima, abrir seu banco e selecionar "PIX Copia e Cola"._

— ${empresa}`;

    return { texto, usouTemplate: false, brcode };
  }

  /** Gera mensagem no formato PIX (extrator) a partir dos dados da fatura */
  function calcPixMsg(): { texto: string; usouTemplate: boolean } {
    const link = fatura.pixExtracaoLink ?? fatura.infinitepayLink ?? fatura.coraBoletoUrl ?? fatura.linkPagamento ?? `https://pagamento.cobrawhats.com/pay/${fatura.id}`;
    const templateSalvo = config?.templatePixPersonalizado && config?.templatePix
      ? config.templatePix
      : null;
    const tpl = templateSalvo ?? DEFAULT_TEMPLATE_PIX;
    const usouTemplate = !!templateSalvo;

    const numeroPedido = fatura.numeroPedido ?? fatura.descricao ?? "—";
    const parcelas = fatura.parcelaAtual && fatura.parcelaTotal
      ? `${fatura.parcelaAtual}/${fatura.parcelaTotal}`
      : "";
    const referente = fatura.parcelaAtual && fatura.parcelaTotal
      ? `${numeroPedido} - Parcela ${fatura.parcelaAtual}/${fatura.parcelaTotal}`
      : numeroPedido;
    const emissao = fatura.emissaoPedido ?? fatura.emissao ?? fatura.vencimento;

    const texto = resolverTemplatePix(tpl, {
      nome: fatura.clienteNome,
      primeiroNome: fatura.clienteNome.split(" ")[0],
      empresa,
      referente,
      pedido: numeroPedido,
      valor: formatMoeda(fatura.valor),
      vencimento: formatDataPtBR(fatura.vencimento),
      emissao: formatDataPtBR(emissao),
      parcelas,
      link,
    });
    return { texto, usouTemplate };
  }

  /** Retorna { texto, usouTemplate } para um tipo */
  function calcMsg(tipo: ExtendedTipo): { texto: string; usouTemplate: boolean } {
    let result: { texto: string; usouTemplate: boolean };

    if (tipo === "agrupada") {
      result = calcAgrupadaMsg();
    } else if (tipo === "pix_copia_cola") {
      const res = calcPixCopiaColaMsg();
      return { texto: res.texto, usouTemplate: res.usouTemplate };
    } else if (tipo === "pix") {
      result = calcPixMsg();
    } else {
      const chave = TIPO_TEMPLATE_KEY[tipo] as keyof typeof config;
      const templateSalvo = config ? (config[chave] as string | null | undefined) : null;
      const parcelas = tipo === "condicao_pagamento" ? parcelasDoPedido : undefined;

      if (templateSalvo) {
        result = { texto: resolverTemplate(templateSalvo, fatura, empresa, parcelas), usouTemplate: true };
      } else {
        result = { texto: gerarPorTipoFallback(tipo, fatura, empresa, parcelas), usouTemplate: false };
      }
    }

    if (appendLink) {
      const link = fatura.infinitepayLink ?? fatura.linkPagamento ?? `https://pagamento.cobrawhats.com/pay/${fatura.id}`;
      if (link && !result.texto.includes(link)) {
        result = { ...result, texto: result.texto + "\n\n" + link };
      }
    }

    return result;
  }

  const calcTipoAuto = (): TipoMensagem => {
    const { tipo } = gerarMensagemParaFatura(fatura, empresa);
    return tipo ?? "atraso_curto";
  };

  const [tipoAuto, setTipoAuto] = useState<TipoMensagem>(calcTipoAuto);
  const [tipoSelecionado, setTipoSelecionado] = useState<ExtendedTipo>("condicao_pagamento");
  const [mensagem, setMensagem] = useState(() => calcMsg("condicao_pagamento").texto);
  const [mensagemGerada, setMensagemGerada] = useState(() => calcMsg("condicao_pagamento").texto);
  const [usouTemplate, setUsouTemplate] = useState(() => calcMsg(calcTipoAuto()).usouTemplate);
  const [copied, setCopied] = useState(false);
  const [showSalvarEnvio, setShowSalvarEnvio] = useState(false);
  const [salvandoEnvio, setSalvandoEnvio] = useState(false);
  const [showProximaBanner, setShowProximaBanner] = useState(false);
  const [proximaCountdown, setProximaCountdown] = useState(5);
  const proximaAutoRef = useRef<{ parcela: Fatura; tipo: ExtendedTipo; semLink: boolean } | null>(null);
  const [pixBrCode, setPixBrCode] = useState<string | null>(null);
  const [pixCopiado, setPixCopiado] = useState(false);
  const [pixLinkGerado, setPixLinkGerado] = useState<string | null>(null);
  const salvarPixMutation = useSalvarPixExtracao();
  const updateFatura = useUpdateFatura();
  // Armazena a Promise de geração de link para evitar race condition no handleWhatsApp
  const pixLinkPromiseRef = useRef<Promise<string | null> | null>(null);

  const createEnvio = useCreateEnvio();

  // Reseta ao abrir/fechar o dialog
  useEffect(() => {
    if (!open) {
      setShowProximaBanner(false);
      setProximaCountdown(5);
      proximaAutoRef.current = null;
      return;
    }
    const t = calcTipoAuto();
    const tipo = tipoInicial ?? "condicao_pagamento";
    if (tipo === "pix_copia_cola") {
      const res = calcPixCopiaColaMsg();
      setPixBrCode(res.brcode);
      setTipoAuto(t); setTipoSelecionado(tipo);
      setMensagem(res.texto); setMensagemGerada(res.texto);
      setUsouTemplate(res.usouTemplate);
    } else {
      const { texto, usouTemplate: ut } = calcMsg(tipo);
      setPixBrCode(null);
      setTipoAuto(t); setTipoSelecionado(tipo);
      setMensagem(texto); setMensagemGerada(texto);
      setUsouTemplate(ut);
    }
    setPixCopiado(false);
    setPixLinkGerado(null);
    pixLinkPromiseRef.current = null;
    setCopied(false);
    setShowProximaBanner(false);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, fatura.id]);

  // Countdown automático quando o banner da próxima parcela abre
  const dismissProximaBanner = useCallback(() => {
    setShowProximaBanner(false);
    proximaAutoRef.current = null;
  }, []);

  useEffect(() => {
    if (!showProximaBanner || !proximaParcela || !onProximaFatura) {
      setProximaCountdown(5);
      return;
    }

    const semLink =
      tipoSelecionado !== "pix_copia_cola" &&
      !proximaParcela.linkPagamento &&
      !proximaParcela.pixExtracaoLink &&
      !proximaParcela.infinitepayLink &&
      !proximaParcela.coraBoletoUrl;

    proximaAutoRef.current = { parcela: proximaParcela, tipo: tipoSelecionado, semLink };
    setProximaCountdown(5);

    // Não avança automaticamente se há aviso de falta de link
    if (semLink) return;

    const interval = setInterval(() => {
      setProximaCountdown(prev => {
        if (prev <= 1) {
          clearInterval(interval);
          const ref = proximaAutoRef.current;
          if (ref && !ref.semLink) {
            setShowProximaBanner(false);
            onProximaFatura(ref.parcela, ref.tipo);
          }
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(interval);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showProximaBanner]);

  // Regenera condição pagamento ao carregar parcelas
  useEffect(() => {
    if (!open || tipoSelecionado !== "condicao_pagamento") return;
    const { texto, usouTemplate: ut } = calcMsg("condicao_pagamento");
    setMensagem(texto);
    setMensagemGerada(texto);
    setUsouTemplate(ut);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [parcelasDoPedido, open]);

  // Regenera cobrança agrupada ao carregar faturas do cliente
  useEffect(() => {
    if (!open || tipoSelecionado !== "agrupada") return;
    const { texto, usouTemplate: ut } = calcAgrupadaMsg();
    setMensagem(texto);
    setMensagemGerada(texto);
    setUsouTemplate(ut);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [todasFaturas, open]);

  // Regenera ao carregar configurações (templates podem ter chegado depois do dialog abrir)
  useEffect(() => {
    if (!open || !config) return;
    if (tipoSelecionado === "pix_copia_cola") {
      const res = calcPixCopiaColaMsg();
      setPixBrCode(res.brcode);
      setMensagem(res.texto); setMensagemGerada(res.texto);
      setUsouTemplate(res.usouTemplate);
    } else {
      const { texto, usouTemplate: ut } = calcMsg(tipoSelecionado);
      setMensagem(texto); setMensagemGerada(texto);
      setUsouTemplate(ut);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [config]);

  /** Salva o BR Code no backend, persiste o link na fatura e retorna o link público */
  async function gerarLinkPublicoPix(brcode: string): Promise<string | null> {
    try {
      const base = import.meta.env.BASE_URL.replace(/\/$/, "");
      const pNum = (v: unknown) => { const n = typeof v === "number" ? v : parseFloat(String(v ?? "").replace(",", ".")); return isNaN(n) ? 0 : n; };
      const hoje = new Date(); hoje.setHours(0, 0, 0, 0);
      const venc = new Date((fatura.vencimento ?? "") + "T00:00:00");
      const atrasado = venc < hoje && fatura.status !== "pago";
      const diasAtr = atrasado ? Math.floor((hoje.getTime() - venc.getTime()) / 86400000) : 0;
      const vo = pNum(fatura.valor);
      let multa = 0, juros = 0;
      if (atrasado) {
        const multaR = pNum(fatura.multaR); const multaPct = pNum(fatura.multaPercent);
        multa = multaR > 0 ? multaR : (multaPct > 0 ? Math.round(vo * multaPct / 100 * 100) / 100 : 0);
        const jurosR = pNum(fatura.jurosR); const jurosMensal = pNum(fatura.jurosMensalPercent);
        juros = jurosR > 0 ? jurosR : (jurosMensal > 0 ? Math.round(vo * jurosMensal / 100 * diasAtr / 30 * 100) / 100 : 0);
      }
      const valorEfetivo = Math.round(Math.max(0, vo - pNum(fatura.descontoR) - pNum(fatura.abatimentoR) + multa + juros + pNum(fatura.acrescimoR)) * 100) / 100;

      const saved = await salvarPixMutation.mutateAsync({
        data: {
          pixCode: brcode,
          clienteNome: fatura.clienteNome ?? undefined,
          referente: fatura.numeroPedido ? `Pedido #${fatura.numeroPedido}` : `Fatura #${fatura.id}`,
          valor: valorEfetivo,
          vencimento: fatura.vencimento ?? undefined,
          parcela: fatura.parcelaAtual ?? undefined,
          parcelaTotal: fatura.parcelaTotal ?? undefined,
        },
      });
      const link = `${window.location.origin}${base}/pix/${saved.token}`;

      // Persiste o link dentro da fatura para reaproveitamento futuro
      try {
        await updateFatura.mutateAsync({ id: fatura.id, data: { pixColaLink: link } });
        queryClient.invalidateQueries({ queryKey: getListFaturasQueryKey() });
      } catch { /* silencioso — link já está na UI */ }

      return link;
    } catch {
      return null;
    }
  }

  function handleTipoChange(t: ExtendedTipo) {
    if (t === "pix_copia_cola") {
      const res = calcPixCopiaColaMsg();
      setPixBrCode(res.brcode);
      setPixCopiado(false);
      setPixLinkGerado(null);
      setTipoSelecionado(t);
      setMensagem(res.texto);
      setMensagemGerada(res.texto);
      setUsouTemplate(res.usouTemplate);
      // Gera link público assincronamente e atualiza a mensagem
      if (res.brcode) {
        const promise = gerarLinkPublicoPix(res.brcode).then((link) => {
          if (!link) return link;
          setPixLinkGerado(link);
          const fallback = fatura.pixExtracaoLink ?? fatura.infinitepayLink ?? fatura.coraBoletoUrl ?? fatura.linkPagamento ?? `https://pagamento.cobrawhats.com/pay/${fatura.id}`;
          setMensagem((prev) => prev.replace(fallback, link));
          setMensagemGerada((prev) => prev.replace(fallback, link));
          return link;
        });
        pixLinkPromiseRef.current = promise;
      }
    } else {
      setPixBrCode(null);
      setPixCopiado(false);
      setPixLinkGerado(null);
      const { texto, usouTemplate: ut } = calcMsg(t);
      setTipoSelecionado(t);
      setMensagem(texto);
      setMensagemGerada(texto);
      setUsouTemplate(ut);
    }
  }

  function handleRestaurar() {
    setMensagem(mensagemGerada);
  }

  async function handleCopy() {
    const copiado = await copiarTexto(mensagem);
    if (copiado) {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
      setShowSalvarEnvio(true);
      if (proximaParcela) setShowProximaBanner(true);
    } else {
      toast({ title: "Erro ao copiar", description: "Selecione o texto manualmente e copie.", variant: "destructive" });
    }
  }

  // pix_copia_cola é registrado como "pix" no histórico/envios (compatibilidade com o enum da API)
  const tipoEnvio = tipoSelecionado === "pix_copia_cola" ? "pix" : tipoSelecionado;

  async function handleSalvarEnvio() {
    setSalvandoEnvio(true);
    try {
      await createEnvio.mutateAsync({
        data: {
          faturaId: fatura.id,
          clienteNome: fatura.clienteNome,
          telefone: fatura.clienteTelefone ?? "",
          tipoMensagem: tipoEnvio,
          mensagem,
          status: "simulado",
        },
      });
      // Também registra no histórico de mensagens do cliente (aparece em "Ações")
      if (fatura.clienteId > 0) {
        await registrar.mutateAsync({
          id: fatura.clienteId,
          data: {
            faturaId: fatura.id > 0 ? fatura.id : undefined,
            tipoMensagem: tipoEnvio,
            mensagem,
          },
        });
        queryClient.invalidateQueries({ queryKey: getListHistoricoMensagensQueryKey(fatura.clienteId) });
      }
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: getListEnviosQueryKey() }),
        queryClient.invalidateQueries({ queryKey: getListFaturasQueryKey() }),
      ]);
      toast({ title: "Salvo!", description: "Registro salvo no Histórico de Envios e Ações." });
      if (proximaParcela) setShowProximaBanner(true);
    } catch {
      toast({ title: "Erro ao salvar", variant: "destructive" });
    } finally {
      setSalvandoEnvio(false);
      setShowSalvarEnvio(false);
    }
  }

  async function handleWhatsApp() {
    const phone = (fatura.clienteTelefone ?? "").replace(/\D/g, "");
    if (!phone) {
      toast({
        title: "Telefone não cadastrado",
        description: "Este cliente não possui telefone cadastrado.",
        variant: "destructive",
      });
      return;
    }

    // Para PIX Copia e Cola: garante que o link está na mensagem antes de abrir o WhatsApp
    let mensagemFinal = mensagem;
    if (tipoSelecionado === "pix_copia_cola" && pixLinkPromiseRef.current) {
      const link = await pixLinkPromiseRef.current;
      if (link && !mensagemFinal.includes(link)) {
        const fallback = fatura.pixExtracaoLink ?? fatura.infinitepayLink ?? fatura.coraBoletoUrl ?? fatura.linkPagamento ?? `https://pagamento.cobrawhats.com/pay/${fatura.id}`;
        mensagemFinal = mensagemFinal.replace(fallback, link);
        // Atualiza o estado para ficar consistente
        setMensagem(mensagemFinal);
        setMensagemGerada(mensagemFinal);
      }
    }

    const fullPhone = phone.startsWith("55") && phone.length >= 12 ? phone : `55${phone}`;
    const url = `https://wa.me/${fullPhone}?text=${encodeURIComponent(mensagemFinal)}`;
    window.open(url, "_blank");
    if (proximaParcela) setShowProximaBanner(true);

    // Registra no histórico de mensagens do cliente (com a mensagem final contendo o link real)
    registrar.mutate(
      {
        id: fatura.clienteId,
        data: {
          faturaId: fatura.id,
          tipoMensagem: tipoEnvio,
          mensagem: mensagemFinal,
        },
      },
      {
        onSuccess: () => {
          queryClient.invalidateQueries({ queryKey: getListHistoricoMensagensQueryKey(fatura.clienteId) });
        },
      }
    );

    // Cria envio para atualizar "Última Ação" nas telas de Faturas e Cobrança Ativa
    createEnvio.mutate(
      {
        data: {
          faturaId: fatura.id,
          clienteNome: fatura.clienteNome,
          telefone: fatura.clienteTelefone ?? "",
          tipoMensagem: tipoEnvio,
          mensagem: mensagemFinal,
          status: "simulado",
        },
      },
      {
        onSuccess: () => {
          queryClient.invalidateQueries({ queryKey: getListEnviosQueryKey() });
          queryClient.invalidateQueries({ queryKey: getListFaturasQueryKey() });
        },
      }
    );
  }

  const isEditado = mensagem !== mensagemGerada;

  const statusHint =
    (fatura.diasAtraso ?? 0) > 0
      ? `${fatura.diasAtraso} dia(s) em atraso`
      : (fatura.diasParaVencer ?? null) != null
        ? `vence em ${fatura.diasParaVencer} dia(s)`
        : null;

  const parcelas = parcelasDoPedido;
  const condicaoHint =
    tipoSelecionado === "condicao_pagamento" && fatura.numeroPedido
      ? parcelas.length > 1
        ? `${parcelas.length} parcelas do Pedido ${fatura.numeroPedido}`
        : parcelas.length === 1
          ? `Pedido ${fatura.numeroPedido} — parcela única`
          : null
      : null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl w-full max-h-[90vh] flex flex-col relative overflow-hidden">
        <DialogHeader className="shrink-0">
          <DialogTitle className="flex items-center gap-2">
            <MessageCircle className="h-5 w-5 text-green-600" />
            Mensagem WhatsApp
            {appendLink && (
              <span className="inline-flex items-center gap-1 text-xs font-normal bg-emerald-100 text-emerald-700 px-2 py-0.5 rounded-full ml-1">
                Link gerado!
              </span>
            )}
          </DialogTitle>
          <DialogDescription asChild>
            <div className="text-sm">
              <span className="font-semibold text-foreground">{fatura.clienteNome}</span>
              <span className="text-muted-foreground">
                {" · "}Fatura #{fatura.id}
              </span>
              {fatura.clienteTelefone && (
                <span className="text-muted-foreground text-xs ml-1">
                  · {fatura.clienteTelefone}
                </span>
              )}
              {appendLink && (
                <span className="text-muted-foreground text-xs ml-1">
                  · Link de pagamento incluído na mensagem
                </span>
              )}
            </div>
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-4 overflow-y-auto flex-1 min-h-0 pr-1">
          {/* Seletor de tipo */}
          <div className="space-y-2 shrink-0">
            <div className="flex items-center gap-1.5">
              <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
                Tipo de mensagem
              </p>
              {statusHint && (
                <span className="text-xs text-muted-foreground">— {statusHint}</span>
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              {TIPOS.map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => handleTipoChange(t)}
                  className={cn(
                    "flex items-center gap-1.5 px-4 py-2.5 rounded-lg text-sm font-medium border transition-all shadow-md active:shadow-inner",
                    tipoSelecionado === t
                      ? TIPO_SELECTED[t]
                      : TIPO_COLORS[t],
                  )}
                >
                  {t === tipoAuto && (
                    <Sparkles className="h-3.5 w-3.5 shrink-0" />
                  )}
                  {TIPO_LABELS[t]}
                </button>
              ))}
            </div>
            {condicaoHint && (
              <p className="text-xs text-emerald-700 flex items-center gap-1">
                <span className="inline-block w-1.5 h-1.5 rounded-full bg-emerald-500" />
                {condicaoHint}
              </p>
            )}
            {!condicaoHint && statusHint && (
              <p className="text-xs text-muted-foreground flex items-center gap-1">
                <Sparkles className="h-3 w-3 inline" />
                Tipo sugerido automaticamente com base no status da fatura
              </p>
            )}
          </div>

          {/* Textarea editável */}
          <div className="space-y-1.5 flex-1 flex flex-col min-h-0">
            <div className="flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2">
                <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
                  Mensagem
                </p>
                {usouTemplate ? (
                  <span className="inline-flex items-center gap-1 text-xs bg-violet-100 text-violet-700 px-2 py-0.5 rounded-full">
                    <BookTemplate className="h-3 w-3" />
                    Template personalizado
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-xs bg-slate-100 text-slate-500 px-2 py-0.5 rounded-full">
                    Padrão do sistema
                  </span>
                )}
              </div>
              {isEditado && (
                <button
                  type="button"
                  onClick={handleRestaurar}
                  className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground transition-colors"
                >
                  <RotateCcw className="h-3 w-3" />
                  Restaurar
                </button>
              )}
            </div>
            <Textarea
              value={mensagem}
              onChange={(e) => setMensagem(e.target.value)}
              rows={10}
              className="font-mono text-xs resize-none flex-1"
            />
          </div>
        </div>

        {/* Ações */}
        <div className="flex flex-col gap-2 pt-2 shrink-0 border-t">
          {/* Botões de destaque PIX Copia e Cola */}
          {tipoSelecionado === "pix_copia_cola" && pixBrCode && (
            <div className="flex flex-col gap-1.5">
              {/* Link público — aparece assim que o backend responde */}
              {pixLinkGerado ? (
                <div className="flex gap-1 items-center rounded-lg border border-green-200 bg-green-50 px-3 py-2">
                  <Link2 className="h-3.5 w-3.5 text-green-700 shrink-0" />
                  <span className="flex-1 text-xs font-mono text-green-800 truncate">{pixLinkGerado}</span>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-6 text-xs gap-1 text-green-700 hover:bg-green-100 shrink-0 px-2"
                    onClick={async () => {
                      await copiarTexto(pixLinkGerado);
                      setPixLinkGerado(pixLinkGerado); // keep state
                    }}
                  >
                    <Copy className="h-3 w-3" /> Copiar link
                  </Button>
                </div>
              ) : (
                <div className="flex items-center gap-2 text-xs text-muted-foreground px-1">
                  <span className="animate-spin text-base leading-none">⏳</span> Gerando link de pagamento…
                </div>
              )}
              {/* Botão copiar código PIX */}
              <Button
                onClick={async () => {
                  await copiarTexto(pixBrCode);
                  setPixCopiado(true);
                  setTimeout(() => setPixCopiado(false), 2500);
                }}
                className={cn(
                  "w-full gap-2 font-semibold text-white text-sm py-3 shadow-md transition-all",
                  pixCopiado
                    ? "bg-emerald-600 hover:bg-emerald-700"
                    : "bg-green-600 hover:bg-green-700"
                )}
              >
                {pixCopiado ? (
                  <><Check className="h-4 w-4" /> Código PIX copiado!</>
                ) : (
                  <><QrCode className="h-4 w-4" /> Copiar código PIX</>
                )}
              </Button>
            </div>
          )}
          <div className="flex gap-2">
            <Button
              onClick={handleCopy}
              variant="outline"
              className="flex-1 gap-2"
            >
              {copied ? (
                <Check className="h-4 w-4 text-green-600" />
              ) : (
                <Copy className="h-4 w-4" />
              )}
              {copied ? "Copiado!" : "Copiar mensagem"}
            </Button>
            <Button
              onClick={handleWhatsApp}
              className="flex-1 gap-2 bg-green-600 hover:bg-green-700 text-white"
            >
              <ExternalLink className="h-4 w-4" />
              Abrir no WhatsApp Web
            </Button>
          </div>

        </div>

        {/* ── Overlay: Próxima parcela ─────────────────────────────────────── */}
        {showProximaBanner && proximaParcela && onProximaFatura && (() => {
          const semLink =
            tipoSelecionado !== "pix_copia_cola" &&
            !proximaParcela.linkPagamento &&
            !proximaParcela.pixExtracaoLink &&
            !proximaParcela.infinitepayLink &&
            !proximaParcela.coraBoletoUrl;

          const parcelaNum = proximaParcela.parcelaAtual && proximaParcela.parcelaTotal
            ? `Parcela ${proximaParcela.parcelaAtual}/${proximaParcela.parcelaTotal}`
            : null;

          // SVG countdown ring
          const RADIUS = 22;
          const CIRC = 2 * Math.PI * RADIUS;
          const progress = semLink ? 0 : (proximaCountdown / 5);
          const dash = CIRC * progress;

          if (semLink) {
            return (
              <div className="absolute inset-0 z-50 flex items-center justify-center animate-in fade-in duration-200 rounded-lg"
                   style={{ background: "rgba(0,0,0,0.45)", backdropFilter: "blur(3px)" }}>
                <div className="bg-white rounded-2xl shadow-2xl w-full max-w-sm mx-4 overflow-hidden animate-in zoom-in-95 slide-in-from-bottom-4 duration-200">
                {/* Header amber */}
                <div className="bg-amber-50 border-b border-amber-200 px-6 pt-6 pb-5 flex flex-col items-center gap-3">
                  <div className="rounded-full bg-amber-100 p-3">
                    <AlertTriangle className="h-7 w-7 text-amber-600" />
                  </div>
                  <div className="text-center">
                    <p className="font-semibold text-amber-900 text-base leading-tight">Próxima parcela sem link</p>
                    <p className="text-xs text-amber-700 mt-1">Gere um boleto ou link InfinitePay antes de enviar</p>
                  </div>
                </div>
                {/* Parcela info */}
                <div className="px-6 py-4 flex flex-col gap-1 items-center text-center">
                  {parcelaNum && (
                    <span className="text-xs font-medium text-muted-foreground uppercase tracking-wide">{parcelaNum}</span>
                  )}
                  <span className="text-sm font-semibold text-foreground">
                    {formatMoeda(proximaParcela.valor)}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    Venc. {formatDataPtBR(proximaParcela.vencimento)}
                  </span>
                </div>
                {/* Actions */}
                <div className="px-6 pb-6 flex flex-col gap-2">
                  <Button
                    className="w-full gap-2"
                    variant="outline"
                    onClick={() => {
                      dismissProximaBanner();
                      onProximaFatura(proximaParcela, tipoSelecionado);
                    }}
                  >
                    Ir mesmo assim
                    <ArrowRight className="h-4 w-4" />
                  </Button>
                  <Button
                    variant="ghost"
                    className="w-full text-muted-foreground text-xs"
                    onClick={dismissProximaBanner}
                  >
                    Ficar nesta parcela
                  </Button>
                </div>
              </div>
            </div>
          );
        }

        return (
          <div className="absolute inset-0 z-50 flex items-center justify-center animate-in fade-in duration-200 rounded-lg"
               style={{ background: "rgba(0,0,0,0.45)", backdropFilter: "blur(3px)" }}>
            <div className="bg-white rounded-2xl shadow-2xl w-full max-w-sm mx-4 overflow-hidden animate-in zoom-in-95 slide-in-from-bottom-4 duration-200">
              {/* Header emerald */}
              <div className="bg-emerald-50 border-b border-emerald-200 px-6 pt-6 pb-5 flex flex-col items-center gap-3">
                {/* Countdown ring */}
                <div className="relative flex items-center justify-center">
                  <svg width="64" height="64" className="-rotate-90">
                    {/* Track */}
                    <circle cx="32" cy="32" r={RADIUS} fill="none" stroke="#d1fae5" strokeWidth="4" />
                    {/* Progress */}
                    <circle
                      cx="32" cy="32" r={RADIUS}
                      fill="none"
                      stroke="#059669"
                      strokeWidth="4"
                      strokeLinecap="round"
                      strokeDasharray={`${CIRC}`}
                      strokeDashoffset={`${CIRC - dash}`}
                      style={{ transition: "stroke-dashoffset 0.9s linear" }}
                    />
                  </svg>
                  <span className="absolute text-lg font-bold text-emerald-700 rotate-90 select-none">
                    {proximaCountdown}
                  </span>
                </div>
                <div className="text-center">
                  <p className="font-semibold text-emerald-900 text-base leading-tight">Próxima parcela não enviada</p>
                  <p className="text-xs text-emerald-700 mt-1">Avançando automaticamente em {proximaCountdown}s…</p>
                </div>
              </div>
              {/* Parcela info */}
              <div className="px-6 py-4 flex flex-col gap-1 items-center text-center">
                {parcelaNum && (
                  <span className="text-xs font-medium text-muted-foreground uppercase tracking-wide">{parcelaNum}</span>
                )}
                <span className="text-sm font-semibold text-foreground">
                  {formatMoeda(proximaParcela.valor)}
                </span>
                <span className="text-xs text-muted-foreground">
                  Venc. {formatDataPtBR(proximaParcela.vencimento)}
                </span>
              </div>
              {/* Actions */}
              <div className="px-6 pb-6 flex flex-col gap-2">
                <Button
                  className="w-full gap-2 bg-emerald-600 hover:bg-emerald-700 text-white"
                  onClick={() => {
                    dismissProximaBanner();
                    onProximaFatura(proximaParcela, tipoSelecionado);
                  }}
                >
                  <Sparkles className="h-4 w-4" />
                  Ir agora
                </Button>
                <Button
                  variant="ghost"
                  className="w-full text-muted-foreground text-xs"
                  onClick={dismissProximaBanner}
                >
                  Ficar nesta parcela
                </Button>
              </div>
            </div>
          </div>
        );
      })()}
      </DialogContent>

      {/* Dialog de confirmação para salvar no histórico */}
      <Dialog open={showSalvarEnvio} onOpenChange={setShowSalvarEnvio}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Salvar no Histórico de Envios?</DialogTitle>
            <DialogDescription>
              Deseja registrar este envio no Histórico de Envios?
            </DialogDescription>
          </DialogHeader>
          <div className="flex gap-2 pt-2">
            <Button
              variant="outline"
              className="flex-1"
              onClick={() => setShowSalvarEnvio(false)}
              disabled={salvandoEnvio}
            >
              Não
            </Button>
            <Button
              className="flex-1 bg-green-600 hover:bg-green-700 text-white"
              onClick={handleSalvarEnvio}
              disabled={salvandoEnvio}
            >
              {salvandoEnvio ? "Salvando..." : "Sim, salvar"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </Dialog>
  );
}
