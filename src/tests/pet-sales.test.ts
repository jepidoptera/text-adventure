import { A2D } from '../scenarios/A2D/game.js';
import { Player } from '../scenarios/A2D/player.js';

beforeEach(() => {
    jest.useFakeTimers();
    jest.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => { jest.restoreAllMocks(); jest.useRealTimers(); });

async function setup() {
    const game = new A2D({ send() {} } as any, async () => {}, async () => null);
    await game.loadScenario({ locations: {
        1: { name: 'Pet Store', adjacent: {}, characters: [{ name: 'orkin_the_animal_trainer' }] },
        2: { name: "Prokon's Pet Store", adjacent: {} },
        3: { name: 'Street', adjacent: {} }
    }, flags: {} });
    const player = game.player = new Player('Tester', 'spellcaster', game);
    player.items = [];
    await player.relocate(game.find_location('1'));
    return { game, player };
}

test.each(['1', '2'])('shop %s buys a named pet once and the sale survives reload', async shop => {
    const { game, player } = await setup();
    await player.giveItem('gold', 350);
    player.input = jest.fn().mockResolvedValue('Blue Moon');
    player.getKey = jest.fn().mockResolvedValue('y');
    await player.execute({ command: 'buy vicious wolf', time: 10 });
    const wolf = player.pets[0];
    expect(wolf.name).toBe('Blue Moon');
    await player.relocate(game.find_location('3'));
    const sell = () => player.execute({ command: 'sell blue moon', time: 10 });
    await sell();
    expect(player.pets).toHaveLength(1);
    await player.relocate(game.find_location(shop));
    await player.execute({ command: 'sell vicious wolf', time: 10 });
    expect(player.itemCount('gold')).toBe(0);
    await sell();
    await sell();
    expect(player.itemCount('gold')).toBe(175);
    expect(player.pets).toHaveLength(0);
    expect(wolf.location).toBeNull();
    expect(game.characters.includes(wolf)).toBe(false);
    const save = jest.spyOn(game, '_save');
    await game.save();
    game._load = jest.fn().mockResolvedValue(JSON.parse(JSON.stringify(save.mock.calls[0][1])));
    await game.load(player.name);
    expect(game.player.pets).toHaveLength(0);
    expect(game.player.itemCount('gold')).toBe(175);
    expect(game.find_character('Blue Moon')).toBeNull();
});

test('the town dog must be fed once before it can be sold', async () => {
    const { game, player } = await setup();
    const dog = game.addCharacter({ key: 'dog', location: '1' })!;
    dog.getKey = jest.fn().mockResolvedValueOnce('n').mockResolvedValue('y');
    await player.giveItem('chicken_leg', 2);
    const adopt = () => player.execute({ command: 'get dog', time: 10 });
    await adopt();
    expect(player.pets).toHaveLength(0);
    await adopt();
    await adopt();
    expect(player.pets).toHaveLength(1);
    expect(player.itemCount('chicken leg')).toBe(1);
    await player.execute({ command: 'sell dog', time: 10 });
    expect(player.itemCount('gold')).toBe(25);
    expect(player.pets).toHaveLength(0);
});

test('selling one pet clears combat targets and leaves the other companion alone', async () => {
    const { game, player } = await setup();
    const first = game.addCharacter({ key: 'attack dog', name: 'Flint', location: '1' })!;
    const second = game.addCharacter({ key: 'attack dog', name: 'Ash', location: '1' })!;
    const enemy = game.addCharacter({ key: 'wolf', location: '1' })!;
    await player.addPet(first);
    await player.addPet(second);
    first.pacifist = false;
    await enemy.fight(first);
    expect(enemy.attackTarget === first).toBe(true);
    await player.execute({ command: 'sell flint', time: 10 });
    expect(enemy.attackTarget).toBeNull();
    expect(first.attackTarget).toBeNull();
    expect(player.itemCount('gold')).toBe(75);
    expect(player.pets).toHaveLength(1);
    expect(player.pets[0] === second).toBe(true);
    await player.relocate(game.find_location('3'));
    expect(second.location?.key).toBe('3');
    expect(first.location).toBeNull();
});
