import { useRef } from "react";

const KEY = "select-into:editorShare";
const clamp = (n: number) => Math.min(80, Math.max(15, n));

export function savedShare(): number {
  const n = Number(localStorage.getItem(KEY));
  return n ? clamp(n) : 42;
}

/** The bar between the editor and the results: drag it, or focus it and use the arrow keys. */
export function Splitter({ share, onChange }: { share: number; onChange: (share: number) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const set = (n: number) => {
    onChange(clamp(n));
    localStorage.setItem(KEY, String(clamp(n)));
  };
  return (
    <div
      ref={ref}
      className="splitter"
      role="separator"
      aria-orientation="horizontal"
      aria-label="Editor height"
      aria-valuenow={Math.round(share)}
      aria-valuemin={15}
      aria-valuemax={80}
      tabIndex={0}
      onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
      onPointerMove={(e) => {
        if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
        const box = ref.current!.parentElement!.getBoundingClientRect();
        set(((e.clientY - box.top) / box.height) * 100);
      }}
      onKeyDown={(e) => {
        const by = { ArrowUp: -4, ArrowDown: 4 }[e.key];
        if (!by) return;
        e.preventDefault();
        set(share + by);
      }}
    />
  );
}
