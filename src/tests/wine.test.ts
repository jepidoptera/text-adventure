import { A2D } from '../scenarios/A2D/game.js';
import { items } from '../scenarios/A2D/items.js';
import { Player } from '../scenarios/A2D/player.js';

test.each([
    ['flask_of_wine', 75, 32, 62],
    ['flask_of_wine', 215, 0, 86],
    ['flask_of_wine', 215, 200, 215],
    ['flask_of_wine', 215, 215, 215],
    ['keg_of_wine', 215, 0, 215],
    ['keg_of_wine', 215, 70, 215],
    ['keg_of_wine', 215, 215, 215],
] as const)('%s with max BP %i restores %i to %i', async (key, maximum, before, after) => {
    const game = new A2D({ send() {} } as any, async () => {}, async () => null);
    const player = new Player('Tester', 'spellcaster', game);
    player.base_stats.max_mp = maximum;
    player.mp = before;
    await items[key](game).drink(player);
    expect(player.mp).toBe(after);
});
