import { Character } from '../game/character.js';
import { A2D } from '../scenarios/A2D/game.js';
import { Player } from '../scenarios/A2D/player.js';

beforeEach(() => { jest.useFakeTimers(); });
afterEach(() => { jest.restoreAllMocks(); jest.useRealTimers(); });

async function setup() {
    const game = new A2D({ send() {} } as any, async () => {}, async () => null);
    await game.loadScenario({ locations: {
        1: { name: 'north', adjacent: { south: 2 } },
        2: { name: 'hall', adjacent: { north: 1, east: 3 } },
        3: { name: 'east', adjacent: { west: 2 } },
    }, flags: {} });
    const log = game.print = jest.fn();
    const player = game.player = new Player('Tester', 'fighter', game);
    const hall = game.find_location('2')!;
    const npc = async (name: string, room = hall) => {
        const actor = new Character({ key: name, name, game, max_hp: 1000 });
        actor.unique_id = name;
        await actor.relocate(room);
        return actor;
    };
    await player.relocate(game.find_location('1')!);
    await player.execute({ command: 's', time: 10 });
    return { player, hall, npc, log, east: game.find_location('3')! };
}

test('a counterattack does not announce enemy initiative', async () => {
    const { player, npc, log } = await setup();
    const runner = await npc('runner');
    await player.execute({ command: 'attack runner', time: 10 });
    await runner.repel(player);
    expect(runner.attackTarget).toBe(player);
    expect(log).not.toHaveBeenCalledWith(expect.stringContaining('takes the initiative to attack you!'));
});

test('an enemy starting combat announces initiative once', async () => {
    const { player, npc, log } = await setup();
    const runner = await npc('runner');
    await runner.fight(player);
    expect(log.mock.calls.filter(([line]) => line?.includes('takes the initiative to attack you!'))).toHaveLength(1);
});

test('get requires an item name', async () => {
    const { player, log } = await setup();
    await player.execute({ command: 'get', time: 10 });
    expect(log).toHaveBeenCalledWith("You'll have to be more specific.");
});

test.each(['attack', 'fight'])('%s requires a target even during combat', async command => {
    const { player, npc, log } = await setup();
    await player.fight(await npc('runner'));
    const swing = jest.spyOn(player, 'right_attack').mockResolvedValue(undefined);
    await player.execute({ command, time: 10 });
    expect(log).toHaveBeenCalledWith("You'll have to be more specific.");
    expect(swing).not.toHaveBeenCalled();
    await player.execute({ command: 'attack', time: 0 });
    expect(swing).toHaveBeenCalledWith(player.attackTarget);
});

test('entry, action, and return direction are independent', async () => {
    const { player, npc } = await setup();
    expect(player.roomPosition).toBe('north');
    expect((await npc('visitor')).roomPosition).toBe('center');
    await player.execute({ command: 'look', time: 0 });
    expect(player.roomPosition).toBe('center');
    expect(player.backDirection).toBe('north');
});

test('a hostile center prevents settling but not immediate retreat', async () => {
    const { player, npc } = await setup();
    const guard = await npc('guard');
    guard.addEnemy(player);
    const attack = jest.spyOn(guard, 'attack');
    await player.execute({ command: 'look', time: 0 });
    expect(player.roomPosition).toBe('north');
    player.time = 0;
    await player.execute({ command: 'flee', time: 10 });
    expect(player.time).toBe(-10);
    expect(player.location?.key).toBe('1');
    expect(attack).not.toHaveBeenCalled();
});

test('the player sees a dodge from another entrance but cannot block that route', async () => {
    const { player, npc, east, log } = await setup();
    const guard = await npc('guard', east);
    await guard.go('west');
    const mover = await npc('mover');
    mover.addEnemy(guard);
    player.addEnemy(mover);
    jest.spyOn(guard, 'accuracy', 'get').mockReturnValue(0);
    jest.spyOn(mover, 'evasion', 'get').mockReturnValue(1);
    await mover.execute({ command: 'go east', time: 10 });
    player.input = jest.fn().mockResolvedValue('block mover');
    await player.getinput();
    expect(log).toHaveBeenCalledWith('Mover attempts to flee east');
    const attack = jest.spyOn(player, 'attack');
    await player.execute(player.actionQueue.shift()!);
    expect(attack).not.toHaveBeenCalled();
    expect(mover.pendingDodge?.direction).toBe('east');
});

test('a regular attack is not an interception', async () => {
    const { player, npc, east } = await setup();
    await player.execute({ command: 'look', time: 0 });
    const mover = await npc('runner', east);
    await mover.go('west');
    player.addEnemy(mover);
    await mover.execute({ command: 'go north', time: 10 });
    jest.spyOn(player, 'accuracy', 'get').mockReturnValue(1000);
    player.time = 0;
    await player.execute({ command: 'attack runner', time: 10 });
    expect(player.time).toBe(-10);
    expect(mover.pendingDodge?.direction).toBe('north');
    mover.time = 0;
    await mover.finishDodge();
    expect(mover.location?.key).toBe('1');
});

test('retreating soldiers cannot block, but can still be intercepted', async () => {
    const { player, hall, npc } = await setup();
    const soldier = await npc('soldier');
    soldier.flags.retreating = '3';
    player.addEnemy(soldier);
    const counter = jest.spyOn(soldier, 'attack');
    await player.execute({ command: 'look', time: 0 });
    expect(player.roomPosition).toBe('center');
    await player.go('east');
    expect(player.location?.key).toBe('3');
    await player.go('west');
    await player.go('north');
    expect(counter).not.toHaveBeenCalled();
    await player.go('south');
    jest.spyOn(player, 'accuracy', 'get').mockReturnValue(1000);
    const hit = jest.spyOn(soldier, 'hurt');
    await soldier.go('north');
    expect(hit).not.toHaveBeenCalled();
    await player.execute({ command: 'block soldier', time: 5 });
    expect(hit).toHaveBeenCalledTimes(1);
    expect(soldier.location).toBe(hall);
});

test('center blockers roll once each, with the block message before damage', async () => {
    const { player, npc, hall, log, east } = await setup();
    const first = await npc('first');
    const second = await npc('second');
    first.addEnemy(player);
    second.addEnemy(player);
    jest.spyOn(player, 'evasion', 'get').mockReturnValue(5);
    const miss = jest.spyOn(first, 'accuracy', 'get').mockReturnValue(1);
    const hit = jest.spyOn(second, 'accuracy', 'get').mockReturnValue(9);
    jest.spyOn(second, 'describeAttack').mockReturnValue('strike');
    const hurt = jest.spyOn(player, 'hurt');
    log.mockClear();
    player.time = 0;
    await player.execute({ command: 'e', time: 10 });
    expect(player.time).toBe(-15);
    expect(first.time).toBe(-5);
    expect(second.time).toBe(-5);
    expect(player.location).toBe(hall);
    expect(miss).toHaveBeenCalledTimes(1);
    expect(hit).toHaveBeenCalledTimes(1);
    expect(hurt).toHaveBeenCalledTimes(1);
    expect(log.mock.calls.slice(-2)).toEqual([['Second blocks your way!'], ['strike']]);
    hit.mockReturnValue(0);
    player.time = 0;
    await player.execute({ command: 'e', time: 10 });
    expect(player.location).toBe(hall);
    player.time += 14;
    await player.finishDodge();
    expect(player.location).toBe(hall);
    player.time++;
    await player.finishDodge();
    expect(player.location).toBe(east);
    expect(player.roomPosition).toBe('west');
});

test('an enemy at the exit blocks a mover already at center', async () => {
    const { player, npc, hall, east } = await setup();
    await player.execute({ command: 'look', time: 0 });
    const guard = await npc('guard', east);
    await guard.execute({ command: 'go west', time: 10 });
    expect(guard.roomPosition).toBe('east');
    guard.addEnemy(player);
    jest.spyOn(guard, 'accuracy', 'get').mockReturnValue(1000);
    await player.go('east');
    expect(player.location).toBe(hall);
});

test('a named block resolves immediately even with only three ticks left', async () => {
    const { player, npc, hall, east, log } = await setup();
    await player.execute({ command: 'look', time: 0 });
    const mover = await npc('mover', east);
    await mover.go('west');
    player.addEnemy(mover);
    jest.spyOn(player, 'accuracy', 'get').mockReturnValue(1000);
    const attack = jest.spyOn(player, 'attack');
    await mover.execute({ command: 'go north', time: 10 });
    expect(mover.time).toBe(-15);
    expect(attack).not.toHaveBeenCalled();
    mover.time += 12;
    player.time = 0;
    player.input = jest.fn().mockResolvedValue('block mover');
    await player.getinput();
    expect(log).toHaveBeenCalledWith('Mover attempts to flee north');
    expect(player.actionQueue[0].time).toBe(5);
    await player.execute(player.actionQueue.shift()!);
    expect(player.time).toBe(-5);
    expect(mover.pendingDodge).toBeUndefined();
    mover.time = 0;
    await mover.finishDodge();
    expect(mover.location).toBe(hall);
    expect(mover.roomPosition).toBe('east');
    expect(attack.mock.calls[0][1]).toBe(player.equipment['right hand']);
    player.removeEnemy(mover);
    await mover.execute({ command: 'wait', time: 10 });
    expect(mover.roomPosition).toBe('center');
});

test('block picks the easiest eligible target, charges once on a miss, and allows escape', async () => {
    const { player, npc, hall, east, log } = await setup();
    await player.execute({ command: 'look', time: 0 });
    const fast = await npc('fast', east);
    const slow = await npc('slow', east);
    fast.base_stats.agility = 100;
    slow.base_stats.agility = 1;
    for (const mover of [fast, slow]) {
        await mover.go('west');
        player.addEnemy(mover);
        await mover.execute({ command: 'go north', time: 10 });
    }
    player.time = 0;
    const attack = jest.spyOn(player, 'attack');
    jest.spyOn(player, 'accuracy', 'get').mockReturnValue(0);
    jest.spyOn(slow, 'evasion', 'get').mockReturnValue(1);
    await player.execute({ command: 'block', time: 5 });
    expect(attack.mock.calls[0][0]).toBe(slow);
    expect(player.time).toBe(-5);
    expect(slow.location).toBe(hall);
    expect(slow.pendingDodge?.direction).toBe('north');
    slow.time = fast.time = 0;
    await slow.finishDodge();
    await fast.finishDodge();
    expect(slow.location?.key).toBe('1');
    expect(fast.location?.key).toBe('1');
    await player.execute({ command: 'block', time: 5 });
    expect(log).toHaveBeenCalledWith('No one is trying to get past you.');
    expect(player.time).toBe(-5);
    expect(attack).toHaveBeenCalledTimes(1);
});
