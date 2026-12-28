import { A2D } from '../scenarios/A2D/game.js';
import { Player } from '../scenarios/A2D/player.js';
import { actions } from '../scenarios/A2D/characters.js';
import { Character } from '../game/character.js';

beforeEach(() => {
    jest.useFakeTimers();
    jest.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => { jest.restoreAllMocks(); jest.useRealTimers(); });

async function battlefield() {
    const game = new A2D({ send() {} } as any, async () => {}, async () => null);
    game.pause = jest.fn();
    game.getKey = jest.fn().mockResolvedValue('y');
    await game.loadScenario({ locations: {
        1: { name: 'limbo', adjacent: {} },
        2: { name: 'Center of Town', adjacent: { east: 3 } },
        3: { name: 'Eastern Gatehouse', adjacent: { west: 2, east: 4 } },
        4: { name: 'Orcish Stronghold', adjacent: { west: 3 } },
        5: { name: 'Observation', adjacent: {} }
    }, flags: { biadon: true } });
    return game;
}

test.each([['siege',42], ['escort',42], ['escort',7919]] as const)('%s runs for 300 ticks without player combat (seed %i)', async (mode, initialSeed) => {
    let seed: number = initialSeed;
    jest.spyOn(Math, 'random').mockImplementation(() => (seed = seed * 16807 % 2147483647) / 2147483647);
    const game = await battlefield();
    const player = game.player = new Player('observer', 'spellcaster', game);
    const gate = game.find_location('3')!;
    const captain = game.addCharacter({ key: 'guard_captain', location: '2' })!;
    game.addCharacter({ key: 'colonel_arach', location: '2' });
    game.addCharacter({ key: 'security_guard', location: '3' });
    game.addCharacter({ key: 'security_guard', location: '3' });
    const blobin = game.addCharacter({ key: 'blobin', location: '4' })!;
    const npc = mode === 'siege' ? captain : blobin;
    if (mode === 'siege') {
        game.flags.ierdale_mission = 'yes';
        player.giveItem('mighty_gigasarm');
    }
    await player.relocate(npc.location);
    await npc.talk(player);
    await player.relocate(game.find_location('5'));
    if (mode === 'escort') {
        // Test combat on contact independently of escort pathfinding.
        for (const ally of [...blobin.location!.characters]) {
            if (ally !== blobin) await ally.relocate(gate);
        }
    }
    expect(gate.characters.some(c => c.alignment === 'orcs')).toBe(true);
    const swings = jest.spyOn(Character.prototype, 'attack');
    const fights = jest.spyOn(Character.prototype, 'fight');
    const hurt = jest.spyOn(Character.prototype, 'hurt');
    const deaths = jest.spyOn(Character.prototype, 'die');
    const stop = new Error('simulation complete');
    let ticks = 0;
    player.turn = async () => { if (++ticks > 300) throw stop; };
    await expect(game.main()).rejects.toBe(stop);
    const hits = hurt.mock.calls.flatMap(([damage, cause], i) =>
        cause instanceof Character && Object.values(damage).some(n => n > 0)
            ? [cause.alignment + '->' + hurt.mock.contexts[i].alignment] : []);
    expect(hits).toContain('ierdale->orcs');
    expect(swings.mock.calls.some(([target], i) =>
        swings.mock.contexts[i].alignment === 'orcs' && target?.alignment === 'ierdale')).toBe(true);
    // With Arach able to enter immediately, the seed 42 escort swings but deals no damage.
    if (mode === 'siege' || initialSeed === 7919) expect(hits).toContain('orcs->ierdale');
    expect(deaths).toHaveBeenCalled();
    expect(fights.mock.calls.length).toBeLessThan(300);
    expect(fights.mock.contexts).not.toContain(player);
    expect(hurt.mock.contexts).not.toContain(player);
});

test('repeated requests do not retrigger attack callbacks or replace a busy ally’s target', async () => {
    const game = await battlefield();
    const caller = game.addCharacter({ key: 'security_guard', location: '3' })!;
    const ally = game.addCharacter({ key: 'security_guard', location: '3' })!;
    const first = game.addCharacter({ key: 'orc_behemoth', location: '3' })!;
    const second = game.addCharacter({ key: 'gryphon', location: '3' })!;
    const attacked = jest.fn();
    first.onAttack(attacked);
    await ally.fight(first);
    await ally.fight(first);
    await actions.call_help('security_guard').call(caller, second);
    expect(attacked).toHaveBeenCalledTimes(1);
    expect(ally.attackTarget).toBe(first);
});

test.each(['present', 'gone', 'dead'])('remote ally checks the requested enemy on arrival (%s)', async state => {
    const game = await battlefield();
    const caller = game.addCharacter({ key: 'security_guard', location: '3' })!;
    const ally = game.addCharacter({ key: 'security_guard', location: '2' })!;
    const enemy = game.addCharacter({ key: 'gryphon', location: '3' })!;
    await actions.call_help('security_guard').call(caller, enemy);
    if (state === 'gone') await enemy.relocate(game.find_location('4'));
    if (state === 'dead') enemy.hp = 0;
    await ally.turn();
    expect(ally.location?.key).toBe(state === 'present' ? '3' : '2');
    await ally.turn();
    expect(ally.attackTarget === enemy).toBe(state === 'present');
});

test.each([
    ['peasant_man', 'Nice day aint it?', 'buying something from that no-good doo-dad man.'],
    ['peasant_woman', 'Excuse me I need to get to my work.', 'heading to the forest of thieves with a strange-looking package.']
] as const)('%s gives the Ieadon clue only after the Gigasarm turn-in', async (key, greeting, clue) => {
    const game = await battlefield();
    const player = game.player = new Player('observer', 'spellcaster', game);
    const speaker = game.addCharacter({ key, location: '2' })!;
    const print = jest.fn();
    speaker.print = print;
    game.flags.ierdale_mission = 'yes';
    await speaker.talk(player);
    expect(print).toHaveBeenCalledWith(greeting);
    print.mockClear();
    game.flags.ierdale_mission = 'finished';
    await speaker.talk(player);
    expect(print).toHaveBeenCalledTimes(1);
    expect(print.mock.calls[0][0].replace(/\s+/g, ' ')).toContain(clue);
});

test.each(['y', 'n'])('Biadon gives Void directions after the Ierdale mission (answer %s)', async answer => {
    const game = await battlefield();
    const player = game.player = new Player('observer', 'spellcaster', game);
    const biadon = game.addCharacter({ key: 'biadon', location: '2' })!;
    const print = biadon.print = jest.fn();
    const getKey = biadon.getKey = jest.fn().mockResolvedValue(answer);
    game.flags.ierdale_mission = 'yes';
    await biadon.talk(player);
    expect(print).toHaveBeenCalledWith('Hehehehehe.');
    expect(getKey).not.toHaveBeenCalled();
    print.mockClear();
    game.flags.ierdale_mission = 'finished';
    await biadon.talk(player);
    expect(print.mock.calls[0][0]).toBe('My brother does not want to be found.');
    expect(print.mock.calls[1][0]).toBe("He's gone as far as to leave this world completely.");
    expect(print).toHaveBeenCalledWith('"THE VOID"');
    if (answer === 'n') {
        expect(print).toHaveBeenLastCalledWith('All right then! Talk to me again and I will tell you.');
        expect(print).not.toHaveBeenCalledWith(expect.stringContaining('jump void'));
        print.mockClear();
        await biadon.talk(player);
        expect(print).toHaveBeenCalledTimes(3);
    }
    expect(getKey).toHaveBeenCalledTimes(1);
    expect(print).toHaveBeenCalledWith(expect.stringContaining('carrying a hang glider'));
    expect(print).toHaveBeenCalledWith(expect.stringContaining('"jump void"'));
    expect(print).toHaveBeenLastCalledWith('Good luck!');
    for (const line of [
        "Sorry, I don't know where to find a hang glider. Maybe someone else can help you. Ask around.",
        "My brother was always no good. I hope you find him and give him what's coming to him.",
    ]) {
        print.mockClear();
        await biadon.talk(player);
        expect(print.mock.calls).toEqual([[line]]);
    }
    expect(getKey).toHaveBeenCalledTimes(1);
});

test('a dead ally is never dispatched', async () => {
    const game = await battlefield();
    const caller = game.addCharacter({ key: 'security_guard', location: '3' })!;
    const ally = game.addCharacter({ key: 'security_guard', location: '2' })!;
    const enemy = game.addCharacter({ key: 'gryphon', location: '3' })!;
    ally.hp = 0;
    await actions.call_help('security_guard').call(caller, enemy);
    expect(ally.actionQueue).toHaveLength(0);
});

test('an invading soldier can enter a full guard room and fight without evicting anyone', async () => {
    const game = await battlefield();
    const gate = game.find_location('3')!;
    const invader = game.addCharacter({ key: 'orcish_soldier', location: '2' })!;
    for (let i = 0; i < 5; i++) game.addCharacter({ key: 'security_guard', location: '3' });
    expect(invader.findPath(gate)).toEqual(['east']);
    expect(invader.fighting).toBe(false);
    expect(await invader.can_go('east')).toBe(true);
    await invader.go('east');
    expect(invader.fighting).toBe(true);
    expect(gate.characters).toHaveLength(6);
});

test('player can charge hostile guards but capacity and departure blocks still apply', async () => {
    const game = await battlefield();
    const player = game.player = new Player('observer', 'spellcaster', game);
    await player.relocate(game.find_location('2'));
    const gate = game.find_location('3')!;
    for (let i = 0; i < 5; i++) game.addCharacter({ key: 'security_guard', location: '3' });
    // Players have size -5, so their normal entry threshold is ten occupants.
    for (let i = 0; i < 6; i++) game.addCharacter({ key: 'security_guard', location: '3' });
    expect(player.findPath(gate)).toEqual([]);
    expect(await player.can_go('east')).toBe(false);
    player.flags.enemy_of_ierdale = true;
    expect(player.findPath(gate)).toEqual(['east']);
    expect(await player.can_go('east')).toBe(true);
    game.addCharacter({ key: 'security_guard', location: '2' })!.allowDeparture(async () => false);
    expect(await player.can_go('east')).toBe(false);
});

test('reinforcement access to a full room expires when its target leaves', async () => {
    const game = await battlefield();
    const caller = game.addCharacter({ key: 'security_guard', location: '3' })!;
    const ally = game.addCharacter({ key: 'security_guard', location: '2' })!;
    const enemy = game.addCharacter({ key: 'peon', location: '3' })!;
    enemy.flags.enemy_of_ierdale = false;
    for (let i = 0; i < 4; i++) game.addCharacter({ key: 'security_guard', location: '3' });
    expect(await ally.can_go('east')).toBe(false);
    await actions.call_help('security_guard').call(caller, enemy);
    expect(await ally.can_go('east')).toBe(true);
    await enemy.relocate(game.find_location('4'));
    expect(await ally.can_go('east')).toBe(false);
});

test('IDs survive relocation, duplicate legacy saves and later spawns', async () => {
    const game = await battlefield();
    const first = game.addCharacter({ key: 'orcish_soldier', location: '2' })!;
    await first.relocate(null);
    const second = game.addCharacter({ key: 'orcish_soldier', location: '3' })!;
    expect(first.unique_id).not.toBe(second.unique_id);
    await first.relocate(game.find_location('2'));
    const legacy = [first, first, second].map(c => ({ key: c.key, unique_id: c.unique_id }));
    await game.loadScenario({ locations: { 2: { name: 'town', adjacent: {}, characters: legacy } }, flags: {} });
    const ids = game.characters.map(c => c.unique_id);
    expect(new Set(ids).size).toBe(3);
    expect(ids[0]).toBe(first.unique_id);
    expect(ids[2]).toBe(second.unique_id);
    expect(ids).not.toContain(game.addCharacter({ key: 'orcish_soldier', location: '2' })!.unique_id);
});

test.each([true, false])('blocked NPC retries three times then replans (detour %s)', async detour => {
    const game = await battlefield();
    const actor = game.addCharacter({ key: 'security_guard', location: '2' })!;
    const goal = game.find_location('3')!;
    if (detour) {
        actor.location!.adjacent.set('north', game.find_location('4')!);
    }
    game.addCharacter({ key: 'security_guard', location: '2' })!.allowDeparture(async (_, dir) => dir !== 'east');
    await actor.goto(goal);
    for (let i = 0; i < 3; i++) {
        await actor.turn();
        expect(actor.actionQueue[0].command).toBe('go east');
    }
    await actor.turn();
    if (detour) {
        expect(actor.actionQueue[0].command).toBe('go north');
        await actor.turn();
        await actor.turn();
        expect(actor.location).toBe(goal);
    }
    expect(actor.actionQueue).toHaveLength(0);
    expect(actor.flags.destination).toBeUndefined();
});

test('combat interruption preserves the original destination', async () => {
    const game = await battlefield();
    const actor = game.addCharacter({ key: 'security_guard', location: '2' })!;
    const enemy = game.addCharacter({ key: 'orcish_soldier', location: '2' })!;
    await actor.goto('4');
    await actor.fight(enemy);
    await enemy.die(actor);
    await actor.fight(null);
    for (let i = 0; i < 3; i++) await actor.turn();
    expect(actor.location?.key).toBe('4');
});

test('victorious invaders hunt surviving defenders and occupy the center, leaving civilians alone', async () => {
    const game = await battlefield();
    const invader = game.addCharacter({ key: 'orc_behemoth', location: '3' })!;
    invader.flags.invading = true;
    const civilian = game.addCharacter({ key: 'peasant_man', location: '2' })!;
    const defender = game.addCharacter({ key: 'security_guard', location: '4' })!;
    await invader.turn();
    await invader.turn();
    expect(invader.location).toBe(defender.location);
    expect(invader.fighting).toBe(true);
    await defender.die(invader);
    await invader.fight(null);
    for (let i = 0; i < 10; i++) await invader.turn();
    expect(invader.location?.key).toBe('2');
    expect(invader.actionQueue).toHaveLength(0);
    expect(civilian.fighting).toBe(false);
});



test('saved escorts follow until first contact, then hunt and hold after the player leaves', async () => {
    const game = await battlefield();
    const player = game.player = new Player('observer', 'spellcaster', game);
    const blobin = game.addCharacter({ key: 'blobin', location: '4' })!;
    await player.relocate(blobin.location);
    await blobin.talk(player);
    const original = game.characters.filter(c => c.flags.orcEscort);
    expect(original).toHaveLength(4);
    const retired = game.addCharacter({ key: 'orc_behemoth', location: '4' })!;
    await retired.relocate(null);
    await player.relocate(game.find_location('3'));
    for (const c of original) await c.turn();
    const save = jest.spyOn(game, '_save');
    await game.save();
    await game.loadScenario(JSON.parse(JSON.stringify(save.mock.calls[0][1])));
    const squad = game.characters.filter(c => c.flags.orcEscort);
    expect(squad.map(c => c.unique_id)).toEqual(original.map(c => c.unique_id));
    expect(game.addCharacter({ key: 'orc_behemoth', location: '5' })!.unique_id).not.toBe(retired.unique_id);
    await player.relocate(game.find_location('3'));
    for (const c of squad) await c.turn();
    expect(squad.every(c => c.location === player.location)).toBe(true);
    await player.relocate(game.find_location('5'));
    const guard = game.addCharacter({ key: 'security_guard', location: '2' })!;
    await guard.relocate(game.find_location('3'));
    expect(squad.every(c => c.flags.invading)).toBe(true);
    await guard.die(player);
    for (const c of squad) await c.fight(null);
    for (let i = 0; i < 10; i++) for (const c of squad) await c.turn();
    expect(squad.every(c => c.location?.key === '2' && c.flags.occupying)).toBe(true);
});

test.each(['security_guard', 'ierdale_soldier', 'ierdale_patrol'] as const)('post-invasion clues with %s speaking first', async key => {
    const game = await battlefield();
    const player = game.player = new Player('observer', 'spellcaster', game);
    const guard = game.addCharacter({ key, location: '2' })!;
    const other = game.addCharacter({ key: 'security_guard', location: '2' })!;
    const worker = game.addCharacter({ key: 'peasant_worker', location: '2' })!;
    const seller = game.addCharacter({ key: 'doo_dad_man', location: '2' })!;
    const invader = game.addCharacter({ key: 'orcish_soldier', location: '4' })!;
    const print = guard.print = other.print = worker.print = seller.print = jest.fn();
    invader.flags.invading = true;
    game.flags.ierdale_mission = 'finished';
    await seller.encounter(player);
    await worker.talk(player);
    await guard.talk(player);
    expect(JSON.stringify(print.mock.calls)).not.toMatch(/psst|Ieadon/);
    invader.hp = 0;
    await seller.encounter(worker);
    print.mockClear();
    await seller.encounter(player);
    await worker.talk(player);
    await guard.talk(player);
    await other.talk(player);
    const lines = print.mock.calls.flat().join(' ').replace(/\s+/g, ' ');
    expect(lines).toContain('doo-dad man -- psst - I have something for you.');
    expect(lines).toContain("A man like Ieadon wouldn't hide in an ordinary place.");
    expect(lines.match(/vanished into thin air/g)).toHaveLength(1);
});

test('the fifteenth siege loss sounds one retreat and surviving troops reach Grobin', async () => {
    const game = await battlefield();
    const { scenario } = await import('../scenarios/A2D/map.js');
    await game.loadScenario(structuredClone(scenario));
    const player = game.player = new Player('observer', 'spellcaster', game);
    // The weapon mission requires passing Cradel's gate first.
    await game.find_character('cradel')!.die(player);
    game.flags.biadon = true;
    game.flags.ierdale_mission = 'yes';
    const captain = game.find_character('guard captain')!;
    await player.relocate(captain.location);
    await player.giveItem('mighty_gigasarm');
    await captain.talk(player);
    const army = game.characters.filter(c => c.flags.invading);
    expect(army.length).toBeGreaterThan(15);
    const print = game.print = jest.fn();
    // Keep a mixture of recalled troops and new reinforcements alive.
    army.reverse();
    for (const c of army.slice(0, 14)) await c.die(player);
    expect(game.flags.ierdale_victory).toBe(false);
    await army[14].die(captain);
    expect(game.flags.ierdale_victory).toBe(true);
    expect(game.flags.orc_battle).toBe(false);
    const survivors = army.slice(15);
    const destinations = survivors.map(c => c.flags.destination);
    for (const c of survivors) {
        // Isolate return routing from lethal interceptions during the retreat.
        jest.spyOn(c, 'evasion', 'get').mockReturnValue(Infinity);
        expect(c.fighting).toBe(false);
        expect(c.flags.destination).toBeTruthy();
    }
    for (let i = 0; i < 100; i++) {
        for (const c of survivors) if (c.flags.retreating) {
            c.time = 0;
            await c.finishDodge();
            await c.turn();
        }
    }
    expect(survivors.map(c => c.location?.key)).toEqual(destinations);
    for (const c of survivors) {
        expect(['Grobin Square', 'Barracks', 'Orcish Stronghold', 'House']).toContain(c.location?.name);
        expect(c.flags.retreating).toBeUndefined();
    }
    expect(print.mock.calls.filter(([line]) => String(line).includes('A shrill horn'))).toHaveLength(1);
});
