import { lstatSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export function openGitIsolation() {
  const directory = mkdtempSync(join(tmpdir(), 'manga-isolated-git-'));
  const file = join(directory, 'empty.gitconfig');
  try {
    // Git for Windows can reject the OS null-device alias; use a real file everywhere.
    writeFileSync(file, '', { flag: 'wx', mode: 0o600 });
  } catch (error) {
    rmSync(directory, { recursive: true, force: true });
    throw error;
  }
  const assertConfig = () => {
    const stat = lstatSync(file);
    if (!stat.isFile() || stat.size !== 0 || readFileSync(file).length !== 0) {
      throw new Error('Git verification requires an owned empty Git configuration');
    }
  };
  return {
    assertConfig,
    environment() {
      assertConfig();
      const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^git_/iu.test(key)));
      return Object.assign(env, { GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: file,
        GIT_NO_REPLACE_OBJECTS: '1', GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0' });
    },
    close() { rmSync(directory, { recursive: true, force: true }); },
  };
}
