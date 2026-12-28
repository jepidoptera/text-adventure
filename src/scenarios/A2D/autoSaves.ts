import { MongoClient, type Collection } from 'mongodb';
import { localA2Saves } from './storage.js';

type SaveDocument = { saveName: string, gameState: object };

export function autoA2Saves(url: string | undefined, local = localA2Saves()) {
    let client: MongoClient | undefined;
    let offline = false;

    // Stay local after a failure so later loads see the saves we just wrote.
    async function run<T>(mongo: (collection: Collection<SaveDocument>) => Promise<T>,
                          fallback: () => Promise<T>): Promise<T> {
        if (!offline) {
            try {
                if (!url) throw new Error('Missing MONGO_DB_URL');
                // The driver connects on the first operation and shares the pool.
                client ??= new MongoClient(url, { serverSelectionTimeoutMS: 5000, connectTimeoutMS: 5000 });
                return await mongo(client.db('save-games').collection<SaveDocument>('A2D'));
            } catch (error) {
                if (!offline) {
                    offline = true;
                    const reason = url ? (error as NodeJS.ErrnoException)?.code ?? 'connection or operation failed' : 'missing MONGO_DB_URL';
                    console.warn(`MongoDB unavailable (${reason}). Using local A2 saves until restart.`);
                    await client?.close().catch(() => console.warn('Could not close the MongoDB client.'));
                }
            }
        }
        return fallback();
    }

    return {
        save(saveName: string, gameState: object) {
            return run(async collection => {
                await collection.updateOne({ saveName }, { $set: { saveName, gameState } }, { upsert: true });
            }, () => local.save(saveName, gameState));
        },
        load(saveName: string) {
            return run(async collection => {
                const document = await collection.findOne({ saveName });
                return document?.gameState ?? null;
            }, () => local.load(saveName));
        }
    };
}
