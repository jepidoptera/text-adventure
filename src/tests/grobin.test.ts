import { A2D } from '../scenarios/A2D/game.js';
import { Player } from '../scenarios/A2D/player.js';

afterEach(() => { jest.useRealTimers(); });

async function reportToBlobin() {
    jest.useFakeTimers();
    const game = new A2D({ send() {} } as any, async () => {}, async () => null);
    await game.loadScenario({ locations: {
        1: { name: 'Orcish Stronghold', adjacent: {} },
        2: { name: 'The Void', adjacent: {} },
        3: { name: 'limbo', adjacent: {} }
    }, flags: { biadon: true, orc_mission: true } });
    const player = game.player = new Player('tester', 'spellcaster', game);
    await player.relocate(game.find_location('1'));
    const blobin = game.addCharacter({ key: 'blobin', location: '1' })!;
    blobin.pause = jest.fn();
    blobin.print = jest.fn();
    const ieadon = game.addCharacter({ key: 'ieadon', location: '2' })!;
    return { game, player, blobin, ieadon };
}

test('Blobin does not announce victory while Arach is alive', async () => {
    const { game, player, blobin } = await reportToBlobin();
    game.addCharacter({ key: 'colonel_arach', location: '2' });
    await blobin.talk(player);
    expect(blobin.print).toHaveBeenLastCalledWith('NOW GET BACK TO BATTLE!');
});

test('Blobin waits for the sword before summoning the ambush', async () => {
    const { player, blobin } = await reportToBlobin();
    await blobin.talk(player);
    expect(blobin.print).toHaveBeenCalledWith("Where is the sword? Bring it to me or you'll have no reward.");
    expect(blobin.flags.ambushStarted).toBeFalsy();
});

test.each(['y', 'n'])('sword handoff %s leads to four attackers and then Ieadon', async answer => {
    const { game, player, blobin, ieadon } = await reportToBlobin();
    const ally = game.addCharacter({ key: 'gryphon', location: '1' })!;
    await player.giveItem('mighty_excalabor');
    if (answer === 'y') await player.equip('mighty excalabor', 'right hand');
    blobin.getKey = jest.fn().mockResolvedValue(answer);
    await blobin.talk(player);
    expect(game.flags.orc_mission_complete).toBe(true);
    expect(blobin.print).toHaveBeenCalledWith('Give Blobin the mighty excalabor?');
    expect(player.has('mighty excalabor')).toBe(answer === 'n');
    expect(blobin.has('mighty excalabor')).toBe(answer === 'y');
    if (answer === 'n') expect(blobin.print).toHaveBeenCalledWith(expect.stringContaining('traitor'));
    const guards = game.characters.filter(c => c.attackTarget === player);
    expect(guards.length).toBe(4);
    expect(ally.attackTarget).toBeNull();
    for (const guard of guards) {
        expect(ieadon.location?.name).toBe('The Void');
        await guard.die(player);
    }
    expect(ieadon.location?.name).toBe('Orcish Stronghold');
    expect(ieadon.attackTarget === player).toBe(true);
    expect(player.disabledCommands.save).toBeTruthy();
    await ieadon.die(player);
    expect(game.flags.ieadon).toBe(true);
    expect(player.itemCount('ring of ultimate power')).toBe(1);
    expect(player.location?.has('ring of ultimate power')).toBe(false);
    expect(player.disabledCommands.save).toBeUndefined();
});

async function setup(pass = false) {
    jest.useFakeTimers();
    const game = new A2D({ send() {} } as any, async () => {}, async () => null);
    await game.loadScenario({ locations: {
        1: { name: 'Grobin Gates', adjacent: { east: 2 } },
        2: { name: 'Grobin Square', adjacent: { west: 1, north: 3, east: 4, south: 5 } },
        3: { name: 'Grogren Street', adjacent: { south: 2 } },
        4: { name: 'Main Street', adjacent: { west: 2 } },
        5: { name: 'Blobin Street', adjacent: { north: 2 } }
    }, flags: {} });
    const player = game.player = new Player('tester', 'spellcaster', game);
    player.flags.orc_pass = pass;
    if (pass) player.flags.enemy_of_orcs = false;
    await player.relocate(game.find_location('1'));
    const angels = [1, 2].map(() => game.addCharacter({ key: 'dark_angel', location: '2' })!);
    await player.go('east');
    return { player, angels };
}

test('both angels must fall before an unlicensed player can enter town', async () => {
    const { player, angels } = await setup();
    for (const angel of angels) {
        for (const direction of ['north', 'east', 'south']) {
            await player.go(direction);
            expect(player.location?.name).toBe('Grobin Square');
        }
        await angel.die();
    }
    await player.go('east');
    expect(player.location?.name).toBe('Main Street');
});

test('route steps cannot bypass the angels and retreat remains possible', async () => {
    const { player } = await setup();
    player.flags.path = ['north'];
    await player.go('');
    expect(player.flags.path).toEqual([]);
    expect(player.location?.name).toBe('Grobin Square');
    await player.go('west');
    expect(player.location?.name).toBe('Grobin Gates');
});

test('a valid pass allows peaceful travel, revocation restores the guard', async () => {
    const { player, angels } = await setup(true);
    for (const angel of angels) expect(angel.attackTarget).toBeNull();
    for (const direction of ['north', 'east', 'south']) expect(await player.can_go(direction)).toBe(true);
    player.flags.orc_pass = false;
    player.flags.path = ['south'];
    await player.go('');
    expect(player.location?.name).toBe('Grobin Square');
    expect(player.flags.path).toEqual([]);
});

test('accepting the escort grants passage even after an earlier fight with both guards', async () => {
    const { player, angels } = await setup();
    await player.go('west');
    const game = player.game;
    const soldier = game.addCharacter({ key: 'orcish_soldier', location: '1' })!;
    const citizen = game.addCharacter({ key: 'orcish_citizen', location: '4' })!;
    citizen.addEnemy(player);
    soldier.addEnemy(player);
    player.flags.enemy_of_orcs = true;
    await soldier.fight(player);
    expect(soldier.attackTarget === player).toBe(true);
    const envoy = game.addCharacter({ key: 'orc_emissary', location: '1' })!;
    envoy.pause = jest.fn();
    envoy.getKey = jest.fn().mockResolvedValue('y');
    envoy.go = jest.fn();
    envoy.flags.path = ['east'];
    await envoy.talk(player);
    expect(player.flags.orc_pass).toBe(true);
    expect(player.flags.enemy_of_orcs).toBe(false);
    expect(soldier.attackTarget).toBeNull();
    expect(soldier.hasEnemy(player)).toBe(false);
    expect(citizen.hasEnemy(player)).toBe(false);
    expect(player.hasEnemy(soldier)).toBe(false);
    await player.go('east');
    for (const angel of angels) expect(angel.attackTarget === player).toBe(false);
    expect(player.fighting).toBe(false);
    await player.go('east');
    expect(player.location?.name).toBe('Main Street');
    await player.fight(citizen);
    expect(player.flags.enemy_of_orcs).toBe(true);
});
