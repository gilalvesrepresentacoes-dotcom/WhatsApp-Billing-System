import { useState, useMemo, useEffect, useRef, type ReactNode } from "react";
import { useSearch, useLocation } from "wouter";
import writeXlsxFile from "write-excel-file/browser";
import { useQueryClient } from "@tanstack/react-query";
import { 
  useListFaturas, 
  getListFaturasQueryKey,
  useMarcarPagoLote,
  useEnviarMensagemFatura,
  useProcessarCobrancas,
  useCreateFatura,
  useListClientes,
  useGetConfiguracoes,
  useCoraConsultarBoleto,
  useCoraEmitirBoleto,
  useDeleteFatura,
  useGetCoraStatus,
  useSincronizarFaturaPedidook,
  useGetInfinitepayStatus,
  useInfinitepayEmitirLink,
  useInfinitepayAgrupadoLink,
  useSalvarPixExtracao,
  useUpdateFatura,
  getGetDashboardStatsQueryKey,
  getListClientesQueryKey,
  ListFaturasStatus,
  Fatura,
  type ChavePix,
} from "@workspace/api-client-react";

import { formatCurrency, formatDate, formatReemissaoLoteToast, formatReemissaoToast } from "@/lib/format";
import { DatePickerButton } from "@/components/DatePickerButton";
import { FaturaEditDialog } from "@/components/FaturaEditDialog";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Table, TableScrollWrapper, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Search, MessageCircle, CheckCheck, AlertTriangle, Send, Plus, FileText, CalendarRange, X, Download, Clock, ChevronLeft, ChevronRight, Save, RotateCcw, Columns3, MoreVertical, RefreshCw, Pencil, Link2, Receipt, Ban, ExternalLink, User, Trash2, ChevronRight as ChevronRightIcon, Copy, Layers, CalendarClock, QrCode, Banknote } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { FaturaComposerDialog } from "@/components/FaturaComposerDialog";
import { FaturaPreviewSheet } from "@/components/FaturaPreviewSheet";
import { ConfirmarSenhaDialog } from "@/components/confirmar-senha-dialog";
import { gerarMensagemParaFatura, gerarMensagemCobrancaAgrupada, resolverTemplateAgrupado, type FaturaAgrupada } from "@/lib/mensagens";
import { QRCodeSVG } from "qrcode.react";
import { gerarPixBrCode, isUrlHttpSegura, labelTipoChave } from "@/lib/pix-brcode";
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
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage, FormDescription } from "@/components/ui/form";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { cn } from "@/lib/utils";
import { DndContext, DragOverlay, type DragEndEvent, type DragStartEvent, PointerSensor, closestCenter, useSensor, useSensors } from "@dnd-kit/core";
import { SortableContext, horizontalListSortingStrategy } from "@dnd-kit/sortable";
import { useFaturasLayout } from "@/hooks/useFaturasLayout";
import { useTableKeyboard } from "@/hooks/use-table-keyboard";
import { usePageState } from "@/contexts/page-state";
import { SortableColHeader, ColHeaderOverlay } from "@/components/FaturasColHeader";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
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

const A_VENCER_TAB = "a_vencer" as const;
const EM_ABERTO_TAB = "em_aberto" as const;
type TabStatus = ListFaturasStatus | typeof A_VENCER_TAB | typeof EM_ABERTO_TAB;

function diasParaVencer(vencimento: string): number {
  const hoje = new Date();
  hoje.setHours(0, 0, 0, 0);
  const venc = new Date(vencimento + "T00:00:00");
  return Math.round((venc.getTime() - hoje.getTime()) / 86400000);
}

function calcValorEfetivo(f: Fatura): number | null {
  if (!f.dataPagamento) return null;
  if (f.status === "pago" && f.pagoR != null) return f.pagoR;
  const val = f.valor ?? 0;
  const desc = f.descontoR ?? 0;
  const abat = f.abatimentoR ?? 0;
  const acres = f.acrescimoR ?? 0;
  const venc = f.vencimento ? new Date(f.vencimento + "T00:00:00") : null;
  const pago = new Date(f.dataPagamento + "T00:00:00");
  const atrasado = venc != null && pago > venc;
  const multa = atrasado ? (f.multaR ?? 0) : 0;
  const juros = atrasado ? (f.jurosR ?? 0) : 0;
  return Math.max(0, val - desc - abat + multa + juros + acres);
}

/** Detalha o valor que será cobrado no link InfinitePay, espelhando a lógica do servidor */
interface DetalheValorLink {
  base: number;
  desconto: number;
  abatimento: number;
  multa: number;
  multaPercent: number;
  multaFonte: "salvo" | "percentual" | "nenhum";
  juros: number;
  jurosMensalPercent: number;
  jurosFonte: "salvo" | "percentual" | "nenhum";
  acrescimo: number;
  efetivo: number;
  estaVencida: boolean;
  diasAtraso: number;
}

function detalharValorParaLink(f: Fatura): DetalheValorLink {
  const base       = f.valor        ?? 0;
  const desconto   = f.descontoR    ?? 0;
  const abatimento = f.abatimentoR  ?? 0;
  const acrescimo  = f.acrescimoR   ?? 0;

  const hoje = new Date();
  hoje.setHours(0, 0, 0, 0);
  const venc = f.vencimento ? new Date(f.vencimento + "T00:00:00") : null;
  const estaVencida = venc !== null && venc < hoje;
  const diasAtraso = estaVencida && venc
    ? Math.round((hoje.getTime() - venc.getTime()) / 86400000)
    : 0;

  let multa = 0;
  let multaFonte: DetalheValorLink["multaFonte"] = "nenhum";
  let juros = 0;
  let jurosFonte: DetalheValorLink["jurosFonte"] = "nenhum";

  if (estaVencida) {
    const multaRVal = f.multaR ?? 0;
    if (multaRVal > 0) {
      multa = multaRVal; multaFonte = "salvo";
    } else {
      const pct = f.multaPercent ?? 0;
      if (pct > 0) { multa = base * pct / 100; multaFonte = "percentual"; }
    }

    const jurosRVal = f.jurosR ?? 0;
    if (jurosRVal > 0) {
      juros = jurosRVal; jurosFonte = "salvo";
    } else {
      const pct = f.jurosMensalPercent ?? 0;
      if (pct > 0) { juros = base * pct / 100 * diasAtraso / 30; jurosFonte = "percentual"; }
    }
  }

  const efetivo = Math.max(
    Math.round((base - desconto - abatimento + multa + juros + acrescimo) * 100) / 100,
    0.01
  );

  return {
    base, desconto, abatimento, multa, juros, acrescimo, efetivo,
    estaVencida, diasAtraso,
    multaFonte, jurosFonte,
    multaPercent: f.multaPercent ?? 0,
    jurosMensalPercent: f.jurosMensalPercent ?? 0,
  };
}

function BadgeVencer({ vencimento }: { vencimento: string }) {
  const dias = diasParaVencer(vencimento);
  if (dias < 0) return null;
  if (dias === 0) return (
    <span className="inline-flex items-center gap-0.5 text-xs font-medium text-orange-600 dark:text-orange-400">
      <Clock className="h-3 w-3" /> Vence hoje
    </span>
  );
  if (dias === 1) return (
    <span className="inline-flex items-center gap-0.5 text-xs font-medium text-amber-600 dark:text-amber-400">
      <Clock className="h-3 w-3" /> Vence amanhã
    </span>
  );
  return null;
}

type ColFilters = { cliente: string; pedido: string; referente: string };

const COL_DEFS: Record<string, {
  label: string;
  renderContent: (fatura: Fatura) => ReactNode;
  renderFilter?: (filters: ColFilters, setFilters: React.Dispatch<React.SetStateAction<ColFilters>>) => ReactNode;
}> = {
  emissao: {
    label: "Emissão",
    renderContent: (f) => (
      <span className="whitespace-nowrap">{f.emissao ? formatDate(f.emissao) : "—"}</span>
    ),
  },
  cliente: {
    label: "Cliente",
    renderContent: (f) => (
      <span className="font-medium truncate block" data-testid={`text-fatura-cliente-${f.id}`}>
        {f.clienteNome}
      </span>
    ),
    renderFilter: (filters, setFilters) => (
      <Input
        placeholder="Filtrar cliente…"
        value={filters.cliente}
        onChange={(e) => setFilters((p) => ({ ...p, cliente: e.target.value }))}
        className="h-5 text-xs px-1.5 border-muted"
      />
    ),
  },
  pedido: {
    label: "Pedido",
    renderContent: (f) => (
      <span className="whitespace-nowrap">{f.numeroPedido ?? "—"}</span>
    ),
    renderFilter: (filters, setFilters) => (
      <Input
        placeholder="Pedido…"
        value={filters.pedido}
        onChange={(e) => setFilters((p) => ({ ...p, pedido: e.target.value }))}
        className="h-5 text-xs px-1.5 border-muted"
      />
    ),
  },
  vencimento: {
    label: "Vencimento",
    renderContent: (f) => {
      const isAtrasado = f.status === "atrasado";
      return (
        <div className="whitespace-nowrap">
          {formatDate(f.vencimento)}
          {isAtrasado && f.diasAtraso > 0 && (
            <div className="text-[10px] text-destructive leading-tight">({f.diasAtraso} dias)</div>
          )}
          {!isAtrasado && f.status !== "pago" && <BadgeVencer vencimento={f.vencimento} />}
        </div>
      );
    },
  },
  valor: {
    label: "Valor R$",
    renderContent: (f) => (
      <span className="whitespace-nowrap font-semibold tabular-nums">{formatCurrency(f.valor)}</span>
    ),
  },
  dataPag: {
    label: "Data Pag.",
    renderContent: (f) => (
      <span className="whitespace-nowrap text-muted-foreground">
        {f.dataPagamento ? formatDate(f.dataPagamento.split("T")[0]) : "—"}
      </span>
    ),
  },
  pagoR: {
    label: "Pago R$",
    renderContent: (f) => {
      const v = calcValorEfetivo(f);
      return (
        <span className="whitespace-nowrap tabular-nums">
          {v != null ? formatCurrency(v) : "—"}
        </span>
      );
    },
  },
  status: {
    label: "Status",
    renderContent: (f) => (
      <span
        className={cn(
          "font-semibold whitespace-nowrap",
          f.status === "atrasado" && "text-destructive",
          f.status === "pendente" && "text-emerald-600 dark:text-emerald-400",
          f.status === "pago" && "text-emerald-600 dark:text-emerald-400",
        )}
        data-testid={`status-fatura-${f.id}`}
      >
        {f.status === "atrasado" ? "Vencido" : f.status === "pendente" ? "A Vencer" : "Pago"}
      </span>
    ),
  },
  formaPag: {
    label: "Forma Pag.",
    renderContent: (f) => (
      <span className="whitespace-nowrap">{f.formaPagamento ?? "—"}</span>
    ),
  },
  referente: {
    label: "Referente",
    renderContent: (f) => (
      <span className="block truncate" title={f.descricao ?? ""}>
        {f.descricao ?? "—"}
      </span>
    ),
    renderFilter: (filters, setFilters) => (
      <Input
        placeholder="Referente…"
        value={filters.referente}
        onChange={(e) => setFilters((p) => ({ ...p, referente: e.target.value }))}
        className="h-5 text-xs px-1.5 border-muted"
      />
    ),
  },
  carteira: {
    label: "Carteira",
    renderContent: (f) => (
      <span className="whitespace-nowrap">{f.carteiraCnab ?? "—"}</span>
    ),
  },
  nossoNumero: {
    label: "Nosso Número",
    renderContent: (f) => (
      <span className="whitespace-nowrap tabular-nums">{f.nossoNumero ?? "—"}</span>
    ),
  },
  representada: {
    label: "Representada",
    renderContent: (f) => (
      <span className="block truncate" title={f.representada ?? ""}>
        {f.representada ?? "—"}
      </span>
    ),
  },
  nFatura: {
    label: "Nº Fatura",
    renderContent: (f) => (
      <span className="whitespace-nowrap tabular-nums text-muted-foreground">{f.id}</span>
    ),
  },
  telefone: {
    label: "Telefone",
    renderContent: (f) => (
      <span className="whitespace-nowrap">{f.clienteTelefone ?? "—"}</span>
    ),
  },
  numeroNfe: {
    label: "NF-e",
    renderContent: (f) => (
      <span className="whitespace-nowrap">{f.numeroNfe ?? "—"}</span>
    ),
  },
  vendedor: {
    label: "Vendedor",
    renderContent: (f) => (
      <span className="block truncate" title={f.vendedor ?? ""}>{f.vendedor ?? "—"}</span>
    ),
  },
  categoria: {
    label: "Categoria",
    renderContent: (f) => (
      <span className="block truncate" title={f.categoria ?? ""}>{f.categoria ?? "—"}</span>
    ),
  },
  emissaoPedido: {
    label: "Emissão Pedido",
    renderContent: (f) => (
      <span className="whitespace-nowrap">{f.emissaoPedido ? formatDate(f.emissaoPedido) : "—"}</span>
    ),
  },
  parcela: {
    label: "Parcela",
    renderContent: (f) => {
      const fromFields =
        f.parcelaAtual != null && f.parcelaTotal != null
          ? `${f.parcelaAtual}/${f.parcelaTotal}`
          : null;
      const fromDesc = fromFields
        ? null
        : (f.descricao ?? "").match(/[Pp]arcela\s+(\d+\/\d+)/)?.[1] ?? null;
      const label = fromFields ?? fromDesc ?? "—";
      return (
        <span className="whitespace-nowrap tabular-nums">{label}</span>
      );
    },
  },
  caixaConta: {
    label: "Caixa/Conta",
    renderContent: (f) => (
      <span className="block truncate" title={f.caixaConta ?? ""}>{f.caixaConta ?? "—"}</span>
    ),
  },
  detalhePagamento: {
    label: "Detalhe Pag.",
    renderContent: (f) => (
      <span className="block truncate" title={f.detalhePagamento ?? ""}>{f.detalhePagamento ?? "—"}</span>
    ),
  },
  linkPagamento: {
    label: "Link Pag.",
    renderContent: (f) => f.linkPagamento ? (
      <a href={f.linkPagamento} target="_blank" rel="noopener noreferrer"
        className="text-primary underline truncate block" title={f.linkPagamento}>
        {f.linkPagamento}
      </a>
    ) : <span>—</span>,
  },
  pixColaLink: {
    label: "PIX Copia e Cola",
    renderContent: (f) => isUrlHttpSegura(f.pixColaLink) ? (
      <a href={f.pixColaLink} target="_blank" rel="noopener noreferrer"
        className="text-primary underline truncate block" title={f.pixColaLink}>
        {f.pixColaLink}
      </a>
    ) : <span>—</span>,
  },
  descontoR: {
    label: "Desconto R$",
    renderContent: (f) => (
      <span className="whitespace-nowrap tabular-nums">
        {f.descontoR != null ? formatCurrency(f.descontoR) : "—"}
      </span>
    ),
  },
  abatimentoR: {
    label: "Abatimento R$",
    renderContent: (f) => (
      <span className="whitespace-nowrap tabular-nums">
        {f.abatimentoR != null ? formatCurrency(f.abatimentoR) : "—"}
      </span>
    ),
  },
  multaR: {
    label: "Multa R$",
    renderContent: (f) => (
      <span className="whitespace-nowrap tabular-nums">
        {f.multaR != null ? formatCurrency(f.multaR) : "—"}
      </span>
    ),
  },
  multaPercent: {
    label: "Multa %",
    renderContent: (f) => (
      <span className="whitespace-nowrap tabular-nums">
        {f.multaPercent != null ? `${Number(f.multaPercent).toFixed(2)}%` : "—"}
      </span>
    ),
  },
  jurosR: {
    label: "Juros R$",
    renderContent: (f) => (
      <span className="whitespace-nowrap tabular-nums">
        {f.jurosR != null ? formatCurrency(f.jurosR) : "—"}
      </span>
    ),
  },
  jurosMensalPercent: {
    label: "Juros/Mês %",
    renderContent: (f) => (
      <span className="whitespace-nowrap tabular-nums">
        {f.jurosMensalPercent != null ? `${Number(f.jurosMensalPercent).toFixed(4)}%` : "—"}
      </span>
    ),
  },
  acrescimoR: {
    label: "Acréscimo R$",
    renderContent: (f) => (
      <span className="whitespace-nowrap tabular-nums">
        {f.acrescimoR != null ? formatCurrency(f.acrescimoR) : "—"}
      </span>
    ),
  },
  observacao: {
    label: "Observação",
    renderContent: (f) => (
      <span className="block truncate" title={f.observacao ?? ""}>{f.observacao ?? "—"}</span>
    ),
  },
  diasAtraso: {
    label: "Dias Atraso",
    renderContent: (f) => (
      <span className={cn("whitespace-nowrap tabular-nums", f.diasAtraso > 0 && "text-destructive font-semibold")}>
        {f.diasAtraso > 0 ? f.diasAtraso : "—"}
      </span>
    ),
  },
  diasParaVencer: {
    label: "Dias p/ Vencer",
    renderContent: (f) => (
      <span className="whitespace-nowrap tabular-nums">
        {f.diasParaVencer != null ? f.diasParaVencer : "—"}
      </span>
    ),
  },
};

const novaFaturaSchema = z.object({
  clienteId: z.string().min(1, "Selecione um cliente"),
  descricao: z.string().optional().or(z.literal("")),
  valor: z.string().min(1, "Valor é obrigatório").refine(
    (v) => !isNaN(parseFloat(v.replace(",", "."))) && parseFloat(v.replace(",", ".")) > 0,
    "Valor inválido"
  ),
  vencimento: z.string().min(1, "Data de vencimento é obrigatória"),
  linkPagamento: z.string().url("URL inválida").optional().or(z.literal("")),
  observacao: z.string().optional().or(z.literal("")),
});

type NovaFaturaValues = z.infer<typeof novaFaturaSchema>;

// ── Utilitário: Calcular valor efetivo para PIX ────────────────────────────────
function calcularValorEfetivoPix(fatura: Fatura) {
  const pNum = (v: unknown) => {
    if (v == null) return 0;
    const n = typeof v === "number" ? v : parseFloat(String(v).replace(",", "."));
    return isNaN(n) ? 0 : n;
  };
  const hoje = new Date(); hoje.setHours(0, 0, 0, 0);
  const venc = new Date(fatura.vencimento + "T00:00:00");
  const atrasado = venc < hoje && fatura.status !== "pago";
  const diasAtraso = atrasado ? Math.floor((hoje.getTime() - venc.getTime()) / 86400000) : 0;
  const valorOriginal = pNum(fatura.valor);
  const desconto = pNum(fatura.descontoR);
  const abatimento = pNum(fatura.abatimentoR);
  const acrescimo = pNum(fatura.acrescimoR);
  let multa = 0, juros = 0;
  if (atrasado) {
    const multaR = pNum(fatura.multaR); const multaPct = pNum(fatura.multaPercent);
    multa = multaR > 0 ? multaR : (multaPct > 0 ? Math.round(valorOriginal * multaPct / 100 * 100) / 100 : 0);
    const jurosR = pNum(fatura.jurosR); const jurosMensalPct = pNum(fatura.jurosMensalPercent);
    juros = jurosR > 0 ? jurosR : (jurosMensalPct > 0 ? Math.round(valorOriginal * jurosMensalPct / 100 * diasAtraso / 30 * 100) / 100 : 0);
  }
  const total = Math.round(Math.max(0, valorOriginal - desconto - abatimento + multa + juros + acrescimo) * 100) / 100;
  return { valorOriginal, desconto, abatimento, multa, juros, acrescimo, total, diasAtraso };
}

export default function Faturas() {
  const searchString = useSearch();
  const initialClienteId = (() => {
    const value = Number(new URLSearchParams(searchString).get("clienteId"));
    return Number.isInteger(value) && value > 0 ? value : undefined;
  })();
  const initialStatus = (() => {
    const p = new URLSearchParams(searchString).get("status");
    if (p === "atrasado") return ListFaturasStatus.atrasado;
    if (p === "pendente") return ListFaturasStatus.pendente;
    if (p === "pago") return ListFaturasStatus.pago;
    return ListFaturasStatus.todos;
  })();

  const pageState = usePageState();

  const [status, setStatus] = useState<TabStatus>(
    initialClienteId !== undefined
      ? ListFaturasStatus.todos
      : pageState.get<TabStatus>("faturas.status") ?? initialStatus
  );
  const [search, setSearch] = useState(
    initialClienteId !== undefined ? "" : pageState.get<string>("faturas.search") ?? ""
  );
  const [debouncedSearch, setDebouncedSearch] = useState(
    initialClienteId !== undefined ? "" : pageState.get<string>("faturas.search") ?? ""
  );
  const [processDialogOpen, setProcessDialogOpen] = useState(false);
  const [novaFaturaOpen, setNovaFaturaOpen] = useState(false);
  const [editFatura, setEditFatura] = useState<Fatura | null>(null);
  const [previewFatura, setPreviewFatura] = useState<Fatura | null>(null);
  const clickTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const submittingNovaRef = useRef(false);
  const [dataInicio, setDataInicio] = useState(
    initialClienteId !== undefined ? "" : pageState.get<string>("faturas.dataInicio") ?? ""
  );
  const [dataFim, setDataFim] = useState(
    initialClienteId !== undefined ? "" : pageState.get<string>("faturas.dataFim") ?? ""
  );
  const [selectedIds, setSelectedIds] = useState<Set<number>>(() => {
    const stored = pageState.get<number[]>("faturas.selectedIds");
    return stored && stored.length > 0 ? new Set(stored) : new Set();
  });
  const [colFilters, setColFilters] = useState<ColFilters>(
    initialClienteId !== undefined
      ? { cliente: "", pedido: "", referente: "" }
      : pageState.get<ColFilters>("faturas.colFilters") ?? { cliente: "", pedido: "", referente: "" }
  );
  const [page, setPage] = useState(initialClienteId !== undefined ? 0 : pageState.get<number>("faturas.page") ?? 0);

  // Uma navegação com clienteId representa um filtro exato e não deve herdar
  // período, aba ou filtros de uma consulta anterior da página de Faturas.
  useEffect(() => {
    if (initialClienteId === undefined) return;
    setStatus(ListFaturasStatus.todos);
    setSearch("");
    setDebouncedSearch("");
    setDataInicio("");
    setDataFim("");
    setColFilters({ cliente: "", pedido: "", referente: "" });
    setSelectedIds(new Set());
    setPage(0);
  }, [initialClienteId]);

  // Persiste estado a cada mudança
  useEffect(() => { pageState.set("faturas.status", status); }, [status, pageState]);
  useEffect(() => { pageState.set("faturas.search", search); }, [search, pageState]);
  useEffect(() => { pageState.set("faturas.dataInicio", dataInicio); }, [dataInicio, pageState]);
  useEffect(() => { pageState.set("faturas.dataFim", dataFim); }, [dataFim, pageState]);
  useEffect(() => { pageState.set("faturas.selectedIds", Array.from(selectedIds)); }, [selectedIds, pageState]);
  useEffect(() => { pageState.set("faturas.colFilters", colFilters); }, [colFilters, pageState]);
  useEffect(() => { pageState.set("faturas.page", page); }, [page, pageState]);
  const PAGE_SIZE = 18;

  const { layout, isDirty, resizeCol, reorderCols, toggleColVisibility, save: saveLayout, reset: resetLayout } = useFaturasLayout();
  const visibleLayout = layout.filter((c) => c.visible);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } })
  );

  const [activeColId, setActiveColId] = useState<string | null>(null);

  function handleDragStart(event: DragStartEvent) {
    setActiveColId(String(event.active.id));
  }

  function handleDragEnd(event: DragEndEvent) {
    setActiveColId(null);
    const { active, over } = event;
    if (over && active.id !== over.id) {
      reorderCols(String(active.id), String(over.id));
    }
  }

  useEffect(() => {
    const p = new URLSearchParams(searchString).get("status");
    if (p === "atrasado") setStatus(ListFaturasStatus.atrasado);
    else if (p === "pendente") setStatus(ListFaturasStatus.pendente);
    else if (p === "pago") setStatus(ListFaturasStatus.pago);
    else setStatus(ListFaturasStatus.todos);
  }, [searchString]);
  
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [, navigate] = useLocation();
  const consultarBoleto = useCoraConsultarBoleto();
  const emitirBoleto = useCoraEmitirBoleto();
  const deleteFatura = useDeleteFatura();
  const sincronizarFatura = useSincronizarFaturaPedidook();
  const { data: coraStatus } = useGetCoraStatus();
  const { data: infinitepayStatus } = useGetInfinitepayStatus();
  const emitirLinkInfinitepay = useInfinitepayEmitirLink();
  const emitirLinkAgrupado = useInfinitepayAgrupadoLink();
  const [excluirFatura, setExcluirFatura] = useState<Fatura | null>(null);
  const [linkAgrupadoDialog, setLinkAgrupadoDialog] = useState<{
    link: string; clienteNome: string; total: number; telefone: string | null; mensagem: string;
  } | null>(null);
  const [linkAgrupadoCopiado, setLinkAgrupadoCopiado] = useState(false);
  const [mensagemAgrupadaCopiada, setMensagemAgrupadaCopiada] = useState(false);
  const [confirmarLinkAgrupadoOpen, setConfirmarLinkAgrupadoOpen] = useState(false);
  const [confirmarLinkInfinitepayFatura, setConfirmarLinkInfinitepayFatura] = useState<Fatura | null>(null);
  const [pixFatura, setPixFatura] = useState<Fatura | null>(null);
  const [pixChaveIdx, setPixChaveIdx] = useState(0);
  const [pixBrCode, setPixBrCode] = useState<string | null>(null);
  const [pixCopiado, setPixCopiado] = useState(false);
  const [pixLinkPublico, setPixLinkPublico] = useState<string | null>(null);
  const [pixLinkCopiado, setPixLinkCopiado] = useState(false);
  const [pixSalvando, setPixSalvando] = useState(false);
  const salvarPixExtracao = useSalvarPixExtracao();
  const updateFatura = useUpdateFatura();
  const [syncingFaturaId, setSyncingFaturaId] = useState<number | null>(null);

  async function handleConsultarBoleto(fatura: Fatura) {
    try {
      const res = await consultarBoleto.mutateAsync({ id: fatura.id });
      await queryClient.invalidateQueries({ queryKey: getListFaturasQueryKey() });
      toast({
        title: "Status do boleto consultado",
        description: `Status Cora: ${res.status}`,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Erro ao consultar boleto";
      toast({ title: "Erro ao consultar boleto", description: msg, variant: "destructive" });
    }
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
      queryClient.invalidateQueries({ queryKey: getListClientesQueryKey() });
      toast({ title: "Fatura sincronizada", description: res.mensagem });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Erro ao sincronizar fatura";
      toast({ title: "Erro ao sincronizar", description: msg, variant: "destructive" });
    } finally {
      setSyncingFaturaId(null);
    }
  }

  function handleCopiarLink(fatura: Fatura) {
    const link = fatura.linkPagamento ?? fatura.infinitepayLink ?? fatura.coraBoletoUrl;
    if (!link) {
      toast({ title: "Sem link disponível", description: "Esta fatura não possui link de pagamento.", variant: "destructive" });
      return;
    }
    navigator.clipboard.writeText(link).then(() => {
      toast({ title: "Link copiado!", description: "Link de pagamento copiado para a área de transferência." });
    }).catch(() => {
      toast({ title: "Erro ao copiar", description: link, variant: "destructive" });
    });
  }

  function handleEmitirLinkInfinitepay(fatura: Fatura) {
    setConfirmarLinkInfinitepayFatura(fatura);
  }

  async function handleConfirmarEmissaoLink(fatura: Fatura) {
    setConfirmarLinkInfinitepayFatura(null);
    try {
      const res = await emitirLinkInfinitepay.mutateAsync({ id: fatura.id });
      await queryClient.invalidateQueries({ queryKey: getListFaturasQueryKey() });
      navigator.clipboard.writeText(res.link).catch(() => {});
      toast({ title: "Link InfinitePay gerado!", description: "Link copiado. Abrindo envio de mensagem WhatsApp..." });
      const faturaComLink: Fatura = {
        ...fatura,
        infinitepayLink: res.link,
        linkPagamento: res.link,
      };
      setInfinitepayComposerFatura(faturaComLink);
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error
        ?? (err instanceof Error ? err.message : "Erro ao gerar link");
      toast({ title: "Erro ao gerar link InfinitePay", description: msg, variant: "destructive" });
    }
  }

  const apiStatus: ListFaturasStatus | undefined = (() => {
    if (status === A_VENCER_TAB) return ListFaturasStatus.pendente;
    if (status === EM_ABERTO_TAB) return undefined; // busca tudo, filtra pago no cliente
    if (status === ListFaturasStatus.todos) return undefined;
    return status;
  })();

  const { data: faturas, isLoading } = useListFaturas({
    status: apiStatus,
    clienteId: initialClienteId,
    search: debouncedSearch || undefined,
    dataInicio: dataInicio || undefined,
    dataFim: dataFim || undefined,
  });

  const displayFaturas = useMemo(() => {
    if (!faturas) return faturas;
    if (status === EM_ABERTO_TAB)
      return faturas.filter((f) => f.status !== "pago");
    if (status === A_VENCER_TAB)
      return [...faturas]
        .filter((f) => f.status === "pendente")
        .sort((a, b) => a.vencimento.localeCompare(b.vencimento));
    return faturas;
  }, [faturas, status]);

  const filteredFaturas = useMemo(() => {
    let list = displayFaturas ?? [];
    if (colFilters.cliente) list = list.filter(f => f.clienteNome.toLowerCase().includes(colFilters.cliente.toLowerCase()));
    if (colFilters.pedido) list = list.filter(f => (f.numeroPedido ?? "").toLowerCase().includes(colFilters.pedido.toLowerCase()));
    if (colFilters.referente) list = list.filter(f => (f.descricao ?? "").toLowerCase().includes(colFilters.referente.toLowerCase()));
    return list;
  }, [displayFaturas, colFilters]);

  useEffect(() => { setPage(0); }, [filteredFaturas]);

  const totalPages = Math.max(1, Math.ceil(filteredFaturas.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages - 1);
  const pagedFaturas = filteredFaturas.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE);
  const { getRowProps: getRowPropsFatura, handleKeyDown: handleTableKeyDown } = useTableKeyboard(pagedFaturas.length);

  const hoje = new Date();
  const fmtDate = (d: Date) => d.toISOString().split("T")[0];

  const presets = [
    {
      label: "Este mês",
      apply: () => {
        const ini = new Date(hoje.getFullYear(), hoje.getMonth(), 1);
        const fim = new Date(hoje.getFullYear(), hoje.getMonth() + 1, 0);
        setDataInicio(fmtDate(ini));
        setDataFim(fmtDate(fim));
      },
    },
    {
      label: "Próximo mês",
      apply: () => {
        const ini = new Date(hoje.getFullYear(), hoje.getMonth() + 1, 1);
        const fim = new Date(hoje.getFullYear(), hoje.getMonth() + 2, 0);
        setDataInicio(fmtDate(ini));
        setDataFim(fmtDate(fim));
      },
    },
    {
      label: "Últimos 30 dias",
      apply: () => {
        const ini = new Date(hoje);
        ini.setDate(ini.getDate() - 30);
        setDataInicio(fmtDate(ini));
        setDataFim(fmtDate(hoje));
      },
    },
    {
      label: "Próximos 30 dias",
      apply: () => {
        const fim = new Date(hoje);
        fim.setDate(fim.getDate() + 30);
        setDataInicio(fmtDate(hoje));
        setDataFim(fmtDate(fim));
      },
    },
  ];

  const hasDateFilter = !!dataInicio || !!dataFim;
  const clearDateFilter = () => { setDataInicio(""); setDataFim(""); };

  const totals = useMemo(() => {
    const list = filteredFaturas;
    const total = list.reduce((s, f) => s + f.valor, 0);
    const pendente = list.filter((f) => f.status === "pendente").reduce((s, f) => s + f.valor, 0);
    const atrasado = list.filter((f) => f.status === "atrasado").reduce((s, f) => s + f.valor, 0);
    const pago = list.filter((f) => f.status === "pago").reduce((s, f) => s + f.valor, 0);
    return { count: list.length, total, pendente, atrasado, pago };
  }, [filteredFaturas]);

  async function handleExportExcel() {
    if (!displayFaturas || displayFaturas.length === 0) return;
    const rows = displayFaturas.map((f) => ({
      Emissão: f.emissao ?? "",
      Cliente: f.clienteNome,
      Pedido: f.numeroPedido ?? "",
      Vencimento: f.vencimento,
      "Valor R$": f.valor,
      "Data Pag.": f.dataPagamento ?? "",
      "Pago R$": f.pagoR ?? "",
      Status: f.status,
      "Forma Pag.": f.formaPagamento ?? "",
      Referente: f.descricao ?? "",
      Carteira: f.carteiraCnab ?? "",
      "Nosso Número": f.nossoNumero ?? "",
      Representada: f.representada ?? "",
    }));
    const now = new Date();
    const stamp = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, "0")}${String(now.getDate()).padStart(2, "0")}`;
    const headers = Object.keys(rows[0]) as (keyof (typeof rows)[0])[];
    const schema = headers.map((key) => ({
      header: key as string,
      cell: (row: (typeof rows)[0]) => row[key] != null ? String(row[key]) : "",
    }));
    await writeXlsxFile(rows, { columns: schema }).toFile(`faturas_${stamp}.xlsx`);
    toast({ title: "Exportado com sucesso", description: `${displayFaturas.length} fatura(s) exportada(s).` });
  }

  const { data: clientes, isLoading: clientesLoading } = useListClientes();

  const { data: config } = useGetConfiguracoes();
  const chavesPixConfig: ChavePix[] = useMemo(() => {
    if (!config?.chavesPixConfig) return [];
    try { return JSON.parse(config.chavesPixConfig) as ChavePix[]; } catch { return []; }
  }, [config?.chavesPixConfig]);
  const [composerFatura, setComposerFatura] = useState<Fatura | null>(null);
  const [composerTipoInicial, setComposerTipoInicial] = useState<string | undefined>(undefined);
  const [infinitepayComposerFatura, setInfinitepayComposerFatura] = useState<Fatura | null>(null);
  const [copiadoLinkId, setCopiadoLinkId] = useState<number | null>(null);

  const marcarPagoLote = useMarcarPagoLote();
  const enviarMensagem = useEnviarMensagemFatura();
  const processarCobrancas = useProcessarCobrancas();
  const createFatura = useCreateFatura();

  const form = useForm<NovaFaturaValues>({
    resolver: zodResolver(novaFaturaSchema),
    defaultValues: {
      clienteId: "",
      descricao: "",
      valor: "",
      vencimento: "",
      linkPagamento: "",
      observacao: "",
    },
  });

  const handleSearch = (e: React.ChangeEvent<HTMLInputElement>) => {
    setSearch(e.target.value);
    setTimeout(() => setDebouncedSearch(e.target.value), 500);
  };

  const handlePagarLote = () => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;
    marcarPagoLote.mutate(
      { data: { ids } },
      {
        onSuccess: (data) => {
          toast({ title: "Faturas marcadas como pagas", description: `${data.atualizados} fatura(s) atualizadas.` });
          queryClient.invalidateQueries({ queryKey: getListFaturasQueryKey() });
          setSelectedIds(new Set());
        },
        onError: () => {
          toast({ title: "Erro", description: "Não foi possível atualizar as faturas.", variant: "destructive" });
        },
      }
    );
  };

  const toggleSelect = (id: number) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const allDisplayedIds = (displayFaturas ?? []).map((f) => f.id);
  const allSelected = allDisplayedIds.length > 0 && allDisplayedIds.every((id) => selectedIds.has(id));

  const toggleSelectAll = () => {
    if (allSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(allDisplayedIds));
    }
  };

  const [excluirLote, setExcluirLote] = useState(false);
  const [loteProgress, setLoteProgress] = useState<{ label: string; total: number; done: number } | null>(null);

  async function handleEmitirLinkAgrupadoInfinitepay(ids: number[]) {
    setConfirmarLinkAgrupadoOpen(false);
    setLoteProgress({ label: "Gerando link agrupado InfinitePay", total: 1, done: 0 });
    try {
      const res = await emitirLinkAgrupado.mutateAsync({ data: { faturaIds: ids } });
      await queryClient.invalidateQueries({ queryKey: getListFaturasQueryKey() });
      setLoteProgress(null);

      const faturasItens = (displayFaturas ?? []).filter((f) => ids.includes(f.id));
      const clienteNome = res.clienteNome ?? faturasItens[0]?.clienteNome ?? "Cliente";
      const telefone = faturasItens[0]?.clienteTelefone ?? null;
      const nomeEmpresa = config?.nomeEmpresa ?? "Minha Empresa";
      const faturasAgrupadas: FaturaAgrupada[] = faturasItens.map((f) => ({
        descricao: f.descricao ?? f.numeroPedido ?? `#${f.id}`,
        valor: f.valor,
        vencimento: f.vencimento,
        numeroPedido: f.numeroPedido,
        parcelaAtual: f.parcelaAtual,
        parcelaTotal: f.parcelaTotal,
        diasAtraso: f.diasAtraso ?? undefined,
      }));
      const templatePersonalizado = config?.templateCobrancaAgrupada;
      const mensagem = templatePersonalizado
        ? resolverTemplateAgrupado(templatePersonalizado, clienteNome, faturasAgrupadas, res.link, nomeEmpresa)
        : gerarMensagemCobrancaAgrupada(clienteNome, faturasAgrupadas, res.link, nomeEmpresa);

      navigator.clipboard.writeText(res.link).catch(() => {});
      setLinkAgrupadoDialog({ link: res.link, clienteNome, total: res.total, telefone, mensagem });
    } catch (err: unknown) {
      setLoteProgress(null);
      const msg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error
        ?? (err instanceof Error ? err.message : "Erro ao gerar link agrupado");
      toast({ title: "Erro ao gerar link agrupado InfinitePay", description: msg, variant: "destructive" });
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
    const selectedFaturas = (displayFaturas ?? []).filter((f) => selectedIds.has(f.id) && f.pedidookPedidoId);
    if (selectedFaturas.length === 0) {
      toast({ title: "Nenhuma fatura vinculada ao PedidoOk na seleção.", variant: "destructive" }); return;
    }
    setLoteProgress({ label: "Sincronizando com PedidoOk", total: selectedFaturas.length, done: 0 });
    let ok = 0;
    for (const f of selectedFaturas) {
      try { await sincronizarFatura.mutateAsync({ id: f.id }); ok++; } catch { /* ignora */ }
      setLoteProgress((p) => p ? { ...p, done: p.done + 1 } : null);
    }
    await queryClient.refetchQueries({ queryKey: getListFaturasQueryKey(), type: "active" });
    setLoteProgress(null);
    toast({ title: "Sincronização concluída", description: `${ok} de ${selectedFaturas.length} sincronizadas.` });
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

  const handleEnviarWhatsApp = (id: number) => {
    enviarMensagem.mutate({ faturaId: id }, {
      onSuccess: () => {
        toast({ title: "Mensagem enviada", description: "A mensagem do WhatsApp foi encaminhada com sucesso." });
      },
      onError: () => {
        toast({ title: "Erro", description: "Falha ao enviar mensagem.", variant: "destructive" });
      }
    });
  };

  const handleProcessar = () => {
    processarCobrancas.mutate(undefined, {
      onSuccess: (data) => {
        toast({ 
          title: "Cobranças processadas", 
          description: `Foram processadas ${data.total} faturas. ${data.enviados} mensagens enviadas.` 
        });
        setProcessDialogOpen(false);
      },
      onError: () => {
        toast({ title: "Erro", description: "Falha ao processar cobranças em lote.", variant: "destructive" });
        setProcessDialogOpen(false);
      }
    });
  };

  const onSubmitNova = (values: NovaFaturaValues) => {
    if (submittingNovaRef.current) return;
    submittingNovaRef.current = true;
    createFatura.mutate(
      {
        data: {
          clienteId: parseInt(values.clienteId),
          descricao: values.descricao || undefined,
          valor: parseFloat(values.valor.replace(",", ".")),
          vencimento: values.vencimento,
          linkPagamento: values.linkPagamento || undefined,
          observacao: values.observacao || undefined,
        },
      },
      {
        onSuccess: () => {
          toast({ title: "Fatura criada", description: "A nova fatura foi registrada com sucesso." });
          queryClient.invalidateQueries({ queryKey: getListFaturasQueryKey() });
          setNovaFaturaOpen(false);
          form.reset();
        },
        onError: () => {
          toast({ title: "Erro", description: "Não foi possível criar a fatura.", variant: "destructive" });
        },
        onSettled: () => {
          submittingNovaRef.current = false;
        },
      }
    );
  };

  const openNovaFatura = () => {
    form.reset({
      clienteId: "",
      descricao: "",
      valor: "",
      vencimento: new Date().toISOString().split("T")[0],
      linkPagamento: "",
      observacao: "",
    });
    setNovaFaturaOpen(true);
  };

  const totalTableWidth = 32 + 28 + visibleLayout.reduce((s, c) => s + c.width, 0) + 140 + 160;

  return (
    <DndContext sensors={sensors} collisionDetection={closestCenter} onDragStart={handleDragStart} onDragEnd={handleDragEnd}>
      <DragOverlay dropAnimation={null}>
        {activeColId ? (
          <ColHeaderOverlay
            label={COL_DEFS[activeColId]?.label ?? ""}
            width={visibleLayout.find((c) => c.id === activeColId)?.width ?? 100}
          />
        ) : null}
      </DragOverlay>
    <div className="flex-1 min-h-0 flex flex-col gap-3 animate-in fade-in duration-500">
      <div className="flex flex-col sm:flex-row gap-4 justify-between items-start sm:items-center">
        <div>
          <h2 className="text-3xl font-bold tracking-tight">Faturas</h2>
          <p className="text-muted-foreground">Gerencie cobranças e pagamentos.</p>
        </div>
        <div className="flex gap-2">
          <Button
            variant="outline"
            onClick={handleExportExcel}
            disabled={!displayFaturas || displayFaturas.length === 0}
            data-testid="button-exportar-excel"
            title="Exportar lista atual para Excel"
          >
            <Download className="mr-2 h-4 w-4" /> Exportar Excel
          </Button>
          <Button 
            variant="outline"
            onClick={openNovaFatura}
            data-testid="button-nova-fatura"
          >
            <Plus className="mr-2 h-4 w-4" /> Nova Fatura
          </Button>
          <Button 
            onClick={() => setProcessDialogOpen(true)}
            data-testid="button-processar-cobrancas"
          >
            <Send className="mr-2 h-4 w-4" /> Processar Cobranças
          </Button>
        </div>
      </div>

      <Card className="overflow-hidden flex-1 flex flex-col min-h-0">
        <CardHeader className="py-2 flex-shrink-0">
          <div className="flex flex-wrap items-center gap-2">
            {/* Tabs */}
            <Tabs value={status} onValueChange={(v) => setStatus(v as TabStatus)}>
              <TabsList className="h-8">
                <TabsTrigger value={ListFaturasStatus.todos} data-testid="tab-todos" className="text-xs px-3 h-7">Todas</TabsTrigger>
                <TabsTrigger value={EM_ABERTO_TAB} data-testid="tab-em-aberto" className="text-xs px-3 h-7">Em Aberto</TabsTrigger>
                <TabsTrigger value={A_VENCER_TAB} data-testid="tab-a-vencer" className="text-xs px-3 h-7">A Vencer</TabsTrigger>
                <TabsTrigger value={ListFaturasStatus.atrasado} data-testid="tab-atrasadas" className="text-xs px-3 h-7">Atrasadas</TabsTrigger>
                <TabsTrigger value={ListFaturasStatus.pago} data-testid="tab-pagas" className="text-xs px-3 h-7">Pagas</TabsTrigger>
              </TabsList>
            </Tabs>

            {/* Divider */}
            <div className="h-6 w-px bg-border shrink-0" />

            {/* Date range */}
            <div className="flex items-center gap-1 text-xs text-muted-foreground shrink-0">
              <CalendarRange className="h-3.5 w-3.5" />
              <span>Vencimento:</span>
            </div>
            <div className="flex items-center gap-1">
              <DatePickerButton
                value={dataInicio}
                onChange={setDataInicio}
                placeholder="Data início"
                data-testid="input-data-inicio"
              />
              <span className="text-muted-foreground text-xs">até</span>
              <DatePickerButton
                value={dataFim}
                onChange={setDataFim}
                placeholder="Data fim"
                data-testid="input-data-fim"
              />
              {hasDateFilter && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={clearDateFilter}
                  className="h-7 px-1.5 text-muted-foreground hover:text-foreground"
                  data-testid="button-limpar-filtro-data"
                  title="Limpar filtro de data"
                >
                  <X className="h-3 w-3" />
                </Button>
              )}
            </div>

            {/* Presets */}
            <div className="flex gap-1">
              {presets.map((p) => (
                <Button key={p.label} variant="outline" size="sm" onClick={p.apply} className="h-6 px-2 text-xs">
                  {p.label}
                </Button>
              ))}
            </div>

            {hasDateFilter && (
              <Badge variant="secondary" className="text-xs shrink-0 bg-primary/10 text-primary border-primary/20">
                Filtro ativo
              </Badge>
            )}

            {/* Search — pushed to the right */}
            <div className="relative ml-auto w-52">
              <Search className="absolute left-2 top-1.5 h-3.5 w-3.5 text-muted-foreground" />
              <Input
                type="search"
                placeholder="Buscar faturas..."
                className="pl-7 h-8 text-xs"
                value={search}
                onChange={handleSearch}
                data-testid="input-search-faturas"
              />
            </div>

            {/* Layout controls */}
            <div className="flex items-center gap-1 border-l pl-2">
              {/* Column selector */}
              <Popover>
                <PopoverTrigger asChild>
                  <Button
                    size="sm"
                    variant="default"
                    className="h-7 w-7 p-0 rounded-full shadow-md"
                    title="Escolher colunas visíveis"
                  >
                    <Plus className="h-4 w-4" />
                  </Button>
                </PopoverTrigger>
                <PopoverContent align="end" className="w-56 p-2">
                  <p className="text-xs font-semibold text-muted-foreground mb-2 px-1">Colunas visíveis</p>
                  <div className="flex flex-col gap-0.5 max-h-[70vh] overflow-y-auto pr-1">
                    {(() => {
                      const visible = layout.filter((c) => c.visible);
                      const hidden = layout.filter((c) => !c.visible);
                      return (
                        <>
                          {visible.map((col) => (
                            <label
                              key={col.id}
                              className="flex items-center gap-2 px-2 py-1.5 rounded hover:bg-muted cursor-pointer select-none"
                            >
                              <Checkbox
                                checked={true}
                                onCheckedChange={() => toggleColVisibility(col.id)}
                                className="h-3.5 w-3.5"
                              />
                              <span className="text-xs">{COL_DEFS[col.id].label}</span>
                            </label>
                          ))}
                          {hidden.length > 0 && (
                            <>
                              <div className="border-t my-1.5" />
                              <p className="text-[10px] font-semibold text-muted-foreground px-2 pb-0.5 uppercase tracking-wide">Disponíveis</p>
                              {hidden.map((col) => (
                                <label
                                  key={col.id}
                                  className="flex items-center gap-2 px-2 py-1.5 rounded hover:bg-muted cursor-pointer select-none"
                                >
                                  <Checkbox
                                    checked={false}
                                    onCheckedChange={() => toggleColVisibility(col.id)}
                                    className="h-3.5 w-3.5"
                                  />
                                  <span className="text-xs text-muted-foreground">{COL_DEFS[col.id].label}</span>
                                </label>
                              ))}
                            </>
                          )}
                        </>
                      );
                    })()}
                  </div>
                </PopoverContent>
              </Popover>

              {isDirty && (
                <>
                  <span className="text-xs text-muted-foreground hidden sm:inline">Layout modificado</span>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={saveLayout}
                    className="h-7 text-xs gap-1 text-emerald-700 border-emerald-300 hover:bg-emerald-50 dark:text-emerald-400 dark:border-emerald-800 dark:hover:bg-emerald-950"
                    title="Salvar layout atual das colunas"
                  >
                    <Save className="h-3 w-3" /> Salvar
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={resetLayout}
                    className="h-7 text-xs gap-1 text-muted-foreground"
                    title="Restaurar colunas para o padrão"
                  >
                    <RotateCcw className="h-3 w-3" /> Resetar
                  </Button>
                </>
              )}
              {!isDirty && (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={resetLayout}
                  className="h-7 w-7 p-0 text-muted-foreground"
                  title="Restaurar colunas para o padrão"
                >
                  <Columns3 className="h-3.5 w-3.5" />
                </Button>
              )}
            </div>
          </div>
        </CardHeader>

        {/* Summary totals bar */}
        {!isLoading && displayFaturas && (
          <div className="px-4 py-2.5 border-t bg-muted/40 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
            <span className="font-semibold text-foreground">{filteredFaturas.length} cobranças encontradas</span>
            <span className="text-muted-foreground">|</span>
            <span>A vencer <span className="font-semibold text-amber-600 dark:text-amber-400">{formatCurrency(totals.pendente)}</span></span>
            <span className="text-muted-foreground">|</span>
            <span>Vencido <span className="font-semibold text-destructive">{formatCurrency(totals.atrasado)}</span></span>
            <span className="text-muted-foreground">|</span>
            <span>Em aberto <span className="font-semibold text-orange-600 dark:text-orange-400">{formatCurrency(totals.pendente + totals.atrasado)}</span></span>
            <span className="text-muted-foreground">|</span>
            <span>Pago <span className="font-semibold text-emerald-600 dark:text-emerald-400">{formatCurrency(totals.pago)}</span></span>
            <span className="text-muted-foreground">|</span>
            <span>Total <span className="font-semibold">{formatCurrency(totals.total)}</span></span>

            {/* Filtros rápidos de coluna — próximos ao Total */}
            <div className="ml-auto flex items-center gap-1.5">
              <Input
                placeholder="Filtrar cliente…"
                value={colFilters.cliente}
                onChange={(e) => setColFilters((p) => ({ ...p, cliente: e.target.value }))}
                className="h-6 text-xs px-2 w-64 border-muted"
              />
              <Input
                placeholder="Pedido…"
                value={colFilters.pedido}
                onChange={(e) => setColFilters((p) => ({ ...p, pedido: e.target.value }))}
                className="h-6 text-xs px-2 w-52 border-muted"
              />
              <Input
                placeholder="Referente…"
                value={colFilters.referente}
                onChange={(e) => setColFilters((p) => ({ ...p, referente: e.target.value }))}
                className="h-6 text-xs px-2 w-64 border-muted"
              />
              {(colFilters.cliente || colFilters.pedido || colFilters.referente) && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setColFilters({ cliente: "", pedido: "", referente: "" })}
                  className="h-6 w-6 p-0 text-muted-foreground hover:text-foreground"
                  title="Limpar filtros de coluna"
                >
                  <X className="h-3 w-3" />
                </Button>
              )}
            </div>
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
          <div className="px-6 py-2.5 bg-primary/5 border-t flex items-center gap-2 flex-wrap">
            <span className="text-sm font-medium text-primary mr-1">
              {selectedIds.size} fatura{selectedIds.size > 1 ? "s" : ""} selecionada{selectedIds.size > 1 ? "s" : ""}
            </span>
            <Button size="sm" onClick={handlePagarLote} disabled={marcarPagoLote.isPending} className="h-8" data-testid="button-pagar-lote">
              <CheckCheck className="h-3.5 w-3.5 mr-1.5" />
              {marcarPagoLote.isPending ? "Processando..." : "Marcar Pago"}
            </Button>
            {infinitepayStatus?.configurado && (
              <Button size="sm" variant="outline" onClick={() => setConfirmarLinkAgrupadoOpen(true)} className="h-8 gap-1.5">
                <Layers className="h-3.5 w-3.5" /> InfinitePay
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
        )}

        <CardContent className="p-0 flex-1 flex flex-col min-h-0">
          <TableScrollWrapper className="flex-1 min-h-0 outline-none" tabIndex={0} onKeyDown={handleTableKeyDown}>
            <Table
              className="text-xs border-separate border-spacing-0"
              style={{ width: totalTableWidth, minWidth: totalTableWidth, tableLayout: "fixed" }}
            >
              <colgroup>
                <col style={{ width: 32 }} />
                <col style={{ width: 28 }} />
                {visibleLayout.map((col) => (
                  <col key={col.id} style={{ width: col.width }} />
                ))}
                <col style={{ width: 140 }} />
                <col style={{ width: 160 }} />
              </colgroup>

                <TableHeader>
                  {/* Column names row */}
                  <TableRow className="hover:bg-muted/90">
                    <TableHead className="sticky top-0 z-20 bg-muted/90 w-8 px-2 shrink-0 border-b border-border">
                      <Checkbox
                        checked={allSelected}
                        onCheckedChange={toggleSelectAll}
                        aria-label="Selecionar todas"
                        data-testid="checkbox-select-all"
                      />
                    </TableHead>
                    <TableHead className="sticky top-0 z-20 bg-muted/90 w-7 px-1 shrink-0 border-b border-border" />
                    <SortableContext items={visibleLayout.map((c) => c.id)} strategy={horizontalListSortingStrategy}>
                      {visibleLayout.map((col) => (
                        <SortableColHeader key={col.id} id={col.id} width={col.width} onResize={resizeCol}>
                          {COL_DEFS[col.id].label}
                        </SortableColHeader>
                      ))}
                    </SortableContext>
                    <TableHead className="sticky top-0 z-20 bg-muted/90 px-3 text-xs font-semibold border-b border-border whitespace-nowrap" style={{ width: 130, minWidth: 130 }}>Última Ação</TableHead>
                    <TableHead className="sticky top-0 z-20 bg-muted/90 px-2 text-right text-xs font-semibold border-b border-border border-l" style={{ minWidth: 130 }}>Ações</TableHead>
                  </TableRow>

                </TableHeader>

              <TableBody>
                {isLoading ? (
                  Array.from({ length: 5 }).map((_, i) => (
                    <TableRow key={i}>
                      {Array.from({ length: 3 + visibleLayout.length }).map((_, j) => (
                        <TableCell key={j} className="px-2 py-1.5"><Skeleton className="h-3 w-full" /></TableCell>
                      ))}
                    </TableRow>
                  ))
                ) : pagedFaturas.length > 0 ? (
                  pagedFaturas.map((fatura, rowIdx) => {
                    const isSelected = selectedIds.has(fatura.id);
                    const isPago = fatura.status === "pago";
                    const isAtrasado = fatura.status === "atrasado";
                    const rowKeyboardProps = getRowPropsFatura(rowIdx);
                    return (
                      <TableRow
                        key={fatura.id}
                        {...rowKeyboardProps}
                        className={cn(
                          "h-9 cursor-pointer",
                          isSelected && "bg-primary/8",
                          isAtrasado && !isSelected && "bg-destructive/3",
                          previewFatura?.id === fatura.id && "ring-1 ring-inset ring-primary/40"
                        )}
                        onClick={(e) => {
                          rowKeyboardProps.onClick();
                          if ((e.target as HTMLElement).closest('button, input, a, [role="checkbox"], [data-radix-popper-content-wrapper]')) return;
                          if (clickTimerRef.current) {
                            clearTimeout(clickTimerRef.current);
                            clickTimerRef.current = null;
                          }
                        }}
                        onDoubleClick={(e) => {
                          if ((e.target as HTMLElement).closest('button, input, a, [role="checkbox"]')) return;
                          if (clickTimerRef.current) {
                            clearTimeout(clickTimerRef.current);
                            clickTimerRef.current = null;
                          }
                          setPreviewFatura(fatura);
                        }}
                      >
                        {/* Checkbox — fixed */}
                        <TableCell className="px-2 py-1">
                          <Checkbox
                            checked={isSelected}
                            onCheckedChange={() => toggleSelect(fatura.id)}
                            aria-label={`Selecionar fatura ${fatura.id}`}
                            data-testid={`checkbox-fatura-${fatura.id}`}
                            className={isPago ? "opacity-60" : ""}
                          />
                        </TableCell>

                        {/* Três pontinhos — logo após checkbox */}
                        <TableCell className="px-1 py-1 w-7">
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button
                                variant="ghost"
                                size="sm"
                                className="h-7 w-7 p-0 text-muted-foreground hover:text-foreground"
                                data-testid={`button-acoes-${fatura.id}`}
                                title="Mais ações"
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
                                onClick={() => {
                                  const isNoSelection = selectedIds.size === 0;
                                  const isMultiSelected = selectedIds.size > 1 && selectedIds.has(fatura.id);
                                  if (isMultiSelected || isNoSelection) {
                                    const ids = isMultiSelected ? Array.from(selectedIds) : [fatura.id];
                                    if (ids.length > 1) {
                                      handleEmitirLinkAgrupadoInfinitepay(ids);
                                    } else {
                                      handleEmitirLinkInfinitepay(fatura);
                                    }
                                  } else {
                                    handleEmitirLinkInfinitepay(fatura);
                                  }
                                }}
                                disabled={!infinitepayStatus?.configurado || fatura.status === "pago" || emitirLinkInfinitepay.isPending || emitirLinkAgrupado.isPending}
                              >
                                <Receipt className="h-3.5 w-3.5 mr-2" />
                                {selectedIds.size > 1 && selectedIds.has(fatura.id)
                                  ? `Gerar link agrupado (${selectedIds.size} faturas)`
                                  : fatura.infinitepayLink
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
                                onClick={() => {
                                  setPixFatura(fatura);
                                  setPixBrCode(null);
                                  setPixCopiado(false);
                                  setPixLinkPublico(isUrlHttpSegura(fatura.pixColaLink) ? fatura.pixColaLink : null);
                                  setPixChaveIdx(0);
                                }}
                                disabled={fatura.status === "pago"}
                              >
                                <QrCode className="h-3.5 w-3.5 mr-2" />
                                Gerar PIX Copia e Cola
                              </DropdownMenuItem>

                              <DropdownMenuSeparator />

                              <DropdownMenuItem
                                onClick={() => handleEmitirBoleto(fatura)}
                                disabled={!coraStatus?.configurado || !!fatura.coraInvoiceId || fatura.status === "pago" || emitirBoleto.isPending}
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

                              <DropdownMenuItem
                                onClick={() => { setSearch(fatura.clienteNome ?? ""); setStatus(ListFaturasStatus.todos); }}
                              >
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
                                    <RefreshCw className={`h-3.5 w-3.5 mr-2 ${syncingFaturaId === fatura.id ? "animate-spin" : ""}`} />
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

                        {/* Dynamic columns */}
                        {visibleLayout.map((col) => (
                          <TableCell key={col.id} className="px-2 py-1 overflow-hidden">
                            {COL_DEFS[col.id].renderContent(fatura)}
                          </TableCell>
                        ))}

                        {/* Última Ação — fixed */}
                        <TableCell className="px-3 py-1.5 text-xs text-muted-foreground whitespace-nowrap" style={{ width: 130, minWidth: 130 }}>
                          {fatura.ultimaAcaoEm ? (() => {
                            const dt = new Date(fatura.ultimaAcaoEm);
                            const dia = dt.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
                            const hora = dt.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
                            const ACAO_LABELS: Record<string, string> = {
                              condicao_pagamento: "Cond. Pagamento",
                              aviso_vencimento: "Aviso Vencimento",
                              preventiva: "Preventiva",
                              dia_vencimento: "Dia Vencimento",
                              atraso_curto: "Atraso Curto",
                              negociacao: "Negociação",
                              formal: "Formal",
                              pix: "Boleto/CNAB",
                              agrupada: "Agrupada",
                            };
                            const label = ACAO_LABELS[fatura.ultimaAcaoTipo ?? ""] ?? (fatura.ultimaAcaoTipo ?? "Mensagem").replace(/_/g, " ");
                            return (
                              <div className="flex flex-col gap-1.5">
                                <span className="capitalize font-semibold text-xs text-foreground/75 leading-none">{label}</span>
                                <span className="text-[11px] text-muted-foreground leading-none tabular-nums">{dia} · {hora}</span>
                              </div>
                            );
                          })() : <span className="opacity-30 select-none">—</span>}
                        </TableCell>

                        {/* Ações — fixed */}
                        <TableCell className="px-2 py-1 text-right border-l border-border/40">
                          <div className="flex justify-end items-center gap-1">
                            {(isUrlHttpSegura(fatura.pixColaLink) || fatura.infinitepayLink || fatura.coraBoletoUrl || fatura.linkPagamento) && (
                              <Button
                                variant="ghost"
                                size="sm"
                                title={copiadoLinkId === fatura.id ? "Copiado!" : "Copiar link de pagamento"}
                                className={cn(
                                  "h-7 w-7 p-0",
                                  copiadoLinkId === fatura.id
                                    ? "text-green-600"
                                    : "text-muted-foreground hover:text-foreground"
                                )}
                                onClick={() => {
                                  const link = (isUrlHttpSegura(fatura.pixColaLink) ? fatura.pixColaLink : undefined) ?? fatura.linkPagamento ?? fatura.infinitepayLink ?? fatura.coraBoletoUrl;
                                  if (link) {
                                    navigator.clipboard.writeText(link);
                                    setCopiadoLinkId(fatura.id);
                                    setTimeout(() => setCopiadoLinkId(null), 2000);
                                  }
                                }}
                              >
                                {copiadoLinkId === fatura.id
                                  ? <CheckCheck className="h-3.5 w-3.5" />
                                  : <Copy className="h-3.5 w-3.5" />}
                              </Button>
                            )}
                            {!isPago && (
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => setComposerFatura(fatura)}
                                data-testid={`button-mensagem-${fatura.id}`}
                                title={fatura.ultimaAcaoEm ? "Reenviar mensagem (já enviada antes)" : "Compor e enviar mensagem WhatsApp"}
                                className={cn(
                                  "h-7 px-2 gap-1 text-xs",
                                  fatura.ultimaAcaoEm
                                    ? "text-blue-700 hover:text-blue-800 hover:bg-blue-50"
                                    : "text-green-700 hover:text-green-800 hover:bg-green-50"
                                )}
                              >
                                {fatura.ultimaAcaoEm
                                  ? <RotateCcw className="h-3.5 w-3.5" />
                                  : <MessageCircle className="h-3.5 w-3.5" />}
                                {fatura.ultimaAcaoEm ? "Reenviar" : "Mensagem"}
                              </Button>
                            )}
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })
                ) : (
                  <TableRow>
                    <TableCell colSpan={4 + visibleLayout.length} className="h-24 text-center text-sm text-muted-foreground">
                      <div className="flex flex-col items-center justify-center gap-2">
                        <AlertTriangle className="h-7 w-7 opacity-20" />
                        <p>Nenhuma fatura encontrada.</p>
                      </div>
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </TableScrollWrapper>

          {/* Pagination bar */}
          <div className="flex items-center justify-between px-3 border-t text-[11px] text-muted-foreground bg-muted/30 h-6">
            <span>
              {filteredFaturas.length === 0
                ? "Nenhuma cobrança"
                : `${safePage * PAGE_SIZE + 1}–${Math.min((safePage + 1) * PAGE_SIZE, filteredFaturas.length)} de ${filteredFaturas.length}`}
            </span>
            <div className="flex items-center gap-0.5">
              <Button
                variant="ghost"
                size="sm"
                className="h-5 w-5 p-0"
                onClick={() => setPage(p => Math.max(0, p - 1))}
                disabled={safePage === 0}
              >
                <ChevronLeft className="h-3 w-3" />
              </Button>
              <span className="px-1 tabular-nums">
                {safePage + 1} / {totalPages}
              </span>
              <Button
                variant="ghost"
                size="sm"
                className="h-5 w-5 p-0"
                onClick={() => setPage(p => Math.min(totalPages - 1, p + 1))}
                disabled={safePage >= totalPages - 1}
              >
                <ChevronRight className="h-3 w-3" />
              </Button>
            </div>
          </div>

        </CardContent>
      </Card>

      {/* Nova Fatura Dialog */}
      <Dialog open={novaFaturaOpen} onOpenChange={setNovaFaturaOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <FileText className="h-5 w-5 text-primary" />
              Nova Fatura
            </DialogTitle>
          </DialogHeader>
          <Form {...form}>
            <form onSubmit={form.handleSubmit(onSubmitNova)} className="space-y-4">

              <FormField
                control={form.control}
                name="clienteId"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Cliente <span className="text-destructive">*</span></FormLabel>
                    <Select onValueChange={field.onChange} value={field.value}>
                      <FormControl>
                        <SelectTrigger data-testid="select-fatura-cliente">
                          <SelectValue placeholder={clientesLoading ? "Carregando..." : "Selecione um cliente"} />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        {clientes?.map((c) => (
                          <SelectItem key={c.id} value={String(c.id)}>
                            <div className="flex flex-col">
                              <span>{c.nome}</span>
                              <span className="text-xs text-muted-foreground">{c.telefone}</span>
                            </div>
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="descricao"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Descrição</FormLabel>
                    <FormControl>
                      <Input placeholder="Ex: Fornecimento mensal — Maio" {...field} data-testid="input-fatura-descricao" />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <div className="grid grid-cols-2 gap-4">
                <FormField
                  control={form.control}
                  name="valor"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Valor (R$) <span className="text-destructive">*</span></FormLabel>
                      <FormControl>
                        <Input
                          placeholder="0,00"
                          {...field}
                          data-testid="input-fatura-valor"
                          onBlur={(e) => {
                            const v = parseFloat(e.target.value.replace(",", "."));
                            if (!isNaN(v)) field.onChange(v.toFixed(2).replace(".", ","));
                          }}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="vencimento"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Vencimento <span className="text-destructive">*</span></FormLabel>
                      <FormControl>
                        <Input type="date" {...field} data-testid="input-fatura-vencimento" />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>

              <FormField
                control={form.control}
                name="linkPagamento"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Link de Pagamento</FormLabel>
                    <FormControl>
                      <Input placeholder="https://..." {...field} data-testid="input-fatura-link" />
                    </FormControl>
                    <FormDescription>Opcional — será enviado nas mensagens de cobrança.</FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="observacao"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Observação</FormLabel>
                    <FormControl>
                      <Textarea
                        placeholder="Informações adicionais..."
                        rows={2}
                        {...field}
                        data-testid="input-fatura-observacao"
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <DialogFooter className="pt-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setNovaFaturaOpen(false)}
                >
                  Cancelar
                </Button>
                <Button
                  type="submit"
                  disabled={createFatura.isPending}
                  data-testid="button-salvar-fatura"
                >
                  {createFatura.isPending ? "Salvando..." : "Criar Fatura"}
                </Button>
              </DialogFooter>
            </form>
          </Form>
        </DialogContent>
      </Dialog>

      {/* Editar Fatura Dialog */}
      <FaturaEditDialog
        fatura={editFatura}
        open={!!editFatura}
        onOpenChange={(o) => { if (!o) setEditFatura(null); }}
      />

      {/* Composer de mensagem WhatsApp */}
      {composerFatura && (
        <FaturaComposerDialog
          open={true}
          onOpenChange={(open) => { if (!open) { setComposerFatura(null); setComposerTipoInicial(undefined); } }}
          fatura={composerFatura}
          nomeEmpresa={config?.nomeEmpresa}
          tipoInicial={composerTipoInicial as any}
          onProximaFatura={(proxima, tipo) => {
            setComposerFatura(proxima);
            setComposerTipoInicial(tipo as any);
          }}
        />
      )}

      {/* Composer de mensagem WhatsApp após gerar link InfinitePay */}
      {infinitepayComposerFatura && (
        <FaturaComposerDialog
          open={true}
          onOpenChange={(open) => { if (!open) setInfinitepayComposerFatura(null); }}
          fatura={infinitepayComposerFatura}
          nomeEmpresa={config?.nomeEmpresa}
          appendLink={true}
        />
      )}

      {/* Confirmação antes de gerar link individual InfinitePay */}
      {confirmarLinkInfinitepayFatura && (() => {
        const det = detalharValorParaLink(confirmarLinkInfinitepayFatura);
        const fatura = confirmarLinkInfinitepayFatura;
        return (
          <AlertDialog open onOpenChange={(open) => { if (!open) setConfirmarLinkInfinitepayFatura(null); }}>
            <AlertDialogContent className="max-w-sm">
              <AlertDialogHeader>
                <AlertDialogTitle className="flex items-center gap-2">
                  <Receipt className="h-5 w-5 text-violet-600" />
                  Gerar link InfinitePay
                </AlertDialogTitle>
                <AlertDialogDescription asChild>
                  <div className="space-y-3 text-sm">
                    <p className="text-muted-foreground">
                      Fatura de <strong className="text-foreground">{fatura.clienteNome ?? "—"}</strong>
                      {fatura.descricao ? <> — {fatura.descricao}</> : null}
                    </p>

                    {det.estaVencida && (
                      <div className="flex items-center gap-1.5 text-orange-600 dark:text-orange-400 font-medium">
                        <CalendarClock className="h-4 w-4 shrink-0" />
                        {det.diasAtraso} {det.diasAtraso === 1 ? "dia" : "dias"} de atraso
                      </div>
                    )}

                    <div className="rounded-lg border bg-muted/40 px-3 py-2.5 space-y-1.5 text-xs">
                      <div className="flex justify-between">
                        <span className="text-muted-foreground">Valor original</span>
                        <span>{formatCurrency(det.base)}</span>
                      </div>
                      {det.desconto > 0 && (
                        <div className="flex justify-between text-green-700 dark:text-green-400">
                          <span>Desconto</span>
                          <span>− {formatCurrency(det.desconto)}</span>
                        </div>
                      )}
                      {det.abatimento > 0 && (
                        <div className="flex justify-between text-green-700 dark:text-green-400">
                          <span>Abatimento</span>
                          <span>− {formatCurrency(det.abatimento)}</span>
                        </div>
                      )}
                      {det.multa > 0 && (
                        <div className="flex justify-between text-red-600 dark:text-red-400">
                          <span>
                            Multa{det.multaFonte === "percentual" ? ` (${Number(det.multaPercent).toFixed(2)}%)` : ""}
                          </span>
                          <span>+ {formatCurrency(det.multa)}</span>
                        </div>
                      )}
                      {det.juros > 0 && (
                        <div className="flex justify-between text-red-600 dark:text-red-400">
                          <span>
                            Juros{det.jurosFonte === "percentual" ? ` (${Number(det.jurosMensalPercent).toFixed(4)}% a.m.)` : ""}
                          </span>
                          <span>+ {formatCurrency(det.juros)}</span>
                        </div>
                      )}
                      {det.acrescimo > 0 && (
                        <div className="flex justify-between text-red-600 dark:text-red-400">
                          <span>Acréscimo</span>
                          <span>+ {formatCurrency(det.acrescimo)}</span>
                        </div>
                      )}
                      <div className="flex justify-between font-semibold border-t pt-1.5 mt-1 text-sm">
                        <span>Valor a Cobrar</span>
                        <span>{formatCurrency(det.efetivo)}</span>
                      </div>
                    </div>
                  </div>
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancelar</AlertDialogCancel>
                <AlertDialogAction onClick={() => handleConfirmarEmissaoLink(fatura)}>
                  Gerar link
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        );
      })()}

      {/* Confirmação antes de gerar link agrupado InfinitePay */}
      <AlertDialog open={confirmarLinkAgrupadoOpen} onOpenChange={setConfirmarLinkAgrupadoOpen}>
        <AlertDialogContent className="max-w-md">
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2">
              <Layers className="h-5 w-5 text-violet-600" />
              Gerar link agrupado InfinitePay?
            </AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-3 text-sm">
                <p className="text-muted-foreground">
                  Será gerado <strong className="text-foreground">1 link de pagamento único</strong> para as{" "}
                  <strong className="text-foreground">{selectedIds.size} fatura{selectedIds.size > 1 ? "s" : ""}</strong> selecionadas.
                </p>
                {(() => {
                  const faturasSel = (displayFaturas ?? []).filter((f) => selectedIds.has(f.id));
                  const detalhes = faturasSel.map((f) => ({ f, det: detalharValorParaLink(f) }));
                  const totalEfetivo = detalhes.reduce((s, { det }) => s + det.efetivo, 0);
                  const algumAtrasado = detalhes.some(({ det }) => det.estaVencida);
                  return (
                    <div className="space-y-2">
                      {algumAtrasado && (
                        <div className="flex items-center gap-1.5 text-orange-600 dark:text-orange-400 text-xs font-medium">
                          <CalendarClock className="h-3.5 w-3.5 shrink-0" />
                          Há faturas em atraso — multa e juros incluídos automaticamente.
                        </div>
                      )}
                      <div className="rounded-lg border bg-muted/40 px-3 py-2 space-y-1.5 text-xs max-h-52 overflow-y-auto">
                        {detalhes.map(({ f, det }) => (
                          <div key={f.id} className="flex justify-between gap-2">
                            <span className="text-muted-foreground truncate">
                              {f.descricao ?? f.numeroPedido ?? `#${f.id}`}
                              {det.estaVencida && (
                                <span className="ml-1 text-orange-500">({det.diasAtraso}d atraso)</span>
                              )}
                            </span>
                            <span className="shrink-0 font-medium">{formatCurrency(det.efetivo)}</span>
                          </div>
                        ))}
                        <div className="flex justify-between font-semibold border-t pt-1.5 mt-1 text-sm">
                          <span>Total</span>
                          <span>{formatCurrency(totalEfetivo)}</span>
                        </div>
                      </div>
                    </div>
                  );
                })()}
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={() => handleEmitirLinkAgrupadoInfinitepay(Array.from(selectedIds))}>
              Confirmar
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Resultado do link agrupado InfinitePay */}
      {linkAgrupadoDialog && (
        <Dialog open onOpenChange={(open) => { if (!open) { setLinkAgrupadoDialog(null); setLinkAgrupadoCopiado(false); setMensagemAgrupadaCopiada(false); } }}>
          <DialogContent className="max-w-lg">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <Layers className="h-5 w-5 text-violet-600" />
                Link Agrupado InfinitePay
              </DialogTitle>
              <DialogDescription>
                Link único gerado para <strong>{linkAgrupadoDialog.clienteNome}</strong> — total{" "}
                {formatCurrency(linkAgrupadoDialog.total)}. Link copiado automaticamente.
              </DialogDescription>
            </DialogHeader>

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

            <div className="space-y-1">
              <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Mensagem WhatsApp</p>
              <Textarea
                readOnly
                value={linkAgrupadoDialog.mensagem}
                rows={8}
                className="font-mono text-xs resize-none bg-muted/40"
              />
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
                <Button className="gap-2 bg-green-600 hover:bg-green-700" asChild>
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

      {/* Processar Cobranças Dialog */}
      <AlertDialog open={processDialogOpen} onOpenChange={setProcessDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Processar cobranças pendentes?</AlertDialogTitle>
            <AlertDialogDescription>
              Isso enviará mensagens de WhatsApp para todas as faturas pendentes e atrasadas de acordo com as regras configuradas. Esta ação não pode ser desfeita.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel data-testid="button-cancelar-processar">Cancelar</AlertDialogCancel>
            <AlertDialogAction 
              onClick={handleProcessar}
              disabled={processarCobrancas.isPending}
              data-testid="button-confirmar-processar"
            >
              {processarCobrancas.isPending ? "Processando..." : "Sim, processar"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Painel de visualização rápida da fatura */}
      <FaturaPreviewSheet
        fatura={previewFatura}
        onClose={() => setPreviewFatura(null)}
      />

      {/* Confirmação de exclusão em lote — com senha */}
      <ConfirmarSenhaDialog
        open={excluirLote}
        onOpenChange={(open) => { if (!open) setExcluirLote(false); }}
        title={`Excluir ${selectedIds.size} fatura${selectedIds.size > 1 ? "s" : ""}?`}
        description={`Confirme sua senha para excluir permanentemente as ${selectedIds.size} faturas selecionadas. Boletos Cora vinculados também serão cancelados.`}
        confirmLabel="Sim, excluir todas"
        onConfirm={handleExcluirLote}
      />

      {/* PIX Copia e Cola Dialog */}
      {pixFatura && (() => {
        const ef = calcularValorEfetivoPix(pixFatura);
        const cliente = clientes?.find(c => c.id === pixFatura.clienteId);
        const chave = chavesPixConfig[pixChaveIdx] ?? null;
        return (
          <Dialog open={!!pixFatura} onOpenChange={(open) => { if (!open) { setPixFatura(null); setPixBrCode(null); setPixCopiado(false); setPixLinkPublico(null); setPixLinkCopiado(false); } }}>
            <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2">
                  <QrCode className="h-4 w-4 text-violet-600" />
                  PIX Copia e Cola
                </DialogTitle>
                <DialogDescription>Gere o código PIX para este título.</DialogDescription>
              </DialogHeader>

              <div className="space-y-4">
                {/* Dados do cliente */}
                <div className="bg-muted/40 rounded-lg p-3 space-y-1 border">
                  <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Cliente</p>
                  <p className="text-sm font-medium">{pixFatura.clienteNome ?? "—"}</p>
                  {cliente && (
                    <div className="flex flex-wrap gap-x-4 gap-y-0.5 mt-1">
                      {cliente.cnpj && <p className="text-xs text-muted-foreground">CPF/CNPJ: {cliente.cnpj}</p>}
                      {cliente.telefone && <p className="text-xs text-muted-foreground">Tel: {cliente.telefone}</p>}
                      {cliente.cidade && <p className="text-xs text-muted-foreground">Cidade: {cliente.cidade}</p>}
                    </div>
                  )}
                </div>

                {/* Detalhes do título */}
                <div className="bg-muted/40 rounded-lg p-3 space-y-2 border">
                  <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Detalhes do Título</p>
                  <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs">
                    {pixFatura.numeroPedido && (<><span className="text-muted-foreground">Pedido</span><span className="font-medium">#{pixFatura.numeroPedido}</span></>)}
                    <span className="text-muted-foreground">Vencimento</span>
                    <span className="font-medium">{formatDate(pixFatura.vencimento)}</span>
                    {ef.diasAtraso > 0 && (<><span className="text-muted-foreground">Dias em atraso</span><span className="font-medium text-orange-600">{ef.diasAtraso} dias</span></>)}
                    <span className="text-muted-foreground">Valor original</span>
                    <span className="font-medium">{formatCurrency(ef.valorOriginal)}</span>
                    {ef.multa > 0 && (<><span className="text-muted-foreground">Multa</span><span className="font-medium text-orange-600">+ {formatCurrency(ef.multa)}</span></>)}
                    {ef.juros > 0 && (<><span className="text-muted-foreground">Juros</span><span className="font-medium text-orange-600">+ {formatCurrency(ef.juros)}</span></>)}
                    {ef.acrescimo > 0 && (<><span className="text-muted-foreground">Acréscimo</span><span className="font-medium">+ {formatCurrency(ef.acrescimo)}</span></>)}
                    {ef.desconto > 0 && (<><span className="text-muted-foreground">Desconto</span><span className="font-medium text-green-600">- {formatCurrency(ef.desconto)}</span></>)}
                    {ef.abatimento > 0 && (<><span className="text-muted-foreground">Abatimento</span><span className="font-medium text-green-600">- {formatCurrency(ef.abatimento)}</span></>)}
                  </div>
                  <div className="flex items-center justify-between pt-1 border-t">
                    <span className="text-sm font-semibold">Total a receber</span>
                    <span className={cn("text-lg font-bold", ef.diasAtraso > 0 ? "text-orange-600" : "text-primary")}>
                      {formatCurrency(ef.total)}
                    </span>
                  </div>
                </div>

                {/* Seletor de chave PIX */}
                {chavesPixConfig.length === 0 ? (
                  <div className="flex items-start gap-2 text-sm text-amber-700 bg-amber-50 border border-amber-200 rounded-md p-3">
                    <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />
                    <span>Nenhuma chave PIX cadastrada. Vá em <strong>Configurações → PIX</strong> para cadastrar.</span>
                  </div>
                ) : (
                  <div className="space-y-2">
                    <p className="text-xs font-medium">Chave PIX para cobrança</p>
                    <select
                      className="w-full text-sm border rounded-md px-3 py-2 bg-background"
                      value={pixChaveIdx}
                      onChange={(e) => { setPixChaveIdx(Number(e.target.value)); setPixBrCode(null); }}
                    >
                      {chavesPixConfig.map((c, i) => (
                        <option key={i} value={i}>{c.label} — {labelTipoChave(c.tipo)} · {c.valor}</option>
                      ))}
                    </select>
                  </div>
                )}

                {/* Botão gerar */}
                {chavesPixConfig.length > 0 && !pixBrCode && (
                  <Button
                    className="w-full gap-2"
                    disabled={pixSalvando}
                    onClick={async () => {
                      if (!chave) return;
                      const nomeEmpresa = (config?.nomeEmpresa ?? "EMPRESA").toUpperCase().slice(0, 25);
                      const cidadeEmpresa = (config?.cidadeEmpresa ?? "CIDADE").toUpperCase().slice(0, 15);
                      const txid = String(pixFatura.numeroPedido ?? pixFatura.id).replace(/[^a-zA-Z0-9]/g, "").slice(0, 25) || "FAT";
                      const descricao = (pixFatura.descricao ?? `Fatura ${pixFatura.id}`).slice(0, 72);
                      const brcode = gerarPixBrCode({
                        chave: chave.valor,
                        valor: ef.total,
                        nomeRecebedor: nomeEmpresa,
                        cidadeRecebedor: cidadeEmpresa,
                        txid,
                        descricao,
                      });
                      setPixBrCode(brcode);
                      if (isUrlHttpSegura(pixFatura.pixColaLink)) {
                        setPixLinkPublico(pixFatura.pixColaLink);
                        return;
                      }

                      // Salva no backend para gerar link público
                      setPixSalvando(true);
                      try {
                        const base = import.meta.env.BASE_URL.replace(/\/$/, "");
                        const saved = await salvarPixExtracao.mutateAsync({
                          data: {
                            pixCode: brcode,
                            clienteNome: pixFatura.clienteNome ?? undefined,
                            referente: pixFatura.numeroPedido ? `Pedido #${pixFatura.numeroPedido}` : `Fatura #${pixFatura.id}`,
                            valor: ef.total,
                            vencimento: pixFatura.vencimento ?? undefined,
                            parcela: pixFatura.parcelaAtual ?? undefined,
                            parcelaTotal: pixFatura.parcelaTotal ?? undefined,
                          },
                        });
                        const link = `${window.location.origin}${base}/pix/${saved.token}`;
                        const faturaAtualizada = await updateFatura.mutateAsync({
                          id: pixFatura.id,
                          data: { pixColaLink: link },
                        });
                        setPixFatura(faturaAtualizada);
                        setPixLinkPublico(link);
                        await queryClient.invalidateQueries({ queryKey: getListFaturasQueryKey() });
                      } catch {
                        toast({
                          title: "Não foi possível salvar o link PIX",
                          description: "O código foi gerado, mas abra o PIX novamente para tentar salvar o link na fatura.",
                          variant: "destructive",
                        });
                      } finally {
                        setPixSalvando(false);
                      }
                    }}
                  >
                    {pixSalvando ? <><span className="animate-spin">⏳</span> Gerando...</> : <><QrCode className="h-4 w-4" /> Gerar Código PIX</>}
                  </Button>
                )}

                {/* QR Code + Copia e Cola */}
                {pixBrCode && (
                  <div className="space-y-3">
                    <div className="flex justify-center p-3 bg-white rounded-lg border">
                      <QRCodeSVG value={pixBrCode} size={200} />
                    </div>

                    <div className="relative">
                      <input
                        readOnly
                        value={pixBrCode}
                        className="w-full text-xs font-mono border rounded-md px-3 py-2 pr-24 bg-muted/30 select-all"
                        onClick={(e) => (e.target as HTMLInputElement).select()}
                      />
                      <Button
                        size="sm"
                        variant={pixCopiado ? "default" : "outline"}
                        className="absolute right-1 top-1 h-7 text-xs gap-1"
                        onClick={() => {
                          navigator.clipboard.writeText(pixBrCode);
                          setPixCopiado(true);
                          setTimeout(() => setPixCopiado(false), 2500);
                        }}
                      >
                        {pixCopiado ? <CheckCheck className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                        {pixCopiado ? "Copiado!" : "Copiar"}
                      </Button>
                    </div>

                    {/* Link público para o cliente */}
                    {pixLinkPublico && (
                      <div className="space-y-1 border rounded-lg p-3 bg-green-50 border-green-200">
                        <p className="text-xs font-semibold text-green-800">🔗 Link de pagamento (para o cliente)</p>
                        <div className="flex gap-1">
                          <input
                            readOnly
                            value={pixLinkPublico}
                            className="flex-1 text-xs font-mono border border-green-300 rounded-md px-2 py-1.5 bg-white select-all min-w-0"
                            onClick={(e) => (e.target as HTMLInputElement).select()}
                          />
                          <Button
                            size="sm"
                            variant={pixLinkCopiado ? "default" : "outline"}
                            className={`h-8 text-xs gap-1 shrink-0 ${pixLinkCopiado ? "bg-green-600 text-white" : "border-green-400 text-green-700 hover:bg-green-100"}`}
                            onClick={() => {
                              navigator.clipboard.writeText(pixLinkPublico);
                              setPixLinkCopiado(true);
                              setTimeout(() => setPixLinkCopiado(false), 2500);
                            }}
                          >
                            {pixLinkCopiado ? <CheckCheck className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                            {pixLinkCopiado ? "Copiado!" : "Copiar link"}
                          </Button>
                        </div>
                        <p className="text-[11px] text-green-700">O cliente abre este link e vê a página com QR Code + botão copiar</p>
                      </div>
                    )}

                    {/* WhatsApp */}
                    {(() => {
                      const tel = (cliente?.telefone ?? "").replace(/\D/g, "");
                      if (!tel) return null;
                      const primeiroNome = (pixFatura.clienteNome ?? "").split(" ")[0];
                      const msg = encodeURIComponent(
                        `Olá ${primeiroNome}, segue o *código PIX* para pagamento da sua fatura de *${formatCurrency(ef.total)}*:` +
                        (pixLinkPublico ? `\n\n*Checkout de Pagamentos 👇 Pix toque copie.*\n${pixLinkPublico}` : "") +
                        `\n\n*Ou cole o código abaixo no seu banco:*\n${pixBrCode}\n\n_Abra seu banco → PIX → Pix Copia e Cola → cole o código._`
                      );
                      return (
                        <a
                          href={`https://wa.me/${tel}?text=${msg}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="flex items-center justify-center gap-2 w-full bg-green-600 hover:bg-green-700 text-white text-sm font-medium py-2 px-4 rounded-md transition-colors"
                        >
                          <MessageCircle className="h-4 w-4" />
                          Enviar via WhatsApp
                        </a>
                      );
                    })()}

                    <Button variant="outline" size="sm" className="w-full text-xs gap-1" onClick={() => { setPixBrCode(null); setPixLinkPublico(null); setPixLinkCopiado(false); }}>
                      Gerar novamente
                    </Button>
                  </div>
                )}
              </div>
            </DialogContent>
          </Dialog>
        );
      })()}

      {/* Confirmação de exclusão — com senha */}
      <ConfirmarSenhaDialog
        open={!!excluirFatura}
        onOpenChange={(open) => { if (!open) setExcluirFatura(null); }}
        title="Excluir fatura?"
        description={`Confirme sua senha para excluir permanentemente a fatura${excluirFatura?.clienteNome ? ` de ${excluirFatura.clienteNome}` : ""}${excluirFatura?.valor != null ? ` (${formatCurrency(excluirFatura.valor)})` : ""}.${excluirFatura?.coraInvoiceId ? " O boleto Cora também será cancelado." : ""}`}
        confirmLabel="Sim, excluir"
        onConfirm={async () => { if (excluirFatura) await handleExcluirFatura(excluirFatura); }}
      />
    </div>
    </DndContext>
  );
}
