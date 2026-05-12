import { useState, useEffect } from "react";
import { type Fatura, useRegistrarHistoricoMensagem, getListHistoricoMensagensQueryKey } from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import {
  type TipoMensagem,
  gerarMensagemParaFatura,
  gerarMensagemPreventiva,
  gerarMensagemDiaVencimento,
  gerarMensagemAtrasoCurto,
  gerarMensagemNegociacao,
  gerarMensagemFormal,
} from "@/lib/mensagens";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { Copy, Check, RotateCcw, ExternalLink, MessageCircle, Sparkles } from "lucide-react";
import { useToast } from "@/hooks/use-toast";

const TIPOS: TipoMensagem[] = [
  "preventiva",
  "dia_vencimento",
  "atraso_curto",
  "negociacao",
  "formal",
];

const TIPO_LABELS: Record<TipoMensagem, string> = {
  preventiva: "Preventiva",
  dia_vencimento: "Dia do Vencimento",
  atraso_curto: "Atraso Curto",
  negociacao: "Negociação",
  formal: "Formal",
};

const TIPO_COLORS: Record<TipoMensagem, string> = {
  preventiva: "border-blue-200 text-blue-700 hover:bg-blue-50 bg-white",
  dia_vencimento: "border-amber-200 text-amber-700 hover:bg-amber-50 bg-white",
  atraso_curto: "border-orange-200 text-orange-700 hover:bg-orange-50 bg-white",
  negociacao: "border-purple-200 text-purple-700 hover:bg-purple-50 bg-white",
  formal: "border-red-200 text-red-700 hover:bg-red-50 bg-white",
};

const TIPO_SELECTED: Record<TipoMensagem, string> = {
  preventiva: "bg-blue-600 border-blue-600 text-white",
  dia_vencimento: "bg-amber-500 border-amber-500 text-white",
  atraso_curto: "bg-orange-500 border-orange-500 text-white",
  negociacao: "bg-purple-600 border-purple-600 text-white",
  formal: "bg-red-600 border-red-600 text-white",
};

function gerarPorTipo(tipo: TipoMensagem, fatura: Fatura, nomeEmpresa: string): string {
  const link = fatura.linkPagamento ?? `https://pagamento.cobrawhats.com/pay/${fatura.id}`;
  const descricao = fatura.descricao ?? "Fatura";
  const dias = fatura.diasAtraso ?? 1;

  switch (tipo) {
    case "preventiva":
      return gerarMensagemPreventiva(fatura.clienteNome, fatura.valor, fatura.vencimento, link, descricao, nomeEmpresa);
    case "dia_vencimento":
      return gerarMensagemDiaVencimento(fatura.clienteNome, fatura.valor, link, descricao, nomeEmpresa);
    case "atraso_curto":
      return gerarMensagemAtrasoCurto(fatura.clienteNome, fatura.valor, dias, link, descricao, nomeEmpresa);
    case "negociacao":
      return gerarMensagemNegociacao(fatura.clienteNome, fatura.valor, dias, link, descricao, nomeEmpresa);
    case "formal":
      return gerarMensagemFormal(fatura.clienteNome, fatura.valor, dias, descricao, nomeEmpresa);
  }
}

interface FaturaComposerDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  fatura: Fatura;
  nomeEmpresa?: string;
}

export function FaturaComposerDialog({
  open,
  onOpenChange,
  fatura,
  nomeEmpresa = "Minha Empresa",
}: FaturaComposerDialogProps) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const registrar = useRegistrarHistoricoMensagem();

  const calcTipoAuto = (): TipoMensagem => {
    const { tipo } = gerarMensagemParaFatura(fatura, nomeEmpresa);
    return tipo ?? "atraso_curto";
  };

  const [tipoAuto, setTipoAuto] = useState<TipoMensagem>(calcTipoAuto);
  const [tipoSelecionado, setTipoSelecionado] = useState<TipoMensagem>(calcTipoAuto);
  const [mensagem, setMensagem] = useState(() => gerarPorTipo(calcTipoAuto(), fatura, nomeEmpresa));
  const [mensagemGerada, setMensagemGerada] = useState(() => gerarPorTipo(calcTipoAuto(), fatura, nomeEmpresa));
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!open) return;
    const t = calcTipoAuto();
    const msg = gerarPorTipo(t, fatura, nomeEmpresa);
    setTipoAuto(t);
    setTipoSelecionado(t);
    setMensagem(msg);
    setMensagemGerada(msg);
    setCopied(false);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, fatura.id]);

  function handleTipoChange(t: TipoMensagem) {
    const msg = gerarPorTipo(t, fatura, nomeEmpresa);
    setTipoSelecionado(t);
    setMensagem(msg);
    setMensagemGerada(msg);
  }

  function handleRestaurar() {
    setMensagem(mensagemGerada);
  }

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(mensagem);
      setCopied(true);
      toast({ title: "Copiado!", description: "Mensagem copiada para a área de transferência." });
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast({ title: "Erro ao copiar", variant: "destructive" });
    }
  }

  function handleWhatsApp() {
    const phone = (fatura.clienteTelefone ?? "").replace(/\D/g, "");
    if (!phone) {
      toast({
        title: "Telefone não cadastrado",
        description: "Este cliente não possui telefone cadastrado.",
        variant: "destructive",
      });
      return;
    }
    const url = `https://web.whatsapp.com/send?phone=${phone}&text=${encodeURIComponent(mensagem)}`;
    window.open(url, "cobrawhats_whatsapp");

    registrar.mutate(
      {
        id: fatura.clienteId,
        data: {
          faturaId: fatura.id,
          tipoMensagem: tipoSelecionado,
          mensagem,
        },
      },
      {
        onSuccess: () => {
          queryClient.invalidateQueries({ queryKey: getListHistoricoMensagensQueryKey(fatura.clienteId) });
        },
      }
    );
  }

  const isEditado = mensagem !== mensagemGerada;

  const statusHint =
    (fatura.diasAtraso ?? 0) > 0
      ? `${fatura.diasAtraso} dia(s) em atraso`
      : (fatura.diasParaVencer ?? null) != null
        ? `vence em ${fatura.diasParaVencer} dia(s)`
        : null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl max-h-[90vh] flex flex-col">
        <DialogHeader className="shrink-0">
          <DialogTitle className="flex items-center gap-2">
            <MessageCircle className="h-5 w-5 text-green-600" />
            Mensagem WhatsApp
          </DialogTitle>
          <DialogDescription asChild>
            <div className="text-sm">
              <span className="font-semibold text-foreground">{fatura.clienteNome}</span>
              <span className="text-muted-foreground">
                {" · "}Fatura #{fatura.id}
              </span>
              {fatura.clienteTelefone && (
                <span className="text-muted-foreground text-xs ml-1">
                  · {fatura.clienteTelefone}
                </span>
              )}
            </div>
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-4 overflow-y-auto flex-1 min-h-0 pr-1">
          {/* Seletor de tipo */}
          <div className="space-y-2 shrink-0">
            <div className="flex items-center gap-1.5">
              <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
                Tipo de mensagem
              </p>
              {statusHint && (
                <span className="text-xs text-muted-foreground">— {statusHint}</span>
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              {TIPOS.map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => handleTipoChange(t)}
                  className={cn(
                    "flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-medium border transition-all",
                    tipoSelecionado === t
                      ? TIPO_SELECTED[t]
                      : TIPO_COLORS[t],
                  )}
                >
                  {t === tipoAuto && (
                    <Sparkles className="h-3 w-3 shrink-0" />
                  )}
                  {TIPO_LABELS[t]}
                </button>
              ))}
            </div>
            {statusHint && (
              <p className="text-xs text-muted-foreground flex items-center gap-1">
                <Sparkles className="h-3 w-3 inline" />
                Tipo sugerido automaticamente com base no status da fatura
              </p>
            )}
          </div>

          {/* Textarea editável */}
          <div className="space-y-1.5 flex-1 flex flex-col min-h-0">
            <div className="flex items-center justify-between shrink-0">
              <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
                Mensagem
              </p>
              {isEditado && (
                <button
                  type="button"
                  onClick={handleRestaurar}
                  className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground transition-colors"
                >
                  <RotateCcw className="h-3 w-3" />
                  Restaurar gerado
                </button>
              )}
            </div>
            <Textarea
              value={mensagem}
              onChange={(e) => setMensagem(e.target.value)}
              rows={10}
              className="font-mono text-xs resize-none flex-1"
            />
          </div>
        </div>

        {/* Ações */}
        <div className="flex gap-2 pt-2 shrink-0 border-t">
          <Button
            onClick={handleCopy}
            variant="outline"
            className="flex-1 gap-2"
          >
            {copied ? (
              <Check className="h-4 w-4 text-green-600" />
            ) : (
              <Copy className="h-4 w-4" />
            )}
            {copied ? "Copiado!" : "Copiar"}
          </Button>
          <Button
            onClick={handleWhatsApp}
            className="flex-1 gap-2 bg-green-600 hover:bg-green-700 text-white"
          >
            <ExternalLink className="h-4 w-4" />
            Abrir no WhatsApp Web
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
