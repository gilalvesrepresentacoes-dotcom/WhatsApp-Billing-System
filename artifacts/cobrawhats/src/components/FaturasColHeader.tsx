import { useRef } from "react";
import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { TableHead } from "@/components/ui/table";
import { GripVertical } from "lucide-react";
import { cn } from "@/lib/utils";

interface SortableColHeaderProps {
  id: string;
  width: number;
  children: React.ReactNode;
  onResize: (id: string, width: number) => void;
}

export function SortableColHeader({ id, width, children, onResize }: SortableColHeaderProps) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
    isOver,
  } = useSortable({ id });

  const startX = useRef(0);
  const startWidth = useRef(0);

  function handleResizeMouseDown(e: React.MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    startX.current = e.clientX;
    startWidth.current = width;

    function onMouseMove(ev: MouseEvent) {
      onResize(id, startWidth.current + ev.clientX - startX.current);
    }

    function onMouseUp() {
      document.removeEventListener("mousemove", onMouseMove);
      document.removeEventListener("mouseup", onMouseUp);
    }

    document.addEventListener("mousemove", onMouseMove);
    document.addEventListener("mouseup", onMouseUp);
  }

  const style: React.CSSProperties = {
    width,
    minWidth: width,
    maxWidth: width,
    position: "sticky",
    top: 0,
    zIndex: 20,
    // Quando arrastando: célula vira placeholder invisível (sem transform)
    // O DragOverlay cuida do elemento flutuante
    opacity: isDragging ? 0 : 1,
    transform: isDragging ? undefined : CSS.Transform.toString(transform),
    transition: isDragging ? undefined : (transition ?? undefined),
    boxShadow: isOver && !isDragging ? "inset 2px 0 0 hsl(var(--primary))" : undefined,
  };

  return (
    <TableHead
      ref={setNodeRef}
      style={style}
      className="px-1.5 text-xs font-semibold select-none overflow-hidden bg-muted/90 border-b border-border"
    >
      <div className="flex items-center gap-0.5 group pr-2">
        <span
          {...attributes}
          {...listeners}
          className="cursor-grab active:cursor-grabbing text-muted-foreground/30 hover:text-muted-foreground/70 transition-colors shrink-0 touch-none"
          title="Arrastar para reordenar"
        >
          <GripVertical className="w-3 h-3" />
        </span>
        <span className="truncate">{children}</span>
      </div>

      <div
        className="absolute right-0 top-0 h-full w-1.5 cursor-col-resize hover:bg-primary/40 active:bg-primary/70 transition-colors z-10"
        onMouseDown={handleResizeMouseDown}
        title="Arrastar para redimensionar"
      />
    </TableHead>
  );
}

interface ColHeaderOverlayProps {
  label: string;
  width: number;
}

export function ColHeaderOverlay({ label, width }: ColHeaderOverlayProps) {
  return (
    <div
      style={{ width, minWidth: width, maxWidth: width }}
      className={cn(
        "flex items-center gap-1 px-1.5 text-xs font-semibold",
        "bg-muted border border-border rounded shadow-lg opacity-95 h-9",
      )}
    >
      <GripVertical className="w-3 h-3 text-muted-foreground/60 shrink-0" />
      <span className="truncate">{label}</span>
    </div>
  );
}
