import { assistant } from '../scenarios/A2D/assistant.js';
import { A2D } from '../scenarios/A2D/game.js';
import { scenario } from '../scenarios/A2D/map.js';
import { Player } from '../scenarios/A2D/player.js';

beforeEach(() => {
    jest.useFakeTimers();
    jest.spyOn(console, 'log').mockImplementation(() => {});
    let seed = 42;
    jest.spyOn(Math, 'random').mockImplementation(() => (seed = seed * 16807 % 2147483647) / 2147483647);
});

afterEach(() => { jest.restoreAllMocks(); jest.useRealTimers(); });

async function setup() {
    const game = new A2D({ send() {} } as any, async () => {}, async () => null);
    game.pause = jest.fn();
    await game.loadScenario(structuredClone(scenario));
    const player = game.player = new Player('observer', 'spellcaster', game);
    const boss = game.find_character('Ieadon')!;
    const tree = game.find_location('The Top of the Tree')!;
    return { game, player, boss, tree };
}

test('jump void requires both the treehouse platform and a carried glider', async () => {
    const { game, player, boss, tree } = await setup();
    await player.relocate(tree);
    await player.execute({ command: 'jump void', time: 10 });
    expect(player.location?.key).toBe(tree.key);
    await player.giveItem('hang_glider');
    await player.relocate(boss.location);
    await player.execute({ command: 'jump void', time: 10 });
    expect(game.find_location('the end')).toBeNull();
    expect(boss.fighting).toBe(false);
});

test.each(['jump void', 'cheat void'])('%s keeps the original Ieadon and starts combat at the end', async command => {
    const { game, player, boss, tree } = await setup();
    await boss.relocate(game.find_location('the void'));
    await player.relocate(tree);
    await player.giveItem('hang_glider');
    if (command === 'cheat void') await player.execute({ command: 'cheatmode xfish9', time: 0 });
    await player.execute({ command, time: 10 });
    const end = game.find_location('the end')!;
    expect(player.location?.name).toBe('The Void');
    expect(player.has('hang glider')).toBe(true);
    expect(game.find_all_locations(['the void', 'the end'])).toHaveLength(38);
    expect(game.find_character('Ieadon') === boss).toBe(true);
    expect(boss.location?.key).toBe(end.key);
    expect(boss.fighting).toBe(false);
    const path = player.findPath(end);
    expect(path.length).toBeGreaterThan(0);
    // Test the destination encounter independently of interception rolls en route.
    jest.spyOn(player, 'evasion', 'get').mockReturnValue(Infinity);
    for (const direction of path) {
        await player.execute({ command: direction, time: 10 });
        player.time = 0;
        await player.finishDodge();
    }
    expect(player.location?.key).toBe(end.key);
    expect(boss.attackTarget === player).toBe(true);
    expect(boss.hasTimer('attack')).toBeTruthy();
    expect(player.fighting).toBe(true);
});

test.each(['enter portal', 'use portal'])('Void prevents saves until %s after a pet wins', async command => {
    const { game, player, boss, tree } = await setup();
    await player.relocate(tree);
    await player.giveItem('hang_glider');
    const save = jest.spyOn(game, '_save');
    await player.execute({ command: 'jump void', time: 10 });
    await player.saveGame();
    await game.save();
    const end = game.find_location('the end')!;
    await player.relocate(end);
    expect(end.actions.has(command)).toBe(false);
    await player.saveGame();
    const pet = game.addCharacter({ key: 'wolf', location: end })!;
    await player.addPet(pet);
    await boss.die(pet);
    expect(game.flags.ieadon).toBe(true);
    const ring = 'ring of ultimate power';
    expect(end.has(ring)).toBe(false);
    expect(end.has('glory blade')).toBe(true);
    expect(player.itemCount(ring)).toBe(1);
    expect(player.abilities.powermaxout).toBeGreaterThanOrEqual(7);
    await player.saveGame();
    expect(save).not.toHaveBeenCalled();
    expect(end.landmarks.map(l => l.description)).toContain('A Glowing Portal');
    const print = game.print = jest.fn();
    player.flags.assistant = true;
    assistant(player);
    expect(print).toHaveBeenCalledWith("Assistant -- type 'enter portal' to go back to town.");
    for (const inspect of ['look portal', 'examine portal']) {
        print.mockClear();
        await player.execute({ command: inspect, time: 10 });
        expect(print).toHaveBeenCalledWith("Through the portal's swirling center you can see a dim view of the center of Ierdale.");
        expect(print).toHaveBeenCalledWith("Type 'use portal' or 'enter portal' to go back.");
        expect(player.location?.key).toBe(end.key);
    }
    await player.drop(ring);
    expect(end.has(ring)).toBe(true);
    await player.execute({ command, time: 10 });
    expect(print).toHaveBeenCalledWith("You bump into the portal like a brick wall. It won't let you through! Are you forgetting something?");
    expect(player.location?.key).toBe(end.key);
    await player.get(ring);
    if (command === 'use portal') {
        await player.equip(ring, 'ring');
        expect(player.hasEquipped(ring)).toBe(true);
    }
    await player.execute({ command, time: 10 });
    expect(player.location?.name).toBe('Center of Town');
    expect(player.has(ring)).toBe(true);
    expect(player.location?.actions.has(command)).toBe(false);
    expect(pet.location?.key).toBe(player.location?.key);
    await player.saveGame();
    expect(save).toHaveBeenCalledTimes(1);
});

test('repeat climbs skip the challenge and the second prompt', async () => {
    const { game, player, tree } = await setup();
    const base = game.find_location('64');
    game.getKey = jest.fn().mockResolvedValue('y');
    player.base_stats.strength = 50;
    await player.relocate(base);
    await player.execute({ command: 'climb tree', time: 10 });
    expect(game.flags.turlin).toBe(true);
    expect(player.location?.key).toBe(tree.key);
    await player.relocate(base);
    player.base_stats.strength = 1;
    await player.execute({ command: 'climb tree', time: 10 });
    expect(player.location?.key).toBe(tree.key);
    expect(game.getKey).toHaveBeenCalledTimes(1);
});

test.each(['gerard', 'doo_dad_man'])('%s sells a usable glider for the posted 350 GP', async key => {
    const { game, player, tree } = await setup();
    const seller = game.find_character(key)!;
    const print = game.print = jest.fn();
    await player.relocate(seller.location);
    const sign = seller.location!.landmarks.find(l => l.name === 'sign')!;
    const buy = () => player.execute({ command: 'buy hang glider', time: 10 });
    player.removeItem('gold', player.itemCount('gold'));
    await player.giveItem('gold', 350);
    game.flags.ziatos = true;
    // Old saves can include both a stale price and a physical glider.
    if (key === 'doo_dad_man') await seller.giveItem('hang_glider');
    else sign.text = '| hang glider - 50 gp         |\n' + sign.text;
    for (const [mission, victory, orcs] of [['', false, false], ['finished', false, false], ['finished', true, true]] as const) {
        game.flags.ierdale_mission = mission;
        game.flags.ierdale_victory = victory;
        game.flags.orc_mission = orcs;
        print.mockClear();
        await player.execute({ command: 'read sign', time: 10 });
        expect(print).not.toHaveBeenCalledWith(expect.stringContaining('hang glider'));
        await buy();
        expect(player.has('hang glider')).toBe(false);
        expect(player.itemCount('gold')).toBe(350);
    }
    game.flags.orc_mission = false;
    print.mockClear();
    await player.execute({ command: 'read sign', time: 10 });
    expect(print).toHaveBeenCalledWith(expect.stringMatching(/hang glider +- 350 gp/));
    expect(print.mock.calls.flat().join(' ').match(/hang glider/g)).toHaveLength(1);
    player.removeItem('gold', 1);
    await buy();
    expect(player.has('hang glider')).toBe(false);
    expect(player.itemCount('gold')).toBe(349);
    await player.giveItem('gold', 1);
    await buy();
    expect(player.itemCount('gold')).toBe(0);
    expect(player.itemCount('hang glider')).toBe(1);
    await player.relocate(tree);
    await player.execute({ command: 'jump void', time: 10 });
    expect(player.location?.name).toBe('The Void');
});
