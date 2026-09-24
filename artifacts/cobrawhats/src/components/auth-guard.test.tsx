import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AuthGuard, useAuth } from "./auth-guard";

const mocks = vi.hoisted(() => ({
  getAuthSession: vi.fn(),
}));

vi.mock("@workspace/api-client-react", () => ({
  getAuthSession: mocks.getAuthSession,
}));

vi.mock("@/pages/login", () => ({
  default: ({ onSuccess }: { onSuccess: (token: string, role: string, nome: string) => void }) => (
    <div>
      <p>Mock login</p>
      <button onClick={() => onSuccess("new-token", "usuario", "Nova pessoa")}>
        Entrar no teste
      </button>
    </div>
  ),
}));

function SessionDetails() {
  const { userId, role, nome } = useAuth();
  return <p>{`${userId}|${role}|${nome}`}</p>;
}

beforeEach(() => {
  sessionStorage.clear();
  mocks.getAuthSession.mockReset();
});

afterEach(() => {
  cleanup();
});

describe("AuthGuard", () => {
  it("valida a sessão salva no servidor antes de mostrar o app", async () => {
    sessionStorage.setItem("cobrawhats_token", "stored-token");
    mocks.getAuthSession.mockResolvedValue({
      userId: 42,
      email: "ana@example.com",
      role: "admin",
      podeExcluir: true,
      nome: "Ana",
    });

    render(
      <AuthGuard>
        <SessionDetails />
      </AuthGuard>,
    );

    expect(await screen.findByText("42|admin|Ana")).toBeTruthy();
    expect(mocks.getAuthSession).toHaveBeenCalledWith({
      signal: expect.any(AbortSignal),
    });
  });

  it("limpa e rejeita um token expirado", async () => {
    sessionStorage.setItem("cobrawhats_token", "expired-token");
    mocks.getAuthSession.mockRejectedValue({ status: 401 });

    render(
      <AuthGuard>
        <SessionDetails />
      </AuthGuard>,
    );

    expect(await screen.findByText("Mock login")).toBeTruthy();
    expect(sessionStorage.getItem("cobrawhats_token")).toBeNull();
  });

  it("preserva o token e permite repetir a validação quando há erro de rede", async () => {
    sessionStorage.setItem("cobrawhats_token", "stored-token");
    mocks.getAuthSession
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce({
        userId: 7,
        email: "bia@example.com",
        role: "usuario",
        podeExcluir: false,
        nome: "Bia",
      });

    render(
      <AuthGuard>
        <SessionDetails />
      </AuthGuard>,
    );

    expect(await screen.findByText("Não foi possível validar sua sessão")).toBeTruthy();
    expect(sessionStorage.getItem("cobrawhats_token")).toBe("stored-token");

    fireEvent.click(screen.getByRole("button", { name: "Tentar novamente" }));

    expect(await screen.findByText("7|usuario|Bia")).toBeTruthy();
    expect(mocks.getAuthSession).toHaveBeenCalledTimes(2);
  });

  it("valida a sessão recém-criada depois do login", async () => {
    mocks.getAuthSession.mockResolvedValue({
      userId: 9,
      email: "nova@example.com",
      role: "usuario",
      podeExcluir: false,
      nome: "Nova pessoa",
    });

    render(
      <AuthGuard>
        <SessionDetails />
      </AuthGuard>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Entrar no teste" }));

    expect(await screen.findByText("9|usuario|Nova pessoa")).toBeTruthy();
    expect(sessionStorage.getItem("cobrawhats_token")).toBe("new-token");
  });
});