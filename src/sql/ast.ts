// Polyglot's syntax tree: every expression is an object with one key naming its kind, { add: { left, right } }.
// The tree is plain JSON, so rules rewrite it in place.

export type Json = unknown;
export type Fields = Record<string, Json>;
/** { kind: fields } */
export type Node = Record<string, Fields>;

export interface Identifier {
  name: string;
  quoted: boolean;
  trailing_comments: Json[];
  span?: { start: number; end: number };
}

export const isObject = (v: Json): v is Fields => typeof v === "object" && v !== null && !Array.isArray(v);

/** The kind and fields of an expression node, or null for anything else in the tree. */
export function kindOf(v: Json): { kind: string; body: Fields } | null {
  if (!isObject(v)) return null;
  const keys = Object.keys(v);
  if (keys.length !== 1) return null;
  const body = v[keys[0]!];
  return isObject(body) ? { kind: keys[0]!, body } : null;
}

/** Replaces a node's contents, keeping the object the parent holds. */
export function become(node: Fields, next: Fields): void {
  for (const k of Object.keys(node)) Reflect.deleteProperty(node, k);
  Object.assign(node, next);
}

export const ident = (name: string, quoted = false): Identifier => ({ name, quoted, trailing_comments: [] });
export const textLit = (value: string): Node => ({ literal: { literal_type: "string", value } });
export const numLit = (value: number): Node => ({ literal: { literal_type: "number", value: String(value) } });
export const call = (name: string, ...args: Json[]): Node => ({
  function: {
    name,
    args,
    distinct: false,
    trailing_comments: [],
    use_bracket_syntax: false,
    no_parens: false,
    quoted: false,
  },
});
export const cast = (value: Json, dataType: Fields, kind: "cast" | "try_cast" = "cast"): Node => ({
  [kind]: { this: value, to: dataType, trailing_comments: [], double_colon_syntax: false },
});

/** The value of a string or number literal. */
export function literalOf(v: Json): { type: string; value: string } | null {
  const n = kindOf(v);
  if (n?.kind !== "literal") return null;
  return { type: String(n.body.literal_type), value: String(n.body.value) };
}

/** Visits every object in the tree, children before parents, so a rule sees its operands already rewritten. */
export function walkUp(v: Json, visit: (node: Fields) => void): void {
  if (Array.isArray(v)) for (const item of v) walkUp(item, visit);
  else if (isObject(v)) {
    for (const child of Object.values(v)) if (typeof child === "object") walkUp(child, visit);
    visit(v);
  }
}

export const spanOf = (id: Json): { start: number; end: number } | undefined => {
  const s = isObject(id) ? id.span : undefined;
  return isObject(s) ? { start: Number(s.start), end: Number(s.end) } : undefined;
};
export const nameOf = (id: Json): string | null => (isObject(id) && typeof id.name === "string" ? id.name : null);
