import { useState } from "react";
import { arrayMove } from "@dnd-kit/sortable";

export interface ColLayout {
  id: string;
  width: number;
  visible: boolean;
}

export const DEFAULT_LAYOUT: ColLayout[] = [
  { id: "emissao", width: 90, visible: true },
  { id: "cliente", width: 180, visible: true },
  { id: "pedido", width: 80, visible: true },
  { id: "vencimento", width: 100, visible: true },
  { id: "valor", width: 96, visible: true },
  { id: "dataPag", width: 96, visible: true },
  { id: "pagoR", width: 96, visible: true },
  { id: "status", width: 90, visible: true },
  { id: "formaPag", width: 90, visible: true },
  { id: "referente", width: 180, visible: true },
  { id: "carteira", width: 80, visible: true },
  { id: "representada", width: 140, visible: true },
];

const STORAGE_KEY = "cobrawhats_faturas_layout_v1";

function loadLayout(): ColLayout[] {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (!stored) return DEFAULT_LAYOUT;
    const parsed = JSON.parse(stored) as ColLayout[];
    const defaultIds = new Set(DEFAULT_LAYOUT.map((c) => c.id));
    const parsedIds = new Set(parsed.map((c) => c.id));
    if ([...defaultIds].every((id) => parsedIds.has(id))) {
      return parsed.map((c) => ({
        ...c,
        visible: c.visible !== false,
      }));
    }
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
