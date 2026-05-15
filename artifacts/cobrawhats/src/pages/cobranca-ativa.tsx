import { useState, useMemo } from "react";
import { useListFaturas, useGetConfiguracoes, type Fatura } from "@workspace/api-client-react";
import { type TipoMensagem, determinaTipoMensagem, type CriteriosCobranca } from "@/lib/mensagens";
import { FaturaComposerDialog } from "@/components/FaturaComposerDialog";
import { FaturaPreviewSheet } from "@/components/FaturaPreviewSheet";
import { formatCurrency, formatDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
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

function sugerirTipo(f: Fatura, crit?: CriteriosCobranca): TipoMensagem | null {
  const tipo = determinaTipoMensagem(f.diasAtraso, f.diasParaVencer ?? null, crit);
  if (!tipo || !TIPOS_ATIVOS.includes(tipo as TipoMensagem)) return null;
  return tipo as TipoMensagem;
}

function diasInfo(f: Fatura, tipo: TipoMensagem): string {
  if (tipo === "preventiva" && f.diasParaVencer != null) return `vence em ${f.diasParaVencer} dia(s)`;
  if (tipo === "dia_vencimento") return "vence hoje";
  if (f.diasAtraso > 0) return `${f.diasAtraso} dia(s) em atraso`;
  return "";
}

export default function CobrancaAtiva() {
  const { data: faturas, isLoading } = useListFaturas();
  const { data: config } = useGetConfiguracoes();
  const nomeEmpresa = config?.nomeEmpresa ?? "Minha Empresa";

  const [search, setSearch] = useState("");
  const [filtroTipo, setFiltroTipo] = useState<TipoMensagem | "todos">("todos");
  const [composerFatura, setComposerFatura] = useState<FaturaComSugestao | null>(null);
  const [selectedFatura, setSelectedFatura] = useState<Fatura | null>(null);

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
      lista.push({ fatura: f, tipo, diasInfo: diasInfo(f, tipo) });
    }
    lista.sort((a, b) => (PRIORIDADE[b.tipo] ?? 0) - (PRIORIDADE[a.tipo] ?? 0));
    return lista;
  }, [faturas]);

  const filtradas = useMemo(() => {
    return sugestoes.filter((s) => {
      if (filtroTipo !== "todos" && s.tipo !== filtroTipo) return false;
      if (search) {
        const q = search.toLowerCase();
        if (!s.fatura.clienteNome.toLowerCase().includes(q)) return false;
      }
      return true;
    });
  }, [sugestoes, filtroTipo, search]);

  const contadores = useMemo(() => {
    const m: Partial<Record<TipoMensagem, number>> = {};
    for (const s of sugestoes) {
      m[s.tipo] = (m[s.tipo] ?? 0) + 1;
    }
    return m;
  }, [sugestoes]);

  return (
    <div className="space-y-6 animate-in fade-in duration-500 overflow-y-auto flex-1 min-h-0">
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

      {/* Filter + search */}
      <Card>
        <div className="px-4 pt-4 pb-3 flex flex-col sm:flex-row gap-2 border-b">
          <div className="relative flex-1 min-w-0">
            <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="Buscar por cliente..."
              className="pl-8"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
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

        <CardContent className="p-0">
          <div className="rounded-b-lg overflow-hidden">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Cliente</TableHead>
                  <TableHead>Valor</TableHead>
                  <TableHead>Vencimento</TableHead>
                  <TableHead>Situação</TableHead>
                  <TableHead>Tipo Sugerido</TableHead>
                  <TableHead className="text-right">Ação</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {isLoading ? (
                  Array.from({ length: 6 }).map((_, i) => (
                    <TableRow key={i}>
                      <TableCell><Skeleton className="h-4 w-40" /></TableCell>
                      <TableCell><Skeleton className="h-4 w-24" /></TableCell>
                      <TableCell><Skeleton className="h-4 w-24" /></TableCell>
                      <TableCell><Skeleton className="h-4 w-28" /></TableCell>
                      <TableCell><Skeleton className="h-6 w-28 rounded-full" /></TableCell>
                      <TableCell className="text-right"><Skeleton className="h-8 w-28 ml-auto" /></TableCell>
                    </TableRow>
                  ))
                ) : filtradas.length > 0 ? (
                  filtradas.map(({ fatura, tipo, diasInfo: info }, i) => {
                    const Icon = TIPO_ICON[tipo] ?? AlertCircle;
                    const isSelected = selectedFatura?.id === fatura.id;
                    return (
                      <TableRow
                        key={fatura.id}
                        className={cn(
                          "animate-in fade-in slide-in-from-bottom-1 cursor-pointer",
                          isSelected && "bg-primary/5 ring-1 ring-inset ring-primary/20"
                        )}
                        style={{ animationDelay: `${i * 20}ms`, animationFillMode: "both" }}
                        onClick={() => setSelectedFatura(fatura)}
                      >
                        <TableCell className="font-medium">{fatura.clienteNome}</TableCell>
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
                        <TableCell className="text-right">
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-8 px-3 gap-1.5 text-xs text-green-700 border-green-200 hover:bg-green-50 hover:text-green-800 hover:border-green-300 shadow-sm"
                            onClick={(e) => { e.stopPropagation(); setComposerFatura({ fatura, tipo, diasInfo: info }); }}
                          >
                            <MessageCircle className="w-3.5 h-3.5" />
                            Mensagem
                          </Button>
                        </TableCell>
                      </TableRow>
                    );
                  })
                ) : (
                  <TableRow>
                    <TableCell colSpan={6} className="h-40 text-center">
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
          </div>
        </CardContent>
      </Card>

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
    </div>
  );
}
