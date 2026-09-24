import { createContext, useContext, useEffect, useState } from "react";
import { getAuthSession, type AuthSession } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import Login from "@/pages/login";

const TOKEN_KEY = "cobrawhats_token";
const ROLE_KEY = "cobrawhats_role";
const NOME_KEY = "cobrawhats_nome";

export function getAuthToken(): string | null {
  return sessionStorage.getItem(TOKEN_KEY);
}

export function saveAuthSession(token: string, role: string, nome: string) {
  sessionStorage.setItem(TOKEN_KEY, token);
  sessionStorage.setItem(ROLE_KEY, role);
  sessionStorage.setItem(NOME_KEY, nome);
}

export function clearAuthToken() {
  sessionStorage.removeItem(TOKEN_KEY);
  sessionStorage.removeItem(ROLE_KEY);
  sessionStorage.removeItem(NOME_KEY);
}

export function getAuthRole(): string {
  return sessionStorage.getItem(ROLE_KEY) ?? "usuario";
}

export function getAuthNome(): string {
  return sessionStorage.getItem(NOME_KEY) ?? "";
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
  const [token, setToken] = useState(() => getAuthToken());
  const [status, setStatus] = useState<"checking" | "authenticated" | "unauthenticated" | "error">(
    () => (token ? "checking" : "unauthenticated")
  );
  const [session, setSession] = useState<AuthSession | null>(null);
  const [validationAttempt, setValidationAttempt] = useState(0);

  useEffect(() => {
    if (!token) {
      setSession(null);
      setStatus("unauthenticated");
      return;
    }

    const controller = new AbortController();
    let active = true;
    setStatus("checking");

    getAuthSession({ signal: controller.signal })
      .then((currentSession) => {
        if (!active) return;
        sessionStorage.setItem(ROLE_KEY, currentSession.role);
        sessionStorage.setItem(NOME_KEY, currentSession.nome);
        setSession(currentSession);
        setStatus("authenticated");
      })
      .catch((error: unknown) => {
        if (!active) return;
        if (
          error &&
          typeof error === "object" &&
          "status" in error &&
          error.status === 401
        ) {
          clearAuthToken();
          setToken(null);
          setSession(null);
          setStatus("unauthenticated");
          return;
        }
        setStatus("error");
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [token, validationAttempt]);

  function handleSuccess(token: string, role: string, nome: string) {
    saveAuthSession(token, role, nome);
    setSession(null);
    setToken(token);
    setStatus("checking");
  }

  function handleLogout() {
    clearAuthToken();
    setToken(null);
    setSession(null);
    setStatus("unauthenticated");
  }

  if (status === "checking") {
    return (
      <div className="min-h-screen flex items-center justify-center bg-green-50">
        <div className="w-8 h-8 border-4 border-green-600 border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (status === "error") {
    return (
      <div className="min-h-screen flex items-center justify-center bg-green-50 p-4">
        <div className="w-full max-w-sm rounded-2xl bg-white p-8 text-center shadow-xl">
          <h1 className="text-lg font-semibold text-gray-900">Não foi possível validar sua sessão</h1>
          <p className="mt-2 text-sm text-gray-600">
            Verifique sua conexão e tente novamente. Sua sessão não foi removida.
          </p>
          <Button
            className="mt-5 w-full bg-green-600 hover:bg-green-700"
            onClick={() => setValidationAttempt((attempt) => attempt + 1)}
          >
            Tentar novamente
          </Button>
        </div>
      </div>
    );
  }

  if (status === "unauthenticated" || !session) {
    return <Login onSuccess={handleSuccess} />;
  }

  return (
    <AuthContext.Provider
      value={{
        role: session.role,
        nome: session.nome,
        userId: session.userId,
        logout: handleLogout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}
