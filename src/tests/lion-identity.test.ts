import { A2D } from '../scenarios/A2D/game.js';
import { pronouns } from '../game/character.js';

test.each(['lion', 'lioness'])('%s keeps its combat identity through repeated loads', name => {
    const game = new A2D({ send() {} } as any, async () => {}, async () => null);
    let lion = game.addCharacter({ key: 'lion', name, location: 'test' })!;
    for (const roll of [0, 0.99]) {
        const data = lion.save();
        const random = jest.spyOn(Math, 'random').mockReturnValue(roll);
        try {
            lion = game.addCharacter({ key: 'lion', location: 'test', ...data })!;
        } finally {
            random.mockRestore();
        }
        expect(lion.name).toBe(name);
        expect(lion.fight_description).toBe(name);
        expect(lion.pronouns).toEqual(name === 'lioness' ? pronouns.female : pronouns.male);
    }
});
