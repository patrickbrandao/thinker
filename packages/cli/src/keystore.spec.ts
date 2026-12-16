import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {
  agentKeyPath,
  cacheAgentKey,
  clearOriginKeys,
  readAgentKey,
  saveAgentKey,
} from './keystore';

describe('keystore', () => {
  let dir: string;
  const env = () => ({ XDG_CONFIG_HOME: dir });

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'thinker-keystore-'));
  });

  it('derives a host- and agent-scoped path under the config dir', () => {
    const p = agentKeyPath(env(), 'http://localhost:39412', 'my-bot');
    expect(p).toBe(
      path.join(dir, 'thinker', 'keys', 'http%3A%2F%2Flocalhost%3A39412', 'my-bot.key'),
    );
  });

  it('encodes agent names that need it (spaces stay unambiguous)', () => {
    const p = agentKeyPath(env(), 'https://gateway.example.com', 'My Bot 2');
    expect(path.basename(p)).toBe('My%20Bot%202.key');
  });

  it('saves 0600 under a 0700 tree and reads back', () => {
    const origin = 'http://localhost:39412';
    const p = saveAgentKey(env(), origin, 'my-bot', 'thk_secret');
    expect(fs.readFileSync(p, 'utf8')).toBe('thk_secret');
    expect(fs.statSync(p).mode & 0o777).toBe(0o600);
    expect(fs.statSync(path.dirname(p)).mode & 0o777).toBe(0o700);
    expect(readAgentKey(env(), origin, 'my-bot')).toBe('thk_secret');
  });

  it('overwrite keeps 0600 and returns the new value', () => {
    const origin = 'http://localhost:39412';
    saveAgentKey(env(), origin, 'my-bot', 'old');
    const p = saveAgentKey(env(), origin, 'my-bot', 'new');
    expect(fs.readFileSync(p, 'utf8')).toBe('new');
    expect(fs.statSync(p).mode & 0o777).toBe(0o600);
  });

  it('readAgentKey returns null when missing or empty', () => {
    const origin = 'http://localhost:39412';
    expect(readAgentKey(env(), origin, 'ghost')).toBeNull();
    const p = saveAgentKey(env(), origin, 'blank', '');
    expect(fs.readFileSync(p, 'utf8')).toBe('');
    expect(readAgentKey(env(), origin, 'blank')).toBeNull();
  });

  it('keys for different hosts never collide', () => {
    saveAgentKey(env(), 'http://localhost:1111', 'bot', 'key-a');
    saveAgentKey(env(), 'http://localhost:2222', 'bot', 'key-b');
    expect(readAgentKey(env(), 'http://localhost:1111', 'bot')).toBe('key-a');
    expect(readAgentKey(env(), 'http://localhost:2222', 'bot')).toBe('key-b');
  });

  it('keys for different tenants on the same host never collide', () => {
    const origin = 'http://localhost:2099';
    const p1 = saveAgentKey(env(), origin, 'bot', 'key-org-a', 'tenant-a');
    const p2 = saveAgentKey(env(), origin, 'bot', 'key-org-b', 'tenant-b');
    expect(p1).toBe(
      path.join(dir, 'thinker', 'keys', 'http%3A%2F%2Flocalhost%3A2099', 'tenant-a', 'bot.key'),
    );
    expect(p2).toBe(
      path.join(dir, 'thinker', 'keys', 'http%3A%2F%2Flocalhost%3A2099', 'tenant-b', 'bot.key'),
    );
    expect(fs.statSync(path.dirname(p1)).mode & 0o777).toBe(0o700);
    expect(fs.statSync(p1).mode & 0o777).toBe(0o600);
    expect(readAgentKey(env(), origin, 'bot', 'tenant-a')).toBe('key-org-a');
    expect(readAgentKey(env(), origin, 'bot', 'tenant-b')).toBe('key-org-b');
  });

  it('clearOriginKeys removes all cached tenant keys for one origin only', () => {
    saveAgentKey(env(), 'http://localhost:1111', 'bot', 'key-a', 'tenant-1');
    saveAgentKey(env(), 'http://localhost:1111', 'bot', 'key-b', 'tenant-2');
    saveAgentKey(env(), 'http://localhost:2222', 'bot', 'key-other', 'tenant-1');
    clearOriginKeys(env(), 'http://localhost:1111');
    expect(readAgentKey(env(), 'http://localhost:1111', 'bot', 'tenant-1')).toBeNull();
    expect(readAgentKey(env(), 'http://localhost:1111', 'bot', 'tenant-2')).toBeNull();
    expect(readAgentKey(env(), 'http://localhost:2222', 'bot', 'tenant-1')).toBe('key-other');
  });

  it('cacheAgentKey returns null instead of throwing when the config dir is unwritable', () => {
    // A file where the config directory should be: mkdir fails, as in a
    // read-only container. The server already holds the key; the cache is optional.
    const blocker = path.join(dir, 'not-a-dir');
    fs.writeFileSync(blocker, '');
    const blocked = { XDG_CONFIG_HOME: blocker };
    expect(cacheAgentKey(blocked, 'http://localhost:2099', 'bot', 'thk_x')).toBeNull();
    expect(cacheAgentKey(env(), 'http://localhost:2099', 'bot', 'thk_y')).toBe(
      agentKeyPath(env(), 'http://localhost:2099', 'bot'),
    );
  });
});
