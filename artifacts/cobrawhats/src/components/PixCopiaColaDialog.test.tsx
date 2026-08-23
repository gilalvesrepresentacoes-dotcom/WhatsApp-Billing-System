import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Configuracoes, Fatura } from "@workspace/api-client-react";
import { PixCopiaColaDialog } from "./PixCopiaColaDialog";

const mocks = vi.hoisted(() => ({
  salvarPix: vi.fn(),
}));

const CHAVE_PRINCIPAL = "11111111-1111-4111-8111-111111111111";
const CHAVE_SECUNDARIA = "22222222-2222-4222-8222-222222222222";

vi.mock("@workspace/api-client-react", () => ({
  useSalvarPixExtracao: () => ({ mutateAsync: mocks.salvarPix }),
}));

const CONFIG = {
  nomeEmpresa: "CobraWhats Teste",
  cidadeEmpresa: "Sao Paulo",
  chavesPixConfig: JSON.stringify([
    { label: "Principal", tipo: "aleatoria", valor: CHAVE_PRINCIPAL },
    { label: "Secundaria", tipo: "aleatoria", valor: CHAVE_SECUNDARIA },
  ]),
} as Configuracoes;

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

function renderDialog() {
  return render(
    <PixCopiaColaDialog
      open
      onOpenChange={vi.fn()}
      fatura={FATURA}
      config={CONFIG}
    />,
  );
}

afterEach(() => {
  cleanup();
  mocks.salvarPix.mockReset();
});

describe("PixCopiaColaDialog — PIX Copia e Cola avulso", () => {
  it("gera e salva o código da chave selecionada", async () => {
    const user = userEvent.setup();
    mocks.salvarPix.mockResolvedValue({ token: "pix-chave-secundaria" });
    renderDialog();

    const seletor = screen.getByRole<HTMLSelectElement>("combobox", {
      name: "Chave PIX para cobrança",
    });
    await user.selectOptions(seletor, "1");
    await user.click(screen.getByRole("button", { name: "Gerar Código PIX" }));

    await waitFor(() => expect(mocks.salvarPix).toHaveBeenCalledTimes(1));
    const pixCode = mocks.salvarPix.mock.calls[0][0].data.pixCode as string;

    expect(seletor.value).toBe("1");
    expect(pixCode).toContain(CHAVE_SECUNDARIA);
    expect(pixCode).not.toContain(CHAVE_PRINCIPAL);
    expect(screen.getByDisplayValue(pixCode)).toBeTruthy();
  });

  it("mantém a chave selecionada ao gerar novamente sem fechar o diálogo", async () => {
    const user = userEvent.setup();
    mocks.salvarPix
      .mockResolvedValueOnce({ token: "pix-chave-secundaria-1" })
      .mockResolvedValueOnce({ token: "pix-chave-secundaria-2" });
    renderDialog();

    const seletor = screen.getByRole<HTMLSelectElement>("combobox", {
      name: "Chave PIX para cobrança",
    });
    await user.selectOptions(seletor, "1");
    await user.click(screen.getByRole("button", { name: "Gerar Código PIX" }));
    await waitFor(() => expect(mocks.salvarPix).toHaveBeenCalledTimes(1));

    await user.click(screen.getByRole("button", { name: "Gerar novamente" }));
    expect(seletor.value).toBe("1");
    await user.click(screen.getByRole("button", { name: "Gerar Código PIX" }));

    await waitFor(() => expect(mocks.salvarPix).toHaveBeenCalledTimes(2));
    const segundoPixCode = mocks.salvarPix.mock.calls[1][0].data.pixCode as string;
    expect(seletor.value).toBe("1");
    expect(segundoPixCode).toContain(CHAVE_SECUNDARIA);
    expect(segundoPixCode).not.toContain(CHAVE_PRINCIPAL);
  });
});