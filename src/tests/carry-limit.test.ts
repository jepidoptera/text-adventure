import { A2D } from '../scenarios/A2D/game.js';
import { Player } from '../scenarios/A2D/player.js';
import { Item } from '../game/item.js';

async function setup() {
    const game = new A2D({ send() {} } as any, async () => {}, async () => null);
    await game.loadScenario({ locations: { 1: { name: 'camp', adjacent: {} } }, flags: {} });
    const player = game.player = new Player('tester', 'spellcaster', game);
    player.base_stats.strength = 14;
    player.inventory.items = [];
    const room = game.find_location('1')!;
    player.location = room;
    const log = player.print = jest.fn();
    const item = (name: string, size: number, quantity = 1) => new Item({ game, name, size, quantity });
    return { game, player, room, log, item };
}

beforeEach(() => { jest.useFakeTimers(); });
afterEach(() => { jest.useRealTimers(); });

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
