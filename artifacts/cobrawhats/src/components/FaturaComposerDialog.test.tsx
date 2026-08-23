import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Fatura } from "@workspace/api-client-react";
import { FaturaComposerDialog } from "./FaturaComposerDialog";

const mocks = vi.hoisted(() => ({
  salvarPix: vi.fn(),
  atualizarFatura: vi.fn(),
  config: {
    nomeEmpresa: "CobraWhats Teste",
    cidadeEmpresa: "Sao Paulo",
    chavesPixConfig: JSON.stringify([
      { label: "Principal", tipo: "aleatoria", valor: "11111111-1111-4111-8111-111111111111" },
      { label: "Secundaria", tipo: "aleatoria", valor: "22222222-2222-4222-8222-222222222222" },
      { label: "Terciaria", tipo: "aleatoria", valor: "33333333-3333-4333-8333-333333333333" },
    ]),
  },
}));

const CHAVE_PRINCIPAL = "11111111-1111-4111-8111-111111111111";
const CHAVE_SECUNDARIA = "22222222-2222-4222-8222-222222222222";
const CHAVE_TERCIARIA = "33333333-3333-4333-8333-333333333333";

vi.mock("@workspace/api-client-react", () => ({
  useRegistrarHistoricoMensagem: () => ({ mutateAsync: vi.fn(), mutate: vi.fn() }),
  useGetConfiguracoes: () => ({ data: mocks.config }),
  getListHistoricoMensagensQueryKey: () => ["historico"],
  getListFaturasQueryKey: () => ["faturas"],
  useListFaturas: () => ({ data: [] }),
  useCreateEnvio: () => ({ mutateAsync: vi.fn(), mutate: vi.fn() }),
  getListEnviosQueryKey: () => ["envios"],
  useSalvarPixExtracao: () => ({ mutateAsync: mocks.salvarPix }),
  useUpdateFatura: () => ({ mutateAsync: mocks.atualizarFatura }),
}));

vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: vi.fn() }),
}));

const FATURA: Fatura = {
  id: 123,
  clienteId: 456,
  clienteNome: "Cliente de teste",
  clienteTelefone: "11999999999",
  descricao: "Mensalidade",
  valor: 125.5,
  vencimento: "2099-12-31",
  status: "pendente",
  diasAtraso: 0,
  createdAt: "2026-01-01T00:00:00.000Z",
};

function renderComposer({
  fatura = FATURA,
  tipoInicial = "pix_copia_cola",
}: {
  fatura?: Fatura;
  tipoInicial?: "pix_copia_cola" | "condicao_pagamento";
} = {}) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <FaturaComposerDialog
        open
        onOpenChange={vi.fn()}
        fatura={fatura}
        tipoInicial={tipoInicial}
      />
    </QueryClientProvider>,
  );
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((nextResolve) => {
    resolve = nextResolve;
  });
  return { promise, resolve };
}

afterEach(() => {
  cleanup();
  mocks.salvarPix.mockReset();
  mocks.atualizarFatura.mockReset();
});

describe("FaturaComposerDialog — PIX Copia e Cola", () => {
  it("salva o BR Code da chave escolhida e mantém a seleção ao voltar para PIX", async () => {
    const user = userEvent.setup();
    mocks.salvarPix.mockResolvedValue({ token: "pix-chave-secundaria" });
    mocks.atualizarFatura.mockResolvedValue({});
    renderComposer();

    const seletor = await screen.findByTestId<HTMLSelectElement>("select-chave-pix-cobranca");
    await waitFor(() => expect(mocks.salvarPix).toHaveBeenCalled());
    await user.selectOptions(seletor, "1");

    await waitFor(() => {
      expect(mocks.salvarPix.mock.calls.some(([arg]) =>
        arg.data.pixCode.includes(CHAVE_SECUNDARIA),
      )).toBe(true);
    });

    const textarea = screen.getByTestId<HTMLTextAreaElement>("textarea-mensagem-cobranca");
    const pixCodeSalvo = mocks.salvarPix.mock.calls
      .map(([arg]) => arg.data.pixCode)
      .find((pixCode) => pixCode.includes(CHAVE_SECUNDARIA));
    expect(pixCodeSalvo).toBeDefined();
    expect(pixCodeSalvo).toContain(CHAVE_SECUNDARIA);
    expect(pixCodeSalvo).not.toContain(CHAVE_PRINCIPAL);
    expect(textarea.value).toContain(pixCodeSalvo);

    await user.click(screen.getByRole("button", { name: "Condição Pagamento" }));
    await user.click(screen.getByRole("button", { name: "PIX Copia e Cola" }));

    await waitFor(() => {
      expect(seletor.value).toBe("1");
      expect(textarea.value).toContain(CHAVE_SECUNDARIA);
      expect(textarea.value).not.toContain(CHAVE_PRINCIPAL);
    });
  });

  it("persiste somente a última chave quando o operador troca rapidamente", async () => {
    const user = userEvent.setup();
    const primeiraGeracao = deferred<{ token: string }>();
    const segundaGeracao = deferred<{ token: string }>();
    mocks.salvarPix
      .mockResolvedValueOnce({ token: "pix-chave-inicial" })
      .mockReturnValueOnce(primeiraGeracao.promise)
      .mockReturnValueOnce(segundaGeracao.promise);
    mocks.atualizarFatura.mockResolvedValue({});
    renderComposer();

    const seletor = await screen.findByTestId<HTMLSelectElement>("select-chave-pix-cobranca");
    await waitFor(() => expect(mocks.atualizarFatura).toHaveBeenCalledTimes(1));
    mocks.salvarPix.mockClear();
    mocks.atualizarFatura.mockClear();
    await user.selectOptions(seletor, "1");
    await user.selectOptions(seletor, "2");
    primeiraGeracao.resolve({ token: "pix-chave-secundaria" });

    await waitFor(() => {
      expect(mocks.salvarPix).toHaveBeenCalledTimes(2);
    });
    segundaGeracao.resolve({ token: "pix-chave-terciaria" });

    await waitFor(() => {
      expect(mocks.atualizarFatura).toHaveBeenCalledTimes(1);
      expect(mocks.atualizarFatura).toHaveBeenCalledWith({
        id: FATURA.id,
        data: { pixColaLink: `${window.location.origin}/pix/pix-chave-terciaria` },
      });
    });
  });

  it("reaplica a última chave depois que o PATCH anterior já começou", async () => {
    const user = userEvent.setup();
    const primeiroPatch = deferred<Record<string, never>>();
    mocks.salvarPix
      .mockResolvedValueOnce({ token: "pix-chave-inicial" })
      .mockResolvedValueOnce({ token: "pix-chave-secundaria" })
      .mockResolvedValueOnce({ token: "pix-chave-terciaria" });
    mocks.atualizarFatura
      .mockResolvedValueOnce({})
      .mockReturnValueOnce(primeiroPatch.promise)
      .mockResolvedValueOnce({});
    renderComposer();

    const seletor = await screen.findByTestId<HTMLSelectElement>("select-chave-pix-cobranca");
    await waitFor(() => expect(mocks.atualizarFatura).toHaveBeenCalledTimes(1));
    mocks.salvarPix.mockClear();
    mocks.atualizarFatura.mockClear();
    await user.selectOptions(seletor, "1");
    await waitFor(() => {
      expect(mocks.atualizarFatura).toHaveBeenCalledTimes(1);
    });

    await user.selectOptions(seletor, "2");
    primeiroPatch.resolve({});

    await waitFor(() => {
      expect(mocks.atualizarFatura).toHaveBeenCalledTimes(2);
      expect(mocks.atualizarFatura).toHaveBeenLastCalledWith({
        id: FATURA.id,
        data: { pixColaLink: `${window.location.origin}/pix/pix-chave-terciaria` },
      });
    });
  });

  it("abre PIX com link novo quando a fatura tinha um link de outra chave", async () => {
    mocks.salvarPix.mockResolvedValue({ token: "pix-chave-atual" });
    mocks.atualizarFatura.mockResolvedValue({});
    renderComposer({
      fatura: { ...FATURA, pixColaLink: "https://pagamento.antigo.test/pix/chave-antiga" },
    });

    const textarea = await screen.findByTestId<HTMLTextAreaElement>("textarea-mensagem-cobranca");
    await waitFor(() => {
      expect(textarea.value).toContain("/pix/pix-chave-atual");
      expect(textarea.value).not.toContain("chave-antiga");
      expect(mocks.salvarPix.mock.calls[0][0].data.pixCode).toContain(CHAVE_PRINCIPAL);
    });
  });

  it("mantém o novo link visível se não conseguir persistir na fatura", async () => {
    mocks.salvarPix.mockResolvedValue({ token: "pix-gerado-sem-patch" });
    mocks.atualizarFatura.mockRejectedValue(new Error("Falha de persistência"));
    renderComposer({
      fatura: { ...FATURA, pixColaLink: "https://pagamento.antigo.test/pix/chave-antiga" },
    });

    const textarea = await screen.findByTestId<HTMLTextAreaElement>("textarea-mensagem-cobranca");
    await waitFor(() => {
      expect(textarea.value).toContain("/pix/pix-gerado-sem-patch");
      expect(textarea.value).not.toContain("chave-antiga");
      expect(textarea.value).not.toContain("[Link PIX sendo gerado]");
    });
  });
});