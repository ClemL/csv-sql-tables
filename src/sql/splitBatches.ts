// Cuts a script into statements at ";" and at GO on its own line. Text in strings, comments and quoted names is never
// a separator. DECLARE and SET also end where the next statement starts, because scripts rarely put a ";" after them.
// Positions are kept, so an error can be shown where the user wrote it.

export interface Statement {
  readonly sql: string;
  /** Offset of `sql` in the script. */
  readonly start: number;
  /** Counts the GOs before it: a variable lives until the next one. */
  readonly batch: number;
}

/** The end of the string, comment or quoted name that starts at `i`, or `i` when none does. */
export function skipQuoted(text: string, i: number): number {
  const c = text[i];
  const two = text.slice(i, i + 2);
  if (two === "--") {
    const end = text.indexOf("\n", i);
    return end < 0 ? text.length : end;
  }
  if (two === "/*") {
    // T-SQL block comments nest.
    let depth = 1;
    let j = i + 2;
    while (j < text.length && depth > 0) {
      const at = text.slice(j, j + 2);
      if (at === "/*") {
        depth++;
        j += 2;
      } else if (at === "*/") {
        depth--;
        j += 2;
      } else j++;
    }
    return j;
  }
  const close = c === "'" ? "'" : c === '"' ? '"' : c === "[" ? "]" : null;
  if (!close) return i;
  let j = i + 1;
  while (j < text.length) {
    if (text[j] === close) {
      if (text[j + 1] === close) j += 2;
      else return j + 1;
    } else j++;
  }
  return j;
}

/** The statement without comments, to tell an empty one from a real one and to read its first word. */
export function withoutComments(sql: string): string {
  let out = "";
  let i = 0;
  while (i < sql.length) {
    const two = sql.slice(i, i + 2);
    const end = skipQuoted(sql, i);
    if (end === i) out += sql[i++];
    else {
      out += two === "--" || two === "/*" ? " " : sql.slice(i, end);
      i = end;
    }
  }
  return out;
}

/** The text with every comment as spaces, so positions stay. */
export function blankComments(sql: string): string {
  let out = "";
  let i = 0;
  while (i < sql.length) {
    const comment = /^(--|\/\*)/.test(sql.slice(i, i + 2));
    const end = skipQuoted(sql, i);
    if (end === i) out += sql[i++];
    else {
      const part = sql.slice(i, end);
      out += comment ? part.replace(/[^\n]/g, " ") : part;
      i = end;
    }
  }
  return out;
}

const ASSIGNS = /^(DECLARE|SET)$/i;
/** Words that start a statement and cannot stand in a value outside parentheses. */
const STARTS =
  /^(SELECT|WITH|DROP|DECLARE|SET|INSERT|UPDATE|DELETE|MERGE|EXEC|EXECUTE|IF|WHILE|BEGIN|PRINT|CREATE|ALTER|TRUNCATE|USE|RETURN)$/i;

export function splitBatches(script: string): Statement[] {
  const out: Statement[] = [];
  let from = 0;
  let batch = 0;
  let depth = 0;
  /** The statement's first word. */
  let first = "";
  const cut = (to: number, next: number) => {
    const raw = script.slice(from, to);
    const lead = raw.length - raw.trimStart().length;
    const sql = raw.trim();
    if (withoutComments(sql).trim()) out.push({ sql, start: from + lead, batch });
    from = next;
    depth = 0;
    first = "";
  };
  let i = 0;
  while (i < script.length) {
    const end = skipQuoted(script, i);
    if (end > i) {
      i = end;
      continue;
    }
    if (script[i] === ";") {
      cut(i, i + 1);
      i++;
      continue;
    }
    if (i === 0 || script[i - 1] === "\n") {
      const go = /^[ \t]*GO[ \t]*(?:--[^\n]*)?(?=\r?\n|$)/i.exec(script.slice(i, i + 200));
      if (go) {
        cut(i, i + go[0].length);
        batch++;
        i += go[0].length;
        continue;
      }
    }
    const word = /[A-Za-z_@#]/.test(script[i]!) ? /^[\w@#$]+/.exec(script.slice(i, i + 200))![0] : "";
    if (word) {
      const starts = ASSIGNS.test(first) ? STARTS : ASSIGNS;
      // UPDATE t SET is one statement, refused as a whole.
      if (first && depth === 0 && script[i - 1] !== "." && !/^(UPDATE|MERGE)$/i.test(first) && starts.test(word))
        cut(i, i);
      first ||= word;
      i += word.length;
      continue;
    }
    if (script[i] === "(") depth++;
    else if (script[i] === ")") depth--;
    i++;
  }
  cut(script.length, script.length);
  return out;
}
