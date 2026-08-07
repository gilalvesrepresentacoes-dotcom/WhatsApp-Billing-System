import { useState, useMemo } from "react";
import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import writeXlsxFile from "write-excel-file/browser";
import {
  useGetRelatorioStats,
  useGetRelatorioRecebimentos,
  useGetInfinitepayBaixas,
  useListClientes,
  useGetConfiguracoes,
  type Cliente,
  type RelatorioRecebimentoLinha,
  type RelatorioRecebimentos,
  type InfinitepayBaixaLinha,
  type InfinitepayBaixasResponse,
} from "@workspace/api-client-react";
import { formatCurrency, formatDate } from "@/lib/format";
import {
  Card, CardContent, CardHeader, CardTitle, CardDescription,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Check } from "lucide-react";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import {
  AreaChart, Area,
  BarChart, Bar,
  PieChart, Pie, Cell,
  XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer,
} from "recharts";
import {
  TrendingUp, TrendingDown, Banknote, AlertCircle, CheckCircle2, Users,
  FileDown, FileSpreadsheet, Filter, CalendarRange, RefreshCw,
  ChevronUp, ChevronDown, ChevronsUpDown, Percent, Receipt, Info, Zap, CreditCard,
} from "lucide-react";
import { cn } from "@/lib/utils";

// ── Formatação ─────────────────────────────────────────────────────────────────

const MONTH_LABELS: Record<string, string> = {
  "01": "Jan", "02": "Fev", "03": "Mar", "04": "Abr",
  "05": "Mai", "06": "Jun", "07": "Jul", "08": "Ago",
  "09": "Set", "10": "Out", "11": "Nov", "12": "Dez",
};
function shortMonth(mes: string) {
  const [, m] = mes.split("-");
  return MONTH_LABELS[m] ?? mes;
}
const AGING_COLORS = ["#f59e0b", "#ef4444", "#dc2626", "#7f1d1d"];
const STATUS_COLORS = { recebido: "#16a34a", emitido: "#6366f1" };
const BRLFormatter = (v: number) =>
  new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", minimumFractionDigits: 0, maximumFractionDigits: 0 }).format(v);
const CustomTooltip = ({ active, payload, label }: { active?: boolean; payload?: { name: string; value: number; color: string }[]; label?: string }) => {
  if (!active || !payload?.length) return null;
  return (
    <div className="bg-card border rounded-lg shadow-lg p-3 text-sm">
      <p className="font-semibold text-foreground mb-1">{label}</p>
      {payload.map((p) => (
        <div key={p.name} className="flex items-center gap-2">
          <span className="w-2.5 h-2.5 rounded-full" style={{ background: p.color }} />
          <span className="text-muted-foreground capitalize">{p.name}:</span>
          <span className="font-medium">{BRLFormatter(p.value)}</span>
        </div>
      ))}
    </div>
  );
};
const AgingTooltip = ({ active, payload }: { active?: boolean; payload?: { name: string; value: number; payload: { faixa: string; count: number; valor: number } }[] }) => {
  if (!active || !payload?.length) return null;
  const d = payload[0].payload;
  return (
    <div className="bg-card border rounded-lg shadow-lg p-3 text-sm">
      <p className="font-semibold mb-1">{d.faixa}</p>
      <p className="text-muted-foreground">{d.count} fatura{d.count !== 1 ? "s" : ""}</p>
      <p className="font-medium">{BRLFormatter(d.valor)}</p>
    </div>
  );
};

// ── Date helpers ────────────────────────────────────────────────────────────────

function toISODate(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
function mesAtual(): [string, string] {
  const h = new Date();
  const ini = new Date(h.getFullYear(), h.getMonth(), 1);
  const fim = new Date(h.getFullYear(), h.getMonth() + 1, 0);
  return [toISODate(ini), toISODate(fim)];
}
function mesAnterior(): [string, string] {
  const h = new Date();
  const ini = new Date(h.getFullYear(), h.getMonth() - 1, 1);
  const fim = new Date(h.getFullYear(), h.getMonth(), 0);
  return [toISODate(ini), toISODate(fim)];
}
function ultimos3Meses(): [string, string] {
  const h = new Date();
  const ini = new Date(h.getFullYear(), h.getMonth() - 2, 1);
  const fim = new Date(h.getFullYear(), h.getMonth() + 1, 0);
  return [toISODate(ini), toISODate(fim)];
}
function anoAtual(): [string, string] {
  const h = new Date();
  return [`${h.getFullYear()}-01-01`, `${h.getFullYear()}-12-31`];
}
function anoAnterior(): [string, string] {
  const h = new Date();
  const ano = h.getFullYear() - 1;
  return [`${ano}-01-01`, `${ano}-12-31`];
}

type Preset = "mes_atual" | "mes_anterior" | "ultimos_3" | "ano_atual" | "ano_anterior" | "personalizado";
const PRESETS: { value: Preset; label: string; fn: () => [string, string] }[] = [
  { value: "mes_atual",    label: "Este mês",        fn: mesAtual },
  { value: "mes_anterior", label: "Mês anterior",    fn: mesAnterior },
  { value: "ultimos_3",    label: "Últimos 3 meses", fn: ultimos3Meses },
  { value: "ano_atual",    label: "Este ano",         fn: anoAtual },
  { value: "ano_anterior", label: "Ano anterior",     fn: anoAnterior },
];

// ── Export helpers ──────────────────────────────────────────────────────────────

function exportarPdf(dados: RelatorioRecebimentos, empresa: string) {
  const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });

  // Cabeçalho
  doc.setFontSize(16);
  doc.setTextColor(22, 101, 52);
  doc.text("Relatório de Recebimentos", 14, 18);
  doc.setFontSize(9);
  doc.setTextColor(100, 100, 100);
  doc.text(`${empresa}`, 14, 25);
  doc.text(
    `Período: ${formatDate(dados.dataInicio)} a ${formatDate(dados.dataFim)}  |  Emitido em: ${new Date().toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" })}`,
    14, 30
  );

  // Resumo KPIs
  doc.setFontSize(11);
  doc.setTextColor(30, 30, 30);
  doc.text("Resumo do Período", 14, 40);

  autoTable(doc, {
    startY: 44,
    head: [["Total Recebido", "Qtd. Faturas", "Ticket Médio", "Maior Receb.", "Média/Dia", "Total Descontos", "Total Multas", "Total Juros", "Líquido Recebido"]],
    body: [[
      formatCurrency(dados.totais.totalRecebido),
      String(dados.totais.quantidadeFaturas),
      formatCurrency(dados.totais.ticketMedio),
      formatCurrency(dados.totais.maiorRecebimento),
      dados.totais.mediaRecebimentosDia != null ? formatCurrency(dados.totais.mediaRecebimentosDia) : "—",
      formatCurrency(dados.totais.totalDescontos ?? 0),
      formatCurrency(dados.totais.totalMultas ?? 0),
      formatCurrency(dados.totais.totalJuros ?? 0),
      formatCurrency(dados.totais.totalLiquidoRecebido ?? 0),
    ]],
    theme: "grid",
    headStyles: { fillColor: [22, 101, 52], fontSize: 7, cellPadding: 2 },
    bodyStyles: { fontSize: 8, fontStyle: "bold" },
  });

  // Agrupamento
  const g = dados.grupos;
  if (g.length > 0) {
    const lastY1 = (doc as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY ?? 70;
    doc.setFontSize(11);
    doc.setTextColor(30, 30, 30);
    doc.text("Agrupamento", 14, lastY1 + 8);
    autoTable(doc, {
      startY: lastY1 + 12,
      head: [["Período/Grupo", "Qtd.", "Total", "%"]],
      body: g.map((r) => [r.label, r.quantidade, formatCurrency(r.total), `${r.percentual?.toFixed(1) ?? 0}%`]),
      theme: "striped",
      headStyles: { fillColor: [22, 101, 52], fontSize: 8 },
      bodyStyles: { fontSize: 8 },
    });
  }

  // Detalhamento
  const lastY2 = (doc as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY ?? 90;
  // Se não couber, nova página
  if (lastY2 > 150) doc.addPage();
  const detY = lastY2 > 150 ? 20 : lastY2 + 10;
  doc.setFontSize(11);
  doc.setTextColor(30, 30, 30);
  doc.text("Detalhamento por Fatura", 14, detY);
  autoTable(doc, {
    startY: detY + 4,
    head: [["Data Pgto", "Cliente", "Descrição", "Vencimento", "Valor R$", "Pago R$", "Desconto", "Multa", "Juros", "Forma Pgto", "Atraso"]],
    body: dados.linhas.map((l) => [
      formatDate(l.dataPagamento),
      l.clienteNome,
      l.descricao ?? "—",
      l.vencimento ? formatDate(l.vencimento) : "—",
      formatCurrency(l.valor),
      l.pagoR != null ? formatCurrency(l.pagoR) : "—",
      l.descontoR != null && l.descontoR > 0 ? formatCurrency(l.descontoR) : "—",
      l.multaR != null && l.multaR > 0 ? formatCurrency(l.multaR) : "—",
      l.jurosR != null && l.jurosR > 0 ? formatCurrency(l.jurosR) : "—",
      l.formaPagamento ?? "—",
      (l.diasAtraso ?? 0) > 0 ? `${l.diasAtraso}d` : "Em dia",
    ]),
    theme: "striped",
    headStyles: { fillColor: [22, 101, 52], fontSize: 7, cellPadding: 1.5 },
    bodyStyles: { fontSize: 7 },
    columnStyles: { 1: { cellWidth: 40 }, 2: { cellWidth: 35 } },
  });

  // Rodapé em cada página
  const totalPages = doc.getNumberOfPages();
  for (let i = 1; i <= totalPages; i++) {
    doc.setPage(i);
    doc.setFontSize(7);
    doc.setTextColor(150, 150, 150);
    doc.text(`Página ${i} de ${totalPages}  —  Gerado por CobraWhats`, 14, doc.internal.pageSize.height - 5);
  }

  doc.save(`recebimentos_${dados.dataInicio}_${dados.dataFim}.pdf`);
}

async function exportarExcel(dados: RelatorioRecebimentos, empresa: string) {
  type ExcelRow = Record<string, string | number>;

  // Folha de resumo
  const resumoRows: ExcelRow[] = [
    {
      "Empresa": empresa,
      "Período": `${formatDate(dados.dataInicio)} a ${formatDate(dados.dataFim)}`,
      "Emitido em": new Date().toLocaleDateString("pt-BR"),
    },
    {},
    {
      "Total Recebido": dados.totais.totalRecebido,
      "Qtd. Faturas": dados.totais.quantidadeFaturas,
      "Ticket Médio": dados.totais.ticketMedio,
      "Maior Receb.": dados.totais.maiorRecebimento,
      "Total Descontos": dados.totais.totalDescontos ?? 0,
      "Total Multas": dados.totais.totalMultas ?? 0,
      "Total Juros": dados.totais.totalJuros ?? 0,
      "Líquido Recebido": dados.totais.totalLiquidoRecebido ?? 0,
    },
  ];

  // Folha de agrupamento
  const gruposRows: ExcelRow[] = dados.grupos.map((g) => ({
    "Período/Grupo": g.label,
    "Qtd. Faturas": g.quantidade,
    "Total R$": g.total,
    "Participação %": g.percentual ?? 0,
  }));

  // Folha de detalhe
  const detalheRows: ExcelRow[] = dados.linhas.map((l) => ({
    "Data Pagamento": l.dataPagamento,
    "Cliente": l.clienteNome,
    "Descrição": l.descricao ?? "",
    "Vencimento": l.vencimento ?? "",
    "Valor R$": l.valor,
    "Pago R$": l.pagoR ?? l.valor,
    "Desconto R$": l.descontoR ?? 0,
    "Multa R$": l.multaR ?? 0,
    "Juros R$": l.jurosR ?? 0,
    "Forma Pgto": l.formaPagamento ?? "",
    "Categoria": l.categoria ?? "",
    "Referente": l.referente ?? "",
    "Dias Atraso": l.diasAtraso ?? 0,
    "Caixa/Conta": l.caixaConta ?? "",
  }));

  function makeSchema(rows: ExcelRow[]) {
    if (!rows.length) return [];
    const keys = Object.keys(rows[0]);
    return keys.map((key) => ({
      header: key,
      cell: (row: ExcelRow) => row[key] != null ? String(row[key]) : "",
      width: 18,
    }));
  }

  // Use single sheet with all data
  const allRows: ExcelRow[] = [
    ...resumoRows,
    { "": "--- AGRUPAMENTO ---" },
    ...gruposRows,
    { "": "--- DETALHAMENTO ---" },
    ...detalheRows,
  ];

  const schema = makeSchema(detalheRows.length > 0 ? detalheRows : resumoRows);
  await writeXlsxFile(allRows, { columns: schema }).toFile(
    `recebimentos_${dados.dataInicio}_${dados.dataFim}.xlsx`
  );
}

// ── Combobox de Cliente ────────────────────────────────────────────────────────

function ClienteCombobox({
  clientes,
  value,
  onChange,
  className,
}: {
  clientes: Cliente[];
  value: string;
  onChange: (v: string) => void;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");

  const selectedNome = value
    ? (clientes.find((c) => String(c.id) === value)?.nome ?? "")
    : "";

  const filtered = useMemo(() => {
    if (!search.trim()) return clientes;
    const q = search.toLowerCase();
    return clientes.filter((c) => c.nome.toLowerCase().includes(q));
  }, [clientes, search]);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          role="combobox"
          aria-expanded={open}
          className={cn("h-7 w-52 justify-between text-xs font-normal border", className)}
        >
          <span className="truncate">
            {selectedNome || "Todos os clientes"}
          </span>
          <ChevronsUpDown className="ml-1 h-3 w-3 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-64 p-0" align="start">
        <Command shouldFilter={false}>
          <CommandInput
            placeholder="Buscar cliente..."
            value={search}
            onValueChange={setSearch}
            className="h-8 text-xs"
          />
          <CommandList>
            <CommandEmpty className="py-2 text-xs text-center text-muted-foreground">
              Nenhum cliente encontrado.
            </CommandEmpty>
            <CommandGroup>
              <CommandItem
                value=""
                onSelect={() => { onChange(""); setSearch(""); setOpen(false); }}
                className="text-xs"
              >
                <Check className={cn("mr-2 h-3 w-3", !value ? "opacity-100" : "opacity-0")} />
                Todos os clientes
              </CommandItem>
              {filtered.map((c) => (
                <CommandItem
                  key={c.id}
                  value={String(c.id)}
                  onSelect={(v) => { onChange(v); setSearch(""); setOpen(false); }}
                  className="text-xs"
                >
                  <Check className={cn("mr-2 h-3 w-3", value === String(c.id) ? "opacity-100" : "opacity-0")} />
                  {c.nome}
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

// ── Aba Recebimentos ───────────────────────────────────────────────────────────

type SortField = keyof RelatorioRecebimentoLinha;
type SortDir = "asc" | "desc";

const GRUPO_BAR_COLORS = ["#16a34a", "#22c55e", "#4ade80", "#86efac", "#bbf7d0"];

const GrupoTooltip = ({ active, payload }: { active?: boolean; payload?: { value: number; payload: { label: string; quantidade: number } }[] }) => {
  if (!active || !payload?.length) return null;
  const d = payload[0];
  return (
    <div className="bg-card border rounded-lg shadow-lg p-3 text-sm">
      <p className="font-semibold mb-1">{d.payload.label}</p>
      <p className="text-muted-foreground">{d.payload.quantidade} fatura{d.payload.quantidade !== 1 ? "s" : ""}</p>
      <p className="font-bold text-green-700">{BRLFormatter(d.value)}</p>
    </div>
  );
};

function TabRecebimentos({ empresa }: { empresa: string }) {
  const [preset, setPreset] = useState<Preset>("mes_atual");
  const [[dataInicio, dataFim], setRange] = useState<[string, string]>(mesAtual);
  const [clienteId, setClienteId] = useState<string>("");
  const [agrupamento, setAgrupamento] = useState<"dia" | "mes" | "cliente" | "forma_pagamento">("mes");
  const [sortField, setSortField] = useState<SortField>("dataPagamento");
  const [sortDir, setSortDir] = useState<SortDir>("desc");
  const [page, setPage] = useState(0);
  const PAGE_SIZE = 50;

  const { data: clientes } = useListClientes();
  const { data, isLoading, refetch } = useGetRelatorioRecebimentos({
    dataInicio,
    dataFim,
    clienteId: clienteId ? Number(clienteId) : undefined,
    agrupamento,
  });

  function applyPreset(p: Preset) {
    setPreset(p);
    const found = PRESETS.find((x) => x.value === p);
    if (found) {
      const [i, f] = found.fn();
      setRange([i, f]);
    }
  }

  function handleSort(field: SortField) {
    if (sortField === field) setSortDir((d) => d === "asc" ? "desc" : "asc");
    else { setSortField(field); setSortDir("asc"); }
    setPage(0);
  }

  const sortedLinhas = useMemo(() => {
    if (!data?.linhas) return [];
    return [...data.linhas].sort((a, b) => {
      const va = a[sortField] ?? "";
      const vb = b[sortField] ?? "";
      const r = typeof va === "number" && typeof vb === "number"
        ? va - vb
        : String(va).localeCompare(String(vb));
      return sortDir === "asc" ? r : -r;
    });
  }, [data?.linhas, sortField, sortDir]);

  const totalPages = Math.max(1, Math.ceil(sortedLinhas.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages - 1);
  const paginatedLinhas = sortedLinhas.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE);

  function SortIcon({ field }: { field: SortField }) {
    if (sortField !== field) return <ChevronsUpDown className="h-3 w-3 opacity-40" />;
    return sortDir === "asc"
      ? <ChevronUp className="h-3 w-3 text-green-600" />
      : <ChevronDown className="h-3 w-3 text-green-600" />;
  }

  const formaPagamentoOptions = useMemo(() => {
    if (!data?.linhas) return [];
    return [...new Set(data.linhas.map((l) => l.formaPagamento).filter(Boolean))];
  }, [data?.linhas]);

  return (
    <div className="space-y-4">
      {/* ── Barra de Filtros ── */}
      <Card>
        <CardContent className="py-4">
          <div className="flex flex-wrap gap-3 items-end">
            {/* Presets */}
            <div className="flex flex-col gap-1">
              <span className="text-xs text-muted-foreground font-medium">Período</span>
              <div className="flex gap-1 flex-wrap">
                {PRESETS.map((p) => (
                  <Button
                    key={p.value}
                    variant={preset === p.value ? "default" : "outline"}
                    size="sm"
                    className="h-8 text-xs"
                    onClick={() => applyPreset(p.value)}
                  >
                    {p.label}
                  </Button>
                ))}
              </div>
            </div>

            {/* Datas customizadas */}
            <div className="flex gap-2 items-end">
              <div className="flex flex-col gap-1">
                <span className="text-xs text-muted-foreground font-medium">De</span>
                <Input
                  type="date"
                  value={dataInicio}
                  onChange={(e) => { setRange([e.target.value, dataFim]); setPreset("personalizado"); }}
                  className="h-8 text-xs w-36"
                />
              </div>
              <div className="flex flex-col gap-1">
                <span className="text-xs text-muted-foreground font-medium">Até</span>
                <Input
                  type="date"
                  value={dataFim}
                  onChange={(e) => { setRange([dataInicio, e.target.value]); setPreset("personalizado"); }}
                  className="h-8 text-xs w-36"
                />
              </div>
            </div>

            {/* Cliente — combobox com busca */}
            <div className="flex flex-col gap-1">
              <span className="text-xs text-muted-foreground font-medium">Cliente</span>
              <ClienteCombobox
                clientes={clientes ?? []}
                value={clienteId}
                onChange={(v) => { setClienteId(v); setPage(0); }}
              />
            </div>

            {/* Agrupamento */}
            <div className="flex flex-col gap-1">
              <span className="text-xs text-muted-foreground font-medium">Agrupar por</span>
              <Select value={agrupamento} onValueChange={(v) => setAgrupamento(v as typeof agrupamento)}>
                <SelectTrigger className="h-8 text-xs w-40">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="dia">Dia</SelectItem>
                  <SelectItem value="mes">Mês</SelectItem>
                  <SelectItem value="cliente">Cliente</SelectItem>
                  <SelectItem value="forma_pagamento">Forma de Pagamento</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <Button variant="ghost" size="sm" className="h-8 gap-1 text-xs" onClick={() => refetch()}>
              <RefreshCw className="h-3.5 w-3.5" />
              Atualizar
            </Button>

            {/* Export */}
            <div className="ml-auto flex gap-2">
              <Button
                variant="outline"
                size="sm"
                className="h-8 gap-1.5 text-xs"
                disabled={!data || isLoading}
                onClick={() => data && exportarPdf(data, empresa)}
              >
                <FileDown className="h-3.5 w-3.5 text-red-600" />
                PDF
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="h-8 gap-1.5 text-xs"
                disabled={!data || isLoading}
                onClick={() => data && exportarExcel(data, empresa)}
              >
                <FileSpreadsheet className="h-3.5 w-3.5 text-green-700" />
                Excel
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* ── KPI Cards ── */}
      {isLoading ? (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {Array.from({ length: 8 }).map((_, i) => <Skeleton key={i} className="h-24 w-full rounded-lg" />)}
        </div>
      ) : data ? (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            <Card className="border-green-200 bg-green-50/50">
              <CardContent className="pt-4 pb-3">
                <p className="text-xs text-muted-foreground mb-1">Total Recebido</p>
                <p className="text-xl font-bold text-green-700">{formatCurrency(data.totais.totalRecebido)}</p>
                <p className="text-xs text-muted-foreground mt-1">{data.totais.quantidadeFaturas} fatura{data.totais.quantidadeFaturas !== 1 ? "s" : ""}</p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="pt-4 pb-3">
                <p className="text-xs text-muted-foreground mb-1">Ticket Médio</p>
                <p className="text-xl font-bold">{formatCurrency(data.totais.ticketMedio)}</p>
                <p className="text-xs text-muted-foreground mt-1">por fatura</p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="pt-4 pb-3">
                <p className="text-xs text-muted-foreground mb-1">Média Diária</p>
                <p className="text-xl font-bold">{data.totais.mediaRecebimentosDia != null ? formatCurrency(data.totais.mediaRecebimentosDia) : "—"}</p>
                <p className="text-xs text-muted-foreground mt-1">no período</p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="pt-4 pb-3">
                <p className="text-xs text-muted-foreground mb-1">Maior Recebimento</p>
                <p className="text-xl font-bold">{formatCurrency(data.totais.maiorRecebimento)}</p>
                <p className="text-xs text-muted-foreground mt-1">fatura individual</p>
              </CardContent>
            </Card>
            <Card className={(data.totais.totalDescontos ?? 0) > 0 ? "border-amber-200" : ""}>
              <CardContent className="pt-4 pb-3">
                <p className="text-xs text-muted-foreground mb-1">Descontos Concedidos</p>
                <p className={cn("text-xl font-bold", (data.totais.totalDescontos ?? 0) > 0 ? "text-amber-600" : "")}>
                  {formatCurrency(data.totais.totalDescontos ?? 0)}
                </p>
                <p className="text-xs text-muted-foreground mt-1">abatimentos</p>
              </CardContent>
            </Card>
            <Card className={(data.totais.totalMultas ?? 0) + (data.totais.totalJuros ?? 0) > 0 ? "border-blue-200" : ""}>
              <CardContent className="pt-4 pb-3">
                <p className="text-xs text-muted-foreground mb-1">Multas + Juros</p>
                <p className={cn("text-xl font-bold", (data.totais.totalMultas ?? 0) + (data.totais.totalJuros ?? 0) > 0 ? "text-blue-700" : "")}>
                  {formatCurrency((data.totais.totalMultas ?? 0) + (data.totais.totalJuros ?? 0))}
                </p>
                <p className="text-xs text-muted-foreground mt-1">acrescido nas cobranças</p>
              </CardContent>
            </Card>
          </div>

          {/* ── Gráfico de Grupos + Composição ── */}
          {data.grupos.length > 0 && (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              <Card className="lg:col-span-2">
                <CardHeader className="pb-2">
                  <CardTitle className="text-base">Recebimentos por {agrupamento === "dia" ? "Dia" : agrupamento === "mes" ? "Mês" : agrupamento === "cliente" ? "Cliente" : "Forma de Pagamento"}</CardTitle>
                  <CardDescription>Valor total recebido agrupado no período selecionado</CardDescription>
                </CardHeader>
                <CardContent>
                  <ResponsiveContainer width="100%" height={240}>
                    <BarChart data={data.grupos} margin={{ top: 4, right: 8, left: 8, bottom: 4 }} barSize={agrupamento === "dia" ? 10 : 28}>
                      <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
                      <XAxis
                        dataKey="label"
                        tick={{ fontSize: 10 }}
                        tickLine={false}
                        axisLine={false}
                        interval={agrupamento === "dia" && data.grupos.length > 15 ? Math.floor(data.grupos.length / 10) : 0}
                      />
                      <YAxis tickFormatter={(v) => `R$${(v / 1000).toFixed(0)}k`} tick={{ fontSize: 10 }} tickLine={false} axisLine={false} width={52} />
                      <Tooltip content={<GrupoTooltip />} />
                      <Bar dataKey="total" radius={[4, 4, 0, 0]} fill="#16a34a" />
                    </BarChart>
                  </ResponsiveContainer>
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-base">Composição</CardTitle>
                  <CardDescription>Participação percentual por grupo</CardDescription>
                </CardHeader>
                <CardContent className="p-0">
                  <div className="divide-y max-h-64 overflow-y-auto">
                    {data.grupos.slice(0, 20).map((g, i) => (
                      <div key={g.chave} className="flex items-center gap-3 px-5 py-2.5">
                        <span className="w-4 text-xs text-muted-foreground font-mono text-right shrink-0">{i + 1}</span>
                        <div className="flex-1 min-w-0">
                          <p className="text-xs font-medium truncate">{g.label}</p>
                          <div className="mt-1 h-1 bg-muted rounded-full overflow-hidden">
                            <div className="h-full bg-green-500 rounded-full transition-all" style={{ width: `${g.percentual ?? 0}%` }} />
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <p className="text-xs font-semibold text-green-700">{formatCurrency(g.total)}</p>
                          <p className="text-[10px] text-muted-foreground">{g.percentual?.toFixed(1)}%</p>
                        </div>
                      </div>
                    ))}
                  </div>
                </CardContent>
              </Card>
            </div>
          )}

          {/* ── Informações Adicionais Sugeridas ── */}
          {formaPagamentoOptions.length > 0 && (
            <Card className="border-blue-100 bg-blue-50/30">
              <CardContent className="py-3 px-5">
                <div className="flex items-start gap-2">
                  <Info className="h-4 w-4 text-blue-600 mt-0.5 shrink-0" />
                  <div className="text-sm text-muted-foreground">
                    <span className="font-medium text-blue-700">Formas de pagamento no período: </span>
                    {formaPagamentoOptions.map((f) => (
                      <Badge key={f} variant="secondary" className="mr-1 text-xs">{f}</Badge>
                    ))}
                    {data.linhas.filter((l) => (l.diasAtraso ?? 0) > 0).length > 0 && (
                      <span className="ml-2">
                        · <span className="font-medium text-amber-700">{data.linhas.filter((l) => (l.diasAtraso ?? 0) > 0).length} fatura{data.linhas.filter((l) => (l.diasAtraso ?? 0) > 0).length !== 1 ? "s" : ""}</span> recebidas em atraso
                      </span>
                    )}
                  </div>
                </div>
              </CardContent>
            </Card>
          )}

          {/* ── Tabela Detalhada ── */}
          <Card>
            <CardHeader className="pb-2 flex flex-row items-center justify-between">
              <div>
                <CardTitle className="text-base">Detalhamento por Fatura</CardTitle>
                <CardDescription>{sortedLinhas.length} fatura{sortedLinhas.length !== 1 ? "s" : ""} no período · Clique no cabeçalho para ordenar</CardDescription>
              </div>
            </CardHeader>
            <CardContent className="p-0">
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      {[
                        { key: "dataPagamento", label: "Data Pgto" },
                        { key: "clienteNome", label: "Cliente" },
                        { key: "descricao", label: "Descrição" },
                        { key: "vencimento", label: "Vencimento" },
                        { key: "valor", label: "Valor R$" },
                        { key: "pagoR", label: "Pago R$" },
                        { key: "descontoR", label: "Desconto" },
                        { key: "multaR", label: "Multa" },
                        { key: "jurosR", label: "Juros" },
                        { key: "formaPagamento", label: "Forma Pgto" },
                        { key: "categoria", label: "Categoria" },
                        { key: "diasAtraso", label: "Atraso" },
                      ].map(({ key, label }) => (
                        <TableHead
                          key={key}
                          className="sticky top-0 bg-muted/90 text-xs cursor-pointer select-none whitespace-nowrap hover:bg-muted"
                          onClick={() => handleSort(key as SortField)}
                        >
                          <div className="flex items-center gap-1">
                            {label}
                            <SortIcon field={key as SortField} />
                          </div>
                        </TableHead>
                      ))}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {paginatedLinhas.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={12} className="h-24 text-center text-muted-foreground">
                          Nenhum recebimento encontrado no período.
                        </TableCell>
                      </TableRow>
                    ) : paginatedLinhas.map((l) => (
                      <TableRow key={l.id} className="text-xs">
                        <TableCell className="whitespace-nowrap font-medium">{formatDate(l.dataPagamento)}</TableCell>
                        <TableCell className="max-w-[160px] truncate" title={l.clienteNome}>{l.clienteNome}</TableCell>
                        <TableCell className="max-w-[140px] truncate text-muted-foreground" title={l.descricao ?? ""}>{l.descricao ?? "—"}</TableCell>
                        <TableCell className="whitespace-nowrap text-muted-foreground">{l.vencimento ? formatDate(l.vencimento) : "—"}</TableCell>
                        <TableCell className="font-mono tabular-nums text-right">{formatCurrency(l.valor)}</TableCell>
                        <TableCell className="font-mono tabular-nums text-right">
                          {l.pagoR != null ? formatCurrency(l.pagoR) : <span className="opacity-30">—</span>}
                        </TableCell>
                        <TableCell className="font-mono tabular-nums text-right">
                          {(l.descontoR ?? 0) > 0 ? <span className="text-amber-700">{formatCurrency(l.descontoR!)}</span> : <span className="opacity-30">—</span>}
                        </TableCell>
                        <TableCell className="font-mono tabular-nums text-right">
                          {(l.multaR ?? 0) > 0 ? <span className="text-blue-700">{formatCurrency(l.multaR!)}</span> : <span className="opacity-30">—</span>}
                        </TableCell>
                        <TableCell className="font-mono tabular-nums text-right">
                          {(l.jurosR ?? 0) > 0 ? <span className="text-blue-700">{formatCurrency(l.jurosR!)}</span> : <span className="opacity-30">—</span>}
                        </TableCell>
                        <TableCell>
                          {l.formaPagamento
                            ? <Badge variant="secondary" className="text-[10px] px-1.5 py-0">{l.formaPagamento}</Badge>
                            : <span className="opacity-30">—</span>}
                        </TableCell>
                        <TableCell className="text-muted-foreground">{l.categoria ?? <span className="opacity-30">—</span>}</TableCell>
                        <TableCell className="text-right">
                          {(l.diasAtraso ?? 0) > 0
                            ? <Badge variant="outline" className="text-[10px] px-1.5 py-0 text-amber-700 border-amber-300 bg-amber-50">{l.diasAtraso}d</Badge>
                            : <Badge variant="outline" className="text-[10px] px-1.5 py-0 text-green-700 border-green-300 bg-green-50">Em dia</Badge>}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>

              {/* Pagination */}
              <div className="flex items-center justify-between px-4 py-2 border-t text-xs text-muted-foreground">
                <span>
                  {sortedLinhas.length === 0
                    ? "Nenhum resultado"
                    : `${safePage * PAGE_SIZE + 1}–${Math.min((safePage + 1) * PAGE_SIZE, sortedLinhas.length)} de ${sortedLinhas.length}`}
                </span>
                <div className="flex gap-1">
                  <Button variant="ghost" size="sm" className="h-6 w-6 p-0" disabled={safePage === 0} onClick={() => setPage(0)}>«</Button>
                  <Button variant="ghost" size="sm" className="h-6 w-6 p-0" disabled={safePage === 0} onClick={() => setPage(p => Math.max(0, p - 1))}>‹</Button>
                  <span className="px-2 py-0.5">{safePage + 1} / {totalPages}</span>
                  <Button variant="ghost" size="sm" className="h-6 w-6 p-0" disabled={safePage >= totalPages - 1} onClick={() => setPage(p => Math.min(totalPages - 1, p + 1))}>›</Button>
                  <Button variant="ghost" size="sm" className="h-6 w-6 p-0" disabled={safePage >= totalPages - 1} onClick={() => setPage(totalPages - 1)}>»</Button>
                </div>
              </div>
            </CardContent>
          </Card>
        </>
      ) : (
        <Card>
          <CardContent className="py-16 text-center text-muted-foreground">
            <CalendarRange className="h-10 w-10 opacity-20 mx-auto mb-2" />
            <p>Selecione um período para gerar o relatório de recebimentos.</p>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

// ── Aba Resumo (conteúdo existente) ──────────────────────────────────────────

function TabResumo() {
  const { data, isLoading } = useGetRelatorioStats();

  const chartData = useMemo(
    () => (data?.receitaMensal ?? []).map((r) => ({ ...r, mes: shortMonth(r.mes) })),
    [data]
  );
  const agingData = useMemo(() => data?.agingBuckets ?? [], [data]);
  const rateColor =
    !data ? "text-muted-foreground"
    : data.taxaCobranca >= 70 ? "text-green-600"
    : data.taxaCobranca >= 40 ? "text-amber-500"
    : "text-destructive";

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Card>
          <CardContent className="pt-5 pb-4">
            {isLoading ? <Skeleton className="h-14 w-full" /> : (
              <div className="flex flex-col gap-1">
                <div className="flex items-center justify-between">
                  <span className="text-sm text-muted-foreground">Taxa de Cobrança</span>
                  <CheckCircle2 className={cn("h-4 w-4", rateColor)} />
                </div>
                <p className={cn("text-3xl font-bold", rateColor)}>{data?.taxaCobranca ?? 0}%</p>
                <p className="text-xs text-muted-foreground">faturas pagas / total</p>
              </div>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-5 pb-4">
            {isLoading ? <Skeleton className="h-14 w-full" /> : (
              <div className="flex flex-col gap-1">
                <div className="flex items-center justify-between">
                  <span className="text-sm text-muted-foreground">Total Recebido</span>
                  <TrendingUp className="h-4 w-4 text-green-600" />
                </div>
                <p className="text-3xl font-bold text-green-600">{formatCurrency(data?.totalRecebido ?? 0)}</p>
                <p className="text-xs text-muted-foreground">faturas pagas</p>
              </div>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-5 pb-4">
            {isLoading ? <Skeleton className="h-14 w-full" /> : (
              <div className="flex flex-col gap-1">
                <div className="flex items-center justify-between">
                  <span className="text-sm text-muted-foreground">Em Aberto</span>
                  <Banknote className="h-4 w-4 text-amber-500" />
                </div>
                <p className="text-3xl font-bold text-amber-500">{formatCurrency(data?.totalPendente ?? 0)}</p>
                <p className="text-xs text-muted-foreground">pendente + atrasado</p>
              </div>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-5 pb-4">
            {isLoading ? <Skeleton className="h-14 w-full" /> : (
              <div className="flex flex-col gap-1">
                <div className="flex items-center justify-between">
                  <span className="text-sm text-muted-foreground">Inadimplência</span>
                  <AlertCircle className="h-4 w-4 text-destructive" />
                </div>
                <p className="text-3xl font-bold text-destructive">{formatCurrency(data?.totalAtrasado ?? 0)}</p>
                <p className="text-xs text-muted-foreground">vencidas não pagas</p>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <Card className="lg:col-span-2">
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Receita Mensal</CardTitle>
            <CardDescription>Emitido vs. recebido nos últimos 12 meses</CardDescription>
          </CardHeader>
          <CardContent>
            {isLoading ? <Skeleton className="h-64 w-full" /> : (
              <ResponsiveContainer width="100%" height={260}>
                <AreaChart data={chartData} margin={{ top: 4, right: 8, left: 8, bottom: 0 }}>
                  <defs>
                    <linearGradient id="gradEmitido" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor={STATUS_COLORS.emitido} stopOpacity={0.15} />
                      <stop offset="95%" stopColor={STATUS_COLORS.emitido} stopOpacity={0} />
                    </linearGradient>
                    <linearGradient id="gradRecebido" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor={STATUS_COLORS.recebido} stopOpacity={0.25} />
                      <stop offset="95%" stopColor={STATUS_COLORS.recebido} stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                  <XAxis dataKey="mes" tick={{ fontSize: 11 }} tickLine={false} axisLine={false} />
                  <YAxis tickFormatter={(v) => `R$${(v / 1000).toFixed(0)}k`} tick={{ fontSize: 11 }} tickLine={false} axisLine={false} width={52} />
                  <Tooltip content={<CustomTooltip />} />
                  <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12 }} />
                  <Area type="monotone" dataKey="emitido" name="emitido" stroke={STATUS_COLORS.emitido} strokeWidth={2} fill="url(#gradEmitido)" dot={false} />
                  <Area type="monotone" dataKey="recebido" name="recebido" stroke={STATUS_COLORS.recebido} strokeWidth={2} fill="url(#gradRecebido)" dot={false} />
                </AreaChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Aging de Inadimplência</CardTitle>
            <CardDescription>Faturas vencidas por faixa de dias</CardDescription>
          </CardHeader>
          <CardContent>
            {isLoading ? <Skeleton className="h-64 w-full" /> : agingData.every((b) => b.count === 0) ? (
              <div className="h-64 flex flex-col items-center justify-center text-muted-foreground gap-2">
                <CheckCircle2 className="h-10 w-10 text-green-500 opacity-60" />
                <p className="text-sm">Nenhuma inadimplência!</p>
              </div>
            ) : (
              <ResponsiveContainer width="100%" height={260}>
                <PieChart>
                  <Pie data={agingData} dataKey="valor" nameKey="faixa" cx="50%" cy="45%" outerRadius={80} innerRadius={44} paddingAngle={2}>
                    {agingData.map((_, i) => <Cell key={i} fill={AGING_COLORS[i % AGING_COLORS.length]} />)}
                  </Pie>
                  <Tooltip content={<AgingTooltip />} />
                  <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 11 }} formatter={(value) => value} />
                </PieChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Volume por Faixa</CardTitle>
            <CardDescription>Valor total vencido por faixa de atraso</CardDescription>
          </CardHeader>
          <CardContent>
            {isLoading ? <Skeleton className="h-52 w-full" /> : (
              <ResponsiveContainer width="100%" height={210}>
                <BarChart data={agingData} margin={{ top: 4, right: 4, left: 4, bottom: 0 }} barSize={28}>
                  <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
                  <XAxis dataKey="faixa" tick={{ fontSize: 10 }} tickLine={false} axisLine={false} />
                  <YAxis tickFormatter={(v) => `R$${(v / 1000).toFixed(0)}k`} tick={{ fontSize: 10 }} tickLine={false} axisLine={false} width={44} />
                  <Tooltip content={<AgingTooltip />} />
                  <Bar dataKey="valor" radius={[4, 4, 0, 0]}>
                    {agingData.map((_, i) => <Cell key={i} fill={AGING_COLORS[i % AGING_COLORS.length]} />)}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>
        <Card className="lg:col-span-2">
          <CardHeader className="pb-2">
            <CardTitle className="text-base flex items-center gap-2">
              <Users className="h-4 w-4 text-muted-foreground" /> Top Devedores
            </CardTitle>
            <CardDescription>Clientes com maior valor vencido em aberto</CardDescription>
          </CardHeader>
          <CardContent className="p-0">
            {isLoading ? (
              <div className="p-6 space-y-2">{Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-9 w-full" />)}</div>
            ) : !data?.topDevedores.length ? (
              <div className="h-52 flex flex-col items-center justify-center text-muted-foreground gap-2">
                <CheckCircle2 className="h-10 w-10 text-green-500 opacity-60" />
                <p className="text-sm">Nenhum devedor em atraso!</p>
              </div>
            ) : (
              <div className="divide-y">
                {data.topDevedores.map((d, i) => {
                  const maxVal = data.topDevedores[0].totalDevido;
                  const pct = maxVal > 0 ? (d.totalDevido / maxVal) * 100 : 0;
                  return (
                    <div key={d.clienteId} className="flex items-center gap-3 px-6 py-3">
                      <span className="w-5 text-xs text-muted-foreground font-mono text-right">{i + 1}</span>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium truncate">{d.clienteNome}</p>
                        <div className="mt-1 h-1.5 bg-muted rounded-full overflow-hidden">
                          <div className="h-full bg-destructive/70 rounded-full transition-all" style={{ width: `${pct}%` }} />
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="text-sm font-semibold text-destructive">{formatCurrency(d.totalDevido)}</p>
                        <p className="text-xs text-muted-foreground">{d.quantidadeFaturas} fatura{d.quantidadeFaturas !== 1 ? "s" : ""}</p>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

// ── Exportações InfinitePay Baixas ─────────────────────────────────────────────

function exportarPdfBaixas(dados: InfinitepayBaixasResponse, empresa: string) {
  const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
  doc.setFontSize(16);
  doc.setTextColor(109, 40, 217);
  doc.text("Relatório de Baixas InfinitePay", 14, 18);
  doc.setFontSize(9);
  doc.setTextColor(100, 100, 100);
  doc.text(empresa, 14, 25);
  doc.text(
    `Período: ${formatDate(dados.dataInicio)} a ${formatDate(dados.dataFim)}  |  Emitido em: ${new Date().toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" })}`,
    14, 30
  );

  autoTable(doc, {
    startY: 36,
    head: [["Total Recebido", "Qtd. Baixas", "Ticket Médio", ...dados.totais.porMetodo.map((m) => m.label)]],
    body: [[
      formatCurrency(dados.totais.totalRecebido),
      String(dados.totais.quantidadeBaixas),
      formatCurrency(dados.totais.ticketMedio),
      ...dados.totais.porMetodo.map((m) => `${formatCurrency(m.total)} (${m.count}x)`),
    ]],
    theme: "grid",
    headStyles: { fillColor: [109, 40, 217], fontSize: 7, cellPadding: 2 },
    bodyStyles: { fontSize: 8, fontStyle: "bold" },
  });

  const lastY = (doc as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY ?? 60;
  autoTable(doc, {
    startY: lastY + 8,
    head: [["Data Pagamento", "Cliente", "Pedido/Descrição", "Vencimento", "Valor R$", "Pago R$", "Método", "Dias Atraso"]],
    body: dados.linhas.map((l) => [
      formatDate(l.dataPagamento),
      l.clienteNome,
      l.numeroPedido ? `#${l.numeroPedido}` : (l.descricao ?? "—"),
      l.vencimento ? formatDate(l.vencimento) : "—",
      formatCurrency(l.valor),
      l.pagoR != null ? formatCurrency(l.pagoR) : "—",
      l.captureMethodLabel,
      l.diasAtraso > 0 ? `${l.diasAtraso}d` : "Em dia",
    ]),
    theme: "striped",
    headStyles: { fillColor: [109, 40, 217], fontSize: 7, cellPadding: 1.5 },
    bodyStyles: { fontSize: 7 },
    columnStyles: { 1: { cellWidth: 40 }, 2: { cellWidth: 35 } },
  });

  const total = doc.getNumberOfPages();
  for (let i = 1; i <= total; i++) {
    doc.setPage(i);
    doc.setFontSize(7);
    doc.setTextColor(150, 150, 150);
    doc.text(`Página ${i} de ${total}  —  Gerado por CobraWhats`, 14, doc.internal.pageSize.height - 5);
  }
  doc.save(`infinitepay_baixas_${dados.dataInicio}_${dados.dataFim}.pdf`);
}

async function exportarExcelBaixas(dados: InfinitepayBaixasResponse, empresa: string) {
  type ExcelRow = Record<string, string | number>;
  const resumoRows: ExcelRow[] = [
    { Empresa: empresa, Período: `${formatDate(dados.dataInicio)} a ${formatDate(dados.dataFim)}`, "Emitido em": new Date().toLocaleDateString("pt-BR") },
    {},
    { "Total Recebido": dados.totais.totalRecebido, "Qtd. Baixas": dados.totais.quantidadeBaixas, "Ticket Médio": dados.totais.ticketMedio },
  ];
  const detalheRows: ExcelRow[] = dados.linhas.map((l) => ({
    "Data Pagamento": l.dataPagamento,
    "Cliente": l.clienteNome,
    "Pedido": l.numeroPedido ?? "",
    "Descrição": l.descricao ?? "",
    "Vencimento": l.vencimento,
    "Valor R$": l.valor,
    "Pago R$": l.pagoR ?? l.valor,
    "Método": l.captureMethodLabel,
    "Dias Atraso": l.diasAtraso,
  }));
  function makeSchema(rows: ExcelRow[]) {
    if (!rows.length) return [];
    return Object.keys(rows[0]).map((key) => ({
      header: key,
      cell: (row: ExcelRow) => row[key] != null ? String(row[key]) : "",
      width: 20,
    }));
  }
  const allRows: ExcelRow[] = [...resumoRows, { "": "--- DETALHAMENTO ---" }, ...detalheRows];
  const schema = makeSchema(detalheRows.length > 0 ? detalheRows : resumoRows);
  await writeXlsxFile(allRows, { columns: schema }).toFile(
    `infinitepay_baixas_${dados.dataInicio}_${dados.dataFim}.xlsx`
  );
}

// ── Tab: Baixas InfinitePay ────────────────────────────────────────────────────

const METHOD_COLORS: Record<string, string> = {
  pix:         "bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300",
  credit:      "bg-green-100 text-green-700 dark:bg-green-900/40 dark:text-green-300",
  credit_card: "bg-green-100 text-green-700 dark:bg-green-900/40 dark:text-green-300",
  debit:       "bg-violet-100 text-violet-700 dark:bg-violet-900/40 dark:text-violet-300",
  debit_card:  "bg-violet-100 text-violet-700 dark:bg-violet-900/40 dark:text-violet-300",
};

function TabBaixasInfinitepay({ empresa }: { empresa: string }) {
  const [[dataInicio, dataFim], setRange] = useState<[string, string]>(mesAtual);
  const [preset, setPreset] = useState<Preset>("mes_atual");

  const { data, isLoading, refetch } = useGetInfinitepayBaixas({ dataInicio, dataFim });

  function handlePreset(p: Preset) {
    setPreset(p);
    if (p !== "personalizado") {
      const pObj = PRESETS.find((x) => x.value === p);
      if (pObj) setRange(pObj.fn());
    }
  }

  const linhas: InfinitepayBaixaLinha[] = data?.linhas ?? [];
  const totais = data?.totais;

  return (
    <div className="space-y-4">
      {/* Filtros */}
      <Card>
        <CardContent className="pt-4 pb-3">
          <div className="flex flex-wrap items-center gap-2">
            <Filter className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
            <Select value={preset} onValueChange={(v) => handlePreset(v as Preset)}>
              <SelectTrigger className="h-7 w-36 text-xs">
                <SelectValue placeholder="Período" />
              </SelectTrigger>
              <SelectContent>
                {PRESETS.map((p) => <SelectItem key={p.value} value={p.value} className="text-xs">{p.label}</SelectItem>)}
                <SelectItem value="personalizado" className="text-xs">Personalizado</SelectItem>
              </SelectContent>
            </Select>
            <CalendarRange className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
            <Input type="date" value={dataInicio} onChange={(e) => { setRange([e.target.value, dataFim]); setPreset("personalizado"); }} className="h-7 w-36 text-xs" />
            <span className="text-xs text-muted-foreground">até</span>
            <Input type="date" value={dataFim}    onChange={(e) => { setRange([dataInicio, e.target.value]); setPreset("personalizado"); }} className="h-7 w-36 text-xs" />
            <Button variant="outline" size="sm" className="h-7 gap-1.5 text-xs ml-auto" onClick={() => refetch()}>
              <RefreshCw className="h-3 w-3" /> Atualizar
            </Button>
            {data && (
              <>
                <Button variant="outline" size="sm" className="h-7 gap-1.5 text-xs" onClick={() => exportarPdfBaixas(data, empresa)}>
                  <FileDown className="h-3 w-3" /> PDF
                </Button>
                <Button variant="outline" size="sm" className="h-7 gap-1.5 text-xs" onClick={() => exportarExcelBaixas(data, empresa)}>
                  <FileSpreadsheet className="h-3 w-3" /> Excel
                </Button>
              </>
            )}
          </div>
        </CardContent>
      </Card>

      {/* KPIs */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <Card>
          <CardContent className="pt-4 pb-3">
            <p className="text-xs text-muted-foreground mb-1">Total Recebido</p>
            {isLoading ? <Skeleton className="h-7 w-28" /> : (
              <p className="text-2xl font-bold text-violet-600 dark:text-violet-400">{formatCurrency(totais?.totalRecebido ?? 0)}</p>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-4 pb-3">
            <p className="text-xs text-muted-foreground mb-1">Qtd. Baixas</p>
            {isLoading ? <Skeleton className="h-7 w-16" /> : (
              <p className="text-2xl font-bold">{totais?.quantidadeBaixas ?? 0}</p>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-4 pb-3">
            <p className="text-xs text-muted-foreground mb-1">Ticket Médio</p>
            {isLoading ? <Skeleton className="h-7 w-24" /> : (
              <p className="text-2xl font-bold">{formatCurrency(totais?.ticketMedio ?? 0)}</p>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-4 pb-3">
            <p className="text-xs text-muted-foreground mb-2 flex items-center gap-1.5">
              <CreditCard className="h-3 w-3" /> Por Método
            </p>
            {isLoading ? <Skeleton className="h-7 w-full" /> : (
              <div className="flex flex-wrap gap-1">
                {(totais?.porMetodo ?? []).map((m) => (
                  <span key={m.method} className={cn("text-xs font-medium px-2 py-0.5 rounded-full", METHOD_COLORS[m.method.toLowerCase()] ?? "bg-muted text-muted-foreground")}>
                    {m.label} · {m.count}x · {formatCurrency(m.total)}
                  </span>
                ))}
                {!totais?.porMetodo?.length && <span className="text-xs text-muted-foreground">—</span>}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Tabela */}
      <Card>
        <CardHeader className="pb-2 pt-4">
          <CardTitle className="text-sm font-semibold flex items-center gap-2">
            <Zap className="h-4 w-4 text-violet-500" />
            Baixas automáticas via InfinitePay
            {!isLoading && <span className="text-xs font-normal text-muted-foreground">({linhas.length} registro{linhas.length !== 1 ? "s" : ""})</span>}
          </CardTitle>
          <CardDescription className="text-xs">Faturas marcadas como pagas automaticamente via webhook InfinitePay no período.</CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          {isLoading ? (
            <div className="p-6 space-y-2">{Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-8 w-full" />)}</div>
          ) : linhas.length === 0 ? (
            <div className="text-center py-12 text-muted-foreground text-sm">Nenhuma baixa automática InfinitePay no período.</div>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="text-xs">Data Pagamento</TableHead>
                    <TableHead className="text-xs">Cliente</TableHead>
                    <TableHead className="text-xs">Pedido / Descrição</TableHead>
                    <TableHead className="text-xs">Vencimento</TableHead>
                    <TableHead className="text-xs text-right">Valor R$</TableHead>
                    <TableHead className="text-xs text-right">Pago R$</TableHead>
                    <TableHead className="text-xs">Método</TableHead>
                    <TableHead className="text-xs text-right">Atraso</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {linhas.map((l) => (
                    <TableRow key={l.id}>
                      <TableCell className="text-xs font-medium">{formatDate(l.dataPagamento)}</TableCell>
                      <TableCell className="text-xs max-w-[160px] truncate">{l.clienteNome}</TableCell>
                      <TableCell className="text-xs text-muted-foreground max-w-[140px] truncate">
                        {l.numeroPedido ? `#${l.numeroPedido}` : (l.descricao ?? "—")}
                      </TableCell>
                      <TableCell className="text-xs">{l.vencimento ? formatDate(l.vencimento) : "—"}</TableCell>
                      <TableCell className="text-xs font-mono tabular-nums text-right">{formatCurrency(l.valor)}</TableCell>
                      <TableCell className="text-xs font-mono tabular-nums text-right font-semibold">
                        {l.pagoR != null ? formatCurrency(l.pagoR) : formatCurrency(l.valor)}
                      </TableCell>
                      <TableCell>
                        <span className={cn("text-xs font-medium px-2 py-0.5 rounded-full", METHOD_COLORS[l.captureMethod.toLowerCase()] ?? "bg-muted text-muted-foreground")}>
                          {l.captureMethodLabel}
                        </span>
                      </TableCell>
                      <TableCell className="text-xs text-right">
                        {l.diasAtraso > 0
                          ? <span className="text-orange-600 dark:text-orange-400 font-medium">{l.diasAtraso}d</span>
                          : <span className="text-green-600 dark:text-green-400">Em dia</span>}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

// ── Página principal ──────────────────────────────────────────────────────────

export default function Relatorios() {
  const { data: config } = useGetConfiguracoes();
  const empresa = config?.nomeEmpresa ?? "Minha Empresa";

  return (
    <div className="flex flex-col gap-4 animate-in fade-in duration-500 overflow-y-auto flex-1 min-h-0">
      <div>
        <h2 className="text-3xl font-bold tracking-tight">Relatórios</h2>
        <p className="text-muted-foreground">Análise financeira, performance de cobrança e relatório de recebimentos.</p>
      </div>

      <Tabs defaultValue="recebimentos" className="flex-1 flex flex-col gap-4">
        <TabsList className="w-fit">
          <TabsTrigger value="recebimentos" className="gap-1.5">
            <Receipt className="h-3.5 w-3.5" />
            Recebimentos
          </TabsTrigger>
          <TabsTrigger value="infinitepay" className="gap-1.5">
            <Zap className="h-3.5 w-3.5" />
            Baixas InfinitePay
          </TabsTrigger>
          <TabsTrigger value="resumo" className="gap-1.5">
            <TrendingUp className="h-3.5 w-3.5" />
            Resumo Geral
          </TabsTrigger>
        </TabsList>

        <TabsContent value="recebimentos" className="flex-1">
          <TabRecebimentos empresa={empresa} />
        </TabsContent>

        <TabsContent value="infinitepay" className="flex-1">
          <TabBaixasInfinitepay empresa={empresa} />
        </TabsContent>

        <TabsContent value="resumo">
          <TabResumo />
        </TabsContent>
      </Tabs>
    </div>
  );
}
