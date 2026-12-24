import { attachSessions } from '../src/sessions.js';
// Run from the project root with node --loader ts-node/esm saves/play.mjs
import { A2D } from '../src/scenarios/A2D/game.js';
import { existsSync, readFileSync, writeFileSync, renameSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { WebSocketServer } from 'ws';

// Keep the original treetop checkpoint intact for recovery.
const file = name => new URL('./slot-' + Buffer.from(name.toLowerCase()).toString('hex') + '.json', import.meta.url);
function save(name, state) {
    const target = file(name);
    const temp = new URL(target.href + '.tmp');
    writeFileSync(temp, JSON.stringify(state), { flush: true });
    renameSync(temp, target);
}
async function load(name) {
    let target = file(name);
    if (!existsSync(target) && name.toLowerCase() === 'wren') {
        target = new URL('./wren.json', import.meta.url);
    }
    return existsSync(target) ? JSON.parse(readFileSync(target, 'utf8')) : null;
}

const app = express();
app.use(express.static(fileURLToPath(new URL('../public/', import.meta.url))));
const port = Number(process.env.PORT || 3219);
const server = app.listen(port, '127.0.0.1', () => console.log('Play at http://127.0.0.1:' + port));
const sockets = new WebSocketServer({ server, verifyClient: ({origin}) => origin === 'http://127.0.0.1:' + port });
attachSessions(sockets, socket => new A2D(socket, save, load));
