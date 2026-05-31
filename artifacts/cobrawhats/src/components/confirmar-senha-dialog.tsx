import { useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogDescription,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Lock, Eye, EyeOff } from "lucide-react";
import { useVerificarSenha } from "@workspace/api-client-react";

interface ConfirmarSenhaDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title?: string;
  description?: string;
  onConfirm: () => void | Promise<void>;
  confirmLabel?: string;
  isDestructive?: boolean;
}

export function ConfirmarSenhaDialog({
  open,
  onOpenChange,
  title = "Confirmar exclusão",
  description = "Para prosseguir com esta ação, confirme sua senha.",
  onConfirm,
  confirmLabel = "Confirmar exclusão",
  isDestructive = true,
}: ConfirmarSenhaDialogProps) {
  const [senha, setSenha] = useState("");
  const [showSenha, setShowSenha] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const verificar = useVerificarSenha();

  function handleClose(open: boolean) {
    if (!confirming) {
      setSenha("");
      setErro(null);
      onOpenChange(open);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErro(null);
    setConfirming(true);
    try {
      await verificar.mutateAsync({ data: { senha } });
      setSenha("");
      onOpenChange(false);
      await onConfirm();
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error
        ?? (err instanceof Error ? err.message : "Erro ao verificar senha");
      setErro(msg);
    } finally {
      setConfirming(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Lock className="h-4 w-4 text-destructive" />
            {title}
          </DialogTitle>
          {description && <DialogDescription>{description}</DialogDescription>}
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4 pt-2">
          <div className="space-y-1.5">
            <Label htmlFor="confirmar-senha">Sua senha</Label>
            <div className="relative">
              <Input
                id="confirmar-senha"
                type={showSenha ? "text" : "password"}
                value={senha}
                onChange={(e) => { setSenha(e.target.value); setErro(null); }}
                placeholder="Digite sua senha"
                autoFocus
                autoComplete="current-password"
                className={erro ? "border-destructive pr-10" : "pr-10"}
                disabled={confirming}
              />
              <button
                type="button"
                className="absolute inset-y-0 right-3 flex items-center text-muted-foreground hover:text-foreground"
                onClick={() => setShowSenha((v) => !v)}
                tabIndex={-1}
              >
                {showSenha ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
            {erro && <p className="text-sm text-destructive">{erro}</p>}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => handleClose(false)} disabled={confirming}>
              Cancelar
            </Button>
            <Button
              type="submit"
              variant={isDestructive ? "destructive" : "default"}
              disabled={!senha || confirming}
            >
              {confirming ? "Verificando..." : confirmLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
