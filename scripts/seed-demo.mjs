import { copyFile, mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';

const source = resolve('demo/lobby.seed.json');
const target = resolve(process.env.LOBBY_DATA_PATH || 'data/lobby.json');
await mkdir(resolve(target, '..'), { recursive: true });
await copyFile(source, target);
console.log(`Seeded Gettat!!! demo lobby at ${target}`);
