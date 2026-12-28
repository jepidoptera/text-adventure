import { attachSessions } from './sessions.js';
import { A3 } from "./scenarios/A3/game.js";
import { saveA3, loadA3 } from "./scenarios/A3/storage.js";
import { A2D } from "./scenarios/A2D/game.js";
import { WebSocketServer } from 'ws';
import http from 'http';
import { execFile } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { MongoClient, Db, Collection } from 'mongodb';
import "dotenv/config.js";

const mongo_url = process.env.MONGO_DB_URL;

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

interface SaveDocument {
    saveName: string;
    gameState: any;
}

class GameSaver {
    private client!: MongoClient;
    private db!: Db;
    private savesCollection!: Collection<SaveDocument>;

    constructor(private mongoUrl: string, private dbName: string) {
        if (mongoUrl === '') {
            throw new Error('MongoDB URL not provided');
        }
        this.connect();
    }

    async connect(): Promise<void> {
        return new Promise((resolve, reject) => {
            MongoClient.connect(this.mongoUrl).then(client => {
                this.client = client;
                this.db = this.client.db(this.dbName);
                this.savesCollection = this.db.collection<SaveDocument>('A2D');
                console.log('mongo connected');
                resolve();
            });
        });
    }

    async saveGame(saveName: string, gameState: object): Promise<void> {
        if (!this.client) {
            await this.connect();
        }

        const saveDocument: SaveDocument = {
            saveName: saveName,
            gameState: gameState
        };

        await this.savesCollection.updateOne(
            { saveName: saveName },
            { $set: saveDocument },
            { upsert: true }
        );

        console.log(`Game saved as '${saveName}'`);
    }

    async loadGame(saveName: string): Promise<object | null> {
        const saveDocument = await this.savesCollection.findOne({ saveName: saveName });

        if (!saveDocument) {
            console.log(`No save found with name '${saveName}'`);
            return null;
        }

        console.log(`Game loaded from save '${saveName}'`);
        return saveDocument.gameState;
    }

    async close(): Promise<void> {
        await this.client.close();
    }
}

// Only A2 uses MongoDB. Starting A3 also works offline.
let gameSaver: GameSaver | undefined;
function createA2(ws: import("ws").WebSocket) {
    gameSaver ??= new GameSaver(mongo_url ?? '', 'save-games');
    return new A2D(ws, gameSaver.saveGame.bind(gameSaver), gameSaver.loadGame.bind(gameSaver));
}

const app = express();
const server = http.createServer(app);
const preferredPort = Number(process.env.PORT || 3000);
const host = process.env.A3_LOCAL ? '127.0.0.1' : undefined;

app.use(express.static(path.join(__dirname, '..', 'public')));

app.get('/', (req, res) => {
    console.log('sending index.html');
    res.sendFile(path.join(__dirname, '..', 'public', 'index.html'));
});

let port = preferredPort;
function retryBusyPort(error: NodeJS.ErrnoException) {
    if (port === 0 || (error.code !== 'EADDRINUSE' && error.code !== 'EACCES')) throw error;
    // After ten nearby ports, let the OS choose an available one.
    const next = port < Math.min(preferredPort + 10, 65535) ? port + 1 : 0;
    console.warn(`Port ${port} is unavailable (${error.code}). Trying ${next || 'an available port'}.`);
    port = next;
    server.listen(port, host);
}

function openBrowser(url: string) {
    if (process.env.A3_NO_BROWSER || process.env.BROWSER === 'none') return;

    const session = process.env.A2_DEV_SESSION;
    const marker = session && path.join(session, 'browser-url');
    try {
        if (marker && existsSync(marker) && readFileSync(marker, 'utf8') === url) return;
    } catch {
        // A missing dev session should never prevent startup.
    }

    const command = process.platform === 'win32' ? 'cmd.exe'
        : process.platform === 'darwin' ? 'open' : 'xdg-open';
    const args = process.platform === 'win32' ? ['/d', '/c', 'start', '""', url] : [url];
    execFile(command, args, { windowsHide: true, windowsVerbatimArguments: true }, error => {
        if (error) {
            console.warn(`Could not open the browser automatically. Open ${url} manually.`);
        } else if (marker) {
            try {
                writeFileSync(marker, url);
            } catch {
                console.warn('Could not save the browser URL for dev restarts.');
            }
        }
    });
}

server.on('error', retryBusyPort);
server.once('listening', () => {
    server.off('error', retryBusyPort);
    const wss = new WebSocketServer({ server });
    attachSessions(wss, (socket, isA3) => isA3 ? new A3(socket, saveA3, loadA3) : createA2(socket));
    const address = server.address();
    if (address && typeof address !== 'string') {
        const url = `http://localhost:${address.port}`;
        console.log(`Server is running on ${url}`);
        openBrowser(url);
    }
});

server.listen(port, host);
