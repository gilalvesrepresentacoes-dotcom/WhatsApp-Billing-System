import { useState } from "react";
import { arrayMove } from "@dnd-kit/sortable";

export interface ColLayout {
  id: string;
  width: number;
}

export const DEFAULT_LAYOUT: ColLayout[] = [
  { id: "emissao", width: 90 },
  { id: "cliente", width: 180 },
  { id: "pedido", width: 80 },
  { id: "vencimento", width: 100 },
  { id: "valor", width: 96 },
  { id: "dataPag", width: 96 },
  { id: "pagoR", width: 96 },
  { id: "status", width: 90 },
  { id: "formaPag", width: 90 },
  { id: "referente", width: 180 },
  { id: "carteira", width: 80 },
  { id: "representada", width: 140 },
];

const STORAGE_KEY = "cobrawhats_faturas_layout_v1";

function loadLayout(): ColLayout[] {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (!stored) return DEFAULT_LAYOUT;
    const parsed = JSON.parse(stored) as ColLayout[];
    const defaultIds = new Set(DEFAULT_LAYOUT.map((c) => c.id));
    const parsedIds = new Set(parsed.map((c) => c.id));
    if ([...defaultIds].every((id) => parsedIds.has(id))) return parsed;
    return DEFAULT_LAYOUT;
  } catch {
    return DEFAULT_LAYOUT;
  }
}

export function useFaturasLayout() {
  const [layout, setLayout] = useState<ColLayout[]>(loadLayout);
  const [savedLayout, setSavedLayout] = useState<ColLayout[]>(loadLayout);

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

  function save() {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(layout));
    setSavedLayout([...layout]);
  }

  function reset() {
    localStorage.removeItem(STORAGE_KEY);
    setLayout(DEFAULT_LAYOUT);
    setSavedLayout(DEFAULT_LAYOUT);
  }

  return { layout, isDirty, resizeCol, reorderCols, save, reset };
}
