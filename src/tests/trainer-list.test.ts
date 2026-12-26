import { A2D } from '../scenarios/A2D/game.js';
import { scenario } from '../scenarios/A2D/map.js';
import { Player } from '../scenarios/A2D/player.js';

test('list reads the local sign in each training room and Eldfarl’s office', async () => {
    jest.useFakeTimers();
    jest.spyOn(console, 'log').mockImplementation(() => {});
    try {
        const game = new A2D({ send() {} } as any, async () => {}, async () => null);
        await game.loadScenario(structuredClone(scenario));
        const player = game.player = new Player('Tester', 'spellcaster', game);
        const print = game.print = jest.fn();
        for (const key of ['24', '78', '109', '311', '316']) {
            const room = game.find_location(key)!;
            await player.relocate(room);
            for (const command of ['read sign', 'list']) {
                print.mockClear();
                await player.execute({ command, time: 0 });
                expect(print.mock.calls).toEqual([[room.landmarks.find(l => l.key === 'sign')!.text]]);
            }
        }
        expect(game.find_location('Pet Store')!.actions.has('list')).toBe(false);
    } finally {
        jest.restoreAllMocks();
        jest.useRealTimers();
    }
});
