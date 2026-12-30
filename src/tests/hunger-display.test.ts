import { A2D } from '../scenarios/A2D/game.js';
import { Player } from '../scenarios/A2D/player.js';
import { getBuff } from '../scenarios/A2D/buffs.js';

beforeEach(() => { jest.useFakeTimers(); });
afterEach(() => { jest.useRealTimers(); });

test('standalone hunger messages become more frequent as hunger rises and stop after eating', () => {
    const game = new A2D({ send() {} } as any, async () => {}, async () => null);
    const print = jest.spyOn(game, 'print');
    const player = game.player = new Player('Tester', 'spellcaster', game);
    player.hunger = 0;
    const full = player.max_sp;
    for (const [fraction, interval] of [[0.3, 12], [0.5, 8], [0.65, 5], [0.9, 3], [1, 2]]) {
        player.hunger = full * fraction;
        print.mockClear();
        for (let i = 1; i < interval; i++) player.showHungerWarning();
        expect(print).not.toHaveBeenCalled();
        player.showHungerWarning();
        expect(print.mock.calls).toEqual([[expect.stringMatching(/^[a-zA-Z .!]+$/)]]);
    }
    player.hunger = 0;
    print.mockClear();
    for (let i = 0; i < 20; i++) player.showHungerWarning();
    expect(print).not.toHaveBeenCalled();
});

test('buffs shows applied defense, additive bonuses and the next poison payout', async () => {
    const game = new A2D({ send() {} } as any, async () => {}, async () => null);
    const print = jest.spyOn(game, 'print');
    const player = game.player = new Player('Tester', 'spellcaster', game);
    const shield = getBuff('shield')({power: 20, duration: 60});
    const rage = getBuff('bloodlust')({power: 15, duration: 60});
    const poison = getBuff('poison')({power: 9, duration: 90});
    await player.addBuff(shield);
    await player.addBuff(rage);
    await player.addBuff(poison);
    const hurt = jest.spyOn(player, 'hurt').mockResolvedValue(undefined);
    for (let i = 0; i < 5; i++) {
        await shield.turn();
        await rage.turn();
        await poison.turn();
    }
    await player.checkBuffs();
    expect(print).toHaveBeenCalledWith('<brightcyan>Shield: 19');
    expect(shield.display(true)).toContain('Shield: +19 defense');
    expect(print).toHaveBeenCalledWith(expect.stringContaining('Bloodlust: +14 strength, +3.44 coordination'));
    expect(print).toHaveBeenCalledWith('<green>Poison: 9');
    expect(poison.display(true)).toContain('Poison: -9 HP next hit');
    for (let i = 0; i < 5; i++) await poison.turn();
    expect(Math.ceil((hurt.mock.calls[0][0] as {poison: number}).poison)).toBe(9);
    expect(poison.display()).toBe('<green>Poison: 8');
    expect(poison.display(true)).toContain('-8 HP next hit');
});

test('Bloodlust refreshes both bonuses without stacking or spending BP on a weaker cast', async () => {
    const game = new A2D({ send() {} } as any, async () => {}, async () => null);
    const player = game.player = new Player('Tester', 'spellcaster', game);
    player.abilities.bloodlust = 3;
    player.base_stats.magic_level = 38;
    player.mp = 0;
    await player.spell('bloodlust');
    expect(player.getBuff('bloodlust')).toBeUndefined();
    player.mp = 6;
    await player.spell('bloodlust');
    expect(player.mp).toBe(0);
    const partial = player.getBuff('bloodlust')!;
    expect(partial.duration).toBe(30);
    player.mp = 12;
    await player.spell('bloodlust');
    const full = player.getBuff('bloodlust')!;
    expect(full.duration).toBe(60);
    expect(full.power).toBeCloseTo(partial.power * 2);
    const bonuses = { ...full.plus };
    for (let i = 0; i < 30; i++) await full.turn();
    player.mp = 1;
    await player.spell('bloodlust');
    expect(player.mp).toBe(1);
    expect(player.getBuff('bloodlust')?.duration).toBe(30);
    player.mp = 20;
    await player.spell('bloodlust');
    expect(player.mp).toBe(8);
    const refreshed = player.getBuff('bloodlust')!;
    expect(refreshed.duration).toBe(60);
    expect(refreshed.plus).toEqual(bonuses);
    expect(refreshed.plus.strength).toBe(32);
    expect(refreshed.plus.coordination).toBeCloseTo(7.77);
});

test('recasting Master Shield restores its full defense and duration for only the elapsed cost', async () => {
    const game = new A2D({ send() {} } as any, async () => {}, async () => null);
    const player = game.player = new Player('Tester', 'spellcaster', game);
    player.abilities.shield = 7;
    player.base_stats.magic_level = 38;
    player.mp = 255;
    await player.spell('shield');
    const original = player.getBuff('shield')!;
    expect(player.mp).toBe(235);
    for (let i = 0; i < 80; i++) await original.turn();
    expect(original.duration).toBe(20);
    expect(original.plus.defense?.sharp).toBeLessThan(25);
    player.mp = 15;
    await player.spell('shield');
    expect(player.mp).toBe(15);
    expect(player.getBuff('shield')?.duration).toBe(20);
    player.mp = 255;
    await player.spell('shield');
    const refreshed = player.getBuff('shield')!;
    expect(player.mp).toBe(239);
    expect(refreshed.duration).toBe(100);
    expect(refreshed.plus.defense?.sharp).toBe(97);
    expect(refreshed.display()).toBe('<brightcyan>Shield: 97');
    for (let i = 0; i < 10; i++) await refreshed.turn();
    expect(refreshed.display(true)).toContain('+88 defense (9 turns)');
});

test('shield defenses follow rounded power until expiration', async () => {
    const game = new A2D({ send() {} } as any, async () => {}, async () => null);
    const player = game.player = new Player('Tester', 'spellcaster', game);
    const shield = getBuff('shield')({power: 19.8, duration: 60});
    await player.addBuff(shield);
    for (let tick = 0; tick < 60; tick++) {
        const value = Math.ceil(shield.power);
        expect(shield.plus.defense).toEqual({
            magic: value, fire: value, electric: value, blunt: value,
            sharp: value, cold: value, sonic: value
        });
        expect(shield.display()).toBe(`<brightcyan>Shield: ${value}`);
        expect(shield.display(true)).toContain(`+${value} defense`);
        await shield.turn();
    }
    expect(player.getBuff('shield')).toBeFalsy();
});

test('buffs reports only the visible max SP lost to hunger', async () => {
    const game = new A2D({ send() {} } as any, async () => {}, async () => null);
    const print = jest.spyOn(game, 'print');
    const player = game.player = new Player('Tester', 'spellcaster', game);
    player.hunger = 0;
    const full = Math.ceil(player.max_sp);
    await player.checkBuffs();
    expect(print).not.toHaveBeenCalledWith(expect.stringContaining('Hunger'));
    for (const hunger of [full / 2, full * 2]) {
        player.hunger = hunger;
        await player.checkBuffs();
        expect(print).toHaveBeenCalledWith(`Hunger: -${full - Math.ceil(player.max_sp)} max SP`);
    }
});

test.each([false, true])('starvation only damages hunger beyond full stamina (Ring of Nature: %s)', async worn => {
    const game = new A2D({ send() {} } as any, async () => {}, async () => null);
    const player = game.player = new Player('Tester', 'spellcaster', game);
    player.base_stats.max_sp = 50;
    player.base_stats.strength = 10;
    if (worn) {
        await player.giveItem('ring_of_nature');
        await player.equip('ring of nature', 'ring');
    }
    const cap = worn ? 75 : 50;
    player.hp = player.max_hp;
    player.mp = player.max_mp;
    player.hunger = cap - 1;
    player.sp = player.max_sp;
    player.autoheal();
    expect(player.hunger).toBeCloseTo(cap);
    expect(player.hp).toBeCloseTo(player.max_hp);
    player.autoheal();
    expect(player.hunger).toBeCloseTo(cap + 1);
    expect(player.hp).toBeCloseTo(player.max_hp - 1);
});
