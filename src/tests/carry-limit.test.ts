import { A2D } from '../scenarios/A2D/game.js';
import { Player } from '../scenarios/A2D/player.js';
import { Item } from '../game/item.js';
import { getBuff } from '../scenarios/A2D/buffs.js';

async function setup() {
    const game = new A2D({ send() {} } as any, async () => {}, async () => null);
    await game.loadScenario({ locations: { 1: { name: 'camp', adjacent: {} } }, flags: {} });
    const player = game.player = new Player('tester', 'spellcaster', game);
    player.base_stats.max_sp = 56;
    player.hunger = 0;
    player.inventory.items = [];
    const room = game.find_location('1')!;
    player.location = room;
    const log = player.print = jest.fn();
    const item = (name: string, size: number, quantity = 1) => new Item({ game, name, size, quantity });
    return { game, player, room, log, item };
}

beforeEach(() => { jest.useFakeTimers(); });
afterEach(() => { jest.useRealTimers(); });

test('drop accepts counted plurals and merges just that many into the room', async () => {
    const { player, room, item, log } = await setup();
    player.inventory.add(item('club', 1, 5));
    room.add(item('club', 1));
    await player.drop('4 clubs');
    expect(log).toHaveBeenLastCalledWith('Dropped 4 clubs');
    expect(player.itemCount('club')).toBe(1);
    expect(room.count('club')).toBe(5);
    await player.drop('club');
    expect(log).toHaveBeenLastCalledWith('Dropped club');
    expect(room.count('club')).toBe(6);
    expect(player.itemCount('club')).toBe(0);
});

test('drop validates counts and supports a whole multiword stack', async () => {
    const { player, room, item } = await setup();
    player.inventory.add(item('spiked club', 1, 4));
    for (const count of ['0', '-1', '1.5', '5']) {
        await player.drop(count + ' spiked clubs');
        expect(player.itemCount('spiked club')).toBe(4);
        expect(room.count('spiked club')).toBe(0);
    }
    await player.drop('4 spiked clubs');
    expect(room.count('spiked club')).toBe(4);
    expect(player.itemCount('spiked club')).toBe(0);
});

test('capacity follows max SP, including Nature and hunger, but ignores spent SP and Bloodlust', async () => {
    const { game, player, room, item } = await setup();
    player.base_stats.max_sp = 50;
    player.sp = 1;
    expect(player.max_carry).toBe(25);
    const strength = player.strength;
    await player.addBuff(getBuff('bloodlust')({ power: 20, duration: 130 }));
    expect(player.strength).toBeGreaterThan(strength);
    expect(player.max_carry).toBe(25);
    game.addItem({ name: 'ring_of_nature', container: player.inventory });
    await player.equip('ring of nature', 'ring');
    expect(player.max_carry).toBe(37.5);
    room.add(item('load', 1.5, 26));
    await player.get('load');
    expect(player.itemCount('load')).toBe(25);
    player.hunger = 30;
    expect(player.max_carry).toBe(30);
    await player.get('load');
    expect(player.itemCount('load')).toBe(25);
    expect(room.count('load')).toBe(1);
    player.hunger = 0;
    player.base_stats.max_sp += 2;
    expect(player.max_carry).toBe(39);
    await player.get('load');
    expect(player.itemCount('load')).toBe(26);
});

test('the fairy sprite grants one magic acorn after Ziatos even with a full pack', async () => {
    const { game, player, item } = await setup();
    player.inventory.add(item('load', 28));
    const ziatos = game.addCharacter({ key: 'ziatos', location: '1' })!;
    ziatos.pause = async () => {};
    await ziatos.die(player);
    expect(player.itemCount('magic acorn')).toBe(1);
});

test.each([
    [true, 28, 1, true],
    [false, 28, 1, false],
    [true, 28.001, 1, false],
    [true, 14, 2, true],
    [true, 14, 3, false],
] as const)('food hint with assistant=%s, weight=%s, quantity=%s', async (enabled, size, quantity, hint) => {
    const { player, room, log, item } = await setup();
    player.flags.assistant = enabled;
    player.hunger = 28;
    room.add(item('rock', size, quantity));
    await player.get('rock');
    expect(log).toHaveBeenCalledWith("You can't carry any more.");
    expect(log.mock.calls.filter(([line]) => line === "Assistant -- eat some food to restore your strength."))
        .toHaveLength(hint ? 1 : 0);
});

test('takes only what fits and refuses another from the same stack', async () => {
    const { player, room, log, item } = await setup();
    player.inventory.add(item('load', 26.8));
    room.add(item('stick', 1, 26));
    await player.get('stick');
    expect(player.itemCount('stick')).toBe(1);
    expect(log).toHaveBeenCalledWith('Got stick.');
    expect(log).toHaveBeenLastCalledWith("You can't carry any more.");
    expect(room.count('stick')).toBe(25);
    log.mockClear();
    await player.get('stick');
    expect(room.count('stick')).toBe(25);
    expect(log).toHaveBeenCalledWith("You can't carry any more.");
    expect(player.inventoryWeight).toBe(27.8);
});

test('get all skips heavy singles and still collects later items to an exact fit', async () => {
    const { player, room, item, log } = await setup();
    player.inventory.add(item('load', 27.6));
    room.add(item('rock', 1));
    room.add(item('leaf', 0.1));
    room.add(item('stick', 0.1, 5));
    await player.getAll();
    expect(room.count('rock')).toBe(1);
    expect(room.count('leaf')).toBe(0);
    expect(room.count('stick')).toBe(2);
    expect(log).toHaveBeenCalledWith('Got 3 sticks.');
    expect(player.inventoryWeight).toBe(28);
});

test('fractional gold stacks display the amount picked up and preserve the remainder', async () => {
    const { game, player, room, item, log } = await setup();
    player.inventory.add(item('load', 27.985));
    game.addItem({ name: 'gold', quantity: 10, container: room });
    await player.get('gold');
    expect(log).toHaveBeenCalledWith('Got 3 gold.');
    expect(player.inventoryWeight).toBe(28);
    expect(room.item('gold')?.display).toBe('7 gold');
});

test('acquire receives the picked quantity even when merging into inventory', async () => {
    const { player, room, item } = await setup();
    player.inventory.add(item('stick', 1, 26));
    let acquired = 0;
    room.add(item('stick', 1, 5).on_acquire(async function () { acquired = this.quantity; }));
    await player.get('stick');
    expect(acquired).toBe(2);
    expect(player.itemCount('stick')).toBe(28);
    expect(room.count('stick')).toBe(3);
});

test('get 2 clubs takes exactly two without a false capacity warning', async () => {
    const { player, room, item, log } = await setup();
    room.add(item('club', 1, 5));
    await player.execute({ command: 'get 2 clubs', time: 10 });
    expect(player.itemCount('club')).toBe(2);
    expect(room.count('club')).toBe(3);
    expect(log).toHaveBeenLastCalledWith('Got 2 clubs.');
    await player.get('9 clubs');
    expect(player.itemCount('club')).toBe(5);
    expect(room.count('club')).toBe(0);
    expect(log).toHaveBeenLastCalledWith('Got 3 clubs.');
});

test('counted pickups respect capacity and reject invalid quantities', async () => {
    const { player, room, item, log } = await setup();
    player.inventory.add(item('load', 27));
    room.add(item('spiked club', 1, 4));
    for (const count of ['0', '-1', '1.5', '9007199254740992']) {
        await player.get(count + ' spiked clubs');
        expect(room.count('spiked club')).toBe(4);
    }
    await player.get('2 spiked clubs');
    expect(player.itemCount('spiked club')).toBe(1);
    expect(room.count('spiked club')).toBe(3);
    expect(log).toHaveBeenLastCalledWith("You can't carry any more.");
});
