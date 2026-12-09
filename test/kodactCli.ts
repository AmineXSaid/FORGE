/**
 * The `kodact` binary a spec can run, when there is one: `KODACT_CLI_PATH`, or
 * the dev build's `resources/native-binary/kodact`. Specs that need the real CLI
 * skip without it.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { kodactBinaryName } from '../src/services/backend/cliLaunch';
import type { ClaudeBinary } from '../src/services/backend/permissionRules';

export const KODACT_CLI = [process.env.KODACT_CLI_PATH, path.resolve('resources/native-binary', kodactBinaryName())].find(
  (p): p is string => !!p && fs.existsSync(p),
);

/** An `IClaudeSdkService` as far as the session service uses it: the binary, run with the spec's environment. */
export function cliSdkService(): { getClaudeBinary(): Promise<ClaudeBinary> } {
  return {
    getClaudeBinary: async () => ({ pathToClaudeCodeExecutable: KODACT_CLI ?? '', executableArgs: [], env: {} }),
  };
}
