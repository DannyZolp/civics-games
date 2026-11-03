// Parse the editor's expression language without executing stored expressions.
// null means the expression is invalid and cannot be previewed.
export function evaluateAnswerLogic(
  expression: string,
  partIds: readonly string[],
  selectedIds: readonly string[],
): boolean | null {
  const tokens = expression.toUpperCase().match(
    /[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}|AND\b|OR\b|ANY\b|\d+|[^\s]/g,
  ) ?? [];
  const parts = new Set(partIds.map((id) => id.toUpperCase()));
  const selected = new Set(selectedIds.map((id) => id.toUpperCase()));
  const references = new Set<string>();
  let position = 0;

  function take(value: string) {
    if (tokens[position] !== value) throw new Error("Invalid answer logic");
    position += 1;
  }

  function reference(): string {
    const id = tokens[position++];
    if (!parts.has(id)) throw new Error("Missing answer part");
    references.add(id);
    return id;
  }

  function primary(depth: number): boolean {
    if (depth > 100) throw new Error("Too many nested groups");
    if (tokens[position] === "ANY") {
      take("ANY");
      take("(");
      const countToken = tokens[position++];
      const count = Number(countToken);
      if (!/^\d+$/.test(countToken) || !Number.isSafeInteger(count) || count < 1)
        throw new Error("Invalid answer count");
      take(",");
      const members = [reference()];
      while (tokens[position] === ",") {
        take(",");
        members.push(reference());
      }
      take(")");
      if (new Set(members).size !== members.length || count > members.length)
        throw new Error("Invalid ANY members");
      return members.filter((id) => selected.has(id)).length >= count;
    }
    if (tokens[position] === "(") {
      take("(");
      const result = or(depth + 1);
      take(")");
      return result;
    }
    return selected.has(reference());
  }

  function and(depth: number): boolean {
    let result = primary(depth);
    while (tokens[position] === "AND") {
      take("AND");
      // Always consume the right side, even when the left side is false.
      const right = primary(depth);
      result = result && right;
    }
    return result;
  }

  function or(depth: number): boolean {
    let result = and(depth);
    while (tokens[position] === "OR") {
      take("OR");
      const right = and(depth);
      result = result || right;
    }
    return result;
  }

  try {
    const result = or(0);
    if (position !== tokens.length || references.size !== parts.size) return null;
    return result;
  } catch {
    return null;
  }
}
