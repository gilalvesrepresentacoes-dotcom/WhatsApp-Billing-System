import { createContext, useContext, useRef, useCallback, type ReactNode } from "react";

interface PageStateContextValue {
  get: <T>(key: string) => T | undefined;
  set: (key: string, value: unknown) => void;
  clear: (key: string) => void;
}

const PageStateContext = createContext<PageStateContextValue>({
  get: () => undefined,
  set: () => {},
  clear: () => {},
});

export function PageStateProvider({ children }: { children: ReactNode }) {
  const storeRef = useRef<Record<string, unknown>>({});

  const get = useCallback(<T,>(key: string): T | undefined => {
    return storeRef.current[key] as T | undefined;
  }, []);

  const set = useCallback((key: string, value: unknown) => {
    storeRef.current[key] = value;
  }, []);

  const clear = useCallback((key: string) => {
    delete storeRef.current[key];
  }, []);

  return (
    <PageStateContext.Provider value={{ get, set, clear }}>
      {children}
    </PageStateContext.Provider>
  );
}

export function usePageState() {
  return useContext(PageStateContext);
}
