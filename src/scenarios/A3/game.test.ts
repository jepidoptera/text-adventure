import type { WebSocket } from "ws";
import { Character } from "../../game/character.js";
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

test.each(["attack", "fight", "get"])("%s requires a target", async verb => {
    const { command } = await play();
    expect(await command(verb)).toContain("You'll have to be more specific.");
});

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
    // Keep roaming clubmen out of the reward test. Group combat is covered separately.
    for (const slot of [16, 17, 18]) game.state.b[slot] = 0;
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

test("quest characters restore their scripts without reviving the dog or paying twice", async () => {
    const {game, command} = await play();
    const s = game.state;
    for (const slot of [16, 17, 18]) s.b[slot] = 0;
    const watchman = game.scriptedCharacter(73)!;
    const dog = game.scriptedCharacter(100)!;
    expect(watchman).toBeInstanceOf(Character);
    expect(dog).toBeInstanceOf(Character);
    expect(game.characters).toEqual(expect.arrayContaining([watchman, dog]));
    const talk = jest.spyOn(watchman, "talk");
    for (const cmd of ["wield shortsword", "w", "w", "w"]) await command(cmd);
    expect(await command("talk watchman")).toContain("100 gp");
    expect(talk).toHaveBeenCalledWith(game.player);
    expect(await command("talk watchman")).toContain("Hurry up");
    await command("save");
    await command("load", "Wren");
    const restored = game.scriptedCharacter(100)!;
    expect(restored).not.toBe(dog);
    const death = jest.spyOn(restored, "die");
    await game.CreateOBJ(4, "chicken leg");
    for (const cmd of ["n", "n", "e"]) await command(cmd);
    expect(death).toHaveBeenCalledTimes(1);
    expect(restored.dead).toBe(true);
    expect(game.InvOBJ("chicken leg", 4)).toBe(0);
    expect(s.govcount).toBeGreaterThan(0);
    expect(s.xp).toBeGreaterThanOrEqual(50);
    for (const cmd of ["w", "s", "s", "save"]) await command(cmd);
    const before = s.gp;
    await command("load", "Wren");
    expect(game.scriptedCharacter(100)).toBeUndefined();
    await command("talk watchman");
    expect(s.gp).toBe(before + 100);
    await command("save");
    await command("load", "Wren");
    await command("talk watchman");
    expect(s.gp).toBe(before + 100);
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

test.each([false, true])("mansion rooms and nursery book (legacy save: %s)", async (legacy) => {
    const { game, command } = await play();
    const s = game.state;
    const title = "The Jespridge and the Wolf";
    s.r = 39;
    if (legacy) {
        s.no[41] = s.we[41] = 0;
        s.so[39] = 40;
        s.no[40] = 39;
        s.desc[546] = s.desc[547] = s.desc[548] = "";
        game.DelOBJ(title, -547);
        expect(game.InvOBJ(title, -547)).toBe(0);
        await command("save");
        await command("load", "Wren");
    }
    await command("w");
    expect(s.r).toBe(120);
    expect(await command("look bookshelf")).not.toContain(title);
    await command("e");
    expect(await command("s")).toContain("Foyer");
    expect(s.r).toBe(548);
    await command("s");
    expect(s.r).toBe(40);
    await command("w");
    await command("w");
    expect(s.r).toBe(546);
    await command("e");
    await command("n");
    expect(s.r).toBe(547);
    expect(await command("look bookshelf")).toContain(title);
    const story = (await command("read " + title)).replace(/\s+/g, " ");
    expect(story).toContain(`"...but I'll eat you up", said the jespridge.`);
    expect(story).toContain('"I have seven."');
    expect(story).toContain("the wolves have their forest, and the jespridge has his.");
    await command("get " + title);
    await command("save");
    await command("load", "Wren");
    expect(game.InvOBJ(title)).toBe(1);
    expect(game.InvOBJ(title, -547)).toBe(0);
    await command("s");
    expect(s.r).toBe(41);
    await command("e");
    await command("n");
    expect(s.r).toBe(548);
    await command("n");
    expect(s.r).toBe(39);
});

test("all room records load with their directional exits", async () => {
    const {
        game: { state },
    } = await play();
    expect(rooms).toHaveLength(548);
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

async function encounter(...names: string[]) {
    const { game } = await play();
    const s = game.state;
    Object.assign(s, { hp: 1000, mhp: 1000, ohoh: -1, agility: 0, coor: 0, r: 4 });
    s.b.fill(0);
    s.no[4] = 5;
    s.so[4] = 6;
    names.forEach((name, i) => {
        s.b[i + 1] = s.r;
        s.b_n[i + 1] = name;
        game.scriptedCharacter(i + 1)!.flags.angry = true;
    });
    const text: string[] = [];
    game.print = (line = "") => { text.push(line); };
    const move = jest.spyOn(game, "Move").mockResolvedValue();
    const tick = jest.spyOn(game.scheduler, "tick");
    const input = jest.spyOn(game, "input").mockRejectedValue(new Error("next prompt"));
    return { game, s, input, move, tick, text };
}

test("the dog's scheduled swing targets fresh bait instead of the player", async () => {
    const {game, s, text} = await encounter("feral dog");
    const dog = game.scriptedCharacter(1)!;
    const move = jest.spyOn(dog, "performFightMove");
    await game.CreateOBJ(4, "chicken leg");
    const hp = s.hp;
    await expect(game.Fight(1)).rejects.toThrow("next prompt");
    expect(move).toHaveBeenCalledTimes(1);
    expect(text.join(" ")).toMatch(/Snarling dog (attacks chicken leg|misses chicken bone)/);
    expect(s.hp).toBe(hp);
    expect(s).toMatchObject({sb_mhp: 50, sb_ac: 15, sb_co: 4, sb_dam: 4, sb_pdam: 9});
    expect(dog.hasTimer("attack")).toBeTruthy();
});

test("A3 schedules both attackers and checks the center before the exit", async () => {
    const {game, s, input, move, tick, text} = await encounter("clubman", "feral dog");
    s.playerPosition = "south";
    s.entrances[2] = {room: 4, position: "north"};
    input.mockResolvedValueOnce("n");
    await expect(game.Fight(1)).rejects.toThrow("next prompt");
    expect(text.join(" ")).toContain("clubman blocks your way!");
    expect(text.join(" ")).toContain("ripping jaws");
    expect(move).not.toHaveBeenCalled();
    expect(tick).toHaveBeenCalledTimes(16);
});

test("A3 checks the occupied exit even when turning straight back", async () => {
    const {game, s, input, move, tick} = await encounter("clubman");
    s.playerPosition = "north";
    s.entrances[1] = {room: 4, position: "north"};
    s.agility = 100000;
    input.mockResolvedValueOnce("north");
    await game.Fight(1);
    expect(move).toHaveBeenCalledWith(5);
    expect(tick).toHaveBeenCalledTimes(16);
});

test("A3 lets the player block an announced escape and charges five ticks", async () => {
    const {game, s, input, tick, text} = await encounter("dune dog");
    s.playerPosition = "north";
    s.ea[4] = s.we[4] = 0;
    s.coor = 10000;
    jest.mocked(Math.random).mockReturnValue(0.3);
    input.mockResolvedValueOnce("block");
    await expect(game.Fight(1)).rejects.toThrow("next prompt");
    expect(text.join(" ")).toContain("attempts to flee");
    expect(text.join(" ")).toContain("You block");
    expect(s.b[1]).toBe(4);
    expect(tick).toHaveBeenCalledTimes(6);
});

test("A3 pursuers keep their attack timer across moves without another initiative attack", async () => {
    const {game, s, input, move, text} = await encounter("clubman");
    game.scriptedCharacter(1)!.chase = true;
    s.agility = 10000;
    s.no[5] = 6;
    const costs = jest.spyOn(game.movement, "pursuitTicks").mockReturnValueOnce(5).mockReturnValueOnce(10);
    input.mockResolvedValueOnce("n").mockImplementationOnce(async () => {
        // Opening swing and one scheduled attack before the second move.
        expect(text.filter(line => line.includes("misses you"))).toHaveLength(2);
        return "n";
    });
    move.mockImplementationOnce(async room => {
        s.r = room!;
        s.playerPosition = "south";
        s.ohoh = -1;
        await game.Fight(1);
    });
    await game.Fight(1);
    expect(costs).toHaveBeenCalledTimes(2);
    expect(s.b[1]).toBe(6);
    expect(text.filter(line => line.includes("takes the initiative"))).toHaveLength(1);
    // The pursuer reached the center. The second move faces its block
    // and the next regular attack during the 15-tick crossing.
    expect(text.filter(line => line.includes("misses you"))).toHaveLength(4);
});

test("A3 completes an unopposed escape without an automatic player block", async () => {
    const {game, s, input, text, tick} = await encounter("dune dog");
    s.playerPosition = "north";
    s.ea[4] = s.we[4] = 0;
    jest.mocked(Math.random).mockReturnValue(0.3);
    input.mockResolvedValue("");
    await game.Fight(1);
    expect(s.b[1]).toBe(5);
    expect(text.join(" ")).not.toContain("You block");
    expect(tick).toHaveBeenCalledTimes(16);
});

test("all occupied slots resolve to distinct shared characters in their rooms", async () => {
    const { game } = await play();
    const s = game.state;
    for (let i = 0; i < 8; i++) {
        game.BadSetup();
        const occupied = s.b.filter((room, slot) => slot > 0 && room && s.b_n[slot] !== "x").length;
        const roster = game.characters;
        expect(roster).toHaveLength(occupied);
        expect(new Set(roster.map(npc => npc.unique_id)).size).toBe(occupied);
        for (const npc of roster) {
            expect(npc).toBeInstanceOf(Character);
            expect(npc.location?.key).toBe(String(s.b[npc.slot]));
        }
    }
    const first = game.scriptedCharacter(68)!;
    const other = game.scriptedCharacter(69)!;
    expect(first.key).toBe(other.key);
    first.hp = 1;
    first.onTimer({command: "test", time: 3});
    expect(other.hp).toBeGreaterThan(1);
    expect(other.hasTimer("test")).toBeFalsy();
});

test("Bill's introduction replaces only his slot and survives a save", async () => {
    const { game, command } = await play();
    const s = game.state;
    s.r = s.b[39];
    const other = game.scriptedCharacter(51)!;
    expect(await command("talk peasant man")).toContain("Name's Bill");
    expect(game.scriptedCharacter(39)?.name).toBe("Bill");
    expect(game.scriptedCharacter(51)).toBe(other);
    await command("save");
    await command("load", "Wren");
    expect(game.scriptedCharacter(39)?.key).toBe("bill");
    expect(await command("talk bill")).toContain("Haikus");
    expect(game.scriptedCharacter(51)?.key).toBe("peasant man");
});

test("a wandering NPC changes shared rooms through the idle hook", async () => {
    const {game} = await play();
    const s = game.state;
    const npc = game.scriptedCharacter(3)!;
    const origin = npc.location!;
    s.no[npc.room] = 4;
    jest.mocked(Math.random).mockReturnValue(0);
    await npc.idle();
    expect(npc.location?.key).toBe("4");
    expect(npc.location?.characters.includes(npc)).toBe(true);
    expect(origin.characters.includes(npc)).toBe(false);
    expect(s.entrances[3]).toEqual({room: 4, position: "south"});
});

test.each([
    {slot: 156, key: "jespridge head", second: "jespridge tail", drops: ["jespridge horn", "jespridge feather"]},
    {slot: 125, key: "potions dealer", second: "armed thug", drops: ["metal bar", "metal bar"]},
])("$key runs both death scripts and schedules its second form", async ({slot, key, second, drops}) => {
    const {game} = await play();
    const s = game.state;
    s.b.fill(0);
    s.b[slot] = s.r;
    s.b_n[slot] = key;
    s.b_t[slot] = 0;
    Object.assign(s, {hp: 10000, mhp: 10000, attack: 10000, coor: 10000, wn: "shortsword", ohoh: 0});
    jest.mocked(Math.random).mockReturnValue(0.6);
    jest.spyOn(game, "GetKey").mockResolvedValue("\r");
    jest.spyOn(game, "input").mockResolvedValue("");
    const scheduler = jest.spyOn(game.scheduler, "tick");
    const objects = jest.spyOn(game, "CreateOBJ");
    await game.Fight(slot);
    const roster = scheduler.mock.calls[0][0];
    expect(roster.every(actor => actor instanceof Character)).toBe(true);
    expect((roster[0] as Character).key).toBe(second);
    expect(roster[1]).toBe(game.player);
    expect(s.b[slot]).toBe(0);
    expect(objects.mock.calls.filter(([room]) => room === s.r).map(([, name]) => name)).toEqual(drops);
    if (slot === 125) expect(objects.mock.calls.filter(([room]) => room === 133)).toHaveLength(4);
});

test("wisp defenses reflect the player's current trance each time combat starts", async () => {
    const {game} = await play();
    const s = game.state;
    s.sb_bc = 143;
    s.sb_n = "wisp";
    await game.BadStats();
    expect(s).toMatchObject({sb_mdam: 1000, sb_ac: 1000, sb_acpd: 1000});
    s.flags[24] = -1;
    s.flags[21] = -1;
    await game.BadStats();
    expect(s).toMatchObject({sb_mdam: 10, sb_ac: 100, sb_acpd: 100});
});

test("an attack invokes the defender's shared scripts exactly once", async () => {
    const {game} = await play();
    const npc = game.scriptedCharacter(68)!;
    const attacked = jest.fn(async (_attacker: Character) => {});
    npc.onAttack(attacked);
    const s = game.state;
    s.r = npc.room;
    Object.assign(s, {attack: 10000, coor: 10000, wn: "shortsword", ohoh: 0});
    jest.mocked(Math.random).mockReturnValue(0.6);
    await game.Fight(npc.slot);
    expect(attacked).toHaveBeenCalledTimes(1);
    expect(attacked).toHaveBeenCalledWith(game.player);
});

test("NPC factories supply their own dialogue, combat hooks and spawn defaults", async () => {
    const { game } = await play();
    const makeGuard = game.characterTemplates["guard conscript"];
    const guard = makeGuard(game);
    expect(guard.hasDialog).toBe(true);
    expect(guard.max_hp).toBe(50);
    expect(guard.weaponName).toBe("shortsword");
    const say = jest.spyOn(game, "say");
    await guard.notifyAttack(game.player);
    expect(say).toHaveBeenCalledWith("guard conscript - die, traitor!");
    await guard.die(game.player);
    expect(guard.drops).toEqual(["shortsword"]);
    expect(makeGuard(game).drops).toEqual([]);

    const clubman = game.characterTemplates.clubman(game);
    await clubman.encounter(game.player);
    expect(clubman.attacking).toBe(true);
    expect(clubman.hostile).toBe(true);
    expect(game.characterTemplates["feral dog"](game).hostile).toBe(true);
});

test("alternate appearances and combat forms use the same character's state", async () => {
    const { game } = await play();
    const copy = game.characterTemplates.doppleganger(game);
    const monster = game.characterTemplates["beatific monster"](game);
    expect(copy.appearance()).toBe("doppleganger");
    game.state.trance = 6;
    expect(monster.appearance()).toBe("living statue");
    game.state.trance = 7;
    expect(monster.appearance()).toBe("");
    expect(copy.appearance()).toBe("mirror beast");
    expect(copy.alternateForm?.()).toBe("mirror beast");
});

test.each([["cougar", 50], ["wild goat", 80]] as const)("%s reacts to visible players below %i HP", async (name, hp) => {
    const { game } = await play();
    const s = game.state;
    s.b.fill(0);
    s.b[1] = s.r;
    s.b_n[1] = name;
    const fight = jest.spyOn(game, "Fight").mockResolvedValue();
    s.hp = hp;
    await game.MadCheck();
    s.hp--;
    s.invisible = 1;
    await game.MadCheck();
    expect(fight).not.toHaveBeenCalled();
    s.invisible = 0;
    await game.MadCheck();
    expect(fight).toHaveBeenCalledTimes(1);
});

test("a deer retries a blocked exit when fleeing and stays within its area", async () => {
    const { game } = await play();
    const s = game.state;
    s.b[1] = s.r;
    s.b_n[1] = "deer";
    const deer = game.scriptedCharacter(1)!;
    s.no[s.r] = 0;
    s.ea[s.r] = 14;
    s.desc[14] = "Another area";
    await deer.encounter(game.player);
    const random = jest.mocked(Math.random);
    random.mockReturnValueOnce(0).mockReturnValueOnce(0.2);
    await deer.idle();
    expect(deer.room).toBe(s.r);
    s.desc[14] = s.desc[s.r];
    random.mockReturnValueOnce(0).mockReturnValueOnce(0.2);
    await deer.idle();
    expect(deer.room).toBe(14);
});

test("old saves restore mutable NPC flags and resave without behavior strings", async () => {
    const { game, command } = await play();
    const { npcFlags, ...legacy } = game.state;
    const b_a = legacy.b.map(() => "");
    b_a[8] = "sitting";
    b_a[16] = "angry/wander/chase/retreating";
    b_a[26] = "reformed";
    await game._save("Wren", { version: 1, savedAt: Date.now() / 1000, state: { ...legacy, b_a } });
    await command("load", "Wren");
    expect(game.scriptedCharacter(8)?.flags.sitting).toBe(true);
    expect(game.scriptedCharacter(16)?.chase).toBe(true);
    expect(game.state.npcFlags[16]).toMatchObject({ angry: true, retreating: true });
    expect(game.state.npcFlags[26].reformed).toBe(true);
    await command("save");
    const saved = await game._load("Wren");
    expect(saved).toMatchObject({ version: 2 });
    expect(saved).not.toHaveProperty("state.b_a");
    await command("load", "Wren");
    expect(game.scriptedCharacter(16)?.chase).toBe(true);
    expect(game.state.npcFlags[26].reformed).toBe(true);
});

test("the potions dealer notices an invisible player while the dog ignores them", async () => {
    const { game } = await play();
    game.state.invisible = 1;
    game.placeCharacter(1, game.state.r, "potions dealer");
    const dealer = game.scriptedCharacter(1)!;
    await dealer.encounter(game.player);
    expect(dealer.attacking).toBe(true);
    expect(dealer.flags.angry).toBe(true);
    const dog = game.scriptedCharacter(100)!;
    await dog.encounter(game.player);
    expect(dog.attacking).toBe(false);
});

test("resetting a resident replaces its saved flags and its live flags together", async () => {
    const { game } = await play();
    game.placeCharacter(67, 138, "plains chief");
    const chief = game.scriptedCharacter(67)!;
    chief.flags.angry = true;
    game.placeCharacter(67, 138, "plains chief");
    expect(chief.flags).toBe(game.state.npcFlags[67]);
    expect(chief.flags.angry).toBeFalsy();
});
