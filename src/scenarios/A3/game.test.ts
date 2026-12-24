import type { WebSocket } from "ws";
import { A3 } from "./game.js";
import { rooms } from "./map.js";

beforeEach(() => {
    let seed = 1;
    jest.spyOn(Math, "random").mockImplementation(() => {
        seed = (seed * 16807) % 2147483647;
        return seed / 2147483647;
    });
});
afterEach(() => {
    jest.restoreAllMocks();
});

async function play(keys: string[] = [], pet = "") {
    let saved: object | null = null;
    const game = new A3(
        { send() {} } as unknown as WebSocket,
        async (_, data) => {
            saved = structuredClone(data);
        },
        async () => structuredClone(saved),
    );
    const text: string[] = [];
    let queue = ["Enter", "Wren", ...keys, "Enter", "Enter", ...(pet ? ["Pip", "y"] : []), "y"];
    game.print = (str = "") => {
        text.push(str);
    };
    game.getKey = game.input = async () => {
        if (!queue.length) throw new Error("Unexpected prompt: " + text.slice(-3).join(" "));
        return queue.shift()!;
    };
    game.pause = async () => {};
    game.optionBox = async () => 1;
    await game.BeginGame();
    async function command(cmd: string, ...answers: string[]) {
        text.length = 0;
        queue = [cmd, ...answers, ...Array(30).fill("")];
        await game.A3Main();
        return text.join(" ");
    }
    return { game, command };
}

test.each([
    { keys: ["ArrowUp"], name: "thief", hp: 35, item: "short bow", pet: "ferret" },
    { keys: [], name: "fighter", hp: 50, item: "shortsword", pet: "" },
    { keys: ["ArrowDown"], name: "spellcaster", hp: 30, item: "mana draught", pet: "owl" },
    { keys: ["ArrowDown", "ArrowDown"], name: "cleric", hp: 35, item: "healing potion", pet: "" },
])("$name starts on Cherry Street with original equipment", async ({ keys, name, hp, item, pet }) => {
    const { game } = await play(keys, pet);
    expect(game.state).toMatchObject({ class: name, hp, r: 13 });
    expect(game.state.desc[13]).toBe("Cherry Street");
    expect(game.InvOBJ(item)).toBe(1);
    expect(game.state.pet[0].pettype).toBe(pet);
    if (pet) expect(game.state.pet[0].name).toBe("Pip");
});

test("fight the dog and claim the watchman's reward only once", async () => {
    const { game, command } = await play();
    expect(game.Check(26)).toBe(0);
    for (const cmd of ["wield shortsword", "w", "w", "w", "talk watchman", "n", "n", "e"]) await command(cmd);
    expect(game.state.b[100]).toBe(0);
    expect(game.state.xp).toBeGreaterThan(0);
    for (const cmd of ["w", "s", "s"]) await command(cmd);
    const before = game.state.gp;
    await command("talk watchman");
    expect(game.state.gp).toBe(before + 100);
    expect(game.Check(26)).toBe(1);
    await command("talk watchman");
    expect(game.state.gp).toBe(before + 100);
});

test("save and restore the room, items, and mutable world", async () => {
    const { game, command } = await play();
    await command("i");
    expect(game.InvOBJ("Adilon's Colorful History", -485)).toBe(1);
    await command("drop club");
    expect(game.InvOBJ("club")).toBe(0);
    game.state.flags[4] = -1;
    await command("save");
    await command("get club");
    expect(game.InvOBJ("club")).toBe(1);
    await command("west");
    expect(game.state.r).toBe(12);
    game.state.flags[4] = 0;
    await command("load", "Wren");
    expect(game.state.r).toBe(13);
    expect(game.state.flags[4]).toBe(-1);
    expect(game.InvOBJ("club", 13)).toBe(1);
});

test("all original room records load with their directional exits", async () => {
    const {
        game: { state },
    } = await play();
    expect(rooms).toHaveLength(545);
    for (const [id, n, e, s, w, landmark, description] of rooms) {
        expect([state.no[id], state.ea[id], state.so[id], state.we[id], state.i[id], state.desc[id]]).toEqual([
            n,
            e,
            s,
            w,
            landmark,
            description,
        ]);
    }
});

test("mana recovery does not stall at intermediate maximum MP", async () => {
    const { game } = await play();
    for (const mmp of [17, 25, 30, 33]) {
        Object.assign(game.state, { mp: 6, mmp });
        game.AutoHeal();
        expect(game.state.mp).toBe(7);
    }
    expect(game.state.b.slice(89, 99).every(Number.isInteger)).toBe(true);
});

test("first armor purchase works before opening inventory", async () => {
    const { game, command } = await play();
    Object.assign(game.state, { r: 29, gp: 500 });
    await command("buy chain mail");
    expect(game.state).toMatchObject({ acn: "chain mail", gp: 0, acpd: 28 });
});

test("a mixing pot returns exactly the deposit and restores inventory weight", async () => {
    const { game, command } = await play();
    const s = game.state;
    Object.assign(s, { r: 19, gp: 100 });
    const weight = s.allinv;
    await command("add bag of gold");
    expect(s.gp).toBe(0);
    await command("get bag of gold");
    expect(s.gp).toBe(100);
    await command("add bag of gold");
    await command("add club");
    expect(s.allinv).toBeLessThan(weight);
    await command("mix potion");
    expect(s.gp).toBe(100);
    expect(s.allinv).toBeCloseTo(weight);
});

test("the lemon and both potion recipes cure Governor Foot, including across reload", async () => {
    const { game, command } = await play();
    const s = game.state;
    Object.assign(s, { r: 348, gp: 100 });
    await game.NewPlayerCondition("draught of truth");
    expect(await command("e")).toContain("A Granite Statue of Death");
    expect(await command("get lemon")).toContain("Paradise will now open");
    expect(s.flags[19]).toBe(-1);
    s.r = 19;
    for (const ingredient of [
        "water",
        "acid",
        "spritzer hair",
        "spritzer hair",
        "barley mead",
        "clover leaf",
        "jespridge horn",
        "ochre stone",
    ]) {
        await game.CreateOBJ(-1, ingredient);
    }
    for (const ingredient of ["water", "acid", "bag of gold", "spritzer hair"]) await command("add " + ingredient);
    await command("mix potion");
    expect(game.InvOBJ("gold potion")).toBe(1);
    for (const ingredient of [
        "gold potion",
        "barley mead",
        "clover leaf",
        "jespridge horn",
        "ochre stone",
        "spritzer hair",
    ])
        await command("add " + ingredient);
    await command("squeeze lemon");
    await command("mix potion");
    expect(game.InvOBJ("draught of paradise")).toBe(1);
    s.r = 33;
    await game.Governor();
    expect(await command("talk governor", "y")).toContain("governor is healed");
    expect(game.InvOBJ("draught of paradise")).toBe(0);
    await command("save");
    s.flags[17] = 0;
    await command("load", "Wren");
    expect(s.flags[17]).toBe(-1);
    expect(s.flags[3]).toBe(0);
    expect(s.b[72]).toBe(0);
});

test("the northern road, gatekeeper, bridge and tower form a traversable route", async () => {
    const { game, command } = await play();
    const s = game.state;
    // Isolate exit and key logic from late-game leveling and random damage.
    Object.assign(s, { r: 134, attack: 10000, coor: 10000, hp: 5000, mhp: 5000, msp: 500, sp: 500 });
    await command("wield shortsword");
    for (const dir of "nnnnnnwwneeesennnwwwwwwn") await command(dir);
    expect(s.r).toBe(538);
    expect(s.b[99]).toBe(0);
    expect(await command("n")).toContain("gate is locked");
    expect(s.r).toBe(538);
    await command("get gate key");
    await command("open gate");
    expect(s.flags[28]).toBe(-1);
    game.BadSetup();
    expect(s.b[99]).toBe(0);
    for (const dir of "nnn") await command(dir);
    expect(s.r).toBe(541);
    await command("climb ladder");
    await command("n");
    expect(s.r).toBe(543);
    for (const dir of ["s", "down", "w", "s"]) await command(dir);
    expect(s.r).toBe(545);
});
