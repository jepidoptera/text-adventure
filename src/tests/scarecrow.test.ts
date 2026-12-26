import { A2D } from '../scenarios/A2D/game.js';
import { scenario } from '../scenarios/A2D/map.js';
import { Player } from '../scenarios/A2D/player.js';

beforeEach(() => {
    jest.useFakeTimers();
    jest.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => { jest.restoreAllMocks(); jest.useRealTimers(); });

async function setup(legacy = false) {
    const game = new A2D({ send() {} } as any, async () => {}, async () => null);
    const map = structuredClone(scenario);
    if (legacy) {
        for (let i = 402; i <= 408; i++) Reflect.deleteProperty(map.locations, i);
        map.locations[17].adjacent.north = 16;
    }
    await game.loadScenario(map);
    const player = game.player = new Player('Tester', 'spellcaster', game);
    await player.relocate(game.find_location('17'));
    return { game, player };
}

test.each([false, true])('the hidden garden route works from the start, legacy map %s', async legacy => {
    const { game, player } = await setup(legacy);
    await player.goto('scarecrow land');
    expect(player.flags.path).toEqual([]);
    await player.go('north');
    await player.go('south');
    await player.go('east');
    await player.go('west');
    expect(player.location?.key).toBe('17');
    const visited = new Set([player.location?.key]);
    for (let i = 1; i <= 3; i++) {
        await player.go('north');
        visited.add(player.location?.key);
        expect(player.location?.adjacent.get('east')?.key).toBe('15');
        expect(player.location?.adjacent.has('west')).toBe(false);
        await player.go('south');
        visited.add(player.location?.key);
        expect(player.location?.adjacent.get('east')?.key).toBe('18');
        expect(player.location?.landmarks[0].key).toBe('scarecrow');
        expect(player.location?.adjacent.has('west')).toBe(i === 3);
    }
    expect(visited.size).toBe(7);
    await player.go('west');
    expect(player.location?.name).toBe('Scarecrow Land');
    expect(game.find_all_locations('Scarecrow Land')).toHaveLength(1);
    await player.go('east');
    await player.goto('scarecrow land');
    expect(player.location?.key).toBe('17');
    expect(player.flags.path).toEqual(['north', 'south', 'north', 'south', 'north', 'south', 'west']);
});
