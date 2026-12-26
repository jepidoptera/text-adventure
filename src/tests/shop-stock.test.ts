import { A2D } from '../scenarios/A2D/game.js';
import { Player } from '../scenarios/A2D/player.js';

test.each(['0', '00', '0.5', '1x', '1', '2'])('buying a keg with input %s and 57 GP', async input => {
    const game = new A2D({ send() {} } as any, async () => {}, async () => null);
    jest.spyOn(game, 'input').mockResolvedValue(input);
    const shop = game.addCharacter({ key: 'grocer', location: 'test' })!;
    const buyer = new Player('Tester', 'spellcaster', game);
    buyer.items = [];
    await buyer.giveItem('gold', 57);
    const output = jest.fn();
    shop.print = output;
    await shop.interactions.get('buy')!(buyer, 'keg of wine');
    const purchased = input === '1' ? 1 : 0;
    expect(buyer.itemCount('gold')).toBe(57 - 45 * purchased);
    expect(buyer.itemCount('keg of wine')).toBe(purchased);
    expect(output.mock.calls.filter(([line]) => line.startsWith('Bought '))).toHaveLength(purchased);
});

test('a letter at the pawn prompt leaves the transaction untouched', async () => {
    const game = new A2D({ send() {} } as any, async () => {}, async () => null);
    const shop = game.addCharacter({ key: 'toothless_man', location: 'test' })!;
    const seller = game.addCharacter({ key: 'grocer', location: 'test' })!;
    seller.giveItem('mace', 2);
    const gold = seller.itemCount('gold');
    jest.spyOn(game, 'input').mockResolvedValue('i');
    const output = jest.fn();
    shop.print = output;
    await shop.interactions.get('pawn')!(seller, 'mace');
    expect(output).toHaveBeenLastCalledWith('type a number.');
    expect(seller.itemCount('mace')).toBe(2);
    expect(seller.itemCount('gold')).toBe(gold);
});

test.each([null, 1, 'unlimited'])('grocer stock survives JSON reload from %s', value => {
    const game = new A2D({ send() {} } as any, async () => {}, async () => null);
    const data = JSON.parse(JSON.stringify(game.addCharacter({ key: 'grocer', location: 'test' })!.save()));
    const ration = (items: any[]) => items.find(item => item.key === 'full_ration');
    expect(ration(data.items).quantity).toBe('unlimited');
    ration(data.items).quantity = value;
    data.items.push({ key: 'mace', quantity: 1 });
    const merchant = game.addCharacter({ key: 'grocer', location: 'test', ...data })!;
    expect(merchant.itemCount('full ration')).toBe(Infinity);
    expect(merchant.itemCount('mace')).toBe(1);
    expect(ration(JSON.parse(JSON.stringify(merchant.save())).items).quantity).toBe('unlimited');
});

test.each(['mighty_gigasarm', 'mighty_excalabor'] as const)('%s is protected until its own mission is complete', async key => {
    const game = new A2D({ send() {} } as any, async () => {}, async () => null);
    const shop = game.addCharacter({ key: 'toothless_man', location: 'test' })!;
    const seller = game.addCharacter({ key: 'grocer', location: 'test' })!;
    await seller.giveItem(key);
    const name = key.replace('_', ' ');
    const input = jest.spyOn(game, 'input').mockResolvedValue('1');
    const print = shop.print = jest.fn();
    game.flags.orc_mission = true;
    game.flags.orc_mission_complete = key === 'mighty_gigasarm';
    game.flags.ierdale_mission = key === 'mighty_excalabor' ? 'finished' : 'yes';
    const pawn = () => shop.interactions.get('pawn')!(seller, name);
    await pawn();
    expect(print.mock.calls).toEqual([['no.']]);
    expect(input).not.toHaveBeenCalled();
    expect(seller.has(name)).toBe(true);
    game.flags.ierdale_mission = 'finished';
    game.flags.orc_mission_complete = true;
    await pawn();
    expect(input).toHaveBeenCalledTimes(1);
    expect(seller.has(name)).toBe(false);
});
