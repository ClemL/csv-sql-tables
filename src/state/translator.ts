// Starts the T-SQL translator from the app's own copy of its Wasm file.
import * as sdk from "@polyglot-sql/sdk/manual";
import wasmUrl from "@polyglot-sql/sdk/polyglot_sql.wasm?url";
import type { Polyglot } from "../sql/polyglot.ts";

let started: Promise<Polyglot> | null = null;

export function translator(): Promise<Polyglot> {
  started ??= sdk.init({ wasmUrl: new URL(wasmUrl, location.href) }).then(
    () => sdk as unknown as Polyglot,
    (e: unknown) => {
      started = null;
      throw e;
    },
  );
  return started;
}
