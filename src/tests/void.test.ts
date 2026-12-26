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
    for (const direction of path) await player.execute({ command: direction, time: 10 });
    expect(player.location?.key).toBe(end.key);
    expect(boss.attackTarget === player).toBe(true);
    expect(boss.hasTimer('attack')).toBeTruthy();
    expect(player.fighting).toBe(true);
});
