import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';

export function localA2Saves(directory = join(
    process.env.XDG_DATA_HOME || join(homedir(), '.local', 'share'),
    'adventure-2-deluxe', 'saves'
)) {
    function filename(name: string) {
        const key = Buffer.from(name.trim().toLowerCase()).toString('hex');
        if (!key || key.length > 240) throw new Error('Invalid character name');
        return join(directory, key + '.json');
    }
    return {
        async save(name: string, state: object) {
            const target = filename(name);
            const json = JSON.stringify(state);
            await mkdir(directory, { recursive: true, mode: 0o700 });
            const temporary = join(directory, randomUUID() + '.tmp');
            try {
                await writeFile(temporary, json, { flag: 'wx', mode: 0o600 });
                await rename(temporary, target);
            } finally {
                await rm(temporary, { force: true });
            }
        },
        async load(name: string) {
            try {
                return JSON.parse(await readFile(filename(name), 'utf8'));
            } catch (error) {
                if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
                throw error;
            }
        }
    };
}
