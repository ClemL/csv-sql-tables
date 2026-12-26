---
paths:
  - "src/state/display.ts"
  - "src/ui/DisplayDialog.tsx"
  - "src/styles.css"
  - "public/boot.js"
---

# Display settings

- The settings, their ids, labels and order are the standard all the owner's apps share: Theme, Header, Density, Text
  size, Button size, the app's own, Install as an app, This screen, Keyboard shortcuts, Reset. A change is made in all of them.
- `public/boot.js` applies them before first paint from the same keys (`select-into:*`, JSON-encoded; a default is stored
  as no key). Change its lists together with `src/state/display.ts`; `tests/unit/ui.test.ts` compares them.
  It also keeps the browser's install offer (`INSTALL_CAPTURE_SCRIPT` in `src/ui/install.ts`).
- `syncThemeColor()` colours the browser's bar like the header; a new theme needs nothing more for it.
- Button size rules stay last in `src/styles.css`, so they outrank density and touch.
- `rowHeight()` in `display.ts` must match the grid's CSS: the virtualizer cannot measure rows it has not drawn.
