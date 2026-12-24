import { randomUUID } from 'node:crypto';
import type { WebSocket, WebSocketServer } from 'ws';
import type { GameState } from './game/game.js';

type Session = { game: GameState; socket?: WebSocket };

// The browser holds the resume token. A connection is only a temporary
// attachment to the game, including while waiting for an answer or in combat.
export function attachSessions(server: WebSocketServer, create: (socket: WebSocket, isA3: boolean) => GameState) {
    const a2 = new Map<string, Session>();
    const a3 = new Map<string, Session>();
    server.on('connection', (socket, request) => {
        const isA3 = new URL(request.url ?? '/', 'http://localhost').pathname === '/a3';
        const sessions = isA3 ? a3 : a2;
        let session: Session | undefined;
        socket.on('error', () => socket.terminate());
        socket.on('message', raw => {
            let msg;
            try { msg = JSON.parse(raw.toString()); } catch { return; }
            if (!session && msg?.type === 'connect') {
                const existing = sessions.get(msg.token);
                const token = existing ? msg.token : randomUUID();
                session = existing ?? { game: create(socket, isA3) };
                const previous = session.socket;
                session.socket = socket;
                sessions.set(token, session);
                socket.send(JSON.stringify({ type: 'token', token }));
                if (existing) session.game.reconnect(socket);
                else void session.game.start();
                // Don't let a superseded tab steal the session back on close.
                previous?.close(4001);
                return;
            }
            if (!session || session.socket !== socket) return;
            if (msg?.type === 'keepalive') {
                socket.send(JSON.stringify({ type: 'keepalive' }));
            } else if (!msg?.type && (typeof msg?.input === 'string' || Number.isInteger(msg?.input))) {
                void session.game.process_input(String(msg.input));
            }
        });
        socket.on('close', () => {
            if (session?.socket !== socket) return;
            session.socket = undefined;
            session.game.disconnect(socket);
        });
    });
    server.on('close', () => {
        for (const sessions of [a2, a3]) {
            for (const { game } of sessions.values()) game.shutdown();
            sessions.clear();
        }
    });
}
