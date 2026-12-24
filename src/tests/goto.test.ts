import { A2D } from '../scenarios/A2D/game.js';
import { Player } from '../scenarios/A2D/player.js';

beforeEach(() => { jest.useFakeTimers(); });
afterEach(() => { jest.restoreAllMocks(); jest.useRealTimers(); });

async function setup() {
    const game = new A2D({ send() {} } as any, async () => {}, async () => null);
    await game.loadScenario({ locations: {
        1: { name: 'Camp', adjacent: { north: 2, west: 4 } },
        2: { name: 'Trail', adjacent: { south: 1, east: 3 } },
        3: { name: 'Town', adjacent: { west: 2 } },
        4: { name: 'Hut', adjacent: { east: 1 } }
    }, flags: {} });
    const player = game.player = new Player('tester', 'spellcaster', game);
    await player.relocate(game.find_location('camp'));
    const run = async (command: string) => {
        player.action({ command });
        await player.execute(player.actionQueue.shift()!);
    };
    return { game, player, run };
}

test('goto plans without firing exit hooks, Enter and go each pay for one move', async () => {
    const { player, run } = await setup();
    const check = jest.spyOn(player, 'can_go');
    await run('goto town');
    expect(check).not.toHaveBeenCalled();
    expect(player.flags.path).toEqual(['north', 'east']);
    const before = player.time;
    await run('');
    expect(player.location?.name).toBe('Trail');
    expect(player.flags.path).toEqual(['east']);
    await run('go');
    expect(player.location?.name).toBe('Town');
    expect(player.time).toBe(before - 20);
    expect(player.flags.path).toEqual([]);
    await run('');
    expect(check).toHaveBeenCalledTimes(2);
});

test('an ambush clears the journey before the next combat input and after combat', async () => {
    const { game, player, run } = await setup();
    const bandit = game.addCharacter({ key: 'bandit', location: '2' })!;
    await run('goto town');
    await run('go');
    expect(player.fighting).toBe(true);
    expect(player.flags.path).toEqual([]);
    await run('');
    expect(player.location?.name).toBe('Trail');
    await player.fight(null);
    await bandit.fight(null);
    await run('');
    expect(player.location?.name).toBe('Trail');
});

test('a detour, blocked exit or unknown destination discards stale directions', async () => {
    const { player, run } = await setup();
    await run('goto town');
    await run('goto nowhere');
    expect(player.flags.path).toEqual([]);
    await run('goto town');
    jest.spyOn(player, 'can_go').mockResolvedValueOnce(false);
    await run('');
    expect(player.flags.path).toEqual([]);
    await run('goto town');
    await run('w');
    expect(player.location?.name).toBe('Hut');
    expect(player.flags.path).toEqual([]);
});
