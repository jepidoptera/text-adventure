import { A2D } from '../scenarios/A2D/game.js';
import { Player } from '../scenarios/A2D/player.js';
import { clearEmissaryRoute } from '../scenarios/A2D/characters.js';

test.each([false, true])('gogglebird fire respects player presence (%s) without changing damage', async present => {
    const game = new A2D({ send() {} } as any, async () => {}, async () => null);
    await game.loadScenario({ locations: { 1: { name: 'Path of Nod', adjacent: {} } }, flags: {} });
    const bird = game.addCharacter({ key: 'gogglebird', location: '1' })!;
    const target = game.addCharacter({ key: 'ogre', location: '1' })!;
    if (present) bird.location!.addCharacter(game.player = new Player('tester', 'spellcaster', game));
    bird.attackTarget = target;
    bird.attack = jest.fn();
    bird.pause = jest.fn();
    const print = bird.print = jest.fn();
    const hurt = target.hurt = jest.fn();
    target.modify_incoming_damage = () => 7;
    const random = jest.spyOn(Math, 'random').mockReturnValue(0.2);
    try {
        await bird.execute({ command: 'attack', time: 10 });
        expect(hurt).toHaveBeenCalledWith({ fire: 7 }, bird);
        if (present) expect(print).toHaveBeenLastCalledWith(expect.stringContaining('blue fire'));
        else expect(print).not.toHaveBeenCalled();
    } finally {
        random.mockRestore();
    }
});

const enemies = ['giant scorpion', 'mutant hedgehog', 'ogre', 'bandit', 'gogglebird'] as const;

async function junction() {
    const game = new A2D({ send() {} } as any, async () => {}, async () => null);
    await game.loadScenario({ locations: {
        196: { name: 'Path of Nod', adjacent: { south: 197 } },
        197: { name: 'Path of Nod', adjacent: { north: 196, south: 198, east: 318 } },
        198: { name: 'Path of Nod', adjacent: { north: 197 } },
        318: { name: 'Orcish Stronghold', adjacent: { west: 197 } },
        2: { name: 'limbo', adjacent: {} },
    }, flags: {} });
    return game;
}

test.each(enemies)('%s stays north after the summons, including on replacement', async key => {
    const game = await junction();
    const enemy = game.addCharacter({ key, location: '198' })!;
    expect(await enemy.can_go('north')).toBe(true);
    game.flags.biadon = true;
    await clearEmissaryRoute(game);
    expect(enemy.location?.key).toEqual('196');
    await enemy.execute({ command: 'go south', time: 10 });
    expect(enemy.location?.key).toEqual('196');
    await enemy.die();
    await enemy.respawn();
    expect(game.characters.map(c => c.location?.key)).toEqual(['196']);
});

test('the emissary opens dialogue once, then escorts without repeating the offer', async () => {
    const game = await junction();
    const player = game.player = new Player('tester', 'spellcaster', game);
    player.flags.path = ['south'];
    const emissary = game.addCharacter({ key: 'orc_emissary', location: '197' })!;
    const bird = game.addCharacter({ key: 'gogglebird', location: '197' })!;
    game.flags.biadon = true;
    await clearEmissaryRoute(game);
    expect(bird.location?.key).toBe('196');
    const keys = emissary.getKey = jest.fn().mockResolvedValue('y');
    emissary.pause = jest.fn();
    await emissary.encounter(bird);
    expect(keys).not.toHaveBeenCalled();
    await player.relocate(emissary.location);
    expect(player.flags.path).toEqual([]);
    expect(emissary.location?.name).toBe('Orcish Stronghold');
    await player.relocate(emissary.location);
    expect(emissary.flags.lead_player).toBeUndefined();
    await emissary.encounter(player);
    expect(keys).toHaveBeenCalledTimes(2);
});

test.each(enemies)('%s leaves exactly one replacement on the Path of Nod', async key => {
    const game = new A2D({ send() {} } as any, async () => {}, async () => null);
    await game.loadScenario({ locations: {
        1: { name: 'Path of Nod', adjacent: {} },
        2: { name: 'limbo', adjacent: {} },
    }, flags: {} });
    const enemy = game.addCharacter({ key, location: '1' })!;
    await enemy.die();
    expect(enemy.location?.name).toBe('limbo');
    await enemy.respawn();
    expect(game.characters.length).toBe(1);
    expect(game.characters[0] === enemy).toBe(false);
    expect(game.characters[0].location?.name).toBe('Path of Nod');
    expect(enemies).toContain(game.characters[0].key);
});
