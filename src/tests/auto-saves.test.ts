import { Collection } from 'mongodb';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { autoA2Saves } from '../scenarios/A2D/autoSaves.js';
import { localA2Saves } from '../scenarios/A2D/storage.js';

const url = 'mongodb://127.0.0.1:27017';
let directory: string;

beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'a2-save-test-'));
    jest.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(async () => {
    jest.restoreAllMocks();
    await rm(directory, { recursive: true, force: true });
});

test('failed write is saved to disk and subsequent loads stay local', async () => {
    const write = jest.spyOn(Collection.prototype, 'updateOne').mockRejectedValue(new Error('offline'));
    const saves = autoA2Saves(url, localA2Saves(directory));
    await saves.save('Ada', { level: 1 });
    expect(await saves.load('Ada')).toEqual({ level: 1 });
    await saves.save('Ada', { level: 2 });
    expect(write).toHaveBeenCalledTimes(1);
    expect(await localA2Saves(directory).load('Ada')).toEqual({ level: 2 });
});

test('failed load retries against existing local saves', async () => {
    jest.spyOn(Collection.prototype, 'findOne').mockRejectedValue(new Error('offline'));
    const local = localA2Saves(directory);
    await local.save('Ada', { level: 3 });
    expect(await autoA2Saves(url, local).load('Ada')).toEqual({ level: 3 });
});

test('a successful MongoDB query with no match keeps MongoDB active', async () => {
    const read = jest.spyOn(Collection.prototype, 'findOne').mockResolvedValue(null);
    const saves = autoA2Saves(url, localA2Saves(directory));
    expect(await saves.load('Ada')).toBeNull();
    expect(await saves.load('Bob')).toBeNull();
    expect(read).toHaveBeenCalledTimes(2);
});

test('missing configuration falls back and propagates local errors', async () => {
    const saves = autoA2Saves(undefined, localA2Saves(directory));
    await saves.save('Ada', { level: 1 });
    expect(await saves.load('Ada')).toEqual({ level: 1 });
    await expect(saves.save('', {})).rejects.toThrow('Invalid character name');
});
