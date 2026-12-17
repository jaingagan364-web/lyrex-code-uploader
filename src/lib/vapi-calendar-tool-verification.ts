type JsonRecord = Record<string, unknown>;

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function stableJson(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(stableJson).join(",")}]`;
  }
  if (isRecord(value)) {
    const entries = Object.keys(value)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${stableJson(value[key])}`);
    return `{${entries.join(",")}}`;
  }
  return JSON.stringify(value) ?? "undefined";
}

/**
 * Confirms that Vapi persisted exactly the expected three Febily Calendar
 * function tools, including their current schemas and Preview webhook
 * credential. A successful PATCH response alone is not proof of persistence.
 */
export function calendarToolSetMatches(
  actualTools: unknown,
  expectedTools: unknown,
): boolean {
  if (
    !Array.isArray(actualTools) ||
    !Array.isArray(expectedTools) ||
    actualTools.length !== 3 ||
    expectedTools.length !== 3
  ) {
    return false;
  }

  const expectedByName = new Map<string, JsonRecord>();
  for (const expected of expectedTools) {
    if (!isRecord(expected) || !isRecord(expected.function) || !isRecord(expected.server)) {
      return false;
    }
    const name = expected.function.name;
    const serverUrl = expected.server.url;
    const credentialId = expected.server.credentialId;
    if (
      typeof name !== "string" ||
      !name ||
      expected.async !== false ||
      expectedByName.has(name) ||
      typeof serverUrl !== "string" ||
      !serverUrl ||
      typeof credentialId !== "string" ||
      !credentialId ||
      typeof expected.function.description !== "string" ||
      !isRecord(expected.function.parameters)
    ) {
      return false;
    }
    expectedByName.set(name, expected);
  }

  const actualNames = new Set<string>();
  for (const actual of actualTools) {
    if (!isRecord(actual) || !isRecord(actual.function) || !isRecord(actual.server)) {
      return false;
    }
    const name = actual.function.name;
    if (typeof name !== "string" || actualNames.has(name)) return false;

    const expected = expectedByName.get(name);
    if (!expected || actual.type !== expected.type || actual.async !== false) return false;
    actualNames.add(name);

    const expectedFunction = expected.function as JsonRecord;
    const actualFunction = actual.function;
    const expectedServer = expected.server as JsonRecord;
    const actualServer = actual.server;

    if (
      actualServer.url !== expectedServer.url ||
      actualServer.credentialId !== expectedServer.credentialId ||
      actualFunction.description !== expectedFunction.description ||
      !isRecord(actualFunction.parameters) ||
      stableJson(actualFunction.parameters) !== stableJson(expectedFunction.parameters)
    ) {
      return false;
    }

    const expectedId = expected.id;
    if (typeof expectedId === "string" && actual.id !== expectedId) {
      return false;
    }
  }

  return actualNames.size === expectedByName.size;
}
