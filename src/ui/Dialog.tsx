import { useEffect, useRef, type ReactNode } from "react";
import { useBackToClose } from "./back-to-close.ts";
import { Icon } from "./icons.tsx";

/** A modal dialog on the browser's own <dialog>: it traps focus, closes on Esc, and gives focus back afterwards. */
export function Dialog(props: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  className?: string;
  /** Left out for questions, whose Cancel button says what closing means. */
  closeButton?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useBackToClose(true, props.onClose);
  useEffect(() => {
    const d = ref.current!;
    if (!d.open) d.showModal();
    return () => d.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className={`dialog ${props.className ?? ""}`}
      aria-labelledby="dialog-title"
      onCancel={(e) => {
        e.preventDefault();
        props.onClose();
      }}
      onMouseDown={(e) => {
        // The backdrop belongs to the dialog element; its content does not.
        if (e.target === e.currentTarget) props.onClose();
      }}
    >
      <div className="dialog-body">
        <header>
          <h2 id="dialog-title">{props.title}</h2>
          {props.closeButton !== false && (
            <button className="ghost" aria-label="Close" title="Close (Esc)" onClick={props.onClose}>
              <Icon name="close" />
            </button>
          )}
        </header>
        {props.children}
      </div>
    </dialog>
  );
}
