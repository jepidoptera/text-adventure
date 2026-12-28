import { A2D } from '../scenarios/A2D/game.js';
import { Player } from '../scenarios/A2D/player.js';
import { Container } from '../game/item.js';

test('explicit zero never adds, removes, transfers, or acquires an item', async () => {
    const game = new A2D({ send() {} } as any, async () => {}, async () => null);
    const player = new Player('Tester', 'spellcaster', game);
    player.items = [];
    const inventory = player.inventory;
    const other = new Container();
    const gold = game.addItem({ name: 'gold', quantity: 57, container: inventory })!;
    const acquire = jest.spyOn(gold, 'acquire');
    other.add(gold, 0);
    inventory.add(gold, 0);
    inventory.remove('gold', 0);
    inventory.remove(gold, 0);
    await player.removeItem('gold', 0);
    await player.giveItem(gold, 0);
    await player.giveItem('keg_of_wine', 0);
    game.addItem({ name: 'keg_of_wine', quantity: 0, container: inventory });
    expect(inventory.transfer(gold, other, 0)).toBeUndefined();
    expect(other.items).toHaveLength(0);
    expect(inventory.items).toHaveLength(1);
    expect(inventory.count('gold')).toBe(57);
    expect(acquire).not.toHaveBeenCalled();

    inventory.remove('gold');
    expect(inventory.count('gold')).toBe(56);
    inventory.transfer(gold, other);
    expect(other.count('gold')).toBe(56);
    other.remove(other.item('gold')!);
    expect(other.count('gold')).toBe(0);
});

beforeEach(() => { jest.useFakeTimers(); });
afterEach(() => { jest.useRealTimers(); });

test('a single weapon swaps hands in both directions with ordinary wield messages', async () => {
    const game = new A2D({ send() {} } as any, async () => {}, async () => null);
    const player = game.player = new Player('Tester', 'spellcaster', game);
    player.base_stats.strength = 14;
    for (const name of ['mace', 'spear'] as const) game.addItem({ name, container: player.inventory });
    await player.equip('mace', 'right hand');
    await player.equip('spear', 'left hand');
    const log = player.print = jest.fn();
    await player.equip('mace', 'left hand');
    expect(player.equipment['left hand']?.name).toBe('mace');
    expect(player.equipment['right hand']?.name).toBe('spear');
    await player.equip('mace', 'right hand');
    expect(player.equipment['right hand']?.name).toBe('mace');
    expect(player.equipment['left hand']?.name).toBe('spear');
    expect(player.inventory.count('mace') + player.inventory.count('spear')).toBe(0);
    expect(log.mock.calls).toEqual([
        ['mace was successfully left-wielded.'], ['spear was successfully wielded.'],
        ['mace was successfully wielded.'], ['spear was successfully left-wielded.'],
    ]);
});

test('a bare hand gets its own fist and a spare weapon takes priority over swapping', async () => {
    const game = new A2D({ send() {} } as any, async () => {}, async () => null);
    const player = game.player = new Player('Tester', 'spellcaster', game);
    player.base_stats.strength = 14;
    game.addItem({ name: 'mace', container: player.inventory });
    await player.equip('mace', 'right hand');
    await player.equip('mace', 'left hand');
    expect(player.equipment['right hand']).toBe(player.right_fist);
    game.addItem({ name: 'mace', container: player.inventory });
    await player.equip('mace', 'right hand');
    expect(player.equipment['left hand']?.name).toBe('mace');
    expect(player.equipment['right hand']?.name).toBe('mace');
    expect(player.inventory.count('mace')).toBe(0);
});

test.each(['swap', 'unequip', 'remove'])('Nature ring %s respects hunger and lower caps', async action => {
    const game = new A2D({ send() {} } as any, async () => {}, async () => null);
    const player = game.player = new Player('Tester', 'spellcaster', game);
    player.base_stats.max_hp = 70;
    player.base_stats.max_sp = 50;
    player.hunger = 0;
    game.addItem({ name: 'ring_of_nature', container: player.inventory });
    game.addItem({ name: 'ring_of_stone', container: player.inventory });
    await player.equip('ring of nature', 'ring');
    player.hp = player.max_hp;
    player.sp = player.max_sp;
    expect([player.hp, player.sp]).toEqual([105, 75]);
    player.hunger = 15.5;
    if (action === 'swap') await player.equip('ring of stone', 'ring');
    if (action === 'unequip') await player.unequip('ring of nature');
    if (action === 'remove') await player.removeItem('ring of nature');
    expect([player.hp, player.sp]).toEqual([70, 46]);
    if (action === 'swap') {
        await player.equip('ring of nature', 'ring');
        expect([player.hp, player.sp]).toEqual([70, 46]);
    }
});

test('swapping a stacked weapon and wielding it offhand preserves the total', async () => {
    const game = new A2D({ send() {} } as any, async () => {}, async () => null);
    const player = game.player = new Player('Tester', 'spellcaster', game);
    player.base_stats.strength = 14;
    game.addItem({ name: 'mace', quantity: 8, container: player.inventory });
    game.addItem({ name: 'spear', container: player.inventory });
    await player.equip('mace', 'right hand');
    expect(player.equipment['right hand']?.quantity).toBe(1);
    expect(player.inventory.count('mace')).toBe(7);
    await player.equip('spear', 'right hand');
    expect(player.inventory.count('mace')).toBe(8);
    await player.equip('mace', 'left hand');
    expect(player.inventory.count('mace')).toBe(7);
    expect(player.equipment['left hand']).not.toBe(player.inventory.item('mace'));
    await player.unequip('mace');
    expect(player.inventory.count('mace')).toBe(8);
});
