import { createContext, useContext } from "react";
export type Panel = "lyrics" | "up-next";
export const PanelContext = createContext<{
  view: (enabled: boolean, remember?: boolean) => void;
  lyrics: boolean;
  sidePanel: Panel | null;
  toggleSidePanel: (p: Panel) => void;
}>({
  view: () => {},
  lyrics: true,
  sidePanel: null,
  toggleSidePanel: () => {},
});
export const usePanel = () => useContext(PanelContext);
