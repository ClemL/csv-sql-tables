import { useState } from "react";
import { useApp } from "../state/store.ts";
import { Dialog } from "./Dialog.tsx";

type Pending = NonNullable<ReturnType<typeof useApp.getState>["question"]>;

/** The app's questions: malformed rows, encodings, overwriting, dropping. Closing it any way means Cancel. */
export function QuestionDialog() {
  const q = useApp((s) => s.question);
  return q && <Body key={q.title} q={q} />;
}

function Body({ q }: { q: Pending }) {
  const [value, setValue] = useState(q.input?.value ?? "");
  const error = q.input ? q.input.check(value) : null;
  const first = q.choices[0]!;
  return (
    <Dialog title={q.title} onClose={() => q.answer(null, value)} closeButton={false}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!error) q.answer(first.id, value);
        }}
      >
        <p>{q.text}</p>
        {q.detail && <pre className="detail">{q.detail}</pre>}
        {q.input && (
          <>
            <label className="field">
              <span>{q.input.label}</span>
              <input
                autoFocus
                value={value}
                aria-invalid={error !== null}
                onFocus={(e) => e.target.select()}
                onChange={(e) => setValue(e.target.value)}
              />
            </label>
            {error && (
              <p className="error" role="status">
                {error}
              </p>
            )}
          </>
        )}
        <div className="buttons">
          {/* A dangerous choice is never what Enter does. */}
          <button type="button" autoFocus={!q.input && first.danger} onClick={() => q.answer(null, value)}>
            Cancel
          </button>
          {q.choices.map((c) => (
            <button
              key={c.id}
              type="button"
              className={c.danger ? "danger" : c === first ? "primary" : undefined}
              autoFocus={!q.input && c === first && !c.danger}
              disabled={error !== null}
              onClick={() => q.answer(c.id, value)}
            >
              {c.label}
            </button>
          ))}
          {q.input && <button type="submit" hidden />}
        </div>
      </form>
    </Dialog>
  );
}
