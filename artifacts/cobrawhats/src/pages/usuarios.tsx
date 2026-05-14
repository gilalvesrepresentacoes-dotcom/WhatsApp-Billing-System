import { useState } from "react";
import { useTableKeyboard } from "@/hooks/use-table-keyboard";
import {
  useListUsuarios,
  useCriarUsuario,
  useAtualizarUsuario,
  useDeletarUsuario,
  useResetarSenhaUsuario,
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useToast } from "@/hooks/use-toast";
import { UserPlus, MoreVertical, Trash2, KeyRound, Power, Shield, User } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { getListUsuariosQueryKey } from "@workspace/api-client-react";

interface NovoUsuarioForm {
  email: string;
  nome: string;
  role: string;
}

export default function Usuarios() {
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const { data: usuarios, isLoading } = useListUsuarios();
  const { getRowProps: getRowPropsUsuario, handleKeyDown: handleTableKeyDown } = useTableKeyboard(usuarios?.length ?? 0);

  const [dialogAberto, setDialogAberto] = useState(false);
  const [form, setForm] = useState<NovoUsuarioForm>({ email: "", nome: "", role: "usuario" });
  const [formErro, setFormErro] = useState("");

  const [confirmarDelete, setConfirmarDelete] = useState<number | null>(null);
  const [confirmarReset, setConfirmarReset] = useState<number | null>(null);

  function invalidar() {
    queryClient.invalidateQueries({ queryKey: getListUsuariosQueryKey() });
  }

  const criar = useCriarUsuario({
    mutation: {
      onSuccess: () => {
        toast({ title: "Usuário criado com sucesso" });
        setDialogAberto(false);
        setForm({ email: "", nome: "", role: "usuario" });
        invalidar();
      },
      onError: (err: unknown) => {
        const msg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error;
        setFormErro(msg ?? "Erro ao criar usuário");
      },
    },
  });

  const atualizar = useAtualizarUsuario({
    mutation: {
      onSuccess: () => {
        toast({ title: "Usuário atualizado" });
        invalidar();
      },
    },
  });

  const deletar = useDeletarUsuario({
    mutation: {
      onSuccess: () => {
        toast({ title: "Usuário removido" });
        setConfirmarDelete(null);
        invalidar();
      },
    },
  });

  const resetarSenha = useResetarSenhaUsuario({
    mutation: {
      onSuccess: () => {
        toast({ title: "Senha resetada — usuário precisará criar nova senha no próximo acesso" });
        setConfirmarReset(null);
        invalidar();
      },
    },
  });

  function handleCriar(e: React.FormEvent) {
    e.preventDefault();
    setFormErro("");
    if (!form.email || !form.nome) {
      setFormErro("Email e nome são obrigatórios");
      return;
    }
    criar.mutate({ data: form });
  }

  function toggleAtivo(id: number, ativo: boolean) {
    atualizar.mutate({ id, data: { ativo: !ativo } });
  }

  const usuarioParaDelete = usuarios?.find((u) => u.id === confirmarDelete);
  const usuarioParaReset = usuarios?.find((u) => u.id === confirmarReset);

  return (
    <div className="p-6 max-w-4xl mx-auto space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Usuários</h1>
          <p className="text-sm text-gray-500 mt-1">Gerencie os usuários com acesso ao sistema</p>
        </div>
        <Button
          onClick={() => setDialogAberto(true)}
          className="bg-green-600 hover:bg-green-700 gap-2"
        >
          <UserPlus className="w-4 h-4" />
          Novo usuário
        </Button>
      </div>

      <div className="bg-white rounded-xl border shadow-sm overflow-hidden outline-none" tabIndex={0} onKeyDown={handleTableKeyDown}>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Nome</TableHead>
              <TableHead>Email</TableHead>
              <TableHead>Perfil</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="w-10" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading ? (
              <TableRow>
                <TableCell colSpan={5} className="text-center py-10 text-gray-400">
                  Carregando...
                </TableCell>
              </TableRow>
            ) : !usuarios || usuarios.length === 0 ? (
              <TableRow>
                <TableCell colSpan={5} className="text-center py-10 text-gray-400">
                  Nenhum usuário cadastrado
                </TableCell>
              </TableRow>
            ) : (
              usuarios.map((u, i) => (
                <TableRow key={u.id} {...getRowPropsUsuario(i)} className={!u.ativo ? "opacity-50" : ""}>
                  <TableCell className="font-medium">
                    <div className="flex items-center gap-2">
                      {u.role === "admin" ? (
                        <Shield className="w-3.5 h-3.5 text-green-600" />
                      ) : (
                        <User className="w-3.5 h-3.5 text-gray-400" />
                      )}
                      {u.nome}
                    </div>
                  </TableCell>
                  <TableCell className="text-gray-600">{u.email}</TableCell>
                  <TableCell>
                    <Badge variant={u.role === "admin" ? "default" : "secondary"} className="text-xs">
                      {u.role === "admin" ? "Administrador" : "Usuário"}
                    </Badge>
                  </TableCell>
                  <TableCell>
                    {u.primeiroAcesso ? (
                      <Badge variant="outline" className="text-xs text-amber-600 border-amber-300">
                        Aguardando acesso
                      </Badge>
                    ) : u.ativo ? (
                      <Badge variant="outline" className="text-xs text-green-700 border-green-300">
                        Ativo
                      </Badge>
                    ) : (
                      <Badge variant="outline" className="text-xs text-red-600 border-red-300">
                        Inativo
                      </Badge>
                    )}
                  </TableCell>
                  <TableCell>
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="icon" className="h-8 w-8">
                          <MoreVertical className="w-4 h-4" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem onClick={() => toggleAtivo(u.id, u.ativo)}>
                          <Power className="w-4 h-4 mr-2" />
                          {u.ativo ? "Desativar" : "Reativar"}
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={() => setConfirmarReset(u.id)}>
                          <KeyRound className="w-4 h-4 mr-2" />
                          Resetar senha
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                          onClick={() => setConfirmarDelete(u.id)}
                          className="text-red-600"
                        >
                          <Trash2 className="w-4 h-4 mr-2" />
                          Excluir usuário
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>

      {/* Dialog: Novo usuário */}
      <Dialog open={dialogAberto} onOpenChange={setDialogAberto}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Novo usuário</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleCriar} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="nome">Nome</Label>
              <Input
                id="nome"
                value={form.nome}
                onChange={(e) => setForm({ ...form, nome: e.target.value })}
                placeholder="Nome completo"
                autoFocus
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="email-novo">Email</Label>
              <Input
                id="email-novo"
                type="email"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                placeholder="email@exemplo.com"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="role">Perfil</Label>
              <Select value={form.role} onValueChange={(v) => setForm({ ...form, role: v })}>
                <SelectTrigger id="role">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="usuario">Usuário</SelectItem>
                  <SelectItem value="admin">Administrador</SelectItem>
                </SelectContent>
              </Select>
            </div>
            {formErro && <p className="text-sm text-red-500">{formErro}</p>}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setDialogAberto(false)}>
                Cancelar
              </Button>
              <Button type="submit" className="bg-green-600 hover:bg-green-700" disabled={criar.isPending}>
                {criar.isPending ? "Criando..." : "Criar usuário"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Confirm: Excluir */}
      <AlertDialog open={confirmarDelete !== null} onOpenChange={() => setConfirmarDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir usuário</AlertDialogTitle>
            <AlertDialogDescription>
              Tem certeza que deseja excluir <strong>{usuarioParaDelete?.nome}</strong>?
              Esta ação não pode ser desfeita.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              className="bg-red-600 hover:bg-red-700"
              onClick={() => confirmarDelete !== null && deletar.mutate({ id: confirmarDelete })}
            >
              Excluir
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Confirm: Resetar senha */}
      <AlertDialog open={confirmarReset !== null} onOpenChange={() => setConfirmarReset(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Resetar senha</AlertDialogTitle>
            <AlertDialogDescription>
              A senha de <strong>{usuarioParaReset?.nome}</strong> será apagada. No próximo acesso,
              o usuário precisará criar uma nova senha.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => confirmarReset !== null && resetarSenha.mutate({ id: confirmarReset })}
            >
              Confirmar
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
