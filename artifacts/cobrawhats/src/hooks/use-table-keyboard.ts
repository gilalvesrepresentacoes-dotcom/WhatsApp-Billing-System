import { useState, useCallback, useEffect, useRef } from "react";

export function useTableKeyboard(count: number) {
  const [activeIndex, setActiveIndex] = useState<number>(-1);
  const rowRefs = useRef<(HTMLTableRowElement | null)[]>([]);

  useEffect(() => {
    setActiveIndex(-1);
    rowRefs.current = [];
  }, [count]);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLElement>) => {
      if (count === 0) return;
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setActiveIndex((prev) => {
          const next = prev < count - 1 ? prev + 1 : 0;
          rowRefs.current[next]?.scrollIntoView({ block: "nearest" });
          return next;
        });
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setActiveIndex((prev) => {
          const next = prev <= 0 ? count - 1 : prev - 1;
          rowRefs.current[next]?.scrollIntoView({ block: "nearest" });
          return next;
        });
      }
    },
    [count],
  );

  const getRowProps = useCallback(
    (index: number) => ({
      "data-active": activeIndex === index ? "true" : undefined,
      onMouseEnter: () => setActiveIndex(index),
      ref: (el: HTMLTableRowElement | null) => {
        rowRefs.current[index] = el;
      },
    }),
    [activeIndex],
  );

  return { activeIndex, getRowProps, handleKeyDown };
}
