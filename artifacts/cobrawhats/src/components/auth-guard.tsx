import { createContext, useContext, useEffect, useState } from "react";
import { useGetAuthStatus } from "@workspace/api-client-react";
import Login from "@/pages/login";

const TOKEN_KEY = "cobrawhats_token";
const TOKEN_EXPIRY_KEY = "cobrawhats_token_expiry";
const ROLE_KEY = "cobrawhats_role";
const NOME_KEY = "cobrawhats_nome";
const TTL_MS = 7 * 24 * 60 * 60 * 1000;

export function getAuthToken(): string | null {
  const token = localStorage.getItem(TOKEN_KEY);
  const expiry = localStorage.getItem(TOKEN_EXPIRY_KEY);
  if (!token || !expiry) return null;
  if (Date.now() > Number(expiry)) {
    clearAuthToken();
    return null;
  }
  return token;
}

export function saveAuthSession(token: string, role: string, nome: string) {
  localStorage.setItem(TOKEN_KEY, token);
  localStorage.setItem(TOKEN_EXPIRY_KEY, String(Date.now() + TTL_MS));
  localStorage.setItem(ROLE_KEY, role);
  localStorage.setItem(NOME_KEY, nome);
}

export function clearAuthToken() {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(TOKEN_EXPIRY_KEY);
  localStorage.removeItem(ROLE_KEY);
  localStorage.removeItem(NOME_KEY);
}

export function getAuthRole(): string {
  return localStorage.getItem(ROLE_KEY) ?? "usuario";
}

export function getAuthNome(): string {
  return localStorage.getItem(NOME_KEY) ?? "";
}

interface AuthContextValue {
  role: string;
  nome: string;
  userId: number | null;
  logout: () => void;
}

const AuthContext = createContext<AuthContextValue>({
  role: "usuario",
  nome: "",
  userId: null,
  logout: () => {},
});

export function useAuth() {
  return useContext(AuthContext);
}

interface AuthGuardProps {
  children: React.ReactNode;
}

export function AuthGuard({ children }: AuthGuardProps) {
  const [autenticado, setAutenticado] = useState<boolean | null>(null);
  const [role, setRole] = useState("usuario");
  const [nome, setNome] = useState("");

  const { data: status, isLoading } = useGetAuthStatus();

  useEffect(() => {
    if (isLoading || !status) return;

    const token = getAuthToken();
    if (token) {
      setRole(getAuthRole());
      setNome(getAuthNome());
      setAutenticado(true);
    } else {
      setAutenticado(false);
    }
  }, [status, isLoading]);

  function handleSuccess(token: string, role: string, nome: string) {
    saveAuthSession(token, role, nome);
    setRole(role);
    setNome(nome);
    setAutenticado(true);
  }

  function handleLogout() {
    clearAuthToken();
    setAutenticado(false);
    setRole("usuario");
    setNome("");
  }

  if (isLoading || autenticado === null) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-green-50">
        <div className="w-8 h-8 border-4 border-green-600 border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (!autenticado) {
    return <Login onSuccess={handleSuccess} />;
  }

  return (
    <AuthContext.Provider value={{ role, nome, userId: null, logout: handleLogout }}>
      {children}
    </AuthContext.Provider>
  );
}
