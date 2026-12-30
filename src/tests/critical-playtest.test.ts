import { getBuff } from '../scenarios/A2D/buffs.js';
import { A2D } from '../scenarios/A2D/game.js';
import { Player } from '../scenarios/A2D/player.js';
import { Character } from '../game/character.js';

const stop = new Error('next prompt');
async function setup() {
    const load = jest.fn();
    const game = new A2D({ send() {} } as any, async () => {}, load);
    await game.loadScenario({ locations: { 1: { name: 'camp', adjacent: {} } }, flags: {} });
    const input = jest.fn().mockRejectedValue(stop);
    game.input = input;
    const player = game.player = new Player('tester', 'spellcaster', game);
    player.flags.assistant = false;
    player.healed = true;
    const room = game.find_location('1')!;
    player.location = room;
    room.addCharacter(player);
    const npc = new Character({ key: 'watcher', name: 'watcher', game });
    npc.location = room;
    room.addCharacter(npc);
    return { game, player, npc, input, load };
}

beforeEach(() => { jest.useFakeTimers(); });
afterEach(() => { jest.restoreAllMocks(); jest.useRealTimers(); });

test('a timed command sends its response once before the next NPC acts', async () => {
    const { game, player, npc, input } = await setup();
    player.addAction('wave', 10, async () => game.print('You wave.'));
    input.mockResolvedValueOnce('wave');
    const turn = jest.spyOn(npc, 'turn').mockResolvedValue();
    const send = jest.spyOn(game, 'send');
    await expect(game.main()).rejects.toBe(stop);
    expect(turn).toHaveBeenCalled();
    expect(send.mock.invocationCallOrder[0]).toBeLessThan(turn.mock.invocationCallOrder[0]);
    game.flushOutput();
    const output = send.mock.calls.flatMap(([batch]) => batch);
    expect(output.filter((line: any) => line.text === 'You wave.')).toHaveLength(1);
});

test('only an explicit quit returns to the title without death or recovery', async () => {
    const { game, player, input } = await setup();
    player.hp = 7;
    player.healed = false;
    const start = jest.spyOn(game, 'start').mockResolvedValue();
    input.mockResolvedValueOnce(' QUIT ');
    await game.main();
    expect(start).toHaveBeenCalledTimes(1);
    expect(player.hp).toBe(7);
    expect(player.dead).toBe(false);
});

test('load hands the next prompt to the restored player and abandons the old round', async () => {
    const { game, player, npc, input, load } = await setup();
    const oldTurn = jest.spyOn(npc, 'turn');
    const saved = { ...player.save(), hp: 7, sp: 3 };
    load.mockResolvedValue({ locations: { 2: { name: 'refuge', adjacent: {}, characters: [saved] } }, flags: {} });
    input.mockResolvedValueOnce('load').mockResolvedValueOnce('tester').mockResolvedValueOnce('hp');
    const hp = jest.spyOn(Player.prototype, 'checkHP');
    await expect(game.main()).rejects.toBe(stop);
    expect(game.player).not.toBe(player);
    expect(game.player.location?.name).toBe('refuge');
    expect(game.player.hp).toBe(7);
    expect(game.player.sp).toBe(3);
    expect(hp.mock.instances).toContain(game.player);
    expect(oldTurn).not.toHaveBeenCalled();
});

test('failed load keeps the current slot', async () => {
    const { game, player, load } = await setup();
    game.saveName = 'tester';
    load.mockResolvedValue(null);
    expect(await game.load('missing')).toBe(false);
    expect(game.player).toBe(player);
    expect(game.saveName).toBe('tester');
});

test.each(['use', 'eat', 'drink'] as const)('%s cannot destroy the music box', async verb => {
    const { player } = await setup();
    player.giveItem('music_box');
    const log = player.print = jest.fn();
    await player.consume('music box', verb);
    expect(player.itemCount('music box')).toBe(1);
    expect(log).toHaveBeenCalledWith("You can't " + verb + " that.");
});

test('using the earth potion in the wrong room preserves it', async () => {
    const { player } = await setup();
    player.giveItem('earth potion');
    await player.consume('earth potion', 'use');
    expect(player.itemCount('earth potion')).toBe(1);
});

test('melee opens combat and repeated attacks give the defender turns', async () => {
    const { game, player, npc, input } = await setup();
    const swing = jest.spyOn(player, 'attack').mockResolvedValue(undefined);
    const reply = jest.spyOn(npc, 'attack').mockResolvedValue(undefined);
    input.mockResolvedValueOnce('attack watcher').mockResolvedValueOnce('attack watcher').mockResolvedValueOnce('attack watcher');
    await expect(game.main()).rejects.toBe(stop);
    expect(player.fighting).toBe(true);
    expect(player.attackTarget).toBe(npc);
    expect(npc.attackTarget).toBe(player);
    expect(reply.mock.calls.length).toBeGreaterThanOrEqual(2);
    expect(swing).toHaveBeenCalledTimes(3);
});


test('mirror and player each swing once before input, with distinct narration', async () => {
    const { game, player, input } = await setup();
    const child = game.addCharacter({ key: 'peasant_child', location: player.location! })!;
    child.getKey = jest.fn().mockResolvedValue('n');
    const attacks = jest.spyOn(Character.prototype, 'attack').mockResolvedValue(undefined);
    input.mockResolvedValueOnce('attack peasant child');
    await expect(game.main()).rejects.toBe(stop);
    const mirror = player.attackTarget!;
    expect(attacks).toHaveBeenCalledTimes(2);
    expect(attacks.mock.instances[0]).toBe(mirror);
    expect(attacks.mock.calls[0][0]).toBe(player);
    expect(attacks.mock.instances[1]).toBe(player);
    expect(attacks.mock.calls[1][0]).toBe(mirror);
    expect(mirror.describeAttack(player, 'longsword', 'slice', -1)).toContain('Evil tester misses you with longsword!');
    expect(player.describeAttack(mirror, 'longsword', 'slice', -1)).toContain('You miss evil you with longsword!');
    expect(player.describeAttack(mirror, 'spell', 'magic', mirror.max_hp)).toContain('Evil you is snuffed out');
    expect(player.pronouns.object).toBe('you');
});

test('combat names the pet targeted by claws, magic and bat screeches', async () => {
    const { game, player } = await setup();
    const dog = game.addCharacter({ key: 'attack dog', name: 'Flint', location: player.location! })!;
    await player.addPet(dog);
    dog.pacifist = false;
    const sift = game.addCharacter({ key: 'sift', location: player.location! })!;
    dog.addEnemy(sift);
    expect(sift.describeAttack(dog, 'claws', 'slice', 9)).toContain('slashes Flint with claws');
    expect(sift.describeAttack(dog, 'claws', 'slice', -1)).toContain('misses Flint');
    expect(sift.describeAttack(dog, 'bolt', 'magic', 5)).toContain('Flint is knocked back');
    const bat = game.addCharacter({ key: 'mutant_bat', location: player.location! })!;
    expect(bat.describeAttack(dog, 'screech', 'sonic', 5)).toContain("Flint's ears");
    expect(bat.describeAttack(dog, 'screech', 'sonic', 0)).toContain('no effect on Flint');
    expect(sift.describeAttack(player, 'claws', 'slice', -1)).toContain('misses you');
});

test('group attacks name the player, pets and boss without numbering identical bats', async () => {
    const { game, player } = await setup();
    const wolf = game.addCharacter({ key: 'vicious wolf', name: 'Briar', location: player.location! })!;
    await player.addPet(wolf);
    const sift = game.addCharacter({ key: 'sift', location: player.location! })!;
    const bat = () => game.addCharacter({ key: 'mutant_bat', location: player.location! })!;
    const a = bat(), b = bat();
    await player.fight(sift);
    expect(sift.describeAttack(wolf, 'claws', 'slice', 21)).toContain('Sift slashes Briar');
    expect(wolf.describeAttack(sift, 'teeth', 'bite', -1)).toContain('Briar misses Sift');
    expect(player.describeAttack(sift, 'longsword', 'slice', -1)).toContain('You miss Sift');
    expect(a.describeAttack(wolf, 'screech', 'sonic', 2)).toContain("Mutant bat's screech irritates Briar");
    expect(b.describeAttack(player, 'screech', 'sonic', 0)).toContain("Mutant bat's screech has no effect on you");
    expect(sift.describeAttack(wolf, 'lightning bolt', 'electric', 12)).toContain("Sift's lightning bolt hits Briar!");
});

test.each(['bat', 'none', 'absent'])('lute drains only Sift with target case %s', async mode => {
    const { game, player } = await setup();
    jest.spyOn(game, 'pause').mockResolvedValue(undefined);
    const bat = game.addCharacter({ key: 'mutant_bat', location: player.location! })!;
    const sift = mode === 'absent' ? null : game.addCharacter({ key: 'sift', location: player.location! })!;
    const target = mode === 'none' ? null : bat;
    player.attackTarget = target;
    if (mode === 'none') game.addItem({ name: 'lute_de_lumonate', container: player.location! });
    else await player.giveItem('lute_de_lumonate');
    await player.execute({ command: 'play lute', time: 10 });
    expect(player.attackTarget).toBe(target);
    expect(bat.buffs['power drain']).toBeUndefined();
    if (sift) {
        expect(sift.buffs['power drain']).toBeDefined();
        expect(sift.modify_outgoing_damage(100, 'sharp')).toBeCloseTo(40);
    }
});

test('eat draws from carried food first and then the room, even at capacity', async () => {
    const { game, player } = await setup();
    game.pause = jest.fn();
    const room = player.location!;
    await player.giveItem('chicken_leg', 2);
    await player.giveItem('mace', 100);
    expect(player.inventoryWeight).toBeGreaterThan(player.max_carry);
    game.addItem({ name: 'chicken_leg', quantity: 4, container: room });
    player.hunger = 70;
    await player.consume('chicken leg', 'eat');
    expect(player.itemCount('chicken leg')).toBe(1);
    expect(room.count('chicken leg')).toBe(4);
    await player.consume('4 chicken legs', 'eat');
    expect(player.itemCount('chicken leg')).toBe(0);
    expect(room.count('chicken leg')).toBe(1);
    expect(player.hunger).toBe(20);
    await player.consume('5 chicken legs', 'eat');
    expect(room.count('chicken leg')).toBe(0);
    expect(player.hunger).toBe(10);
});

test('drink and plural eat prompts consume only the selected floor items', async () => {
    const { game, player, input } = await setup();
    const room = player.location!;
    game.pause = jest.fn();
    game.addItem({ name: 'keg_of_wine', container: room });
    await player.removeItem('side of meat');
    game.addItem({ name: 'side of meat', quantity: 3, container: room });
    player.mp = 0;
    await player.consume('keg of wine', 'drink');
    expect(player.mp).toBe(player.max_mp);
    expect(room.has('keg of wine')).toBe(false);
    input.mockResolvedValueOnce('2');
    await player.consume('sides of meat', 'eat');
    expect(room.count('side of meat')).toBe(1);
    expect(player.has('side of meat')).toBe(false);
});

test('using a dropped earth potion only spends one on success', async () => {
    const { game, player } = await setup();
    game.pause = jest.fn();
    const room = player.location!;
    await player.giveItem('earth potion', 2);
    await player.drop('2 earth potions');
    await player.consume('earth potion', 'use');
    expect(room.count('earth potion')).toBe(2);
    game.addLandmark('slash_in_the_earth', room);
    await player.consume('earth potion', 'use');
    expect(game.flags.crevasse).toBe(true);
    expect(room.count('earth potion')).toBe(1);
    expect(player.has('earth potion')).toBe(false);
});

test('only a pending combat transition shows the temporary key prompt', async () => {
    const { game, player, npc } = await setup();
    npc.addEnemy(player);
    const defeated = new Character({ key: 'clubman', game });
    const transition = player.slay(defeated);
    expect(game.getCachedOutput().at(-1)).toMatchObject({
        command: 'getKey', prompt: 'press any key...'
    });
    await game.process_input('x');
    await transition;
    expect(player.attackTarget === npc).toBe(true);
    expect(JSON.stringify(game.getCachedOutput())).not.toContain('press any key...');
});

test('waking up releases only restrictions still owned by sleep', async () => {
    const { player } = await setup();
    player.disableCommands(['save', 'heal'], 'no.');
    await player.addBuff(getBuff('sleep')({ duration: 1, power: 1 }));
    expect(player.disabledCommands.save).toBe('no.');
    expect(player.disabledCommands.rest).toBe('Shh. You are sleeping.');
    player.enableCommands(['heal']);
    player.disableCommands(['eat'], 'new restriction');
    await player.getBuff('sleep')!.turn();
    expect(player.disabledCommands).toEqual({ save: 'no.', eat: 'new restriction' });
});

test('sleep preserves a save lock through reapplication and a serialized reload', async () => {
    const { game, player } = await setup();
    player.disableCommands(['save'], 'no.');
    for (let i = 0; i < 2; i++) await player.addBuff(getBuff('sleep')({ duration: 1, power: 1 }));
    const saved = JSON.parse(JSON.stringify(player.save()));
    const restored = game.player = new Player('Tester', 'spellcaster', game);
    await restored.load({ ...saved, location: player.location });
    expect(restored.disabledCommands.rest).toBe('Shh. You are sleeping.');
    await restored.getBuff('sleep')!.turn();
    expect(restored.disabledCommands).toEqual({ save: 'no.' });
    player.enableCommands(['save']);
    await player.getBuff('sleep')!.turn();
    expect(player.disabledCommands).toEqual({});
});

test('healing a pet gives veterinary feedback without healing the player or spending SP', async () => {
    const { player, game } = await setup();
    const pet = game.addCharacter({ key: 'vicious wolf', name: 'Blue Moon', location: '1' })!;
    await player.addPet(pet);
    await player.addPet(game.addCharacter({ key: 'attack dog', name: 'Flint', location: '1' }));
    pet.hp = 7;
    player.hp = player.max_hp - 5;
    const { hp, sp } = player;
    const print = player.print = jest.fn();
    for (const command of ['heal blue moon', 'heal wolf', 'heal vicious wolf', 'heal dog', 'heal attack dog', 'heal pets', 'heal my pet']) {
        print.mockClear();
        await player.execute({ command, time: 10 });
        expect(print.mock.calls).toEqual([['Your veterinary skills are lacking.']]);
        expect([player.hp, player.sp, pet.hp]).toEqual([hp, sp, 7]);
    }
    await player.execute({ command: 'heal', time: 10 });
    expect(player.hp).toBeGreaterThan(hp);
    expect(player.sp).toBeLessThan(sp);
});

test('fight uses the same target and manual swing timer as attack', async () => {
    const { player } = await setup();
    const swing = jest.spyOn(player, 'right_attack').mockResolvedValue(undefined);
    const pause = jest.spyOn(player, 'pauseTimer');
    for (const verb of ['attack', 'fight']) {
        player.action({ command: verb + ' watcher' });
        const action = player.actionQueue.shift()!;
        expect(action.time).toBe(10);
        await player.execute(action);
        expect(swing).toHaveBeenLastCalledWith('watcher');
        expect(pause).toHaveBeenLastCalledWith('attack', 10);
    }
    expect(pause).toHaveBeenCalledTimes(2);
    expect(swing).toHaveBeenCalledTimes(2);
});

test('inventory and assistant commands work without spending a turn', async () => {
    const { player } = await setup();
    const inventory = jest.spyOn(player, 'checkInventory').mockResolvedValue(undefined);
    for (const command of ['i', 'inventory', 'assistant on', 'assistant off']) {
        player.action({ command });
        const action = player.actionQueue.shift()!;
        expect(action.time).toBe(0);
        await player.execute(action);
        expect(player.flags.assistant).toBe(command === 'assistant on');
    }
    expect(inventory).toHaveBeenCalledTimes(2);
});

test('help fits one screen and includes gear, targeting and assistant commands', async () => {
    const { player } = await setup();
    const print = jest.fn();
    player.print = print;
    await player.execute({ command: 'help', time: 0 });
    const lines = print.mock.calls.map(([line]) => line);
    expect(lines.length).toBeLessThanOrEqual(22);
    for (const line of lines) expect(line.length).toBeLessThan(80);
    for (const command of ['read sign', 'wear', 'remove', 'pets', 'buffs', 'ready', 'shoot',
        'use [item]', 'cast bolt at clubman', 'wield2', 'assistant on', 'assistant off']) {
        expect(lines.join('\n')).toContain(command);
    }
});

test('short character names work for conversation and aimed spells while exact names win', async () => {
    const { game, player } = await setup();
    const room = player.location!;
    const captain = game.addCharacter({ key: 'guard_captain', location: room })!;
    const talk = jest.spyOn(captain, 'talk').mockResolvedValue(undefined);
    await player.execute({ command: 'talk captain', time: 10 });
    expect(talk).toHaveBeenCalledWith(player);
    const scorpion = game.addCharacter({ key: 'giant scorpion', location: room })!;
    expect(game.combatManager.selectTarget(player, 'scorpion')).toBe(scorpion);
    const vendor = game.addCharacter({ key: 'doo_dad_man', location: room })!;
    expect(room.character('doo-dad')).toBe(vendor);
    expect(room.character('doo-dad man')).toBe(vendor);
    const child = game.addCharacter({ key: 'peasant_child', location: room })!;
    expect(room.character('child')).toBe(child);
    expect(room.character('peasant')).toBeUndefined();
    const man = game.addCharacter({ key: 'peasant_man', location: room })!;
    expect(room.character('peasant man')).toBe(man);
    expect(room.character('peasant')).toBe(man);
    const named = new Character({ key: 'visitor', name: 'Captain', game });
    room.addCharacter(named);
    expect(room.character('captain')).toBe(named);
    expect(room.character('guard captain')).toBe(captain);
});
