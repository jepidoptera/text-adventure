import { A2D } from '../scenarios/A2D/game.js';

test.each(['hen', 'large_rooster', 'cow'] as const)('%s waits for its own room to clear of living goblins', async key => {
    const game = new A2D({ send() {} } as any, async () => {}, async () => null);
    await game.loadScenario({ locations: {
        0: { name: 'limbo', adjacent: {} },
        1: { name: 'Farm', adjacent: { east: 2 } },
        2: { name: 'Farm', adjacent: { west: 1 } }
    }, flags: {} });
    const animal = game.addCharacter({ key, location: '1' })!;
    const soldier = game.addCharacter({ key: 'goblin_soldier', location: '1' })!;
    const captain = game.addCharacter({ key: 'goblin_captain', location: '1' })!;
    const home = game.find_location('1')!;
    await animal.die(soldier);
    const retry = async () => {
        animal.respawnCountdown = 0;
        await animal.respawn();
    };
    await retry();
    expect(animal.respawnCountdown).toBe(60);
    expect(animal.location?.key).toBe('0');
    await soldier.relocate(game.find_location('2'));
    await retry();
    expect(animal.location?.key).toBe('0');
    expect(home.item(key === 'cow' ? 'side of meat' : 'chicken leg')?.quantity).toBe(1);
    await captain.die(soldier);
    await retry();
    expect(animal.location?.key).toBe('1');
    expect(animal.hp).toBe(animal.max_hp);
    expect(home.characters.filter(c => c.key === key)).toHaveLength(1);
});
