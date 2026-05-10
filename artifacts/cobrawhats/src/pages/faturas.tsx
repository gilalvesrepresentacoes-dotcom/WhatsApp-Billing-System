import { useState, useMemo, useEffect, useRef } from "react";
import { useSearch } from "wouter";
import * as XLSX from "xlsx";
import { useQueryClient } from "@tanstack/react-query";
import { 
  useListFaturas, 
  getListFaturasQueryKey,
  usePagarFatura,
  useMarcarPagoLote,
  useEnviarMensagemFatura,
  useProcessarCobrancas,
  useCreateFatura,
  useDeleteFatura,
  useListClientes,
  ListFaturasStatus,
  Fatura,
} from "@workspace/api-client-react";

import { formatCurrency, formatDate } from "@/lib/format";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Search, MessageSquare, Check, CheckCheck, AlertTriangle, Send, Plus, FileText, Trash2, CalendarRange, X, Download, Clock, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { MensagemButtons } from "@/components/MensagemDialog";
import { gerarMensagemParaFatura } from "@/lib/mensagens";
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
  DialogFooter,
} from "@/components/ui/dialog";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage, FormDescription } from "@/components/ui/form";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { cn } from "@/lib/utils";

const A_VENCER_TAB = "a_vencer" as const;
type TabStatus = ListFaturasStatus | typeof A_VENCER_TAB;

function diasParaVencer(vencimento: string): number {
  const hoje = new Date();
  hoje.setHours(0, 0, 0, 0);
  const venc = new Date(vencimento + "T00:00:00");
  return Math.round((venc.getTime() - hoje.getTime()) / 86400000);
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
  return (
    <span className="inline-flex items-center gap-0.5 text-xs text-muted-foreground">
      <Clock className="h-3 w-3" /> Vence em {dias} dias
    </span>
  );
}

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

export default function Faturas() {
  const searchString = useSearch();
  const initialStatus = (() => {
    const p = new URLSearchParams(searchString).get("status");
    if (p === "atrasado") return ListFaturasStatus.atrasado;
    if (p === "pendente") return ListFaturasStatus.pendente;
    if (p === "pago") return ListFaturasStatus.pago;
    return ListFaturasStatus.todos;
  })();

  const [status, setStatus] = useState<TabStatus>(initialStatus);
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [processDialogOpen, setProcessDialogOpen] = useState(false);
  const [novaFaturaOpen, setNovaFaturaOpen] = useState(false);
  const [faturaToDelete, setFaturaToDelete] = useState<Fatura | null>(null);
  const [dataInicio, setDataInicio] = useState("");
  const [dataFim, setDataFim] = useState("");
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [colFilters, setColFilters] = useState({ cliente: "", pedido: "", referente: "" });
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const tableContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const p = new URLSearchParams(searchString).get("status");
    if (p === "atrasado") setStatus(ListFaturasStatus.atrasado);
    else if (p === "pendente") setStatus(ListFaturasStatus.pendente);
    else if (p === "pago") setStatus(ListFaturasStatus.pago);
    else setStatus(ListFaturasStatus.todos);
  }, [searchString]);
  
  const { toast } = useToast();
  const queryClient = useQueryClient();

  // Map the "a_vencer" UI tab to the API "pendente" filter
  const apiStatus: ListFaturasStatus | undefined = (() => {
    if (status === A_VENCER_TAB) return ListFaturasStatus.pendente;
    if (status === ListFaturasStatus.todos) return undefined;
    return status;
  })();

  const { data: faturas, isLoading } = useListFaturas({
    status: apiStatus,
    search: debouncedSearch || undefined,
    dataInicio: dataInicio || undefined,
    dataFim: dataFim || undefined,
  });

  // When on "A Vencer" tab, sort by closest due date first
  const displayFaturas = useMemo(() => {
    if (!faturas) return faturas;
    if (status !== A_VENCER_TAB) return faturas;
    return [...faturas].sort((a, b) => a.vencimento.localeCompare(b.vencimento));
  }, [faturas, status]);

  // Client-side column filters applied on top of the server-filtered + sorted list
  const filteredFaturas = useMemo(() => {
    let list = displayFaturas ?? [];
    if (colFilters.cliente) list = list.filter(f => f.clienteNome.toLowerCase().includes(colFilters.cliente.toLowerCase()));
    if (colFilters.pedido) list = list.filter(f => (f.numeroPedido ?? "").toLowerCase().includes(colFilters.pedido.toLowerCase()));
    if (colFilters.referente) list = list.filter(f => (f.descricao ?? "").toLowerCase().includes(colFilters.referente.toLowerCase()));
    return list;
  }, [displayFaturas, colFilters]);

  // Reset page to 1 whenever filters or tab change
  useEffect(() => { setPage(1); }, [status, debouncedSearch, dataInicio, dataFim, colFilters]);

  // Dynamic page size: measure the scroll container and fit rows
  useEffect(() => {
    const el = tableContainerRef.current;
    if (!el) return;
    const HEADER_ROWS_PX = 76; // ~40px col header + ~36px filter row
    const ROW_H = 36;
    const obs = new ResizeObserver(() => {
      const available = el.clientHeight - HEADER_ROWS_PX;
      setPageSize(Math.max(5, Math.floor(available / ROW_H)));
    });
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  // Pagination
  const totalPages = Math.max(1, Math.ceil(filteredFaturas.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pagedFaturas = filteredFaturas.slice((safePage - 1) * pageSize, safePage * pageSize);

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
    const list = displayFaturas ?? [];
    const total = list.reduce((s, f) => s + f.valor, 0);
    const pendente = list.filter((f) => f.status === "pendente").reduce((s, f) => s + f.valor, 0);
    const atrasado = list.filter((f) => f.status === "atrasado").reduce((s, f) => s + f.valor, 0);
    const pago = list.filter((f) => f.status === "pago").reduce((s, f) => s + f.valor, 0);
    return { count: list.length, total, pendente, atrasado, pago };
  }, [displayFaturas]);

  function handleExportExcel() {
    if (!displayFaturas || displayFaturas.length === 0) {
      toast({ title: "Sem dados para exportar", description: "Nenhuma fatura encontrada com os filtros atuais." });
      return;
    }

    const statusLabel: Record<string, string> = { pendente: "Pendente", atrasado: "Atrasado", pago: "Pago" };

    const rows = displayFaturas.map((f) => ({
      "Cliente": f.clienteNome,
      "Telefone": f.clienteTelefone,
      "Descrição": f.descricao ?? "",
      "Vencimento": f.vencimento,
      "Valor (R$)": f.valor,
      "Status": statusLabel[f.status] ?? f.status,
      "Dias de Atraso": f.diasAtraso ?? 0,
      "Data Pagamento": f.dataPagamento ? f.dataPagamento.split("T")[0] : "",
      "Nº NF-e": f.numeroNfe ?? "",
      "Link Pagamento": f.linkPagamento ?? "",
      "Observação": f.observacao ?? "",
    }));

    const ws = XLSX.utils.json_to_sheet(rows);

    const colWidths = [
      { wch: 28 }, { wch: 18 }, { wch: 30 }, { wch: 14 }, { wch: 14 },
      { wch: 12 }, { wch: 14 }, { wch: 16 }, { wch: 14 }, { wch: 35 }, { wch: 30 },
    ];
    ws["!cols"] = colWidths;

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Faturas");

    const now = new Date();
    const stamp = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, "0")}${String(now.getDate()).padStart(2, "0")}`;
    XLSX.writeFile(wb, `faturas_${stamp}.xlsx`);

    toast({ title: "Exportado com sucesso", description: `${displayFaturas.length} fatura(s) exportada(s).` });
  }

  const { data: clientes, isLoading: clientesLoading } = useListClientes();

  const pagarFatura = usePagarFatura();
  const marcarPagoLote = useMarcarPagoLote();
  const enviarMensagem = useEnviarMensagemFatura();
  const processarCobrancas = useProcessarCobrancas();
  const createFatura = useCreateFatura();
  const deleteFatura = useDeleteFatura();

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

  const handlePagar = (id: number) => {
    pagarFatura.mutate({ id }, {
      onSuccess: () => {
        toast({ title: "Fatura marcada como paga", description: "O status foi atualizado com sucesso." });
        queryClient.invalidateQueries({ queryKey: getListFaturasQueryKey() });
      },
      onError: () => {
        toast({ title: "Erro", description: "Não foi possível atualizar a fatura.", variant: "destructive" });
      }
    });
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

  const unpaidIds = (displayFaturas ?? []).filter((f) => f.status !== "pago").map((f) => f.id);
  const allUnpaidSelected = unpaidIds.length > 0 && unpaidIds.every((id) => selectedIds.has(id));

  const toggleSelectAll = () => {
    if (allUnpaidSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(unpaidIds));
    }
  };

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
      }
    );
  };

  const handleDelete = () => {
    if (!faturaToDelete) return;
    deleteFatura.mutate(
      { id: faturaToDelete.id },
      {
        onSuccess: () => {
          toast({ title: "Fatura excluída", description: "A fatura foi removida com sucesso." });
          queryClient.invalidateQueries({ queryKey: getListFaturasQueryKey() });
          setFaturaToDelete(null);
        },
        onError: () => {
          toast({ title: "Erro", description: "Não foi possível excluir a fatura.", variant: "destructive" });
          setFaturaToDelete(null);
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

  return (
    <div className="h-full flex flex-col gap-3 animate-in fade-in duration-500">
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

      <Card className="flex-1 flex flex-col min-h-0 overflow-hidden">
        <CardHeader className="pb-3 space-y-3 flex-shrink-0">
          <div className="flex flex-col sm:flex-row justify-between gap-4">
            <Tabs value={status} onValueChange={(v) => setStatus(v as TabStatus)} className="w-full sm:w-auto">
              <TabsList>
                <TabsTrigger value={ListFaturasStatus.todos} data-testid="tab-todos">Todas</TabsTrigger>
                <TabsTrigger value={ListFaturasStatus.pendente} data-testid="tab-pendentes">Pendentes</TabsTrigger>
                <TabsTrigger value={A_VENCER_TAB} data-testid="tab-a-vencer">A Vencer</TabsTrigger>
                <TabsTrigger value={ListFaturasStatus.atrasado} data-testid="tab-atrasadas">Atrasadas</TabsTrigger>
                <TabsTrigger value={ListFaturasStatus.pago} data-testid="tab-pagas">Pagas</TabsTrigger>
              </TabsList>
            </Tabs>
            <div className="relative w-full sm:w-64">
              <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input
                type="search"
                placeholder="Buscar faturas..."
                className="pl-8"
                value={search}
                onChange={handleSearch}
                data-testid="input-search-faturas"
              />
            </div>
          </div>

          {/* Date range filter */}
          <div className="flex flex-col sm:flex-row items-start sm:items-center gap-2 pt-1 border-t">
            <div className="flex items-center gap-1.5 text-sm text-muted-foreground shrink-0">
              <CalendarRange className="h-4 w-4" />
              <span>Vencimento:</span>
            </div>
            <div className="flex flex-wrap items-center gap-2 flex-1">
              <div className="flex items-center gap-1.5">
                <Input
                  type="date"
                  value={dataInicio}
                  onChange={(e) => setDataInicio(e.target.value)}
                  className="h-8 w-36 text-sm"
                  data-testid="input-data-inicio"
                />
                <span className="text-muted-foreground text-xs">até</span>
                <Input
                  type="date"
                  value={dataFim}
                  onChange={(e) => setDataFim(e.target.value)}
                  className="h-8 w-36 text-sm"
                  data-testid="input-data-fim"
                />
                {hasDateFilter && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={clearDateFilter}
                    className="h-8 px-2 text-muted-foreground hover:text-foreground"
                    data-testid="button-limpar-filtro-data"
                    title="Limpar filtro de data"
                  >
                    <X className="h-3.5 w-3.5" />
                  </Button>
                )}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {presets.map((p) => (
                  <Button
                    key={p.label}
                    variant="outline"
                    size="sm"
                    onClick={p.apply}
                    className="h-7 px-2 text-xs"
                  >
                    {p.label}
                  </Button>
                ))}
              </div>
            </div>
            {hasDateFilter && (
              <Badge variant="secondary" className="text-xs shrink-0 bg-primary/10 text-primary border-primary/20">
                Filtro ativo
              </Badge>
            )}
          </div>
        </CardHeader>

        {/* Summary totals bar — single-line, PedidoOK style */}
        {!isLoading && displayFaturas && (
          <div className="px-4 py-2 border-t bg-muted/40 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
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
          </div>
        )}

        {/* Bulk action bar */}
        {selectedIds.size > 0 && (
          <div className="px-6 py-2.5 bg-primary/5 border-t flex items-center gap-3 flex-wrap">
            <span className="text-sm font-medium text-primary">
              {selectedIds.size} fatura{selectedIds.size > 1 ? "s" : ""} selecionada{selectedIds.size > 1 ? "s" : ""}
            </span>
            <Button
              size="sm"
              onClick={handlePagarLote}
              disabled={marcarPagoLote.isPending}
              className="h-8"
              data-testid="button-pagar-lote"
            >
              <CheckCheck className="h-4 w-4 mr-1.5" />
              {marcarPagoLote.isPending ? "Processando..." : "Marcar como Pago"}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setSelectedIds(new Set())}
              className="h-8 text-muted-foreground"
            >
              <X className="h-3.5 w-3.5 mr-1" /> Desmarcar
            </Button>
          </div>
        )}

        <CardContent className="p-0 flex-1 flex flex-col min-h-0">
          <div ref={tableContainerRef} className="flex-1 overflow-x-scroll overflow-y-hidden min-h-0">
            <Table className="text-xs min-w-[1200px] border-separate border-spacing-0">
              <TableHeader>
                {/* Column names row */}
                <TableRow className="bg-muted/90 hover:bg-muted/90 sticky top-0 z-20 shadow-sm">
                  <TableHead className="w-8 px-2">
                    <Checkbox
                      checked={allUnpaidSelected}
                      onCheckedChange={toggleSelectAll}
                      aria-label="Selecionar todas não pagas"
                      data-testid="checkbox-select-all"
                    />
                  </TableHead>
                  <TableHead className="px-2 w-20 text-xs font-semibold">Emissão</TableHead>
                  <TableHead className="px-2 min-w-[160px] text-xs font-semibold">Cliente</TableHead>
                  <TableHead className="px-2 w-20 text-xs font-semibold">Pedido</TableHead>
                  <TableHead className="px-2 w-24 text-xs font-semibold">Vencimento</TableHead>
                  <TableHead className="px-2 w-24 text-xs font-semibold">Valor R$</TableHead>
                  <TableHead className="px-2 w-24 text-xs font-semibold">Data Pag.</TableHead>
                  <TableHead className="px-2 w-24 text-xs font-semibold">Pago R$</TableHead>
                  <TableHead className="px-2 w-24 text-xs font-semibold">Status</TableHead>
                  <TableHead className="px-2 w-20 text-xs font-semibold">Forma Pag.</TableHead>
                  <TableHead className="px-2 min-w-[160px] text-xs font-semibold">Referente</TableHead>
                  <TableHead className="px-2 w-20 text-xs font-semibold">Carteira</TableHead>
                  <TableHead className="px-2 min-w-[120px] text-xs font-semibold">Representada</TableHead>
                  <TableHead className="px-2 text-right text-xs font-semibold">Ações</TableHead>
                </TableRow>
                {/* Per-column filter inputs row */}
                <TableRow className="bg-background hover:bg-background border-b sticky top-[40px] z-10">
                  <TableHead className="px-2" />
                  <TableHead className="px-2" />
                  <TableHead className="px-2 py-1">
                    <Input
                      placeholder="Filtrar cliente…"
                      value={colFilters.cliente}
                      onChange={e => setColFilters(p => ({ ...p, cliente: e.target.value }))}
                      className="h-6 text-xs px-1.5 border-muted"
                    />
                  </TableHead>
                  <TableHead className="px-2 py-1">
                    <Input
                      placeholder="Pedido…"
                      value={colFilters.pedido}
                      onChange={e => setColFilters(p => ({ ...p, pedido: e.target.value }))}
                      className="h-6 text-xs px-1.5 border-muted"
                    />
                  </TableHead>
                  <TableHead className="px-2" />
                  <TableHead className="px-2" />
                  <TableHead className="px-2" />
                  <TableHead className="px-2" />
                  <TableHead className="px-2" />
                  <TableHead className="px-2" />
                  <TableHead className="px-2 py-1">
                    <Input
                      placeholder="Referente…"
                      value={colFilters.referente}
                      onChange={e => setColFilters(p => ({ ...p, referente: e.target.value }))}
                      className="h-6 text-xs px-1.5 border-muted"
                    />
                  </TableHead>
                  <TableHead className="px-2" />
                  <TableHead className="px-2" />
                  <TableHead className="px-2" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {isLoading ? (
                  Array.from({ length: 5 }).map((_, i) => (
                    <TableRow key={i}>
                      {Array.from({ length: 14 }).map((_, j) => (
                        <TableCell key={j} className="px-2 py-1.5"><Skeleton className="h-3 w-full" /></TableCell>
                      ))}
                    </TableRow>
                  ))
                ) : pagedFaturas.length > 0 ? (
                  pagedFaturas.map((fatura) => {
                    const isSelected = selectedIds.has(fatura.id);
                    const isPago = fatura.status === "pago";
                    const isAtrasado = fatura.status === "atrasado";
                    return (
                      <TableRow
                        key={fatura.id}
                        className={cn(
                          "h-9 hover:bg-muted/40",
                          isSelected && "bg-primary/8",
                          isAtrasado && !isSelected && "bg-destructive/3"
                        )}
                      >
                        {/* Checkbox */}
                        <TableCell className="px-2 py-1">
                          {!isPago ? (
                            <Checkbox
                              checked={isSelected}
                              onCheckedChange={() => toggleSelect(fatura.id)}
                              aria-label={`Selecionar fatura ${fatura.id}`}
                              data-testid={`checkbox-fatura-${fatura.id}`}
                            />
                          ) : <div className="w-4" />}
                        </TableCell>

                        {/* Emissão */}
                        <TableCell className="px-2 py-1 whitespace-nowrap">
                          {fatura.emissao ? formatDate(fatura.emissao) : "—"}
                        </TableCell>

                        {/* Cliente */}
                        <TableCell className="px-2 py-1">
                          <span className="font-medium block truncate max-w-[180px]" data-testid={`text-fatura-cliente-${fatura.id}`}>
                            {fatura.clienteNome}
                          </span>
                          <span className="text-muted-foreground text-[11px]">{fatura.clienteTelefone}</span>
                        </TableCell>

                        {/* Pedido */}
                        <TableCell className="px-2 py-1 whitespace-nowrap">
                          {fatura.numeroPedido ?? "—"}
                        </TableCell>

                        {/* Vencimento */}
                        <TableCell className="px-2 py-1 whitespace-nowrap">
                          <div>
                            {formatDate(fatura.vencimento)}
                            {isAtrasado && fatura.diasAtraso > 0 && (
                              <div className="text-[10px] text-destructive leading-tight">({fatura.diasAtraso} dias)</div>
                            )}
                            {status === A_VENCER_TAB && !isAtrasado && (
                              <BadgeVencer vencimento={fatura.vencimento} />
                            )}
                          </div>
                        </TableCell>

                        {/* Valor R$ */}
                        <TableCell className="px-2 py-1 whitespace-nowrap font-semibold tabular-nums">
                          {formatCurrency(fatura.valor)}
                        </TableCell>

                        {/* Data Pag. */}
                        <TableCell className="px-2 py-1 whitespace-nowrap text-muted-foreground">
                          {fatura.dataPagamento ? formatDate(fatura.dataPagamento.split("T")[0]) : "—"}
                        </TableCell>

                        {/* Pago R$ */}
                        <TableCell className="px-2 py-1 whitespace-nowrap tabular-nums">
                          {fatura.pagoR != null ? formatCurrency(fatura.pagoR) : "—"}
                        </TableCell>

                        {/* Status — texto colorido */}
                        <TableCell className="px-2 py-1 whitespace-nowrap" data-testid={`status-fatura-${fatura.id}`}>
                          <span className={cn(
                            "font-semibold",
                            fatura.status === "atrasado" && "text-destructive",
                            fatura.status === "pendente" && "text-amber-600 dark:text-amber-400",
                            fatura.status === "pago" && "text-emerald-600 dark:text-emerald-400",
                          )}>
                            {fatura.status === "atrasado" ? "Vencido" : fatura.status === "pendente" ? "A Vencer" : "Pago"}
                          </span>
                        </TableCell>

                        {/* Forma Pag. */}
                        <TableCell className="px-2 py-1 whitespace-nowrap">
                          {fatura.formaPagamento ?? "—"}
                        </TableCell>

                        {/* Referente */}
                        <TableCell className="px-2 py-1">
                          <span className="block truncate max-w-[200px]" title={fatura.descricao ?? ""}>
                            {fatura.descricao ?? "—"}
                          </span>
                        </TableCell>

                        {/* Carteira CNAB */}
                        <TableCell className="px-2 py-1 whitespace-nowrap">
                          {fatura.carteiraCnab ?? "—"}
                        </TableCell>

                        {/* Representada */}
                        <TableCell className="px-2 py-1">
                          <span className="block truncate max-w-[140px]" title={fatura.representada ?? ""}>
                            {fatura.representada ?? "—"}
                          </span>
                        </TableCell>

                        {/* Ações */}
                        <TableCell className="px-2 py-1 text-right">
                          <div className="flex justify-end items-center gap-1">
                            <MensagemButtons
                              mensagem={gerarMensagemParaFatura(fatura).mensagem}
                              destinatario={fatura.clienteNome}
                              telefone={fatura.clienteTelefone}
                              tipo={gerarMensagemParaFatura(fatura).tipo}
                              titulo="Pré-visualização da Mensagem"
                              disabled={isPago}
                            />
                            {!isPago && (
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => handlePagar(fatura.id)}
                                disabled={pagarFatura.isPending}
                                data-testid={`button-pagar-${fatura.id}`}
                                title="Marcar como Pago"
                                className="h-7 w-7 p-0"
                              >
                                <Check className="h-3.5 w-3.5 text-green-600" />
                              </Button>
                            )}
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => handleEnviarWhatsApp(fatura.id)}
                              disabled={enviarMensagem.isPending}
                              data-testid={`button-zap-${fatura.id}`}
                              title="Enviar WhatsApp"
                              className="h-7 w-7 p-0"
                            >
                              <MessageSquare className="h-3.5 w-3.5" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => setFaturaToDelete(fatura)}
                              disabled={deleteFatura.isPending}
                              data-testid={`button-delete-fatura-${fatura.id}`}
                              title="Excluir fatura"
                              className="h-7 w-7 p-0 text-destructive hover:bg-destructive/10 hover:text-destructive"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })
                ) : (
                  <TableRow>
                    <TableCell colSpan={14} className="h-24 text-center text-sm text-muted-foreground">
                      <div className="flex flex-col items-center justify-center gap-2">
                        <AlertTriangle className="h-7 w-7 opacity-20" />
                        <p>Nenhuma fatura encontrada.</p>
                      </div>
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </div>

          {/* Pagination bar */}
          <div className="flex-shrink-0 flex items-center justify-between border-t bg-muted/30 px-4 py-2 text-xs text-muted-foreground">
            <span>
              {filteredFaturas.length === 0 ? "0 registros" : (
                <>
                  <span className="font-medium text-foreground">
                    {(safePage - 1) * pageSize + 1}–{Math.min(safePage * pageSize, filteredFaturas.length)}
                  </span>
                  {" "}de{" "}
                  <span className="font-medium text-foreground">{filteredFaturas.length}</span>
                  {" "}registros
                </>
              )}
            </span>
            <div className="flex items-center gap-1">
              <Button
                variant="ghost" size="sm"
                className="h-7 w-7 p-0"
                onClick={() => setPage(1)}
                disabled={safePage <= 1}
                title="Primeira página"
              >
                <ChevronsLeft className="h-3.5 w-3.5" />
              </Button>
              <Button
                variant="ghost" size="sm"
                className="h-7 w-7 p-0"
                onClick={() => setPage(p => Math.max(1, p - 1))}
                disabled={safePage <= 1}
                title="Página anterior"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </Button>
              <span className="px-2 font-medium text-foreground">
                {safePage} / {totalPages}
              </span>
              <Button
                variant="ghost" size="sm"
                className="h-7 w-7 p-0"
                onClick={() => setPage(p => Math.min(totalPages, p + 1))}
                disabled={safePage >= totalPages}
                title="Próxima página"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </Button>
              <Button
                variant="ghost" size="sm"
                className="h-7 w-7 p-0"
                onClick={() => setPage(totalPages)}
                disabled={safePage >= totalPages}
                title="Última página"
              >
                <ChevronsRight className="h-3.5 w-3.5" />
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

      {/* Excluir Fatura Dialog */}
      <AlertDialog open={!!faturaToDelete} onOpenChange={(open) => !open && setFaturaToDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir fatura?</AlertDialogTitle>
            <AlertDialogDescription>
              Você está prestes a excluir a fatura de{" "}
              <strong>{faturaToDelete?.clienteNome}</strong>
              {faturaToDelete?.descricao ? ` — ${faturaToDelete.descricao}` : ""}{" "}
              no valor de <strong>{faturaToDelete ? formatCurrency(faturaToDelete.valor) : ""}</strong>.
              Esta ação não pode ser desfeita.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel data-testid="button-cancelar-delete-fatura">Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDelete}
              disabled={deleteFatura.isPending}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              data-testid="button-confirmar-delete-fatura"
            >
              {deleteFatura.isPending ? "Excluindo..." : "Excluir"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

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
    </div>
  );
}
