// Both saved questions (UUIDs) and import drafts (integer IDs) use this grammar.
export function checkAnswerLogic(
  expression: string,
  partIds: readonly string[],
  selectedIds: readonly string[] = [],
) {
  const tokens =
    expression
      .toUpperCase()
      .match(
        /[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}|AND\b|OR\b|ANY\b|\d+|[^\s]/g,
      ) ?? [];
  const ids = new Set(partIds.map((id) => id.toUpperCase()));
  const selected = new Set(selectedIds.map((id) => id.toUpperCase()));
  const references = new Set<string>();
  const issues = new Set<string>();
  let position = 0;

  // Keys identify equivalent options even when parentheses or operand order differ.
  type Option = { key: string; met: boolean };
  function group(operator: string, members: Option[], required: number): Option {
    return {
      key:
        operator +
        "(" +
        members
          .map((member) => member.key)
          .sort()
          .join(",") +
        ")",
      met: members.filter((member) => member.met).length >= required,
    };
  }
  function take(token: string) {
    if (tokens[position] !== token)
      throw new Error(`Expected ${token} in the answer logic.`);
    position++;
  }
  function primary(depth: number): Option {
    if (depth > 100) throw new Error("Answer logic has too many nested groups.");
    const token = tokens[position++];
    if (token === "(") {
      const value = or(depth + 1);
      take(")");
      return value;
    }
    if (token === "ANY" || token === "AND" || token === "OR") {
      take("(");
      let required = 0;
      if (token === "ANY") {
        const count = tokens[position++];
        required = Number(count);
        if (!/^\d+$/.test(count) || !Number.isSafeInteger(required) || required < 1)
          throw new Error("ANY requires a positive whole number as its first argument.");
        take(",");
      }
      const members = [or(depth + 1)];
      while (tokens[position] === ",") {
        take(",");
        members.push(or(depth + 1));
      }
      take(")");
      if (token === "ANY") {
        const distinct = new Set(members.map((member) => member.key)).size;
        if (distinct !== members.length)
          issues.add("Each option in ANY must be different.");
        if (required > distinct)
          issues.add("ANY cannot require more options than are listed.");
        return group(`ANY${required}`, members, required);
      }
      if (members.length < 2) throw new Error(`${token} needs at least two options.`);
      return group(token, members, token === "AND" ? members.length : 1);
    }
    if (!token || token === "," || token === ")")
      throw new Error("Expected an answer part or group.");
    if (!ids.has(token)) {
      if (/^[1-9]\d*$/.test(token)) issues.add(`Answer part ${token} does not exist.`);
      else throw new Error("Choose an existing answer part from the suggestions.");
    }
    references.add(token);
    return { key: token, met: selected.has(token) };
  }
  function and(depth: number): Option {
    const members = [primary(depth)];
    while (tokens[position] === "AND") {
      take("AND");
      members.push(primary(depth));
    }
    return members.length === 1 ? members[0] : group("AND", members, members.length);
  }
  function or(depth: number): Option {
    const members = [and(depth)];
    while (tokens[position] === "OR") {
      take("OR");
      members.push(and(depth));
    }
    return members.length === 1 ? members[0] : group("OR", members, 1);
  }

  let fulfilled: boolean | null = null;
  try {
    if (!tokens.length) throw new Error("Add answer parts to the answer logic.");
    const result = or(0);
    if (position !== tokens.length)
      throw new Error(
        "Check the operators, commas, and parentheses in the answer logic.",
      );
    const missing = [...ids].filter((id) => !references.has(id));
    if (missing.length)
      issues.add(
        missing.every((id) => /^\d+$/.test(id))
          ? `Expression omits answer parts: ${missing.join(", ")}.`
          : "Include every answer part in the answer logic.",
      );
    if (!issues.size) fulfilled = result.met;
  } catch (error) {
    issues.add(error instanceof Error ? error.message : "Invalid answer logic.");
  }
  return { fulfilled, issues: [...issues] };
}
