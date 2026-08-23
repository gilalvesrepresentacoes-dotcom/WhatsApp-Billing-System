import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Fatura } from "@workspace/api-client-react";
import { FaturaEditDialog } from "./FaturaEditDialog";

const mocks = vi.hoisted(() => ({
  atualizarFatura: vi.fn(),
  toast: vi.fn(),
}));

vi.mock("@workspace/api-client-react", () => ({
  useUpdateFatura: () => ({ mutate: mocks.atualizarFatura }),
  getListFaturasQueryKey: () => ["faturas"],
  getGetDashboardStatsQueryKey: () => ["dashboard-stats"],
  getGetFaturasPorStatusQueryKey: () => ["faturas-por-status"],
}));

vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: mocks.toast }),
}));

const FATURA_BASE: Fatura = {
  id: 123,
  clienteId: 456,
  clienteNome: "Cliente de teste",
  clienteTelefone: "11999999999",
  descricao: "Mensalidade",
  valor: 100,
  vencimento: "2020-01-01",
  status: "atrasado",
  diasAtraso: 1,
  createdAt: "2026-01-01T00:00:00.000Z",
};

function renderDialog(fatura: Fatura = FATURA_BASE) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });

  return render(
    <QueryClientProvider client={queryClient}>
      <FaturaEditDialog fatura={fatura} open onOpenChange={vi.fn()} />
    </QueryClientProvider>,
  );
}

function formatDate(date: Date) {
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("-");
}

function dateDaysAgo(days: number) {
  const date = new Date();
  date.setHours(12, 0, 0, 0);
  date.setDate(date.getDate() - days);
  return formatDate(date);
}

afterEach(() => {
  cleanup();
  mocks.atualizarFatura.mockReset();
  mocks.toast.mockReset();
});

describe("FaturaEditDialog — juros mensais", () => {
  it("explica que o valor em reais é fixo e substitui a taxa mensal", async () => {
    renderDialog();

    expect(await screen.findByText("(+) Juros por atraso")).toBeTruthy();
    expect(screen.getByText("ou R$ fixos")).toBeTruthy();
    expect(screen.getByText("Deixe o campo R$ fixos vazio para a taxa mensal crescer conforme os dias de atraso.")).toBeTruthy();
  });

  it("não transforma a taxa mensal em juros fixos ao salvar", async () => {
    const user = userEvent.setup();
    renderDialog();

    const jurosMensal = await screen.findByLabelText("Juros mensal (%)");
    const jurosFixo = screen.getByLabelText("Juros fixo (R$)");
    await user.type(jurosMensal, "2");
    expect((jurosMensal as HTMLInputElement).value).toBe("2");
    expect((jurosFixo as HTMLInputElement).value).toBe("");

    await user.click(screen.getByRole("button", { name: "Salvar" }));

    expect(mocks.atualizarFatura).toHaveBeenCalledWith(
      expect.objectContaining({
        id: FATURA_BASE.id,
        data: expect.objectContaining({
          jurosMensalPercent: 2,
          jurosR: 0,
        }),
      }),
      expect.anything(),
    );
  });

  it("mantém a prévia e o valor salvo proporcionais aos dias de atraso", async () => {
    const user = userEvent.setup();
    const fatura = {
      ...FATURA_BASE,
      vencimento: dateDaysAgo(30),
      dataPagamento: `${dateDaysAgo(0)}T00:00:00.000Z`,
      jurosMensalPercent: 2,
    } as Fatura;
    renderDialog(fatura);

    await waitFor(() => {
      expect(screen.getByText("102,00", { exact: true })).toBeTruthy();
      expect((screen.getByLabelText("Juros fixo (R$)") as HTMLInputElement).value).toBe("");
    });

    await user.click(screen.getByRole("button", { name: "Salvar" }));

    expect(mocks.atualizarFatura).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          jurosMensalPercent: 2,
          jurosR: 0,
          pagoR: 102,
        }),
      }),
      expect.anything(),
    );
  });

  it("preserva o valor em reais informado manualmente como encargo fixo", async () => {
    const user = userEvent.setup();
    renderDialog({
      ...FATURA_BASE,
      jurosMensalPercent: 2,
      jurosR: 7.5,
    });

    const jurosFixo = await screen.findByLabelText("Juros fixo (R$)");
    await waitFor(() => expect((jurosFixo as HTMLInputElement).value).toBe("7,50"));

    await user.click(screen.getByRole("button", { name: "Salvar" }));

    expect(mocks.atualizarFatura).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          jurosMensalPercent: 2,
          jurosR: 7.5,
        }),
      }),
      expect.anything(),
    );
  });
});