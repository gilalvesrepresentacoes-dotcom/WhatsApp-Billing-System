import { useListFaturas, useListHistoricoMensagens, type Fatura } from "@workspace/api-client-react";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { ScrollArea } from "@/components/ui/scroll-area";
import { formatCurrency, formatDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import {
  Phone,
  FileText,
  MessageCircle,
  CheckCircle2,
  XCircle,
  Clock,
  CalendarDays,
} from "lucide-react";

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
    return <Badge className="bg-emerald-100 text-emerald-700 border-0 text-[10px] px-1.5 py-0">Pago</Badge>;
  if (status === "atrasado")
    return <Badge className="bg-red-100 text-red-700 border-0 text-[10px] px-1.5 py-0">Vencido</Badge>;
  return <Badge className="bg-amber-100 text-amber-700 border-0 text-[10px] px-1.5 py-0">A Vencer</Badge>;
}

function FaturaPreviewContent({ fatura, onClose }: { fatura: Fatura; onClose: () => void }) {
  const { data: todasFaturas, isLoading: loadingFaturas } = useListFaturas({ clienteId: fatura.clienteId });
  const { data: historico, isLoading: loadingHistorico } = useListHistoricoMensagens(fatura.clienteId);

  const faturasDoCliente = (todasFaturas ?? []).sort((a, b) => a.vencimento.localeCompare(b.vencimento));

  const totalPendente = faturasDoCliente
    .filter((f) => f.status !== "pago")
    .reduce((s, f) => s + f.valor, 0);
  const totalAtrasado = faturasDoCliente
    .filter((f) => f.status === "atrasado")
    .reduce((s, f) => s + f.valor, 0);

  return (
    <SheetContent className="w-full sm:max-w-[480px] p-0 flex flex-col gap-0">
      {/* Header */}
      <SheetHeader className="px-4 pt-4 pb-3 border-b shrink-0">
        <SheetTitle className="text-base font-bold leading-tight">{fatura.clienteNome}</SheetTitle>
        {fatura.clienteTelefone && (
          <p className="flex items-center gap-1.5 text-xs text-muted-foreground -mt-1">
            <Phone className="h-3 w-3" />
            {fatura.clienteTelefone}
          </p>
        )}
        <div className="flex gap-2 mt-1 flex-wrap">
          <span className="text-xs bg-orange-50 text-orange-700 border border-orange-200 rounded px-2 py-0.5">
            Em aberto: <strong>{formatCurrency(totalPendente)}</strong>
          </span>
          {totalAtrasado > 0 && (
            <span className="text-xs bg-red-50 text-red-700 border border-red-200 rounded px-2 py-0.5">
              Vencido: <strong>{formatCurrency(totalAtrasado)}</strong>
            </span>
          )}
        </div>
      </SheetHeader>

      <ScrollArea className="flex-1 min-h-0">
        <div className="px-4 py-3 space-y-5">

          {/* Faturas do cliente */}
          <section>
            <h3 className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-2 flex items-center gap-1.5">
              <FileText className="h-3.5 w-3.5" />
              Vencimentos ({faturasDoCliente.length})
            </h3>
            {loadingFaturas ? (
              <div className="space-y-2">
                {[1, 2, 3].map((i) => <Skeleton key={i} className="h-12 w-full" />)}
              </div>
            ) : faturasDoCliente.length === 0 ? (
              <p className="text-xs text-muted-foreground italic">Nenhuma fatura encontrada.</p>
            ) : (
              <div className="space-y-1.5">
                {faturasDoCliente.map((f) => {
                  const isAtual = f.id === fatura.id;
                  return (
                    <div
                      key={f.id}
                      className={cn(
                        "flex items-center gap-3 rounded-lg border px-3 py-2 text-xs",
                        isAtual
                          ? "border-primary/40 bg-primary/5 ring-1 ring-primary/20"
                          : "border-border bg-muted/20"
                      )}
                    >
                      {/* Date */}
                      <div className="shrink-0 text-center w-10">
                        <CalendarDays className="h-3 w-3 mx-auto text-muted-foreground mb-0.5" />
                        <p className="font-medium leading-tight">{formatDate(f.vencimento)}</p>
                      </div>

                      {/* Description */}
                      <div className="flex-1 min-w-0">
                        {f.numeroPedido && (
                          <p className="text-[10px] text-muted-foreground truncate">Pedido: {f.numeroPedido}</p>
                        )}
                        <p className="truncate text-muted-foreground">{f.descricao || "—"}</p>
                      </div>

                      {/* Value + status */}
                      <div className="shrink-0 text-right space-y-0.5">
                        <p className="font-semibold tabular-nums">{formatCurrency(f.valor)}</p>
                        <StatusBadge status={f.status} />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Histórico de mensagens */}
          <section>
            <h3 className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-2 flex items-center gap-1.5">
              <MessageCircle className="h-3.5 w-3.5" />
              Histórico de Mensagens ({historico?.length ?? 0})
            </h3>
            {loadingHistorico ? (
              <div className="space-y-2">
                {[1, 2, 3].map((i) => <Skeleton key={i} className="h-14 w-full" />)}
              </div>
            ) : !historico || historico.length === 0 ? (
              <p className="text-xs text-muted-foreground italic">Nenhuma mensagem enviada.</p>
            ) : (
              <div className="relative pl-4">
                {/* Timeline line */}
                <div className="absolute left-1.5 top-2 bottom-2 w-px bg-border" />

                <div className="space-y-3">
                  {[...historico].reverse().map((h) => (
                    <div key={h.id} className="relative">
                      {/* Dot */}
                      <div className="absolute -left-2.5 top-1 h-2 w-2 rounded-full bg-primary/60 ring-2 ring-background" />

                      <div className="bg-muted/30 border rounded-lg px-3 py-2 text-xs space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-medium text-foreground">
                            {TIPO_LABEL[h.tipoMensagem] ?? h.tipoMensagem}
                          </span>
                          <span className="text-[10px] text-muted-foreground whitespace-nowrap shrink-0">
                            {new Date(h.criadoEm).toLocaleString("pt-BR", {
                              day: "2-digit",
                              month: "2-digit",
                              year: "2-digit",
                              hour: "2-digit",
                              minute: "2-digit",
                            })}
                          </span>
                        </div>
                        <p className="text-muted-foreground line-clamp-3 leading-relaxed">{h.mensagem}</p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>

        </div>
      </ScrollArea>
    </SheetContent>
  );
}

export function FaturaPreviewSheet({ fatura, onClose }: Props) {
  return (
    <Sheet open={!!fatura} onOpenChange={(open) => { if (!open) onClose(); }}>
      {fatura ? <FaturaPreviewContent fatura={fatura} onClose={onClose} /> : <SheetContent />}
    </Sheet>
  );
}
