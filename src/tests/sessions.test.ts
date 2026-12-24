import { EventEmitter } from 'node:events';
import { WebSocket, WebSocketServer } from 'ws';
import { A2D } from '../scenarios/A2D/game.js';
import { attachSessions } from '../sessions.js';

beforeEach(() => { jest.useFakeTimers(); });
afterEach(() => { jest.useRealTimers(); });

class Client extends EventEmitter {
    readonly OPEN = WebSocket.OPEN;
    readyState = WebSocket.OPEN;
    messages: any[] = [];
    send(data: string) { this.messages.push(JSON.parse(data)); }
    close = jest.fn();
    write(packet: object) { this.emit('message', JSON.stringify(packet)); }
    get token() { return this.messages[0].token; }
    get replay() { return this.messages.at(-1); }
}

function setup() {
    const server = new WebSocketServer({ noServer: true });
    const create = jest.fn((socket: WebSocket) => new A2D(socket, async () => {}, async () => null));
    attachSessions(server, create);
    function connect(token?: string, url = '/') {
        const client = new Client();
        server.emit('connection', client, { url });
        client.write({ type: 'connect', token });
        return client;
    }
    return { server, connect, create };
}

test('disconnect keeps the exact game and restores only the pending prompt', async () => {
    const { server, connect, create } = setup();
    const first = connect();
    const game = create.mock.results[0].value as A2D;
    first.write({ input: 'Enter' });
    await Promise.resolve();
    expect(first.replay.at(-1).command).toBe('optionBox');
    first.write({ type: 'reset' });
    first.emit('close');
    const next = connect(first.token);
    expect(create).toHaveBeenCalledTimes(1);
    expect(next.replay.filter((c: any) => c.sessionID)).toEqual(first.replay);
    next.write({ input: 1 });
    await Promise.resolve();
    const current = connect(first.token);
    expect(current.replay.at(-1).command).toBe('input');
    expect(next.close).toHaveBeenCalledWith(4001);
    const pending = game.on_input;
    next.write({ input: 'quit' });
    next.emit('close');
    expect(game.on_input).toBe(pending);
    game.send([{command: 'print', text: 'still connected'}]);
    expect(current.replay[0].text).toBe('still connected');
    server.close();
});

test('output while detached is replayed once and old prompts do not block it', async () => {
    const { server, connect, create } = setup();
    const first = connect();
    const game = create.mock.results[0].value as A2D;
    first.emit('close');
    const count = first.messages.length;
    first.write({ input: 'Enter' });
    expect(game.getCachedOutput().at(-1).command).toBe('getKey');
    await game.process_input('Enter');
    game.print('waiting');
    const next = connect(first.token);
    expect(next.replay.some((c: any) => c.text === 'waiting')).toBe(false);
    next.emit('close');
    const answer = game.input('name?');
    expect(first.messages).toHaveLength(count);
    const resumed = connect(first.token);
    expect(resumed.replay.filter((c: any) => c.text === 'waiting')).toHaveLength(1);
    expect(resumed.replay.at(-1).prompt).toBe('name?');
    resumed.write({ input: 'test' });
    expect(await answer).toBe('test');
    expect(game.getCachedOutput().some((c: any) => c.sessionID)).toBe(false);
    server.close();
});

test('unknown tokens and different scenarios never attach to another game', () => {
    const { server, connect, create } = setup();
    const first = connect('unknown');
    expect(first.token).not.toBe('unknown');
    const other = connect(first.token, '/a3');
    expect(other.token).not.toBe(first.token);
    expect(connect(first.token).token).toBe(first.token);
    expect(create).toHaveBeenCalledTimes(2);
    server.close();
});
