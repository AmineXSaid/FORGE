/**
 * The extension finds the kodact CLI's settings where the CLI itself reads
 * them (`kodact-config` `config_dir` / `project_dir`), on every platform.
 */
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  flagSettingsPath,
  kodactConfigDir,
  localSettingsPath,
  profileSettingsPath,
  projectSettingsPath,
  userSettingsPath,
} from '../src/services/backend/kodactPaths';

const none = () => false;

describe('the kodact CLI\'s user folder', () => {
  it('is $KODACT_HOME when it is absolute', () => {
    expect(kodactConfigDir({ env: { KODACT_HOME: '/k' }, platform: 'linux', home: '/h', exists: none })).toBe('/k');
  });

  it('ignores a relative $KODACT_HOME or $XDG_CONFIG_HOME', () => {
    expect(kodactConfigDir({ env: { KODACT_HOME: 'k', XDG_CONFIG_HOME: 'x' }, platform: 'linux', home: '/h', exists: none })).toBe(
      path.join('/h', '.config', 'kodact')
    );
  });

  it('is $XDG_CONFIG_HOME/kodact, on any platform', () => {
    expect(kodactConfigDir({ env: { XDG_CONFIG_HOME: '/x' }, platform: 'darwin', home: '/h', exists: none })).toBe(
      path.join('/x', 'kodact')
    );
  });

  it('is the platform config folder otherwise', () => {
    expect(kodactConfigDir({ env: {}, platform: 'linux', home: '/h', exists: none })).toBe(path.join('/h', '.config', 'kodact'));
    expect(kodactConfigDir({ env: {}, platform: 'darwin', home: '/h', exists: none })).toBe(
      path.join('/h', 'Library', 'Application Support', 'kodact')
    );
    expect(kodactConfigDir({ env: { APPDATA: '/appdata' }, platform: 'win32', home: '/h', exists: none })).toBe(
      path.join('/appdata', 'kodact')
    );
  });

  it('keeps the old forge folder when only it exists', () => {
    const old = path.join('/h', '.config', 'forge');
    expect(kodactConfigDir({ env: {}, platform: 'linux', home: '/h', exists: (p) => p === old })).toBe(old);
  });

  it('names every settings file in it', () => {
    const o = { env: { KODACT_HOME: '/k' }, exists: none };
    expect(userSettingsPath(o)).toBe(path.join('/k', 'settings.json'));
    expect(flagSettingsPath(o)).toBe(path.join('/k', 'kodact.json'));
    expect(profileSettingsPath('work', o)).toBe(path.join('/k', 'settings.work.json'));
    expect(profileSettingsPath(null, o)).toBe(path.join('/k', 'settings.json'));
  });
});

describe('a project\'s settings folder', () => {
  it('is .kodact, or .forge when only that exists', () => {
    expect(projectSettingsPath('/r', { exists: none })).toBe(path.join('/r', '.kodact', 'settings.json'));
    expect(localSettingsPath('/r', { exists: none })).toBe(path.join('/r', '.kodact', 'settings.local.json'));
    const forge = path.join('/r', '.forge');
    expect(localSettingsPath('/r', { exists: (p) => p === forge })).toBe(path.join(forge, 'settings.local.json'));
  });
});
