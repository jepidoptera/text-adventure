import { brightblue } from '../game/colors.js';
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

test.each(['gerard', 'doo_dad_man'])('%s offers a working detector after victory on either side', async key => {
    const { game, player } = await setup();
    const shop = game.find_character(key)!;
    await player.relocate(shop.location);
    const print = game.print = jest.fn();
    const run = async (command: string) => {
        await player.execute({ command, time: 10 });
        while (player.actionQueue.length) await player.execute(player.actionQueue.shift()!);
    };
    player.items = [];
    await player.giveItem('gold', 265);
    await run('read sign');
    expect(print).not.toHaveBeenCalledWith(expect.stringContaining('portal detector'));
    await run('buy portal detector');
    expect(player.has('portal detector')).toBe(false);
    game.flags.orc_mission = key === 'gerard';
    game.flags.ieadon = true;
    await run('read sign');
    expect(print).toHaveBeenCalledWith(expect.stringMatching(/portal detector[\s\S]*265 gp/));
    await run('buy portal detector');
    expect(player.itemCount('gold')).toBe(0);
    const readings: string[] = [];
    let color: unknown;
    player.color = jest.fn(fg => { color = fg; });
    player.print = jest.fn(line => {
        if (String(line).startsWith('portal detected!')) {
            expect(color).toBe(brightblue);
            readings.push(String(line));
        }
    });
    await player.relocate(game.find_location('18'));
    expect(readings).toEqual([]);
    for (const dir of ['west', 'north', 'south', 'north', 'south', 'north', 'south']) await player.go(dir);
    expect(readings).toEqual([2, 4, 6, 8, 10, 12, 18].map(n => `portal detected! (${n})`));
    await player.look();
    await player.go('south');
    expect(readings).toHaveLength(7);
    expect(player.itemCount('portal detector')).toBe(1);
    await player.drop('portal detector');
    await player.go('west');
    expect(player.location?.name).toBe('Scarecrow Land');
    expect(readings).toHaveLength(7);
});

test('an older victory unlocks the detector and a saved garden lap resumes in place', async () => {
    const { game, player } = await setup(true);
    await player.giveItem('ring_of_ultimate_power');
    await game.removeCharacter('Ieadon');
    await player.go('north');
    await player.go('south');
    const save = jest.spyOn(game, '_save');
    await game.save();
    game._load = jest.fn().mockResolvedValue(JSON.parse(JSON.stringify(save.mock.calls[0][1])));
    await game.load(player.name);
    expect(game.flags.ieadon).toBe(true);
    expect(game.player.location?.key).toBe('403');
    for (const dir of ['north', 'south', 'north', 'south', 'west']) await game.player.go(dir);
    expect(game.player.location?.name).toBe('Scarecrow Land');
});
