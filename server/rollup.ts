import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import type { GroupingPersistence, GroupingState } from '../src/game/rollup.js';

/** JSON persistence for the authoritative grouping coordinator. */
export class FileGroupingPersistence implements GroupingPersistence {
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private readonly file: string) {}

  async save(state: GroupingState): Promise<void> {
    const run = this.queue.then(async () => {
      await mkdir(dirname(this.file), { recursive: true });
      const temp = `${this.file}.${process.pid}.tmp`;
      await writeFile(temp, JSON.stringify(state));
      await rename(temp, this.file);
    });
    this.queue = run.catch(() => undefined);
    await run;
  }

  async load(): Promise<GroupingState | null> {
    try {
      const parsed: unknown = JSON.parse(await readFile(this.file, 'utf8'));
      if (!parsed || typeof parsed !== 'object' || !('matchId' in parsed) || !('phase' in parsed)) {
        throw new Error('Invalid persisted grouping state');
      }
      return parsed as GroupingState;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw error;
    }
  }
}
