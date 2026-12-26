import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useBackToClose } from "./back-to-close.ts";

export interface MenuItem {
  readonly label: string;
  readonly hint?: string;
  readonly danger?: boolean;
  readonly disabled?: boolean;
  readonly run: () => void;
}

/** A button that opens a menu below it, kept inside the window. */
export function MenuButton(props: {
  label: string;
  title: string;
  items: () => readonly (MenuItem | null)[];
  className?: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState<HTMLElement | null>(null);
  const close = () => {
    open?.focus();
    setOpen(null);
  };
  return (
    <>
      <button
        className={props.className}
        aria-label={props.label}
        aria-haspopup="menu"
        aria-expanded={!!open}
        title={props.title}
        onClick={(e) => {
          e.stopPropagation();
          setOpen(open ? null : e.currentTarget);
        }}
      >
        {props.children}
      </button>
      {open && <Menu anchor={open} label={props.label} items={props.items()} onClose={close} />}
    </>
  );
}

function Menu(props: { anchor: HTMLElement; label: string; items: readonly (MenuItem | null)[]; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const { anchor, onClose } = props;
  useBackToClose(true, onClose);
  useLayoutEffect(() => {
    const m = ref.current!;
    const a = anchor.getBoundingClientRect();
    const fits = a.bottom + 4 + m.offsetHeight <= window.innerHeight - 8;
    m.style.top = `${Math.max(8, fits ? a.bottom + 4 : a.top - 4 - m.offsetHeight)}px`;
    m.style.left = `${Math.max(8, Math.min(a.left, window.innerWidth - m.offsetWidth - 8))}px`;
    m.querySelector<HTMLElement>("[role=menuitem]:not(:disabled)")?.focus();
  }, [anchor]);
  useEffect(() => {
    const outside = (e: Event) => {
      if (!ref.current?.contains(e.target as Node) && !anchor.contains(e.target as Node)) onClose();
    };
    document.addEventListener("pointerdown", outside, true);
    return () => document.removeEventListener("pointerdown", outside, true);
  }, [anchor, onClose]);
  const move = (by: number) => {
    const all = [...ref.current!.querySelectorAll<HTMLElement>("[role=menuitem]:not(:disabled)")];
    const at = all.indexOf(document.activeElement as HTMLElement);
    all[(at + by + all.length) % all.length]?.focus();
  };
  return (
    <div
      ref={ref}
      className="menu"
      role="menu"
      aria-label={props.label}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "ArrowDown") move(1);
        else if (e.key === "ArrowUp") move(-1);
        else if (e.key === "Escape" || e.key === "Tab") onClose();
        else return;
        e.preventDefault();
      }}
    >
      {props.items.map((item, i) =>
        item === null ? (
          <hr key={i} />
        ) : (
          <button
            key={i}
            role="menuitem"
            disabled={item.disabled}
            className={item.danger ? "danger" : undefined}
            onClick={() => {
              onClose();
              // Once the menu has gone, so a dialog that opens keeps its focus.
              requestAnimationFrame(item.run);
            }}
          >
            {item.label}
            {item.hint && <kbd>{item.hint}</kbd>}
          </button>
        ),
      )}
    </div>
  );
}
