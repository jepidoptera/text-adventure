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
    expect(print).toHaveBeenCalledWith(expect.stringContaining('Shield: +19 defense'));
    expect(print).toHaveBeenCalledWith(expect.stringContaining('Bloodlust: +14 strength, +3.44 coordination'));
    expect(print).toHaveBeenCalledWith(expect.stringContaining('Poison: -9 HP next hit'));
    for (let i = 0; i < 5; i++) await poison.turn();
    expect(Math.ceil((hurt.mock.calls[0][0] as {poison: number}).poison)).toBe(9);
    expect(poison.display()).toBe('<green>Poison: 8');
    expect(poison.display(true)).toContain('-8 HP next hit');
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
