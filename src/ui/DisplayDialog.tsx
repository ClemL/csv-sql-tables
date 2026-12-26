// Display settings: what every one of the owner's apps offers behind its header gear, in the same order. A choice
// applies at once and leaves the dialog open.
import { useEffect, useState } from "react";
import { DISPLAY, DISPLAY_KEYS } from "../state/display.ts";
import { openDialog, resetDisplay, setDisplay, setOption, useApp } from "../state/store.ts";
import { Dialog } from "./Dialog.tsx";
import { InstallApp } from "./InstallApp.tsx";

const screenText = () =>
  `${innerWidth} × ${innerHeight} CSS pixels at ${Math.round(devicePixelRatio * 100) / 100}× (screen ${screen.width} × ${screen.height})`;

export function DisplayDialog() {
  const display = useApp((s) => s.display);
  const options = useApp((s) => s.options);
  const [size, setSize] = useState(screenText);
  useEffect(() => {
    const onResize = () => setSize(screenText());
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  return (
    <Dialog title="Display settings" onClose={() => openDialog(null)}>
      {DISPLAY_KEYS.map((key) => (
        <div className="setting" key={key}>
          <h3 id={`display-${key}`}>{DISPLAY[key].label}</h3>
          <div className="seg" role="group" aria-labelledby={`display-${key}`}>
            {DISPLAY[key].choices.map((c) => (
              <button
                key={c.id}
                aria-pressed={display[key] === c.id}
                title={c.tip}
                onClick={() => setDisplay(key, c.id)}
              >
                {c.label}
              </button>
            ))}
          </div>
        </div>
      ))}
      <div className="setting">
        <h3>Queries and files</h3>
        <label className="check">
          <input
            type="checkbox"
            checked={options.showTranslated}
            onChange={(e) => setOption("showTranslated", e.target.checked)}
          />
          Show translated SQL beside the results
        </label>
        <label className="check">
          <input type="checkbox" checked={options.bom} onChange={(e) => setOption("bom", e.target.checked)} />
          Add a byte order mark to saved files, for accents in Excel
        </label>
      </div>
      <InstallApp />
      <div className="setting">
        <h3>This screen</h3>
        <p data-testid="screen-size">{size}</p>
      </div>
      <div className="buttons">
        <button aria-keyshortcuts="F1" onClick={() => openDialog("shortcuts")}>
          Keyboard shortcuts… <kbd>F1</kbd>
        </button>
        <button onClick={resetDisplay}>Reset display settings</button>
      </div>
    </Dialog>
  );
}
