import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { WebSocket } from 'ws';
import { A2D } from '../scenarios/A2D/game.js';

beforeEach(() => { jest.useFakeTimers({ doNotFake: ['setImmediate'] }); });
afterEach(() => { jest.useRealTimers(); });

// Run the browser keyboard handler and its type-ahead buffer against a real setup session.
function setup() {
    const spans: unknown[] = [];
    const element = {
        style: {}, classList: { remove() {} }, addEventListener() {},
        appendChild(span: unknown) { spans.push(span); },
        getElementsByTagName: () => spans
    };
    let keydown!: (event: { key: string, repeat: boolean }) => void;
    const client: any = {
        document: {
            getElementById: () => element,
            createElement: () => ({ dataset: {}, style: {} }),
            addEventListener(_: string, handler: typeof keydown) { keydown = handler; }
        },
        window: element, location: { search: '' }, localStorage: { getItem: () => null },
        URLSearchParams, setInterval: () => 0, clearInterval,
        WebSocket: class {
            static OPEN = 1;
            readyState = 1;
            send(data: string) { void game.process_input(String(JSON.parse(data).input)); }
        }
    };
    runInNewContext(readFileSync('public/qbengine.js', 'utf8'), client);
    const load = jest.fn().mockResolvedValue(null);
    const game = new A2D({
        send(data: string) { void client.processResponse(JSON.parse(data)); }
    } as WebSocket, async () => {}, load);
    void game.start();
    return {
        load,
        prompt: () => game.getCachedOutput().at(-1),
        press: (...keys: string[]) => {
            for (const key of keys) keydown({ key: key.replace(/^repeat:/, ''), repeat: key.startsWith('repeat:') });
            return new Promise<void>(resolve => setImmediate(resolve));
        }
    };
}

test.each([0, 1])('setup option %i supports Escape and fresh erase keys only', async selection => {
    const { press, prompt, load } = setup();
    await press('Enter', ...(selection === 0 ? ['ArrowUp'] : []), 'Enter', 'A', 'Escape');
    const menu = { title: 'Adventure 2 Setup', default_option: selection };
    expect(prompt()).toMatchObject(menu);
    for (const key of ['Backspace', 'Delete']) {
        await press('Enter', 'A', 'B', key, 'repeat:' + key, 'repeat:' + key);
        expect(prompt()).toMatchObject({ command: 'input', cancellable: true });
        await press(key);
        expect(prompt()).toMatchObject(menu);
    }
    expect(load).not.toHaveBeenCalled();
});

test('a missing save retries the name prompt and allows switching to a new character', async () => {
    const { press, prompt, load } = setup();
    await press('Enter', 'Enter', 'X', 'Enter');
    expect(load).toHaveBeenCalledWith('X');
    expect(prompt().prompt).toContain('to load');
    await press('Escape', 'ArrowUp', 'Enter', 'Y', 'Enter');
    expect(prompt().options).toContain('Fighter');
});
