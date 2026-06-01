import { useState, useMemo } from "react";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Loader2, Search, UserCheck, Link2, ArrowLeft, FileText, SkipForward } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import {
  useListClientes,
  useListFaturas,
  useVincularPixExtracao,
  type PixExtracao,
  type Fatura,
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { cn } from "@/lib/utils";

interface Props {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  item: PixExtracao;
  onVinculado?: () => void;
}

type Step = "cliente" | "fatura";

function formatBRL(v: string | number | null | undefined) {
  const n = parseFloat(String(v ?? "0"));
  return isNaN(n) ? "—" : n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

function formatDate(v: string | null | undefined) {
  if (!v) return "—";
  const [y, m, d] = v.split("-");
  return `${d}/${m}/${y}`;
}

function statusColor(s: string) {
  if (s === "pago") return "bg-green-100 text-green-700";
  if (s === "atrasado") return "bg-red-100 text-red-700";
  return "bg-yellow-100 text-yellow-700";
}

export function VincularClientePixModal({ open, onOpenChange, item, onVinculado }: Props) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [step, setStep] = useState<Step>("cliente");
  const [search, setSearch] = useState("");
  const [selectedCliente, setSelectedCliente] = useState<{ id: number; nome: string } | null>(null);
  const [vinculandoId, setVinculandoId] = useState<number | null>(null);

  const { data: clientes, isLoading: loadingClientes } = useListClientes(undefined, {
    query: { enabled: open, queryKey: ["listClientes"] },
  });
  const { data: faturas, isLoading: loadingFaturas } = useListFaturas(
    { clienteId: selectedCliente?.id, status: "todos" },
    { query: { enabled: open && step === "fatura" && !!selectedCliente, queryKey: ["listFaturas", selectedCliente?.id] } },
  );
  const vincular = useVincularPixExtracao();

  const faturasNaoPagas = useMemo(
    () => (faturas ?? []).filter((f) => f.status !== "pago"),
    [faturas],
  );

  const filtrados = useMemo(() => {
    if (!clientes) return [];
    const q = search.trim().toLowerCase();
    if (!q) return clientes;
    return clientes.filter(
      (c) =>
        c.nome.toLowerCase().includes(q) ||
        c.telefone?.replace(/\D/g, "").includes(q.replace(/\D/g, "")) ||
        (c.codigoExterno ?? "").toLowerCase().includes(q),
    );
  }, [clientes, search]);

  function handleSelectCliente(clienteId: number, nome: string) {
    setSelectedCliente({ id: clienteId, nome });
    setSearch("");
    setStep("fatura");
  }

  function handleVincular(clienteId: number, faturaId?: number) {
    setVinculandoId(faturaId ?? -1);
    vincular.mutate(
      { id: item.id, data: { clienteId, ...(faturaId ? { faturaId } : {}) } },
      {
        onSuccess: () => {
          qc.invalidateQueries({ queryKey: ["listarPixExtracoes"] });
          qc.invalidateQueries({ queryKey: ["listFaturas"] });
          toast({ title: faturaId ? "Vinculado ao cliente e fatura!" : `Vinculado a ${selectedCliente?.nome ?? "cliente"}!` });
          onVinculado?.();
          handleClose();
        },
        onError: () => {
          toast({ title: "Erro ao vincular", variant: "destructive" });
          setVinculandoId(null);
        },
      },
    );
  }

  function handleClose() {
    onOpenChange(false);
    setStep("cliente");
    setSearch("");
    setSelectedCliente(null);
    setVinculandoId(null);
  }

  function handleBack() {
    setStep("cliente");
    setSearch("");
    setVinculandoId(null);
  }

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent className="max-w-md w-full max-h-[80vh] flex flex-col">
        <DialogHeader className="shrink-0">
          <DialogTitle className="flex items-center gap-2">
            <Link2 className="h-5 w-5 text-green-600" />
            {step === "cliente" ? "Vincular cliente ao PIX" : `Vincular fatura — ${selectedCliente?.nome}`}
          </DialogTitle>
          <DialogDescription>
            {step === "cliente"
              ? (item.clienteNome ? `Extraído como: ${item.clienteNome}` : "Selecione o cliente que fará o pagamento")
              : `Valor extraído: ${formatBRL(item.valor)} · Venc: ${formatDate(item.vencimento ?? undefined)} — Selecione a fatura correspondente`}
          </DialogDescription>
        </DialogHeader>

        {step === "cliente" ? (
          <>
            <div className="shrink-0 relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder="Buscar por nome, telefone ou código..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="pl-9"
                autoFocus
              />
            </div>

            <div className="flex-1 overflow-y-auto min-h-0 space-y-1 pr-1">
              {loadingClientes ? (
                <div className="flex items-center justify-center py-8">
                  <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
                </div>
              ) : filtrados.length === 0 ? (
                <p className="text-center text-sm text-muted-foreground py-8">
                  {search ? "Nenhum cliente encontrado." : "Nenhum cliente cadastrado."}
                </p>
              ) : (
                filtrados.map((c) => {
                  const isAtual = c.id === item.clienteId;
                  return (
                    <button
                      key={c.id}
                      disabled={vincular.isPending}
                      onClick={() => handleSelectCliente(c.id, c.nome)}
                      className={cn(
                        "w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-left transition-colors",
                        isAtual
                          ? "bg-green-50 dark:bg-green-900/20 border border-green-200 dark:border-green-800 hover:bg-green-100 cursor-pointer"
                          : "hover:bg-muted/60 cursor-pointer",
                      )}
                    >
                      <div className="h-8 w-8 rounded-full bg-muted flex items-center justify-center text-xs font-bold flex-shrink-0">
                        {c.nome[0]?.toUpperCase()}
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium truncate">{c.nome}</p>
                        {c.telefone && (
                          <p className="text-xs text-muted-foreground font-mono">{c.telefone}</p>
                        )}
                      </div>
                      {isAtual && (
                        <span className="flex items-center gap-1 text-xs text-green-700 dark:text-green-400 font-medium">
                          <UserCheck className="h-3.5 w-3.5" /> Atual
                        </span>
                      )}
                    </button>
                  );
                })
              )}
            </div>
          </>
        ) : (
          <>
            <div className="flex-1 overflow-y-auto min-h-0 space-y-1 pr-1">
              {loadingFaturas ? (
                <div className="flex items-center justify-center py-8">
                  <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
                </div>
              ) : faturasNaoPagas.length === 0 ? (
                <p className="text-center text-sm text-muted-foreground py-8">
                  Nenhuma fatura pendente/atrasada para este cliente.
                </p>
              ) : (
                faturasNaoPagas.map((f: Fatura) => {
                  const isMatch =
                    item.valor != null &&
                    item.vencimento != null &&
                    Math.abs(parseFloat(String(item.valor)) - parseFloat(String(f.valor))) < 0.01 &&
                    String(item.vencimento).substring(0, 10) === String(f.vencimento).substring(0, 10);
                  const vinculando = vinculandoId === f.id;
                  return (
                    <button
                      key={f.id}
                      disabled={vincular.isPending}
                      onClick={() => handleVincular(selectedCliente!.id, f.id)}
                      className={cn(
                        "w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-left transition-colors cursor-pointer",
                        isMatch
                          ? "bg-green-50 dark:bg-green-900/20 border border-green-200 dark:border-green-800 hover:bg-green-100"
                          : "hover:bg-muted/60",
                      )}
                    >
                      <FileText className={cn("h-5 w-5 flex-shrink-0", isMatch ? "text-green-600" : "text-muted-foreground")} />
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium truncate">
                          {f.numeroPedido ? `Pedido ${f.numeroPedido}` : `Fatura #${f.id}`}
                          {f.descricao ? ` · ${f.descricao}` : ""}
                          {isMatch && <span className="ml-1.5 text-xs text-green-600 font-semibold">✓ match</span>}
                        </p>
                        <p className="text-xs text-muted-foreground font-mono">
                          {formatBRL(f.valor)} · venc. {formatDate(f.vencimento)}
                          {f.numeroPedido && <span className="ml-1.5 opacity-50">#{f.id}</span>}
                        </p>
                      </div>
                      <Badge className={cn("text-xs shrink-0", statusColor(f.status))}>
                        {f.status}
                      </Badge>
                      {vinculando && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
                    </button>
                  );
                })
              )}
            </div>
          </>
        )}

        <div className="shrink-0 pt-2 border-t flex gap-2">
          {step === "fatura" && (
            <Button variant="outline" size="sm" onClick={handleBack} className="gap-1.5" disabled={vincular.isPending}>
              <ArrowLeft className="h-3.5 w-3.5" /> Voltar
            </Button>
          )}
          {step === "fatura" && (
            <Button
              variant="outline"
              size="sm"
              className="gap-1.5 flex-1"
              disabled={vincular.isPending}
              onClick={() => handleVincular(selectedCliente!.id)}
            >
              {vinculandoId === -1
                ? <Loader2 className="h-3.5 w-3.5 animate-spin" />
                : <SkipForward className="h-3.5 w-3.5" />}
              Vincular só ao cliente
            </Button>
          )}
          <Button variant="outline" className={cn("w-full", step === "fatura" && "flex-none w-auto")} onClick={handleClose}>
            Fechar
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
