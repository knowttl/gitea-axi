type Version = [number, number, number];

const number = '(?:0|[1-9]\\d*)';
const rangePattern = new RegExp(`^>=(${number}\\.${number}\\.${number}) <(${number})$`);
const versionPattern = new RegExp(`^v?(${number})\\.(${number})\\.(${number})$`);

function parseVersion(text: string): Version {
  const match = versionPattern.exec(text);
  if (!match) throw new Error(`Unreadable version "${text}"`);
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

function isAtLeast(version: Version, minimum: Version): boolean {
  for (let index = 0; index < 3; index++) {
    if (version[index]! !== minimum[index]!) return version[index]! > minimum[index]!;
  }
  return true;
}

function supportsVersion(range: string, version: string): boolean {
  const match = rangePattern.exec(range);
  if (!match) throw new Error(`Unsupported engines range "${range}"; use the form ">=X.Y.Z <N"`);
  const actual = parseVersion(version);
  return isAtLeast(actual, parseVersion(match[1]!)) && actual[0] < Number(match[2]);
}

export function assertSupportedRuntime(runtime: { node: string; npm: string }, engines: { node: string; npm: string }): void {
  if (!supportsVersion(engines.node, runtime.node)) {
    throw new Error(`Node ${runtime.node} is outside the supported range ${engines.node}`);
  }
  if (!supportsVersion(engines.npm, runtime.npm)) {
    throw new Error(`npm ${runtime.npm} is outside the supported range ${engines.npm}`);
  }
}
