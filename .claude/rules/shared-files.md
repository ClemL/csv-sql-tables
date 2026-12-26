---
paths:
  - "src/ui/palette.css"
  - "src/ui/looks.css"
  - "src/ui/chrome.css"
  - "src/ui/hotkeys.ts"
  - "src/ui/back-to-close.ts"
  - "src/ui/CommandPalette.tsx"
  - "src/ui/commands.ts"
  - "src/ui/install.ts"
  - "src/ui/changelog.ts"
  - "src/ui/eastern-time.ts"
  - "scripts/setup-windows.ps1"
  - ".prettierignore"
---

# Files shared with the owner's other apps

These are byte-for-byte copies of files in excel-lite, md-notebook, Local-zero-sql and others. Do not edit or reformat one
here alone: change every copy together, and keep them in `.prettierignore`. App-specific styling goes in
`src/styles.css`, which maps their variables onto this app's names.

`install.ts`, `changelog.ts` and `eastern-time.ts` are the copies in `apps/web/src/shell/` of Execution-plan-analyzer
(there `easternTime.ts`). `scripts/setup-windows.ps1` has the same switches in every one of the owner's repositories; only
the tools and commands it runs differ.
