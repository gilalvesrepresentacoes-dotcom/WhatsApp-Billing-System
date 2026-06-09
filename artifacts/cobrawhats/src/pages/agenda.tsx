import { useState, useMemo, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  useListarVisitas,
  useCriarVisita,
  useAtualizarVisita,
  useExcluirVisita,
  useImportarVisitasExcel,
  useListClientes,
  getListarVisitasQueryKey,
  type Visita,
} from "@workspace/api-client-react";
import { formatDate } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { useToast } from "@/hooks/use-toast";
import {
  Calendar,
  Plus,
  Search,
  Filter,
  Upload,
  CheckCircle2,
  Clock,
  XCircle,
  Phone,
  Mail,
  Users,
  MessageCircle,
  Pencil,
  Trash2,
  Loader2,
  AlertCircle,
  FileSpreadsheet,
  ChevronDown,
  X,
  CalendarDays,
  User,
  StickyNote,
} from "lucide-react";
import { cn } from "@/lib/utils";

// ── Types ──────────────────────────────────────────────────────────────────────

type VisitaTipo = "visita" | "ligacao" | "email" | "reuniao" | "whatsapp" | "outro";
type VisitaStatus = "pendente" | "realizado" | "cancelado";

const TIPO_LABELS: Record<VisitaTipo, string> = {
  visita: "Visita",
  ligacao: "Ligação",
  email: "E-mail",
  reuniao: "Reunião",
  whatsapp: "WhatsApp",
  outro: "Outro",
};

const TIPO_ICONS: Record<VisitaTipo, React.ElementType> = {
  visita: Users,
  ligacao: Phone,
  email: Mail,
  reuniao: CalendarDays,
  whatsapp: MessageCircle,
  outro: Calendar,
};

const STATUS_LABELS: Record<VisitaStatus, string> = {
  pendente: "Pendente",
  realizado: "Realizado",
  cancelado: "Cancelado",
};

const STATUS_COLORS: Record<VisitaStatus, string> = {
  pendente: "bg-yellow-100 text-yellow-800 border-yellow-200",
  realizado: "bg-green-100 text-green-800 border-green-200",
  cancelado: "bg-red-100 text-red-800 border-red-200",
};

const TIPO_COLORS: Record<VisitaTipo, string> = {
  visita: "bg-blue-100 text-blue-800 border-blue-200",
  ligacao: "bg-purple-100 text-purple-800 border-purple-200",
  email: "bg-orange-100 text-orange-800 border-orange-200",
  reuniao: "bg-indigo-100 text-indigo-800 border-indigo-200",
  whatsapp: "bg-green-100 text-green-800 border-green-200",
  outro: "bg-gray-100 text-gray-800 border-gray-200",
};

// ── Helpers ────────────────────────────────────────────────────────────────────

function formatDateBR(d: string | null | undefined): string {
  if (!d) return "—";
  const [y, m, day] = d.split("-");
  return `${day}/${m}/${y}`;
}

function today(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

// ── Modal de Criação/Edição ────────────────────────────────────────────────────

interface VisitaFormData {
  clienteId: string;
  data: string;
  hora: string;
  tipo: VisitaTipo;
  status: VisitaStatus;
  vendedor: string;
  observacao: string;
}

function VisitaModal({
  visita,
  onClose,
  onSaved,
}: {
  visita?: Visita | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { toast } = useToast();
  const isEdit = !!visita;

  const { data: clientes } = useListClientes();
  const criarVisita = useCriarVisita();
  const atualizarVisita = useAtualizarVisita();

  const [form, setForm] = useState<VisitaFormData>({
    clienteId: visita ? String(visita.clienteId) : "",
    data: visita?.data ?? today(),
    hora: visita?.hora ?? "",
    tipo: (visita?.tipo as VisitaTipo) ?? "visita",
    status: (visita?.status as VisitaStatus) ?? "pendente",
    vendedor: visita?.vendedor ?? "",
    observacao: visita?.observacao ?? "",
  });

  const clienteNome = useMemo(() => {
    if (!form.clienteId) return "";
    const cl = clientes?.find((c) => String(c.id) === form.clienteId);
    return cl?.nome ?? "";
  }, [clientes, form.clienteId]);

  const [busca, setBusca] = useState(visita?.clienteNome ?? "");
  const [showSugest, setShowSugest] = useState(false);

  const sugestoes = useMemo(() => {
    if (!busca.trim() || !clientes) return [];
    const q = busca.toLowerCase();
    return clientes.filter((c) => c.nome.toLowerCase().includes(q) || c.fantasia?.toLowerCase().includes(q)).slice(0, 8);
  }, [busca, clientes]);

  const saving = criarVisita.isPending || atualizarVisita.isPending;

  async function handleSalvar() {
    if (!form.clienteId) {
      toast({ title: "Selecione um cliente", variant: "destructive" });
      return;
    }
    if (!form.data) {
      toast({ title: "Informe a data", variant: "destructive" });
      return;
    }
    try {
      if (isEdit && visita) {
        await atualizarVisita.mutateAsync({
          id: visita.id,
          data: {
            data: form.data,
            hora: form.hora || null,
            tipo: form.tipo,
            status: form.status,
            vendedor: form.vendedor || null,
            observacao: form.observacao || null,
          },
        });
        toast({ title: "Visita atualizada!" });
      } else {
        await criarVisita.mutateAsync({
          data: {
            clienteId: Number(form.clienteId),
            clienteNome,
            data: form.data,
            hora: form.hora || null,
            tipo: form.tipo,
            status: form.status,
            vendedor: form.vendedor || null,
            observacao: form.observacao || null,
          },
        });
        toast({ title: "Visita registrada!" });
      }
      onSaved();
      onClose();
    } catch {
      toast({ title: "Erro ao salvar visita", variant: "destructive" });
    }
  }

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{isEdit ? "Editar Visita" : "Nova Visita / Atividade"}</DialogTitle>
        </DialogHeader>

        <div className="space-y-4 py-2">
          {/* Cliente */}
          {!isEdit && (
            <div className="relative">
              <label className="text-sm font-medium text-foreground mb-1 block">Cliente *</label>
              <Input
                placeholder="Buscar cliente..."
                value={busca}
                onChange={(e) => {
                  setBusca(e.target.value);
                  setShowSugest(true);
                  if (!e.target.value) setForm((f) => ({ ...f, clienteId: "" }));
                }}
                onFocus={() => setShowSugest(true)}
              />
              {showSugest && sugestoes.length > 0 && (
                <div className="absolute z-50 mt-1 w-full bg-popover border rounded-md shadow-lg max-h-48 overflow-y-auto">
                  {sugestoes.map((c) => (
                    <button
                      key={c.id}
                      className="w-full text-left px-3 py-2 hover:bg-accent text-sm"
                      onMouseDown={() => {
                        setForm((f) => ({ ...f, clienteId: String(c.id) }));
                        setBusca(c.nome);
                        setShowSugest(false);
                      }}
                    >
                      <span className="font-medium">{c.nome}</span>
                      {c.fantasia && <span className="text-muted-foreground ml-2 text-xs">{c.fantasia}</span>}
                    </button>
                  ))}
                </div>
              )}
              {form.clienteId && (
                <p className="text-xs text-muted-foreground mt-1">✓ {clienteNome}</p>
              )}
            </div>
          )}

          {/* Data e Hora */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-sm font-medium text-foreground mb-1 block">Data *</label>
              <Input
                type="date"
                value={form.data}
                onChange={(e) => setForm((f) => ({ ...f, data: e.target.value }))}
              />
            </div>
            <div>
              <label className="text-sm font-medium text-foreground mb-1 block">Hora</label>
              <Input
                type="time"
                value={form.hora}
                onChange={(e) => setForm((f) => ({ ...f, hora: e.target.value }))}
              />
            </div>
          </div>

          {/* Tipo e Status */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-sm font-medium text-foreground mb-1 block">Tipo</label>
              <Select value={form.tipo} onValueChange={(v) => setForm((f) => ({ ...f, tipo: v as VisitaTipo }))}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(Object.keys(TIPO_LABELS) as VisitaTipo[]).map((t) => (
                    <SelectItem key={t} value={t}>{TIPO_LABELS[t]}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <label className="text-sm font-medium text-foreground mb-1 block">Status</label>
              <Select value={form.status} onValueChange={(v) => setForm((f) => ({ ...f, status: v as VisitaStatus }))}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(Object.keys(STATUS_LABELS) as VisitaStatus[]).map((s) => (
                    <SelectItem key={s} value={s}>{STATUS_LABELS[s]}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          {/* Vendedor */}
          <div>
            <label className="text-sm font-medium text-foreground mb-1 block">Vendedor / Responsável</label>
            <Input
              placeholder="Nome do vendedor"
              value={form.vendedor}
              onChange={(e) => setForm((f) => ({ ...f, vendedor: e.target.value }))}
            />
          </div>

          {/* Observação */}
          <div>
            <label className="text-sm font-medium text-foreground mb-1 block">Observação</label>
            <Textarea
              placeholder="Detalhes, resultado da visita..."
              rows={3}
              value={form.observacao}
              onChange={(e) => setForm((f) => ({ ...f, observacao: e.target.value }))}
            />
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={saving}>Cancelar</Button>
          <Button onClick={handleSalvar} disabled={saving}>
            {saving && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
            {isEdit ? "Salvar" : "Registrar"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ── Modal de Importação Excel ──────────────────────────────────────────────────

function ImportarModal({ onClose, onImported }: { onClose: () => void; onImported: () => void }) {
  const { toast } = useToast();
  const importar = useImportarVisitasExcel();
  const fileRef = useRef<HTMLInputElement>(null);
  const [arquivo, setArquivo] = useState<{ base64: string; nome: string } | null>(null);
  const [resultado, setResultado] = useState<{
    inseridos: number; ignorados: number; erros: number; linhasProcessadas: number;
    detalhesErros?: { linha?: number; erro?: string }[];
  } | null>(null);

  async function handleFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const b64 = (reader.result as string).split(",")[1];
      setArquivo({ base64: b64, nome: file.name });
      setResultado(null);
    };
    reader.readAsDataURL(file);
  }

  async function handleImportar() {
    if (!arquivo) return;
    try {
      const res = await importar.mutateAsync({
        data: { dados: arquivo.base64, nomeArquivo: arquivo.nome },
      });
      setResultado(res);
      if (res.inseridos > 0) {
        toast({ title: `${res.inseridos} visita(s) importada(s) com sucesso!` });
        onImported();
      }
    } catch {
      toast({ title: "Erro ao importar planilha", variant: "destructive" });
    }
  }

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <FileSpreadsheet className="w-5 h-5 text-green-600" />
            Importar Visitas por Planilha
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-4 py-2">
          <Alert>
            <AlertCircle className="h-4 w-4" />
            <AlertDescription className="text-xs space-y-1">
              <p><strong>Colunas reconhecidas automaticamente:</strong></p>
              <p className="font-mono bg-muted rounded px-1 py-0.5 text-[11px]">
                cliente / cliente_nome · cliente_id · data / data_visita · hora · tipo · status · vendedor · observacao
              </p>
              <p className="mt-1">Formatos de data: <code>dd/mm/aaaa</code>, <code>dd/mm/aa</code>, <code>aaaa-mm-dd</code>, número serial Excel.</p>
              <p>Formatos de arquivo: <strong>.xlsx, .xls, .csv</strong></p>
            </AlertDescription>
          </Alert>

          <div
            className="border-2 border-dashed rounded-lg p-6 text-center cursor-pointer hover:bg-accent/50 transition-colors"
            onClick={() => fileRef.current?.click()}
          >
            <input ref={fileRef} type="file" accept=".xlsx,.xls,.csv" className="hidden" onChange={handleFile} />
            {arquivo ? (
              <div className="space-y-1">
                <FileSpreadsheet className="w-8 h-8 mx-auto text-green-600" />
                <p className="font-medium text-sm">{arquivo.nome}</p>
                <p className="text-xs text-muted-foreground">Clique para trocar</p>
              </div>
            ) : (
              <div className="space-y-1">
                <Upload className="w-8 h-8 mx-auto text-muted-foreground" />
                <p className="font-medium text-sm">Clique para selecionar a planilha</p>
                <p className="text-xs text-muted-foreground">.xlsx, .xls, .csv</p>
              </div>
            )}
          </div>

          {resultado && (
            <div className="rounded-lg border p-3 space-y-2">
              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="bg-green-50 rounded p-2">
                  <p className="text-2xl font-bold text-green-700">{resultado.inseridos}</p>
                  <p className="text-xs text-green-600">Inseridas</p>
                </div>
                <div className="bg-yellow-50 rounded p-2">
                  <p className="text-2xl font-bold text-yellow-700">{resultado.ignorados}</p>
                  <p className="text-xs text-yellow-600">Ignoradas</p>
                </div>
                <div className="bg-red-50 rounded p-2">
                  <p className="text-2xl font-bold text-red-700">{resultado.erros}</p>
                  <p className="text-xs text-red-600">Erros</p>
                </div>
              </div>
              <p className="text-xs text-muted-foreground text-center">{resultado.linhasProcessadas} linha(s) processada(s)</p>
              {resultado.detalhesErros && resultado.detalhesErros.length > 0 && (
                <div className="max-h-32 overflow-y-auto space-y-1">
                  {resultado.detalhesErros.map((e, i) => (
                    <p key={i} className="text-xs text-red-600">Linha {e.linha}: {e.erro}</p>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        <DialogFooter className="flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <a
            href="/api/visitas/importar/template"
            download="template_visitas_crm.xlsx"
            className="inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground transition-colors"
          >
            <FileSpreadsheet className="h-3.5 w-3.5 text-green-600" />
            Baixar planilha modelo
          </a>
          <div className="flex gap-2">
            <Button variant="outline" onClick={onClose}>Fechar</Button>
            <Button onClick={handleImportar} disabled={!arquivo || importar.isPending}>
              {importar.isPending && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
              Importar
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ── Página Principal ───────────────────────────────────────────────────────────

export default function Agenda() {
  const { toast } = useToast();
  const qc = useQueryClient();

  const [busca, setBusca] = useState("");
  const [filtroStatus, setFiltroStatus] = useState<VisitaStatus | "">("");
  const [filtroTipo, setFiltroTipo] = useState<VisitaTipo | "">("");
  const [filtroDataInicio, setFiltroDataInicio] = useState("");
  const [filtroDataFim, setFiltroDataFim] = useState("");
  const [mostrarFiltros, setMostrarFiltros] = useState(false);

  const [modalVisita, setModalVisita] = useState<"novo" | Visita | null>(null);
  const [modalImportar, setModalImportar] = useState(false);
  const [confirmExcluir, setConfirmExcluir] = useState<Visita | null>(null);

  const queryParams = {
    ...(filtroStatus ? { status: filtroStatus } : {}),
    ...(filtroTipo ? { tipo: filtroTipo } : {}),
    ...(filtroDataInicio ? { dataInicio: filtroDataInicio } : {}),
    ...(filtroDataFim ? { dataFim: filtroDataFim } : {}),
  };

  const { data: visitas, isLoading } = useListarVisitas(queryParams);
  const excluirVisita = useExcluirVisita();
  const atualizarVisita = useAtualizarVisita();

  function invalidate() {
    qc.invalidateQueries({ queryKey: getListarVisitasQueryKey() });
  }

  // Filtro de busca por texto (cliente/vendedor/obs)
  const visitasFiltradas = useMemo(() => {
    if (!visitas) return [];
    if (!busca.trim()) return visitas;
    const q = busca.toLowerCase();
    return visitas.filter(
      (v) =>
        v.clienteNome.toLowerCase().includes(q) ||
        v.vendedor?.toLowerCase().includes(q) ||
        v.observacao?.toLowerCase().includes(q),
    );
  }, [visitas, busca]);

  // Agrupar por data
  const agrupadoPorData = useMemo(() => {
    const groups: Record<string, Visita[]> = {};
    for (const v of visitasFiltradas) {
      if (!groups[v.data]) groups[v.data] = [];
      groups[v.data].push(v);
    }
    return Object.entries(groups).sort(([a], [b]) => b.localeCompare(a));
  }, [visitasFiltradas]);

  async function handleExcluir(v: Visita) {
    try {
      await excluirVisita.mutateAsync({ id: v.id });
      toast({ title: "Visita excluída" });
      invalidate();
    } catch {
      toast({ title: "Erro ao excluir", variant: "destructive" });
    }
    setConfirmExcluir(null);
  }

  async function handleAlterarStatus(v: Visita, novoStatus: VisitaStatus) {
    try {
      await atualizarVisita.mutateAsync({ id: v.id, data: { status: novoStatus } });
      toast({ title: `Status alterado para "${STATUS_LABELS[novoStatus]}"` });
      invalidate();
    } catch {
      toast({ title: "Erro ao alterar status", variant: "destructive" });
    }
  }

  const temFiltros = !!(filtroStatus || filtroTipo || filtroDataInicio || filtroDataFim);

  // Contadores
  const total = visitas?.length ?? 0;
  const pendentes = visitas?.filter((v) => v.status === "pendente").length ?? 0;
  const realizados = visitas?.filter((v) => v.status === "realizado").length ?? 0;

  return (
    <div className="p-4 md:p-6 space-y-5 max-w-5xl mx-auto">
      {/* Cabeçalho */}
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-foreground flex items-center gap-2">
            <Calendar className="w-6 h-6 text-primary" />
            Agenda de Visitas
          </h1>
          <p className="text-sm text-muted-foreground mt-0.5">Registro de visitas, ligações e atividades por cliente</p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={() => setModalImportar(true)}>
            <Upload className="w-4 h-4 mr-1.5" />
            Importar
          </Button>
          <Button size="sm" onClick={() => setModalVisita("novo")}>
            <Plus className="w-4 h-4 mr-1.5" />
            Nova Visita
          </Button>
        </div>
      </div>

      {/* Cards de resumo */}
      <div className="grid grid-cols-3 gap-3">
        <div className="rounded-lg border bg-card p-3">
          <p className="text-xs text-muted-foreground">Total</p>
          <p className="text-2xl font-bold">{total}</p>
        </div>
        <div className="rounded-lg border bg-yellow-50 border-yellow-200 p-3">
          <p className="text-xs text-yellow-700">Pendentes</p>
          <p className="text-2xl font-bold text-yellow-800">{pendentes}</p>
        </div>
        <div className="rounded-lg border bg-green-50 border-green-200 p-3">
          <p className="text-xs text-green-700">Realizadas</p>
          <p className="text-2xl font-bold text-green-800">{realizados}</p>
        </div>
      </div>

      {/* Busca e Filtros */}
      <div className="space-y-2">
        <div className="flex gap-2">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <Input
              placeholder="Buscar por cliente, vendedor ou observação..."
              className="pl-9"
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
            />
          </div>
          <Button
            variant="outline"
            size="icon"
            onClick={() => setMostrarFiltros((v) => !v)}
            className={cn(temFiltros && "border-primary text-primary")}
          >
            <Filter className="w-4 h-4" />
          </Button>
        </div>

        {mostrarFiltros && (
          <div className="rounded-lg border bg-muted/30 p-3 grid grid-cols-2 md:grid-cols-4 gap-3">
            <div>
              <label className="text-xs font-medium text-muted-foreground mb-1 block">Status</label>
              <Select value={filtroStatus || "todos"} onValueChange={(v) => setFiltroStatus(v === "todos" ? "" : v as VisitaStatus)}>
                <SelectTrigger className="h-8 text-xs">
                  <SelectValue placeholder="Todos" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="todos">Todos</SelectItem>
                  {(Object.keys(STATUS_LABELS) as VisitaStatus[]).map((s) => (
                    <SelectItem key={s} value={s}>{STATUS_LABELS[s]}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <label className="text-xs font-medium text-muted-foreground mb-1 block">Tipo</label>
              <Select value={filtroTipo || "todos"} onValueChange={(v) => setFiltroTipo(v === "todos" ? "" : v as VisitaTipo)}>
                <SelectTrigger className="h-8 text-xs">
                  <SelectValue placeholder="Todos" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="todos">Todos</SelectItem>
                  {(Object.keys(TIPO_LABELS) as VisitaTipo[]).map((t) => (
                    <SelectItem key={t} value={t}>{TIPO_LABELS[t]}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <label className="text-xs font-medium text-muted-foreground mb-1 block">Data início</label>
              <Input type="date" className="h-8 text-xs" value={filtroDataInicio} onChange={(e) => setFiltroDataInicio(e.target.value)} />
            </div>
            <div>
              <label className="text-xs font-medium text-muted-foreground mb-1 block">Data fim</label>
              <Input type="date" className="h-8 text-xs" value={filtroDataFim} onChange={(e) => setFiltroDataFim(e.target.value)} />
            </div>
            {temFiltros && (
              <div className="col-span-2 md:col-span-4 flex justify-end">
                <Button variant="ghost" size="sm" onClick={() => { setFiltroStatus(""); setFiltroTipo(""); setFiltroDataInicio(""); setFiltroDataFim(""); }}>
                  <X className="w-3 h-3 mr-1" /> Limpar filtros
                </Button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Lista agrupada por data */}
      {isLoading ? (
        <div className="space-y-3">
          {[1, 2, 3].map((i) => (
            <div key={i} className="space-y-2">
              <Skeleton className="h-5 w-32" />
              <Skeleton className="h-20 w-full rounded-lg" />
            </div>
          ))}
        </div>
      ) : agrupadoPorData.length === 0 ? (
        <div className="text-center py-16 text-muted-foreground">
          <Calendar className="w-12 h-12 mx-auto mb-3 opacity-30" />
          <p className="font-medium">Nenhuma visita encontrada</p>
          <p className="text-sm mt-1">
            {temFiltros || busca ? "Tente ajustar os filtros" : "Registre a primeira visita clicando em \"Nova Visita\""}
          </p>
        </div>
      ) : (
        <div className="space-y-5">
          {agrupadoPorData.map(([data, items]) => (
            <div key={data}>
              <div className="flex items-center gap-2 mb-2">
                <CalendarDays className="w-4 h-4 text-muted-foreground flex-shrink-0" />
                <span className="text-sm font-semibold text-foreground">{formatDateBR(data)}</span>
                <span className="text-xs text-muted-foreground">({items.length})</span>
                <div className="flex-1 h-px bg-border" />
              </div>
              <div className="space-y-2">
                {items.map((v) => (
                  <VisitaCard
                    key={v.id}
                    visita={v}
                    onEdit={() => setModalVisita(v)}
                    onDelete={() => setConfirmExcluir(v)}
                    onStatusChange={(s) => handleAlterarStatus(v, s)}
                  />
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Modais */}
      {modalVisita !== null && (
        <VisitaModal
          visita={modalVisita === "novo" ? null : modalVisita}
          onClose={() => setModalVisita(null)}
          onSaved={invalidate}
        />
      )}
      {modalImportar && (
        <ImportarModal onClose={() => setModalImportar(false)} onImported={invalidate} />
      )}
      {confirmExcluir && (
        <Dialog open onOpenChange={() => setConfirmExcluir(null)}>
          <DialogContent className="max-w-sm">
            <DialogHeader>
              <DialogTitle>Excluir visita?</DialogTitle>
            </DialogHeader>
            <p className="text-sm text-muted-foreground">
              Visita de <strong>{confirmExcluir.clienteNome}</strong> em{" "}
              <strong>{formatDateBR(confirmExcluir.data)}</strong> será excluída permanentemente.
            </p>
            <DialogFooter>
              <Button variant="outline" onClick={() => setConfirmExcluir(null)}>Cancelar</Button>
              <Button variant="destructive" onClick={() => handleExcluir(confirmExcluir)}>
                {excluirVisita.isPending && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
                Excluir
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}

// ── Card de Visita ─────────────────────────────────────────────────────────────

function VisitaCard({
  visita,
  onEdit,
  onDelete,
  onStatusChange,
}: {
  visita: Visita;
  onEdit: () => void;
  onDelete: () => void;
  onStatusChange: (s: VisitaStatus) => void;
}) {
  const [menuStatus, setMenuStatus] = useState(false);
  const TipoIcon = TIPO_ICONS[visita.tipo as VisitaTipo] ?? Calendar;

  return (
    <div className="rounded-lg border bg-card p-3 flex gap-3 hover:shadow-sm transition-shadow">
      {/* Ícone do tipo */}
      <div className={cn("w-9 h-9 rounded-full flex items-center justify-center flex-shrink-0 border", TIPO_COLORS[visita.tipo as VisitaTipo])}>
        <TipoIcon className="w-4 h-4" />
      </div>

      {/* Conteúdo */}
      <div className="flex-1 min-w-0">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="font-medium text-sm truncate">{visita.clienteNome}</p>
            <div className="flex items-center gap-2 flex-wrap mt-0.5">
              <span className={cn("text-xs px-1.5 py-0.5 rounded border font-medium", TIPO_COLORS[visita.tipo as VisitaTipo])}>
                {TIPO_LABELS[visita.tipo as VisitaTipo] ?? visita.tipo}
              </span>
              {visita.hora && (
                <span className="text-xs text-muted-foreground flex items-center gap-1">
                  <Clock className="w-3 h-3" /> {visita.hora}
                </span>
              )}
              {visita.vendedor && (
                <span className="text-xs text-muted-foreground flex items-center gap-1">
                  <User className="w-3 h-3" /> {visita.vendedor}
                </span>
              )}
            </div>
            {visita.observacao && (
              <p className="text-xs text-muted-foreground mt-1 line-clamp-2 flex items-start gap-1">
                <StickyNote className="w-3 h-3 mt-0.5 flex-shrink-0" />
                {visita.observacao}
              </p>
            )}
            {visita.importadoPlanilha && (
              <p className="text-xs text-muted-foreground mt-0.5 flex items-center gap-1">
                <FileSpreadsheet className="w-3 h-3" /> Importado de: {visita.importadoPlanilha}
              </p>
            )}
          </div>

          {/* Ações */}
          <div className="flex items-center gap-1 flex-shrink-0">
            {/* Badge de status clicável */}
            <div className="relative">
              <button
                onClick={() => setMenuStatus((v) => !v)}
                className={cn("text-xs px-2 py-1 rounded border font-medium flex items-center gap-1", STATUS_COLORS[visita.status as VisitaStatus])}
              >
                {visita.status === "realizado" && <CheckCircle2 className="w-3 h-3" />}
                {visita.status === "pendente" && <Clock className="w-3 h-3" />}
                {visita.status === "cancelado" && <XCircle className="w-3 h-3" />}
                {STATUS_LABELS[visita.status as VisitaStatus]}
                <ChevronDown className="w-3 h-3" />
              </button>
              {menuStatus && (
                <div className="absolute right-0 top-full mt-1 z-50 bg-popover border rounded-md shadow-lg overflow-hidden w-36">
                  {(Object.keys(STATUS_LABELS) as VisitaStatus[]).map((s) => (
                    <button
                      key={s}
                      className="w-full text-left px-3 py-2 text-xs hover:bg-accent flex items-center gap-2"
                      onClick={() => { onStatusChange(s); setMenuStatus(false); }}
                    >
                      {s === "realizado" && <CheckCircle2 className="w-3 h-3 text-green-600" />}
                      {s === "pendente" && <Clock className="w-3 h-3 text-yellow-600" />}
                      {s === "cancelado" && <XCircle className="w-3 h-3 text-red-600" />}
                      {STATUS_LABELS[s]}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <Button variant="ghost" size="icon" className="h-7 w-7" onClick={onEdit}>
              <Pencil className="w-3.5 h-3.5" />
            </Button>
            <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive hover:text-destructive" onClick={onDelete}>
              <Trash2 className="w-3.5 h-3.5" />
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
