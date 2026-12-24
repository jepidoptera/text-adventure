import { A2D } from '../scenarios/A2D/game.js';
import { Player } from '../scenarios/A2D/player.js';
import { Location } from '../game/location.js';

test('a lone bandit initiates combat when a neutral spellcaster enters', async () => {
    jest.useFakeTimers();
    try {
        const game = new A2D({ send() {} } as any, async () => {}, async () => null);
        const player = game.player = new Player('Tester', 'spellcaster', game);
        const bandit = game.characterTemplates.bandit(game);
        const room = new Location({ key: '1', name: 'Path of Nod', game, characters: [bandit] });
        bandit.location = room;
        await player.relocate(room);
        expect(bandit.attackTarget === player).toBe(true);
        expect(Boolean(player.fighting)).toBe(true);
    } finally {
        jest.useRealTimers();
    }
});
