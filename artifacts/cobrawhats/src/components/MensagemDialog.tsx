import { useState } from "react";
import { Copy, Check, MessageSquare } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";

const TIPO_LABELS: Record<string, string> = {
  preventiva: "Preventiva",
  dia_vencimento: "Dia do Vencimento",
  atraso_curto: "Atraso Curto",
  negociacao: "Negociação",
  formal: "Formal",
};

const TIPO_COLORS: Record<string, string> = {
  preventiva: "bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-400",
  dia_vencimento: "bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-400",
  atraso_curto: "bg-orange-100 text-orange-800 dark:bg-orange-900/30 dark:text-orange-400",
  negociacao: "bg-purple-100 text-purple-800 dark:bg-purple-900/30 dark:text-purple-400",
  formal: "bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-400",
};

interface MensagemDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  titulo: string;
  destinatario: string;
  telefone?: string;
  tipo?: string | null;
  mensagem: string;
}

export function MensagemDialog({
  open,
  onOpenChange,
  titulo,
  destinatario,
  telefone,
  tipo,
  mensagem,
}: MensagemDialogProps) {
  const [copied, setCopied] = useState(false);
  const { toast } = useToast();

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(mensagem);
      setCopied(true);
      toast({ title: "Copiado!", description: "Mensagem copiada para a area de transferencia." });
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast({ title: "Erro ao copiar", variant: "destructive" });
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <MessageSquare className="h-5 w-5 text-primary" />
            {titulo}
          </DialogTitle>
          <DialogDescription asChild>
            <div className="flex flex-col gap-1 mt-1">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-sm text-muted-foreground">Para: <strong className="text-foreground">{destinatario}</strong></span>
                {telefone && (
                  <span className="text-xs text-muted-foreground">{telefone}</span>
                )}
              </div>
              {tipo && (
                <Badge
                  variant="secondary"
                  className={cn("w-fit text-xs", TIPO_COLORS[tipo])}
                >
                  {TIPO_LABELS[tipo] ?? tipo}
                </Badge>
              )}
            </div>
          </DialogDescription>
        </DialogHeader>

        {mensagem ? (
          <div className="space-y-3">
            <div
              className="bg-muted rounded-lg p-4 text-sm whitespace-pre-wrap font-mono leading-relaxed border text-foreground"
              data-testid="text-mensagem-preview"
            >
              {mensagem}
            </div>
            <Button
              onClick={handleCopy}
              variant="outline"
              className="w-full gap-2"
              data-testid="button-copiar-mensagem"
            >
              {copied ? (
                <>
                  <Check className="h-4 w-4 text-green-600" />
                  Copiado!
                </>
              ) : (
                <>
                  <Copy className="h-4 w-4" />
                  Copiar mensagem
                </>
              )}
            </Button>
          </div>
        ) : (
          <div className="text-center py-6 text-muted-foreground text-sm">
            Nenhuma mensagem disponivel para este item.
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

interface MensagemButtonsProps {
  mensagem: string;
  destinatario: string;
  telefone?: string;
  tipo?: string | null;
  titulo?: string;
  disabled?: boolean;
}

export function MensagemButtons({
  mensagem,
  destinatario,
  telefone,
  tipo,
  titulo = "Visualizar Mensagem",
  disabled = false,
}: MensagemButtonsProps) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const { toast } = useToast();

  const handleCopy = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!mensagem) return;
    try {
      await navigator.clipboard.writeText(mensagem);
      setCopied(true);
      toast({ title: "Copiado!", description: "Mensagem copiada para a area de transferencia." });
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast({ title: "Erro ao copiar", variant: "destructive" });
    }
  };

  return (
    <>
      <Button
        variant="ghost"
        size="sm"
        onClick={() => setOpen(true)}
        disabled={disabled || !mensagem}
        className="gap-1.5 text-xs h-8 px-2"
        data-testid={`button-visualizar-mensagem-${destinatario}`}
        title="Visualizar mensagem"
      >
        <MessageSquare className="h-3.5 w-3.5" />
        Visualizar
      </Button>
      <Button
        variant="ghost"
        size="sm"
        onClick={handleCopy}
        disabled={disabled || !mensagem}
        className="gap-1.5 text-xs h-8 px-2"
        data-testid={`button-copiar-${destinatario}`}
        title="Copiar mensagem"
      >
        {copied ? (
          <Check className="h-3.5 w-3.5 text-green-600" />
        ) : (
          <Copy className="h-3.5 w-3.5" />
        )}
        Copiar
      </Button>

      <MensagemDialog
        open={open}
        onOpenChange={setOpen}
        titulo={titulo}
        destinatario={destinatario}
        telefone={telefone}
        tipo={tipo}
        mensagem={mensagem}
      />
    </>
  );
}
