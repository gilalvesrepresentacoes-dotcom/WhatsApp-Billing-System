import { useState, useMemo, useCallback, useEffect } from "react";
import { useLocation } from "wouter";
import { Checkbox } from "@/components/ui/checkbox";
import { ConfirmarSenhaDialog } from "@/components/confirmar-senha-dialog";
import { useQueryClient } from "@tanstack/react-query";
import {
  useListFaturas,
  useGetConfiguracoes,
  useCoraEmitirBoleto,
  useCoraConsultarBoleto,
  useDeleteFatura,
  useGetCoraStatus,
  useSincronizarFaturaPedidook,
  useGetInfinitepayStatus,
  useInfinitepayEmitirLink,
  useInfinitepayAgrupadoLink,
  useCreateEnvio,
  getListFaturasQueryKey,
  getGetDashboardStatsQueryKey,
  type Fatura,
  type EnvioCreate,
} from "@workspace/api-client-react";
import {
  type TipoMensagem,
  determinaTipoMensagem,
  type CriteriosCobranca,
  gerarMensagemCobrancaAgrupada,
  resolverTemplateAgrupado,
  type FaturaAgrupada,
} from "@/lib/mensagens";
import { FaturaComposerDialog } from "@/components/FaturaComposerDialog";
import { FaturaPreviewSheet } from "@/components/FaturaPreviewSheet";
import { PixCopiaColaDialog } from "@/components/PixCopiaColaDialog";
import { FaturaEditDialog } from "@/components/FaturaEditDialog";
import { formatCurrency, formatDate, formatReemissaoLoteToast, formatReemissaoToast } from "@/lib/format";
import { cn } from "@/lib/utils";
import { refreshMessageActivity } from "@/lib/refresh-message-activity";
import { useToast } from "@/hooks/use-toast";
import { useTableKeyboard } from "@/hooks/use-table-keyboard";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableScrollWrapper,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import {
  MessageCircle,
  Zap,
  Search,
  Clock,
  AlertCircle,
  CalendarCheck,
  ShieldAlert,
  Gavel,
  RefreshCw,
  MoreVertical,
  Pencil,
  Link2,
  Receipt,
  RotateCcw,
  ExternalLink,
  FileText,
  Download,
  User,
  Trash2,
  X,
  Layers,
  Copy,
  CheckCheck,
  MessageSquare,
  CalendarClock,
  QrCode,
} from "lucide-react";

const TIPO_LABELS: Record<TipoMensagem, string> = {
  condicao_pagamento: "Condição Pagamento",
  aviso_vencimento: "Aviso Vencimento",
  preventiva: "Preventiva",
  dia_vencimento: "Dia do Vencimento",
  atraso_curto: "Atraso Curto",
  negociacao: "Negociação",
  formal: "Formal",
};

function obterErroInfinitepay(err: unknown, fallback: string): { mensagem: string; emailInvalido: boolean } {
  const data =
    err && typeof err === "object" && "data" in err
      ? (err as { data?: unknown }).data
      : undefined;
  const dataRecord = data && typeof data === "object" ? data as Record<string, unknown> : null;
  const emailInvalido = dataRecord?.code === "INVALID_CUSTOMER_EMAIL";
  const mensagem = typeof dataRecord?.error === "string"
    ? dataRecord.error
    : err instanceof Error ? err.message : fallback;
  return { mensagem, emailInvalido };
}
const TIPO_BADGE: Record<string, string> = {
  preventiva:    "bg-emerald-50 text-emerald-700 border-emerald-200",
  dia_vencimento:"bg-amber-50   text-amber-700   border-amber-200",
  atraso_curto:  "bg-orange-50  text-orange-700  border-orange-200",
  negociacao:    "bg-purple-50  text-purple-700  border-purple-200",
  formal:        "bg-red-50     text-red-700     border-red-200",
};

const TIPO_ICON: Record<string, React.ElementType> = {
  preventiva:    Clock,
  dia_vencimento:CalendarCheck,
  atraso_curto:  AlertCircle,
  negociacao:    RefreshCw,
  formal:        Gavel,
};

const TIPO_CARD_STYLE: Record<string, { bg: string; icon: string; border: string }> = {
  preventiva:    { bg: "bg-emerald-50", icon: "text-emerald-600", border: "border-emerald-200" },
  dia_vencimento:{ bg: "bg-amber-50",   icon: "text-amber-600",   border: "border-amber-200"   },
  atraso_curto:  { bg: "bg-orange-50",  icon: "text-orange-600",  border: "border-orange-200"  },
  negociacao:    { bg: "bg-purple-50",  icon: "text-purple-600",  border: "border-purple-200"  },
  formal:        { bg: "bg-red-50",     icon: "text-red-600",     border: "border-red-200"     },
};

interface FaturaAcoesMenuProps {
  fatura: Fatura;
  infinitepayConfigurado: boolean;
  infinitepayPendente: boolean;
  coraConfigurado: boolean;
  boletoPendente: boolean;
  consultaBoletoPendente: boolean;
  syncing: boolean;
  align?: "start" | "center" | "end";
  onEditar: () => void;
  onCopiarLink: () => void;
  onGerarLinkInfinitepay: () => void;
  onGerarPix: () => void;
  onEmitirBoleto: () => void;
  onConsultarBoleto: () => void;
  onAbrirCliente: () => void;
  onAbrirFaturas: () => void;
  onSincronizar: () => void;
  onExcluir: () => void;
  onComporMensagem?: () => void;
}

function FaturaAcoesMenu({
  fatura,
  infinitepayConfigurado,
  infinitepayPendente,
  coraConfigurado,
  boletoPendente,
  consultaBoletoPendente,
  syncing,
  align = "start",
  onEditar,
  onCopiarLink,
  onGerarLinkInfinitepay,
  onGerarPix,
  onEmitirBoleto,
  onConsultarBoleto,
  onAbrirCliente,
  onAbrirFaturas,
  onSincronizar,
  onExcluir,
  onComporMensagem,
}: FaturaAcoesMenuProps) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          className="h-7 w-7 p-0 text-muted-foreground hover:text-foreground"
          title="Mais ações"
          aria-label={`Mais ações para a fatura ${fatura.id}`}
          onClick={(e) => e.stopPropagation()}
        >
          <MoreVertical className="h-4 w-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align={align} className="w-56">
        {onComporMensagem && (
          <DropdownMenuItem onClick={onComporMensagem}>
            <MessageCircle className="h-3.5 w-3.5 mr-2" />
            Compor mensagem
          </DropdownMenuItem>
        )}

        <DropdownMenuItem onClick={onEditar}>
          <Pencil className="h-3.5 w-3.5 mr-2" />
          Editar
        </DropdownMenuItem>

        <DropdownMenuSeparator />

        <DropdownMenuItem onClick={onCopiarLink}>
          <Link2 className="h-3.5 w-3.5 mr-2" />
          Copiar link de pagamento
        </DropdownMenuItem>

        <DropdownMenuItem
          onClick={onGerarLinkInfinitepay}
          disabled={!infinitepayConfigurado || infinitepayPendente}
        >
          <Receipt className="h-3.5 w-3.5 mr-2" />
          {fatura.infinitepayLink
            ? "Regenerar link InfinitePay"
            : "Gerar link InfinitePay (PIX/Cartão)"}
        </DropdownMenuItem>

        {fatura.infinitepayLink && (
          <DropdownMenuItem asChild>
            <a href={fatura.infinitepayLink} target="_blank" rel="noopener noreferrer">
              <ExternalLink className="h-3.5 w-3.5 mr-2" />
              Abrir link InfinitePay
            </a>
          </DropdownMenuItem>
        )}

        <DropdownMenuItem onClick={onGerarPix} disabled={fatura.status === "pago"}>
          <QrCode className="h-3.5 w-3.5 mr-2" />
          Gerar PIX Copia e Cola
        </DropdownMenuItem>

        <DropdownMenuSeparator />

        <DropdownMenuItem
          onClick={onEmitirBoleto}
          disabled={!coraConfigurado || !!fatura.coraInvoiceId || boletoPendente}
        >
          <RotateCcw className="h-3.5 w-3.5 mr-2" />
          Registrar boleto banco Cora
        </DropdownMenuItem>

        <DropdownMenuItem
          onClick={onConsultarBoleto}
          disabled={!coraConfigurado || !fatura.coraInvoiceId || consultaBoletoPendente}
        >
          <Search className="h-3.5 w-3.5 mr-2" />
          Consultar status do boleto
        </DropdownMenuItem>

        {fatura.coraBoletoUrl && (
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>
              <FileText className="h-3.5 w-3.5 mr-2" />
              Boleto
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="w-44">
              <DropdownMenuItem asChild>
                <a href={fatura.coraBoletoUrl} target="_blank" rel="noopener noreferrer">
                  <ExternalLink className="h-3.5 w-3.5 mr-2" />
                  Visualizar
                </a>
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <a href={fatura.coraBoletoUrl} download>
                  <Download className="h-3.5 w-3.5 mr-2" />
                  Download
                </a>
              </DropdownMenuItem>
            </DropdownMenuSubContent>
          </DropdownMenuSub>
        )}

        <DropdownMenuSeparator />

        <DropdownMenuItem onClick={onAbrirCliente}>
          <User className="h-3.5 w-3.5 mr-2" />
          Cadastro do cliente
        </DropdownMenuItem>

        <DropdownMenuItem onClick={onAbrirFaturas}>
          <FileText className="h-3.5 w-3.5 mr-2" />
          Faturas do cliente
        </DropdownMenuItem>

        {fatura.pedidookPedidoId && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={onSincronizar} disabled={syncing}>
              <RefreshCw className={cn("h-3.5 w-3.5 mr-2", syncing && "animate-spin")} />
              {syncing ? "Sincronizando..." : "Sincronizar com PedidoOk"}
            </DropdownMenuItem>
          </>
        )}

        <DropdownMenuSeparator />

        <DropdownMenuItem
          className="text-destructive focus:text-destructive"
          onClick={onExcluir}
        >
          <Trash2 className="h-3.5 w-3.5 mr-2" />
          Excluir
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

const TIPOS_ATIVOS: TipoMensagem[] = [
  "preventiva",
  "dia_vencimento",
  "atraso_curto",
  "negociacao",
  "formal",
];

const PRIORIDADE: Record<string, number> = {
  formal:        5,
  negociacao:    4,
  atraso_curto:  3,
  dia_vencimento:2,
  preventiva:    1,
};

interface FaturaComSugestao {
  fatura: Fatura;
  tipo: TipoMensagem;
  diasInfo: string;
}

type ModoBusca = "cliente" | "titulo";

interface ResumoCliente {
  clienteId: number;
  nome: string;
  faturas: FaturaComSugestao[];
  titulosVencidos: Fatura[];
  titulosAVencer: Fatura[];
  totalOriginal: number;
  totalAtualizado: number;
  multa: number;
  juros: number;
}

function calcularValorAtualizado(fatura: Fatura) {
  const numero = (valor: unknown) => {
    const n = typeof valor === "number"
      ? valor
      : parseFloat(String(valor ?? "0").replace(",", "."));
    return Number.isFinite(n) ? n : 0;
  };
  const base = numero(fatura.valor);
  const atraso = fatura.status !== "pago" && fatura.diasAtraso > 0;
  const multaFixa = numero(fatura.multaR);
  const multaPercentual = numero(fatura.multaPercent);
  const jurosFixo = numero(fatura.jurosR);
  const jurosMensal = numero(fatura.jurosMensalPercent);
  const multa = atraso
    ? multaFixa > 0 ? multaFixa : base * multaPercentual / 100
    : 0;
  const juros = atraso
    ? jurosFixo > 0 ? jurosFixo : base * jurosMensal / 100 * fatura.diasAtraso / 30
    : 0;
  const total = Math.max(
    0,
    base - numero(fatura.descontoR) - numero(fatura.abatimentoR) +
      multa + juros + numero(fatura.acrescimoR)
  );
  return {
    total: Math.round(total * 100) / 100,
    multa: Math.round(multa * 100) / 100,
    juros: Math.round(juros * 100) / 100,
  };
}

function sugerirTipo(f: Fatura, crit?: CriteriosCobranca): TipoMensagem | null {
  const tipo = determinaTipoMensagem(f.diasAtraso, f.diasParaVencer ?? null, crit);
  if (!tipo || !TIPOS_ATIVOS.includes(tipo as TipoMensagem)) return null;
  return tipo as TipoMensagem;
}

function calcDiasInfo(f: Fatura, tipo: TipoMensagem): string {
  if (tipo === "preventiva" && f.diasParaVencer != null) return `vence em ${f.diasParaVencer} dia(s)`;
  if (tipo === "dia_vencimento") return "vence hoje";
  if (f.diasAtraso > 0) return `${f.diasAtraso} dia(s) em atraso`;
  return "";
}

function pontuarBuscaTitulo(fatura: Fatura, termo: string) {
  const parcela = fatura.parcelaAtual && fatura.parcelaTotal
    ? `${fatura.parcelaAtual}/${fatura.parcelaTotal}`
    : "";
  const valoresDoTitulo = [
    fatura.numeroPedido ?? "",
    fatura.descricao ?? "",
    parcela,
    `pedido ${fatura.numeroPedido ?? ""}`,
    `parcela ${parcela}`,
  ]
    .map((valor) => String(valor).toLowerCase().trim())
    .filter(Boolean);

  if (valoresDoTitulo.some((valor) => valor === termo)) return 2;
  if (valoresDoTitulo.some((valor) => valor.includes(termo))) return 1;

  // O ID interno só deve desempatar uma busca quando nenhum campo do título
  // correspondente foi encontrado. Isso evita confundir Pedido 2185 com a
  // fatura de outro cliente que tenha ID interno 2185.
  if (String(fatura.id).toLowerCase() === termo) return 0;
  return -1;
}

function correspondeAoTermo(fatura: Fatura, termo: string, modo: ModoBusca) {
  if (modo === "cliente") {
    return fatura.clienteNome.toLowerCase().includes(termo);
  }

  return pontuarBuscaTitulo(fatura, termo) >= 0;
}

function obterClientesDaBusca(faturas: Fatura[], termo: string, modo: ModoBusca) {
  const abertas = faturas.filter((fatura) => fatura.status !== "pago");
  if (modo === "cliente") {
    return new Set(
      abertas
        .filter((fatura) => correspondeAoTermo(fatura, termo, modo))
        .map((fatura) => fatura.clienteId),
    );
  }

  const candidatos = abertas
    .map((fatura) => ({ fatura, pontuacao: pontuarBuscaTitulo(fatura, termo) }))
    .filter(({ pontuacao }) => pontuacao >= 0);
  if (candidatos.length === 0) return new Set<number>();

  const melhorPontuacao = Math.max(...candidatos.map(({ pontuacao }) => pontuacao));
  return new Set(
    candidatos
      .filter(({ pontuacao }) => pontuacao === melhorPontuacao)
      .map(({ fatura }) => fatura.clienteId),
  );
}

export default function CobrancaAtiva() {
  const { data: faturas, isLoading } = useListFaturas();
  const { data: config } = useGetConfiguracoes();
  const { data: coraStatus } = useGetCoraStatus();
  const { data: infinitepayStatus } = useGetInfinitepayStatus();
  const nomeEmpresa = config?.nomeEmpresa ?? "Minha Empresa";

  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [, navigate] = useLocation();

  const [search, setSearch] = useState("");
  const [modoBusca, setModoBusca] = useState<ModoBusca>("cliente");
  const [filtroTipo, setFiltroTipo] = useState<TipoMensagem | "todos">("todos");
  const [composerFatura, setComposerFatura] = useState<FaturaComSugestao | null>(null);
  const [selectedFatura, setSelectedFatura] = useState<Fatura | null>(null);
  const [pixFatura, setPixFatura] = useState<Fatura | null>(null);
  const [editFatura, setEditFatura] = useState<Fatura | null>(null);
  const [excluirFatura, setExcluirFatura] = useState<Fatura | null>(null);
  const [excluirLote, setExcluirLote] = useState(false);
  const [syncingFaturaId, setSyncingFaturaId] = useState<number | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [loteProgress, setLoteProgress] = useState<{ label: string; total: number; done: number } | null>(null);
  const [linkAgrupadoDialog, setLinkAgrupadoDialog] = useState<{
    mensagem: string;
    link: string;
    telefone: string | null;
    clienteNome: string;
    total: number;
  } | null>(null);
  const [linkAgrupadoCopiado, setLinkAgrupadoCopiado] = useState(false);
  const [mensagemAgrupadaCopiada, setMensagemAgrupadaCopiada] = useState(false);
  const [copiadoLinkId, setCopiadoLinkId] = useState<number | null>(null);
  const [mensagemSemLinkDialog, setMensagemSemLinkDialog] = useState<{
    mensagem: string;
    telefone: string | null;
    clienteNome: string;
    total: number;
  } | null>(null);
  const [mensagemSemLinkCopiada, setMensagemSemLinkCopiada] = useState(false);
  const [registroEnvioCtx, setRegistroEnvioCtx] = useState<{
    faturaIds: number[];
    tiposMensagem: Map<number, TipoMensagem>;
    telefonesMap: Map<number, string>;
    clienteNomesMap: Map<number, string>;
    mensagem: string;
  } | null>(null);
  const [confirmarRegistroOpen, setConfirmarRegistroOpen] = useState(false);

  // ESC navega de volta quando nenhum dialog está aberto
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      const anyDialogOpen =
        !!linkAgrupadoDialog ||
        !!mensagemSemLinkDialog ||
        confirmarRegistroOpen ||
        !!composerFatura ||
        !!selectedFatura ||
        !!pixFatura ||
        !!editFatura ||
        !!excluirFatura;
      if (!anyDialogOpen) {
        window.history.back();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [linkAgrupadoDialog, mensagemSemLinkDialog, confirmarRegistroOpen, composerFatura, selectedFatura, pixFatura, editFatura, excluirFatura]);

  const emitirBoleto = useCoraEmitirBoleto();
  const consultarBoleto = useCoraConsultarBoleto();
  const deleteFatura = useDeleteFatura();
  const criarEnvio = useCreateEnvio();
  const sincronizarFatura = useSincronizarFaturaPedidook();
  const emitirLinkInfinitepay = useInfinitepayEmitirLink();
  const emitirLinkAgrupado = useInfinitepayAgrupadoLink();

  const crit: CriteriosCobranca | undefined = config ? {
    critPreventivaDe:  config.critPreventivaDe,
    critPreventivaAte: config.critPreventivaAte,
    critAtrasoCurtoDe: config.critAtrasoCurtoDe,
    critAtrasoCurtoAte:config.critAtrasoCurtoAte,
    critNegociacaoDe:  config.critNegociacaoDe,
    critNegociacaoAte: config.critNegociacaoAte,
    critFormalMinimo:  config.critFormalMinimo,
  } : undefined;

  const sugestoes = useMemo((): FaturaComSugestao[] => {
    if (!faturas) return [];
    const lista: FaturaComSugestao[] = [];
    for (const f of faturas) {
      if (f.status === "pago") continue;
      const tipo = sugerirTipo(f, crit);
      if (!tipo) continue;
      lista.push({ fatura: f, tipo, diasInfo: calcDiasInfo(f, tipo) });
    }
    lista.sort((a, b) => (PRIORIDADE[b.tipo] ?? 0) - (PRIORIDADE[a.tipo] ?? 0));
    return lista;
  }, [faturas]);

  const filtradas = useMemo(() => {
    const termo = search.trim().toLowerCase();
    if (!termo) {
      return sugestoes.filter((s) => filtroTipo === "todos" || s.tipo === filtroTipo);
    }

    const correspondencias = sugestoes.filter(({ fatura }) => correspondeAoTermo(fatura, termo, modoBusca));
    const clientesDoTermo = obterClientesDaBusca(faturas ?? [], termo, modoBusca);

    // Na consulta por título, ao encontrar um título, exibe todos os títulos
    // sugeridos do mesmo cliente para facilitar a cobrança agrupada.
    const resultado = modoBusca === "titulo"
      ? sugestoes.filter(({ fatura }) => clientesDoTermo.has(fatura.clienteId))
      : correspondencias;

    const filtradasPorTipo = resultado.filter((s) => filtroTipo === "todos" || s.tipo === filtroTipo);

    // Em uma busca individual, os atrasados aparecem antes dos títulos a vencer.
    return [...filtradasPorTipo].sort((a, b) => {
      const grupoA = a.fatura.diasAtraso > 0 ? 0 : 1;
      const grupoB = b.fatura.diasAtraso > 0 ? 0 : 1;
      if (grupoA !== grupoB) return grupoA - grupoB;
      if (grupoA === 0) return b.fatura.diasAtraso - a.fatura.diasAtraso;
      return (a.fatura.diasParaVencer ?? Number.MAX_SAFE_INTEGER) -
        (b.fatura.diasParaVencer ?? Number.MAX_SAFE_INTEGER);
    });
  }, [faturas, sugestoes, filtroTipo, search, modoBusca]);

  const {
    getRowProps: getRowPropsCobranca,
    handleKeyDown: handleCobrancaTableKeyDown,
  } = useTableKeyboard(filtradas.length);

  const resumosClientes = useMemo<ResumoCliente[]>(() => {
    const termo = search.trim().toLowerCase();
    if (!termo || !faturas) return [];

    const clientesDoTermo = obterClientesDaBusca(faturas, termo, modoBusca);

    return [...clientesDoTermo]
      .map((clienteId) => {
        const itens = filtradas.filter(({ fatura }) => fatura.clienteId === clienteId && fatura.diasAtraso > 0);
        const titulosVencidos = faturas
          .filter((fatura) =>
            fatura.status !== "pago" &&
            fatura.clienteId === clienteId &&
            fatura.diasAtraso > 0
          )
          .sort((a, b) => b.diasAtraso - a.diasAtraso);
        const titulosAVencer = faturas
          .filter((fatura) =>
            fatura.status !== "pago" &&
            fatura.clienteId === clienteId &&
            fatura.diasAtraso <= 0
          )
          .sort((a, b) => {
            const diasA = a.diasParaVencer ?? Number.MAX_SAFE_INTEGER;
            const diasB = b.diasParaVencer ?? Number.MAX_SAFE_INTEGER;
            if (diasA !== diasB) return diasA - diasB;
            return String(a.vencimento).localeCompare(String(b.vencimento));
          });

        const valores = titulosVencidos.map((fatura) => {
          const atualizado = calcularValorAtualizado(fatura);
          return { original: Number(fatura.valor) || 0, ...atualizado };
        });
        const nome = faturas.find((fatura) => fatura.clienteId === clienteId)?.clienteNome ?? "Cliente";

        return {
          clienteId,
          nome,
          faturas: itens,
          titulosVencidos,
          titulosAVencer,
          totalOriginal: valores.reduce((total, item) => total + item.original, 0),
          totalAtualizado: valores.reduce((total, item) => total + item.total, 0),
          multa: valores.reduce((total, item) => total + item.multa, 0),
          juros: valores.reduce((total, item) => total + item.juros, 0),
        };
      })
      .filter((resumo) => resumo.titulosVencidos.length > 0 || resumo.titulosAVencer.length > 0);
  }, [faturas, modoBusca, search, filtradas]);

  const selecionarCliente = (resumo: ResumoCliente) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      resumo.faturas.forEach(({ fatura }) => next.add(fatura.id));
      return next;
    });
  };

  const contadores = useMemo(() => {
    const m: Partial<Record<TipoMensagem, number>> = {};
    for (const s of sugestoes) {
      m[s.tipo] = (m[s.tipo] ?? 0) + 1;
    }
    return m;
  }, [sugestoes]);

  // Verifica se todas as faturas selecionadas são do mesmo cliente
  const selectedFaturasItems = useMemo(() => {
    return filtradas.filter((s) => selectedIds.has(s.fatura.id));
  }, [filtradas, selectedIds]);

  const selectedClienteIds = useMemo(() => {
    return [...new Set(selectedFaturasItems.map((s) => s.fatura.clienteId))];
  }, [selectedFaturasItems]);

  const podeGerarAgrupado =
    infinitepayStatus?.configurado &&
    selectedIds.size >= 2 &&
    selectedClienteIds.length === 1;

  const toggleSelect = (id: number) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const allSelected = filtradas.length > 0 && filtradas.every((s) => selectedIds.has(s.fatura.id));
  const toggleSelectAll = () => {
    if (allSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(filtradas.map((s) => s.fatura.id)));
    }
  };

  const handleLinkAgrupado = useCallback(async () => {
    const ids = Array.from(selectedIds);
    const faturasItens = filtradas.filter((s) => selectedIds.has(s.fatura.id));

    setLoteProgress({ label: "Gerando link agrupado InfinitePay", total: 1, done: 0 });
    try {
      const res = await emitirLinkAgrupado.mutateAsync({ data: { faturaIds: ids } });
      await queryClient.invalidateQueries({ queryKey: getListFaturasQueryKey() });
      setLoteProgress(null);

      const clienteNome = res.clienteNome ?? faturasItens[0]?.fatura.clienteNome ?? "Cliente";
      const telefone = faturasItens[0]?.fatura.clienteTelefone ?? null;

      const faturasAgrupadas: FaturaAgrupada[] = faturasItens.map((s) => ({
        descricao: s.fatura.descricao ?? `Fatura #${s.fatura.id}`,
        valor: Number(s.fatura.valor),
        vencimento: s.fatura.vencimento,
        numeroPedido: s.fatura.numeroPedido ?? null,
        parcelaAtual: s.fatura.parcelaAtual ?? null,
        parcelaTotal: s.fatura.parcelaTotal ?? null,
        diasAtraso: s.fatura.diasAtraso,
      }));

      const templatePersonalizado = config?.templateCobrancaAgrupada;
      const mensagem = templatePersonalizado
        ? resolverTemplateAgrupado(templatePersonalizado, clienteNome, faturasAgrupadas, res.link, nomeEmpresa)
        : gerarMensagemCobrancaAgrupada(clienteNome, faturasAgrupadas, res.link, nomeEmpresa);

      navigator.clipboard.writeText(res.link).catch(() => {});

      setRegistroEnvioCtx({
        faturaIds: ids,
        tiposMensagem: new Map(faturasItens.map(s => [s.fatura.id, s.tipo])),
        telefonesMap: new Map(faturasItens.map(s => [s.fatura.id, s.fatura.clienteTelefone ?? ""])),
        clienteNomesMap: new Map(faturasItens.map(s => [s.fatura.id, s.fatura.clienteNome ?? ""])),
        mensagem,
      });

      setLinkAgrupadoDialog({
        mensagem,
        link: res.link,
        telefone,
        clienteNome,
        total: res.total,
      });
    } catch (err: unknown) {
      setLoteProgress(null);
      const erro = obterErroInfinitepay(err, "Erro ao gerar link agrupado");
      toast({
        title: erro.emailInvalido ? "Corrija o e-mail do cliente" : "Erro ao gerar link agrupado",
        description: erro.mensagem,
        variant: "destructive",
      });
    }
  }, [selectedIds, filtradas, emitirLinkAgrupado, queryClient, config, nomeEmpresa, toast]);

  const handleMensagemAgrupada = useCallback(() => {
    const ids = Array.from(selectedIds);
    const faturasItens = filtradas.filter((s) => selectedIds.has(s.fatura.id));

    const clienteNome = faturasItens[0]?.fatura.clienteNome ?? "Cliente";
    const telefone = faturasItens[0]?.fatura.clienteTelefone ?? null;
    const total = faturasItens.reduce((s, { fatura }) => s + Number(fatura.valor), 0);
    // Prefere o link curto do CobraWhats; o infinitepayLink é o checkout
    // completo e pode deixar a mensagem do WhatsApp desnecessariamente longa.
    const linkExistente = faturasItens[0]?.fatura.linkPagamento ??
      faturasItens[0]?.fatura.linkPagamento ?? faturasItens[0]?.fatura.infinitepayLink ?? "";

    const faturasAgrupadas: FaturaAgrupada[] = faturasItens.map((s) => ({
      descricao: s.fatura.descricao ?? `Fatura #${s.fatura.id}`,
      valor: Number(s.fatura.valor),
      vencimento: s.fatura.vencimento,
      numeroPedido: s.fatura.numeroPedido ?? null,
      parcelaAtual: s.fatura.parcelaAtual ?? null,
      parcelaTotal: s.fatura.parcelaTotal ?? null,
      diasAtraso: s.fatura.diasAtraso,
    }));

    const templatePersonalizado = config?.templateCobrancaAgrupada;
    const mensagem = templatePersonalizado
      ? resolverTemplateAgrupado(templatePersonalizado, clienteNome, faturasAgrupadas, linkExistente, nomeEmpresa)
      : gerarMensagemCobrancaAgrupada(clienteNome, faturasAgrupadas, linkExistente, nomeEmpresa);

    navigator.clipboard.writeText(mensagem).catch(() => {});

    setRegistroEnvioCtx({
      faturaIds: ids,
      tiposMensagem: new Map(faturasItens.map(s => [s.fatura.id, s.tipo])),
      telefonesMap: new Map(faturasItens.map(s => [s.fatura.id, s.fatura.clienteTelefone ?? ""])),
      clienteNomesMap: new Map(faturasItens.map(s => [s.fatura.id, s.fatura.clienteNome ?? ""])),
      mensagem,
    });

    setMensagemSemLinkDialog({ mensagem, telefone, clienteNome, total });
  }, [selectedIds, filtradas, config, nomeEmpresa]);

  async function handleRegistrarEnvios() {
    if (!registroEnvioCtx) return;
    const { faturaIds, tiposMensagem, telefonesMap, clienteNomesMap, mensagem } = registroEnvioCtx;
    try {
      await Promise.all(
        faturaIds.map(id =>
          criarEnvio.mutateAsync({
            data: {
              faturaId: id,
              clienteNome: clienteNomesMap.get(id) ?? "",
              telefone: telefonesMap.get(id) ?? "",
              tipoMensagem: tiposMensagem.get(id) ?? "formal",
              mensagem,
              status: "simulado",
            } as EnvioCreate,
          })
        )
      );
      await refreshMessageActivity(queryClient);
      toast({ title: `${faturaIds.length} envio(s) registrado(s) no histórico.` });
    } catch {
      toast({ title: "Erro ao registrar envios", variant: "destructive" });
    }
    setConfirmarRegistroOpen(false);
    setRegistroEnvioCtx(null);
  }

  async function handleEmitirLinkInfinitepayLote() {
    const ids = Array.from(selectedIds);
    setLoteProgress({ label: "Gerando links InfinitePay", total: ids.length, done: 0 });
    let ok = 0;
    const falhas: string[] = [];
    for (const id of ids) {
      try {
        await emitirLinkInfinitepay.mutateAsync({ id });
        ok++;
      } catch (err: unknown) {
        const erro = obterErroInfinitepay(err, "Não foi possível gerar o link.");
        if (!falhas.includes(erro.mensagem)) falhas.push(erro.mensagem);
      }
      setLoteProgress((p) => p ? { ...p, done: p.done + 1 } : null);
    }
    await queryClient.invalidateQueries({ queryKey: getListFaturasQueryKey() });
    setLoteProgress(null);
    if (falhas.length > 0) {
      toast({
        title: ok > 0 ? "Alguns links não foram gerados" : "Links InfinitePay não gerados",
        description: `${ok} de ${ids.length} gerados com sucesso. ${falhas[0]}`,
        variant: "destructive",
      });
    } else {
      toast({ title: "Links InfinitePay gerados", description: `${ok} de ${ids.length} gerados com sucesso.` });
    }
  }

  async function handleEmitirBoletoLote() {
    const ids = Array.from(selectedIds);
    setLoteProgress({ label: "Registrando boletos Cora", total: ids.length, done: 0 });
    let ok = 0;
    const reemissoes: Array<{ id: number; aviso: ReturnType<typeof formatReemissaoToast> }> = [];
    for (const id of ids) {
      try {
        const res = await emitirBoleto.mutateAsync({ id });
        ok++;
        if (res.reemissao) {
          reemissoes.push({ id, aviso: formatReemissaoToast(res.reemissao) });
        }
      } catch { /* ignora */ }
      setLoteProgress((p) => p ? { ...p, done: p.done + 1 } : null);
    }
    await queryClient.invalidateQueries({ queryKey: getListFaturasQueryKey() });
    setLoteProgress(null);
    if (reemissoes.length > 0) {
      toast(formatReemissaoLoteToast(reemissoes));
    } else {
      toast({ title: "Boletos Cora registrados", description: `${ok} de ${ids.length} registrados com sucesso.` });
    }
  }

  async function handleSincronizarLote() {
    const selecionadas = filtradas.filter((s) => selectedIds.has(s.fatura.id) && s.fatura.pedidookPedidoId);
    if (selecionadas.length === 0) {
      toast({ title: "Nenhuma fatura vinculada ao PedidoOk na seleção.", variant: "destructive" }); return;
    }
    setLoteProgress({ label: "Sincronizando com PedidoOk", total: selecionadas.length, done: 0 });
    let ok = 0;
    for (const { fatura } of selecionadas) {
      try { await sincronizarFatura.mutateAsync({ id: fatura.id }); ok++; } catch { /* ignora */ }
      setLoteProgress((p) => p ? { ...p, done: p.done + 1 } : null);
    }
    await queryClient.refetchQueries({ queryKey: getListFaturasQueryKey(), type: "active" });
    setLoteProgress(null);
    toast({ title: "Sincronização concluída", description: `${ok} de ${selecionadas.length} sincronizadas.` });
  }

  async function handleExcluirLote() {
    const ids = Array.from(selectedIds);
    setExcluirLote(false);
    setLoteProgress({ label: "Excluindo faturas", total: ids.length, done: 0 });
    let ok = 0;
    for (const id of ids) {
      try { await deleteFatura.mutateAsync({ id }); ok++; } catch { /* ignora */ }
      setLoteProgress((p) => p ? { ...p, done: p.done + 1 } : null);
    }
    await queryClient.invalidateQueries({ queryKey: getListFaturasQueryKey() });
    setSelectedIds(new Set());
    setLoteProgress(null);
    toast({ title: "Faturas excluídas", description: `${ok} de ${ids.length} excluídas com sucesso.` });
  }

  function handleCopiarLink(fatura: Fatura) {
    const link = fatura.linkPagamento ?? fatura.infinitepayLink ?? fatura.coraBoletoUrl;
    if (!link) {
      toast({ title: "Sem link disponível", description: "Esta fatura não possui link de pagamento.", variant: "destructive" });
      return;
    }
    navigator.clipboard.writeText(link);
    toast({ title: "Link copiado!", description: link });
  }

  async function handleEmitirBoleto(fatura: Fatura) {
    try {
      const res = await emitirBoleto.mutateAsync({ id: fatura.id });
      await queryClient.invalidateQueries({ queryKey: getListFaturasQueryKey() });
      toast(res?.reemissao
        ? formatReemissaoToast(res.reemissao)
        : { title: "Boleto Cora emitido com sucesso!" });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Erro ao emitir boleto";
      toast({ title: "Erro ao emitir boleto", description: msg, variant: "destructive" });
    }
  }

  async function handleConsultarBoleto(fatura: Fatura) {
    try {
      const res = await consultarBoleto.mutateAsync({ id: fatura.id });
      await queryClient.invalidateQueries({ queryKey: getListFaturasQueryKey() });
      toast({ title: "Status do boleto consultado", description: `Status Cora: ${res.status}` });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Erro ao consultar boleto";
      toast({ title: "Erro ao consultar boleto", description: msg, variant: "destructive" });
    }
  }

  async function handleExcluirFatura(fatura: Fatura) {
    try {
      await deleteFatura.mutateAsync({ id: fatura.id });
      await queryClient.invalidateQueries({ queryKey: getListFaturasQueryKey() });
      setExcluirFatura(null);
      toast({ title: "Fatura excluída." });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Erro ao excluir fatura";
      toast({ title: "Erro ao excluir fatura", description: msg, variant: "destructive" });
    }
  }

  async function handleSincronizarFatura(fatura: Fatura) {
    if (!fatura.pedidookPedidoId) return;
    setSyncingFaturaId(fatura.id);
    try {
      const res = await sincronizarFatura.mutateAsync({ id: fatura.id });
      await queryClient.refetchQueries({ queryKey: getListFaturasQueryKey(), type: "active" });
      queryClient.invalidateQueries({ queryKey: getGetDashboardStatsQueryKey() });
      toast({ title: "Fatura sincronizada", description: res.mensagem });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Erro ao sincronizar fatura";
      toast({ title: "Erro ao sincronizar", description: msg, variant: "destructive" });
    } finally {
      setSyncingFaturaId(null);
    }
  }

  function handleComporMensagem(fatura: Fatura) {
    const tipo = sugerirTipo(fatura, crit) ?? "preventiva";
    const dias = fatura.diasParaVencer ?? 0;
    setComposerFatura({
      fatura,
      tipo,
      diasInfo: calcDiasInfo(fatura, tipo) || (
        dias === 0
          ? "vence hoje"
          : `vence em ${dias} dia${dias !== 1 ? "s" : ""}`
      ),
    });
  }

  async function handleEmitirLinkInfinitepay(fatura: Fatura) {
    try {
      const res = await emitirLinkInfinitepay.mutateAsync({ id: fatura.id });
      await queryClient.invalidateQueries({ queryKey: getListFaturasQueryKey() });
      if (res.link) {
        navigator.clipboard.writeText(res.link);
        toast({ title: "Link InfinitePay gerado e copiado!", description: res.link });
      } else {
        toast({ title: "Link InfinitePay gerado!" });
      }
    } catch (err: unknown) {
      const erro = obterErroInfinitepay(err, "Erro ao gerar link");
      toast({
        title: erro.emailInvalido ? "Corrija o e-mail do cliente" : "Erro ao gerar link InfinitePay",
        description: erro.mensagem,
        variant: "destructive",
      });
    }
  }

  return (
    <div className="flex-1 min-h-0 flex flex-col gap-4 animate-in fade-in duration-500">
      {/* Cabeçalho fixo — título + cards */}
      <div className="shrink-0 flex flex-col gap-4">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="text-3xl font-bold tracking-tight">Cobrança Ativa</h2>
          <p className="text-muted-foreground mt-1">
            Clientes sugeridos para receber mensagem de cobrança hoje, com tipo pré-selecionado automaticamente.
          </p>
        </div>
        <div className="flex items-center gap-2 text-sm text-muted-foreground shrink-0 mt-1">
          <Zap className="w-4 h-4 text-amber-500" />
          <span>
            <strong className="text-foreground">{sugestoes.length}</strong> sugestão{sugestoes.length !== 1 ? "ões" : ""}
          </span>
        </div>
      </div>

      {/* Summary cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        {TIPOS_ATIVOS.map((tipo) => {
          const count = contadores[tipo] ?? 0;
          const style = TIPO_CARD_STYLE[tipo];
          const Icon = TIPO_ICON[tipo] ?? AlertCircle;
          const ativo = filtroTipo === tipo;
          return (
            <button
              key={tipo}
              onClick={() => setFiltroTipo(ativo ? "todos" : tipo)}
              className={cn(
                "rounded-xl border p-4 text-left transition-all hover:shadow-md",
                style.bg,
                style.border,
                ativo ? "ring-2 ring-offset-1 ring-current shadow-md" : "opacity-80 hover:opacity-100",
                count === 0 && "opacity-40 pointer-events-none"
              )}
            >
              <div className="flex items-center justify-between mb-2">
                <Icon className={cn("w-4 h-4", style.icon)} />
                <span className={cn("text-2xl font-bold", style.icon)}>{count}</span>
              </div>
              <div className="text-xs font-medium text-foreground/80 leading-tight">
                {TIPO_LABELS[tipo]}
              </div>
            </button>
          );
        })}
      </div>
      </div>{/* fim shrink-0 */}

      {/* Card com tabela — expande e rola internamente */}
      <Card className="flex-1 min-h-0 flex flex-col overflow-hidden">
        <div className="px-4 pt-4 pb-3 flex flex-col sm:flex-row gap-2 border-b">
          <div className="flex items-center gap-1 rounded-md border bg-muted/40 p-1 shrink-0">
            <span className="px-1.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground hidden lg:inline">
              Buscar por
            </span>
            <button
              type="button"
              onClick={() => { setModoBusca("cliente"); setSearch(""); }}
              className={cn(
                "h-7 rounded px-2.5 text-xs font-medium transition-colors",
                modoBusca === "cliente"
                  ? "bg-background text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              Cliente
            </button>
            <button
              type="button"
              onClick={() => { setModoBusca("titulo"); setSearch(""); }}
              className={cn(
                "h-7 rounded px-2.5 text-xs font-medium transition-colors",
                modoBusca === "titulo"
                  ? "bg-violet-100 text-violet-800 shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              Título/Pedido
            </button>
          </div>
          <div className="relative flex-1 min-w-0">
            <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder={modoBusca === "cliente"
                ? "Buscar por cliente..."
                : "Buscar pedido, parcela ou descrição..."}
              className={search ? "pl-8 pr-8" : "pl-8"}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch("")}
                className="absolute right-2.5 top-2.5 text-muted-foreground hover:text-foreground transition-colors"
                aria-label="Limpar pesquisa"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
          <div className="flex flex-wrap gap-1.5">
            <Button
              size="sm"
              variant={filtroTipo === "todos" ? "default" : "outline"}
              onClick={() => setFiltroTipo("todos")}
              className="h-9 text-xs"
            >
              Todos ({sugestoes.length})
            </Button>
            {TIPOS_ATIVOS.map((tipo) => {
              const count = contadores[tipo] ?? 0;
              if (count === 0) return null;
              const style = TIPO_CARD_STYLE[tipo];
              const ativo = filtroTipo === tipo;
              return (
                <button
                  key={tipo}
                  onClick={() => setFiltroTipo(ativo ? "todos" : tipo)}
                  className={cn(
                    "h-9 px-3 rounded-md border text-xs font-medium transition-all",
                    ativo
                      ? cn(style.bg.replace("bg-", "bg-").replace("-50", "-200"), style.icon, style.border)
                      : cn("bg-white", style.icon, style.border, "hover:opacity-80"),
                  )}
                >
                  {TIPO_LABELS[tipo]} ({count})
                </button>
              );
            })}
          </div>
        </div>

        {search.trim() && (
          <div className="px-4 py-2 border-b bg-violet-50/60 text-xs text-violet-800 flex items-center gap-2">
            <Search className="h-3.5 w-3.5 shrink-0" />
            <span>
              Consulta por {modoBusca === "titulo" ? "título" : "cliente"}:{" "}
              <strong>{filtradas.length} cobrança{filtradas.length !== 1 ? "s" : ""} elegível{filtradas.length !== 1 ? "s" : ""}</strong>
              {resumosClientes.length > 0 && " — a carteira aberta do cliente foi organizada em vencidos e a vencer"}
            </span>
          </div>
        )}

        {resumosClientes.length > 0 && (
          <div className="px-4 py-3 border-b bg-violet-50/35 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div>
                <p className="text-xs font-semibold text-foreground">Resumo da carteira encontrada</p>
                <p className="text-[11px] text-muted-foreground">
                  Os títulos vencidos aparecem primeiro; os títulos a vencer ficam ao lado para consulta.
                </p>
              </div>
              <Layers className="h-4 w-4 text-violet-600 shrink-0" />
            </div>
            <div className="grid gap-3">
              {resumosClientes.map((resumo) => {
                const selecionados = resumo.faturas.filter(({ fatura }) => selectedIds.has(fatura.id)).length;
                const todosSelecionados = resumo.faturas.length > 0 && selecionados === resumo.faturas.length;
                const totalAVencer = resumo.titulosAVencer.reduce(
                  (total, fatura) => total + calcularValorAtualizado(fatura).total,
                  0,
                );
                return (
                  <div key={resumo.clienteId} className="grid gap-2 lg:grid-cols-2">
                    {resumo.titulosVencidos.length > 0 && (
                      <div className="rounded-lg border border-violet-200 bg-background px-3 py-2.5">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-violet-800">Títulos em atraso</p>
                            <p className="text-sm font-semibold truncate">{resumo.nome}</p>
                            <p className="text-[11px] text-muted-foreground">
                              {resumo.titulosVencidos.length} título{resumo.titulosVencidos.length !== 1 ? "s" : ""} em atraso · {resumo.titulosVencidos.map((fatura) => (
                                fatura.numeroPedido ? `#${fatura.numeroPedido}` : `Fatura ${fatura.id}`
                              )).join(", ")}
                            </p>
                          </div>
                          {resumo.faturas.length > 0 ? (
                            <Button
                              size="sm"
                              variant={todosSelecionados ? "default" : "outline"}
                              className="h-7 shrink-0 text-xs gap-1"
                              onClick={() => {
                                if (todosSelecionados) {
                                  setSelectedIds((prev) => {
                                    const next = new Set(prev);
                                    resumo.faturas.forEach(({ fatura }) => next.delete(fatura.id));
                                    return next;
                                  });
                                } else {
                                  selecionarCliente(resumo);
                                }
                              }}
                            >
                              <CheckCheck className="h-3 w-3" />
                              {todosSelecionados ? "Selecionados" : "Selecionar elegíveis"}
                            </Button>
                          ) : (
                            <span className="text-[10px] text-muted-foreground text-right">
                              Sem ação sugerida
                            </span>
                          )}
                        </div>
                        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px]">
                          <span><strong>{formatCurrency(resumo.totalAtualizado)}</strong> atualizado</span>
                          <span className="text-muted-foreground">original {formatCurrency(resumo.totalOriginal)}</span>
                          {resumo.multa > 0 && <span className="text-orange-700">multa {formatCurrency(resumo.multa)}</span>}
                          {resumo.juros > 0 && <span className="text-orange-700">juros {formatCurrency(resumo.juros)}</span>}
                          {selecionados > 0 && (
                            <span className="text-violet-700 font-medium">{selecionados}/{resumo.faturas.length} selecionados</span>
                          )}
                          {resumo.faturas.length > 0 && resumo.faturas.length !== resumo.titulosVencidos.length && (
                            <span className="text-muted-foreground">
                              {resumo.faturas.length} {resumo.faturas.length === 1 ? "elegível" : "elegíveis"} para ação
                            </span>
                          )}
                        </div>
                      </div>
                    )}

                    {resumo.titulosAVencer.length > 0 && (
                      <div className="rounded-lg border border-emerald-200 bg-emerald-50/45 px-3 py-2.5">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-emerald-900 truncate">Títulos a vencer</p>
                            <p className="text-[11px] text-emerald-800/75">
                              {resumo.titulosAVencer.length} título{resumo.titulosAVencer.length !== 1 ? "s" : ""} · total {formatCurrency(totalAVencer)}
                            </p>
                          </div>
                          <CalendarCheck className="h-4 w-4 text-emerald-600 shrink-0" />
                        </div>
                        <div className="mt-2 space-y-1.5">
                          {resumo.titulosAVencer.map((fatura) => {
                            const dias = fatura.diasParaVencer ?? 0;
                            const referencia = fatura.numeroPedido
                              ? `Pedido #${fatura.numeroPedido}`
                              : `Fatura #${fatura.id}`;
                            const parcela = fatura.parcelaAtual && fatura.parcelaTotal
                              ? ` · Parcela ${fatura.parcelaAtual}/${fatura.parcelaTotal}`
                              : "";
                            return (
                              <div
                                key={fatura.id}
                                className="flex items-center justify-between gap-3 rounded-md border border-emerald-200/70 bg-white/65 px-2 py-1.5 text-[11px]"
                              >
                                <div className="min-w-0">
                                  <p className="font-medium text-emerald-950 truncate">{referencia}{parcela}</p>
                                  <p className="text-emerald-800/70 truncate">
                                    {fatura.descricao || "Título em aberto"}
                                  </p>
                                </div>
                                <div className="flex items-center gap-2 shrink-0">
                                  <div className="text-right">
                                    <p className="font-semibold text-emerald-900">{formatCurrency(calcularValorAtualizado(fatura).total)}</p>
                                    <p className="text-emerald-800/70">
                                      {dias === 0 ? "vence hoje" : `vence em ${dias} dia${dias !== 1 ? "s" : ""}`} · {formatDate(fatura.vencimento)}
                                    </p>
                                  </div>
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    className="h-7 px-2 gap-1 text-[10px] text-green-700 border-green-200 hover:bg-green-100 hover:text-green-800"
                                    title="Compor mensagem para este título"
                                    onClick={() => handleComporMensagem(fatura)}
                                  >
                                    <MessageCircle className="h-3 w-3" />
                                    Mensagem
                                  </Button>
                                  <FaturaAcoesMenu
                                    fatura={fatura}
                                    infinitepayConfigurado={!!infinitepayStatus?.configurado}
                                    infinitepayPendente={emitirLinkInfinitepay.isPending}
                                    coraConfigurado={!!coraStatus?.configurado}
                                    boletoPendente={emitirBoleto.isPending}
                                    consultaBoletoPendente={consultarBoleto.isPending}
                                    syncing={syncingFaturaId === fatura.id}
                                    align="end"
                                    onComporMensagem={() => handleComporMensagem(fatura)}
                                    onEditar={() => setEditFatura(fatura)}
                                    onCopiarLink={() => handleCopiarLink(fatura)}
                                    onGerarLinkInfinitepay={() => handleEmitirLinkInfinitepay(fatura)}
                                    onGerarPix={() => setPixFatura(fatura)}
                                    onEmitirBoleto={() => handleEmitirBoleto(fatura)}
                                    onConsultarBoleto={() => handleConsultarBoleto(fatura)}
                                    onAbrirCliente={() => navigate(`/clientes?id=${fatura.clienteId}`)}
                                    onAbrirFaturas={() => navigate(`/faturas?busca=${encodeURIComponent(fatura.clienteNome ?? "")}`)}
                                    onSincronizar={() => handleSincronizarFatura(fatura)}
                                    onExcluir={() => setExcluirFatura(fatura)}
                                  />
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
            {resumosClientes.some((resumo) =>
              resumo.faturas.length > 0 &&
              resumo.faturas.every(({ fatura }) => selectedIds.has(fatura.id))
            ) && (
              <p className="text-[11px] text-violet-700">
                As ações <strong>Link Agrupado</strong> e <strong>Mensagem Agrupada</strong> aparecerão na barra de seleção acima da tabela.
              </p>
            )}
          </div>
        )}

        {/* Progress bar de operação em lote */}
        {loteProgress && (
          <div className="px-6 py-2.5 bg-amber-50 border-t flex items-center gap-3">
            <RefreshCw className="h-4 w-4 animate-spin text-amber-600 shrink-0" />
            <span className="text-sm font-medium text-amber-800">
              {loteProgress.label}: {loteProgress.done}/{loteProgress.total}
            </span>
            <div className="flex-1 bg-amber-200 rounded-full h-1.5 max-w-48">
              <div
                className="bg-amber-600 h-1.5 rounded-full transition-all"
                style={{ width: `${(loteProgress.done / loteProgress.total) * 100}%` }}
              />
            </div>
          </div>
        )}

        {/* Bulk action bar */}
        {selectedIds.size > 0 && !loteProgress && (
          <div className="px-6 py-2.5 bg-primary/5 border-t flex items-center gap-2 flex-wrap justify-between">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-sm font-medium text-primary mr-1">
                {selectedIds.size} fatura{selectedIds.size > 1 ? "s" : ""} selecionada{selectedIds.size > 1 ? "s" : ""}
              </span>
              {podeGerarAgrupado && (
                <>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={handleLinkAgrupado}
                    disabled={emitirLinkAgrupado.isPending}
                    className="h-8 gap-1.5 text-violet-700 border-violet-300 hover:bg-violet-50 hover:text-violet-800 hover:border-violet-400"
                  >
                    <Layers className="h-3.5 w-3.5" /> Link Agrupado
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={handleMensagemAgrupada}
                    className="h-8 gap-1.5 text-violet-700 border-violet-300 hover:bg-violet-50 hover:text-violet-800 hover:border-violet-400"
                  >
                    <MessageSquare className="h-3.5 w-3.5" /> Mensagem Agrupada
                  </Button>
                </>
              )}
              {infinitepayStatus?.configurado && (
                <Button size="sm" variant="outline" onClick={handleEmitirLinkInfinitepayLote} className="h-8 gap-1.5">
                  <Receipt className="h-3.5 w-3.5" /> InfinitePay
                </Button>
              )}
              {coraStatus?.configurado && (
                <Button size="sm" variant="outline" onClick={handleEmitirBoletoLote} className="h-8 gap-1.5">
                  <RotateCcw className="h-3.5 w-3.5" /> Boleto Cora
                </Button>
              )}
              <Button size="sm" variant="outline" onClick={handleSincronizarLote} className="h-8 gap-1.5">
                <RefreshCw className="h-3.5 w-3.5" /> PedidoOk
              </Button>
              <Button size="sm" variant="outline" onClick={() => setExcluirLote(true)} className="h-8 gap-1.5 text-destructive border-destructive/30 hover:bg-destructive/5">
                <Trash2 className="h-3.5 w-3.5" /> Excluir
              </Button>
              <Button variant="ghost" size="sm" onClick={() => setSelectedIds(new Set())} className="h-8 text-muted-foreground ml-1">
                <X className="h-3.5 w-3.5 mr-1" /> Desmarcar
              </Button>
            </div>

            {/* Total selecionado */}
            <div className="flex items-center gap-2 shrink-0 ml-2">
              <div className="flex flex-col items-end bg-primary/10 border border-primary/20 rounded-lg px-4 py-1.5">
                <span className="text-[10px] font-medium text-primary/70 uppercase tracking-wide leading-none mb-0.5">Total selecionado</span>
                <span className="text-base font-bold text-primary tabular-nums">
                  {formatCurrency(
                    selectedFaturasItems.reduce((acc: number, { fatura }) => acc + fatura.valor, 0)
                  )}
                </span>
              </div>
            </div>
          </div>
        )}

        <CardContent className="p-0 flex-1 flex flex-col min-h-0">
          <TableScrollWrapper
            className="flex-1 min-h-0 outline-none"
            tabIndex={0}
            onKeyDown={handleCobrancaTableKeyDown}
          >
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="sticky top-0 z-20 bg-muted/90 w-8 px-2 border-b border-border">
                    <Checkbox
                      checked={allSelected}
                      onCheckedChange={toggleSelectAll}
                      aria-label="Selecionar todas"
                    />
                  </TableHead>
                  <TableHead className="sticky top-0 z-20 bg-muted/90 w-7 px-1 border-b border-border" />
                  <TableHead className="sticky top-0 z-20 bg-muted/90 border-b border-border">Cliente</TableHead>
                  <TableHead className="sticky top-0 z-20 bg-muted/90 border-b border-border">Valor</TableHead>
                  <TableHead className="sticky top-0 z-20 bg-muted/90 border-b border-border">Vencimento</TableHead>
                  <TableHead className="sticky top-0 z-20 bg-muted/90 border-b border-border">Situação</TableHead>
                  <TableHead className="sticky top-0 z-20 bg-muted/90 border-b border-border">Tipo Sugerido</TableHead>
                  <TableHead className="sticky top-0 z-20 bg-muted/90 border-b border-border text-xs whitespace-nowrap">
                    <span className="flex items-center gap-1"><CalendarClock className="h-3 w-3" />Última Ação</span>
                  </TableHead>
                  <TableHead className="sticky top-0 z-20 bg-muted/90 border-b border-border text-right">Ação</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {isLoading ? (
                  Array.from({ length: 6 }).map((_, i) => (
                    <TableRow key={i}>
                      <TableCell className="w-8 px-2"><div className="w-4" /></TableCell>
                      <TableCell className="w-7" />
                      <TableCell><Skeleton className="h-4 w-40" /></TableCell>
                      <TableCell><Skeleton className="h-4 w-24" /></TableCell>
                      <TableCell><Skeleton className="h-4 w-24" /></TableCell>
                      <TableCell><Skeleton className="h-4 w-28" /></TableCell>
                      <TableCell><Skeleton className="h-6 w-28 rounded-full" /></TableCell>
                      <TableCell><Skeleton className="h-3 w-24" /></TableCell>
                      <TableCell className="text-right"><Skeleton className="h-8 w-28 ml-auto" /></TableCell>
                    </TableRow>
                  ))
                ) : filtradas.length > 0 ? (
                  filtradas.map(({ fatura, tipo, diasInfo: info }, i) => {
                    const Icon = TIPO_ICON[tipo] ?? AlertCircle;
                    const isSelected = selectedFatura?.id === fatura.id;
                    const isBulkSelected = selectedIds.has(fatura.id);
                    const rowKeyboardProps = getRowPropsCobranca(i);
                    return (
                      <TableRow
                        key={fatura.id}
                        {...rowKeyboardProps}
                        className={cn(
                          "animate-in fade-in slide-in-from-bottom-1 cursor-pointer",
                          isSelected && "bg-primary/5 ring-1 ring-inset ring-primary/20",
                          isBulkSelected && "bg-primary/5"
                        )}
                        style={{ animationDelay: `${i * 20}ms`, animationFillMode: "both" }}
                        onDoubleClick={(e) => {
                          if ((e.target as HTMLElement).closest("button, input, a")) return;
                          setSelectedFatura(fatura);
                        }}
                      >
                        {/* Checkbox — bulk select */}
                        <TableCell className="px-2 py-1 w-8">
                          <Checkbox
                            checked={isBulkSelected}
                            onCheckedChange={() => toggleSelect(fatura.id)}
                            aria-label={`Selecionar fatura ${fatura.id}`}
                          />
                        </TableCell>
                        {/* Três pontinhos */}
                        <TableCell className="px-1 py-1 w-7">
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button
                                variant="ghost"
                                size="sm"
                                className="h-7 w-7 p-0 text-muted-foreground hover:text-foreground"
                                title="Mais ações"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <MoreVertical className="h-4 w-4" />
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="start" className="w-56">
                              <DropdownMenuItem onClick={() => setEditFatura(fatura)}>
                                <Pencil className="h-3.5 w-3.5 mr-2" />
                                Editar
                              </DropdownMenuItem>

                              <DropdownMenuSeparator />

                              <DropdownMenuItem onClick={() => handleCopiarLink(fatura)}>
                                <Link2 className="h-3.5 w-3.5 mr-2" />
                                Copiar link de pagamento
                              </DropdownMenuItem>

                              <DropdownMenuItem
                                onClick={() => handleEmitirLinkInfinitepay(fatura)}
                                disabled={!infinitepayStatus?.configurado || emitirLinkInfinitepay.isPending}
                              >
                                <Receipt className="h-3.5 w-3.5 mr-2" />
                                {fatura.infinitepayLink
                                  ? "Regenerar link InfinitePay"
                                  : "Gerar link InfinitePay (PIX/Cartão)"}
                              </DropdownMenuItem>

                              {fatura.infinitepayLink && (
                                <DropdownMenuItem asChild>
                                  <a href={fatura.infinitepayLink} target="_blank" rel="noopener noreferrer">
                                    <ExternalLink className="h-3.5 w-3.5 mr-2" />
                                    Abrir link InfinitePay
                                  </a>
                                </DropdownMenuItem>
                              )}

                              <DropdownMenuItem
                                onClick={() => setPixFatura(fatura)}
                                disabled={fatura.status === "pago"}
                              >
                                <QrCode className="h-3.5 w-3.5 mr-2" />
                                Gerar PIX Copia e Cola
                              </DropdownMenuItem>

                              <DropdownMenuSeparator />

                              <DropdownMenuItem
                                onClick={() => handleEmitirBoleto(fatura)}
                                disabled={!coraStatus?.configurado || !!fatura.coraInvoiceId || emitirBoleto.isPending}
                              >
                                <RotateCcw className="h-3.5 w-3.5 mr-2" />
                                Registrar boleto banco Cora
                              </DropdownMenuItem>

                              <DropdownMenuItem
                                onClick={() => handleConsultarBoleto(fatura)}
                                disabled={!coraStatus?.configurado || !fatura.coraInvoiceId || consultarBoleto.isPending}
                              >
                                <Search className="h-3.5 w-3.5 mr-2" />
                                Consultar status do boleto
                              </DropdownMenuItem>

                              {fatura.coraBoletoUrl && (
                                <DropdownMenuSub>
                                  <DropdownMenuSubTrigger>
                                    <FileText className="h-3.5 w-3.5 mr-2" />
                                    Boleto
                                  </DropdownMenuSubTrigger>
                                  <DropdownMenuSubContent className="w-44">
                                    <DropdownMenuItem asChild>
                                      <a href={fatura.coraBoletoUrl} target="_blank" rel="noopener noreferrer">
                                        <ExternalLink className="h-3.5 w-3.5 mr-2" />
                                        Visualizar
                                      </a>
                                    </DropdownMenuItem>
                                    <DropdownMenuItem asChild>
                                      <a href={fatura.coraBoletoUrl} download>
                                        <Download className="h-3.5 w-3.5 mr-2" />
                                        Download
                                      </a>
                                    </DropdownMenuItem>
                                  </DropdownMenuSubContent>
                                </DropdownMenuSub>
                              )}

                              <DropdownMenuSeparator />

                              <DropdownMenuItem onClick={() => navigate(`/clientes?id=${fatura.clienteId}`)}>
                                <User className="h-3.5 w-3.5 mr-2" />
                                Cadastro do cliente
                              </DropdownMenuItem>

                              <DropdownMenuItem onClick={() => navigate(`/faturas?busca=${encodeURIComponent(fatura.clienteNome ?? "")}`)}>
                                <FileText className="h-3.5 w-3.5 mr-2" />
                                Faturas do cliente
                              </DropdownMenuItem>

                              {fatura.pedidookPedidoId && (
                                <>
                                  <DropdownMenuSeparator />
                                  <DropdownMenuItem
                                    onClick={() => handleSincronizarFatura(fatura)}
                                    disabled={syncingFaturaId === fatura.id}
                                  >
                                    <RefreshCw className={cn("h-3.5 w-3.5 mr-2", syncingFaturaId === fatura.id && "animate-spin")} />
                                    {syncingFaturaId === fatura.id ? "Sincronizando..." : "Sincronizar com PedidoOk"}
                                  </DropdownMenuItem>
                                </>
                              )}

                              <DropdownMenuSeparator />

                              <DropdownMenuItem
                                className="text-destructive focus:text-destructive"
                                onClick={() => setExcluirFatura(fatura)}
                              >
                                <Trash2 className="h-3.5 w-3.5 mr-2" />
                                Excluir
                              </DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </TableCell>

                        <TableCell className="font-medium">
                          <div>{fatura.clienteNome}</div>
                          {(fatura.numeroPedido || (fatura.parcelaAtual && fatura.parcelaTotal)) && (
                            <div className="text-xs text-muted-foreground mt-0.5">
                              {[
                                fatura.numeroPedido && `Pedido ${fatura.numeroPedido}`,
                                fatura.parcelaAtual && fatura.parcelaTotal
                                  ? `Parcela ${fatura.parcelaAtual}/${fatura.parcelaTotal}`
                                  : null,
                              ].filter(Boolean).join(" · ")}
                            </div>
                          )}
                        </TableCell>
                        <TableCell className="font-mono tabular-nums">
                          {formatCurrency(fatura.valor)}
                        </TableCell>
                        <TableCell className="text-muted-foreground text-sm">
                          {formatDate(fatura.vencimento)}
                        </TableCell>
                        <TableCell>
                          <span className={cn(
                            "text-xs font-medium",
                            tipo === "preventiva" || tipo === "dia_vencimento"
                              ? "text-amber-600"
                              : tipo === "atraso_curto"
                              ? "text-orange-600"
                              : "text-red-600"
                          )}>
                            {info}
                          </span>
                        </TableCell>
                        <TableCell>
                          <Badge
                            variant="outline"
                            className={cn("text-xs gap-1 border", TIPO_BADGE[tipo])}
                          >
                            <Icon className="w-3 h-3" />
                            {TIPO_LABELS[tipo]}
                          </Badge>
                        </TableCell>
                        {/* Última Ação */}
                        <TableCell className="text-xs text-muted-foreground whitespace-nowrap">
                          {(() => {
                            const emISO = fatura.ultimaAcaoEm ?? null;

                            if (emISO) {
                              const dt = new Date(emISO);
                              const dia = dt.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
                              const hora = dt.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
                              const label = fatura.ultimaAcaoTipo
                                ? fatura.ultimaAcaoTipo.replace(/_/g, " ")
                                : "Mensagem";
                              return (
                                <div className="flex flex-col gap-0.5">
                                  <span className="font-medium text-foreground/70 capitalize">{label}</span>
                                  <span className="text-[10px]">{dia} {hora}</span>
                                </div>
                              );
                            }

                            // Sem envio registrado — mas pode ter link gerado
                            const linkDisp = fatura.linkPagamento ?? fatura.infinitepayLink ?? fatura.coraBoletoUrl;
                            if (linkDisp) {
                              return (
                                <div className="flex flex-col gap-0.5">
                                  <span className="text-emerald-700 font-medium flex items-center gap-1">
                                    <Link2 className="h-3 w-3" />
                                    {fatura.infinitepayLink ? "InfinitePay" : fatura.coraBoletoUrl ? "Boleto Cora" : "Link"}
                                  </span>
                                  <span className="text-[10px] opacity-60">disponível · sem envio</span>
                                </div>
                              );
                            }

                            return <span className="opacity-40">—</span>;
                          })()}
                        </TableCell>

                        <TableCell className="text-right">
                          {(() => {
                            const jaEnviou = !!fatura.ultimaAcaoEm;
                            return (
                              <div className="flex justify-end items-center gap-1">
                                {(fatura.infinitepayLink || fatura.coraBoletoUrl || fatura.linkPagamento) && (
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    title={copiadoLinkId === fatura.id ? "Copiado!" : "Copiar link de pagamento"}
                                    className={cn(
                                      "h-8 w-8 p-0",
                                      copiadoLinkId === fatura.id
                                        ? "text-green-600"
                                        : "text-muted-foreground hover:text-foreground"
                                    )}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      const link = fatura.linkPagamento ?? fatura.infinitepayLink ?? fatura.coraBoletoUrl;
                                      if (link) {
                                        navigator.clipboard.writeText(link);
                                        setCopiadoLinkId(fatura.id);
                                        setTimeout(() => setCopiadoLinkId(null), 2000);
                                      }
                                    }}
                                  >
                                    {copiadoLinkId === fatura.id
                                      ? <CheckCheck className="w-3.5 h-3.5" />
                                      : <Copy className="w-3.5 h-3.5" />}
                                  </Button>
                                )}
                                <Button
                                  size="sm"
                                  variant="outline"
                                  title={jaEnviou ? "Reenviar mensagem (já enviada antes)" : "Compor e enviar mensagem WhatsApp"}
                                  className={cn(
                                    "h-8 px-3 gap-1.5 text-xs shadow-sm",
                                    jaEnviou
                                      ? "text-blue-700 border-blue-200 hover:bg-blue-50 hover:text-blue-800 hover:border-blue-300"
                                      : "text-green-700 border-green-200 hover:bg-green-50 hover:text-green-800 hover:border-green-300"
                                  )}
                                  onClick={(e) => { e.stopPropagation(); setComposerFatura({ fatura, tipo, diasInfo: info }); }}
                                >
                                  {jaEnviou
                                    ? <RotateCcw className="w-3.5 h-3.5" />
                                    : <MessageCircle className="w-3.5 h-3.5" />}
                                  {jaEnviou ? "Reenviar" : "Mensagem"}
                                </Button>
                              </div>
                            );
                          })()}
                        </TableCell>
                      </TableRow>
                    );
                  })
                ) : (
                  <TableRow>
                    <TableCell colSpan={8} className="h-40 text-center">
                      <div className="flex flex-col items-center justify-center text-muted-foreground">
                        {sugestoes.length === 0 && !isLoading ? (
                          <>
                            <ShieldAlert className="h-10 w-10 mb-3 opacity-20" />
                            <p className="font-medium">Nenhuma cobrança sugerida</p>
                            <p className="text-sm mt-1 opacity-70">
                              Todas as faturas estão dentro do prazo ou já foram tratadas.
                            </p>
                          </>
                        ) : (
                          <>
                            <Search className="h-8 w-8 mb-2 opacity-20" />
                            <p>Nenhum resultado para os filtros aplicados.</p>
                            <Button
                              variant="link"
                              size="sm"
                              className="mt-1"
                              onClick={() => { setSearch(""); setFiltroTipo("todos"); }}
                            >
                              Limpar filtros
                            </Button>
                          </>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </TableScrollWrapper>
        </CardContent>
      </Card>

      {/* Dialog Link Agrupado InfinitePay */}
      {linkAgrupadoDialog && (
        <Dialog open onOpenChange={(open) => { if (!open) { setLinkAgrupadoDialog(null); setLinkAgrupadoCopiado(false); setMensagemAgrupadaCopiada(false); } }}>
          <DialogContent className="max-w-lg">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <Layers className="h-5 w-5 text-violet-600" />
                Link Agrupado InfinitePay
              </DialogTitle>
              <DialogDescription>
                Link único gerado para <strong>{linkAgrupadoDialog.clienteNome}</strong> — total {formatCurrency(linkAgrupadoDialog.total)}. Link copiado automaticamente.
              </DialogDescription>
            </DialogHeader>

            {/* Link */}
            <div className="space-y-1">
              <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Link de Pagamento</p>
              <div className="flex gap-2">
                <input
                  readOnly
                  value={linkAgrupadoDialog.link}
                  className="flex-1 h-8 rounded-md border bg-muted/40 px-3 text-xs font-mono text-ellipsis overflow-hidden"
                />
                <Button
                  size="sm"
                  variant={linkAgrupadoCopiado ? "default" : "outline"}
                  className="h-8 gap-1.5 shrink-0"
                  onClick={() => {
                    navigator.clipboard.writeText(linkAgrupadoDialog.link);
                    setLinkAgrupadoCopiado(true);
                    setTimeout(() => setLinkAgrupadoCopiado(false), 2000);
                  }}
                >
                  {linkAgrupadoCopiado ? <CheckCheck className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  {linkAgrupadoCopiado ? "Copiado" : "Copiar"}
                </Button>
              </div>
            </div>

            {/* Mensagem WhatsApp */}
            <div className="space-y-1">
              <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Mensagem WhatsApp</p>
              <Textarea
                readOnly
                value={linkAgrupadoDialog.mensagem}
                rows={10}
                className="font-mono text-xs resize-none bg-muted/40"
              />
            </div>

            <div className="flex items-center justify-between gap-2 pt-1 border-t border-border/50">
              <p className="text-sm text-muted-foreground">Registrar envio no histórico?</p>
              <Button
                size="sm"
                variant="outline"
                className="h-8 gap-1.5 shrink-0"
                onClick={() => setConfirmarRegistroOpen(true)}
              >
                <CalendarClock className="h-3.5 w-3.5" /> Registrar Envio
              </Button>
            </div>

            <DialogFooter className="gap-2 flex-col sm:flex-row">
              <Button
                variant={mensagemAgrupadaCopiada ? "default" : "outline"}
                className="gap-2"
                onClick={() => {
                  navigator.clipboard.writeText(linkAgrupadoDialog.mensagem);
                  setMensagemAgrupadaCopiada(true);
                  setTimeout(() => setMensagemAgrupadaCopiada(false), 2000);
                }}
              >
                {mensagemAgrupadaCopiada ? <CheckCheck className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                {mensagemAgrupadaCopiada ? "Copiado!" : "Copiar mensagem"}
              </Button>
              {linkAgrupadoDialog.telefone && (
                <Button
                  className="gap-2 bg-green-600 hover:bg-green-700"
                  asChild
                >
                  <a
                    href={`https://wa.me/${linkAgrupadoDialog.telefone.replace(/\D/g, "")}?text=${encodeURIComponent(linkAgrupadoDialog.mensagem)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <MessageCircle className="h-4 w-4" />
                    Abrir WhatsApp
                  </a>
                </Button>
              )}
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}

      {/* Dialog Mensagem Agrupada (sem link) */}
      {mensagemSemLinkDialog && (
        <Dialog open onOpenChange={(open) => { if (!open) { setMensagemSemLinkDialog(null); setMensagemSemLinkCopiada(false); } }}>
          <DialogContent className="max-w-lg">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <MessageSquare className="h-5 w-5 text-violet-600" />
                Mensagem Agrupada
              </DialogTitle>
              <DialogDescription>
                Mensagem gerada para <strong>{mensagemSemLinkDialog.clienteNome}</strong> — total {formatCurrency(mensagemSemLinkDialog.total)}. Copiada automaticamente para o clipboard.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-1">
              <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Mensagem WhatsApp</p>
              <Textarea
                readOnly
                value={mensagemSemLinkDialog.mensagem}
                rows={12}
                className="font-mono text-xs resize-none bg-muted/40"
              />
            </div>

            <div className="flex items-center justify-between gap-2 pt-1 border-t border-border/50">
              <p className="text-sm text-muted-foreground">Registrar envio no histórico?</p>
              <Button
                size="sm"
                variant="outline"
                className="h-8 gap-1.5 shrink-0"
                onClick={() => setConfirmarRegistroOpen(true)}
              >
                <CalendarClock className="h-3.5 w-3.5" /> Registrar Envio
              </Button>
            </div>

            <DialogFooter className="gap-2 flex-col sm:flex-row">
              <Button
                variant={mensagemSemLinkCopiada ? "default" : "outline"}
                className="gap-2"
                onClick={() => {
                  navigator.clipboard.writeText(mensagemSemLinkDialog.mensagem);
                  setMensagemSemLinkCopiada(true);
                  setTimeout(() => setMensagemSemLinkCopiada(false), 2000);
                }}
              >
                {mensagemSemLinkCopiada ? <CheckCheck className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                {mensagemSemLinkCopiada ? "Copiado!" : "Copiar mensagem"}
              </Button>
              {mensagemSemLinkDialog.telefone && (
                <Button className="gap-2 bg-green-600 hover:bg-green-700" asChild>
                  <a
                    href={`https://wa.me/${mensagemSemLinkDialog.telefone.replace(/\D/g, "")}?text=${encodeURIComponent(mensagemSemLinkDialog.mensagem)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <MessageCircle className="h-4 w-4" />
                    Abrir WhatsApp
                  </a>
                </Button>
              )}
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}

      {/* AlertDialog confirmação de registro de envio */}
      <AlertDialog open={confirmarRegistroOpen} onOpenChange={setConfirmarRegistroOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Registrar no histórico de envios?</AlertDialogTitle>
            <AlertDialogDescription>
              Deseja registrar {registroEnvioCtx?.faturaIds.length ?? 0} envio{(registroEnvioCtx?.faturaIds.length ?? 0) !== 1 ? "s" : ""} como <em>simulado</em> no histórico? Isso permite acompanhar as cobranças realizadas.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => { setConfirmarRegistroOpen(false); setRegistroEnvioCtx(null); }}>
              Não
            </AlertDialogCancel>
            <AlertDialogAction onClick={handleRegistrarEnvios}>
              Sim, registrar
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {composerFatura && (
        <FaturaComposerDialog
          open={!!composerFatura}
          onOpenChange={(open) => { if (!open) setComposerFatura(null); }}
          fatura={composerFatura.fatura}
          nomeEmpresa={nomeEmpresa}
          tipoInicial={composerFatura.tipo}
        />
      )}

      <FaturaPreviewSheet
        fatura={selectedFatura}
        onClose={() => setSelectedFatura(null)}
      />

      <PixCopiaColaDialog
        fatura={pixFatura}
        config={config}
        open={!!pixFatura}
        onOpenChange={(open) => { if (!open) setPixFatura(null); }}
      />

      {editFatura && (
        <FaturaEditDialog
          open={!!editFatura}
          onOpenChange={(open) => { if (!open) setEditFatura(null); }}
          fatura={editFatura}
        />
      )}

      {/* Confirmação de exclusão em lote — com senha */}
      <ConfirmarSenhaDialog
        open={excluirLote}
        onOpenChange={(open) => { if (!open) setExcluirLote(false); }}
        title={`Excluir ${selectedIds.size} fatura${selectedIds.size > 1 ? "s" : ""}?`}
        description={`Confirme sua senha para excluir permanentemente as ${selectedIds.size} faturas selecionadas. Boletos Cora vinculados também serão cancelados.`}
        confirmLabel="Sim, excluir todas"
        onConfirm={handleExcluirLote}
      />

      {/* Confirmação de exclusão — com senha */}
      <ConfirmarSenhaDialog
        open={!!excluirFatura}
        onOpenChange={(open) => { if (!open) setExcluirFatura(null); }}
        title="Excluir fatura?"
        description={excluirFatura ? `Confirme sua senha para excluir a fatura de ${excluirFatura.clienteNome} (${formatCurrency(excluirFatura.valor)}) permanentemente.` : "Confirme sua senha para excluir."}
        confirmLabel="Excluir"
        onConfirm={async () => { if (excluirFatura) await handleExcluirFatura(excluirFatura); }}
      />
    </div>
  );
}
