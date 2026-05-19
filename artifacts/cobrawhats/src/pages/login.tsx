import { useState } from "react";
import { useLogin, usePrimeiroAcesso } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Lock, Eye, EyeOff, Mail, KeyRound } from "lucide-react";

const LEMBRAR_KEY = "cobrawhats_lembrar_email";

interface LoginProps {
  onSuccess: (token: string, role: string, nome: string) => void;
}

type Modo = "login" | "primeiro-acesso";

export default function Login({ onSuccess }: LoginProps) {
  const savedEmail = localStorage.getItem(LEMBRAR_KEY) ?? "";
  const [modo, setModo] = useState<Modo>("login");
  const [email, setEmail] = useState(savedEmail);
  const [senha, setSenha] = useState("");
  const [confirmar, setConfirmar] = useState("");
  const [inviteToken, setInviteToken] = useState("");
  const [mostrar, setMostrar] = useState(false);
  const [erro, setErro] = useState("");
  const [lembrar, setLembrar] = useState(!!savedEmail);

  const loginMutation = useLogin({
    mutation: {
      onSuccess: (data) => {
        if (lembrar) {
          localStorage.setItem(LEMBRAR_KEY, email);
        } else {
          localStorage.removeItem(LEMBRAR_KEY);
        }
        onSuccess(data.token, data.role, data.nome);
      },
      onError: (err: unknown) => {
        const msg = (err as { data?: { error?: string } })?.data?.error;
        setErro(msg ?? "Credenciais inválidas");
        setSenha("");
      },
    },
  });

  const primeiroAcesso = usePrimeiroAcesso({
    mutation: {
      onSuccess: (data) => {
        onSuccess(data.token, data.role, data.nome);
      },
      onError: (err: unknown) => {
        const msg = (err as { data?: { error?: string } })?.data?.error;
        setErro(msg ?? "Erro ao definir senha");
      },
    },
  });

  function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setErro("");
    if (!email) { setErro("Digite seu email."); return; }
    if (!senha) { setErro("Digite sua senha."); return; }
    loginMutation.mutate({ data: { email, senha } });
  }

  function handlePrimeiroAcesso(e: React.FormEvent) {
    e.preventDefault();
    setErro("");
    if (!email) { setErro("Digite seu email."); return; }
    if (!inviteToken.trim()) { setErro("Digite o token de convite fornecido pelo administrador."); return; }
    if (!senha || senha.length < 6) { setErro("A senha deve ter pelo menos 6 caracteres."); return; }
    if (senha !== confirmar) { setErro("As senhas não coincidem."); return; }
    primeiroAcesso.mutate({ data: { email, senha, inviteToken: inviteToken.trim() } });
  }

  function mudarModo(novoModo: Modo) {
    setModo(novoModo);
    setSenha("");
    setConfirmar("");
    setInviteToken("");
    setErro("");
  }

  const isPending = loginMutation.isPending || primeiroAcesso.isPending;

  return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-green-50 to-emerald-100 p-4">
      <div className="w-full max-w-sm">
        <div className="bg-white rounded-2xl shadow-xl p-8">
          <div className="flex flex-col items-center mb-8">
            <div className="w-16 h-16 bg-green-600 rounded-2xl flex items-center justify-center mb-4 shadow-lg">
              {modo === "login" ? (
                <Lock className="w-8 h-8 text-white" />
              ) : (
                <KeyRound className="w-8 h-8 text-white" />
              )}
            </div>
            <h1 className="text-2xl font-bold text-gray-900">CobraWhats</h1>
            <p className="text-sm text-gray-500 mt-1">
              {modo === "login" ? "Acesse sua conta" : "Definir senha — primeiro acesso"}
            </p>
          </div>

          {/* Modo: Login normal */}
          {modo === "login" && (
            <form onSubmit={handleLogin} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="email">Email</Label>
                <div className="relative">
                  <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                  <Input
                    id="email"
                    type="email"
                    value={email}
                    onChange={(e) => { setEmail(e.target.value); setErro(""); }}
                    placeholder="seu@email.com"
                    autoFocus
                    className={`pl-10 ${erro ? "border-red-400" : ""}`}
                  />
                </div>
              </div>

              <div className="space-y-2">
                <Label htmlFor="senha">Senha</Label>
                <div className="relative">
                  <Input
                    id="senha"
                    type={mostrar ? "text" : "password"}
                    value={senha}
                    onChange={(e) => { setSenha(e.target.value); setErro(""); }}
                    placeholder="••••••••"
                    className={erro ? "border-red-400 pr-10" : "pr-10"}
                  />
                  <button
                    type="button"
                    onClick={() => setMostrar(!mostrar)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
                  >
                    {mostrar ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                {erro && <p className="text-sm text-red-500">{erro}</p>}
              </div>

              <div className="flex items-center gap-2">
                <Checkbox
                  id="lembrar"
                  checked={lembrar}
                  onCheckedChange={(v) => setLembrar(Boolean(v))}
                />
                <label htmlFor="lembrar" className="text-sm text-gray-600 cursor-pointer select-none">
                  Lembrar meu usuário
                </label>
              </div>

              <Button
                type="submit"
                className="w-full bg-green-600 hover:bg-green-700"
                disabled={isPending}
              >
                {isPending ? "Entrando..." : "Entrar"}
              </Button>

              <div className="text-center">
                <button
                  type="button"
                  onClick={() => mudarModo("primeiro-acesso")}
                  className="text-sm text-green-700 hover:text-green-900 hover:underline"
                >
                  Primeiro acesso? Use seu token de convite
                </button>
              </div>
            </form>
          )}

          {/* Modo: Primeiro acesso */}
          {modo === "primeiro-acesso" && (
            <form onSubmit={handlePrimeiroAcesso} className="space-y-4">
              <div className="bg-green-50 border border-green-200 rounded-lg p-3 text-sm text-green-800">
                Insira seu email, o token de convite enviado pelo administrador e crie uma senha segura.
              </div>

              <div className="space-y-2">
                <Label htmlFor="email-pa">Email</Label>
                <div className="relative">
                  <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                  <Input
                    id="email-pa"
                    type="email"
                    value={email}
                    onChange={(e) => { setEmail(e.target.value); setErro(""); }}
                    placeholder="seu@email.com"
                    autoFocus
                    className={`pl-10 ${erro ? "border-red-400" : ""}`}
                  />
                </div>
              </div>

              <div className="space-y-2">
                <Label htmlFor="invite-token">Token de convite</Label>
                <Input
                  id="invite-token"
                  type="text"
                  value={inviteToken}
                  onChange={(e) => { setInviteToken(e.target.value); setErro(""); }}
                  placeholder="Token fornecido pelo administrador"
                  className={erro ? "border-red-400" : ""}
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="senha-nova">Nova senha</Label>
                <div className="relative">
                  <Input
                    id="senha-nova"
                    type={mostrar ? "text" : "password"}
                    value={senha}
                    onChange={(e) => { setSenha(e.target.value); setErro(""); }}
                    placeholder="Mínimo 6 caracteres"
                    className={erro ? "border-red-400 pr-10" : "pr-10"}
                  />
                  <button
                    type="button"
                    onClick={() => setMostrar(!mostrar)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
                  >
                    {mostrar ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div className="space-y-2">
                <Label htmlFor="confirmar">Confirmar senha</Label>
                <Input
                  id="confirmar"
                  type={mostrar ? "text" : "password"}
                  value={confirmar}
                  onChange={(e) => { setConfirmar(e.target.value); setErro(""); }}
                  placeholder="Repita a senha"
                  className={erro ? "border-red-400" : ""}
                />
              </div>

              {erro && <p className="text-sm text-red-500">{erro}</p>}

              <Button
                type="submit"
                className="w-full bg-green-600 hover:bg-green-700"
                disabled={isPending}
              >
                {isPending ? "Criando acesso..." : "Criar senha e entrar"}
              </Button>

              <div className="text-center">
                <button
                  type="button"
                  onClick={() => mudarModo("login")}
                  className="text-sm text-gray-500 hover:text-gray-700 hover:underline"
                >
                  Já tenho senha — fazer login
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
