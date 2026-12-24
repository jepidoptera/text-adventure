import { A2D } from '../scenarios/A2D/game.js';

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
