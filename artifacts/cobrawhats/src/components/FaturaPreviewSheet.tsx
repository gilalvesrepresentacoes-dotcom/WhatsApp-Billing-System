import { useState, useCallback } from "react";
import {
  useListFaturas,
  useListEnvios,
  useCreateEnvio,
  useGetConfiguracoes,
  useCoraEmitirBoleto,
  useCoraAncancelarBoleto,
  useCoraConsultarBoleto,
  useGetCoraStatus,
  getListEnviosQueryKey,
  getListFaturasQueryKey,
  type Fatura,
  type Envio,
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Button } from "@/components/ui/button";
import { formatCurrency, formatDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import { useToast } from "@/hooks/use-toast";
import { Phone, FileText, MessageCircle, CalendarDays, Copy, Send, Receipt, Ban, ExternalLink, RefreshCw, Link2, CheckCheck, Clock } from "lucide-react";
import { FaturaComposerDialog } from "@/components/FaturaComposerDialog";
import { FaturaEditDialog } from "@/components/FaturaEditDialog";

interface Props {
  fatura: Fatura | null;
  onClose: () => void;
}

const TIPO_LABEL: Record<string, string> = {
  condicao_pagamento: "Condição de pagamento",
  aviso_vencimento: "Aviso de vencimento",
  preventiva: "Preventiva",
  dia_vencimento: "Dia do vencimento",
  atraso_curto: "Atraso curto",
  negociacao: "Negociação",
  formal: "Formal",
};

function StatusBadge({ status }: { status: string }) {
  if (status === "pago")
    return <Badge className="bg-emerald-100 text-emerald-700 border-0 text-xs px-2 py-0.5">Pago</Badge>;
  if (status === "atrasado")
    return <Badge className="bg-red-100 text-red-700 border-0 text-xs px-2 py-0.5">Vencido</Badge>;
  return <Badge className="bg-amber-100 text-amber-700 border-0 text-xs px-2 py-0.5">A Vencer</Badge>;
}

function CoraBoletoSection({ fatura }: { fatura: Fatura }) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { data: coraStatus } = useGetCoraStatus();
  const emitir = useCoraEmitirBoleto();
  const cancelar = useCoraAncancelarBoleto();
  const consultar = useCoraConsultarBoleto();

  const temBoleto = !!fatura.coraInvoiceId;
  const bolotoCancelado = fatura.coraStatus === "CANCELLED";
  const boletoPago = fatura.coraStatus === "PAID" || fatura.status === "pago";

  async function handleEmitir() {
    try {
      const res = await emitir.mutateAsync({ id: fatura.id });
      await queryClient.invalidateQueries({ queryKey: getListFaturasQueryKey() });

      if (res?.reemissao) {
        const { valorAnterior, valorNovo, deltaValor } = res.reemissao;
        if (deltaValor !== null && deltaValor !== 0) {
          const absDelta = Math.abs(deltaValor);
          const sign = deltaValor > 0 ? "+" : "-";
          const desc = valorAnterior != null
            ? `De ${formatCurrency(valorAnterior)} para ${formatCurrency(valorNovo)} (Δ ${sign}${formatCurrency(absDelta)})`
            : `Novo valor: ${formatCurrency(valorNovo)}`;
          toast({ title: "⚠️ Valor alterado na reemissão", description: desc, variant: "destructive" });
        } else {
          const desc = valorAnterior != null
            ? `Valor mantido: ${formatCurrency(valorNovo)} (mesmo valor do boleto anterior)`
            : `Valor: ${formatCurrency(valorNovo)}`;
          toast({ title: "Boleto Cora reemitido com sucesso!", description: desc });
        }
      } else {
        toast({ title: "Boleto Cora emitido com sucesso!" });
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Erro ao emitir boleto";
      toast({ title: "Erro ao emitir boleto Cora", description: msg, variant: "destructive" });
    }
  }

  async function handleCancelar() {
    try {
      await cancelar.mutateAsync({ id: fatura.id });
      await queryClient.invalidateQueries({ queryKey: getListFaturasQueryKey() });
      toast({ title: "Boleto Cora cancelado." });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Erro ao cancelar boleto";
      toast({ title: "Erro ao cancelar boleto Cora", description: msg, variant: "destructive" });
    }
  }

  async function handleConsultar() {
    try {
      const res = await consultar.mutateAsync({ id: fatura.id });
      await queryClient.invalidateQueries({ queryKey: getListFaturasQueryKey() });
      toast({ title: "Status consultado", description: `Status Cora: ${res.status}` });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Erro ao consultar boleto";
      toast({ title: "Erro ao consultar boleto", description: msg, variant: "destructive" });
    }
  }

  if (!coraStatus?.configurado) return null;

  const statusColor = bolotoCancelado
    ? "bg-red-100 text-red-700"
    : boletoPago
    ? "bg-emerald-100 text-emerald-700"
    : temBoleto
    ? "bg-blue-100 text-blue-700"
    : "bg-muted text-muted-foreground";

  const statusLabel = bolotoCancelado
    ? "Cancelado"
    : boletoPago
    ? "Pago"
    : temBoleto
    ? fatura.coraStatus ?? "Emitido"
    : "Não emitido";

  return (
    <div className="mx-6 mb-4 rounded-lg border bg-muted/30 px-4 py-3 space-y-2">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2">
          <Receipt className="h-4 w-4 text-blue-600 shrink-0" />
          <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Boleto Cora</span>
          <Badge className={cn("text-xs border-0 px-2 py-0.5", statusColor)}>{statusLabel}</Badge>
        </div>
        <div className="flex items-center gap-2">
          {temBoleto && fatura.coraBoletoUrl && (
            <a
              href={fatura.coraBoletoUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-xs text-blue-600 hover:underline"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              Ver boleto
            </a>
          )}
          {!temBoleto && !bolotoCancelado && fatura.status !== "pago" && (
            <Button
              size="sm"
              variant="outline"
              className="h-7 px-3 text-xs gap-1.5 text-blue-700 border-blue-200 hover:bg-blue-50"
              onClick={handleEmitir}
              disabled={emitir.isPending}
            >
              <Receipt className="h-3.5 w-3.5" />
              {emitir.isPending ? "Emitindo..." : "Emitir Boleto"}
            </Button>
          )}
          {temBoleto && !bolotoCancelado && !boletoPago && (
            <Button
              size="sm"
              variant="outline"
              className="h-7 px-3 text-xs gap-1.5 text-red-600 border-red-200 hover:bg-red-50"
              onClick={handleCancelar}
              disabled={cancelar.isPending}
            >
              <Ban className="h-3.5 w-3.5" />
              {cancelar.isPending ? "Cancelando..." : "Cancelar"}
            </Button>
          )}
          {bolotoCancelado && fatura.status !== "pago" && (
            <Button
              size="sm"
              variant="outline"
              className="h-7 px-3 text-xs gap-1.5 text-blue-700 border-blue-200 hover:bg-blue-50"
              onClick={handleEmitir}
              disabled={emitir.isPending}
            >
              <RefreshCw className="h-3.5 w-3.5" />
              {emitir.isPending ? "Emitindo..." : "Reemitir"}
            </Button>
          )}
          {temBoleto && (
            <Button
              size="sm"
              variant="outline"
              className="h-7 px-3 text-xs gap-1.5 text-muted-foreground hover:text-foreground"
              onClick={handleConsultar}
              disabled={consultar.isPending}
              title="Consultar status atual do boleto na Cora"
            >
              <RefreshCw className={cn("h-3.5 w-3.5", consultar.isPending && "animate-spin")} />
              {consultar.isPending ? "Consultando..." : "Consultar status"}
            </Button>
          )}
        </div>
      </div>
      {temBoleto && fatura.coraBarcode && (
        <p className="text-xs font-mono text-muted-foreground break-all leading-relaxed">
          {fatura.coraBarcode}
        </p>
      )}
    </div>
  );
}

function FaturaPreviewContent({ fatura }: { fatura: Fatura }) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { data: config } = useGetConfiguracoes();
  const { data: todasFaturas, isLoading: loadingFaturas } = useListFaturas({ clienteId: fatura.clienteId });
  const { data: envios, isLoading: loadingEnvios } = useListEnvios({ search: fatura.clienteNome });
  const createEnvio = useCreateEnvio();

  const [composerFatura, setComposerFatura] = useState<Fatura | null>(null);
  const [editFatura, setEditFatura] = useState<Fatura | null>(null);
  const [reenviadoId, setReenviadoId] = useState<number | null>(null);
  const [copiedLinkId, setCopiedLinkId] = useState<number | null>(null);

  const faturasDoCliente = (todasFaturas ?? []).sort((a, b) => a.vencimento.localeCompare(b.vencimento));
  const totalPendente = faturasDoCliente.filter((f) => f.status !== "pago").reduce((s, f) => s + f.valor, 0);
  const totalAtrasado = faturasDoCliente.filter((f) => f.status === "atrasado").reduce((s, f) => s + f.valor, 0);
  const historicoDoCliente = (envios ?? [])
    .filter((e) => e.clienteNome.toLowerCase() === fatura.clienteNome.toLowerCase())
    .sort((a, b) => b.criadoEm.localeCompare(a.criadoEm));

  // Mapa de fatura.id → último envio para cruzar informações no painel de vencimentos
  const ultimoEnvioPorFatura = useCallback((faturaId: number) =>
    historicoDoCliente.find((e) => e.faturaId === faturaId)
  , [historicoDoCliente]);

  async function handleCopiar(mensagem: string) {
    try {
      await navigator.clipboard.writeText(mensagem);
      toast({ title: "Mensagem copiada!" });
    } catch {
      toast({ title: "Erro ao copiar", variant: "destructive" });
    }
  }

  async function handleReenviar(envio: Envio) {
    setReenviadoId(envio.id);
    try {
      await createEnvio.mutateAsync({
        data: {
          faturaId: envio.faturaId,
          clienteNome: envio.clienteNome,
          telefone: envio.telefone,
          tipoMensagem: envio.tipoMensagem,
          mensagem: envio.mensagem ?? "",
          status: "simulado",
        },
      });
      await queryClient.invalidateQueries({ queryKey: getListEnviosQueryKey() });
      toast({ title: "Reenviado!", description: "Novo registro gerado no histórico." });
    } catch {
      toast({ title: "Erro ao reenviar", variant: "destructive" });
    } finally {
      setReenviadoId(null);
    }
  }

  return (
    <div className="flex flex-col h-full">
      {/* Header */}
      <DialogHeader className="px-6 pt-5 pb-4 border-b shrink-0">
        <DialogTitle className="text-lg font-bold leading-tight">{fatura.clienteNome}</DialogTitle>
        <DialogDescription asChild>
          <div className="flex flex-wrap items-center gap-3 mt-1">
            {fatura.clienteTelefone && (
              <span className="flex items-center gap-1.5 text-sm text-muted-foreground">
                <Phone className="h-3.5 w-3.5" />
                {fatura.clienteTelefone}
              </span>
            )}
            <span className="text-sm bg-orange-50 text-orange-700 border border-orange-200 rounded px-2.5 py-0.5">
              Em aberto: <strong>{formatCurrency(totalPendente)}</strong>
            </span>
            {totalAtrasado > 0 && (
              <span className="text-sm bg-red-50 text-red-700 border border-red-200 rounded px-2.5 py-0.5">
                Vencido: <strong>{formatCurrency(totalAtrasado)}</strong>
              </span>
            )}
          </div>
        </DialogDescription>
      </DialogHeader>

      {/* Cora boleto section */}
      <CoraBoletoSection fatura={fatura} />

      {/* Two-column body */}
      <div className="flex flex-1 min-h-0 divide-x">

        {/* Left — Vencimentos */}
        <div className="flex flex-col w-1/2 min-w-0">
          <div className="px-6 pt-4 pb-2 shrink-0">
            <h3 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider flex items-center gap-1.5">
              <FileText className="h-4 w-4" />
              Vencimentos ({faturasDoCliente.length})
            </h3>
          </div>
          <ScrollArea className="flex-1 min-h-0 px-6 pb-4">
            {loadingFaturas ? (
              <div className="space-y-2">
                {[1, 2, 3].map((i) => <Skeleton key={i} className="h-14 w-full" />)}
              </div>
            ) : faturasDoCliente.length === 0 ? (
              <p className="text-sm text-muted-foreground italic">Nenhuma fatura encontrada.</p>
            ) : (
              <div className="space-y-2">
                {faturasDoCliente.map((f) => {
                  const isAtual = f.id === fatura.id;
                  const isPago = f.status === "pago";
                  const linkDisponivel = f.infinitepayLink ?? f.coraBoletoUrl ?? f.linkPagamento;
                  const ultimoEnvio = ultimoEnvioPorFatura(f.id);
                  const temHistorico = !!ultimoEnvio;
                  return (
                    <div
                      key={f.id}
                      tabIndex={0}
                      role="button"
                      title="Duplo clique ou Enter para editar"
                      onDoubleClick={() => setEditFatura(f)}
                      onKeyDown={(e) => { if (e.key === "Enter") setEditFatura(f); }}
                      className={cn(
                        "rounded-lg border px-3 py-2.5 text-sm cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-primary/50",
                        isAtual
                          ? "border-primary/40 bg-primary/5 ring-1 ring-primary/20"
                          : "border-border bg-muted/20 hover:bg-muted/40"
                      )}
                    >
                      <div className="grid grid-cols-[auto_1fr_auto_auto] items-center gap-3">
                        {/* Data */}
                        <div className="flex items-center gap-1.5 shrink-0 min-w-[100px]">
                          <CalendarDays className="h-4 w-4 text-muted-foreground shrink-0" />
                          <span className="font-medium tabular-nums whitespace-nowrap">{formatDate(f.vencimento)}</span>
                        </div>

                        {/* Pedido + Descrição */}
                        <div className="min-w-0">
                          {f.numeroPedido && (
                            <p className="text-xs text-muted-foreground truncate">Pedido: {f.numeroPedido}</p>
                          )}
                          {f.nossoNumero && (
                            <p className="text-xs text-muted-foreground truncate">Nosso Nº: {f.nossoNumero}</p>
                          )}
                          <p className="truncate text-muted-foreground">{f.descricao || "—"}</p>
                        </div>

                        {/* Valor + Status */}
                        <div className="shrink-0 text-right space-y-1">
                          <p className="font-semibold tabular-nums">{formatCurrency(f.valor)}</p>
                          <StatusBadge status={f.status} />
                        </div>

                        {/* Ação */}
                        <div className="shrink-0 border-l border-border/60 pl-3 flex flex-col gap-1.5 items-end">
                          {!isPago && (
                            <Button
                              variant="outline"
                              size="sm"
                              className={cn(
                                "h-8 px-3 gap-1.5 text-xs shadow-sm",
                                temHistorico
                                  ? "text-blue-700 border-blue-200 hover:bg-blue-50 hover:text-blue-800 hover:border-blue-300"
                                  : "text-green-700 border-green-200 hover:bg-green-50 hover:text-green-800 hover:border-green-300"
                              )}
                              onClick={(e) => { e.stopPropagation(); setComposerFatura(f); }}
                              title={temHistorico ? "Reenviar mensagem (já foi enviada antes)" : "Compor mensagem"}
                            >
                              {temHistorico ? <RefreshCw className="h-3.5 w-3.5" /> : <MessageCircle className="h-3.5 w-3.5" />}
                              {temHistorico ? "Reenviar" : "Mensagem"}
                            </Button>
                          )}
                          {linkDisponivel && (
                            <Button
                              variant="ghost"
                              size="sm"
                              className={cn(
                                "h-6 px-2 gap-1 text-[10px]",
                                copiedLinkId === f.id ? "text-green-600" : "text-muted-foreground hover:text-foreground"
                              )}
                              onClick={(e) => {
                                e.stopPropagation();
                                navigator.clipboard.writeText(linkDisponivel);
                                setCopiedLinkId(f.id);
                                setTimeout(() => setCopiedLinkId(null), 2000);
                              }}
                              title="Copiar link de pagamento"
                            >
                              {copiedLinkId === f.id ? <CheckCheck className="h-3 w-3" /> : <Link2 className="h-3 w-3" />}
                              {copiedLinkId === f.id ? "Copiado!" : "Link"}
                            </Button>
                          )}
                        </div>
                      </div>

                      {/* Linha de contexto: último envio ou link gerado */}
                      {(temHistorico || linkDisponivel) && (
                        <div className="mt-1.5 pt-1.5 border-t border-border/40 flex items-center gap-3 flex-wrap">
                          {temHistorico && (
                            <span className="flex items-center gap-1 text-[10px] text-muted-foreground">
                              <Clock className="h-3 w-3" />
                              Último envio: <strong className="capitalize">{ultimoEnvio!.tipoMensagem.replace(/_/g, " ")}</strong>{" "}
                              em {new Date(ultimoEnvio!.criadoEm).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}
                            </span>
                          )}
                          {linkDisponivel && (
                            <span className="flex items-center gap-1 text-[10px] text-emerald-700">
                              <Link2 className="h-3 w-3" />
                              {f.infinitepayLink ? "Link InfinitePay" : f.coraBoletoUrl ? "Boleto Cora" : "Link"} disponível
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </ScrollArea>
        </div>

        {/* Right — Histórico de mensagens */}
        <div className="flex flex-col w-1/2 min-w-0">
          <div className="px-6 pt-4 pb-2 shrink-0">
            <h3 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider flex items-center gap-1.5">
              <MessageCircle className="h-4 w-4" />
              Histórico de Mensagens ({historicoDoCliente.length})
            </h3>
          </div>
          <ScrollArea className="flex-1 min-h-0 px-6 pb-4">
            {loadingEnvios ? (
              <div className="space-y-2">
                {[1, 2, 3].map((i) => <Skeleton key={i} className="h-16 w-full" />)}
              </div>
            ) : historicoDoCliente.length === 0 ? (
              <p className="text-sm text-muted-foreground italic">Nenhuma mensagem enviada.</p>
            ) : (
              <div className="relative pl-5">
                <div className="absolute left-2 top-1 bottom-1 w-px bg-border" />
                <div className="space-y-3">
                  {historicoDoCliente.map((h) => (
                    <div key={h.id} className="relative">
                      <div className="absolute -left-3 top-3 h-2.5 w-2.5 rounded-full bg-primary/60 ring-2 ring-background" />
                      <div className="bg-muted/30 border rounded-lg px-4 py-3 space-y-2">
                        {/* Cabeçalho da mensagem */}
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="text-sm font-semibold text-foreground">
                              {TIPO_LABEL[h.tipoMensagem] ?? h.tipoMensagem}
                            </span>
                            {h.status === "simulado" && (
                              <Badge className="bg-slate-100 text-slate-500 border-0 text-xs px-2 py-0.5 shrink-0">Simulado</Badge>
                            )}
                            {h.status === "enviado" && (
                              <Badge className="bg-emerald-100 text-emerald-700 border-0 text-xs px-2 py-0.5 shrink-0">Enviado</Badge>
                            )}
                          </div>
                          <span className="text-xs text-muted-foreground whitespace-nowrap shrink-0 mt-0.5">
                            {new Date(h.criadoEm).toLocaleString("pt-BR", {
                              day: "2-digit",
                              month: "2-digit",
                              year: "2-digit",
                              hour: "2-digit",
                              minute: "2-digit",
                            })}
                          </span>
                        </div>

                        {/* Texto da mensagem */}
                        {h.mensagem && (
                          <p className="text-sm text-muted-foreground leading-relaxed whitespace-pre-wrap break-words">{h.mensagem}</p>
                        )}

                        {/* Ações */}
                        <div className="flex items-center justify-end gap-2 pt-1 border-t border-border/60">
                          <Button
                            variant="outline"
                            size="sm"
                            className="h-9 px-3 gap-1.5 text-sm text-muted-foreground border-border hover:text-foreground hover:bg-muted shadow-sm"
                            onClick={() => handleCopiar(h.mensagem ?? "")}
                            title="Copiar mensagem"
                          >
                            <Copy className="h-4 w-4" />
                            Copiar
                          </Button>
                          <Button
                            variant="outline"
                            size="sm"
                            className="h-9 px-3 gap-1.5 text-sm text-green-700 border-green-200 hover:bg-green-50 hover:text-green-800 hover:border-green-300 shadow-sm"
                            onClick={() => handleReenviar(h)}
                            disabled={reenviadoId === h.id || createEnvio.isPending}
                            title="Gerar novo registro de envio"
                          >
                            <Send className="h-4 w-4" />
                            {reenviadoId === h.id ? "Salvando..." : "Reenviar"}
                          </Button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </ScrollArea>
        </div>

      </div>

      {/* Editar fatura */}
      <FaturaEditDialog
        fatura={editFatura}
        open={!!editFatura}
        onOpenChange={(o) => { if (!o) setEditFatura(null); }}
      />

      {/* Composer de mensagem */}
      {composerFatura && (
        <FaturaComposerDialog
          open={true}
          onOpenChange={(open) => { if (!open) setComposerFatura(null); }}
          fatura={composerFatura}
          nomeEmpresa={config?.nomeEmpresa}
        />
      )}
    </div>
  );
}

export function FaturaPreviewSheet({ fatura, onClose }: Props) {
  return (
    <Dialog open={!!fatura} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="w-[95vw] max-w-7xl p-0 flex flex-col h-[94vh] top-[3%] translate-y-0">
        {fatura && <FaturaPreviewContent fatura={fatura} />}
      </DialogContent>
    </Dialog>
  );
}
