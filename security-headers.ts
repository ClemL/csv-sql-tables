// The production security headers. vite.config.ts serves them on `npm run preview`, so the browser tests run under the
// real policy, and a unit test checks that vercel.json says the same. Files may hold patient data: connect-src 'self'
// is what makes "nothing leaves the device" something the browser enforces. 'wasm-unsafe-eval' lets the engine and the
// translator compile; 'unsafe-inline' for styles is what CodeMirror needs.
export const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "worker-src 'self' blob:",
  "connect-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join("; ");

export const SECURITY_HEADERS: Readonly<Record<string, string>> = {
  "Content-Security-Policy": CONTENT_SECURITY_POLICY,
  "Referrer-Policy": "no-referrer",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=(), interest-cohort=()",
  "X-Content-Type-Options": "nosniff",
  "Cross-Origin-Opener-Policy": "same-origin",
};
