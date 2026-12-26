---
paths:
  - "security-headers.ts"
  - "vercel.json"
  - "vite.config.ts"
  - "index.html"
  - "src/workspace/**"
  - "src/sw.ts"
---

# Privacy and the Content Security Policy

- Files may hold patient data. No backend, analytics, error reporting, web fonts or CDN; `connect-src 'self'` stays. An
  outside host is a decision for the owner.
- `security-headers.ts` is the source; `vercel.json` repeats it and `tests/unit/security-headers.test.ts` compares them.
- IndexedDB (`select-into`) holds query text, saved queries, history, options and file names or handles, never file contents.
  Clear everything must remove whatever is added.
