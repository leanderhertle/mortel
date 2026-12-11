import { createContext, useContext, useState, type ReactNode } from "react";

export type View = "heute" | "logbuch" | "aufgaben" | "themen" | "wissen" | "werkbericht" | "stadt";
export type Selection = { kind: "topic" | "task" | "entry"; id: number } | null;
export type SettingsSection =
  | "aussehen"
  | "allgemein"
  | "erfassen"
  | "ki"
  | "claude"
  | "salesforce"
  | "werkbericht"
  | "benachrichtigungen"
  | "daten"
  | "neu"
  | "updates";

interface Nav {
  view: View;
  go: (v: View, sel?: Selection) => void;
  sel: Selection;
  select: (s: Selection) => void;
  logDay: string | null;
  setLogDay: (d: string | null) => void;
  settings: SettingsSection | null;
  openSettings: (s?: SettingsSection | null) => void;
  capture: boolean;
  setCapture: (v: boolean) => void;
  searchOpen: boolean;
  setSearchOpen: (v: boolean) => void;
  closingOpen: boolean;
  setClosingOpen: (v: boolean) => void;
  importOpen: "nachtragen" | "audit" | "handoffs" | null;
  setImportOpen: (v: "nachtragen" | "audit" | "handoffs" | null) => void;
}

const NavCtx = createContext<Nav>(null as any);

export function NavProvider({ children }: { children: ReactNode }) {
  const [view, setView] = useState<View>("heute");
  const [sel, select] = useState<Selection>(null);
  const [logDay, setLogDay] = useState<string | null>(null);
  const [settings, setSettings] = useState<SettingsSection | null>(null);
  const [capture, setCapture] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [closingOpen, setClosingOpen] = useState(false);
  const [importOpen, setImportOpen] = useState<"nachtragen" | "audit" | "handoffs" | null>(null);
  const go = (v: View, s: Selection = null) => {
    setView(v);
    if (v !== "logbuch") setLogDay(null);
    select(s);
  };
  return (
    <NavCtx.Provider
      value={{
        view,
        go,
        sel,
        select,
        logDay,
        setLogDay,
        settings,
        openSettings: (s = "aussehen") => setSettings(s),
        capture,
        setCapture,
        searchOpen,
        setSearchOpen,
        closingOpen,
        setClosingOpen,
        importOpen,
        setImportOpen,
      }}
    >
      {children}
    </NavCtx.Provider>
  );
}
export const useNav = () => useContext(NavCtx);
