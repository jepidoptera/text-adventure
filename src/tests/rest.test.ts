import { A2D } from '../scenarios/A2D/game.js';
import { Player } from '../scenarios/A2D/player.js';
import { Character } from '../game/character.js';
import { Location } from '../game/location.js';
import { getBuff } from '../scenarios/A2D/buffs.js';

describe('rest in the normal world loop', () => {
    beforeEach(() => { jest.useFakeTimers(); });
    afterEach(() => {
        jest.restoreAllMocks();
        jest.useRealTimers();
    });

    function setup() {
        const game = new A2D({ send: jest.fn() } as any, async () => {}, async () => null);
        const stop = new Error('back at prompt');
        game.input = jest.fn().mockResolvedValueOnce('rest').mockRejectedValue(stop);
        const player = game.player = new Player('Tester', 'spellcaster', game);
        const npc = new Character({ key: 'watcher', name: 'watcher', game });
        const room = new Location({ key: '1', name: 'camp', game, characters: [player, npc] });
        jest.spyOn(game, 'characters', 'get').mockReturnValue(room.characters);
        npc.location = player.location = room;
        player.sp = 0;
        player.flags.assistant = false;
        const recover = jest.spyOn(player, 'autoheal');
        return { game, player, npc, recover, stop };
    }

    test('ten NPC turns, one recovery, no extra player time even if passive healing was due', async () => {
        const { game, player, npc, recover, stop } = setup();
        player.healed = false;
        const turns = jest.spyOn(npc, 'turn').mockImplementation(async () => {
            expect(recover).not.toHaveBeenCalled();
        });
        await expect(game.main()).rejects.toBe(stop);
        expect(turns).toHaveBeenCalledTimes(10);
        expect(recover).toHaveBeenCalledTimes(1);
        expect(player.sp).toBeGreaterThan(0);
        expect(player.time).toBe(player.speed);
        expect(player.resting).toBe(false);
    });

    test('ten poison hits precede recovery, short buffs expire and longer ones lose exactly ten turns', async () => {
        const { game, player, recover, stop } = setup();
        jest.spyOn(game, 'pause').mockResolvedValue(undefined);
        player.base_stats.max_hp = player.hp = 200;
        const hurt = jest.spyOn(player, 'hurt');
        await player.addBuff(getBuff('poison')({ power: 12, duration: 120 }));
        await player.addBuff(getBuff('shield')({ power: 30, duration: 55 }));
        await player.addBuff(getBuff('bloodlust')({ power: 20, duration: 130 }));
        await expect(game.main()).rejects.toBe(stop);
        expect(hurt).toHaveBeenCalledTimes(10);
        expect(hurt.mock.invocationCallOrder[9]).toBeLessThan(recover.mock.invocationCallOrder[0]);
        expect(player.hp).toBeLessThan(200);
        expect(player.getBuff('poison')?.duration).toBe(20);
        expect(player.getBuff('shield')).toBeUndefined();
        expect(player.getBuff('bloodlust')?.duration).toBe(30);
    });

    test('lethal poison ends rest before healing or further turns', async () => {
        const { game, player, recover, stop } = setup();
        jest.spyOn(game, 'pause').mockResolvedValue(undefined);
        jest.spyOn(game, 'getKey').mockRejectedValue(stop);
        player.hp = 1;
        const hurt = jest.spyOn(player, 'hurt');
        await player.addBuff(getBuff('poison')({ power: 5, duration: 50 }));
        await expect(game.main()).rejects.toBe(stop);
        expect(player.dead).toBe(true);
        expect(player.resting).toBe(false);
        expect(hurt).toHaveBeenCalledTimes(1);
        expect(recover).not.toHaveBeenCalled();
    });

    test.each([1, 5, 10])('attack on turn %i interrupts before recovery', async turn => {
        const { game, player, npc, recover, stop } = setup();
        await player.addBuff(getBuff('shield')({ power: 20, duration: 120 }));
        let turns = 0;
        jest.spyOn(npc, 'turn').mockImplementation(async () => {
            if (++turns === turn) await npc.fight(player);
        });
        await expect(game.main()).rejects.toBe(stop);
        expect(turns).toBe(turn);
        expect(player.getBuff('shield')?.duration).toBe(120 - turn * 10);
        expect(player.resting).toBe(false);
        expect(player.attackTarget).toBe(npc);
        expect(recover).not.toHaveBeenCalled();
    });

    test('a direct attack that misses still wakes the player', async () => {
        const { game, player, npc, recover, stop } = setup();
        jest.spyOn(player, 'evasion', 'get').mockReturnValue(Infinity);
        const turns = jest.spyOn(npc, 'turn').mockImplementation(async () => {
            await npc.attack(player, 'club', { blunt: 5 });
        });
        const hp = player.hp;
        await expect(game.main()).rejects.toBe(stop);
        expect(turns).toHaveBeenCalledTimes(1);
        expect(player.hp).toBe(hp);
        expect(recover).not.toHaveBeenCalled();
    });

    test('cannot start resting in combat', async () => {
        const { player, npc, recover } = setup();
        await player.fight(npc);
        await player.execute({ command: 'rest', time: 0 });
        expect(player.resting).toBe(false);
        expect(recover).not.toHaveBeenCalled();
    });

    test('an older passive timer cannot expire the fresh rest cooldown', async () => {
        const { game, player, stop } = setup();
        jest.advanceTimersByTime(24000);
        await expect(game.main()).rejects.toBe(stop);
        jest.advanceTimersByTime(1000);
        expect(player.healed).toBe(true);
        jest.advanceTimersByTime(24000);
        expect(player.healed).toBe(false);
    });
});
