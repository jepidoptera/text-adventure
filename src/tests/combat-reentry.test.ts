import { A2D } from '../scenarios/A2D/game.js';
import { Player } from '../scenarios/A2D/player.js';

afterEach(() => { jest.useRealTimers(); });

test.each(['sift', 'mutant hedgehog', 'bandit'] as const)(
    '%s restarts combat after the player leaves and returns',
    async key => {
        jest.useFakeTimers();
        const game = new A2D({ send() {} } as any, async () => {}, async () => null);
        await game.loadScenario({ locations: {
            1: { name: 'camp', adjacent: { east: 2 } },
            2: { name: 'arena', adjacent: { west: 1 } }
        }, flags: {} });
        const player = game.player = new Player('tester', 'spellcaster', game);
        await player.relocate(game.find_location('1'));
        const enemy = game.addCharacter({ key, location: '2' })!;
        await player.go('east');
        expect(enemy.attackTarget).toBe(player);
        await player.go('west');
        expect(enemy.attackTarget).toBeNull();
        expect(player.attackTarget).toBeNull();
        expect(enemy.hasTimer('attack')).toBeUndefined();
        expect(player.hasTimer('attack')).toBeUndefined();
        await enemy.idle();
        await player.go('east');
        expect(enemy.attackTarget).toBe(player);
        expect(player.attackTarget).toBe(enemy);
        for (const actor of [player, enemy]) {
            expect(actor.fighting).toBe(true);
            expect(actor.reactionQueue.filter(r => r.command === 'attack')).toHaveLength(1);
        }
    }
);
