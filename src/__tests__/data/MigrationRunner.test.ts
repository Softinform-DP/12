import { describe, it, expect } from 'vitest';
import { MigrationRunner } from '../../data/migration/MigrationRunner';
import { MemoryStorageAdapter } from '../../data/adapters/MemoryStorageAdapter';

describe('MigrationRunner', () => {
  it('runs pending migrations in order', async () => {
    const storage = new MemoryStorageAdapter();
    const runner = new MigrationRunner(storage);
    const order: number[] = [];

    runner.register({
      version: 1,
      description: 'First',
      async up() { order.push(1); },
    });
    runner.register({
      version: 2,
      description: 'Second',
      async up() { order.push(2); },
    });

    const result = await runner.run();
    expect(result.from).toBe(0);
    expect(result.to).toBe(2);
    expect(result.applied).toBe(2);
    expect(order).toEqual([1, 2]);
  });

  it('skips already applied migrations', async () => {
    const storage = new MemoryStorageAdapter();
    await storage.set('schema_version', '1');

    const runner = new MigrationRunner(storage);
    const handler = { fn: async () => {} };

    runner.register({
      version: 1,
      description: 'Already done',
      up: handler.fn,
    });
    runner.register({
      version: 2,
      description: 'New one',
      async up(s) { await s.set('test', 'done'); },
    });

    const result = await runner.run();
    expect(result.from).toBe(1);
    expect(result.to).toBe(2);
    expect(result.applied).toBe(1);
    expect(await storage.get('test')).toBe('done');
  });

  it('stops on migration failure', async () => {
    const storage = new MemoryStorageAdapter();
    const runner = new MigrationRunner(storage);

    runner.register({
      version: 1,
      description: 'Works',
      async up() {},
    });
    runner.register({
      version: 2,
      description: 'Fails',
      async up() { throw new Error('DB error'); },
    });
    runner.register({
      version: 3,
      description: 'Never runs',
      async up() {},
    });

    await expect(runner.run()).rejects.toThrow('Migration "Fails" (v2) failed');
    expect(await runner.getCurrentVersion()).toBe(1);
  });

  it('handles no pending migrations', async () => {
    const storage = new MemoryStorageAdapter();
    await storage.set('schema_version', '5');

    const runner = new MigrationRunner(storage);
    runner.register({ version: 1, description: 'Old', async up() {} });

    const result = await runner.run();
    expect(result.applied).toBe(0);
    expect(result.from).toBe(5);
    expect(result.to).toBe(5);
  });

  it('sorts migrations regardless of registration order', async () => {
    const storage = new MemoryStorageAdapter();
    const runner = new MigrationRunner(storage);
    const order: number[] = [];

    runner.register({ version: 3, description: 'Third', async up() { order.push(3); } });
    runner.register({ version: 1, description: 'First', async up() { order.push(1); } });
    runner.register({ version: 2, description: 'Second', async up() { order.push(2); } });

    await runner.run();
    expect(order).toEqual([1, 2, 3]);
  });
});
