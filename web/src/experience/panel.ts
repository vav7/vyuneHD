import { createContext, useContext } from "react";
export type Panel = "lyrics" | "up-next";
export const PanelContext = createContext<{
  lyrics: boolean;
  sidePanel: Panel | null;
  toggleSidePanel: (p: Panel) => void;
}>({ lyrics: true, sidePanel: null, toggleSidePanel: () => {} });
export const usePanel = () => useContext(PanelContext);
