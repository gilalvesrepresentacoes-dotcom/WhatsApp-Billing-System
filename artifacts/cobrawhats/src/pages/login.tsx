import { useEffect, useRef, useState } from "react";
import { useVerificarEmail, useLogin, usePrimeiroAcesso } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Lock, Eye, EyeOff, Mail, ArrowLeft } from "lucide-react";

const LEMBRAR_KEY = "cobrawhats_lembrar_email";

interface LoginProps {
  onSuccess: (token: string, role: string, nome: string) => void;
}

type Etapa = "email" | "senha" | "primeiro-acesso";

export default function Login({ onSuccess }: LoginProps) {
  const [etapa, setEtapa] = useState<Etapa>("email");
  const [email, setEmail] = useState("");
  const [senha, setSenha] = useState("");
  const [confirmar, setConfirmar] = useState("");
  const [nomeUsuario, setNomeUsuario] = useState("");
  const [mostrar, setMostrar] = useState(false);
  const [erro, setErro] = useState("");
  const [lembrar, setLembrar] = useState(false);
  const autoVerificado = useRef(false);

  const verificar = useVerificarEmail({
    mutation: {
      onSuccess: (data) => {
        setErro("");
        setNomeUsuario(data.nome ?? "");
        if (lembrar) {
          localStorage.setItem(LEMBRAR_KEY, email);
        } else {
          localStorage.removeItem(LEMBRAR_KEY);
        }
        setEtapa(data.primeiroAcesso ? "primeiro-acesso" : "senha");
      },
      onError: (err: unknown) => {
        const apiErr = err as { data?: { error?: string } | string | null; status?: number };
        const msg = apiErr.data && typeof apiErr.data === "object" ? apiErr.data.error : undefined;
        const status = apiErr.status;
        console.error("[login] verificar-email error", { status, data: apiErr.data, err });
        setErro(msg ?? (status ? `Erro ${status} ao verificar email` : "Sem resposta do servidor"));
        autoVerificado.current = false;
      },
    },
  });

  const loginMutation = useLogin({
    mutation: {
      onSuccess: (data) => {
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

  // Se há email lembrado, pula direto para a etapa de senha
  useEffect(() => {
    if (autoVerificado.current) return;
    const saved = localStorage.getItem(LEMBRAR_KEY);
    if (saved) {
      autoVerificado.current = true;
      setEmail(saved);
      setLembrar(true);
      verificar.mutate({ data: { email: saved } });
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function handleEmail(e: React.FormEvent) {
    e.preventDefault();
    setErro("");
    if (!email) { setErro("Digite seu email."); return; }
    verificar.mutate({ data: { email } });
  }

  function handleSenha(e: React.FormEvent) {
    e.preventDefault();
    setErro("");
    if (!senha) { setErro("Digite sua senha."); return; }
    loginMutation.mutate({ data: { email, senha } });
  }

  function handlePrimeiroAcesso(e: React.FormEvent) {
    e.preventDefault();
    setErro("");
    if (!senha || senha.length < 6) { setErro("A senha deve ter pelo menos 6 caracteres."); return; }
    if (senha !== confirmar) { setErro("As senhas não coincidem."); return; }
    primeiroAcesso.mutate({ data: { email, senha } });
  }

  function voltarParaEmail() {
    setEtapa("email");
    setSenha("");
    setConfirmar("");
    setErro("");
  }

  function trocarUsuario() {
    localStorage.removeItem(LEMBRAR_KEY);
    setLembrar(false);
    setEmail("");
    voltarParaEmail();
  }

  const isPending = verificar.isPending || loginMutation.isPending || primeiroAcesso.isPending;

  return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-green-50 to-emerald-100 p-4">
      <div className="w-full max-w-sm">
        <div className="bg-white rounded-2xl shadow-xl p-8">
          <div className="flex flex-col items-center mb-8">
            <div className="w-16 h-16 bg-green-600 rounded-2xl flex items-center justify-center mb-4 shadow-lg">
              <Lock className="w-8 h-8 text-white" />
            </div>
            <h1 className="text-2xl font-bold text-gray-900">CobraWhats</h1>
            <p className="text-sm text-gray-500 mt-1">
              {etapa === "email" && "Entre com seu email"}
              {etapa === "senha" && (nomeUsuario ? `Olá, ${nomeUsuario}` : "Digite sua senha")}
              {etapa === "primeiro-acesso" && "Bem-vindo! Crie sua senha"}
            </p>
          </div>

          {/* Etapa: Email */}
          {etapa === "email" && (
            <form onSubmit={handleEmail} className="space-y-4">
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
                {isPending ? "Verificando..." : "Continuar"}
              </Button>
            </form>
          )}

          {/* Etapa: Senha normal */}
          {etapa === "senha" && (
            <form onSubmit={handleSenha} className="space-y-4">
              {/* Email exibido como contexto */}
              <div className="bg-gray-50 border border-gray-200 rounded-lg px-3 py-2 flex items-center gap-2">
                <Mail className="w-4 h-4 text-gray-400 shrink-0" />
                <span className="text-sm text-gray-700 truncate flex-1">{email}</span>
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
                    autoFocus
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

              <Button
                type="submit"
                className="w-full bg-green-600 hover:bg-green-700"
                disabled={isPending}
              >
                {isPending ? "Entrando..." : "Entrar"}
              </Button>

              <button
                type="button"
                onClick={trocarUsuario}
                className="flex items-center gap-1 text-sm text-gray-500 hover:text-gray-700 mx-auto"
              >
                <ArrowLeft className="w-3 h-3" /> Usar outro usuário
              </button>
            </form>
          )}

          {/* Etapa: Primeiro acesso */}
          {etapa === "primeiro-acesso" && (
            <form onSubmit={handlePrimeiroAcesso} className="space-y-4">
              <div className="bg-green-50 border border-green-200 rounded-lg p-3 text-sm text-green-800">
                Este é seu primeiro acesso. Crie uma senha segura para continuar.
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
                    autoFocus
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
              <button
                type="button"
                onClick={voltarParaEmail}
                className="flex items-center gap-1 text-sm text-gray-500 hover:text-gray-700 mx-auto"
              >
                <ArrowLeft className="w-3 h-3" /> Voltar
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
