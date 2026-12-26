import { assistant } from '../scenarios/A2D/assistant.js';
import { A2D } from '../scenarios/A2D/game.js';
import { Player } from '../scenarios/A2D/player.js';

async function setup() {
    const game = new A2D({ send() {} } as any, async () => {}, async () => null);
    await game.loadScenario({ locations: { 12: { name: 'Center of Town', adjacent: {} } }, flags: {} });
    const player = game.player = new Player('Tester', 'cleric', game);
    const room = game.find_location('12')!;
    player.location = room;
    room.addCharacter(player);
    const used = player.assistantHintsUsed;
    return { game, player, room, used };
}

beforeEach(() => { jest.useFakeTimers(); });
afterEach(() => { jest.restoreAllMocks(); jest.useRealTimers(); });

test('flee takes priority, waits two checks and stops after five reminders', async () => {
    const { player, used } = await setup();
    jest.spyOn(player, 'fighting', 'get').mockReturnValue(true);
    player.hp = 5;
    assistant(player);
    expect(used).toEqual({ flee: 1 });
    assistant(player);
    assistant(player);
    expect(used.flee).toBe(1);
    assistant(player);
    expect(used.flee).toBe(2);
    for (let i = 0; i < 20; i++) assistant(player);
    expect(used.flee).toBe(5);
});

test('a new cleric gets newbie and offhand advice in combat without prior hints', async () => {
    const { player, used } = await setup();
    jest.spyOn(player, 'fighting', 'get').mockReturnValue(true);
    for (let i = 0; i < 3; i++) assistant(player);
    expect(used['cast newbie']).toBe(1);
    expect(used['left attack']).toBe(1);
    player.abilities.bolt = 1;
    for (let i = 0; i < 5; i++) assistant(player);
    expect(used['cast newbie']).toBe(1);
    expect(used['cast spell']).toBeGreaterThan(0);
});

test('equipment counts actual gear and colonel advice requires a living colonel', async () => {
    const { player, game, room, used } = await setup();
    for (let i = 0; i < 6; i++) assistant(player);
    expect(used['check equipment']).toBeUndefined();
    expect(used.arach1).toBeUndefined();
    player.equipment['right hand'] = player.item('club')!;
    for (let i = 0; i < 5; i++) assistant(player);
    expect(used['check equipment']).toBe(1);
    const colonel = game.addCharacter({ key: 'colonel_arach', location: room })!;
    colonel.hp = 0;
    assistant(player);
    expect(used.arach1).toBeUndefined();
    colonel.hp = 10;
    assistant(player);
    expect(used.arach1).toBe(1);
});
