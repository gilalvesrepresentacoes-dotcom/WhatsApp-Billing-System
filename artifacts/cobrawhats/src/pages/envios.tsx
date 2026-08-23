import { useState, useMemo } from "react";
import { useTableKeyboard } from "@/hooks/use-table-keyboard";
import { useListEnvios, ListEnviosTipoMensagem, ListEnviosStatus, useCreateEnvio } from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { formatDateTime } from "@/lib/format";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { MessageSquare, AlertTriangle, Info, Search, CalendarRange, X, Copy, CheckCheck, ChevronDown, ChevronRight, Send, RefreshCw } from "lucide-react";
import { MensagemButtons } from "@/components/MensagemDialog";
import { cn } from "@/lib/utils";
import { refreshMessageActivity } from "@/lib/refresh-message-activity";

const TIPO_LABELS: Record<string, string> = {
  condicao_pagamento: "Condição Pag.",
  aviso_vencimento: "Aviso Vencimento",
  preventiva: "Preventiva",
  pix: "PIX / Boleto",
  dia_vencimento: "Dia do Venc.",
  atraso_curto: "Atraso Curto",
  negociacao: "Negociação",
  formal: "Formal",
};

const TIPO_COLORS: Record<string, string> = {
  condicao_pagamento: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400",
  aviso_vencimento: "bg-teal-500/10 text-teal-700 dark:text-teal-400",
  preventiva: "bg-blue-500/10 text-blue-700 dark:text-blue-400",
  pix: "bg-green-500/10 text-green-700 dark:text-green-400",
  dia_vencimento: "bg-amber-500/10 text-amber-700 dark:text-amber-400",
  atraso_curto: "bg-orange-500/10 text-orange-700 dark:text-orange-400",
  negociacao: "bg-purple-500/10 text-purple-700 dark:text-purple-400",
  formal: "bg-slate-500/10 text-slate-700 dark:text-slate-400",
};

export default function Envios() {
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [tipoMensagem, setTipoMensagem] = useState<string>("todos");
  const [statusFiltro, setStatusFiltro] = useState<string>("todos");
  const [dataInicio, setDataInicio] = useState("");
  const [dataFim, setDataFim] = useState("");
  const [expandedIds, setExpandedIds] = useState<Set<number>>(new Set());
  const [copiedMsgId, setCopiedMsgId] = useState<number | null>(null);
  const queryClient = useQueryClient();
  const createEnvio = useCreateEnvio();

  function toggleExpand(id: number) {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function handleReenviar(envio: { faturaId?: number | null; clienteNome: string; telefone: string; tipoMensagem: string; mensagem?: string | null }) {
    try {
      await createEnvio.mutateAsync({
        data: {
          faturaId: envio.faturaId ?? undefined,
          clienteNome: envio.clienteNome,
          telefone: envio.telefone,
          tipoMensagem: envio.tipoMensagem as import("@workspace/api-client-react").EnvioCreateTipoMensagem,
          mensagem: envio.mensagem ?? "",
          status: "simulado",
        },
      });
      await refreshMessageActivity(queryClient);
    } catch {
      // silencia erro de reenvio
    }
  }

  const handleSearch = (e: React.ChangeEvent<HTMLInputElement>) => {
    setSearch(e.target.value);
    setTimeout(() => setDebouncedSearch(e.target.value), 400);
  };

  const { data: envios, isLoading } = useListEnvios({
    tipoMensagem: tipoMensagem !== "todos" ? (tipoMensagem as ListEnviosTipoMensagem) : undefined,
    status: statusFiltro !== "todos" ? (statusFiltro as ListEnviosStatus) : undefined,
    search: debouncedSearch || undefined,
    dataInicio: dataInicio || undefined,
    dataFim: dataFim || undefined,
  });
  const { getRowProps: getRowPropsEnvio, handleKeyDown: handleTableKeyDown } = useTableKeyboard(envios?.length ?? 0);

  const hoje = new Date();
  const fmtDate = (d: Date) => d.toISOString().split("T")[0];

  const presets = [
    {
      label: "Hoje",
      apply: () => { setDataInicio(fmtDate(hoje)); setDataFim(fmtDate(hoje)); },
    },
    {
      label: "Últimos 7 dias",
      apply: () => {
        const ini = new Date(hoje); ini.setDate(ini.getDate() - 7);
        setDataInicio(fmtDate(ini)); setDataFim(fmtDate(hoje));
      },
    },
    {
      label: "Este mês",
      apply: () => {
        const ini = new Date(hoje.getFullYear(), hoje.getMonth(), 1);
        const fim = new Date(hoje.getFullYear(), hoje.getMonth() + 1, 0);
        setDataInicio(fmtDate(ini)); setDataFim(fmtDate(fim));
      },
    },
  ];

  const hasFilters = tipoMensagem !== "todos" || statusFiltro !== "todos" || !!dataInicio || !!dataFim || !!search;

  const clearAll = () => {
    setSearch(""); setDebouncedSearch("");
    setTipoMensagem("todos"); setStatusFiltro("todos");
    setDataInicio(""); setDataFim("");
  };

  const totals = useMemo(() => {
    const list = envios ?? [];
    return {
      count: list.length,
      enviados: list.filter((e) => e.status === "enviado").length,
      simulados: list.filter((e) => e.status === "simulado").length,
      erros: list.filter((e) => e.status === "erro").length,
    };
  }, [envios]);

  return (
    <div className="space-y-6 animate-in fade-in duration-500 overflow-y-auto flex-1 min-h-0">
      <div>
        <h2 className="text-3xl font-bold tracking-tight">Histórico de Envios</h2>
        <p className="text-muted-foreground">Registro de todas as mensagens de WhatsApp enviadas pelo sistema.</p>
      </div>

      <Card>
        <CardHeader className="pb-3 space-y-3">
          {/* Row 1: search + type + status */}
          <div className="flex flex-col sm:flex-row gap-2">
            <div className="relative flex-1 min-w-0">
              <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input
                type="search"
                placeholder="Buscar por cliente..."
                className="pl-8"
                value={search}
                onChange={handleSearch}
                data-testid="input-search-envios"
              />
            </div>
            <Select value={tipoMensagem} onValueChange={setTipoMensagem}>
              <SelectTrigger className="w-full sm:w-44" data-testid="select-tipo-mensagem">
                <SelectValue placeholder="Tipo de mensagem" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="todos">Todos os tipos</SelectItem>
                <SelectItem value="condicao_pagamento">Condição Pagamento</SelectItem>
                <SelectItem value="aviso_vencimento">Aviso Vencimento</SelectItem>
                <SelectItem value="preventiva">Preventiva</SelectItem>
                <SelectItem value="dia_vencimento">Dia do Vencimento</SelectItem>
                <SelectItem value="atraso_curto">Atraso Curto</SelectItem>
                <SelectItem value="negociacao">Negociação</SelectItem>
                <SelectItem value="formal">Formal</SelectItem>
              </SelectContent>
            </Select>
            <Select value={statusFiltro} onValueChange={setStatusFiltro}>
              <SelectTrigger className="w-full sm:w-36" data-testid="select-status-envio">
                <SelectValue placeholder="Status" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="todos">Todos os status</SelectItem>
                <SelectItem value="enviado">Enviado</SelectItem>
                <SelectItem value="simulado">Simulado</SelectItem>
                <SelectItem value="erro">Erro</SelectItem>
              </SelectContent>
            </Select>
            {hasFilters && (
              <Button variant="ghost" size="sm" onClick={clearAll} className="shrink-0 text-muted-foreground" data-testid="button-limpar-filtros-envios">
                <X className="h-4 w-4 mr-1" /> Limpar
              </Button>
            )}
          </div>

          {/* Row 2: date range */}
          <div className="flex flex-col sm:flex-row items-start sm:items-center gap-2 pt-1 border-t">
            <div className="flex items-center gap-1.5 text-sm text-muted-foreground shrink-0">
              <CalendarRange className="h-4 w-4" />
              <span>Enviado em:</span>
            </div>
            <div className="flex flex-wrap items-center gap-2 flex-1">
              <div className="flex items-center gap-1.5">
                <Input
                  type="date"
                  value={dataInicio}
                  onChange={(e) => setDataInicio(e.target.value)}
                  className="h-8 w-36 text-sm"
                  data-testid="input-envios-data-inicio"
                />
                <span className="text-muted-foreground text-xs">até</span>
                <Input
                  type="date"
                  value={dataFim}
                  onChange={(e) => setDataFim(e.target.value)}
                  className="h-8 w-36 text-sm"
                  data-testid="input-envios-data-fim"
                />
                {(dataInicio || dataFim) && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => { setDataInicio(""); setDataFim(""); }}
                    className="h-8 px-2 text-muted-foreground"
                  >
                    <X className="h-3.5 w-3.5" />
                  </Button>
                )}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {presets.map((p) => (
                  <Button key={p.label} variant="outline" size="sm" onClick={p.apply} className="h-7 px-2 text-xs">
                    {p.label}
                  </Button>
                ))}
              </div>
            </div>
          </div>
        </CardHeader>

        {/* Summary strip */}
        {!isLoading && envios && (
          <div className="px-6 py-3 border-t bg-muted/30 flex flex-wrap gap-4 text-sm">
            <span className="text-muted-foreground">
              <strong className="text-foreground">{totals.count}</strong> registro{totals.count !== 1 ? "s" : ""}
            </span>
            {totals.enviados > 0 && (
              <span className="text-green-700 dark:text-green-400">
                <strong>{totals.enviados}</strong> enviado{totals.enviados !== 1 ? "s" : ""}
              </span>
            )}
            {totals.simulados > 0 && (
              <span className="text-muted-foreground">
                <strong>{totals.simulados}</strong> simulado{totals.simulados !== 1 ? "s" : ""}
              </span>
            )}
            {totals.erros > 0 && (
              <span className="text-destructive">
                <strong>{totals.erros}</strong> erro{totals.erros !== 1 ? "s" : ""}
              </span>
            )}
          </div>
        )}

        <CardContent>
          <div className="rounded-md border outline-none" tabIndex={0} onKeyDown={handleTableKeyDown}>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-4" />
                  <TableHead>Data/Hora</TableHead>
                  <TableHead>Cliente</TableHead>
                  <TableHead>Telefone</TableHead>
                  <TableHead>Fatura</TableHead>
                  <TableHead>Tipo</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Ações</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {isLoading ? (
                  Array.from({ length: 8 }).map((_, i) => (
                    <TableRow key={i}>
                      <TableCell />
                      <TableCell><Skeleton className="h-4 w-[120px]" /></TableCell>
                      <TableCell><Skeleton className="h-4 w-[150px]" /></TableCell>
                      <TableCell><Skeleton className="h-4 w-[100px]" /></TableCell>
                      <TableCell><Skeleton className="h-4 w-[60px]" /></TableCell>
                      <TableCell><Skeleton className="h-4 w-[80px]" /></TableCell>
                      <TableCell><Skeleton className="h-6 w-[80px] rounded-full" /></TableCell>
                      <TableCell className="text-right"><Skeleton className="h-8 w-[100px] ml-auto" /></TableCell>
                    </TableRow>
                  ))
                ) : envios && envios.length > 0 ? (
                  envios.map((envio, i) => {
                    const isExpanded = expandedIds.has(envio.id);
                    const hasMensagem = !!(envio.mensagem?.trim());
                    return (
                      <>
                        <TableRow
                          key={envio.id}
                          {...getRowPropsEnvio(i)}
                          className={cn(
                            "animate-in fade-in slide-in-from-bottom-2",
                            isExpanded && "border-b-0"
                          )}
                          style={{ animationDelay: `${i * 25}ms`, animationFillMode: "both" }}
                        >
                          {/* Expand toggle */}
                          <TableCell className="w-4 pr-0 pl-3">
                            {hasMensagem && (
                              <Button
                                variant="ghost"
                                size="sm"
                                className="h-5 w-5 p-0 text-muted-foreground hover:text-foreground"
                                onClick={() => toggleExpand(envio.id)}
                                title={isExpanded ? "Fechar prévia" : "Ver mensagem"}
                              >
                                {isExpanded
                                  ? <ChevronDown className="h-3.5 w-3.5" />
                                  : <ChevronRight className="h-3.5 w-3.5" />}
                              </Button>
                            )}
                          </TableCell>
                          <TableCell className="text-muted-foreground font-mono text-xs whitespace-nowrap">
                            {formatDateTime(envio.criadoEm)}
                          </TableCell>
                          <TableCell className="font-medium" data-testid={`text-envio-cliente-${envio.id}`}>
                            {envio.clienteNome}
                          </TableCell>
                          <TableCell className="text-muted-foreground text-sm">
                            {envio.telefone}
                          </TableCell>
                          <TableCell>
                            {envio.faturaId ? (
                              <Badge variant="outline" className="text-[10px] font-mono px-1.5 text-muted-foreground">
                                #{envio.faturaId}
                              </Badge>
                            ) : (
                              <span className="text-muted-foreground opacity-30 text-xs">—</span>
                            )}
                          </TableCell>
                          <TableCell>
                            <Badge
                              variant="secondary"
                              className={cn("text-xs border-0", TIPO_COLORS[envio.tipoMensagem])}
                            >
                              {TIPO_LABELS[envio.tipoMensagem] || envio.tipoMensagem}
                            </Badge>
                          </TableCell>
                          <TableCell>
                            <div className="flex items-center gap-2">
                              {envio.status === "erro" && <AlertTriangle className="h-3 w-3 text-destructive" />}
                              {envio.status === "simulado" && <Info className="h-3 w-3 text-muted-foreground" />}
                              <Badge
                                className={cn(
                                  "text-xs",
                                  envio.status === "enviado" && "bg-green-500/10 text-green-700 hover:bg-green-500/20 dark:text-green-400",
                                  envio.status === "simulado" && "bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300",
                                  envio.status === "erro" && "bg-destructive/10 text-destructive hover:bg-destructive/20"
                                )}
                                variant="secondary"
                                data-testid={`status-envio-${envio.id}`}
                              >
                                {envio.status.toUpperCase()}
                              </Badge>
                            </div>
                          </TableCell>
                          <TableCell className="text-right">
                            <div className="flex justify-end items-center gap-1">
                              {hasMensagem && (
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  className={cn(
                                    "h-7 w-7 p-0",
                                    copiedMsgId === envio.id ? "text-green-600" : "text-muted-foreground hover:text-foreground"
                                  )}
                                  onClick={() => {
                                    navigator.clipboard.writeText(envio.mensagem!);
                                    setCopiedMsgId(envio.id);
                                    setTimeout(() => setCopiedMsgId(null), 2000);
                                  }}
                                  title="Copiar mensagem"
                                >
                                  {copiedMsgId === envio.id
                                    ? <CheckCheck className="h-3.5 w-3.5" />
                                    : <Copy className="h-3.5 w-3.5" />}
                                </Button>
                              )}
                              <Button
                                variant="ghost"
                                size="sm"
                                className="h-7 w-7 p-0 text-muted-foreground hover:text-foreground"
                                onClick={() => handleReenviar(envio)}
                                title="Registrar reenvio"
                              >
                                <RefreshCw className="h-3.5 w-3.5" />
                              </Button>
                              <MensagemButtons
                                mensagem={envio.mensagem ?? ""}
                                destinatario={envio.clienteNome}
                                telefone={envio.telefone}
                                tipo={envio.tipoMensagem}
                                titulo="Mensagem Enviada"
                              />
                            </div>
                          </TableCell>
                        </TableRow>
                        {isExpanded && hasMensagem && (
                          <TableRow
                            key={`${envio.id}-preview`}
                            className="bg-muted/30 hover:bg-muted/30"
                          >
                            <TableCell colSpan={8} className="pt-0 pb-3 px-8">
                              <div className="rounded-md bg-background border border-border/60 px-3 py-2.5 text-xs text-muted-foreground whitespace-pre-wrap font-mono leading-relaxed max-h-40 overflow-y-auto">
                                {envio.mensagem}
                              </div>
                            </TableCell>
                          </TableRow>
                        )}
                      </>
                    );
                  })
                ) : (
                  <TableRow>
                    <TableCell colSpan={8} className="h-32 text-center">
                      <div className="flex flex-col items-center justify-center text-muted-foreground">
                        <MessageSquare className="h-8 w-8 mb-2 opacity-20" />
                        <p>{hasFilters ? "Nenhum envio encontrado com os filtros atuais." : "Nenhum envio registrado ainda."}</p>
                        {hasFilters && (
                          <Button variant="link" size="sm" onClick={clearAll} className="mt-1">
                            Limpar filtros
                          </Button>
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
    </div>
  );
}
