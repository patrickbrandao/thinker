import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { getMetadataArgsStorage } from 'typeorm';
import { AgentMessage } from '../entities/agent-message.entity';
import { migrations } from './data-source-definitions';

describe('migration registry', () => {
  it('registers every source migration exactly once', () => {
    const sourceNames = readdirSync(join(__dirname, 'migrations'))
      .filter((file) => /^\d+-.+\.ts$/.test(file) && !file.endsWith('.spec.ts'))
      .map((file) => {
        const [, timestamp, description] = file.match(/^(\d+)-(.+)\.ts$/)!;
        return `${description}${timestamp}`;
      })
      .sort();
    const registeredNames = migrations.map((Migration) => Migration.name).sort();

    expect(registeredNames).toEqual(sourceNames);
  });

  it('matches AgentMessage.status entity default with the real DB schema ("ok")', () => {
    const col = getMetadataArgsStorage().columns.find(
      (c) => c.target === AgentMessage && c.propertyName === 'status',
    );
    expect(col?.options.default).toBe('ok');
  });

  it('does not expose migration:generate in backend package.json (migrations are hand-written)', () => {
    const pkg = JSON.parse(readFileSync(join(__dirname, '../../package.json'), 'utf8')) as {
      scripts?: Record<string, string>;
    };
    expect(pkg.scripts?.['migration:generate']).toBeUndefined();
  });
});
