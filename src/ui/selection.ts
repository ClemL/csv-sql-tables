import { create } from "zustand";

export interface Cell {
  readonly row: number;
  readonly col: number;
}
export interface Range {
  readonly from: Cell;
  readonly to: Cell;
}

/** The grid's selection, shared with the copy menu and the status bar. */
export const useSelection = create<{ range: Range | null; select: (range: Range | null) => void }>((set) => ({
  range: null,
  select: (range) => set({ range }),
}));
