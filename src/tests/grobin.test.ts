import { A2D } from '../scenarios/A2D/game.js';
import { Player } from '../scenarios/A2D/player.js';

afterEach(() => { jest.restoreAllMocks(); jest.useRealTimers(); });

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
    return { game, player, angels };
}

test('pursuers can deal normal attack damage between consecutive movement prompts', async () => {
    const { game, player, angels } = await setup();
    const gates = game.find_location('1')!;
    const street = game.find_location('3')!;
    gates.adjacent.set('north', street);
    street.adjacent.set('south', gates);
    player.base_stats.max_hp = player.hp = 1000;
    player.time = 0;
    // Reproducible eight-tick steps and ordinary combat rolls.
    jest.spyOn(Math, 'random').mockReturnValue(0.6);
    const stop = new Error('next movement prompt');
    const visits: string[] = [];
    player.input = async () => {
        visits.push(player.location!.name);
        if (visits.length === 1) return 'west';
        if (visits.length === 2) return 'north';
        throw stop;
    };
    const damage = jest.spyOn(player, 'hurt');
    await expect(game.main()).rejects.toBe(stop);
    expect(visits).toEqual(['Grobin Square', 'Grobin Gates', 'Grogren Street']);
    expect(damage.mock.calls.some(([amount, attacker]) =>
        angels.includes(attacker) && (amount.sharp || amount.magic || 0) > 0)).toBe(true);
    expect(player.hp).toBeLessThan(1000);
});

test.each([false, true])('turning back in a dead end after a center action: %s', async acted => {
    const { player, angels } = await setup();
    await player.go('west');
    for (const angel of angels) await angel.turn();
    expect(player.roomPosition).toBe('east');
    expect(angels.map(a => a.roomPosition)).toEqual(['east', 'east']);
    if (acted) await player.execute({ command: 'look', time: 0 });
    const attack = jest.spyOn(angels[0], 'attack');
    jest.spyOn(player, 'evasion', 'get').mockReturnValue(0);
    await player.go('east');
    expect(attack).toHaveBeenCalledTimes(1);
    expect(player.location?.name).toBe('Grobin Gates');
});

test('dodging the angels opens the street and both angels pursue', async () => {
    const { player, angels } = await setup();
    for (const direction of ['north', 'east', 'south']) expect(await player.can_go(direction)).toBe(true);
    jest.spyOn(player, 'evasion', 'get').mockReturnValue(Infinity);
    await player.execute({ command: 'east', time: 10 });
    expect(player.pendingDodge?.direction).toBe('east');
    for (const angel of angels) expect(angel.actionQueue).toHaveLength(0);
    player.time = 0;
    await player.finishDodge();
    expect(player.location?.name).toBe('Main Street');
    for (const angel of angels) {
        expect(angel.actionQueue[0]?.command).toBe('go east');
        await angel.turn();
        expect(angel.location === player.location).toBe(true);
        expect(angel.attackTarget === player).toBe(true);
    }
});

test('a landed interception stops movement without starting a chase', async () => {
    const { player, angels } = await setup();
    jest.spyOn(player, 'evasion', 'get').mockReturnValue(0);
    await player.go('north');
    expect(player.location?.name).toBe('Grobin Square');
    expect(player.pendingDodge).toBeUndefined();
    for (const angel of angels) expect(angel.actionQueue).toHaveLength(0);
});

test('angels reroll each step and keep the attack countdown against the same fleeing target', async () => {
    const { player, angels: [angel] } = await setup();
    angel.hasTimer('attack')!.time = 3;
    const random = jest.spyOn(Math, 'random');
    await player.go('west');
    expect(player.location?.name).toBe('Grobin Gates');
    player.time = -4;
    random.mockReturnValueOnce(0);
    angel.time = 0;
    await angel.turn();
    expect(angel.time).toBe(-5);
    expect(player.time).toBe(-4);
    expect(angel.hasTimer('attack')?.time).toBe(3);
    jest.spyOn(player, 'evasion', 'get').mockReturnValue(Infinity);
    await player.go('east');
    expect(player.pendingDodge?.direction).toBe('east');
    player.time = 0;
    await player.finishDodge();
    random.mockReturnValueOnce(0.999);
    angel.time = 0;
    await angel.turn();
    expect(angel.time).toBe(-10);
    expect(angel.hasTimer('attack')?.time).toBe(3);
});

test('a valid pass allows peaceful travel without pursuit until revoked', async () => {
    const { player, angels } = await setup(true);
    for (const angel of angels) expect(angel.attackTarget).toBeNull();
    for (const direction of ['north', 'east', 'south']) expect(await player.can_go(direction)).toBe(true);
    await player.go('south');
    expect(player.location?.name).toBe('Blobin Street');
    for (const angel of angels) expect(angel.actionQueue).toHaveLength(0);
    player.flags.orc_pass = false;
    await player.go('north');
    for (const angel of angels) expect(angel.attackTarget === player).toBe(true);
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
