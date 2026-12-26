---
paths:
  - "src/state/display.ts"
  - "src/ui/DisplayDialog.tsx"
  - "src/styles.css"
  - "public/boot.js"
---

# Display settings

- The settings, their ids, labels and order are the standard all the owner's apps share: Theme, Header, Density, Text
  size, Button size, the app's own, This screen, Keyboard shortcuts, Reset. A change is made in all of them.
- `public/boot.js` applies them before first paint from the same keys (`select-into:*`, JSON-encoded; a default is stored
  as no key). Change its lists together with `src/state/display.ts`; `tests/unit/ui.test.ts` compares them.
- Button size rules stay last in `src/styles.css`, so they outrank density and touch.
- `rowHeight()` in `display.ts` must match the grid's CSS: the virtualizer cannot measure rows it has not drawn.
