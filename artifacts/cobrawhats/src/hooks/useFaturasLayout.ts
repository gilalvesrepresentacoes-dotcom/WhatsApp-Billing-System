import { useState, useEffect } from "react";
import { arrayMove } from "@dnd-kit/sortable";

export interface ColLayout {
  id: string;
  width: number;
  visible: boolean;
}

export const DEFAULT_LAYOUT: ColLayout[] = [
  // — visíveis por padrão —
  { id: "emissao",           width: 90,  visible: true  },
  { id: "cliente",           width: 180, visible: true  },
  { id: "pedido",            width: 80,  visible: true  },
  { id: "vencimento",        width: 100, visible: true  },
  { id: "valor",             width: 96,  visible: true  },
  { id: "dataPag",           width: 96,  visible: true  },
  { id: "pagoR",             width: 96,  visible: true  },
  { id: "status",            width: 90,  visible: true  },
  { id: "formaPag",          width: 90,  visible: true  },
  { id: "referente",         width: 180, visible: true  },
  { id: "carteira",          width: 80,  visible: true  },
  { id: "representada",      width: 140, visible: true  },
  // — ocultas por padrão (disponíveis no seletor) —
  { id: "nFatura",           width: 70,  visible: false },
  { id: "telefone",          width: 130, visible: false },
  { id: "numeroNfe",         width: 100, visible: false },
  { id: "vendedor",          width: 130, visible: false },
  { id: "categoria",         width: 110, visible: false },
  { id: "emissaoPedido",     width: 100, visible: false },
  { id: "parcela",           width: 80,  visible: false },
  { id: "caixaConta",        width: 120, visible: false },
  { id: "detalhePagamento",  width: 150, visible: false },
  { id: "linkPagamento",     width: 150, visible: false },
  { id: "descontoR",         width: 96,  visible: false },
  { id: "abatimentoR",       width: 96,  visible: false },
  { id: "multaR",            width: 80,  visible: false },
  { id: "multaPercent",      width: 80,  visible: false },
  { id: "jurosR",            width: 80,  visible: false },
  { id: "jurosMensalPercent",width: 96,  visible: false },
  { id: "acrescimoR",        width: 96,  visible: false },
  { id: "observacao",        width: 200, visible: false },
  { id: "diasAtraso",        width: 80,  visible: false },
  { id: "diasParaVencer",    width: 90,  visible: false },
];

const STORAGE_KEY = "cobrawhats_faturas_layout_v1";

function loadLayout(): ColLayout[] {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (!stored) return DEFAULT_LAYOUT;
    const parsed = JSON.parse(stored) as ColLayout[];
    const parsedMap = new Map(parsed.map((c) => [c.id, c]));
    // Reconstrói preservando preferências salvas; colunas novas são inseridas no final com o padrão
    const merged = DEFAULT_LAYOUT.map((def) => {
      const saved = parsedMap.get(def.id);
      return saved ? { ...def, width: saved.width, visible: saved.visible } : def;
    });
    // Mantém a ordem salva para as colunas que já existiam
    const savedOrder = parsed.map((c) => c.id).filter((id) => merged.find((m) => m.id === id));
    const newCols = merged.filter((m) => !parsedMap.has(m.id));
    const reordered = [
      ...savedOrder.map((id) => merged.find((m) => m.id === id)!),
      ...newCols,
    ];
    return reordered;
  } catch {
    return DEFAULT_LAYOUT;
  }
}

export function useFaturasLayout() {
  const [layout, setLayout] = useState<ColLayout[]>(loadLayout);
  const [savedLayout, setSavedLayout] = useState<ColLayout[]>(loadLayout);

  // Garante que colunas novas adicionadas ao DEFAULT_LAYOUT aparecem mesmo
  // quando o estado foi preservado pelo HMR ou o localStorage estava desatualizado
  useEffect(() => {
    setLayout((prev) => {
      const prevIds = new Set(prev.map((c) => c.id));
      const missing = DEFAULT_LAYOUT.filter((def) => !prevIds.has(def.id));
      if (missing.length === 0) return prev;
      return [...prev, ...missing];
    });
    setSavedLayout((prev) => {
      const prevIds = new Set(prev.map((c) => c.id));
      const missing = DEFAULT_LAYOUT.filter((def) => !prevIds.has(def.id));
      if (missing.length === 0) return prev;
      return [...prev, ...missing];
    });
  }, []);

  const isDirty = JSON.stringify(layout) !== JSON.stringify(savedLayout);

  function resizeCol(id: string, width: number) {
    setLayout((prev) =>
      prev.map((c) => (c.id === id ? { ...c, width: Math.max(60, width) } : c))
    );
  }

  function reorderCols(activeId: string, overId: string) {
    setLayout((prev) => {
      const oldIndex = prev.findIndex((c) => c.id === activeId);
      const newIndex = prev.findIndex((c) => c.id === overId);
      if (oldIndex === -1 || newIndex === -1) return prev;
      return arrayMove(prev, oldIndex, newIndex);
    });
  }

  function toggleColVisibility(id: string) {
    setLayout((prev) => {
      const visible = prev.filter((c) => c.visible);
      const col = prev.find((c) => c.id === id);
      if (col?.visible && visible.length <= 1) return prev;
      return prev.map((c) => (c.id === id ? { ...c, visible: !c.visible } : c));
    });
  }

  function save() {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(layout));
    setSavedLayout([...layout]);
  }

  function reset() {
    localStorage.removeItem(STORAGE_KEY);
    setLayout(DEFAULT_LAYOUT);
    setSavedLayout(DEFAULT_LAYOUT);
  }

  return { layout, isDirty, resizeCol, reorderCols, toggleColVisibility, save, reset };
}
