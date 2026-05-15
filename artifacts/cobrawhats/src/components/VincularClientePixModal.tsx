import { useState, useMemo } from "react";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Loader2, Search, UserCheck, Link2 } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import {
  useListClientes,
  useVincularPixExtracao,
  type PixExtracao,
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { cn } from "@/lib/utils";

interface Props {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  item: PixExtracao;
  onVinculado?: () => void;
}

export function VincularClientePixModal({ open, onOpenChange, item, onVinculado }: Props) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [search, setSearch] = useState("");
  const [vinculandoId, setVinculandoId] = useState<number | null>(null);

  const { data: clientes, isLoading } = useListClientes(undefined, { query: { enabled: open, queryKey: ["listClientes"] } });
  const vincular = useVincularPixExtracao();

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

  function handleVincular(clienteId: number, nome: string) {
    setVinculandoId(clienteId);
    vincular.mutate(
      { id: item.id, data: { clienteId } },
      {
        onSuccess: () => {
          qc.invalidateQueries({ queryKey: ["listarPixExtracoes"] });
          toast({ title: `Vinculado a ${nome}!` });
          onVinculado?.();
          onOpenChange(false);
        },
        onError: () => {
          toast({ title: "Erro ao vincular", variant: "destructive" });
          setVinculandoId(null);
        },
      },
    );
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md w-full max-h-[80vh] flex flex-col">
        <DialogHeader className="shrink-0">
          <DialogTitle className="flex items-center gap-2">
            <Link2 className="h-5 w-5 text-green-600" />
            Vincular cliente ao PIX
          </DialogTitle>
          <DialogDescription>
            {item.clienteNome
              ? `Extraído como: ${item.clienteNome}`
              : "Selecione o cliente que fará o pagamento"}
          </DialogDescription>
        </DialogHeader>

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
          {isLoading ? (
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
              const vinculando = vinculandoId === c.id;
              return (
                <button
                  key={c.id}
                  disabled={isAtual || vincular.isPending}
                  onClick={() => handleVincular(c.id, c.nome)}
                  className={cn(
                    "w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-left transition-colors",
                    isAtual
                      ? "bg-green-50 dark:bg-green-900/20 border border-green-200 dark:border-green-800 cursor-default"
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
                      <UserCheck className="h-3.5 w-3.5" /> Vinculado
                    </span>
                  )}
                  {vinculando && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
                </button>
              );
            })
          )}
        </div>

        <div className="shrink-0 pt-2 border-t">
          <Button variant="outline" className="w-full" onClick={() => onOpenChange(false)}>
            Fechar
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
