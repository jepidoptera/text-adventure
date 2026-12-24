import { GameState } from "../../game/game.js";
import { qbColors } from "../../game/colors.js";
import { rooms } from "./map.js";
import { initialState } from "./state.js";

// VB6 strings use 1-based positions. Preserve Str's leading space and CInt's
// round-to-even rule. The scenario uses -1 for True, including in arithmetic.
const clock = () => Date.now() / 1000;
const len = (value: string) => value.length;
const lower = (value: unknown) => String(value).toLowerCase();
const upper = (value: unknown) => String(value).toUpperCase();
const trim = (value: string) => value.trim();
const left = (value: string, count: number) => value.slice(0, Math.max(0, count));
const right = (value: string, count: number) => (count > 0 ? value.slice(-count) : "");
const mid = (value: string, start: number, count?: number) =>
    value.slice(start - 1, count == null ? undefined : start - 1 + count);
const concat = (a: unknown, b: unknown) => String(a) + String(b);
const val = (value: unknown) => parseFloat(String(value)) || 0;
const space = (count: number) => " ".repeat(Math.max(0, count));
const repeat = (count: number, value: string) => value.repeat(Math.max(0, count));
const missing = (value: unknown) => value === undefined;
const lowerBound = (_: unknown[]) => 0;
const upperBound = (a: unknown[]) => a.length - 1;
const vbStr = (value: number) => (value >= 0 ? " " : "") + value;
function round(value: number) {
    const n = Math.floor(value);
    return value - n === 0.5 && n % 2 === 0 ? n : Math.round(value);
}
function instr(a: number | string, b: string, c?: string) {
    return (typeof a === "number" ? b.indexOf(c!, a - 1) : a.indexOf(b)) + 1;
}

class Restart extends Error {}

/** Adventure 3 Delux. Original routine names and A3.BAS line numbers
 * are retained to make it possible to compare the game with the VB source.
 * Each connection owns its own world, including mutable doors and NPCs.
 */
export class A3 extends GameState {
    readonly characterTemplates = {};
    state = initialState();
    private stopped = false;
    private iterations = 0;

    shutdown() {
        this.stopped = true;
        this.on_input = null;
    }

    private guard() {
        if (this.stopped) throw new Restart();
        if (++this.iterations > 10000) throw new Error("A3 loop exceeded its turn limit");
    }

    async start() {
        while (!this.stopped) {
            this.state = initialState();
            try {
                await this.BeginGame();
                while (!this.stopped) {
                    const checkpoint = structuredClone(this.state);
                    try {
                        await this.A3Main();
                    } catch (error) {
                        if (error instanceof Restart) throw error;
                        console.error("A3 turn failed", error);
                        this.state = checkpoint;
                        this.ink(4, 7);
                        this.say("That turn failed. Restored the previous turn. Press any key.");
                        await this.GetKey();
                        this.ink(0, 7);
                        this.iterations = 0;
                    }
                }
            } catch (error) {
                if (this.stopped) return;
                if (!(error instanceof Restart)) {
                    console.error("A3 setup failed", error);
                    this.say("Setup failed. Press any key to restart.");
                    await this.GetKey();
                }
            }
        }
    }

    private say(value: unknown = "", extend = 0) {
        this.print(String(value), extend);
    }
    private ink(fg: number, bg?: number) {
        this.color(qbColors[fg], bg == null ? undefined : qbColors[bg]);
    }
    private position(row: number, column: number) {
        this.locate(Math.max(0, column - 1), row ? row - 1 : undefined);
    }
    private async ask(prompt: string) {
        this.iterations = 0;
        return (await this.input(prompt)).trim().slice(0, 160);
    }
    private async GetKey() {
        this.iterations = 0;
        const key = await this.getKey();
        if (key === "Enter") return "\r";
        if (key === "ArrowUp") return "\0H";
        if (key === "ArrowDown") return "\0P";
        return key;
    }
    private async GetYN() {
        this.iterations = 0;
        return (await this.getKey(["y", "n"])).toLowerCase();
    }
    private async InLineMenu(...options: string[]) {
        let selected = 0;
        for (;;) {
            options.forEach((option, i) => {
                this.ink(i === selected ? 14 : 0, i === selected ? 0 : 7);
                this.say((i === selected ? "> " : "  ") + option);
            });
            this.ink(0, 7);
            const key = await this.GetKey();
            if (key === "\r" || key === " ") return selected + 1;
            selected = (selected + (key === "\0H" ? -1 : 1) + options.length) % options.length;
        }
    }
    private async Pause(seconds: number) {
        await this.pause(seconds);
        if (this.stopped) throw new Restart();
    }
    private async finish(offerSave: boolean) {
        if (offerSave && !this.state.soulless) {
            this.say("Save first? (y/n)");
            if ((await this.GetYN()) === "y") await this.Save();
        }
        this.say("Press any key to return to the title.");
        await this.GetKey();
        throw new Restart();
    }
    private async DIE() {
        this.ink(15, 0);
        this.say("You have died.");
        await this.finish(false);
    }
    private async Init() {
        for (;;) {
            const choice = await this.optionBox({
                title: "Adventure 3 setup",
                options: ["Load", "Start New"],
                default_option: 1,
            });
            this.ink(0, 7);
            this.clear();
            if (choice === 1) {
                await this.Setup();
                return;
            }
            if (await this.Load()) return;
            await this.GetKey();
        }
    }
    private LOADMAP(filename: string) {
        const s = this.state;
        if (s.currentmap) return;
        s.currentmap = filename;
        for (const [id, n, e, south, w, landmark, desc, x, y] of rooms) {
            s.no[id] = n;
            s.ea[id] = e;
            s.so[id] = south;
            s.we[id] = w;
            s.i[id] = landmark;
            s.desc[id] = desc;
            s.mapx[id] = x;
            s.mapy[id] = y;
        }
    }
    private async mapScreen() {
        this.say("Press a key to close the map.");
        await this.pause(0);
        this.send([{ command: "a3map", visible: true }]);
        await this.GetKey();
        this.send([{ command: "a3map", visible: false }]);
    }
    private SortObjects() {
        const [unused, ...objects] = this.state.obj;
        objects.sort((a, b) => (a.name === b.name ? 0 : !a.name ? 1 : !b.name || a.name < b.name ? -1 : 1));
        this.state.obj = [unused, ...objects];
    }
    private async Save() {
        try {
            await this._save(this.state.name, { version: 1, savedAt: clock(), state: this.state });
            this.say("Saved as " + this.state.name + ".");
        } catch {
            this.say("Unable to save this character.");
        }
    }
    private async Load() {
        const name = await this.ask("Character name? ");
        try {
            const data = (await this._load(name)) as {
                version: number;
                savedAt: number;
                state: ReturnType<typeof initialState>;
            } | null;
            if (data?.version === 1 && data.state.desc[data.state.r]) {
                const elapsed = clock() - data.savedAt;
                for (const key of ["healtime", "badtime", "daytime", "objtime"] as const) {
                    data.state[key] += elapsed;
                }
                data.state.soulless = 0;
                // Older saves contain the original disconnected northern road.
                for (const [id, north, , south] of rooms) {
                    if (id === 486 || id === 487 || id === 488) {
                        data.state.no[id] = north;
                        data.state.so[id] = south;
                    }
                }
                data.state.acn ||= "none";
                Object.assign(this.state, data.state);
                this.CalcAllInv();
                this.say("Success...");
                return true;
            }
        } catch {
            this.say("Cannot read that save.");
        }
        this.say("No saved game for that name. Press any key to retry from setup.");
        return false;
    }

    // A3.BAS line 98
    Armor(): void {
        const s = this.state;
        const choice99 = s.acn;
        if (choice99 === "leather armor") {
            s.ac = 4;
            s.acpd = 7;
            s.acmd = 1;
        } else if (choice99 === "studded leather") {
            s.ac = 5;
            s.acpd = 14;
            s.acmd = 3;
        } else if (choice99 === "chain mail") {
            s.ac = 6;
            s.acpd = 28;
            s.acmd = 4;
        } else if (choice99 === "light plate") {
            s.ac = 20;
            s.acpd = 40;
            s.acmd = 5;
        } else if (choice99 === "full plate") {
            s.ac = 35;
            s.acpd = 54;
            s.acmd = 10;
        } else if (choice99 === "" || choice99 === "none") {
            s.ac = 0;
            s.acpd = 0;
            s.acmd = 0;
        }
    }

    // A3.BAS line 128
    async AT(): Promise<void> {
        const s = this.state;
        s.totalinv = s.totalinv + 1;
        if (s.totalinv >= 25) {
            this.say("More...");
            await this.GetKey();
            s.totalinv = 0;
        }
    }

    // A3.BAS line 137
    AutoHeal(): void {
        const s = this.state;
        let v_omp = 0;
        let v_osp = 0;
        let v_ohp = 0;
        let v_a = 0;
        let v_hungadd = 0;
        this.ink(9);
        this.say("</A</!-3-!\\>D\\>");
        v_omp = s.mp;
        v_osp = s.sp;
        v_ohp = s.hp;
        s.hp = s.hp + s.mhp / 20;
        s.sp = s.sp + s.msp / 5;
        s.mp = s.mp + s.mmp / 34;
        s.healtime = clock() + 25;
        if (s.slumber > 0) {
            s.hp = s.hp + s.mhp / 40;
            s.sp = s.sp + s.msp / 10;
            s.mp = s.mp + s.mmp / 40;
            s.slumber = s.slumber - 15;
            if (s.slumber < 0) {
                s.slumber = 0;
            }
            if (s.slumber > 15) {
                s.healtime = clock() + 15;
            } else {
                s.healtime = clock() + s.slumber;
            }
        }
        if (this.InvOBJ("ring of life") > 0) {
            s.hp = s.hp + s.mhp / 40;
            s.sp = s.sp + s.msp / 10;
            s.mp = s.mp + s.mmp / 68;
            for (v_a = 0; v_a <= s.maxpets - 1; v_a += 1) {
                s.pet[v_a].hp = s.pet[v_a].hp + s.pet[v_a].mhp / 5;
                if (s.pet[v_a].hp > s.pet[v_a].mhp) {
                    s.pet[v_a].hp = s.pet[v_a].mhp;
                }
            }
            if (s.slumber == 0) {
                s.healtime = s.healtime - 5;
            }
        } else {
            for (v_a = 0; v_a <= s.maxpets - 1; v_a += 1) {
                s.pet[v_a].hp = s.pet[v_a].hp + s.pet[v_a].mhp / 20;
                if (s.pet[v_a].hp > s.pet[v_a].mhp) {
                    s.pet[v_a].hp = s.pet[v_a].mhp;
                }
            }
        }
        const choice187 = s.class;
        if (choice187 === "thief") {
            s.sp = s.sp + s.msp / 5;
        } else if (choice187 === "fighter") {
            s.hp = s.hp + s.mhp / 10;
        } else if (choice187 === "spellcaster") {
            s.mp = s.mp + s.mmp / 14;
        } else if (choice187 === "cleric") {
            s.hp = s.hp + s.mhp / 20;
            s.sp = s.sp + s.msp / 10;
            s.mp = s.mp + s.mmp / 28;
        }
        // MP is floored below. Fractional gains must still restore at least one point.
        if (Math.floor(s.mp) === Math.floor(v_omp)) {
            s.mp = s.mp + 1;
        }
        if (s.hp > s.mhp) {
            s.hp = s.mhp;
        }
        if (s.sp > this.MaxAttack()) {
            s.sp = this.MaxAttack();
        }
        if (s.mp > s.mmp) {
            s.mp = s.mmp;
        }
        s.hp = Math.floor(s.hp);
        s.sp = Math.floor(s.sp);
        s.mp = Math.floor(s.mp);
        v_hungadd = (s.hp - v_ohp + s.sp - v_osp + s.mp - v_omp) / 20;
        if (this.InvOBJ("ring of life") > 0) {
            v_hungadd = v_hungadd / 1.5;
        }
        s.hungry = s.hungry + v_hungadd;
        if (s.soulless) {
            s.hungry = 0;
        }
        if (s.sp > this.MaxAttack()) {
            s.sp = this.MaxAttack();
        }
    }

    // A3.BAS line 223
    async Badkill(): Promise<void> {
        const s = this.state;
        let v_wget = Array.from({ length: 11 }, () => "");
        let v_ngp = 0;
        let v_z = 0;
        let v_a = 0;
        let v_petup = 0;
        const choice227 = lower(s.b_n[s.sb_bc]);
        if (choice227 === "clubman") {
            v_wget[1] = "club";
            v_ngp = Math.floor(Math.random() * 6);
        } else if (choice227 === "swordsman") {
            v_wget[1] = "shortsword";
            v_ngp = Math.floor(Math.random() * 12);
        } else if (choice227 === "ruffian") {
            v_wget[1] = "club";
            v_ngp = Math.floor(Math.random() * 6);
        } else if (choice227 === "stone ogre") {
            v_wget[1] = "spiked club";
            v_ngp = Math.floor(Math.random() * 8) + 4;
        } else if (choice227 === "ogre king") {
            v_wget[1] = "gleaming sword";
            v_wget[2] = "ring of strength";
            v_wget[3] = "bag of gold";
        } else if (choice227 === "cave troll") {
            v_wget[1] = "spiked club";
        } else if (choice227 === "sand golem") {
            v_wget[1] = "club";
        } else if (choice227 === "nomad swordsman") {
            v_wget[1] = "scimitar";
            v_ngp = Math.floor(Math.random() * 50);
        } else if (choice227 === "fine gentleman") {
            v_wget[1] = "rapier";
            v_wget[2] = "gold watch";
            v_ngp = 15;
            s.b_a[s.sb_bc] = "wander/reformed";
        } else if (choice227 === "police chief") {
            v_wget[1] = "broadsword";
            v_ngp = 50;
        } else if (choice227 === "guard conscript") {
            v_wget[1] = "shortsword";
            v_ngp = Math.floor(Math.random() * 10) + 5;
        } else if (choice227 === "troll") {
            v_wget[1] = "spiked club";
            v_ngp = 100;
            s.sb_exp = s.sb_exp + 200;
        } else if (choice227 === "wild boar") {
            v_wget[1] = "side of meat";
            if (Math.floor(Math.random() * 5) == 1) {
                v_wget[2] = "boar tusk";
            }
        } else if (choice227 === "deer") {
            v_wget[1] = "venison steak";
        } else if (choice227 === "fugitive thief") {
            v_wget[1] = "dagger";
            v_wget[2] = "club";
            v_ngp = Math.floor(Math.random() * 45) + 100;
        } else if (choice227 === "wraith") {
            v_wget[1] = "tattered scroll";
            v_ngp = 0;
            s.sb_exp = s.sb_exp + 250;
        } else if (choice227 === "wisp") {
            v_wget[1] = "glammer dust";
            s.sb_exp = s.sb_exp + 200 + Math.floor(Math.random() * 100);
        } else if (choice227 === "bearded dwarf") {
            v_wget[1] = "dwarven staff";
            v_ngp = 20;
            s.b_a[s.sb_bc] = "reformed";
        } else if (choice227 === "governor foot") {
            v_wget[1] = "monogrammed pen";
            v_wget[2] = "gold watch";
            v_ngp = 40;
            if (s.ass == 1) {
                this.ink(5);
                this.say("Assistant -- These things could be worth some serious money.");
            }
        } else if (choice227 === "baby spritzer") {
            v_wget[1] = "spritzer hair";
        } else if (choice227 === "spritzer") {
            v_wget[1] = "spritzer hair";
            v_wget[2] = "spritzer hair";
        } else if (choice227 === "spindle giant") {
            v_wget[1] = "ring of life";
            s.sb_exp = s.sb_exp + 300;
        } else if (choice227 === "feral dog") {
            s.sb_exp = s.sb_exp + 50;
            s.govcount = 40;
            this.DelOBJ("chicken leg", s.r);
            if (s.ass == 1) {
                this.ink(5);
                this.say("Assistant -- Go back to the watchman now and collect your payment.");
            }
        } else if (choice227 === "vagabond") {
            v_wget[1] = "dagger";
            v_ngp = Math.floor(Math.random() * 30);
        } else if (choice227 === "crocodile") {
            s.sb_exp = s.sb_exp + 130;
        } else if (choice227 === "river demon") {
            v_wget[1] = "trident";
            v_wget[2] = "ring of power";
        } else if (choice227 === "serpent") {
            v_wget[1] = "citrus jewel";
            s.sb_exp = s.sb_exp + 500;
        } else if (choice227 === "jespridge head" || choice227 === "jespridge tail") {
            if (s.sb_n == "jespridge head") {
                v_wget[1] = "jespridge horn";
            } else {
                v_wget[1] = "jespridge feather";
            }
        } else if (choice227 === "armed thug") {
            v_wget[1] = "metal bar";
            if (s.sb_maglev == 0) {
                this.say("--Potions Dealer flees to the West");
                await this.CreateOBJ(133, "bag of gold", 771);
                await this.CreateOBJ(133, "mushroom");
                await this.CreateOBJ(133, "mushroom");
                await this.CreateOBJ(133, "flask of wine");
            }
        } else if (choice227 === "scrub turkey") {
            v_wget[1] = "drumstick";
            v_wget[2] = "wishbone";
        } else if (choice227 === "wolf") {
            if (Math.floor(Math.random() * 5) == 1) {
                v_wget[1] = "wolf fang";
            }
        } else if (choice227 === "gatekeeper") {
            v_wget[1] = "gate key";
        } else if (choice227 === "doppleganger") {
            s.sb_exp = s.sb_exp + 150;
            v_wget[1] = "ochre stone";
            if (s.sb_n == "Doppleganger") {
                this.say(" -- Copycat doppleganger melts away into the mists that spawned him.");
            }
        } else if (choice227 === "decapod") {
            s.sb_exp = s.sb_exp + 1000;
        } else if (choice227 === "beatific monster") {
            s.sb_exp = s.sb_exp + 2000;
            v_wget[1] = "death scythe";
            v_wget[2] = "bag of gold";
            v_wget[3] = "gold potion";
            v_wget[4] = "gold potion";
            s.flags[19] = -1;
            s.i[143] = 21;
            s.b[121] = 0;
        }
        this.ink(2);
        s.sb_exp = s.sb_exp + (s.psn / 2) * (s.psn + 1);
        for (v_z = 1; v_z <= 10; v_z += 1) {
            if (v_wget[v_z] != "") {
                this.say(concat(s.sb_n, " drops " + v_wget[v_z] + "."));
                await this.CreateOBJ(s.r, v_wget[v_z]);
            }
        }
        if (s.sb_spell != "reincarnate" || s.sb_maglev == 0) {
            s.b[s.sb_bc] = 0;
            s.b_n[s.sb_bc] = "x";
            if (s.flags[14] == -1) {
                s.flags[14] = 0;
            }
            s.v = "";
        }
        s.sb_exp = round(s.sb_exp);
        this.say(concat(concat("You gain ", s.sb_exp), " EXP."));
        s.xp = s.xp + s.sb_exp;
        if (v_ngp > 0) {
            this.say(concat(concat("You gain ", v_ngp), " gold."));
        }
        s.gp = s.gp + v_ngp;
        for (v_a = 0; v_a <= s.maxpets - 1; v_a += 1) {
            if (s.pet[v_a].xp == -1 && instr(s.pet[v_a].pettype, "familiar") == 0) {
                this.ink(10);
                this.say(
                    concat(
                        concat(concat("Your ", s.pet[v_a].pettype), ", "),
                        s.pet[v_a].name + ", gained a level!",
                    ),
                );
                s.pet[v_a].xp = 0;
                this.LevelPet(v_a);
                if (s.pet[v_a].flag > 0) {
                    v_petup = -1;
                }
            }
        }
        if (s.ass == 1 && v_petup) {
            this.ink(5);
            this.say("Assistant -- You can go to Harlan now and have him train your pet.");
        }
        for (v_a = 1; v_a <= upperBound(s.b); v_a += 1) {
            if (
                s.b[v_a] == s.r &&
                (s.b_n[v_a] == s.b_n[s.sb_bc] || (s.b_a[v_a] == s.b_a[s.sb_bc] && s.b_a[v_a] != ""))
            ) {
                s.b_a[v_a] = "angry";
            }
        }
    }

    // A3.BAS line 401
    BadSetup(): void {
        const s = this.state;
        let v_a = 0;
        if (s.b_n[1] != "x") {
            s.b[1] = 74;
            s.b_n[1] = "troll";
            s.b_a[1] = "evil";
        }
        s.b[2] = 1;
        s.b_n[2] = "police chief";
        s.b_a[2] = "Adilon";
        s.b[3] = 2;
        s.b_n[3] = "fine gentleman";
        if (s.b_a[3] == "") {
            s.b_a[3] = "wander";
        }
        if (Math.floor(Math.random() * 3) == 1) {
            s.b[4] = 71;
            s.b_n[4] = "wild boar";
            s.b_a[4] = "areaw";
        }
        if (Math.floor(Math.random() * 2) == 1) {
            s.b[5] = 66;
            s.b_n[5] = "wolf";
            s.b_a[5] = "areaw";
        }
        if (s.b_n[6] != "x") {
            s.b[6] = 42;
            s.b_n[6] = "wraith";
            s.b_a[6] = "evil";
        }
        if (s.b_n[7] == "x" || s.b_n[7] == "") {
            s.b_t[7] = s.b_t[7] + 1;
            s.b_n[7] = "stone ogre";
            s.b_a[7] = "evil";
            const choice441 = s.b_t[7];
            if (choice441 === 1 || choice441 === 6) {
                s.b[7] = 100;
            } else if (choice441 === 2 || choice441 === 7) {
                s.b[7] = 101;
            } else if (choice441 === 3 || choice441 === 8) {
                s.b[7] = 102;
            } else if (choice441 === 4 || choice441 === 9) {
                s.b[7] = 103;
            } else if (choice441 === 5 || choice441 === 10) {
                s.b[7] = 105;
            } else if (choice441 === 11) {
                s.b_n[7] = "ogre king";
                s.b[7] = 104;
            }
        }
        s.b_n[8] = "errand girl";
        s.b[8] = 6;
        s.b_a[8] = "wander";
        s.b_n[9] = "peasant worker";
        s.b[9] = 9;
        s.b_a[9] = "wander";
        for (v_a = 11; v_a <= 14; v_a += 1) {
            s.b[v_a] = Math.floor(Math.random() * 18 + 52);
            s.b_n[v_a] = "adder";
            s.b_a[v_a] = "evil";
        }
        if ((s.b_n[15] == "x" || s.b_n[15] == "") && s.b_t[15] < 4) {
            s.b_t[15] = s.b_t[15] + 1;
            s.b[15] = 160;
            s.b_n[15] = "swamp thing";
            s.b_a[15] = "evil";
        }
        s.b[16] = 10;
        s.b_n[16] = "clubman";
        s.b_a[16] = "angry/wander";
        s.b[17] = 4;
        s.b_n[17] = "clubman";
        s.b_a[17] = "angry/wander";
        s.b[18] = 5;
        s.b_n[18] = "clubman";
        s.b_a[18] = "angry/wander";
        s.b[23] = 106;
        s.b_n[23] = "wizened dwarf";
        if (s.b_n[24] != "x") {
            s.b_n[24] = "Spindle Giant";
            s.b[24] = 119;
            s.b_a[24] = "evil";
            if (Math.floor(Math.random() * 9) == 0) {
                s.b_a[24] = "evil/areaw";
            }
        }
        s.b[25] = 116;
        s.b_n[25] = "bearded dwarf";
        if (s.b_a[26] == "") {
            s.b_a[26] = "evil";
        }
        s.b[26] = 109;
        s.b_n[26] = "bearded dwarf";
        if (s.b_a[27] == "") {
            s.b_a[27] = "evil";
        }
        s.b[27] = 111;
        s.b_n[27] = "bearded dwarf";
        if (s.b_a[28] == "") {
            s.b_a[28] = "evil";
        }
        s.b[28] = 115;
        s.b_n[28] = "bearded dwarf";
        s.b[29] = 114;
        s.b_n[29] = "deer";
        s.b_a[29] = "areaw/flee";
        s.b[30] = 115;
        s.b_n[30] = "ferret";
        s.b_a[30] = "areaw";
        for (v_a = 31; v_a <= 32; v_a += 1) {
            s.b[v_a] = 107 + Math.floor(Math.random() * 12);
            s.b_n[v_a] = "cobra";
            s.b_a[v_a] = "evil";
        }
        s.b[33] = 338;
        s.b_n[33] = "street sweeper";
        s.b_a[33] = "wander";
        s.b[34] = 485;
        s.b_n[34] = "bookkeeper";
        s.b[35] = 21;
        s.b_n[35] = "old man";
        s.b_a[35] = "";
        if (Math.floor(Math.random() * 5) == 0) {
            s.b_a[35] = "wander";
        }
        s.b[36] = 16;
        s.b_n[36] = "seamstress";
        s.b_a[36] = "";
        if (Math.floor(Math.random() * 4) == 1) {
            s.b[37] = 260;
            s.b_n[37] = "ruffian";
            s.b_a[37] = "evil/wander";
        }
        if (Math.floor(Math.random() * 4) == 1) {
            s.b[38] = 266;
            s.b_n[38] = "ruffian";
            s.b_a[38] = "evil/wander";
        }
        s.b[39] = 3;
        if (s.b_n[39] == "") {
            s.b_n[39] = "peasant man";
        }
        s.b_a[39] = "wander";
        s.b[40] = 6;
        s.b_n[40] = "peasant woman";
        s.b_a[40] = "wander";
        s.b[41] = 9;
        s.b_n[41] = "peasant woman";
        s.b_a[41] = "wander";
        s.b[42] = 12;
        s.b_n[42] = "peasant child";
        s.b_a[42] = "wander";
        s.b[43] = 85;
        s.b_n[43] = "spritzer";
        s.b_a[43] = "spritzer clan";
        s.b[44] = 86;
        s.b_n[44] = "spritzer";
        s.b_a[44] = "spritzer clan";
        s.b[45] = 86;
        s.b_n[45] = "baby spritzer";
        s.b_a[45] = "spritzer clan";
        s.b[46] = 87;
        s.b_n[46] = "baby spritzer";
        s.b_a[46] = "spritzer clan";
        s.b[47] = 87;
        s.b_n[47] = "baby spritzer";
        s.b_a[47] = "spritzer clan";
        s.b[48] = 123;
        s.b_n[48] = "bow maker";
        s.b_a[48] = "";
        s.b[49] = 122;
        s.b_n[49] = "Harlan";
        s.b_a[49] = "";
        s.b[50] = 126;
        s.b_n[50] = "beggar";
        s.b_a[50] = "";
        s.b[51] = 1;
        s.b_n[51] = "peasant man";
        s.b_a[51] = "wander";
        s.b[52] = 29;
        s.b_n[52] = "blacksmith";
        s.b_a[52] = "";
        s.b[53] = 27;
        s.b_n[53] = "grocer";
        s.b_a[53] = "";
        s.b[54] = 28;
        s.b_n[54] = "cashier";
        s.b_a[54] = "";
        s.b[55] = 26;
        s.b_n[55] = "Mr. Higgins";
        s.b_a[55] = "";
        for (v_a = 56; v_a <= 60; v_a += 1) {
            s.b_n[v_a] = "villager man";
            s.b_a[v_a] = "";
        }
        for (v_a = 61; v_a <= 65; v_a += 1) {
            s.b_n[v_a] = "villager woman";
            s.b_a[v_a] = "";
        }
        s.b[56] = 138;
        s.b[57] = 200;
        s.b[58] = 203;
        s.b[59] = 167;
        s.b[60] = 272;
        s.b[61] = 270;
        s.b[62] = 200;
        s.b[63] = 138;
        s.b[64] = 198;
        s.b[65] = 140;
        s.b[66] = 141;
        s.b_n[66] = "plains warrior";
        s.b_a[66] = "";
        if (s.b_n[113] == "x") {
            s.b[67] = 138;
            s.b_n[67] = "plains chief";
            s.b_a[67] = "";
        }
        s.b[68] = 47;
        s.b_n[68] = "guard conscript";
        s.b[69] = 80;
        s.b_n[69] = "guard conscript";
        s.b[70] = 135;
        s.b_n[70] = "guard conscript";
        s.b[71] = 124;
        s.b_n[71] = "guard conscript";
        s.b[73] = 1;
        s.b_n[73] = "watchman";
        for (v_a = 76; v_a <= 78; v_a += 1) {
            s.b[v_a] = Math.floor(Math.random() * 16) + 170;
            s.b_n[v_a] = "dune dog";
            s.b_a[v_a] = "wander";
        }
        s.b[79] = 322;
        s.b_n[79] = "cave troll";
        s.b_a[79] = "evil/wander";
        s.b[80] = 328;
        s.b_n[80] = "cave troll";
        s.b_a[80] = "evil/wander";
        s.b[81] = 34;
        s.b_n[81] = "Tiptree";
        s.b_a[81] = "nice";
        s.b[82] = 31;
        s.b_n[82] = "Archibald";
        s.b_a[82] = "nutso";
        s.b[83] = 30;
        s.b_n[83] = "Rex the Fighter";
        s.b_a[83] = "hard core badass";
        s.b[84] = 297;
        s.b_n[84] = "fungosaur";
        s.b_a[84] = "evil";
        s.b[85] = 294;
        s.b_n[85] = "marmot";
        s.b_a[85] = "areaw";
        s.b[86] = 299;
        s.b_n[86] = "marmot";
        s.b_a[86] = "areaw";
        s.b[87] = 300;
        s.b_n[87] = "marmot";
        s.b_a[87] = "areaw";
        s.b[88] = 300;
        if (Math.floor(Math.random() * 2) == 1) {
            s.b_n[88] = "jespridge tail";
        } else {
            s.b_n[88] = "jespridge head";
        }
        s.b_t[88] = 0;
        s.b_a[88] = "evil";
        for (v_a = 89; v_a <= 93; v_a += 1) {
            s.b[v_a] = 411 + Math.floor(Math.random() * 33);
            s.b_n[v_a] = "dust viper";
            s.b_a[v_a] = "evil/areaw";
        }
        for (v_a = 94; v_a <= 98; v_a += 1) {
            s.b[v_a] = 411 + Math.floor(Math.random() * 33);
            s.b_n[v_a] = "scorpion";
            s.b_a[v_a] = "evil/hide";
        }
        if (!s.flags[28] && s.b_n[99] !== "x") {
            s.b[99] = 538;
            s.b_n[99] = "gatekeeper";
            s.b_a[99] = "evil";
        }
        if (s.b_n[101] != "x") {
            s.b[101] = 132;
            s.b_n[101] = "vagabond";
            s.b_a[101] = "evil";
        }
        if (s.b_n[102] != "x") {
            s.b[102] = 134;
            s.b_n[102] = "vagabond";
            s.b_a[102] = "evil";
        }
        if (s.b_n[103] != "x") {
            s.b[103] = 129;
            s.b_n[103] = "vagabond";
            s.b_a[103] = "evil";
        }
        if (s.b_n[104] != "x") {
            s.b[104] = 131;
            s.b_n[104] = "vagabond";
            s.b_a[104] = "evil";
        }
        if (s.b_n[105] != "x") {
            s.b[105] = 133;
            s.b_n[105] = "vagabond";
            s.b_a[105] = "evil";
        }
        if ((s.b_n[106] == "x" || s.b_n[106] == "") && s.b_t[106] < 4) {
            s.b_t[106] = val(s.b_t[106]) + 1;
            s.b[106] = 148;
            s.b_n[106] = "swamp thing";
            s.b_a[106] = "evil";
        }
        if ((s.b_n[107] == "x" || s.b_n[107] == "") && s.b_t[106] < 7) {
            s.b_t[107] = s.b_t[107] + 1;
            s.b[107] = 159;
            s.b_n[107] = "bog lurker";
            s.b_a[107] = "evil";
        }
        for (v_a = 108; v_a <= 110; v_a += 1) {
            if (s.b_n[v_a] == "x" || s.b_n[v_a] == "") {
                if (Math.floor(Math.random() * s.b_t[v_a]) == 0) {
                    s.b_t[v_a] = s.b_t[v_a] + 1;
                    s.b[v_a] = 158;
                    s.b_n[v_a] = "swampfish";
                    s.b_a[v_a] = "evil/wander";
                }
            }
        }
        if (Math.floor(Math.random() * 7) == 0) {
            s.b[111] = 164;
            s.b_n[111] = "doppleganger";
            s.b_a[111] = "evil";
        }
        if (Math.floor(Math.random() * 7) == 0) {
            s.b[112] = 157;
            s.b_n[112] = "doppleganger";
            s.b_a[112] = "evil";
        }
        s.b[122] = 301;
        s.b_n[122] = "farmhand";
        s.b_a[122] = "";
        s.b[124] = 291;
        s.b_n[124] = "Guard";
        s.b_a[124] = "Ruehont";
        s.b[126] = 408;
        s.b_n[126] = "forest custodian";
        s.b_a[126] = "";
        s.b[127] = Math.floor(Math.random() * 36) + 358;
        s.b_n[127] = "ferret";
        s.b_a[127] = "areaw";
        s.b[128] = Math.floor(Math.random() * 36) + 358;
        s.b_n[128] = "ferret";
        s.b_a[128] = "areaw";
        s.b[129] = Math.floor(Math.random() * 36) + 358;
        s.b_n[129] = "wolf";
        s.b_a[129] = "areaw";
        s.b[130] = Math.floor(Math.random() * 36) + 358;
        s.b_n[130] = "wolf";
        s.b_a[130] = "areaw";
        for (v_a = 131; v_a <= 134; v_a += 1) {
            s.b[v_a] = Math.floor(Math.random() * 36) + 358;
            s.b_n[v_a] = "viper";
            s.b_a[v_a] = "evil";
        }
        s.b[135] = Math.floor(Math.random() * 36) + 358;
        s.b_n[135] = "villager man";
        s.b_a[135] = "areaw";
        s.b[136] = Math.floor(Math.random() * 36) + 358;
        s.b_n[136] = "fugitive thief";
        s.b_a[136] = "areaw/flee";
        for (v_a = 137; v_a <= 139; v_a += 1) {
            s.b[v_a] = Math.floor(Math.random() * 36) + 358;
            s.b_n[v_a] = "deer";
            s.b_a[v_a] = "areaw/flee";
        }
        for (v_a = 140; v_a <= 142; v_a += 1) {
            s.b[v_a] = Math.floor(Math.random() * 36) + 358;
            s.b_n[v_a] = "cougar";
            s.b_a[v_a] = "areaw/attack<50";
        }
        s.b[143] = 162;
        s.b_n[143] = "wisp";
        s.b_a[143] = "evil";
        for (v_a = 146; v_a <= 148; v_a += 1) {
            s.b[v_a] = Math.floor(Math.random() * 12) + 461;
            s.b_n[v_a] = "scrub turkey";
            s.b_a[v_a] = "areaw";
        }
        for (v_a = 149; v_a <= 151; v_a += 1) {
            s.b[v_a] = Math.floor(Math.random() * 12) + 461;
            s.b_n[v_a] = "asp";
            s.b_a[v_a] = "evil";
        }
        s.b[152] = 231;
        s.b_n[152] = "sawgrass loon";
        s.b_a[152] = "evil";
        s.b[153] = 234;
        s.b_n[153] = "hamarant";
        s.b_a[153] = "evil";
        s.b[154] = 241;
        s.b_n[154] = "fuzzmonger swarm";
        s.b_a[154] = "evil";
        s.b[155] = 243;
        s.b_n[155] = "pennywhistle imp";
        s.b_a[155] = "evil";
        s.b[156] = 560;
        if (Math.floor(Math.random() * 2) == 1) {
            s.b_n[156] = "jespridge tail";
        } else {
            s.b_n[156] = "jespridge head";
        }
        s.b_a[156] = "evil/areaw";
        s.b[157] = 569;
        s.b_n[157] = "deer";
        s.b_a[157] = "areaw/flee";
        s.b[158] = 66;
        s.b_n[158] = "deer";
        s.b_a[158] = "areaw/flee";
        if (Math.floor(Math.random() * 2) == 1) {
            s.b[159] = 561;
            s.b_n[159] = "wild goat";
            s.b_a[159] = "areaw/attack<80";
        } else {
            s.b[159] = 564;
            s.b_n[159] = "rattlesnake";
            s.b_a[159] = "evil";
        }
    }

    // A3.BAS line 973
    BadStats(): void {
        const s = this.state;
        s.sb_gend = "He";
        s.sb_spell = "";
        s.sb_min = 0;
        s.sb_max = 0;
        s.sb_maglev = 0;
        s.sb_dam = 0;
        s.sb_pdam = 0;
        s.sb_mdam = 0;
        s.sb_mhp = 0;
        s.sb_ac = 0;
        s.sb_acpd = 0;
        s.sb_acmd = 0;
        s.sb_co = 0;
        s.sb_ag = 0;
        const choice991 = lower(s.sb_n);
        if (choice991 === "clubman") {
            s.sb_dam = 8;
            s.sb_mhp = 20;
            s.sb_ag = 2;
            s.sb_co = 2;
            s.sb_wn = "club";
            s.sb_wntype = "Club";
        } else if (choice991 === "ruffian") {
            s.sb_dam = 12;
            s.sb_mhp = 35;
            s.sb_ag = 3;
            s.sb_co = 3;
            s.sb_wn = "club";
            s.sb_wntype = "Club";
        } else if (choice991 === "bog lurker") {
            s.sb_dam = 2;
            s.sb_pdam = 31;
            s.sb_mdam = 4;
            s.sb_mhp = 100;
            s.sb_ac = 4;
            s.sb_acpd = 5;
            s.sb_acmd = 1;
            s.sb_ag = 4;
            s.sb_co = 6;
            s.sb_wn = "gnashing teeth";
            s.sb_wntype = "teeth";
        } else if (choice991 === "stone ogre") {
            s.sb_dam = 26;
            s.sb_pdam = 4;
            s.sb_mhp = 76;
            s.sb_ag = 1;
            s.sb_co = 3;
            s.sb_wn = "spiked club";
            s.sb_wntype = "Club";
        } else if (choice991 === "ogre king") {
            s.sb_dam = 16;
            s.sb_pdam = 45;
            s.sb_mdam = 10;
            s.sb_mhp = 350;
            s.sb_ac = 4;
            s.sb_acpd = 5;
            s.sb_acmd = 10;
            s.sb_ag = 1;
            s.sb_co = 6;
            s.sb_wn = "gleaming sword";
            s.sb_wntype = "Sword";
            this.say("You have slaughtered my people.  Now die!");
        } else if (choice991 === "swamp thing") {
            s.sb_dam = 40;
            s.sb_mhp = 123;
            s.sb_ac = 9;
            s.sb_acmd = 13;
            s.sb_ag = 4;
            s.sb_co = 6;
            s.sb_wn = "fingers";
            s.sb_wntype = "Club";
        } else if (choice991 === "adder") {
            s.sb_pdam = 10;
            s.sb_mhp = 12;
            s.sb_ac = 1;
            s.sb_acpd = 2;
            s.sb_ag = 7;
            s.sb_co = 10;
            s.sb_wn = "fangs";
            s.sb_wntype = "spear";
            s.sb_spell = "poison";
            s.sb_maglev = 2;
        } else if (choice991 === "sand golem") {
            s.sb_dam = 64;
            s.sb_mhp = 340;
            s.sb_ag = 3;
            s.sb_co = 8;
            s.sb_wn = "club";
            s.sb_wntype = "Club";
        } else if (choice991 === "troll" || choice991 === "cave troll") {
            s.sb_dam = 40;
            s.sb_mhp = 160;
            s.sb_ac = 30;
            s.sb_acpd = 15;
            s.sb_ag = 2;
            s.sb_co = 6;
            s.sb_wn = "spiked club";
            s.sb_wntype = "Club";
        } else if (choice991 === "nomad swordsman") {
            s.sb_dam = 5;
            s.sb_pdam = 30;
            s.sb_mhp = 60;
            s.sb_ac = 10;
            s.sb_acpd = 30;
            s.sb_ag = 6;
            s.sb_co = 15;
            s.sb_wn = "scimitar";
            s.sb_wntype = "Sword";
        } else if (choice991 === "cobra") {
            s.sb_pdam = 22;
            s.sb_mhp = 15;
            s.sb_ac = 2;
            s.sb_acpd = 6;
            s.sb_ag = 5;
            s.sb_co = 12;
            s.sb_wn = "dripping fangs";
            s.sb_wntype = "spear";
            s.sb_spell = "poison";
            s.sb_maglev = 2;
        } else if (choice991 === "police chief") {
            s.sb_dam = 10;
            s.sb_pdam = 19;
            s.sb_mhp = 100;
            s.sb_ac = 10;
            s.sb_acpd = 12;
            s.sb_ag = 5;
            s.sb_co = 8;
            s.sb_wn = "broadsword";
            s.sb_wntype = "Sword";
        } else if (choice991 === "guard conscript") {
            s.sb_dam = 7;
            s.sb_pdam = 15;
            s.sb_mhp = 50;
            s.sb_ac = 6;
            s.sb_acpd = 10;
            s.sb_ag = 4;
            s.sb_co = 4;
            s.sb_wn = "shortsword";
            s.sb_wntype = "Sword";
            this.say("guard conscript - die, traitor!");
        } else if (choice991 === "fine gentleman") {
            s.sb_pdam = 14;
            s.sb_mhp = 103;
            s.sb_ac = 1;
            s.sb_acpd = 8;
            s.sb_ag = 5;
            s.sb_co = 10;
            s.sb_wn = "rapier";
            s.sb_wntype = "Spear";
            this.ink(5);
            if (s.b_a[s.sb_bc] == "wander") {
                this.say("A duel?  How quaint!");
            } else if (s.b_a[s.sb_bc] == "angry") {
                this.say("I'll finish you yet, knave!");
            } else {
                this.say("Not on your life, ruffian!");
                s.sb_mhp = 0;
            }
            this.ink(0);
        } else if (choice991 === "wraith") {
            s.sb_mdam = 40;
            s.sb_mhp = 500;
            s.sb_ac = 100;
            s.sb_acpd = 500;
            s.sb_ag = 8;
            s.sb_co = 12;
            s.sb_wn = "scalding breath";
            s.sb_wntype = "Fire";
        } else if (choice991 === "bearded dwarf") {
            s.sb_dam = 20;
            s.sb_mdam = 20;
            s.sb_mhp = 120;
            s.sb_ac = 20;
            s.sb_acpd = 10;
            s.sb_ag = 2;
            s.sb_co = 8;
            s.sb_wn = "dwarven staff";
            s.sb_wntype = "Club";
            if (s.b_a[s.sb_bc] == "reformed") {
                this.say("Now way.  You're not dragging me into THAT again.");
                s.sb_mhp = 0;
            }
        } else if (choice991 === "spindle giant") {
            s.sb_pdam = 100;
            s.sb_mhp = 210;
            s.sb_acpd = 60;
            s.sb_acmd = 60;
            s.sb_ag = 18;
            if (s.invisible > 0) {
                s.sb_ag = 6;
            }
            s.sb_co = 12;
            s.sb_wn = "needle arms";
            s.sb_wntype = "Sword";
        } else if (choice991 === "governor foot") {
            s.sb_pdam = 30;
            s.sb_mhp = 150;
            s.sb_ac = 30;
            s.sb_acpd = 30;
            s.sb_ag = 0;
            s.sb_co = 12;
            s.sb_wn = "monogrammed pen";
            s.sb_wntype = "Spear";
            if (s.flags[3] == -1) {
                this.say("You can't attack a man on his death bed!");
                s.sb_mhp = 0;
            }
        } else if (choice991 === "spritzer") {
            s.sb_n = "Spritzer";
            s.sb_mdam = 10;
            s.sb_mhp = 160;
            s.sb_ag = 9;
            s.sb_co = 10000;
            s.sb_wn = "Spritzer Power";
            s.sb_wntype = "electric";
            s.sb_spell = "sleep";
            s.sb_min = 1;
            s.sb_max = 2;
            s.sb_maglev = 100;
        } else if (choice991 === "baby spritzer") {
            s.sb_n = "potent baby spritzer";
            s.sb_mhp = 25;
            s.sb_dam = 8;
            s.sb_pdam = 2;
            s.sb_ac = 1;
            s.sb_ag = 0;
            s.sb_co = 1;
            s.sb_wn = "spritzer power";
            s.sb_wntype = "Club";
            s.sb_spell = "sleep";
            s.sb_min = 1;
            s.sb_max = 4;
            s.sb_maglev = 45;
        } else if (choice991 === "feral dog") {
            s.sb_n = "snarling dog";
            s.sb_mhp = 50;
            s.sb_dam = 4;
            s.sb_pdam = 9;
            s.sb_ac = 15;
            s.sb_co = 4;
            s.sb_ag = 4;
            s.sb_wn = "ripping jaws";
            s.sb_wntype = "teeth";
        } else if (choice991 === "vagabond") {
            s.sb_n = "cloaked vagabond";
            s.sb_mhp = 120;
            s.sb_pdam = 30;
            s.sb_co = 4;
            s.sb_ag = 8;
            s.sb_wn = "dagger";
            s.sb_wntype = "spear";
        } else if (choice991 === "swampfish") {
            s.sb_n = "writhing swampfish";
            s.sb_mhp = 50;
            s.sb_pdam = 70;
            s.sb_co = 3;
            s.sb_ag = 14;
            s.sb_wn = "needle teeth";
            s.sb_wntype = "sword";
        } else if (choice991 === "barley moa") {
            s.sb_n = "gold-feathered barley moa";
            s.sb_mhp = 150;
            s.sb_dam = 10;
            s.sb_pdam = 20;
            s.sb_co = 5;
            s.sb_ag = 5;
            s.sb_wn = "scythe-like beak";
            s.sb_wntype = "sword";
        } else if (choice991 === "plains chief") {
            s.sb_n = "king of the plains";
            s.sb_mhp = 200;
            s.sb_dam = 40;
            s.sb_co = 2;
            s.sb_ag = 5;
            s.sb_wn = "fist";
            s.sb_wntype = "club";
            if (s.flags[14] == 0) {
                this.say("Not now, friend.  Speak to me if you want to arrange a combat.");
                s.sb_mhp = 0;
            }
        } else if (choice991 === "river demon") {
            s.sb_n = "river demon";
            s.sb_mhp = 550;
            s.sb_dam = 10;
            s.sb_pdam = 50;
            s.sb_mdam = 0;
            s.sb_ac = 20;
            s.sb_acpd = 20;
            s.sb_acmd = 20;
            s.sb_co = 9;
            s.sb_ag = 6;
            s.sb_wn = "trident";
            s.sb_wntype = "spear";
            s.sb_spell = "splash";
            s.sb_maglev = 1;
            s.sb_min = 1;
            s.sb_max = 3;
        } else if (choice991 === "wolf") {
            s.sb_n = "snarling wolf";
            s.sb_mhp = 100;
            s.sb_dam = 7;
            s.sb_pdam = 8;
            s.sb_co = 9;
            s.sb_ag = 7;
            s.sb_wn = "teeth";
            s.sb_wntype = "teeth";
        } else if (choice991 === "wild boar") {
            s.sb_n = "wild boar";
            s.sb_mhp = 120;
            s.sb_dam = 15;
            s.sb_pdam = 6;
            s.sb_ac = 15;
            s.sb_co = 6;
            s.sb_ag = 3;
            s.sb_wn = "tusks";
            s.sb_wntype = "spear";
        } else if (choice991 === "crocodile") {
            s.sb_n = "monster crocodile";
            s.sb_mhp = 300;
            s.sb_dam = 10;
            s.sb_pdam = 26;
            s.sb_ac = 30;
            s.sb_acpd = 0;
            s.sb_co = 4;
            s.sb_ag = 0;
            s.sb_wn = "crushing jaws";
            s.sb_wntype = "teeth";
        } else if (choice991 === "dune dog") {
            s.sb_n = "skittish dune dog";
            s.sb_mhp = 70;
            s.sb_dam = 7;
            s.sb_pdam = 30;
            s.sb_ac = 5;
            s.sb_acpd = 25;
            s.sb_co = 3;
            s.sb_ag = 6;
            s.sb_wn = "long teeth";
            s.sb_wntype = "teeth";
            s.sb_spell = "flee";
            s.sb_maglev = 0;
            s.sb_min = 2;
            s.sb_max = 5;
        } else if (choice991 === "serpent") {
            s.sb_n = "vile serpent";
            s.sb_mhp = 500;
            s.sb_dam = 30;
            s.sb_pdam = 0;
            s.sb_mdam = 0;
            s.sb_ac = 20;
            s.sb_acpd = 20;
            s.sb_acmd = 50;
            s.sb_co = 8;
            s.sb_ag = 10;
            s.sb_wn = "fangs";
            s.sb_wntype = "spear";
            s.sb_spell = "poison";
            s.sb_maglev = 10;
            s.sb_min = 1;
            s.sb_max = 1;
        } else if (choice991 === "potions dealer") {
            this.ink(5);
            if (s.b_a[125] == "") {
                this.say("potions dealer - bad move, man!");
            } else if (s.b_a[125] == "angry") {
                this.say("potions dealer - time to die now, punk.");
            }
            this.say("--from your left and right, two armed thugs step from the bushes");
            s.ohoh = -1;
            s.b_n[125] = "armed thug";
            s.b_a[125] = "angry";
            s.sb_n = "armed thug";
            s.sb_mhp = 300;
            s.sb_dam = 60;
            s.sb_pdam = 0;
            s.sb_mdam = 0;
            s.sb_ac = 0;
            s.sb_acpd = 0;
            s.sb_acmd = 0;
            s.sb_co = 3;
            s.sb_ag = 5;
            s.sb_wn = "metal bar";
            s.sb_wntype = "club";
            s.sb_spell = "reincarnate";
            s.sb_maglev = 1;
            s.sb_min = 1;
            s.sb_max = 1;
        } else if (choice991 === "viper") {
            s.sb_n = "spitting viper";
            s.sb_mhp = 30;
            s.sb_dam = 0;
            s.sb_pdam = 11;
            s.sb_mdam = 0;
            s.sb_ac = 20;
            s.sb_acpd = 5;
            s.sb_acmd = 20;
            s.sb_co = 7;
            s.sb_ag = 8;
            s.sb_wn = "fangs";
            s.sb_wntype = "spear";
            s.sb_spell = "poison";
            s.sb_maglev = 3;
        } else if (choice991 === "scorpion") {
            s.sb_n = "scorpion";
            s.sb_mhp = 5;
            s.sb_dam = 0;
            s.sb_pdam = 6;
            s.sb_mdam = 0;
            s.sb_ac = 0;
            s.sb_acpd = 20;
            s.sb_acmd = 20;
            s.sb_co = 5;
            s.sb_ag = 4;
            s.sb_wn = "stinger";
            s.sb_wntype = "spear";
            s.sb_spell = "poison";
            s.sb_maglev = 10;
        } else if (choice991 === "cougar") {
            s.sb_n = "cougar";
            s.sb_mhp = 200;
            s.sb_dam = 10;
            s.sb_pdam = 25;
            s.sb_mdam = 0;
            s.sb_ac = 10;
            s.sb_acpd = 10;
            s.sb_acmd = 10;
            s.sb_co = 9;
            s.sb_ag = 6;
            s.sb_wn = "claws";
            s.sb_wntype = "sword";
            s.sb_spell = "";
            s.sb_maglev = 0;
            s.sb_min = 1;
            s.sb_max = 1;
        } else if (choice991 === "ferret") {
            s.sb_n = "ferret";
            s.sb_mhp = 30;
            s.sb_dam = 0;
            s.sb_pdam = 14;
            s.sb_mdam = 0;
            s.sb_ac = 0;
            s.sb_acpd = 0;
            s.sb_acmd = 0;
            s.sb_co = 5;
            s.sb_ag = 10;
            s.sb_wn = "sharp teeth";
            s.sb_wntype = "teeth";
            s.sb_spell = "flee";
            s.sb_maglev = 0;
            s.sb_min = 2;
            s.sb_max = 3;
        } else if (choice991 === "fugitive thief") {
            s.sb_n = "desperate thief";
            s.sb_mhp = 100;
            s.sb_dam = 0;
            s.sb_pdam = 50;
            s.sb_mdam = 0;
            s.sb_ac = 10;
            s.sb_acpd = 30;
            s.sb_acmd = 0;
            s.sb_co = 9;
            s.sb_ag = 10;
            s.sb_wn = "dagger";
            s.sb_wntype = "spear";
            s.sb_spell = "leftattack";
            s.sb_maglev = 1;
            s.sb_min = 0;
            s.sb_max = 1;
        } else if (choice991 === "wisp") {
            s.sb_n = "wisp";
            s.sb_mhp = 100;
            s.sb_dam = 0;
            s.sb_pdam = 0;
            s.sb_mdam = 1000;
            s.sb_ac = 1000;
            s.sb_acpd = 1000;
            s.sb_acmd = 0;
            s.sb_co = 10000;
            s.sb_ag = 10;
            s.sb_wn = "chilling shriek";
            s.sb_wntype = "magic";
            if (s.trance >= 2) {
                s.sb_mdam = 1100 - (s.trance - 1) * 200;
            }
            if (s.flags[24] == -1) {
                s.sb_mdam = 100;
            }
            if (s.flags[25] == -1 || s.trance == 7) {
                s.sb_mdam = 20;
            }
            s.sb_ac = s.sb_mdam;
            s.sb_acpd = s.sb_mdam;
            if (s.flags[21]) {
                s.sb_mdam = 10;
            }
        } else if (choice991 === "sawgrass loon") {
            s.sb_n = "sawgrass loon";
            s.sb_mhp = 230;
            s.sb_dam = 0;
            s.sb_pdam = 40;
            s.sb_mdam = 0;
            s.sb_ac = 0;
            s.sb_acpd = 0;
            s.sb_acmd = 30;
            s.sb_co = 3;
            s.sb_ag = 10;
            s.sb_wn = "talons";
            s.sb_wntype = "spear";
            s.sb_spell = "";
            s.sb_maglev = 0;
            s.sb_min = 1;
            s.sb_max = 1;
        } else if (choice991 === "hamarant") {
            s.sb_n = "glowering hamarant";
            s.sb_mhp = 500;
            s.sb_dam = 36;
            s.sb_pdam = 0;
            s.sb_mdam = 1;
            s.sb_ac = 44;
            s.sb_acpd = 20;
            s.sb_acmd = 0;
            s.sb_co = 9;
            s.sb_ag = 3;
            s.sb_wn = "fist";
            s.sb_wntype = "Club";
            s.sb_spell = "leftattack";
            s.sb_maglev = 1;
            s.sb_min = 1;
            s.sb_max = 1;
        } else if (choice991 === "fuzzmonger swarm") {
            s.sb_n = "fuzzmonger";
            s.sb_mhp = 20;
            s.sb_dam = 0;
            s.sb_pdam = 0;
            s.sb_mdam = 35;
            s.sb_ac = 0;
            s.sb_acpd = 0;
            s.sb_acmd = 0;
            s.sb_co = 90;
            s.sb_ag = 10;
            s.sb_wn = "static shock";
            s.sb_wntype = "electric";
            s.sb_spell = "reincarnate";
            s.sb_maglev = Math.floor(9 + Math.random() * 3);
            s.sb_min = 1;
            s.sb_max = 1;
        } else if (choice991 === "pennywhistle imp") {
            s.sb_n = "shrieking imp";
            s.sb_mhp = 45;
            s.sb_dam = 0;
            s.sb_pdam = 30;
            s.sb_mdam = 0;
            s.sb_ac = 1000;
            s.sb_acpd = 0;
            s.sb_acmd = 100;
            s.sb_co = 7;
            s.sb_ag = 20;
            s.sb_wn = "barbed skewer";
            s.sb_wntype = "spear";
            s.sb_spell = "";
            s.sb_maglev = 0;
            s.sb_min = 1;
            s.sb_max = 1;
        } else if (choice991 === "deer") {
            s.sb_n = "deer";
            s.sb_mhp = 60;
            s.sb_dam = 10;
            s.sb_pdam = 5;
            s.sb_mdam = 0;
            s.sb_ac = 10;
            s.sb_acpd = 0;
            s.sb_acmd = 0;
            s.sb_co = 5;
            s.sb_ag = 9;
            s.sb_wn = "antlers";
            s.sb_wntype = "spear";
            s.sb_spell = "flee";
            s.sb_maglev = 0;
            s.sb_min = 4;
            s.sb_max = 5;
        } else if (choice991 === "rex the fighter") {
            this.say("So that's how you want it eh?  Let's go!");
            s.sb_n = "Rex the Fighter";
            s.sb_mhp = 1050;
            s.sb_dam = 90;
            s.sb_pdam = 5;
            s.sb_mdam = 0;
            s.sb_ac = 70;
            s.sb_acpd = 55;
            s.sb_acmd = 20;
            s.sb_co = 7;
            s.sb_ag = 3;
            s.sb_wn = "fist";
            s.sb_wntype = "club";
            s.sb_spell = "leftattack";
            s.sb_maglev = 1;
            s.sb_min = 1;
            s.sb_max = 3;
        } else if (choice991 === "marmot") {
            s.sb_n = "snarling marmot";
            s.sb_mhp = 60;
            s.sb_dam = 3;
            s.sb_pdam = 15;
            s.sb_mdam = 0;
            s.sb_ac = 1;
            s.sb_acpd = 4;
            s.sb_acmd = 50;
            s.sb_co = 6;
            s.sb_ag = 7;
            s.sb_wn = "teeth";
            s.sb_wntype = "teeth";
            s.sb_spell = "";
            s.sb_maglev = 0;
            s.sb_min = 0;
            s.sb_max = 0;
        } else if (choice991 === "jespridge tail") {
            s.sb_n = "jespridge tail";
            s.sb_mhp = 500;
            s.sb_dam = 0;
            s.sb_pdam = 100;
            s.sb_mdam = 0;
            s.sb_ac = 100;
            s.sb_acpd = 0;
            s.sb_acmd = 100;
            s.sb_co = 10;
            s.sb_ag = 9;
            s.sb_wn = "razor tail";
            s.sb_wntype = "sword";
            s.sb_spell = "reincarnate";
            if (s.b_t[s.sb_bc] == 0) {
                s.sb_maglev = 1;
            }
            s.sb_min = 0;
            s.sb_max = 0;
        } else if (choice991 === "jespridge head") {
            s.sb_n = "jespridge head";
            s.sb_mhp = 400;
            s.sb_dam = 0;
            s.sb_pdam = 0;
            s.sb_mdam = 100;
            s.sb_ac = 0;
            s.sb_acpd = 100;
            s.sb_acmd = 50;
            s.sb_co = 20;
            s.sb_ag = 4;
            s.sb_wn = "sparking eyes";
            s.sb_wntype = "electric";
            s.sb_spell = "reincarnate";
            if (s.b_t[s.sb_bc] == 0) {
                s.sb_maglev = 1;
            }
            s.sb_min = 0;
            s.sb_max = 0;
        } else if (choice991 === "fungosaur") {
            s.sb_n = "fungosaur";
            s.sb_mhp = 1000;
            s.sb_dam = 60;
            s.sb_pdam = 0;
            s.sb_mdam = 0;
            s.sb_ac = -10;
            s.sb_acpd = 300;
            s.sb_acmd = 100;
            s.sb_co = 5;
            s.sb_ag = 0;
            s.sb_wn = "stumpish arm";
            s.sb_wntype = "club";
            s.sb_spell = "puff";
            s.sb_maglev = 1;
            s.sb_min = 0;
            s.sb_max = 0;
        } else if (choice991 === "dust viper") {
            s.sb_n = "spitting viper";
            s.sb_mhp = 40;
            s.sb_dam = 0;
            s.sb_pdam = 15;
            s.sb_mdam = 0;
            s.sb_ac = 20;
            s.sb_acpd = 5;
            s.sb_acmd = 40;
            s.sb_co = 10;
            s.sb_ag = 8;
            s.sb_wn = "fangs";
            s.sb_wntype = "spear";
            s.sb_spell = "poison";
            s.sb_maglev = 3;
        } else if (choice991 === "asp") {
            s.sb_pdam = 15;
            s.sb_mhp = 16;
            s.sb_ac = 1;
            s.sb_acpd = 6;
            s.sb_acmd = 25;
            s.sb_ag = 8;
            s.sb_co = 10;
            s.sb_wn = "fangs";
            s.sb_wntype = "spear";
            s.sb_spell = "poison";
            s.sb_maglev = 2;
        } else if (choice991 === "scrub turkey") {
            s.sb_n = "gobbling turkey";
            s.sb_mhp = 40;
            s.sb_dam = 0;
            s.sb_pdam = 9;
            s.sb_mdam = 0;
            s.sb_ac = 10;
            s.sb_acpd = 0;
            s.sb_acmd = 20;
            s.sb_co = 3;
            s.sb_ag = 5;
            s.sb_wn = "spurs";
            s.sb_wntype = "sword";
        } else if (choice991 === "mirror beast") {
            s.sb_n = "mirror beast";
            s.sb_mhp = 50;
            s.sb_dam = 8;
            s.sb_pdam = 24;
            s.sb_ac = 20;
            s.sb_co = 3;
            s.sb_ag = 2;
            s.sb_wn = "claws";
            s.sb_wntype = "Sword";
        } else if (choice991 === "gatekeeper") {
            s.sb_n = "hideous gatekeeper";
            s.sb_mhp = 3000;
            s.sb_dam = 5;
            s.sb_pdam = 80;
            s.sb_mdam = 13;
            s.sb_ac = 50;
            s.sb_acpd = 50;
            s.sb_acmd = 400;
            s.sb_co = 3;
            s.sb_ag = 2;
            s.sb_wn = "claws";
            s.sb_wntype = "Sword";
            s.sb_spell = "poison";
            s.sb_maglev = 0.4;
        } else if (choice991 === "doppleganger") {
            s.sb_n = "Doppleganger";
            s.sb_mhp = s.mhp + 50;
            s.sb_dam = s.wd * s.attack;
            s.sb_pdam = s.wpd * s.attack;
            s.sb_mdam = s.wmd * s.maglev;
            s.sb_ac = s.ac;
            s.sb_acpd = s.acpd;
            s.sb_acmd = s.acmd;
            s.sb_co = s.coor;
            s.sb_ag = s.agility;
            s.sb_wn = s.wn;
            s.sb_wntype = s.wntype;
            s.sb_spell = "leftattack";
            s.sb_maglev = s.offhand;
            s.sb_min = 1;
            s.sb_max = 1;
            if (s.flags[24] == -1 || s.trance == 6) {
                s.sb_mhp = s.mhp / 2 + 50;
                s.sb_dam = (s.wd * s.attack) / 2 + 8;
                s.sb_pdam = (s.wpd * s.attack) / 2 + 24;
                s.sb_mdam = 0;
                s.sb_wn = "claws";
                s.sb_wntype = "Sword";
            }
        } else if (choice991 === "decapod") {
            s.sb_n = "many-limbed decapod";
            s.sb_mhp = 4000;
            s.sb_dam = 28;
            s.sb_pdam = 7;
            s.sb_mdam = 13;
            s.sb_ac = 30;
            s.sb_acpd = 0;
            s.sb_acmd = 0;
            s.sb_co = 4;
            s.sb_ag = 1;
            s.sb_wn = "flailing arm";
            s.sb_wntype = "club";
            s.sb_spell = "leftattack";
            s.sb_maglev = 1;
            s.sb_min = 5;
            s.sb_max = 9;
        } else if (choice991 === "beatific monster") {
            s.sb_gend = "She";
            s.sb_n = "Beatific Monster";
            s.sb_mhp = 10000;
            s.sb_dam = 0;
            s.sb_pdam = s.mhp + s.acpd / 2 + 100;
            s.sb_mdam = 0;
            s.sb_ac = 100;
            s.sb_acpd = 100;
            s.sb_acmd = 100;
            s.sb_co = 1000;
            s.sb_ag = 19;
            s.sb_wn = "death scythe";
            s.sb_wntype = "sword";
            s.sb_spell = "hum";
            s.sb_maglev = 150;
            s.sb_min = 1;
            s.sb_max = 4;
            if (s.trance == 6 || s.flags[24] == -1) {
                s.sb_pdam = 150;
                s.sb_mhp = 2000;
                s.sb_n = "living statue";
                s.sb_spell = "";
            }
        }
        s.sb_hp = s.sb_mhp;
        if (s.sb_gend == "He") {
            s.sb_gend2 = "him";
            s.sb_gend3 = "his";
        } else if (s.sb_gend == "She") {
            s.sb_gend2 = "her";
            s.sb_gend3 = "her";
        } else if (s.sb_gend == "It") {
            s.sb_gend2 = "it";
            s.sb_gend3 = "its";
        }
    }

    // A3.BAS line 1838
    async BeginGame(): Promise<void> {
        const s = this.state;
        await this.Intro();
        await this.Init();
        if (!s.currentmap) {
            this.LOADMAP("map1.map");
            this.LoadIOS();
            this.BadSetup();
        }
        await this.Look();
        if (s.mhp < 55) {
            this.ink(5);
            this.say("Type 'help' if you need help.");
        }
        if (s.ass == 1 && s.r == 13) {
            this.ink(5);
            this.say("Assistant -- head west if you want to go to the center of town.");
        }
        this.ink(0);
        s.badtime = clock();
    }

    // A3.BAS line 1858
    Bow(): void {
        const s = this.state;
        if (s.n != "") {
            s.bn = s.n;
        }
        if (s.bn == "") {
            return;
        }
        const choice1861 = s.bn;
        if (choice1861 === "short bow") {
            s.bd = 6;
            s.bpd = 18;
        } else if (choice1861 === "hand crossbow") {
            s.bd = 8;
            s.bpd = 25;
        } else if (choice1861 === "long bow") {
            s.bd = 8;
            s.bpd = 44;
        } else if (choice1861 === "crossbow") {
            s.bd = 13;
            s.bpd = 50;
        } else if (choice1861 === "heavy crossbow") {
            s.bd = 24;
            s.bpd = 60;
        } else if (choice1861 === "composite bow") {
            s.bd = 15;
            s.bpd = 58;
        } else {
            this.say("That is not a valid bow.");
            return;
        }
        if (s.n != "") {
            this.say("Successfully readied " + s.bn + " for shooting.");
        }
    }

    // A3.BAS line 1887
    async Buy(): Promise<void> {
        const s = this.state;
        let v_armorname = "";
        let v_typeofbuy_str = "";
        let v_pgp = 0;
        v_typeofbuy_str = "object";
        const choice1889 = s.desc[s.r];
        if (choice1889 === "Food Market") {
            if (s.n == "chicken leg") {
                v_pgp = 10;
            } else if (s.n == "loaf of bread") {
                v_pgp = 10;
            } else if (s.n == "corn ear") {
                v_pgp = 8;
            } else if (s.n == "full ration") {
                v_pgp = 30;
            } else if (s.n == "side of meat") {
                v_pgp = 50;
            } else if (s.n == "flask of wine") {
                v_pgp = 25;
            }
        } else if (choice1889 === "Blacksmith Shop") {
            if (s.n == "dagger") {
                v_pgp = 25;
            } else if (s.n == "shortsword") {
                v_pgp = 130;
            } else if (s.n == "mace") {
                v_pgp = 150;
            } else if (s.n == "spear") {
                v_pgp = 300;
            } else if (s.n == "broadsword") {
                v_pgp = 400;
            } else if (s.n == "lance") {
                v_pgp = 700;
            } else if (s.n == "longsword") {
                v_pgp = 900;
            } else if (s.n == "silver sword") {
                v_pgp = 2500;
            } else if (s.n == "full plate") {
                v_pgp = 5000;
                v_typeofbuy_str = "armor";
            } else if (s.n == "light plate") {
                v_pgp = 2000;
                v_typeofbuy_str = "armor";
            } else if (s.n == "chain mail") {
                v_pgp = 500;
                v_typeofbuy_str = "armor";
            } else if (s.n == "studded leather") {
                v_pgp = 150;
                v_typeofbuy_str = "armor";
            } else if (s.n == "leather armor") {
                v_pgp = 45;
                v_typeofbuy_str = "armor";
            }
        } else if (choice1889 === "Spellcaster's Clearance Shack") {
            if (s.n == "healing potion") {
                v_pgp = 120;
            } else if (s.n == "cure") {
                v_pgp = 150;
            } else if (s.n == "acid") {
                v_pgp = 100;
            } else if (s.n == "rod") {
                v_pgp = 380;
            } else if (s.n == "wishbone") {
                v_pgp = 50;
            } else if (s.n == "snake whistle") {
                v_pgp = 60;
            } else if (s.n == "spell book") {
                v_pgp = 200;
            } else if (s.n == "wand") {
                v_pgp = 600;
            } else if (s.n == "ivory staff") {
                v_pgp = 7000;
            }
        } else if (choice1889 === "Archery Workshop") {
            v_typeofbuy_str = "bow";
            if (s.n == "short bow") {
                v_pgp = 99;
            } else if (s.n == "hand crossbow") {
                v_pgp = 140;
            } else if (s.n == "long bow") {
                v_pgp = 600;
            } else if (s.n == "crossbow") {
                v_pgp = 1300;
            } else if (s.n == "heavy crossbow") {
                v_pgp = 2500;
            } else if (s.n == "composite bow") {
                v_pgp = 5800;
            } else if (s.n == "arrow" || s.n == "arrows") {
                this.say("How many?", 1);
                v_pgp = val(await this.ask(""));
                v_pgp = val(v_pgp);
                v_typeofbuy_str = "arrows";
            }
        } else if (choice1889 === "Harlan's Animal Shop and Veterinary Clinic") {
            v_typeofbuy_str = "pet";
            if (s.n == "ferret") {
                v_pgp = 23;
            } else if (s.n == "rat terrier") {
                v_pgp = 16;
            } else if (s.n == "hunting dog") {
                v_pgp = 200;
            } else if (s.n == "wolf") {
                v_pgp = 450;
            } else if (s.n == "trained cobra") {
                v_pgp = 98;
            } else if (s.n == "pigeon") {
                v_pgp = 15;
            } else if (s.n == "falcon") {
                v_pgp = 240;
            } else if (s.n == "harpy eagle") {
                v_pgp = 600;
            }
        } else if (choice1889 === "Old lawn, Sprouting Scrub Trees") {
            if (s.n == "mushroom") {
                v_pgp = 50;
            } else if (s.n == "spritzer hair") {
                v_pgp = 30;
            } else if (s.n == "acid") {
                v_pgp = 80;
            } else if (s.n == "draught of visions") {
                v_pgp = 140;
            } else if (s.n == "vanish potion") {
                v_pgp = 200;
            } else if (s.n == "healing potion") {
                v_pgp = 80;
            } else if (s.n == "gold potion") {
                v_pgp = 500;
            } else if (s.n == "mana draught") {
                v_pgp = 400;
            } else if (s.n == "cure") {
                v_pgp = 110;
            }
        } else if (choice1889 === "Snack Bar") {
            if (s.n == "burger") {
                v_pgp = 10;
            } else if (s.n == "sandwich") {
                v_pgp = 8;
            } else if (s.n == "banana") {
                v_pgp = 5;
            }
        } else if (choice1889 === "Music Store") {
            if (s.n == "ear plugs") {
                v_pgp = 20;
            } else if (s.n == "snake whistle") {
                v_pgp = 50;
            } else if (s.n == "flute") {
                v_pgp = 100;
            } else if (s.n == "horn") {
                v_pgp = 200;
            }
        } else if (choice1889 === "Book Shop") {
            s.n = lower(s.n);
            if (this.InvOBJ(s.n, -s.r) > 0) {
                if (s.n == "potions of clout") {
                    v_pgp = 800;
                } else if (s.n == "the colorful history of adilon") {
                    v_pgp = 50;
                } else if (s.n == "how to kill things") {
                    v_pgp = 50;
                }
            }
        } else {
            this.say("You can't buy things here.");
            return;
        }
        if (v_pgp == 0) {
            this.say("That is not for sale here.");
            return;
        } else if (v_pgp > s.gp) {
            this.say("You don't have enough money.");
            return;
        }
        const choice2065 = v_typeofbuy_str;
        if (choice2065 === "object" || choice2065 === "bow") {
            await this.CreateOBJ(-1, s.n);
            if (s.ass == 1) {
                this.ink(5);
                if (v_typeofbuy_str == "bow") {
                    this.say(
                        concat(concat('Assistant -- Type "ready ', s.n), '" to set this as your wielded bow.'),
                    );
                    this.say('Assistant -- Type "load bow" so you can be ready to shoot if you get attacked.');
                    this.ink(0);
                } else if (s.n == "wand" || s.n == "ivory staff") {
                    this.say("Assistant -- That's a good weapon to have if you're a spellcaster.");
                    this.say("Assistant -- It makes all your spells more powerful.");
                } else if (s.n == "rod" || s.n == "wishbone") {
                    this.say(concat(concat('Assistant -- Type "use ', s.n), '" to use this.'));
                } else if (s.n == "snake whistle") {
                    this.say("Assistant -- With this, some types of snakes can be subdued and tamed.");
                    this.say('Assistant -- Type "capture <snake>".');
                }
            }
        } else if (choice2065 === "armor") {
            v_armorname = s.n;
            s.n = s.acn;
            if (s.ass == 1 && s.acn != "none") {
                this.ink(5);
                this.say("Assistant -- you have to sell your old armor before you can get a new set.");
                this.ink(0);
            }
            if (s.acn != "none") {
                await this.Sell();
            }
            if (s.acn != "none") {
                this.say("Transaction canceled.");
                return;
            }
            s.acn = v_armorname;
            s.n = v_armorname;
            this.Armor();
            if (right(s.n, 5) != "armor") {
                s.n = concat(s.n, " armor");
            }
        } else if (choice2065 === "arrows") {
            s.arrows = s.arrows + v_pgp;
            s.n = String(v_pgp) + " arrows";
        } else if (choice2065 === "pet") {
            s.pettd = 0;
            await this.BuyPet(s.n);
            if (s.pettd == 0) {
                return;
            }
        }
        s.gp = s.gp - v_pgp;
        this.say("Purchased " + s.n + " for" + vbStr(v_pgp) + " gp.");
    }

    // A3.BAS line 2118
    async BuyPet(v_petname = ""): Promise<void> {
        const s = this.state;
        let v_openslot = 0;
        let v_a = 0;
        s.pettd = 0;
        v_openslot = -1;
        for (v_a = 0; v_a <= s.maxpets - 1; v_a += 1) {
            if (s.pet[v_a].name == "") {
                v_openslot = v_a;
                break;
            }
        }
        if (v_openslot == -1) {
            this.say("You have too many pets already.");
            if (s.ass == 1) {
                this.ink(5);
                this.say("Assistant -- you could sell or euthanize one of your existing pets if you want.");
                this.ink(0);
            }
            return;
        }
        await this.NewPet(v_petname, v_openslot);
        s.pettd = -1;
        if (s.ass == 1 && v_openslot == 0) {
            this.ink(5);
            this.say(
                concat(
                    concat(
                        concat(concat("Assistant -- type ", String.fromCharCode(34)), "pets"),
                        String.fromCharCode(34),
                    ),
                    " for information about your pets.",
                ),
            );
            this.ink(0);
        }
    }

    // A3.BAS line 2143
    CalcAllInv(): void {
        const s = this.state;
        let v_a = 0;
        s.allinv = 0;
        for (v_a = 1; v_a <= upperBound(s.obj); v_a += 1) {
            if (s.obj[v_a].place == -1) {
                s.allinv = s.allinv + s.obj[v_a].size;
            }
        }
        s.allinv = round(s.allinv * 100) / 100;
    }

    // A3.BAS line 2155
    Caps(v_capstr = "") {
        const s = this.state;
        let result = "";
        result = concat(upper(left(v_capstr, 1)), lower(right(v_capstr, len(v_capstr) - 1)));
        return result;
    }

    // A3.BAS line 2160
    async CaptureBad(v_number = 0): Promise<void> {
        const s = this.state;
        let v_an = "";
        let v_petnum = 0;
        let v_a = 0;
        let v_stwn_str = "";
        let v_stw2n_str = "";
        let v_star_str = "";
        let v_d = 0;
        let v_direct_str = "";
        const choice2162 = s.b_n[v_number];
        if (choice2162 === "dog" || choice2162 === "ferret" || choice2162 === "marmot") {
            s.n = s.b_n[v_number];
            if (s.n == "dog") {
                s.n = "yapping dog";
            }
            v_petnum = -1;
            for (v_a = 0; v_a <= s.maxpets - 1; v_a += 1) {
                if (s.pet[v_a].name == "") {
                    v_petnum = v_a;
                    break;
                }
            }
            if (v_petnum > -1) {
                this.ink(2);
                this.say(concat(this.Caps(s.n), " utters a cry of protest as you abduct it."));
                await this.NewPet(s.n, v_petnum);
                s.b[v_number] = 0;
                this.say(concat(concat("--", s.n), " is now your pet."));
                return;
            } else {
                this.say("You have too many pets already.");
                return;
            }
        } else if (
            choice2162 === "cobra" ||
            choice2162 === "dust viper" ||
            choice2162 === "viper" ||
            choice2162 === "adder" ||
            choice2162 === "asp" ||
            choice2162 === "serpent"
        ) {
            if (this.InvOBJ("snake whistle") > 0) {
                this.ink(0);
                this.say("You blow the snake whistle...");
                await this.Pause(2);
                s.n = s.b_n[v_number];
                v_petnum = -1;
                for (v_a = 0; v_a <= s.maxpets - 1; v_a += 1) {
                    if (s.pet[v_a].name == "") {
                        v_petnum = v_a;
                        break;
                    }
                }
                if (v_petnum > -1) {
                    const choice2198 = s.n;
                    if (choice2198 === "cobra" || choice2198 === "dust viper") {
                        this.say(concat(concat("Entranced, the ", s.n), " slithers obediently to your heel."));
                    } else {
                        this.say(concat(concat("It's no good!  The ", s.n), " attacks..."));
                        await this.Fight(v_number);
                        return;
                    }
                    await this.NewPet(s.n, v_petnum);
                    s.b[v_number] = 0;
                    this.ink(2);
                    this.say(concat(concat("--", this.Caps(s.n)), " is now your pet."));
                    return;
                } else {
                    this.say("You have too many pets already.");
                    return;
                }
            } else {
                this.say(concat(concat("It's no good!  The ", s.n), " attacks..."));
                await this.Fight(v_number);
            }
        } else if (choice2162 === "wolf" || choice2162 === "dune dog" || choice2162 === "cougar") {
            v_petnum = -1;
            for (v_a = 0; v_a <= s.maxpets - 1; v_a += 1) {
                if (s.pet[v_a].name == "") {
                    v_petnum = v_a;
                    break;
                }
            }
            if (v_petnum == -1) {
                this.say("You have too many pets already.");
                return;
            }
            v_stwn_str = s.wn;
            s.wn = "fist";
            v_stw2n_str = s.w2n;
            s.w2n = "fist";
            v_star_str = s.acn;
            s.acn = "";
            this.Weapon(-1);
            this.Weapon(0);
            this.Armor();
            s.sb_bc = v_number;
            this.BadStats();
            if (s.ass == 1) {
                this.ink(5);
                this.say(
                    concat(
                        concat(
                            "Assistant -- Of course you'll have to prove your strength before ",
                            lower(s.sb_gend),
                        ),
                        "'ll submit...",
                    ),
                );
            }
            s.ohoh = -1;
            v_an = s.b_n[v_number];
            await this.Fight(v_number);
            s.acn = v_star_str;
            s.wn = v_stwn_str;
            s.w2n = v_stw2n_str;
            this.Weapon(-1);
            this.Weapon(0);
            this.Armor();
            if (s.b[v_number] == 0) {
                await this.NewPet(v_an, v_petnum);
                this.say(concat(concat("--", this.Caps(v_an)), " is now your pet."));
            }
        } else if (
            choice2162 === "crocodile" ||
            choice2162 === "feral dog" ||
            choice2162 === "wild boar" ||
            choice2162 === "fungosaur" ||
            choice2162 === "jespridge tail" ||
            choice2162 === "jespridge head"
        ) {
            if (s.ass == 1) {
                this.ink(5);
                this.say("Assistant -- Nope...");
            }
            s.ohoh = -1;
            await this.Fight(v_number);
        } else if (
            choice2162 === "decapod" ||
            choice2162 === "troll" ||
            choice2162 === "stone ogre" ||
            choice2162 === "river demon" ||
            choice2162 === "bog lurker" ||
            choice2162 === "swamp thing" ||
            choice2162 === "swampfish"
        ) {
            if (s.ass == 1) {
                this.ink(5);
                this.say("Assistant -- WHAT ARE YOU THINKING??  You want THAT as a pet?");
            }
            s.ohoh = -1;
            await this.Fight(v_number);
        } else if (choice2162 === "scrub turkey" || choice2162 === "deer") {
            do {
                this.guard();
                v_d = Math.floor(Math.random() * 4);
                if (v_d == 0 && s.no[s.r] > 0) {
                    s.b[v_number] = s.no[s.r];
                    v_direct_str = "north";
                }
                if (v_d == 1 && s.so[s.r] > 0) {
                    s.b[v_number] = s.so[s.r];
                    v_direct_str = "south";
                }
                if (v_d == 2 && s.ea[s.r] > 0) {
                    s.b[v_number] = s.ea[s.r];
                    v_direct_str = "east";
                }
                if (v_d == 3 && s.we[s.r] > 0) {
                    s.b[v_number] = s.we[s.r];
                    v_direct_str = "west";
                }
            } while (-Number(v_direct_str == ""));
            this.ink(2);
            this.say(concat(concat(concat(this.Caps(s.b_n[v_number]), " flees "), v_direct_str), "."));
            if (s.ass == 1) {
                this.ink(5);
                this.say("Assistant -- Oh well, it would have made a crappy pet anyway.");
            }
        } else {
            this.say("Get your hands off me, you lunatic!");
            s.sb_n = s.b_n[v_a];
            this.BadStats();
            if (s.sb_mhp > 0) {
                s.ohoh = -1;
                await this.Fight(v_number);
            }
        }
    }

    // A3.BAS line 2298
    Check(v_place = 0) {
        const s = this.state;
        let result = 0;
        result = 1;
        const choice2301 = v_place;
        if (
            choice2301 === 26 ||
            choice2301 === 27 ||
            choice2301 === 28 ||
            choice2301 === 29 ||
            choice2301 === 122 ||
            choice2301 === 123 ||
            choice2301 === 476 ||
            choice2301 === 484 ||
            choice2301 === 485
        ) {
            if (s.flags[5] == 0) {
                this.say("You can't go that way.");
                this.say("The store is closed.");
                result = 0;
            }
        } else if (choice2301 === 133) {
            if (s.b[125] == s.r) {
                this.say("potions dealer - sorry, I can't let you in there.");
                result = 0;
            }
        } else if (choice2301 === 339) {
            if (s.flags[27] == 0) {
                this.say("You can't go that way.");
                this.say("The door is locked.");
                result = 0;
            }
        } else if (s.r === 538 && choice2301 === 539) {
            if (s.flags[28] == 0) {
                this.say("You can't go that way.");
                this.say("The gate is locked.");
                result = 0;
            }
        }
        if (v_place == 0) {
            this.say("You can't go that way.");
            result = 0;
        }
        if (s.sp <= 0) {
            this.say("You are too weak!");
            result = 0;
        }
        return result;
    }

    // A3.BAS line 2341
    async Conjuref(v_n = ""): Promise<void> {
        const s = this.state;
        let v_pcs = 0;
        let v_typeofmake = "";
        let v_hisc = 0;
        let v_pmp = 0;
        let v_npet = 0;
        let v_conj = Array.from({ length: 21 }, () => "");
        let v_an = 0;
        let v_a = 0;
        if ((Math.random() + Math.random() + Math.random()) * s.hilev > 60 + Math.floor(Math.random() * 40)) {
            v_hisc = -1;
        }
        if (v_hisc) {
            v_conj[1] = "banana";
            v_conj[2] = "club";
            v_conj[3] = "rat terrier";
            v_conj[4] = "pigeon";
            v_conj[5] = "corn ear";
            v_conj[6] = "wishbone";
            v_conj[7] = "shortsword";
            v_conj[8] = "longsword";
            v_conj[9] = "hunting dog";
            v_conj[10] = "owl";
            v_conj[11] = "flask of wine";
            v_conj[12] = "full ration";
            v_conj[13] = "cure";
            v_conj[14] = "wolf";
            v_conj[15] = "falcon";
            v_conj[16] = "silver sword";
            v_conj[17] = "griffon";
            v_conj[18] = "channeled blade";
            v_conj[19] = "Glory Blade";
            v_conj[20] = "seven-headed dog";
            v_n = v_conj[Math.floor(Math.random() * 20) + 1];
        }
        if (s.conjure == 0) {
            this.say("You don't know that spell.");
            return;
        }
        v_typeofmake = "object";
        const choice2376 = v_n;
        if (choice2376 === "banana" || choice2376 === "club") {
            v_pmp = 5;
            if (v_n == "club") {
                v_typeofmake = "weapon";
            }
        } else if (choice2376 === "rat terrier" || choice2376 === "pigeon") {
            v_pmp = 15;
            v_pcs = 2;
            if (this.EmptyPet() == -1) {
                this.say("You have too many pets already.");
                return;
            }
            v_typeofmake = "pet";
        } else if (choice2376 === "shortsword" || choice2376 === "spiked club") {
            v_pmp = 15;
            v_pcs = 2;
            v_typeofmake = "weapon";
        } else if (choice2376 === "corn ear") {
            v_pmp = 10;
            v_pcs = 2;
        } else if (choice2376 === "wishbone") {
            v_pmp = 25;
            v_pcs = 3;
        } else if (choice2376 === "mace" || choice2376 === "broadsword") {
            v_pmp = 30;
            v_pcs = 3;
            v_typeofmake = "weapon";
            v_typeofmake = "weapon";
        } else if (choice2376 === "flask of wine") {
            v_pmp = 25;
            v_pcs = 3;
        } else if (choice2376 === "arrows") {
            v_pmp = 20;
            v_pcs = 3;
            v_an = 10 * (s.conjure - 2);
            s.arrows = s.arrows + v_an;
            v_typeofmake = "arrows";
        } else if (choice2376 === "ferret") {
            v_pmp = 30;
            v_pcs = 4;
            if (this.EmptyPet() == -1) {
                this.say("You have too many pets already.");
                return;
            }
            v_typeofmake = "pet";
        } else if (choice2376 === "loaf of bread" || choice2376 === "chicken leg") {
            v_pmp = 15;
            v_pcs = 3;
        } else if (choice2376 === "full ration") {
            v_pmp = 30;
            v_pcs = 4;
        } else if (choice2376 === "cure") {
            v_pmp = 50;
            v_pcs = 4;
        } else if (choice2376 === "falcon") {
            v_pmp = 50;
            v_pcs = 4;
            if (this.EmptyPet() == -1) {
                this.say("You have too many pets already.");
                return;
            }
            v_typeofmake = "pet";
        } else if (choice2376 === "hunting dog") {
            v_pmp = 50;
            v_pcs = 3;
            if (this.EmptyPet() == -1) {
                this.say("You have too many pets already.");
                return;
            }
            v_typeofmake = "pet";
        } else if (choice2376 === "longsword") {
            v_pmp = 50;
            v_pcs = 4;
            v_typeofmake = "weapon";
        } else if (choice2376 === "owl") {
            v_pmp = 75;
            v_pcs = 5;
            if (this.EmptyPet() == -1) {
                this.say("You have too many pets already.");
                return;
            }
            v_typeofmake = "pet";
        } else if (choice2376 === "wolf") {
            v_pmp = 100;
            v_pcs = 5;
            if (this.EmptyPet() == -1) {
                this.say("You have too many pets already.");
                return;
            }
            v_typeofmake = "pet";
        } else if (choice2376 === "healing potion") {
            v_pmp = 50;
            v_pcs = 5;
        } else if (choice2376 === "silver sword") {
            v_pmp = 100;
            v_pcs = 4;
            v_typeofmake = "weapon";
        } else if (choice2376 === "side of meat") {
            v_pmp = 50;
            v_pcs = 5;
        } else if (choice2376 === "griffon") {
            v_pmp = 200;
            v_pcs = 5;
            if (this.EmptyPet() == -1) {
                this.say("You have too many pets already.");
                return;
            }
            v_typeofmake = "pet";
        } else if (choice2376 === "channeled blade") {
            v_pmp = 200;
            v_pcs = 5;
            v_typeofmake = "weapon";
        } else if (choice2376 === "ivory staff") {
            v_pmp = 300;
            v_pcs = 5;
            v_typeofmake = "weapon";
        } else if (choice2376 === "Glory Blade" || choice2376 === "glory blade") {
            v_n = "Glory Blade";
            v_pmp = 400;
            v_pcs = 6;
            v_typeofmake = "weapon";
        } else if (choice2376 === "ring of doom") {
            v_pmp = 400;
            v_pcs = 6;
        } else if (choice2376 === "seven-headed dog") {
            v_pmp = 300;
            v_pcs = 6;
            if (this.EmptyPet() == -1) {
                this.say("You have too many pets already.");
                return;
            }
            v_typeofmake = "pet";
        } else if (choice2376 === "") {
            this.say("Things you can conjure with your level of skill:");
            if (s.conjure >= 1) {
                this.say("club, banana");
            }
            if (s.conjure >= 2) {
                this.say("rat terrier, pigeon, shortsword, spiked club, corn ear");
            }
            if (s.conjure >= 3) {
                this.say("broadsword, arrows, mace, wishbone, flask of wine, loaf of bread, chicken leg");
            }
            if (s.conjure >= 4) {
                this.say("falcon, hunting dog, cure, full ration, longsword");
            }
            if (s.conjure >= 5) {
                this.say("owl, wolf, healing potion, silver sword, side of meat");
            }
            if (s.conjure >= 6) {
                this.say("griffon, channeled blade, ivory staff");
            }
            if (s.conjure >= 7) {
                this.say("ring of doom, seven-headed dog, Glory Blade");
            }
            if (s.ass == 1) {
                this.ink(5);
                this.say('Assistant -- type "conjure club", "conjure banana", etc.');
            }
            return;
        } else {
            this.say("That is not a valid spell.");
            return;
        }
        if (s.conjure < v_pcs) {
            this.say("You can't make that yet.");
            return;
        }
        if (s.mp < v_pmp) {
            this.say("You have insufficient magic.");
            return;
        }
        s.mp = s.mp - v_pmp;
        this.say("You concentrate and flex you mind...");
        await this.Pause(1);
        this.say(concat("With a crack and a flash of light, you conjure: ", v_n));
        const choice2499 = v_typeofmake;
        if (choice2499 === "object" || choice2499 === "weapon") {
            for (v_a = 1; v_a <= upperBound(s.obj); v_a += 1) {
                if (s.obj[v_a].desc == "conjured" && s.obj[v_a].place != 0) {
                    s.obj[v_a].place = 0;
                    s.obj[v_a].desc = "";
                    this.say(concat(concat("<", this.Caps(s.obj[v_a].name)), " vanishes>"));
                    if (s.wn == s.obj[v_a].name || s.w2n == s.obj[v_a].name) {
                        if (this.InvOBJ(s.wn) == 0) {
                            s.wn = "fist";
                            this.Weapon(0);
                        }
                        if (this.InvOBJ(s.w2n) == 0 || (this.InvOBJ(s.w2n) == 1 && s.w2n == s.wn)) {
                            s.w2n = "fist";
                            this.Weapon(1);
                        }
                    }
                }
            }
            s.obj[await this.CreateOBJ(-1, v_n)].desc = "conjured";
            if (v_typeofmake == "weapon") {
                s.wn = v_n;
                this.Weapon(0);
            }
        } else if (choice2499 === "pet") {
            for (v_a = 0; v_a <= s.maxpets - 1; v_a += 1) {
                if (s.pet[v_a].name == "") {
                    v_npet = v_a;
                    break;
                }
            }
            for (v_a = 0; v_a <= s.maxpets - 1; v_a += 1) {
                if (instr(s.pet[v_a].pettype, "familiar") > 0 && s.pet[v_a].name != "") {
                    v_npet = v_a;
                    break;
                }
            }
            await this.NewPet(v_n, v_npet);
            s.pet[v_npet].level = s.conjure - v_pcs;
            for (v_a = 1; v_a <= s.conjure - v_pcs; v_a += 1) {
                this.LevelPet(v_npet);
            }
            s.pet[v_npet].pettype = concat(s.pet[v_npet].pettype, " familiar");
            s.pet[v_npet].xp = -1;
        }
        if (s.ass == 1 && v_n == "ring of doom") {
            this.ink(5);
            this.say('Assistant -- Type "use ring of doom" to use this on your enemies.');
            this.say("Assistant -- The greater your total magical skills, the more life you steal.");
        }
    }

    // A3.BAS line 2547
    async CreateOBJ(v_p = 0, v_onam = "", v_num = 0): Promise<number> {
        const s = this.state;
        let result = 0;
        let v_a = 0;
        for (v_a = 1; v_a <= upperBound(s.obj); v_a += 1) {
            if (s.obj[v_a].place == 0) {
                break;
            }
        }
        if (v_a > upperBound(s.obj)) {
            this.ink(12);
            this.say("Out of object space.");
            this.ink(0);
            return result;
        }
        s.obj[v_a].eat = 0;
        s.obj[v_a].quantity = 0;
        s.obj[v_a].size = 1;
        s.obj[v_a].desc = "";
        const choice2562 = lower(v_onam);
        if (choice2562 === "hazelnut") {
            s.obj[v_a].eat = 1;
            s.obj[v_a].size = 0.1;
        } else if (
            choice2562 === "burger" ||
            choice2562 === "chicken leg" ||
            choice2562 === "corn ear" ||
            choice2562 === "sandwich" ||
            choice2562 === "banana" ||
            choice2562 === "mushroom" ||
            choice2562 === "lemon" ||
            choice2562 === "apple"
        ) {
            s.obj[v_a].eat = 1;
            s.obj[v_a].size = 0.2;
        } else if (choice2562 === "loaf of bread" || choice2562 === "drumstick") {
            s.obj[v_a].eat = 1;
            s.obj[v_a].size = 0.5;
        } else if (choice2562 === "full ration") {
            s.obj[v_a].eat = 1;
            s.obj[v_a].size = 0.8;
        } else if (choice2562 === "spare rib" || choice2562 === "venison steak" || choice2562 === "salt pork") {
            s.obj[v_a].eat = 1;
            s.obj[v_a].size = 1;
        } else if (choice2562 === "side of meat" || choice2562 === "bag of apples") {
            s.obj[v_a].eat = 1;
            s.obj[v_a].size = 2;
        } else if (choice2562 === "poison" || choice2562 === "acid") {
            s.obj[v_a].eat = 2;
            s.obj[v_a].size = 0.4;
        } else if (
            choice2562 === "healing potion" ||
            choice2562 === "flask of wine" ||
            choice2562 === "barley mead" ||
            choice2562 === "cure" ||
            choice2562 === "mana draught" ||
            choice2562 === "spritzer special"
        ) {
            s.obj[v_a].eat = 2;
            s.obj[v_a].size = 0.4;
        } else if (
            choice2562 === "draught of strength" ||
            choice2562 === "draught of clarity" ||
            choice2562 === "draught of truth" ||
            choice2562 === "vanish potion" ||
            choice2562 === "invisibility potion"
        ) {
            s.obj[v_a].eat = 2;
            s.obj[v_a].size = 0.3;
        } else if (choice2562 === "lemon juice") {
            s.obj[v_a].eat = 2;
            s.obj[v_a].size = 0.2;
        } else if (
            choice2562 === "water" ||
            choice2562 === "watery wine" ||
            choice2562 === "gold potion" ||
            choice2562 === "draught of paradise" ||
            choice2562 === "elixis du brozia" ||
            choice2562 === "sajis amonium"
        ) {
            s.obj[v_a].eat = 2;
            s.obj[v_a].size = 1;
        } else if (
            choice2562 === "draught of visions" ||
            choice2562 === "draught of the wolf" ||
            choice2562 === "draught of the turkey" ||
            choice2562 === "antidote" ||
            choice2562 === "draught of the monster"
        ) {
            s.obj[v_a].eat = 2;
            s.obj[v_a].size = 0.5;
        } else if (
            choice2562 === "draught of confusion" ||
            choice2562 === "draught of insanity" ||
            choice2562 === "brown murk"
        ) {
            s.obj[v_a].eat = 2;
            s.obj[v_a].size = 1;
        } else if (choice2562 === "club" || choice2562 === "dwarven staff") {
        } else if (choice2562 === "shovel" || choice2562 === "rake") {
        } else if (choice2562 === "metal bar" || choice2562 === "mace") {
            s.obj[v_a].size = 1.5;
        } else if (choice2562 === "mongrammed pen") {
            s.obj[v_a].size = 0.25;
        } else if (choice2562 === "gold watch") {
            s.obj[v_a].size = 0.25;
            if (s.ass == 1 && v_p == s.r) {
                this.ink(5);
                this.say("Assistant -- (type 'use watch' to check the time on this watch.)");
                this.ink(0);
            }
        } else if (choice2562 === "gold blob") {
            s.obj[v_a].size = 10;
        } else if (
            choice2562 === "history of benconovic" ||
            choice2562 === "the little bug" ||
            choice2562 === "how to smelt iron" ||
            choice2562 === "the five cavaliers" ||
            choice2562 === "the watertower" ||
            choice2562 === "obscure potions" ||
            choice2562 === "the unicorn of hobbsville"
        ) {
            s.obj[v_a].desc = "library book";
        } else if (
            choice2562 === "how to kill things" ||
            choice2562 === "potions of clout" ||
            choice2562 === "adilon's colorful history"
        ) {
            s.obj[v_a].desc = "book";
        } else if (choice2562 === "talisman") {
            s.obj[v_a].size = 0;
            s.obj[v_a].desc = "Maynard Rose";
        } else if (choice2562 === "dagger") {
            s.obj[v_a].size = 0.5;
        } else if (choice2562 === "rapier") {
            s.obj[v_a].size = 1;
        } else if (choice2562 === "long rapier") {
            s.obj[v_a].size = 1.5;
        } else if (choice2562 === "trident" || choice2562 === "spear") {
            s.obj[v_a].size = 1.5;
        } else if (choice2562 === "lance") {
            s.obj[v_a].size = 3;
        } else if (choice2562 === "razortine") {
            s.obj[v_a].size = 7;
        } else if (choice2562 === "shortsword" || choice2562 === "spiked club") {
            s.obj[v_a].size = 1.5;
        } else if (choice2562 === "magic ring") {
            s.obj[v_a].size = 0.05;
        } else if (choice2562 === "broadsword") {
            s.obj[v_a].size = 2;
        } else if (choice2562 === "longsword") {
            s.obj[v_a].size = 2.5;
        } else if (choice2562 === "silver sword") {
            s.obj[v_a].size = 3;
        } else if (choice2562 === "claymoore") {
            s.obj[v_a].size = 4;
        } else if (choice2562 === "scimitar") {
            s.obj[v_a].size = 1.4;
        } else if (choice2562 === "gleaming sword") {
            s.obj[v_a].size = 3.5;
        } else if (choice2562 === "death scythe") {
            s.obj[v_a].size = 6;
        } else if (choice2562 === "channeled blade") {
            s.obj[v_a].size = 1;
        } else if (choice2562 === "glory blade") {
            s.obj[v_a].size = 10;
        } else if (choice2562 === "short bow") {
            s.obj[v_a].size = 1;
        } else if (choice2562 === "long bow" || choice2562 === "hand crossbow") {
            s.obj[v_a].size = 1.5;
        } else if (choice2562 === "crossbow") {
            s.obj[v_a].size = 2;
        } else if (choice2562 === "heavy crossbow") {
            s.obj[v_a].size = 3;
        } else if (choice2562 === "composite bow") {
            s.obj[v_a].size = 3;
        } else if (choice2562 === "spritzer hair") {
            s.obj[v_a].size = 0.2;
            s.obj[v_a].eat = 1;
        } else if (choice2562 === "bag of gold") {
            s.obj[v_a].size = 0;
            s.obj[v_a].quantity = 1000;
        } else if (choice2562 === "pile of gold") {
            s.obj[v_a].size = 0;
            s.obj[v_a].quantity = 10000;
        } else if (choice2562 === "gold coin") {
            s.obj[v_a].size = 0;
            s.obj[v_a].quantity = 5;
        } else if (
            choice2562 === "recipe" ||
            choice2562 === "list" ||
            choice2562 === "tattered scroll" ||
            choice2562 === "parchment" ||
            choice2562 === "clover leaf"
        ) {
            s.obj[v_a].size = 0;
        } else if (choice2562 === "spell book") {
            s.obj[v_a].size = 1;
        } else if (choice2562 === "ivory staff") {
            s.obj[v_a].size = 2;
        } else if (choice2562 === "wand") {
            s.obj[v_a].size = 0.75;
        } else if (choice2562 === "ochre stone") {
            s.obj[v_a].size = 0.5;
        } else if (choice2562 === "blindfold") {
            s.obj[v_a].size = 0.1;
        } else if (choice2562 === "wishbone" || choice2562 === "rod") {
            s.obj[v_a].size = 0.5;
        } else if (choice2562 === "brass key" || choice2562 === "gate key") {
            s.obj[v_a].size = 0.2;
        } else if (choice2562 === "citrus jewel") {
            s.obj[v_a].size = 0.25;
        } else if (
            choice2562 === "ring of strength" ||
            choice2562 === "ring of life" ||
            choice2562 === "ring of power" ||
            choice2562 === "ring of doom"
        ) {
            s.obj[v_a].size = 0.1;
        } else if (choice2562 === "glammer dust") {
            s.obj[v_a].size = 0;
            s.obj[v_a].eat = 0;
        } else if (choice2562 === "jespridge feather") {
            s.obj[v_a].size = 0.5;
        } else if (choice2562 === "jespridge horn") {
            s.obj[v_a].size = 1;
        } else if (choice2562 === "wolf fang") {
            s.obj[v_a].size = 0.1;
        } else if (choice2562 === "horn") {
            s.obj[v_a].size = 2;
        } else if (choice2562 === "flute") {
            s.obj[v_a].size = 0.5;
        } else if (choice2562 === "ear plugs" || choice2562 === "snake whistle") {
            s.obj[v_a].size = 0.2;
        } else {
            this.say(concat("Created:", v_onam));
        }
        s.obj[v_a].place = v_p;
        s.obj[v_a].name = v_onam;
        if (v_num != 0) {
            s.obj[v_a].quantity = v_num;
        }
        if (v_p == -1) {
            s.allinv = s.allinv + s.obj[v_a].size;
            if (s.allinv > s.msp / 3) {
                this.say("Had to put " + v_onam + " on the ground");
                this.say("(you can't carry that much.)");
                s.obj[v_a].place = s.r;
                s.allinv = s.allinv - s.obj[v_a].size;
            }
        }
        if (this.InvOBJ("gold potion") > 1) {
            await this.DIE();
        }
        result = v_a;
        return result;
    }

    // A3.BAS line 2734
    DelOBJ(v_objname = "", v_roomnumber = -1): void {
        const s = this.state;
        let v_a = 0;
        if (missing(v_roomnumber)) {
            v_roomnumber = -1;
        }
        for (v_a = 1; v_a <= upperBound(s.obj); v_a += 1) {
            if (s.obj[v_a].place == v_roomnumber && s.obj[v_a].name == v_objname) {
                s.obj[v_a].place = 0;
                s.obj[v_a].desc = "";
                if (v_roomnumber === -1) this.CalcAllInv();
                return;
            }
        }
    }

    // A3.BAS line 2748
    async DesertMission(v_qual = ""): Promise<void> {
        const s = this.state;
        let v_a = 0;
        if (v_qual == "") {
            this.say();
            this.say("Excellent!  I'll give you a few moments to collect your wits, but that's");
            this.say("all you're going to get.  I a second or two I'm going to transport you to");
            this.say("this desert I know, far, far away.  It's a dangerous place, and worse for");
            this.say("you, there's nothing to eat.  But let's see what you can make of it, shall");
            this.say("we?  Well then, whenever you're ready...");
            this.say("Press a key...");
            await this.GetKey();
            for (v_a = 1; v_a <= upperBound(s.obj); v_a += 1) {
                if (s.obj[v_a].eat == 1 && s.obj[v_a].place == -1) {
                    s.obj[v_a].place = s.r;
                } else if (s.obj[v_a].name == "wishbone" && s.obj[v_a].place == -1) {
                    s.obj[v_a].place = s.r;
                }
            }
            s.r = 416;
            this.ink(0, 12);
            this.clear();
            await this.Pause(1);
            this.ink(0, 7);
            this.clear();
            s.desertquest = 40;
        } else if (v_qual == "finished") {
            s.r = 459;
            for (v_a = 1; v_a <= upperBound(s.obj); v_a += 1) {
                if (s.obj[v_a].place >= 411 && s.obj[v_a].place <= 458) {
                    s.obj[v_a].place = 0;
                    s.obj[v_a].desc = "";
                }
            }
            await this.Pause(5);
            this.ink(0, 12);
            this.clear();
            await this.Pause(1);
            this.ink(0, 7);
            this.clear();
            this.say("Maynard Rose geets you at the door of his hut.");
            await this.Pause(2);
            this.say();
            this.say("Look at you!  Amazing.  I never thought you'd survive.  You know, you're");
            this.say("quite lucky I even remembered to bring you back.  Forty days is a long");
            this.say("time to forget something like that.  Ha, ha, just kidding!  My memory's as");
            this.say("good as it ever was.  But seriously... you must be hungry.  Here.  Drink");
            this.say("this.");
            await this.Pause(5);
            this.ink(2);
            s.sp = s.msp;
            s.hungry = 0;
            this.say("--received draught of strength");
            await this.Pause(2);
            this.ink(0);
            this.say();
            this.say("Any time you want to learn some magic, now, I'll be right here.  You've");
            this.say("earned the right to be called my student.");
            this.say();
            this.say("One more thing - I know it's a long and difficult journey to get out here,");
            this.say("and it was probably just luck that you found me the first time, so take");
            this.say("this talisman.  As long as you carry it with you, all you have to do is say");
            this.say('the magic words, which would be... let\'s see... how about "sajis amonium"?');
            this.say('Too hard?  All right then, how about "Marynard Rose"?  My name, you see.');
            this.say("Say my name and the talisman will bring you to me.");
            this.ink(2);
            this.say("--received talisman");
            await this.CreateOBJ(-1, "talisman");
            this.ink(0);
            this.say();
            this.say("Until then... Good luck with your adventures, whatever they may be!");
            s.flags[23] = -1;
        } else if (v_qual == "wait") {
            if (s.desertquest > 0) {
                s.hungry = s.hungry + s.mhp / 80 + s.msp / 80;
                s.desertquest = s.desertquest - 1;
                if (
                    this.InvOBJ("mushroom", 456) == 0 &&
                    (Math.floor(Math.random() * 2) == 1 || this.InvOBJ("mushroom") < 5)
                ) {
                    await this.CreateOBJ(456, "mushroom");
                }
                if (
                    this.InvOBJ("mushroom", 457) == 0 &&
                    (Math.floor(Math.random() * 2) == 1 || this.InvOBJ("mushroom") < 5)
                ) {
                    await this.CreateOBJ(457, "mushroom");
                }
                if (
                    this.InvOBJ("mushroom", 458) == 0 &&
                    (Math.floor(Math.random() * 2) == 1 || this.InvOBJ("mushroom") < 5)
                ) {
                    await this.CreateOBJ(458, "mushroom");
                }
                if (
                    this.InvOBJ("mushroom", 454) == 0 &&
                    (Math.floor(Math.random() * 2) == 1 || this.InvOBJ("mushroom") < 5)
                ) {
                    await this.CreateOBJ(454, "mushroom");
                }
                this.ink(6);
                this.say("=================");
                if (s.desertquest != 1) {
                    this.say(concat(concat("  ", s.desertquest), " days remain."));
                } else {
                    this.say("  1 day remains.");
                }
                this.say("=================");
                if (s.desertquest == 0) {
                    await this.DesertMission("finished");
                }
            }
        }
    }

    // A3.BAS line 2924
    Documentation(): void {
        const s = this.state;
    }

    // A3.BAS line 2960
    async DrinkEat(): Promise<void> {
        const s = this.state;
        let v_a = 0;
        let v_peta = 0;
        let v_yn_str = "";
        s.n = lower(s.n);
        const choice2963 = s.n;
        if (choice2963 === "poison") {
            s.psn = s.psn + 20;
        } else if (choice2963 === "healing potion") {
            await this.NewPlayerCondition("healing potion");
        } else if (choice2963 === "flask of wine" || choice2963 === "barley mead") {
            await this.NewPlayerCondition(s.n);
            s.mp = Math.floor(s.mp + s.mmp / 10) + 5;
        } else if (choice2963 === "watery wine") {
            s.mp = Math.floor(s.mp + s.mmp / 20) + 3;
            s.sp = Math.floor(s.sp + s.msp / 10);
            s.deplev = s.deplev + 6;
        } else if (choice2963 === "cure") {
            s.psn = s.psn - 20;
            if (s.flags[16] == 0) {
                s.blind = 0;
            } else {
                s.blind = -1;
            }
            s.mp = round(s.mp + s.mmp / 20);
            s.hp = round(s.hp + s.mhp / 8);
            s.sp = round(s.sp + s.msp / 4);
        } else if (choice2963 === "mana draught") {
            await this.NewPlayerCondition("mana draught");
        } else if (choice2963 === "spritzer hair") {
            s.slumber = 100;
            s.psn = 6;
            s.mmp = s.mmp + 5;
        } else if (choice2963 === "spritzer special") {
            s.psn = 10;
            await this.NewPlayerCondition("spritzer special");
        } else if (choice2963 === "vanish potion") {
            this.say("As the potion spreads through your veins, you can feel yourself");
            this.say("becoming more and more transparent. In a moment you are invisible.");
            s.invisible = 40;
        } else if (choice2963 === "invisibility potion") {
            this.say("You doff the potion...");
            this.say("Before you have finished swallowing it, you disappear.");
            s.invisible = 1000;
            if (s.ass == 1) {
                this.ink(5);
                this.say('Assistant -- if you want to become visible again, type "unvanish".');
            }
        } else if (choice2963 === "acid") {
            await this.Pause(2);
            this.ink(15, 4);
            this.clear();
            this.say();
            this.say("Your organs have melted.");
            await this.finish(false);
        } else if (choice2963 === "mushroom") {
            s.hungry = s.hungry - 5;
            await this.NewPlayerCondition("mushroom");
        } else if (choice2963 === "draught of strength") {
            s.sp = s.msp;
            s.hungry = 0;
        } else if (choice2963 === "draught of visions") {
            s.hilev = s.hilev + 10;
            s.higain = 13;
            s.flags[13] = -1;
        } else if (choice2963 === "draught of clarity") {
            await this.NewPlayerCondition("draught of clarity");
        } else if (choice2963 === "draught of truth") {
            await this.NewPlayerCondition("draught of truth");
        } else if (
            choice2963 === "draught of the wolf" ||
            choice2963 === "draught of the boar" ||
            choice2963 === "draught of the turkey" ||
            choice2963 === "draught of the monster"
        ) {
            await this.NewPlayerCondition(s.n);
        } else if (choice2963 === "antidote") {
            await this.NewPlayerCondition("antidote");
        } else if (choice2963 === "draught of paradise") {
            s.hp = s.mhp;
            s.sp = s.msp;
            s.mp = s.mmp;
            for (v_a = 0; v_a <= s.maxpets - 1; v_a += 1) {
                s.pet[v_a].hp = s.pet[v_a].mhp;
            }
            s.hungry = 0;
            s.psn = 0;
            for (v_a = 0; v_a <= upperBound(s.playerconditions); v_a += 1) {
                s.playerconditions[v_a].name = "";
                s.playerconditions[v_a].maxage = 0;
            }
        } else if (choice2963 === "gold potion") {
            s.hp = s.mhp;
            s.sp = s.msp;
            s.mp = s.mmp;
            s.bonusb = s.attack;
        } else if (choice2963 === "lemon") {
            s.hungry = 0;
            s.psn = s.psn - 10;
            if (s.psn < 0) {
                s.psn = 0;
            }
            s.healtime = clock() - 20;
        } else if (choice2963 === "draught of confusion") {
            await this.NewPlayerCondition("draught of visions");
            await this.NewPlayerCondition("draught of clarity");
        } else if (choice2963 === "draught of insanity") {
            await this.NewPlayerCondition("draught of insanity");
        } else if (choice2963 === "brown murk") {
            s.psn = 112;
        } else if (choice2963 === "rancid brine") {
            s.psn = 40;
        } else if (choice2963 === "sajis amonium") {
            await this.NewPlayerCondition("sajis amonium");
        } else if (choice2963 === "elixis du brozia") {
            this.say("You doff the potion", 1);
            await this.Pause(1);
            this.say(".", 1);
            await this.Pause(1);
            this.say(".", 1);
            await this.Pause(1);
            this.say(".");
            this.say("You gasp for breath, your lungs suddenly emptied of air.  Your");
            this.say("legs give way beneath you.  The world fades gray; you black out.");
            await this.Pause(4);
            this.say();
            this.say("A moment later, you regain consciousness.  You stand up, feeling the");
            this.say("potion course through you.  Your clothing tears as new muscles burst");
            this.say("from your limbs.");
            this.say("Your RAW POWER increased!");
            if (s.ass > 0) {
                this.ink(5);
                this.say('Assistant -- Type "stats", why don\'t you...');
            }
            const choice3101 = s.class;
            if (choice3101 === "thief") {
                s.archery = s.archery + 100;
                s.msp = s.msp + 200;
                s.sp = s.sp + 100;
                s.mhp = s.mhp + 100;
                s.hp = s.hp + 50;
                s.healed = s.healed + 10;
                s.coor = s.coor + 4;
                s.agility = s.agility + 8;
                s.attack = s.attack + 15;
                s.offhand = 1;
                s.maxpets = s.maxpets + 1;
                s.vanish = s.vanish + 2;
                if (s.vanish > 7) {
                    s.vanish = 7;
                }
                s.trance = s.trance + 1;
                s.archery = s.archery + 20;
            } else if (choice3101 === "cleric") {
                s.archery = s.archery + 50;
                s.healed = s.healed + 25;
                s.msp = s.msp + 100;
                s.sp = s.sp + 50;
                s.mhp = s.mhp + 100;
                s.hp = s.hp + 50;
                s.mmp = s.mmp + 100;
                s.mp = s.mp + 50;
                s.attack = s.attack + 10;
                s.coor = s.coor + 2;
                s.agility = s.agility + 3;
                s.offhand = 1;
                s.maglev = s.maglev + 11;
                s.bolt = s.bolt + 3;
                if (s.bolt > 6) {
                    s.bolt = 6;
                }
                s.fire = s.fire + 2;
                if (s.fire > 7) {
                    s.fire = 7;
                }
                s.blades = s.blades + 2;
                if (s.blades > 7) {
                    s.blades = 7;
                }
                s.flex = 8;
                s.vanish = s.vanish + 1;
                s.trance = s.trance + 1;
                s.archery = s.archery + 40;
            } else if (choice3101 === "fighter") {
                s.mhp = s.mhp + 200;
                s.hp = s.hp + 100;
                s.msp = s.msp + 200;
                s.sp = s.sp + 100;
                s.healed = s.healed + 10;
                s.attack = s.attack + 30;
                s.coor = s.coor + 8;
                s.agility = s.agility + 4;
                s.bolt = 7;
                s.bloodlust = s.bloodlust + 4;
                if (s.bloodlust > 7) {
                    s.bloodlust = 7;
                }
            } else if (choice3101 === "spellcaster") {
                s.mhp = s.mhp + 50;
                s.hp = s.hp + 25;
                s.msp = s.msp + 50;
                s.sp = s.sp + 25;
                s.mmp = s.mmp + 200;
                s.mp = s.mp + 100;
                s.maglev = s.maglev + 25;
                s.bolt = 7;
                s.fire = 7;
                s.blades = 7;
                s.vanish = s.vanish + 3;
                if (s.vanish > 7) {
                    s.vanish = 7;
                }
                s.flex = s.flex + 2;
                if (s.flex > 7) {
                    s.flex = 7;
                }
                if (s.powermaxout < 3) {
                    s.powermaxout = 3;
                }
                s.attack = s.attack + 10;
            }
        } else {
            if (s.hungry < 0) {
                this.ink(0);
                this.say("You are too full.");
                return;
            }
            const choice3163 = s.n;
            if (choice3163 === "chicken leg") {
                s.hungry = s.hungry - 10;
                s.sp = Math.floor(s.sp + s.msp * 0.2) + 10;
            } else if (choice3163 === "drumstick") {
                s.hungry = s.hungry - 20;
                s.sp = Math.floor(s.sp + s.msp * 0.3) + 15;
            } else if (choice3163 === "corn ear") {
                s.hungry = s.hungry - 8.5;
                s.sp = Math.floor(s.sp + s.msp * 0.125) + 6;
            } else if (choice3163 === "loaf of bread") {
                s.hungry = s.hungry - 22;
                s.sp = Math.floor(s.sp + s.msp * 0.16) + 3;
            } else if (
                choice3163 === "full ration" ||
                choice3163 === "spare rib" ||
                choice3163 === "venison steak" ||
                choice3163 === "salt pork"
            ) {
                s.hungry = s.hungry - 40;
                s.sp = Math.floor(s.sp + s.msp * 0.4) + 20;
            } else if (choice3163 === "burger") {
                s.hungry = s.hungry - 13;
                s.sp = Math.floor(s.sp + s.msp * 0.15) + 8;
            } else if (choice3163 === "sandwich") {
                s.hungry = s.hungry - 9;
                s.sp = Math.floor(s.sp + s.msp * 0.125) + 6;
            } else if (choice3163 === "banana") {
                s.hungry = s.hungry - 8;
                s.sp = Math.floor(s.sp + s.msp * 0.08) + 4;
            } else if (choice3163 === "apple") {
                s.hungry = s.hungry - 5;
                s.sp = Math.floor(s.sp + s.msp * 0.08) + 4;
            } else if (choice3163 === "hazelnut") {
                s.hungry = s.hungry - 3;
                s.sp = Math.floor(s.sp + s.msp * 0.008) + 4;
            } else if (choice3163 === "side of meat") {
                if (s.hungry < 70) {
                    this.ink(8);
                    this.say("Could not finish entire thing.  Placed leftovers in your inventory.");
                    await this.CreateOBJ(-1, "spare rib");
                    s.hungry = s.hungry + 40;
                    s.sp = s.sp - 20;
                }
                s.hungry = s.hungry - 80;
                s.sp = Math.floor(s.sp + s.msp * 0.6) + 30;
            } else if (choice3163 === "water") {
                s.sp = s.sp + Math.floor(s.msp * 0.05) + 2;
                this.say("Your thirst is quenched.");
            } else {
                v_peta = -1;
                for (v_a = 0; v_a <= upperBound(s.pet); v_a += 1) {
                    if (lower(s.pet[v_a].name) == s.n) {
                        v_peta = v_a;
                        break;
                    }
                }
                if (v_peta == -1) {
                    for (v_a = 0; v_a <= upperBound(s.pet); v_a += 1) {
                        if (lower(s.pet[v_a].pettype) == s.n) {
                            v_peta = v_a;
                            break;
                        }
                    }
                }
                if (v_peta == -1) {
                    this.ink(8);
                    this.say("You don't have that.");
                    this.ink(0);
                    return;
                }
                this.say(
                    concat(
                        concat(concat(concat("Kill and eat ", s.pet[v_peta].name), ", "), s.pet[v_peta].pettype),
                        "?  (y/n)",
                    ),
                );
                v_yn_str = await this.GetYN();
                if (v_yn_str == "n") {
                    this.say("Never mind.");
                    return;
                }
                s.sb_bc = 0;
                s.sb_n = "";
                this.BadStats();
                s.sb_n = s.pet[v_peta].name;
                s.b_n[0] = s.pet[v_peta].name;
                s.b[0] = s.r;
                s.pet[v_peta].name = "";
                s.sb_hp = s.pet[v_peta].hp * 2;
                s.sb_mhp = s.sb_hp;
                s.sb_dam = s.pet[v_peta].damage * 2;
                s.sb_pdam = s.pet[v_peta].pdamage * 2;
                s.sb_ag = s.pet[v_peta].ag;
                s.sb_co = s.pet[v_peta].ag * 1.5;
                s.sb_ac = Math.random() * s.pet[v_peta].ac;
                s.sb_acpd = Math.random() * s.pet[v_peta].ac;
                s.sb_acmd = Math.random() * s.pet[v_peta].ac;
                const choice3260 = s.pet[v_peta].pettype;
                if (choice3260 === "pigeon") {
                    s.sb_wn = "beak";
                    s.sb_wntype = "Spear";
                } else if (
                    choice3260 === "owl" ||
                    choice3260 === "falcon" ||
                    choice3260 === "harpy eagle" ||
                    choice3260 === "griffon"
                ) {
                    s.sb_wn = "talons";
                    s.sb_wntype = "Spear";
                } else if (
                    choice3260 === "dune dog" ||
                    choice3260 === "wolf" ||
                    choice3260 === "hunting dog" ||
                    choice3260 === "rat terrier" ||
                    choice3260 === "ferret"
                ) {
                    s.sb_wn = "teeth";
                    s.sb_wntype = "Teeth";
                } else if (choice3260 === "cougar") {
                    s.sb_wn = "claws";
                    s.sb_wntype = "Sword";
                } else if (choice3260 === "cobra" || choice3260 === "trained cobra") {
                    s.sb_wn = "dripping fangs";
                    s.sb_wntype = "Spear";
                    s.sb_spell = "poison";
                } else if (choice3260 === "dust viper") {
                    this.BadStats();
                } else if (choice3260 === "seven-headed dog") {
                    s.sb_wn = "snapping jaws";
                    s.sb_wntype = "Teeth";
                }
                await this.Fight(0);
                s.sp = s.sp + s.pet[v_peta].mhp;
                s.hungry = s.hungry - s.pet[v_peta].mhp;
                s.n = concat(concat(concat(s.sb_n, ", "), s.pet[v_peta].pettype), ",");
            }
        }
        this.DelOBJ(s.n);
        this.ink(6);
        this.say(concat(s.n, " was consumed."));
        this.ink(0);
        if (s.sp > this.MaxAttack()) {
            s.sp = this.MaxAttack();
        }
        if (s.mp > s.mmp) {
            s.mp = s.mmp;
        }
        if (s.hp > s.mhp) {
            s.hp = s.mhp;
        }
        if (s.hungry < -5) {
            s.hungry = -5;
        }
    }

    // A3.BAS line 3302
    EmptyPet() {
        const s = this.state;
        let result = 0;
        let v_a = 0;
        result = -1;
        for (v_a = 0; v_a <= s.maxpets - 1; v_a += 1) {
            if (s.pet[v_a].name == "") {
                result = v_a;
                return result;
            }
        }
        for (v_a = 0; v_a <= s.maxpets - 1; v_a += 1) {
            if (instr(s.pet[v_a].pettype, "familiar") > 0) {
                result = v_a;
                return result;
            }
        }
        return result;
    }

    // A3.BAS line 3316
    async Fight(v_a = 0): Promise<void> {
        const s = this.state;
        let v_sb_pd = 0;
        let v_wh = 0;
        let v_inputed = 0;
        let v_tohit = 0;
        let v_hitted = 0;
        let v_auto = 0;
        let v_dam = 0;
        let v_pdam = 0;
        let v_mdam = 0;
        let v_tdam = 0;
        let v_d = 0;
        let v_ikey_str = "";
        let v_cm_str = "";
        let v_att = 0;
        let v_hitgt = 0;
        let v_dt = 0;
        if (s.slumber < 0) {
            s.slumber = 0;
        }
        s.sb_n = s.b_n[v_a];
        s.sb_bc = v_a;
        s.sb_exp = 0;
        this.ink(8);
        if (s.flags[25] == -1 || s.trance == 7) {
            if (s.sb_n == "doppleganger") {
                s.sb_n = "mirror beast";
            }
        }
        if (s.b_n[v_a] == "wraith" || s.b_n[v_a] == "wisp" || s.b_n[v_a] == "beatific monster") {
            s.invisible = 0;
        }
        if ((s.owow || s.bowready) && s.bn == "") {
            s.owow = 0;
            s.bowready = 0;
            this.say("You don't have a bow.");
            return;
        }
        if ((s.owow || s.bowready) && s.arrows == 0) {
            s.owow = 0;
            s.bowready = 0;
            this.say("You are out of arrows.");
            return;
        }
        if (s.flags[14]) {
            s.owow = 0;
            s.bowready = 0;
        }
        if (s.sb_bc != 0) {
            this.BadStats();
        }
        if (s.blind != 0 && s.flags[14] == 0) {
            if (s.sb_n == "Beatific Monster") {
                s.ohoh = 0;
                return;
            }
            if (s.ohoh == -1) {
                s.sb_n = "unseen attacker";
            }
            if (lower(s.sb_wntype) == "sword") {
                s.sb_wn = "something sharp";
            }
            if (lower(s.sb_wntype) == "spear") {
                s.sb_wn = "something pointy";
            }
            if (lower(s.sb_wntype) == "club") {
                s.sb_wn = "something hard";
            }
            if (lower(s.sb_wntype) == "fire") {
                s.sb_wn = "burning heat";
            }
        } else if (s.hilev > 40) {
            if (s.sb_n == "Beatific Monster") {
                s.sb_hp = s.sb_hp / 2;
                v_sb_pd = v_sb_pd / 2;
            }
            v_wh = Math.floor(Math.random() * 6);
            if (v_wh == 0) {
                s.sb_n = "the bad guy";
            } else if (v_wh == 1) {
                s.sb_n = "Sgt. Butterscotch";
            } else if (v_wh == 2) {
                s.sb_n = "someone";
            } else if (v_wh == 3) {
                s.sb_n = "green corn-anemonie";
            } else if (v_wh == 4) {
                s.sb_n = "some crazy guy";
            } else if (v_wh == 5) {
                s.sb_n = "sea lion";
            }
            if (lower(s.sb_wntype) == "sword") {
                s.sb_wn = "something sharp";
            }
            if (lower(s.sb_wntype) == "spear") {
                s.sb_wn = "something pointy";
            }
            if (lower(s.sb_wntype) == "club") {
                s.sb_wn = "something hard";
            }
            if (lower(s.sb_wntype) == "fire") {
                s.sb_wn = "burning heat";
            }
        }
        if (s.sb_mhp == 0) {
            this.say("They don't want to fight.");
            return;
        }
        if (this.InvOBJ("ring of strength") > 0) {
            if (s.bonusb < s.attack / 2) {
                s.bonusb = s.attack / 2;
            }
        }
        if (instr(s.b_a[s.sb_bc], "angry") == 0) {
            s.b_a[s.sb_bc] = concat(s.b_a[s.sb_bc], "angry");
        }
        this.ink(0);
        let phase: string = "attack";
        battle: while (true) {
            this.guard();
            switch (phase) {
                case "attack":
                    if (s.owow || s.bowready) {
                        await this.Shoot();
                        if (s.sb_hp <= 0) {
                            phase = "vic";
                            continue battle;
                        }
                    }
                    if (s.ohoh == -1) {
                        phase = "opponent";
                        continue battle;
                    }
                case "turn":
                    v_inputed = 0;
                    v_tohit = s.sb_ag * Math.random();
                    v_hitted = s.coor * Math.random();
                    if (s.sb_n == "snarling dog" && this.InvOBJ("chicken leg", s.r) > 0) {
                        s.sb_ag = 0;
                    }
                    v_hitted = v_hitted * (1 + s.trancebonus);
                    v_hitted = v_hitted * (1 - (Math.random() * s.hilev) / 120);
                    v_hitted = v_hitted * (1 - s.deplev / (s.msp / 2 + 50));
                    if (v_hitted < v_tohit || (s.blind != 0 && Math.floor(Math.random() * 4) != 1)) {
                        s.sb_exp = s.sb_exp + Math.abs(v_tohit - v_hitted) * 4;
                        this.ink(8);
                        this.say("You miss " + s.sb_n + "!");
                        this.ink(0);
                        phase = "endturn";
                        continue battle;
                    }
                    this.Weapon(0);
                    v_auto = Math.floor(Math.random() * s.wd * (s.attack + s.bonusb));
                    v_dam = Math.floor(Math.random() * (s.wd * (s.attack + s.bonusb) - v_auto)) + v_auto;
                    v_dam =
                        v_dam -
                        Math.floor((Math.random() * s.sb_ac) / 2) -
                        Math.floor((Math.random() * s.sb_ac) / 2) -
                        Math.floor((Math.random() * s.sb_ac) / 2);
                    if (v_dam < 0) {
                        v_dam = 0;
                    }
                    v_auto = Math.floor(Math.random() * s.wpd * (s.attack + s.bonusb));
                    v_pdam = Math.floor(Math.random() * (s.wpd * (s.attack + s.bonusb) - v_auto)) + v_auto;
                    v_pdam =
                        v_pdam -
                        Math.floor((Math.random() * s.sb_acpd) / 2) -
                        Math.floor((Math.random() * s.sb_acpd) / 2) -
                        Math.floor((Math.random() * s.sb_acpd) / 2);
                    if (v_pdam < 0) {
                        v_pdam = 0;
                    }
                    v_auto = Math.floor(Math.random() * s.wmd * (s.maglev + s.magbonus));
                    v_mdam = Math.floor(Math.random() * (s.wmd * (s.maglev + s.magbonus) - v_auto)) + v_auto;
                    v_mdam =
                        v_mdam -
                        Math.floor((Math.random() * s.sb_acmd) / 2) -
                        Math.floor((Math.random() * s.sb_acmd) / 2) -
                        Math.floor((Math.random() * s.sb_acmd) / 2);
                    if (v_mdam < 0) {
                        v_mdam = 0;
                    }
                    v_tdam = v_dam + v_pdam + v_mdam;
                    if (s.sb_n == "cloaked vagabond" && s.wn == "rapier") {
                        v_tdam = v_tdam * 2 + 12;
                    }
                    v_d = (v_tdam / s.sb_mhp) * 100;
                    this.GetDoes(v_d, s.wntype);
                    if (v_tdam > s.sb_hp) {
                        v_tdam = s.sb_hp;
                    }
                    s.sb_exp = s.sb_exp + v_tdam;
                    s.sb_hp = s.sb_hp - v_tdam;
                case "endturn":
                    this.PetAttacks();
                    if (s.sp > 0) {
                        s.sp = s.sp - 1;
                    } else if (s.hp > 1) {
                        s.hp = s.hp - 1;
                    }
                    this.say("HP: " + String(Math.floor(s.hp)) + " / " + String(s.mhp), 1);
                    if (this.MaxAttack() < s.msp) {
                        this.ink(12);
                    }
                    this.say("  SP: " + String(Math.floor(s.sp)) + " / " + String(this.MaxAttack()), 1);
                    this.ink(0);
                    this.say("  MP: " + String(Math.floor(s.mp)) + " / " + String(s.mmp));
                    if (s.psn > 0 && s.sb_hp > 0) {
                        this.ink(10);
                        this.say(concat("POISON: ", String(s.psn)));
                    }
                    if (s.invisible > 0 && s.sb_hp > 0) {
                        this.ink(14);
                        this.say(concat("I:", s.invisible));
                        s.invisible = s.invisible - 1;
                    }
                    if (s.blind > 0) {
                        s.blind = s.blind - 1;
                        if (s.blind == 0) {
                            this.ink(14);
                            this.say("The blindness wears off.");
                        }
                    }
                    await this.RunPlayerConditions();
                case "vic":
                    if (s.owow == -1 && s.bn == "") {
                        return;
                    }
                    if (s.sb_hp <= 0) {
                        if (s.sb_n == "Beatific Monster") {
                            s.sb_maglev = s.sb_maglev - 50;
                            if (s.sb_maglev > 0) {
                                this.ink(5);
                                this.say("----------------------------------------");
                                this.say("Beatific monster hums softly to herself.");
                                s.sb_hp = s.sb_mhp;
                                if (v_inputed) {
                                    phase = "opponent";
                                    continue battle;
                                }
                                phase = "userinput";
                                continue battle;
                            }
                        }
                        this.say();
                        this.ink(14);
                        this.say("You defeat " + s.sb_n + "!");
                        await this.Badkill();
                        if (s.sb_spell == "reincarnate" && s.sb_maglev > 0) {
                            const choice3521 = s.sb_n;
                            if (choice3521 === "jespridge head" || choice3521 === "jespridge tail") {
                                if (s.sb_n == "jespridge head") {
                                    s.sb_n = "jespridge tail";
                                    s.b_n[s.sb_bc] = "jespridge tail";
                                } else {
                                    s.sb_n = "jespridge head";
                                    s.b_n[s.sb_bc] = "jespridge head";
                                }
                                s.b_t[s.sb_bc] = 1;
                                this.BadStats();
                                s.sb_maglev = 1;
                            }
                            s.sb_maglev = s.sb_maglev - 1;
                            s.sb_hp = s.sb_mhp;
                            s.sb_exp = 0;
                            s.ohoh = -1;
                            v_ikey_str = await this.GetKey();
                            phase = "opponent";
                            continue battle;
                        } else {
                            this.ink(0);
                            return;
                        }
                    }
                case "userinput":
                    this.ink(0);
                    this.say(")===|[>>>>>>>>>>>>>>>>>>");
                    v_inputed = -1;
                    v_cm_str = lower(await this.ask(""));
                    if (v_cm_str == "") {
                        phase = "opponent";
                        continue battle;
                    }
                    if (instr(v_cm_str, " ") != 0) {
                        s.n = right(v_cm_str, len(v_cm_str) - instr(v_cm_str, " "));
                        s.v = left(v_cm_str, instr(v_cm_str, " ") - 1);
                    } else {
                        s.v = v_cm_str;
                        s.n = "";
                    }
                    await this.Spells();
                    if (v_cm_str == "xa") {
                        phase = "userinput";
                        continue battle;
                    }
                    if (s.r != s.b[s.sb_bc]) {
                        return;
                    }
                    if (s.sb_hp <= 0) {
                        phase = "vic";
                        continue battle;
                    }
                case "opponent":
                    if (s.psn > 0 && s.sb_hp > 0) {
                        s.hp = s.hp - s.psn;
                        s.sb_exp = s.sb_exp + s.psn;
                        s.psn = s.psn - 1;
                        if (s.hp <= 0) {
                            await this.Lose();
                        }
                    } else if (s.psn < 0) {
                        s.psn = 0;
                    }
                    this.ink(0);
                    if (s.ohoh == -1) {
                        if (s.blind == 0) {
                            this.ink(4);
                            this.say(s.sb_n, 1);
                            this.ink(0);
                            this.say(" takes the initiative to attack you!");
                        } else {
                            this.say("You can't see who, but someone attacks you.");
                        }
                        s.ohoh = 0;
                        if (s.ass == 1 && s.sb_n == "Beatific Monster") {
                            this.ink(5);
                            this.say("Assistant -- You can't win...");
                            this.ink(0);
                        }
                    }
                    if (s.sb_spell == "leftattack" && v_att == 0) {
                        v_att = round(Math.random() * (s.sb_max - s.sb_min)) + s.sb_min + 1;
                        if (s.sb_n == "Doppleganger") {
                            s.sb_dam = s.wd * s.attack;
                            s.sb_pdam = s.wpd * s.attack;
                            s.sb_mdam = s.wmd * s.attack;
                            s.sb_wn = s.wn;
                            s.sb_wntype = s.wntype;
                            if (s.flags[24] == -1 || s.trance == 6) {
                                s.sb_dam = (s.wd * s.attack) / 2 + 8;
                                s.sb_pdam = (s.wpd * s.attack) / 2 + 24;
                                s.sb_mdam = 0;
                                s.sb_wn = "claws";
                                s.sb_wntype = "Sword";
                            }
                        } else if (s.sb_n == "desperate thief") {
                            s.sb_dam = 0;
                            s.sb_pdam = 50;
                            s.sb_wn = "dagger";
                            s.sb_wntype = "Spear";
                        }
                    }
                    if (s.flags[14] == 0) {
                        v_hitgt = Math.floor(Math.random() * (6 + s.maxpets));
                        if (v_hitgt < upperBound(s.pet)) {
                            if (s.pet[v_hitgt].name != "") {
                                this.KillPet(v_hitgt);
                                phase = "endopponent";
                                continue battle;
                            }
                        }
                    }
                    if (s.sb_n == "snarling dog" && this.InvOBJ("chicken leg", s.r) > 0) {
                        if (Math.floor(Math.random() * 4) == 0) {
                            this.ink(8);
                            this.say("Snarling dog misses chicken bone!");
                            phase = "endopponent";
                            continue battle;
                        }
                        this.say("Snarling dog attacks chicken leg with teeth!");
                        phase = "endopponent";
                        continue battle;
                    }
                    v_tohit = s.agility * Math.random();
                    v_tohit = v_tohit * (1 - s.deplev / (s.msp / 2 + 50));
                    v_hitted = Math.random() * s.sb_co;
                    if (v_hitted < v_tohit || (s.invisible > 0 && Math.floor(Math.random() * 4) != 1)) {
                        if (s.invisible == 0) {
                            s.sb_exp = s.sb_exp + Math.abs(v_tohit - v_hitted) * 4;
                        }
                        this.ink(8);
                        this.say(concat(s.sb_n, " misses you with " + s.sb_wn + "!"));
                        this.ink(0);
                        phase = "endopponent";
                        continue battle;
                    }
                    v_auto = Math.floor(Math.random() * s.sb_dam);
                    v_dam = Math.floor(Math.random() * (s.sb_dam - v_auto)) + v_auto;
                    s.sb_exp = s.sb_exp + v_dam;
                    v_dam =
                        v_dam -
                        Math.floor((Math.random() * s.ac) / 2) -
                        Math.floor((Math.random() * s.ac) / 2) -
                        Math.floor((Math.random() * s.ac) / 2);
                    if (v_dam < 0) {
                        v_dam = 0;
                    }
                    v_auto = Math.floor(Math.random() * s.sb_pdam);
                    v_pdam = Math.floor(Math.random() * (s.sb_pdam - v_auto)) + v_auto;
                    s.sb_exp = s.sb_exp + v_pdam;
                    v_pdam =
                        v_pdam -
                        Math.floor((Math.random() * s.acpd) / 2) -
                        Math.floor((Math.random() * s.acpd) / 2) -
                        Math.floor((Math.random() * s.acpd) / 2);
                    if (v_pdam < 0) {
                        v_pdam = 0;
                    }
                    v_auto = Math.floor(Math.random() * s.sb_mdam);
                    v_mdam = Math.floor(Math.random() * (s.sb_mdam - v_auto)) + v_auto;
                    s.sb_exp = s.sb_exp + v_mdam;
                    v_mdam =
                        v_mdam -
                        Math.floor((Math.random() * s.acmd) / 2) -
                        Math.floor((Math.random() * s.acmd) / 2) -
                        Math.floor((Math.random() * s.acmd) / 2);
                    if (v_mdam < 0) {
                        v_mdam = 0;
                    }
                    v_tdam = v_dam + v_pdam + v_mdam;
                    s.sb_exp = s.sb_exp + v_tdam;
                    v_dt = (v_tdam / s.mhp) * 100;
                    if (s.sb_spell == "poison") {
                        s.psn = s.psn + v_tdam * s.sb_maglev;
                        s.sb_exp = s.sb_exp + s.psn;
                    }
                    s.hp = s.hp - v_tdam;
                    this.GetDoes(v_dt, s.sb_wntype, -1);
                    if (s.hp <= 0) {
                        await this.Lose();
                    }
                case "endopponent":
                    this.OpponentSpells();
                    if (s.hp <= 0) {
                        await this.Lose();
                    }
                    if (s.slumber != 0) {
                        return;
                    }
                    v_att = v_att - 1;
                    if (v_att > 0) {
                        this.ink(5);
                        this.say(concat(s.sb_n, " attacks with " + s.sb_gend3 + " other hand."));
                        if (s.sb_n == "Doppleganger") {
                            s.sb_dam = s.w2d * s.attack * s.offhand;
                            s.sb_pdam = s.w2pd * s.attack * s.offhand;
                            s.sb_mdam = s.w2md * s.attack * s.offhand;
                            s.sb_wn = s.w2n;
                            s.sb_wntype = s.wntype2;
                            if (s.flags[24] == -1 || s.trance == 6) {
                                s.sb_dam = (s.wd * s.attack * s.offhand) / 2 + 8;
                                s.sb_pdam = (s.wpd * s.attack * s.offhand) / 2 + 24;
                                s.sb_mdam = 0;
                                s.sb_wn = "claws";
                                s.sb_wntype = "Sword";
                            }
                        } else if (s.sb_n == "desperate thief") {
                            s.sb_dam = 20;
                            s.sb_pdam = 0;
                            s.sb_wn = "club";
                            s.sb_wntype = "Club";
                        }
                        this.ink(0);
                        await this.Pause(1);
                        phase = "opponent";
                        continue battle;
                    }
                    phase = "turn";
            }
        }
    }

    // A3.BAS line 3755
    GetDoes(v_dt = 0, v_wtype = "", v_enemy = 0): void {
        const s = this.state;
        let v_does_str = "";
        if (Number(!v_enemy) * -1) {
            v_does_str = concat(
                concat(concat(concat("You graze ", s.sb_gend2), " with "), s.wn),
                ", doing little to no damage.",
            );
            const choice3760 = lower(v_wtype);
            if (choice3760 === "club") {
                if (v_dt >= 5) {
                    v_does_str = concat(
                        concat(concat(concat("You knock ", s.sb_gend2), " with "), s.wn),
                        ", inflicting a minor wound.",
                    );
                }
                if (v_dt >= 10) {
                    v_does_str = concat(
                        concat(concat(concat("You whack ", s.sb_gend2), " with "), s.wn),
                        ", making a jagged cut.",
                    );
                }
                if (v_dt >= 20) {
                    v_does_str = concat(
                        concat(
                            concat(concat(concat(concat("You hit ", s.sb_gend2), " with "), s.wn), ", knocking "),
                            s.sb_gend2,
                        ),
                        " backwards.",
                    );
                }
                if (v_dt >= 30) {
                    v_does_str = concat(
                        concat(
                            concat(
                                concat(concat(concat("You hit ", s.sb_gend2), " with "), s.wn),
                                ", knocking the wind out of ",
                            ),
                            s.sb_gend2,
                        ),
                        ".",
                    );
                }
                if (v_dt >= 40) {
                    v_does_str = concat(
                        concat(concat(concat("You smash ", s.sb_gend2), " with "), s.wn),
                        ", and you hear a bone break.",
                    );
                }
                if (v_dt >= 60) {
                    v_does_str = concat(
                        concat(concat(concat("You crush ", s.sb_gend2), " with "), s.wn),
                        ", damaging organs.",
                    );
                }
                if (v_dt >= 100) {
                    v_does_str = concat(
                        concat(
                            concat(concat(concat(concat("You bash ", s.sb_gend2), " with "), s.wn), ", knocking "),
                            s.sb_gend2,
                        ),
                        " to the ground.",
                    );
                }
                if (v_dt >= 200) {
                    v_does_str = concat(
                        concat(concat(concat("You pulverise ", s.sb_gend2), " with "), s.wn),
                        ", splintering bones.",
                    );
                }
                if (v_dt >= 500) {
                    v_does_str = concat(
                        concat(
                            concat(
                                concat(concat(concat("You send ", s.sb_gend2), " FLYING backwards with "), s.wn),
                                ", and severed body parts fly in",
                            ),
                            String.fromCharCode(13),
                        ),
                        "all directions!",
                    );
                }
            } else if (choice3760 === "sword") {
                if (v_dt >= 5) {
                    v_does_str = concat(
                        concat(concat(concat("You scratch ", s.sb_gend2), " with "), s.wn),
                        ", inflicting a minor wound.",
                    );
                }
                if (v_dt >= 12) {
                    v_does_str = concat(
                        concat(concat(concat("You hit ", s.sb_gend2), " with "), s.wn),
                        ", making a deep gash.",
                    );
                }
                if (v_dt >= 25) {
                    v_does_str = concat(
                        concat(concat(concat("You slash ", s.sb_gend2), " with "), s.wn),
                        ", inflicting a major wound.",
                    );
                }
                if (v_dt >= 40) {
                    v_does_str = concat(
                        concat(concat(concat("You hack ", s.sb_gend2), " with "), s.wn),
                        ", and you hear a bone break.",
                    );
                }
                if (v_dt >= 60) {
                    v_does_str = concat(
                        concat(concat(concat("You lacerate ", s.sb_gend2), " with "), s.wn),
                        ", inflicting a mortal wound.",
                    );
                }
                if (v_dt >= 100) {
                    v_does_str = concat(
                        concat(concat(concat("You hew ", s.sb_gend2), " with "), s.wn),
                        ", severing limbs.",
                    );
                }
                if (v_dt >= 200) {
                    v_does_str = concat(
                        concat(
                            concat(
                                concat(concat(concat("You cleave ", s.sb_gend2), " with "), s.wn),
                                ", slicing ",
                            ),
                            s.sb_gend2,
                        ),
                        " in half.",
                    );
                }
            } else if (choice3760 === "spear") {
                if (v_dt >= 8) {
                    v_does_str = concat(
                        concat(concat(concat("You nick ", s.sb_gend2), " with "), s.wn),
                        ", drawing blood.",
                    );
                }
                if (v_dt >= 17) {
                    v_does_str = concat(
                        concat(concat(concat("You jab ", s.sb_gend2), " with "), s.wn),
                        ", inflicting a minor wound.",
                    );
                }
                if (v_dt >= 35) {
                    v_does_str = concat(
                        concat(concat(concat("You hit ", s.sb_gend2), " with "), s.wn),
                        ", inflicting a major wound.",
                    );
                }
                if (v_dt >= 55) {
                    v_does_str = concat(
                        concat(concat(concat("You stab ", s.sb_gend2), " with "), s.wn),
                        ", damaging organs.",
                    );
                }
                if (v_dt >= 100) {
                    v_does_str = concat(
                        concat(concat(concat("You impale ", s.sb_gend2), " with "), s.wn),
                        ", making vital fluids gush.",
                    );
                }
                if (v_dt >= 200) {
                    v_does_str = concat(
                        concat(concat(concat("You eviscerate ", s.sb_gend2), " with "), s.wn),
                        ", drenching the ground with blood.",
                    );
                }
            } else if (choice3760 === "burn") {
                if (v_dt >= 5) {
                    v_does_str = concat(
                        concat(
                            concat(
                                concat(concat(concat("You graze ", s.sb_gend2), " with "), s.wn),
                                ", singeing ",
                            ),
                            s.sb_gend3,
                        ),
                        " hair.",
                    );
                }
                if (v_dt >= 12) {
                    v_does_str = concat(
                        concat(concat(concat("You scorch ", s.sb_gend2), " with "), s.wn),
                        ", inflicting first-degree burns.",
                    );
                }
                if (v_dt >= 25) {
                    v_does_str = concat(
                        concat(concat(concat("You scald ", s.sb_gend2), " with "), s.wn),
                        ", inflicting second-degree burns.",
                    );
                }
                if (v_dt >= 40) {
                    v_does_str = concat(
                        concat(concat(concat("You ignite ", s.sb_gend2), " with "), s.wn),
                        ", instantly blistering skin.",
                    );
                }
                if (v_dt >= 60) {
                    v_does_str = concat(
                        concat(concat(concat("You roast ", s.sb_gend2), " with "), s.wn),
                        ", making charred flesh sizzle.",
                    );
                }
                if (v_dt >= 100) {
                    v_does_str = concat(
                        concat(
                            concat(
                                concat(concat(concat("You torch ", s.sb_gend2), " with "), s.wn),
                                ", boiling the blood inside ",
                            ),
                            s.sb_gend3,
                        ),
                        " veins.",
                    );
                }
                if (v_dt >= 200) {
                    v_does_str = concat(
                        concat(
                            concat(
                                concat(concat(concat("You incinerate ", s.sb_gend2), " with "), s.wn),
                                ", setting fire to ",
                            ),
                            s.sb_gend3,
                        ),
                        " skeleton.",
                    );
                }
                if (v_dt >= 500) {
                    v_does_str = concat(
                        concat(
                            concat(
                                concat(concat(concat("You cremate ", s.sb_gend2), " with "), s.wn),
                                ", burning ",
                            ),
                            s.sb_gend2,
                        ),
                        " to ash.",
                    );
                }
            } else if (choice3760 === "arrow") {
                v_does_str = concat(s.sb_n, " barely notices your arrow striking " + s.sb_gend2 + ".");
                if (v_dt >= 5) {
                    v_does_str = concat(s.sb_n, " takes minimal damage.");
                }
                if (v_dt >= 10) {
                    v_does_str = concat(s.sb_n, " is minorly wounded.");
                }
                if (v_dt >= 25) {
                    v_does_str = concat(s.sb_n, " sustains a major injury.");
                }
                if (v_dt >= 50) {
                    v_does_str = concat(s.sb_n, " suffers damage to vital organs.");
                }
                if (v_dt >= 100) {
                    v_does_str = concat(s.sb_n, " is slain instantly.");
                }
                if (v_dt >= 400) {
                    v_does_str = concat(s.sb_n, " is ripped messily in half.");
                }
                if (v_dt >= 1000) {
                    v_does_str = concat(s.sb_n, " is completely blown apart.");
                }
                if (v_dt >= 2500) {
                    v_does_str = concat(s.sb_n, " is VAPORIZED.");
                }
            } else if (choice3760 === "newbie" || choice3760 === "powermaxout") {
                v_does_str = concat(s.sb_n, " winces slightly, perhaps at your incompetence.");
                if (v_dt >= 10) {
                    v_does_str = concat(s.sb_n, " is knocked back a step.");
                }
                if (v_dt >= 25) {
                    v_does_str = concat(s.sb_n, " staggers under the force.");
                }
                if (v_dt >= 50) {
                    v_does_str = concat(
                        concat(concat(s.sb_n, " reels backwards, almost knocked off "), s.sb_gend3),
                        " feet.",
                    );
                }
                if (v_dt >= 100) {
                    v_does_str = concat(s.sb_n, " is snuffed out like a candle.");
                }
                if (v_dt >= 500) {
                    v_does_str = concat(
                        concat(concat(s.sb_n, " is swept off "), s.sb_gend3),
                        " feet and out of the time/space continuum!",
                    );
                }
            } else if (choice3760 === "bolt") {
                v_does_str = concat(s.sb_n, " twitches irritably as the bolt strikes.");
                if (v_dt >= 10) {
                    v_does_str = concat(s.sb_n, " is struck with a sizzle.");
                }
                if (v_dt >= 25) {
                    v_does_str = concat(s.sb_n, " is badly zapped.");
                }
                if (v_dt >= 50) {
                    v_does_str = concat(s.sb_n, " howls, and is rendered briefly transparent.");
                }
                if (v_dt >= 100) {
                    v_does_str = concat(s.sb_n, " falls, smoking, to the ground and twitches a couple of times.");
                }
                if (v_dt >= 500) {
                    v_does_str = concat(s.sb_n, " explodes like a knot of pine sap.");
                }
            } else if (choice3760 === "fire") {
                v_does_str = concat(s.sb_n, " is burned slightly.");
                if (v_dt >= 10) {
                    v_does_str = concat(s.sb_n, " stops, drops, and rolls.");
                }
                if (v_dt >= 25) {
                    v_does_str = concat(s.sb_n, " is scorched blisteringly.");
                }
                if (v_dt >= 50) {
                    v_does_str = concat(s.sb_n, " is very seriously torched.");
                }
                if (v_dt >= 100) {
                    v_does_str = concat(s.sb_n, " is crisped like an overdone roast.");
                }
                if (v_dt >= 500) {
                    v_does_str = concat(concat(concat(s.sb_n, " is cremated on "), s.sb_gend3), " feet.");
                }
            } else if (choice3760 === "blades") {
                v_does_str = concat(s.sb_n, " is only scratched.");
                if (v_dt >= 10) {
                    v_does_str = concat(s.sb_n, " suffers some nicks and cuts.");
                }
                if (v_dt >= 25) {
                    v_does_str = concat(s.sb_n, " is slashed rather badly.");
                }
                if (v_dt >= 50) {
                    v_does_str = concat(
                        concat(concat(s.sb_n, " screams as magical knives stab through "), s.sb_gend2),
                        ".",
                    );
                }
                if (v_dt >= 100) {
                    v_does_str = concat(s.sb_n, " is sliced to ribbons.");
                }
            }
        } else {
            v_does_str = concat(
                concat(concat(s.sb_gend, " grazes you with "), s.sb_wn),
                ", doing little to no damage.",
            );
            if (lower(v_wtype) == "club") {
                if (v_dt >= 5) {
                    v_does_str = concat(
                        concat(concat(s.sb_gend, " knocks you with "), s.sb_wn),
                        ", inflicting a minor wound.",
                    );
                }
                if (v_dt >= 10) {
                    v_does_str = concat(
                        concat(concat(s.sb_gend, " hits you with "), s.sb_wn),
                        ", knocking the wind out of you.",
                    );
                }
                if (v_dt >= 18) {
                    v_does_str = concat(
                        concat(concat(s.sb_gend, " hits you with "), s.sb_wn),
                        ", inflicting a major wound.",
                    );
                }
                if (v_dt >= 35) {
                    v_does_str = concat(
                        concat(concat(s.sb_gend, " smashes you with "), s.sb_wn),
                        ", and you hear a bone break.",
                    );
                }
                if (v_dt >= 60) {
                    v_does_str = concat(
                        concat(concat(s.sb_gend, " crushes you with "), s.sb_wn),
                        ", damaging organs.",
                    );
                }
                if (v_dt >= 100) {
                    v_does_str = concat(
                        concat(concat(s.sb_gend, " bashes you with "), s.sb_wn),
                        ", knocking you helplessly to the groung.",
                    );
                }
                if (v_dt >= 200) {
                    v_does_str = concat(
                        concat(concat(concat(s.sb_gend, " brings "), s.sb_gend3), s.sb_wn),
                        " down with a crack, breaking you in two.",
                    );
                }
                if (v_dt >= 500) {
                    v_does_str = concat(
                        concat(
                            concat(
                                concat(concat(s.sb_gend, " sends you FLYING backwards with "), s.sb_wn),
                                ", and severed body parts fly in all",
                            ),
                            String.fromCharCode(13),
                        ),
                        "directions!",
                    );
                }
            } else if (lower(v_wtype) == "sword") {
                if (v_dt >= 5) {
                    v_does_str = concat(
                        concat(concat(s.sb_gend, " scratches you with "), s.sb_wn),
                        ", inflicting a minor wound.",
                    );
                }
                if (v_dt >= 12) {
                    v_does_str = concat(
                        concat(concat(s.sb_gend, " hits you with "), s.sb_wn),
                        ", costing you signifigant blood.",
                    );
                }
                if (v_dt >= 25) {
                    v_does_str = concat(
                        concat(concat(s.sb_gend, " cuts you with "), s.sb_wn),
                        ", inflicting a major wound.",
                    );
                }
                if (v_dt >= 40) {
                    v_does_str = concat(
                        concat(concat(s.sb_gend, " slashes you with "), s.sb_wn),
                        ", slicing deep into your flesh.",
                    );
                }
                if (v_dt >= 60) {
                    v_does_str = concat(
                        concat(concat(s.sb_gend, " lacerates you with "), s.sb_wn),
                        ", doing life-threatening damage.",
                    );
                }
                if (v_dt >= 100) {
                    v_does_str = concat(
                        concat(concat(s.sb_gend, " hews you with "), s.sb_wn),
                        ", severing limbs.",
                    );
                }
                if (v_dt >= 200) {
                    v_does_str = concat(
                        concat(concat(s.sb_gend, " cleaves you with "), s.sb_wn),
                        ", cutting you clean in half.",
                    );
                }
            } else if (lower(v_wtype) == "spear") {
                if (v_dt >= 5) {
                    v_does_str = concat(
                        concat(concat(s.sb_gend, " nicks you with "), s.sb_wn),
                        ", drawing blood.",
                    );
                }
                if (v_dt >= 10) {
                    v_does_str = concat(
                        concat(concat(s.sb_gend, " jabs you with "), s.sb_wn),
                        ", inflicting a minor wound.",
                    );
                }
                if (v_dt >= 25) {
                    v_does_str = concat(
                        concat(concat(s.sb_gend, " hits you with "), s.sb_wn),
                        ", inflicting a major wound.",
                    );
                }
                if (v_dt >= 50) {
                    v_does_str = concat(
                        concat(concat(s.sb_gend, " stabs you with "), s.sb_wn),
                        ", damaging organs.",
                    );
                }
                if (v_dt >= 100) {
                    v_does_str = concat(
                        concat(concat(s.sb_gend, " impales you with "), s.sb_wn),
                        ", making vital fluids gush.",
                    );
                }
            } else if (lower(v_wtype) == "teeth") {
                if (v_dt >= 5) {
                    v_does_str = concat(
                        concat(concat(s.sb_gend, " nips you with "), s.sb_wn),
                        ", inflicting a minor wound.",
                    );
                }
                if (v_dt >= 12) {
                    v_does_str = concat(
                        concat(concat(s.sb_gend, " rakes you with "), s.sb_wn),
                        ", leaving a trail of scratches.",
                    );
                }
                if (v_dt >= 25) {
                    v_does_str = concat(
                        concat(concat(s.sb_gend, " bites you with "), s.sb_wn),
                        ", inflicting a major wound.",
                    );
                }
                if (v_dt >= 40) {
                    v_does_str = concat(
                        concat(concat(s.sb_gend, " chomps you with "), s.sb_wn),
                        ", taking a chunk from your side.",
                    );
                }
                if (v_dt >= 60) {
                    v_does_str = concat(
                        concat(concat(s.sb_gend, " rips you with "), s.sb_wn),
                        ", making vital fluids gush.",
                    );
                }
                if (v_dt >= 100) {
                    v_does_str = concat(
                        concat(concat(s.sb_gend, " shreds you with "), s.sb_wn),
                        ", severing limbs.",
                    );
                }
                if (v_dt >= 200) {
                    v_does_str = concat(
                        concat(concat(s.sb_gend, " crushes you with "), s.sb_wn),
                        ", snapping your bones like matchsticks.",
                    );
                }
            } else if (lower(v_wtype) == "fire") {
                if (v_dt >= 5) {
                    v_does_str = concat(
                        concat(concat(s.sb_gend, " grazes you with "), s.sb_wn),
                        ", singeing your hair.",
                    );
                }
                if (v_dt >= 12) {
                    v_does_str = concat(
                        concat(concat(s.sb_gend, " scorches you with "), s.sb_wn),
                        ", inflicting first-degree burns.",
                    );
                }
                if (v_dt >= 25) {
                    v_does_str = concat(
                        concat(concat(s.sb_gend, " scalds you with "), s.sb_wn),
                        ", inflicting second-degree burns.",
                    );
                }
                if (v_dt >= 40) {
                    v_does_str = concat(
                        concat(concat(s.sb_gend, " ignites you with "), s.sb_wn),
                        ", instantly blistering skin.",
                    );
                }
                if (v_dt >= 60) {
                    v_does_str = concat(
                        concat(concat(s.sb_gend, " roasts you with "), s.sb_wn),
                        ", making charred flesh sizzle.",
                    );
                }
                if (v_dt >= 100) {
                    v_does_str = concat(
                        concat(concat(s.sb_gend, " torches you with "), s.sb_wn),
                        ", boiling the blood inside your veins.",
                    );
                }
                if (v_dt >= 200) {
                    v_does_str = concat(
                        concat(concat(s.sb_gend, " incinerates you with "), s.sb_wn),
                        ", making molten rivulets of your armor.",
                    );
                }
                if (v_dt >= 500) {
                    v_does_str = concat(
                        concat(concat(s.sb_gend, " cremates you with "), s.sb_wn),
                        ", burning you to ash.",
                    );
                }
            } else if (lower(v_wtype) == "electric") {
                if (v_dt >= 5) {
                    v_does_str = concat(
                        concat(concat(s.sb_gend, " sparks you with "), s.sb_wn),
                        ", doing little damage.",
                    );
                }
                if (v_dt >= 10) {
                    v_does_str = concat(
                        concat(concat(s.sb_gend, " sparks you with "), s.sb_wn),
                        ", giving you a minor twinge of pain.",
                    );
                }
                if (v_dt >= 20) {
                    v_does_str = concat(
                        concat(concat(s.sb_gend, " shocks you with "), s.sb_wn),
                        ", making your hair stand on end.",
                    );
                }
                if (v_dt >= 35) {
                    v_does_str = concat(
                        concat(concat(s.sb_gend, " zaps you with "), s.sb_wn),
                        ", burning a patch of skin.",
                    );
                }
                if (v_dt >= 60) {
                    v_does_str = concat(
                        concat(concat(s.sb_gend, " jolts you with "), s.sb_wn),
                        ", and your heart skips a beat.",
                    );
                }
                if (v_dt >= 100) {
                    v_does_str = concat(
                        concat(concat(s.sb_gend, " electrocutes you with "), s.sb_wn),
                        ", dropping you twitching to the ground.",
                    );
                }
                if (v_dt >= 200) {
                    v_does_str = concat(
                        concat(
                            concat(
                                concat(concat(s.sb_gend, " ignites you with "), s.sb_wn),
                                ", and electrical flames shoot from your blistered",
                            ),
                            String.fromCharCode(13),
                        ),
                        "eye sockets.",
                    );
                }
                if (v_dt >= 500) {
                    v_does_str = concat(
                        concat(concat(s.sb_gend, " incinerates you with "), s.sb_wn),
                        ", and a cloud of steaming ash slowly settles.",
                    );
                }
            } else if (lower(v_wtype) == "magic") {
                if (v_dt >= 5) {
                    v_does_str = concat(
                        concat(concat(this.Caps(s.sb_gend3), " "), s.sb_wn),
                        " stings you, making you grit your teeth.",
                    );
                }
                if (v_dt >= 10) {
                    v_does_str = concat(
                        concat(concat(this.Caps(s.sb_gend3), " "), s.sb_wn),
                        " stabs at your ears, and you feel momentarily faint.",
                    );
                }
                if (v_dt >= 20) {
                    v_does_str = concat(
                        concat(concat(this.Caps(s.sb_gend3), " "), s.sb_wn),
                        " hits you full in the face, making your ears ring.",
                    );
                }
                if (v_dt >= 35) {
                    v_does_str = concat(
                        concat(concat(this.Caps(s.sb_gend3), " "), s.sb_wn),
                        " strikes you in the gut, sucking the breath from your lungs.",
                    );
                }
                if (v_dt >= 60) {
                    v_does_str = concat(
                        concat(
                            concat(
                                concat(concat(this.Caps(s.sb_gend3), " "), s.sb_wn),
                                " rolls through you, siezing in your chest, and blackness",
                            ),
                            String.fromCharCode(13),
                        ),
                        "creeps into the corners of your vision.",
                    );
                }
                if (v_dt >= 100) {
                    v_does_str = concat(
                        concat(
                            concat(
                                concat(concat(this.Caps(s.sb_gend3), " "), s.sb_wn),
                                " sweeps your feet from under you, etching cold lines of",
                            ),
                            String.fromCharCode(13),
                        ),
                        "frost over your stilled heart.",
                    );
                }
                if (v_dt >= 200) {
                    v_does_str = concat(
                        concat(concat(this.Caps(s.sb_gend3), " "), s.sb_wn),
                        " pierces you like a sword, freezing the blood in your veins.",
                    );
                }
                if (v_dt >= 500) {
                    v_does_str = concat(
                        concat(
                            concat(
                                concat(concat(this.Caps(s.sb_gend3), " "), s.sb_wn),
                                " whips through your body, and your frozen limbs shatter like",
                            ),
                            String.fromCharCode(13),
                        ),
                        "fine crystal in a windstorm.",
                    );
                }
            }
        }
        this.say(v_does_str);
    }

    // A3.BAS line 3910
    async GetOBJ(): Promise<void> {
        const s = this.state;
        let v_wg = 0;
        let v_wh = 0;
        let v_a = 0;
        let v_o = 0;
        v_wg = 0;
        if (s.io[s.i[s.r]] == "A Lemon Tree" && s.n == "lemon") {
            await this.CreateOBJ(-1, "lemon");
            this.say("Got lemon.");
            if (s.r == 146 && s.b_n[114] != "x") {
                await this.Pause(1);
                this.ink(4);
                this.say("--(^%*^--");
                await this.Pause(5);
                this.ink(5);
                s.b_n[114] = "x";
                s.b[114] = 0;
                this.say("------------------------------------------------------------------");
                this.say("Behind you, as you pick the lemon, you hear a shriek and a rush of");
                this.say("crumbling stone.  With a final cry of rage, the monster is undone,");
                this.say("and its granite remains tumble into a pond. Paradise will now open");
                this.say("to all.");
                this.say();
                this.ink(0);
                s.i[143] = 21;
                s.b[121] = 0;
                s.flags[19] = -1;
            }
            return;
        }
        if (Math.floor(Math.random() * s.hilev) > 20) {
            v_wh = Math.floor(Math.random() * 7) + 1;
            const choice3944 = v_wh;
            if (choice3944 === 1) {
                this.say("You don't have that.");
            } else if (choice3944 === 2) {
                this.say("Why?");
            } else if (choice3944 === 3) {
                this.say("The room is empty");
            } else if (choice3944 === 4) {
                this.say("That's not here.");
            } else if (choice3944 === 5) {
                this.say("You don't want to.");
            } else if (choice3944 === 6) {
                this.say("It's not time yet.");
            } else if (choice3944 === 7) {
                this.say("You can't find it.");
            }
            return;
        } else if (s.blind != 0 && Math.floor(Math.random() * 5) != 1) {
            this.say("You can't find it.");
            return;
        }
        for (v_a = 1; v_a <= upperBound(s.obj); v_a += 1) {
            if ((s.obj[v_a].name == s.n || this.Plural(s.obj[v_a].name) == s.n) && s.obj[v_a].place == s.r) {
                if (s.allinv + s.obj[v_a].size <= Math.trunc(s.msp / 3)) {
                    if (
                        s.obj[v_a].name == "bag of gold" ||
                        s.obj[v_a].name == "pile of gold" ||
                        s.obj[v_a].name == "gold coin"
                    ) {
                        s.gp = s.gp + s.obj[v_a].quantity;
                        s.n = concat(String(s.obj[v_a].quantity), " gp");
                        s.obj[v_a].place = 0;
                    } else if (s.obj[v_a].desc == "library book") {
                        this.say("You don't have a library card!");
                        return;
                    } else if (s.obj[v_a].name == "bag of apples") {
                        for (v_o = 1; v_o <= s.obj[v_a].quantity; v_o += 1) {
                            await this.CreateOBJ(-1, "apple");
                        }
                        this.say(concat(concat("Got ", String(s.obj[v_a].quantity)), " apples."));
                        this.DelOBJ("bag of apples", s.r);
                        return;
                    } else {
                        s.obj[v_a].place = -1;
                        s.allinv = s.allinv + s.obj[v_a].size;
                    }
                    v_wg = v_wg + 1;
                    if (s.n == s.obj[v_a].name) {
                        break;
                    }
                } else {
                    if (v_wg == 0) {
                        this.say("You can't carry that much.");
                        return;
                    }
                }
            }
        }
        if (this.InvOBJ("gold potion") > 1) {
            await this.DIE();
        }
        if (v_wg == 1) {
            this.say("Got " + s.n + ".");
            if (s.ass == 1 && s.n == "recipe") {
                this.ink(5);
                this.say('Assistant -- You should read that. (type "read recipe")');
            }
            return;
        } else if (v_wg > 1) {
            this.say("Got " + String(v_wg) + " " + s.n + ".");
            return;
        }
        if (s.io[s.i[s.r]] == "A Well" && s.n == "water") {
            await this.CreateOBJ(-1, "water");
            this.say("Got water.");
            return;
        }
        if (s.r == 43 && s.flags[1] == 0) {
            this.say("That's not here.");
            return;
        }
        for (v_a = 1; v_a <= upperBound(s.obj); v_a += 1) {
            if (s.obj[v_a].place == -s.r && lower(s.obj[v_a].name) == lower(s.n) && s.r != 1) {
                if (s.allinv + s.obj[v_a].size > s.msp / 3 && s.obj[v_a].desc !== "library book") {
                    this.say("You can't carry that much.");
                    return;
                }
                s.obj[v_a].place = -1;
                this.CalcAllInv();
                v_wg = 1;
                break;
            }
        }
        if (v_wg == 0) {
            if (s.r == 308 && s.n == "box" && s.ass == 1) {
                this.ink(5);
                this.say("Assistant -- You might want to try digging it up first.");
                return;
            } else if (s.i[s.r] == 5 && s.n == "hazelnut") {
                this.say("There are none left.");
                if (s.ass > 0) {
                    this.ink(5);
                    this.say("Assistant -- just wait a while, they'll grow back.");
                }
                return;
            }
            this.say("That's not here.");
        } else {
            if (s.n == "bag of gold" || s.n == "pile of gold" || s.n == "gold coin") {
                // Old saves stored the default 1,000 gp bag even though the pot takes 100.
                const coins = s.i[s.r] === 6 && s.n === "bag of gold" ? 100 : s.obj[v_a].quantity;
                s.gp += coins;
                s.n = concat(String(coins), " gp");
                s.obj[v_a].place = 0;
            } else if (s.obj[v_a].desc == "library book") {
                this.say("You don't have a library card!");
                s.obj[v_a].place = -s.r;
                this.CalcAllInv();
                if (s.ass == 1) {
                    this.ink(5);
                    this.say("Assistant -- You can still read it, though.");
                }
                return;
            }
            this.say(
                concat(
                    concat(
                        "Removed " + s.n + " from ",
                        lower(right(s.io[s.i[s.r]], len(s.io[s.i[s.r]]) - instr(1, s.io[s.i[s.r]], " "))),
                    ),
                    ".",
                ),
            );
        }
    }

    // A3.BAS line 4049
    GetPetStats(
        v_petname = "",
        v_php = 0,
        v_pag = 0,
        v_pac = 0,
        v_pdam = 0,
        v_ppdam = 0,
        v_peta = "",
    ): [number, number, number, number, number, string] {
        const s = this.state;
        v_peta = "attacks";
        const choice4052 = v_petname;
        if (choice4052 === "seven-headed dog") {
            v_php = 140;
            v_pac = 9;
            v_pag = 3;
            v_pdam = 25;
            v_ppdam = 30;
        } else if (choice4052 === "wolf") {
            v_php = 40;
            v_pac = 4;
            v_pag = 7;
            v_pdam = 5;
            v_ppdam = 30;
        } else if (choice4052 === "hunting dog") {
            v_php = 22;
            v_pac = 0;
            v_pag = 8;
            v_pdam = 6;
            v_ppdam = 16;
        } else if (choice4052 === "dune dog") {
            v_php = 40;
            v_pac = 8;
            v_pag = 6;
            v_pdam = 0;
            v_ppdam = 25;
            v_peta = "bites";
        } else if (choice4052 === "rat terrier") {
            v_php = 8;
            v_pac = 0;
            v_pag = 10;
            v_pdam = 2;
            v_ppdam = 6;
            v_peta = "bites";
        } else if (choice4052 === "yapping dog") {
            v_php = 10;
            v_pac = 0;
            v_pag = 8;
            v_pdam = 1;
            v_ppdam = 0;
            v_peta = "yaps at";
        } else if (choice4052 === "pigeon") {
            v_php = 6;
            v_pac = 0;
            v_pag = 14;
            v_pdam = 0;
            v_ppdam = 5;
            v_peta = "pecks";
        } else if (choice4052 === "falcon") {
            v_php = 18;
            v_pac = 1;
            v_pag = 22;
            v_pdam = 5;
            v_ppdam = 9;
            v_peta = "dive-bombs";
        } else if (choice4052 === "harpy eagle") {
            v_php = 30;
            v_pac = 2;
            v_pag = 15;
            v_pdam = 8;
            v_ppdam = 17;
        } else if (choice4052 === "owl") {
            v_php = 20;
            v_pac = 0;
            v_pag = 0;
            v_pdam = 5;
            v_ppdam = 10;
        } else if (choice4052 === "griffon") {
            v_php = 48;
            v_pac = 9;
            v_pag = 8;
            v_pdam = 19;
            v_ppdam = 16;
        } else if (choice4052 === "cobra") {
            v_php = 10;
            v_pac = 3;
            v_pag = 9;
            v_pdam = 0;
            v_ppdam = 35;
            v_peta = "bites";
        } else if (choice4052 === "trained cobra") {
            v_php = 10;
            v_pac = 3;
            v_pag = 11;
            v_pdam = 0;
            v_ppdam = 35;
            v_peta = "bites";
        } else if (choice4052 === "dust viper") {
            v_php = 25;
            v_pac = 6;
            v_pag = 8;
            v_pdam = 0;
            v_ppdam = 40;
            v_peta = "bites";
        } else if (choice4052 === "ferret") {
            v_php = 10;
            v_pac = 0;
            v_pag = 21;
            v_pdam = 0;
            v_ppdam = 7;
        } else if (choice4052 === "marmot") {
            v_php = 20;
            v_pac = 4;
            v_pag = 14;
            v_pdam = 2;
            v_ppdam = 13;
        } else if (choice4052 === "cougar") {
            v_php = 100;
            v_pac = 5;
            v_pag = 10;
            v_pdam = 10;
            v_ppdam = 25;
            v_peta = "savages";
        }
        return [v_php, v_pag, v_pac, v_pdam, v_ppdam, v_peta];
    }

    // A3.BAS line 4176
    async Governor(): Promise<void> {
        const s = this.state;
        this.ink(1);
        this.clear();
        this.say("<DONG>");
        await this.Pause(4);
        this.say("<DONG>");
        await this.Pause(4);
        this.say("<DONG>");
        await this.Pause(4);
        this.say("Town Crier: the town bell calls!  All citizens within the gates!");
        s.flags[3] = -1;
        s.b[72] = 33;
        s.b_n[72] = "cleric tendant";
        if (s.ass == 1) {
            this.ink(5);
            this.say("Assistant -- That was the town bell sounding.");
            this.say("Assistant -- Must be bad news. You'd better head into town to find out about it.");
            this.say("Assistant -- Talking to the peasants wouldn't be a bad idea.");
        }
    }

    // A3.BAS line 4196
    async Help(v_topic = ""): Promise<void> {
        const s = this.state;
        let v_xx_str = "";
        const choice4197 = v_topic;
        if (choice4197 === "general") {
            this.say("A3 is a text-based role-playing game.  The name stands for Adventure 3 & ");
            this.say("this dates back to the seventies when the original Adventure was created.");
            this.say("The basis of the game is that you type in commands to tell your character");
            this.say("what to do.  Here are some of the basic commands:");
            this.say('"n", "s", etc. - moves north, south, etc.');
            this.say('"look" - shows a description of the area you are in.');
            this.say('"inventory" (or "i") - lists the items in your inventory.');
            this.say('"get","drop" - picks up or puts down an object.');
            this.say('"attack" - attacks a bad guy or other character.');
            this.say('"read" - reads a sign or other readable object');
            this.say('"wield" - wields a melee weapon.');
            this.say('"ready" - wields a bow.');
            this.say('"heal" - heals yourself, expending strength to increase your HP');
            this.say('"eat", "drink" - consumes food or potions');
            this.say('"talk" - talks to a character in your room.');
            this.say('"hp" - shows your hit points, strength points, magic points, and exp.');
            this.say('"weapons" - displays stats for your current weapons and armor.');
            this.say('"stats" - checks your own character statistics (strength, agility, etc.)');
            this.say('"train" - use this in certain areas to gain skills in exchange for exp.');
            this.say("More...");
            await this.GetKey();
            this.say();
            this.say("Most commands are given in the form of a verb and a noun.  For example,");
            this.say('"attack clubman" or "eat sandwich".  Type the action first, then the object');
            this.say("or person you wish to perform it on.");
            this.ink(1);
            this.say("Some advice:", 1);
            this.ink(0);
            this.say(" you start the game with a club.  Wield it immediately; it helps to");
            this.say("have a decent weapon available in case of a fight.", 1);
            this.ink(1);
            this.say("  Talk to everyone you see,");
            this.ink(0);
            this.say("they may give you valuable information.  Depending on what class you choose,");
            this.say("you get a discount bonus on training certain skills.  Find out what these are");
            this.say("and train them a lot.  This way you make the best use of your experience points.");
            this.ink(1);
            this.say("Read the signs.", 1);
            this.ink(0);
            this.say("  They will direct you to new areas, give you instructions, or");
            this.say("provide other information.  Most of them are there for a reason.");
            this.say("The pawn shop is two rooms north and one east from the center of town. This is an");
            this.say('excellent source of income; type "pawn" to pawn extra weapons or other items in');
            this.say("exchange for money.");
        } else if (choice4197 === "attack") {
            this.say("Attacking is a very important part of Adventure 3.  Without it you would");
            this.say("remain penniless and untrained throughout most of the game.  When you see");
            this.say('someone or something that you want to attack, type "attack" and');
            this.say("their name.  This will cause your character to attack the character");
            this.say("whose name you typed.  For example if there was a clubman in your room,");
            this.say('and you wanted to attack him, you would type "attack clubman".  At this');
            this.say("point you would start fighting the clubman.");
            this.say("Here is what round 1 of the fight might look like:");
            this.say();
            this.ink(8);
            this.say("Clubman misses you with club!");
            this.ink(0);
            this.say("You smash him with club, and you hear a bone break.");
            this.say("HP: 45 / 50  SP: 34 / 50  MP: 30 / 30");
            this.say(")===|[>>>>>>>>>>>>>>>>>>");
            this.say("_");
            this.say("More, press a key...");
            await this.GetKey();
            this.say();
            this.say("Now you could type a command of some kind.  This could be:");
            this.say('-  "flee"    - if you think you\'re losing, type this.  Your character will run');
            this.say("               back to the last room you were at.");
            this.say('-    "\\"     - attacks with your offhand.');
            this.say('-    "xa"    - checks your opponent\'s health status.  Useful but not precise.');
            this.say('-"cast bolt" - or "cast fire", "cast blades", etc.  Casts a spell.');
            this.say();
            this.say("These are only the most basic commands.  Many others can be used.");
            this.say("When you kill an opponent, they drop all of their stuff and you gain exp.");
        } else if (choice4197 === "weapons") {
            this.say("Displays the stats for your currently wielded weapons and armor.  When");
            this.say("you type this command, you will see a screen like this:");
            this.say();
            this.ink(2);
            this.say("Wielded: longsword");
            this.say("--Normal Damage: 120%");
            this.say("--Piercing Damage: 260%");
            this.say("--Magic Damage: 0");
            this.say("Off-Wielded: spiked club");
            this.say("--Normal Damage: 200%");
            this.say("--Piercing Damage: 80%");
            this.say("--Magic Damage: 0");
            this.say("Bow: crossbow");
            this.say("--Normal Damage: 13");
            this.say("--Piercing Damage: 50");
            this.say("--Magic Damage: 0");
            this.say("Armor: chain mail");
            this.say("--Normal Damage AC: 6");
            this.say("--Piercing Damage AC: 28");
            this.say("--Magic Damage AC: 4");
            this.ink(0);
            this.say();
            this.say("      Press a key to continue...");
            v_xx_str = await this.GetKey();
            this.say();
            this.say("The amount of damage you can do with a weapon is equal to that weapon's damage");
            this.say("times your strength.  So if you are wielding a weapon that does 200% normal");
            this.say("damage and your strength is 12, you can do up to 2 x 12 or 24 damage with that");
            this.say("weapon.  That would be enough to kill a clubman in one hit (a clubman has 20 HP).");
            this.say("For armor, AC means the max amount of damage your armor can prevent.  So");
            this.say("if your armor has a piercing damage AC of 20, and a badguy does 30 damage");
            this.say("to you, your armor will subtract up to 20 damage from that.  (But it's random,");
            this.say("so it might not subtract any damage at all.  The average is ten.)");
        } else if (choice4197 === "get") {
            this.say("Picks up an object on the ground and moves it to your inventory. ");
            this.say("Example:");
            this.say("Suppose you've just killed a clubman.  It was a long and furious battle");
            this.say("and you both took a lot of hits, but you won, and he's dead.  Now, as");
            this.say("happens when someone dies, he drops everything he was carrying - a club,");
            this.say("and let's say, five gold.  The gold goes automatically to your inventory,");
            this.say("but the club just drops.  You look around; the club is lying there on the");
            this.say("ground, useless to you.  Naturally, you'd like to pick it up, but how?");
            this.say('You would type "get club".  The club would then be moved to your inventory,');
            this.say("and you could wield it, sell it, try to eat it, whatever's your pleasure.");
            this.say();
            this.say("Another Example:");
            this.say("Now suppose you've just taken on two clubmen, at the same time, and killed");
            this.say("them both.  Again, you look at the ground; this time there are two clubs");
            this.say("there.  You want to pick up both of them, but you DON'T have to type \"get");
            this.say('club" twice.  Just type "get clubs".  The same goes for any group of');
            this.say('objects with the same name; type "get" plus the plural of the object\'s');
            this.say("name, and you pick them all up at once.");
        } else if (choice4197 === "eat") {
            this.say("Eats a piece of food.  (Eating stuff cures hunger and heals SP.)  If you");
            this.say("try to eat something that can't be eaten, the computer will simply");
            this.say('say "that\'s not edible".  example: If you had a chicken leg and you ');
            this.say('wanted to eat it, you would type "eat chicken leg".  But if you typed');
            this.say("\"eat shortsword\" it wouldn't work because a shortsword isn't edible.");
            this.say("If you are intelligent at all you probably understand this now.");
            this.say();
            this.say('On a related topic, when you want to drink someting, type "drink" and');
            this.say('the name of the item.  For example: "drink water".');
        } else if (choice4197 === "heal") {
            this.say("Heals yourself.  To heal yourself at any time, except during a");
            this.say('battle, just type "heal".  Your hit points (HP) will go up by an amount');
            this.say("equal to your healing skill.  Of course this does not come without a");
            this.say("price.  Your strength points will go down by an equal amount.  Your HP,");
            this.say("SP, and MP (magic points) will also go up slowly by themselves, if you");
            this.say("wait long enough.");
        } else if (choice4197 === "map") {
            this.say("Displays a map of the town of Ierdale.  Helpful if you're not sure how");
            this.say("to get where you're going.  Not so helpful if you're lost; it doesn't");
            this.say("tell you where you are on the map.  Definitely one of A3's coolest");
            this.say("features anyway.");
        } else if (choice4197 === "inventory") {
            this.say("Displays the contents of your inventory.  Actually all you need to type is");
            this.say('"i", that will work just as well.  (The only reason you would type out the');
            this.say("whole word is to get practice typing.)  When you type this command, you will");
            this.say("see a screen like this:");
            this.say();
            this.say("More, press a key...");
            await this.GetKey();
            this.ink(2, 0);
            this.say("<><><><><><><><><><><><><><><><><><><><><><><><><><><><><><><>", 1);
            this.ink(0, 7);
            this.say();
            this.ink(0);
            this.say(concat(concat("         The Exquisite Inventory of ", s.name), ", " + s.class));
            this.ink(2, 15);
            this.say("<><><><><><><><><><><><><><><><><><><><><><><><><><><><><><><>", 1);
            this.ink(0, 7);
            this.say();
            this.ink(0);
            this.say();
            this.say("    barley mead                         claymoore");
            this.say("    gleaming sword                      5 clubs");
            this.say("    healing potion                      2 loaves of bread");
            this.say("    long bow                            parchment");
            this.say("    recipe                              ring of life");
            this.say("    ring of power                       spell book");
            this.say("    water");
            this.say();
            this.ink(8);
            this.say("Total Object Weight: 41.5 /67");
            await this.AT();
            this.ink(2, 15);
            this.say("<><><><><><><><><><><><><><><><><><><><><><><><><><><><><><><>", 1);
            this.ink(0, 7);
            this.say();
            this.ink(8);
            this.say("Wielded:         gleaming sword");
            this.say("Left Wielded:    claymoore");
            this.say("Bow:             long bow");
            this.say("Armor:           chain mail");
            this.ink(6);
            this.say("Arrows:         25");
            this.ink(14);
            this.say("1102 GP");
            this.ink(2, 15);
            this.say("<><><><><><><><><><><><><><><><><><><><><><><><><><><><><><><>", 1);
            this.ink(0, 7);
            this.say();
            this.say("More, press a key...");
            await this.GetKey();
            this.say();
            this.say("All the items you are carrying will appear automatically alphabetized");
            this.say("for easy reading.  ");
            this.say("This command also lets you know how much gold you have.");
        } else if (choice4197 === "read") {
            this.say("Reads a sign or a readable object in your inventory such as a book or a");
            this.say("scroll.  If you see a sign, you should always read it because it may contain");
            this.say('important information.  (Type "read sign" to read a sign.  Or "read scroll"');
            this.say("to read a scroll.  Etc.)");
        } else if (choice4197 === "wield") {
            this.say("Wields a weapon.  When you are fighting, that is the weapon you will use.");
            this.say('You can also type "wield2" to left-wield a weapon.  For example, you could');
            this.say('type "wield2 club" to select a club as your left-handed weapon.  (Of');
            this.say("course the weapon you type must be in your inventory or it will not work.)");
            this.say("Unlike previous versions, A3 allows you to wield a weapon during a battle.");
        }
    }

    // A3.BAS line 4410
    HintFromAss(): void {
        const s = this.state;
        if (s.hilev + Math.random() * 20 > 40) {
            return;
        }
        this.ink(5);
        if (s.currentmap == "map1.map") {
            const choice4418 = s.r;
            if (choice4418 === 1) {
                if (s.flags[4] == 0) {
                    this.say("Assistant -- you should talk to the watchman.");
                }
            } else if (choice4418 === 3) {
                if (s.b[100] == 4) {
                    this.say("Assistant -- ware of that dog!  It won't be an easy opponent.");
                }
            } else if (choice4418 === 4) {
                this.say("Assistant -- the pawnshop is north of here.");
            } else if (choice4418 === 9) {
                if (s.b[10] == s.r) {
                    this.say('Assistant -- type "capture dog" to make this dog your pet.');
                }
            } else if (choice4418 === 30 || choice4418 === 31 || choice4418 === 34) {
                this.say("Assistant -- type 'list' to see what classes you can take here.");
            } else if (choice4418 === 81) {
                this.say("Assistant -- The mountains are north from here.  Mushroom forest is south.");
            } else if (choice4418 === 82) {
                this.say("Assistant -- The swamp is north of here.");
            } else if (choice4418 === 214) {
                if (this.InvOBJ("bag of gold", -214)) {
                    this.say("Assistant -- That's odd... what would an old boat be doing way out here?");
                }
            } else if (choice4418 === 242) {
                if (this.InvOBJ("clover leaf", s.r) > 0) {
                    this.say("Assistant -- A clover leaf!");
                    this.say("Assistant -- Pick it up, those are supposed to be good luck.");
                }
            } else if (choice4418 === 247) {
                if (s.lastroom == 209) {
                    this.say("Assistant -- that may have been a mistake.");
                    this.say("Assistant -- these meadows are said to be utterly unnavigable.");
                }
            } else if (choice4418 === 459) {
                if (s.b_n[145] == "old sage") {
                    this.say("Assistant -- you should definitely talk to this guy.");
                }
            }
        } else {
        }
        const choice4465 = s.io[s.i[s.r]];
        if (choice4465 === "A Well") {
            this.say('Assistant -- type "get water" to get water from this well.');
        } else if (choice4465 === "A Mixing Pot") {
            this.say('Assistant -- type "look mixing pot" to see what is in this pot.');
        } else if (choice4465 === "An Oak Chest") {
            this.say('Assistant -- type "look oak chest" to see what is in here.');
        } else if (choice4465 === "A Bookshelf") {
            this.say('Assistant -- type "look bookshelf" to see what they\'ve got.');
        } else if (choice4465 === "A Lemon Tree") {
            if (s.b[114] != s.r) {
                this.say('Asssistant -- type "get lemon" to pick a lemon from this tree.');
            }
        } else if (choice4465 === "A Hazelnut Tree") {
            this.say('Assistant -- type "get hazelnut" to pick a nut from this tree.');
        }
        this.ink(0);
    }

    // A3.BAS line 4567
    async Intro(): Promise<void> {
        const s = this.state;
        let v_x_str = "";
        this.ink(15, 1);
        this.clear();
        this.say("Welcome to Adventure3 Delux!");
        this.say("This is a new addition of A2, with new challenges and enemies to fight.");
        this.say("It has an entirely different plot, but the game itself is still played in");
        this.say("much the same way.  There may be some differences though, so make sure");
        this.say("to learn them before attempting anything difficult.  All areas and characters");
        this.say("are new, so EXPLORE!  (Have fun)");
        this.say();
        this.say("Press any key to continue...");
        this.ink(0, 7);
        v_x_str = await this.GetKey();
        this.clear();
    }

    // A3.BAS line 4583
    async Inventory(): Promise<void> {
        const s = this.state;
        let v_vobj = "";
        let v_lastobj = "";
        let v_z = 0;
        let v_tabb = 0;
        let v_a = 0;
        let v_last = 0;
        this.SortObjects();
        if (s.wn == "") {
            s.wn = "fist";
        }
        if (s.w2n == "") {
            s.w2n = "fist";
        }
        if (s.acn == "") {
            s.acn = "none";
        }
        s.totalinv = 0;
        this.CalcAllInv();
        this.ink(2, 0);
        this.say("<><><><><><><><><><><><><><><><><><><><><><><><><><><><><><><>", 1);
        this.ink(0, 7);
        this.say();
        await this.AT();
        this.ink(0);
        this.say("         The Exquisite Inventory of " + s.name + ", " + s.class);
        await this.AT();
        this.ink(2, 15);
        this.say("<><><><><><><><><><><><><><><><><><><><><><><><><><><><><><><>", 1);
        this.ink(0, 7);
        this.say();
        await this.AT();
        this.ink(0);
        v_tabb = -1;
        v_z = -1;
        for (v_a = 1; v_a <= upperBound(s.obj); v_a += 1) {
            if (s.obj[v_a].place == -1 || v_a == upperBound(s.obj)) {
                if (v_z == -1) {
                    v_lastobj = s.obj[v_a].name;
                }
                if (s.obj[v_a].name == v_lastobj) {
                    v_z = v_z + 1;
                } else {
                    v_vobj = "";
                    if (Math.random() * s.hilev > s.hilev ** 0.5 && Math.random() * s.hilev > 20) {
                        const choice4616 = Math.floor(Math.random() * 30) + 1;
                        if (choice4616 === 1) {
                            v_vobj = "an avacado";
                        } else if (choice4616 === 2) {
                            v_vobj = "a crayon";
                        } else if (choice4616 === 3) {
                            v_vobj = "a jonsey bear";
                        } else if (choice4616 === 4) {
                            v_vobj = "a claptrap";
                        } else if (choice4616 === 5) {
                            v_vobj = "a froom";
                        } else if (choice4616 === 6) {
                            v_vobj = "a hairpiece";
                        } else if (choice4616 === 7) {
                            v_vobj = "a powdered horn";
                        } else if (choice4616 === 8) {
                            v_vobj = "a growing plane";
                        } else if (choice4616 === 9) {
                            v_vobj = "George";
                        } else if (choice4616 === 10) {
                            v_vobj = "a monkey";
                        } else if (choice4616 === 11) {
                            v_vobj = "Sullivan";
                        } else if (choice4616 === 12) {
                            v_vobj = "The Russians";
                        } else if (choice4616 === 13) {
                            v_vobj = "an obderbob";
                        } else if (choice4616 === 14) {
                            v_vobj = "a flake";
                        } else if (choice4616 === 15) {
                            v_vobj = "Choe";
                        } else if (choice4616 === 16) {
                            v_vobj = "Joe";
                        } else if (choice4616 === 17) {
                            v_vobj = "an armadillo";
                        } else if (choice4616 === 18) {
                            v_vobj = "a pickle";
                        } else if (choice4616 === 19) {
                            v_vobj = "a samuri hat";
                        } else if (choice4616 === 20) {
                            v_vobj = "a thing";
                        } else if (choice4616 === 21) {
                            v_vobj = "some stuff";
                        } else if (choice4616 === 22) {
                            v_vobj = "a junk pillar";
                        } else if (choice4616 === 23) {
                            v_vobj = "forty-ten";
                        } else if (choice4616 === 24) {
                            v_vobj = "a hut";
                        } else if (choice4616 === 25) {
                            v_vobj = "a hay bale";
                        } else if (choice4616 === 26) {
                            v_vobj = "death himself";
                        } else if (choice4616 === 27) {
                            v_vobj = "the eye of God";
                        } else if (choice4616 === 28) {
                            v_vobj = "a trenchcoat";
                        } else if (choice4616 === 29) {
                            v_vobj = "a fish";
                        } else if (choice4616 === 30) {
                            v_vobj = "an apple pie";
                        }
                    }
                    if (v_tabb == -1) {
                        v_tabb = 0;
                    } else {
                        v_tabb = -1;
                    }
                    if (v_tabb == 0) {
                        if (v_vobj != "") {
                            this.say("    " + v_vobj, 1);
                        } else {
                            if (v_z > 0) {
                                this.say(
                                    concat(concat(concat("    ", String(v_z + 1)), " "), this.Plural(v_lastobj)),
                                    1,
                                );
                            } else {
                                this.say(concat("    ", v_lastobj), 1);
                            }
                        }
                    } else {
                        if (v_vobj != "") {
                            this.say();
                            this.position(0, 36);
                            this.say(v_vobj);
                            await this.AT();
                        } else {
                            if (v_z > 0) {
                                this.position(0, 36);
                                this.say(concat(concat(String(v_z + 1), " "), this.Plural(v_lastobj)));
                                await this.AT();
                            } else {
                                this.position(0, 36);
                                this.say(v_lastobj);
                                await this.AT();
                            }
                        }
                    }
                    v_last = v_a;
                    v_lastobj = s.obj[v_a].name;
                    v_z = 0;
                }
            }
        }
        if (v_tabb == 0) {
            this.say();
            await this.AT();
        }
        this.say();
        await this.AT();
        this.ink(8);
        this.say(concat("Total Object Weight:", vbStr(s.allinv) + "/" + vbStr(Math.trunc(s.msp / 3))));
        await this.AT();
        this.ink(2, 15);
        this.say("<><><><><><><><><><><><><><><><><><><><><><><><><><><><><><><>", 1);
        this.ink(0, 7);
        this.say();
        await this.AT();
        this.ink(0);
        this.say("Wielded:         ", 1);
        this.ink(8);
        this.say(s.wn);
        await this.AT();
        this.ink(0);
        this.say("Left Wielded:    ", 1);
        this.ink(8);
        this.say(s.w2n);
        await this.AT();
        this.ink(1);
        if (s.bn != "") {
            this.say("Bow:             " + s.bn);
            await this.AT();
        }
        if (s.hilev > 50) {
            this.ink(8);
            this.say("Armor:           The Armor of God");
            await this.AT();
        } else {
            this.ink(8);
            this.say("Armor:           " + s.acn);
            await this.AT();
        }
        this.ink(6);
        if (s.arrows > 0) {
            this.say("Arrows:         " + vbStr(s.arrows));
            await this.AT();
        }
        this.ink(14);
        if (s.hilev > 70) {
            const choice4731 = Math.floor(Math.random() * 5) + 1;
            if (choice4731 === 1) {
                this.say("A bazillion ", 1);
            } else if (choice4731 === 2) {
                this.say("A billion ", 1);
            } else if (choice4731 === 3) {
                this.say("A few thousand ", 1);
            } else if (choice4731 === 4) {
                this.say("A hundred fifty ", 1);
            } else if (choice4731 === 5) {
                this.say("10 ", 1);
            }
            this.say("GP");
            await this.AT();
        } else if (s.hilev > 45) {
            this.say(concat(String((Math.floor(Math.random() * 18) + 2) * 5), ",000,000 GP"));
            await this.AT();
        } else if (s.hilev > 25) {
            this.say(concat(concat("Like ", String(Math.trunc((s.gp + 999) / 1000))), " GP"));
            await this.AT();
        } else {
            this.say(concat(s.gp, " GP"));
            await this.AT();
        }
        this.ink(2, 0);
        this.say("<><><><><><><><><><><><><><><><><><><><><><><><><><><><><><><>", 1);
        this.ink(0, 7);
        this.say();
        this.ink(5);
        if (s.wn == "fist" && this.InvOBJ("club") > 0) {
            this.say(
                concat(
                    concat(
                        concat(concat("Assistant -- Type ", String.fromCharCode(34)), "wield club"),
                        String.fromCharCode(34),
                    ),
                    " to set it as your wielded weapon.",
                ),
            );
        }
        if (s.bn == "" && this.InvOBJ("short bow", -1) > 0) {
            this.say(
                concat(
                    concat(
                        concat(concat("Assistant -- Type ", String.fromCharCode(34)), "ready short bow"),
                        String.fromCharCode(34),
                    ),
                    " to set it as your wielded bow.",
                ),
            );
        }
        this.ink(0);
    }

    // A3.BAS line 4765
    InvOBJ(v_obj1 = "", v_roomnumber = -1) {
        const s = this.state;
        let result = 0;
        let v_a = 0;
        let v_obs = 0;
        if (missing(v_roomnumber)) {
            v_roomnumber = -1;
        }
        for (v_a = 1; v_a <= upperBound(s.obj); v_a += 1) {
            if (lower(s.obj[v_a].name) == lower(v_obj1) && s.obj[v_a].place == v_roomnumber) {
                v_obs = v_obs + 1;
            }
        }
        result = v_obs;
        return result;
    }

    // A3.BAS line 4776
    KillPet(v_petnum = 0): void {
        const s = this.state;
        let v_auto = 0;
        let v_dam = 0;
        let v_pdam = 0;
        let v_mdam = 0;
        let v_tdam = 0;
        if (
            Math.floor(Math.random() * s.pet[v_petnum].ag) > Math.floor(Math.random() * s.sb_co * 1.5) ||
            s.pet[v_petnum].pettype == "owl"
        ) {
            this.ink(8);
            this.say(
                concat(
                    concat(
                        concat(concat(concat(s.sb_n, " misses your "), s.pet[v_petnum].pettype), ", "),
                        s.pet[v_petnum].name,
                    ),
                    ".",
                ),
            );
            this.ink(0);
            return;
        }
        v_auto = Math.floor(Math.random() * s.sb_dam);
        v_dam = Math.floor(Math.random() * (s.sb_dam - v_auto)) + v_auto;
        v_dam = v_dam - Math.floor(Math.random() * s.pet[v_petnum].ac);
        if (v_dam < 0) {
            v_dam = 0;
        }
        v_auto = Math.floor(Math.random() * s.sb_pdam);
        v_pdam = Math.floor(Math.random() * (s.sb_pdam - v_auto)) + v_auto;
        v_pdam = v_pdam - Math.floor(Math.random() * s.pet[v_petnum].ac);
        if (v_pdam < 0) {
            v_pdam = 0;
        }
        v_auto = Math.floor(Math.random() * s.sb_mdam);
        v_mdam = Math.floor(Math.random() * (s.sb_mdam - v_auto)) + v_auto;
        v_mdam = v_mdam - Math.floor(Math.random() * s.pet[v_petnum].ac);
        if (v_mdam < 0) {
            v_mdam = 0;
        }
        v_tdam = v_dam + v_pdam + v_mdam;
        s.sb_exp = s.sb_exp + v_tdam;
        this.ink(4);
        s.pet[v_petnum].hp = s.pet[v_petnum].hp - v_tdam;
        this.say(
            concat(
                concat(concat(s.sb_gend, " hits your "), s.pet[v_petnum].pettype),
                ", " + s.pet[v_petnum].name + ".",
            ),
        );
        if (s.pet[v_petnum].hp <= 0) {
            this.say(concat(s.pet[v_petnum].name, " was slaughtered--"));
            s.pet[v_petnum].name = "";
            s.pet[v_petnum].xp = 0;
            s.pet[v_petnum].level = 0;
        }
        this.ink(0);
    }

    // A3.BAS line 4823
    async LeftAttack(): Promise<void> {
        const s = this.state;
        let v_tohit = 0;
        let v_hitted = 0;
        let v_auto = 0;
        let v_dam = 0;
        let v_pdam = 0;
        let v_mdam = 0;
        let v_tdam = 0;
        let v_ddam = 0;
        let v_ww_str = "";
        let v_d = 0;
        let v_does_str = "";
        v_tohit = s.sb_ag * Math.random();
        v_hitted = s.coor * Math.random() * 1.5 * s.offhand;
        if (s.sb_n == "fine gentleman") {
            v_tohit = Math.random();
        }
        if (s.hilev > 10) {
            v_hitted = v_hitted - s.hilev / (20 * Math.random());
        }
        if (v_hitted < v_tohit || (s.blind != 0 && Math.floor(Math.random() * 4) != 1)) {
            s.sb_exp = s.sb_exp + Math.floor(v_tohit - v_hitted) * 4;
            this.ink(8);
            this.say("You miss " + s.sb_n + "!");
            this.ink(0);
            await this.Pause(1);
            return;
        }
        this.Weapon(-1);
        v_auto = Math.floor(Math.random() * s.w2d * (s.attack + s.bonusb) * s.offhand);
        v_dam = Math.floor(Math.random() * (s.w2d * (s.attack + s.bonusb) * s.offhand - v_auto)) + v_auto;
        v_dam =
            v_dam -
            Math.floor((Math.random() * s.sb_ac) / 2) -
            Math.floor((Math.random() * s.sb_ac) / 2) -
            Math.floor((Math.random() * s.sb_ac) / 2);
        if (v_dam < 0) {
            v_dam = 0;
        }
        v_auto = Math.floor(Math.random() * s.w2pd * (s.attack + s.bonusb) * s.offhand);
        v_pdam = Math.floor(Math.random() * (s.w2pd * (s.attack + s.bonusb) * s.offhand - v_auto)) + v_auto;
        v_pdam =
            v_pdam -
            Math.floor((Math.random() * s.sb_acpd) / 2) -
            Math.floor((Math.random() * s.sb_acpd) / 2) -
            Math.floor((Math.random() * s.sb_acpd) / 2);
        if (v_pdam < 0) {
            v_pdam = 0;
        }
        v_auto = Math.floor(Math.random() * s.w2md * (s.maglev + s.magbonus) * s.offhand);
        v_mdam = Math.floor(Math.random() * (s.w2md * (s.maglev + s.magbonus) * s.offhand - v_auto)) + v_auto;
        v_mdam =
            v_mdam -
            Math.floor((Math.random() * s.sb_acmd) / 2) -
            Math.floor((Math.random() * s.sb_acmd) / 2) -
            Math.floor((Math.random() * s.sb_acmd) / 2);
        if (v_mdam < 0) {
            v_mdam = 0;
        }
        v_tdam = v_dam + v_pdam + v_mdam;
        v_ddam = v_tdam;
        if (s.sb_n == "fine gentleman") {
            v_tdam = v_tdam * 2 + 10;
        }
        if (s.sb_n == "cloaked vagabond" && s.wn == "rapier") {
            v_tdam = v_tdam * 2 + 12;
        }
        if (v_tdam > s.sb_hp) {
            v_ddam = s.sb_hp;
        }
        v_tdam = Math.floor(v_tdam * s.offhand);
        v_ww_str = s.wn;
        s.wn = s.w2n;
        v_d = (v_tdam / s.sb_mhp) * 100;
        this.GetDoes(v_d, s.wntype2);
        s.wn = v_ww_str;
        s.sb_exp = s.sb_exp + v_ddam;
        if (v_tdam > s.sb_hp) {
            v_tdam = s.sb_hp;
        }
        s.sb_hp = s.sb_hp - v_tdam;
        this.say(v_does_str);
        await this.Pause(1);
    }

    // A3.BAS line 4887
    LevelPet(v_petnum = 0): void {
        const s = this.state;
        let v_a = 0;
        let v_php = 0;
        let v_pag = 0;
        let v_pac = 0;
        let v_pdam = 0;
        let v_ppdam = 0;
        let v_peta_str = "";
        v_a = v_petnum;
        [v_php, v_pag, v_pac, v_pdam, v_ppdam, v_peta_str] = this.GetPetStats(
            s.pet[v_a].pettype,
            v_php,
            v_pag,
            v_pac,
            v_pdam,
            v_ppdam,
            v_peta_str,
        );
        const choice4891 = s.pet[v_petnum].pettype;
        if (choice4891 === "dune dog" || choice4891 === "cougar" || choice4891 === "dust viper") {
            s.pet[v_a].ac = s.pet[v_a].ac + v_pac / 8;
            s.pet[v_a].mhp = s.pet[v_a].mhp + v_php / 10;
            s.pet[v_a].ag = s.pet[v_a].ag + v_pag / 10;
            s.pet[v_a].ac = s.pet[v_a].ac + v_pac / 10;
            s.pet[v_a].damage = s.pet[v_a].damage + v_pdam / 10;
            s.pet[v_a].pdamage = s.pet[v_a].pdamage + v_ppdam / 10;
            s.pet[v_a].flag = 0;
        } else {
            s.pet[v_a].ac = s.pet[v_a].ac + v_pac / 16;
            s.pet[v_a].mhp = s.pet[v_a].mhp + v_php / 20;
            s.pet[v_a].ag = s.pet[v_a].ag + v_pag / 20;
            s.pet[v_a].ac = s.pet[v_a].ac + v_pac / 20;
            s.pet[v_a].damage = s.pet[v_a].damage + v_pdam / 20;
            s.pet[v_a].pdamage = s.pet[v_a].pdamage + v_ppdam / 20;
        }
        s.pet[v_a].hp = s.pet[v_a].mhp;
    }

    // A3.BAS line 5067
    LoadIOS(): void {
        const s = this.state;
        s.io[1] = "A Sign";
        s.io[2] = "A Large Rock";
        s.io[3] = "A Fallen Tree";
        s.io[4] = "A Weapons Rack";
        s.io[5] = "A Hazelnut Tree";
        s.io[6] = "A Mixing Pot";
        s.io[7] = "A Towering Oak";
        s.io[8] = "A Fountain";
        s.io[9] = "A Plum Tree";
        s.io[10] = "A Wishing Well";
        s.io[11] = "A Skeleton";
        s.io[12] = "A Well";
        s.io[14] = "A Lemon Tree";
        s.io[15] = "A Towering Sandstone Spire";
        s.io[16] = "A Fire Pit";
        s.io[17] = "A Brass Spittoon";
        s.io[18] = "A Bench";
        s.io[19] = "A Bearskin Rug";
        s.io[20] = "A Bed";
        s.io[21] = "corpse of the wise man";
        s.io[22] = "An Oak Chest";
        s.io[23] = "Locked Gates";
        s.io[24] = "A Fairy Circle";
        s.io[25] = "A Parched Skull";
        s.io[26] = "A Muddy Hole";
        s.io[27] = "The Ruins of an Ancient Building";
        s.io[28] = "A Granite Outcrop";
        s.io[29] = "A Rocky Crag";
        s.io[30] = "A Bookshelf";
        s.io[31] = "An Abandoned Rowboat";
        s.io[32] = "A Ladder";
        s.io[33] = "An Apple Tree";
        s.io[34] = "A Spinning Wheel";
        s.io[35] = "Open Gates";
        s.io[36] = "A Scarecrow";
    }

    // A3.BAS line 5137
    async Look(): Promise<void> {
        const s = this.state;
        let v_a = 0;
        let v_des_str = "";
        let v_pl = 0;
        let v_bnam_str = "";
        let v_onam_str = "";
        let v_wh = 0;
        if (s.blind != 0 || (s.hilev >= 50 && Math.floor(Math.random() * 20) == 0)) {
            this.say("you are blind");
            this.say("You cannot see anything.");
            if (s.ass == 1 && s.r == 146) {
                this.ink(5);
                this.say("Asssistant -- type 'get lemon' get pick a lemon from this tree.");
            }
            if (s.hilev == 0) {
                await this.Special();
            }
            this.ink(0);
            return;
        }
        if (s.n != "") {
            if (lower(s.n) == right(lower(s.io[s.i[s.r]]), len(s.io[s.i[s.r]]) - instr(1, s.io[s.i[s.r]], " "))) {
                if (s.r == 43 && s.flags[1] == 0) {
                    this.ink(8);
                    this.say("* An oak chest");
                    this.say();
                    this.ink(0);
                    this.say("  The chest is firmly closed.");
                    this.say();
                    if (s.ass == 1) {
                        this.ink(5);
                        this.say("Assistant -- You'll need to open it, I suppose...");
                        this.ink(0);
                    }
                    return;
                } else {
                    this.ink(8);
                    this.say("*" + s.io[s.i[s.r]]);
                    this.ink(0);
                    this.say();
                    for (v_a = 1; v_a <= upperBound(s.obj); v_a += 1) {
                        if (s.obj[v_a].place == -s.r) {
                            this.say(concat(space(2), "-" + s.obj[v_a].name));
                        }
                    }
                    this.say();
                    if (s.io[s.i[s.r]] == "A Mixing Pot" && s.ass == 1) {
                        this.ink(5);
                        this.say('Assistant -- Type "add" + an ingredient to add that to the pot.');
                        this.ink(0);
                    }
                    return;
                }
            }
        }
        this.ink(0);
        if (Math.floor(s.hilev * Math.random()) > 30 || s.hilev > 50 + 30 * Math.random()) {
            this.say();
            if (Math.floor(Math.random() * 3) < 2) {
                v_des_str = s.desc[Math.floor(Math.random() * upperBound(s.desc))];
            }
            if (v_des_str == "" || v_des_str == s.desc[s.r] || Math.random() < 0.2) {
                v_pl = Math.floor(Math.random() * 12);
                const choice5189 = v_pl;
                if (choice5189 === 0) {
                    v_des_str = "nowhere";
                } else if (choice5189 === 1) {
                    v_des_str = "The Land of the Dead";
                } else if (choice5189 === 2) {
                    v_des_str = "someplace dark and singing";
                } else if (choice5189 === 3) {
                    v_des_str = "The Castle Floating on Air";
                } else if (choice5189 === 4) {
                    v_des_str = "could be anywhere... who cares, really?";
                } else if (choice5189 === 5) {
                    v_des_str = "somewhere";
                } else if (choice5189 === 6) {
                    v_des_str = "Scarecrow Land";
                } else if (choice5189 === 7) {
                    v_des_str = "The Pumphouse";
                } else if (choice5189 === 8) {
                    v_des_str = "A Dingy Bar";
                } else if (choice5189 === 9) {
                    v_des_str = "The nest of Creation";
                } else if (choice5189 === 10) {
                    v_des_str = "Somewhere that looks oddly like a larynx";
                } else if (choice5189 === 11) {
                    v_des_str = "Your Mother's Headdress";
                }
            }
            this.say(v_des_str);
        } else if (s.r == 146 && (s.flags[25] == -1 || s.trance == 7)) {
            this.say();
            this.say("A Nice Garden");
        } else {
            this.say();
            this.say(s.desc[s.r]);
        }
        if (s.i[s.r] != 0) {
            if (Math.floor(Math.random() * s.hilev) > 40) {
                this.ink(8);
                this.say("    *" + s.io[Math.floor(Math.random() * 20)]);
            } else {
                this.ink(8);
                this.say("    *" + s.io[s.i[s.r]]);
            }
        }
        if (s.r == 146 && s.b_n[114] != "x" && (s.flags[25] == -1 || s.trance == 7)) {
            this.say("    *A Granite Statue of Death");
        }
        for (v_a = 1; v_a <= upperBound(s.obj); v_a += 1) {
            this.ink(4);
            if (s.b[v_a] == s.r) {
                if (Math.floor(Math.random() * s.hilev) < 25) {
                    if (v_a === 114 && (s.flags[25] || s.trance === 7)) continue;
                    if (s.b_n[v_a] == "doppleganger" && (s.flags[25] == -1 || s.trance == 7)) {
                        this.say("    mirror beast");
                    } else if (
                        s.b_n[v_a] == "beatific monster" &&
                        (s.flags[24] == -1 || (s.trance == 6 && s.flags[25] == 0))
                    ) {
                        this.say("    living statue");
                    } else {
                        this.say("    " + s.b_n[v_a]);
                    }
                }
            }
        }
        if (Math.floor(Math.random() * s.hilev) > 40) {
            do {
                this.guard();
                v_bnam_str = s.b_n[Math.floor(Math.random() * upperBound(s.b_n))];
            } while (-Number(v_bnam_str == "") || -Number(v_bnam_str == "x"));
            this.say("    " + v_bnam_str);
        }
        for (v_a = 1; v_a <= upperBound(s.obj); v_a += 1) {
            this.ink(8);
            if (s.obj[v_a].place == s.r) {
                if (Math.floor(Math.random() * s.hilev) < 20) {
                    this.say("    " + s.obj[v_a].name);
                }
            }
        }
        if (Math.floor(Math.random() * s.hilev) > 40) {
            do {
                this.guard();
                v_onam_str = s.obj[Math.floor(Math.random() * upperBound(s.obj))].name;
            } while (-Number(v_onam_str == ""));
            this.say("    " + v_onam_str);
        }
        this.ink(0, 7);
        this.say();
        this.say("You can go: ", 1);
        if (s.hilev + Math.random() * 30 < 50) {
            if (s.no[s.r] > 0) {
                this.say(" NORTH ", 1);
            }
            if (s.so[s.r] > 0) {
                this.say(" SOUTH ", 1);
            }
            if (s.ea[s.r] > 0) {
                this.say(" EAST ", 1);
            }
            if (s.we[s.r] > 0) {
                this.say(" WEST ", 1);
            }
        } else {
            v_wh = Math.floor(Math.random() * 5) + 1;
            if (v_wh == 1) {
                this.say("wherever");
            } else if (v_wh == 2) {
                this.say("Anywhere, man!");
            } else if (v_wh == 3) {
                this.say("into the darkness only");
            } else if (v_wh == 4) {
                this.say("probably not North");
            } else if (v_wh == 5) {
                this.say("nowhere... and why would you want to move, anyway?");
            }
        }
        this.say();
        if (s.ass == 1) {
            this.HintFromAss();
        }
        await this.Special();
        await this.MadCheck(1);
    }

    // A3.BAS line 5293
    async Lose(): Promise<void> {
        const s = this.state;
        if (s.sb_spell == "hum") {
            this.ink(5);
            this.say(concat(space(2), s.sb_n + " hums softly to " + s.sb_gend2 + "self."));
        }
        this.ink(12, 8);
        this.say(
            "You go limply unconscious as " + s.sb_n + " stands triumphantly over you.                      ",
        );
        await this.finish(false);
    }

    // A3.BAS line 5305
    async MadCheck(v_mov = 0): Promise<void> {
        const s = this.state;
        let v_dir = Array.from({ length: 7 }, () => 0);
        let v_dirn = Array.from({ length: 5 }, () => "");
        let v_redo = 0;
        let v_sees = 0;
        let v_a = 0;
        let v_c = 0;
        let v_ikey_str = "";
        let v_p = 0;
        let v_shield = 0;
        for (v_a = 1; v_a <= upperBound(s.b); v_a += 1) {
            while (true) {
                v_sees = 0;
                if (
                    s.b_n[v_a] == "wraith" ||
                    s.b_n[v_a] == "wisp" ||
                    s.b_n[v_a] == "beatific monster" ||
                    s.b_n[v_a] == "gatekeeper"
                ) {
                    v_sees = -1;
                }
                if (s.invisible != 0 && s.b_n[v_a] == "potions dealer" && s.b[v_a] == s.r) {
                    this.say("potions dealer - trying to sneak past me?");
                    s.b_a[v_a] = "angry";
                    v_sees = -1;
                }
                if (
                    s.b[v_a] == s.r &&
                    (instr(s.b_a[v_a], "evil") > 0 ||
                        instr(s.b_a[v_a], "angry") > 0 ||
                        (instr(1, s.b_a[v_a], "attack<") > 0 &&
                            s.hp < val(mid(s.b_a[v_a], instr(1, s.b_a[v_a], "attack<") + 7, 3)))) &&
                    (s.invisible == 0 || v_sees)
                ) {
                    if (v_c >= 1) {
                        v_ikey_str = await this.GetKey();
                    }
                    s.ohoh = -1;
                    await this.Fight(v_a);
                    v_c = v_c + 1;
                }
                if (v_redo) {
                    break;
                }
                v_redo = 0;
                if (
                    (instr(s.b_a[v_a], "wander") > 0 ||
                        instr(s.b_a[v_a], "areaw") > 0 ||
                        (instr(s.b_a[v_a], "flee") > 0 && s.b[v_a] == s.r && s.invisible == 0)) &&
                    v_mov &&
                    s.b[v_a] != 0
                ) {
                    do {
                        this.guard();
                        v_dir[1] = s.no[s.b[v_a]];
                        v_dirn[1] = "north";
                        v_dir[2] = s.ea[s.b[v_a]];
                        v_dirn[2] = "east";
                        v_dir[3] = s.so[s.b[v_a]];
                        v_dirn[3] = "south";
                        v_dir[4] = s.we[s.b[v_a]];
                        v_dirn[4] = "west";
                        v_p = Math.floor(Math.random() * 6) + 1;
                        if (v_dir[1] == 0 && v_dir[2] == 0 && v_dir[3] == 0 && v_dir[4] == 0) {
                            if (instr(s.b_a[v_a], "evil") > 0) {
                                s.b_a[v_a] = "evil";
                            } else {
                                s.b_a[v_a] = "";
                            }
                            v_redo = -1;
                        }
                    } while (
                        -Number(instr(s.b_a[v_a], "flee") > 0) &&
                        -Number(s.invisible == 0) &&
                        -Number(s.b[v_a] == s.r) &&
                        -Number(v_dir[v_p] == 0)
                    );
                    if (
                        v_p <= 4 &&
                        v_dir[v_p] > 0 &&
                        (s.desc[v_dir[v_p]] == s.desc[s.b[v_a]] ||
                            (instr(s.b_a[v_a], "evil") == 0 && instr(s.b_a[v_a], "areaw") == 0))
                    ) {
                        if (s.b[v_a] == s.r) {
                            this.ink(2);
                            if (s.blind != 0) {
                                this.say("You hear the noise of someone leaving.");
                            }
                            if (s.blind == 0) {
                                this.say(s.b_n[v_a] + " leaves " + v_dirn[v_p] + ".");
                            }
                        }
                        s.b[v_a] = v_dir[v_p];
                        if (s.b[v_a] == s.r) {
                            this.ink(2);
                            if (s.blind != 0) {
                                this.say("You hear the noise of someone entering the area.");
                            }
                            if (s.blind == 0) {
                                this.say(s.b_n[v_a] + " enters from " + v_dirn[((v_p + 1) % 4) + 1] + ".");
                            }
                            v_redo = -1;
                        }
                    }
                }
                if (v_redo) {
                    continue;
                }
                break;
            }
        }
        this.ink(0);
        s.bonusb = 0;
        v_shield = 0;
        s.magbonus = 0;
        s.trancebonus = 0;
    }

    // A3.BAS line 5373
    async A3Main(): Promise<void> {
        const s = this.state;
        let v_h = "";
        let v_cm_str = "";
        let v_mov = 0;
        let v_a = 0;
        let v_npet = 0;
        let v_yn_str = "";
        let v_st_str = "";
        let v_hrs = 0;
        let v_watch_str = "";
        let v_mns = 0;
        if (
            (clock() >= s.healtime ||
                clock() < s.healtime - 100 ||
                (s.slumber > 0 && clock() >= s.healtime - 1)) &&
            s.psn == 0
        ) {
            this.AutoHeal();
        }
        if (clock() >= s.badtime + 300 || (clock() < s.badtime && clock() > 150)) {
            this.BadSetup();
            s.badtime = clock();
        }
        if (clock() >= s.objtime + 350 || (clock() < s.objtime && clock() > 200)) {
            await this.ObjSetup();
            s.objtime = clock();
        }
        if (clock() >= s.daytime || (clock() < s.daytime - 100 && clock() > 30)) {
            s.hungry = s.hungry + s.mhp / 80 + s.msp / 80;
            if (s.sp > this.MaxAttack()) {
                s.sp = this.MaxAttack();
            }
            if (s.desertquest > 0) {
                await this.DesertMission("wait");
            }
            s.daytime = clock() + 60 - s.hilev / 2.4;
        }
        if (s.psn > 0) {
            this.ink(10);
            this.say(concat("PSN:", s.psn));
            this.ink(0);
            s.hp = s.hp - s.psn;
            s.psn = s.psn - 1;
            if (s.hp <= 0) {
                this.ink(15, 4);
                this.say("You have succumbed to the poison.                                               ");
                await this.finish(false);
            }
        }
        if (s.invisible > 0) {
            this.ink(14);
            if (s.hilev + 30 * Math.random() < 50) {
                this.say(concat("I:", s.invisible));
            }
            this.ink(0);
            s.invisible = s.invisible - 1;
        }
        if (s.slumber > 0) {
            this.ink(9);
            this.say(concat("Slumber:", s.slumber));
        }
        if (s.hilev > 0 || s.higain > 0) {
            if (s.higain > 0) {
                s.hilev = s.hilev + s.higain;
                s.higain = s.higain - 1;
            }
            await this.Visions();
            if (s.higain < 0) {
                s.higain = 0;
            }
            if (s.higain == 0) {
                s.hilev = s.hilev - 1;
            }
            if (s.hilev < 0) {
                s.hilev = 0;
            }
        }
        if (s.deplev > 0 || s.depgain > 0) {
            if (s.depgain == 0) {
                s.deplev = s.deplev - 1;
            }
            if (s.deplev < 0) {
                s.deplev = 0;
            }
            if (s.depgain > 0) {
                s.deplev = s.deplev + s.depgain;
                s.depgain = s.depgain - 1;
            }
            if (s.depgain < 0) {
                s.depgain = 0;
            }
            if (s.deplev > s.msp / 2 + 50) {
                this.ink(15, 4);
                this.say("You have succumbed to alcohol poisoning.                                        ");
                await this.finish(false);
            }
        }
        if (s.govcount > 0) {
            s.govcount = s.govcount - 1;
            if (s.govcount == 0) {
                await this.Governor();
            }
        }
        await this.RunPlayerConditions();
        if (s.bn != "" && s.arrows > 0) {
            s.bowready = -1;
        }
        if (s.hilev < 50) {
            this.ink(1);
        } else if (s.hilev < 80) {
            this.ink(9);
        } else {
            this.ink(Math.floor(Math.random() * 16));
        }
        this.say(s.name, 1);
        this.ink(8);
        this.say(">", 1);
        this.ink(0);
        v_cm_str = lower(await this.ask(""));
        const aliases: Record<string, string> = { west: "w", east: "e", north: "n", south: "s", inventory: "i" };
        if (Object.hasOwn(aliases, v_cm_str)) v_cm_str = aliases[v_cm_str];
        this.ink(0);
        if (instr(v_cm_str, " ") != 0) {
            s.n = trim(right(v_cm_str, len(v_cm_str) - instr(v_cm_str, " ")));
            s.v = trim(left(v_cm_str, instr(v_cm_str, " ") - 1));
        } else {
            s.v = trim(v_cm_str);
            s.n = "";
        }
        v_cm_str = trim(lower(v_cm_str));
        s.v = lower(s.v);
        if (s.slumber > 0) {
            this.say("You are sleeping.");
            return;
        }
        if (s.v != "save") {
            // Combat has its own verb and noun. Resume the pending command after an ambush.
            const { v, n, r } = s;
            await this.MadCheck(0);
            if (s.r !== r) return;
            s.v = v;
            s.n = n;
        }
        if (s.v == "save") {
            if (s.soulless) {
                this.say("You can't do that anymore.");
                return;
            }
            if ((s.psn / 2) * (s.psn + 1) > s.hp) {
                this.say("You can't save while you are lethally poisoned.");
                return;
            }
            await this.Save();
            return;
        }
        if (v_cm_str == "load") {
            await this.Load();
            return;
        }
        if (s.v == "quit" || s.v == "exit") {
            await this.finish(true);
        }
        if (s.v == "help") {
            if (s.n == "") {
                this.say("Choose a help topic:");
                this.say("1. General");
                this.say("2. Attacking");
                this.say("3. Commands");
                v_h = await this.ask("");
                const choice5529 = v_h;
                if (choice5529 === "1" || choice5529 === "general") {
                    await this.Help("general");
                } else if (choice5529 === "2" || choice5529 === "attack") {
                    await this.Help("attack");
                } else if (choice5529 === "3" || choice5529 === "commands") {
                    this.say("Some basic commands.");
                    this.say();
                    this.say("weapons:");
                    await this.Help("weapons");
                    this.say("Press a key...");
                    await this.GetKey();
                    this.say();
                    this.say("eat:");
                    await this.Help("eat");
                    this.say("Press a key...");
                    await this.GetKey();
                    this.say();
                    this.say("inventory:");
                    await this.Help("inventory");
                    this.say("Press a key...");
                    await this.GetKey();
                    this.say();
                    this.say("heal:");
                    await this.Help("heal");
                    this.say("Press a key...");
                    await this.GetKey();
                    this.say();
                    this.say("read:");
                    await this.Help("read");
                    this.say("Press a key...");
                    await this.GetKey();
                    this.say();
                    this.say("wield:");
                    await this.Help("wield");
                    this.say("Press a key...");
                    await this.GetKey();
                    this.say();
                    this.say("map:");
                    await this.Help("map");
                }
            } else {
                await this.Help(s.n);
            }
            return;
        }
        if (v_cm_str == "assistant on") {
            if (s.ass == 1) {
                this.say("Already on.");
            }
            if (s.ass == 0) {
                this.say("Assistant is on.");
            }
            s.ass = 1;
            return;
        } else if (v_cm_str == "assistant off") {
            if (s.ass == 0) {
                this.say("Already off.");
            }
            if (s.ass == 1) {
                this.say("Assistant is off.");
            }
            s.ass = 0;
            return;
        }
        if (v_cm_str == "debug max power") {
            s.mhp = 2000;
            s.hp = s.mhp;
            s.msp = 2000;
            s.sp = s.msp;
            s.mmp = 2000;
            s.mp = s.mmp;
            s.agility = 30;
            s.coor = 30;
            s.offhand = 1;
            s.archery = 200;
            s.attack = 200;
            s.healed = 200;
            s.maglev = 200;
            s.newbie = 7;
            s.bolt = 7;
            s.fire = 7;
            s.blades = 7;
            s.vanish = 7;
            s.flex = 7;
            s.bloodlust = 7;
            s.transport = 1;
            s.conjure = 7;
        } else if (v_cm_str == "debug gold") {
            s.gp = s.gp + 50000;
        } else if (v_cm_str == "debug exp") {
            s.xp = s.xp + 50000;
        } else if (s.v == concat(String.fromCharCode(128), "~")) {
            await this.CreateOBJ(-1, s.n);
        } else if (v_cm_str == "everage plume") {
            s.r = 146;
        } else if (v_cm_str == "refresh") {
            this.say("It is done.");
            return;
        }
        if (s.v == "map") {
            await this.mapScreen();
            return;
        }
        if (s.v == "hp") {
            this.say("HP: " + String(round(s.hp)) + " / " + String(s.mhp), 1);
            if (this.MaxAttack() < s.msp) {
                this.ink(12);
            }
            this.say("  SP: " + String(round(s.sp)) + " / " + String(this.MaxAttack()), 1);
            this.ink(0);
            this.say("  MP: " + String(round(s.mp)) + " / " + String(s.mmp));
            this.say(concat("EXP:", s.xp));
            if (s.ass == 1 && this.MaxAttack() < s.msp) {
                this.ink(5);
                this.say('Assistant -- Type "i" to see what food you\'ve got.');
            }
            return;
        }
        if (s.v == "stats") {
            this.say(concat(s.name, "'s current stats:"));
            this.say(concat("Character Class:", s.class));
            this.say(concat("Archery:", Math.floor(s.archery)));
            this.say(concat("Coordination:", s.coor));
            this.say(concat("Agility:", s.agility));
            this.say(concat("Attack:", s.attack));
            this.say(concat("Max HP:", s.mhp));
            this.say(concat("Max SP:", s.msp));
            this.say(concat("Max MP:", s.mmp));
            this.say(concat("Healing:", s.healed));
            this.say(concat(concat("OffHand:", String(Math.floor(s.offhand * 100))), "%"));
            this.say(concat("Magic Level:", s.maglev));
            if (s.newbie > 0) {
                this.say(concat("--Newbie skill: ", this.SkillStr(s.newbie)));
            }
            if (s.bolt > 0) {
                this.say(concat("--Bolt skill: ", this.SkillStr(s.bolt)));
            }
            if (s.fire > 0) {
                this.say(concat("--Fire skill: ", this.SkillStr(s.fire)));
            }
            if (s.blades > 0) {
                this.say(concat("--Blades skill: ", this.SkillStr(s.blades)));
            }
            if (s.powermaxout > 0) {
                this.say(concat("--Powermaxout skill: ", this.SkillStr(s.powermaxout)));
            }
            if (s.flex > 0) {
                this.say(concat("--Flex skill: ", this.SkillStr(s.flex)));
            }
            if (s.bloodlust > 0) {
                this.say(concat("--Bloodlust skill: ", this.SkillStr(s.bloodlust)));
            }
            if (s.transport > 0) {
                this.say("--Know transport.");
            }
            if (s.vanish > 0) {
                this.say(concat("--Vanishing skill: ", this.SkillStr(s.vanish)));
            }
            if (s.trance > 0) {
                this.say(concat("--Trance skill: ", this.SkillStr(s.trance)));
            }
            if (s.conjure > 0) {
                this.say(concat("--Conjuring skill: ", this.SkillStr(s.conjure)));
            }
            return;
        }
        if (s.v == "weapons") {
            if (s.wn == "") {
                s.wn = "fist";
            }
            if (s.w2n == "") {
                s.w2n = "fist";
            }
            if (s.bn == "") {
                s.bn = "none";
            }
            if (s.acn == "") {
                s.acn = "none";
            }
            this.ink(0);
            this.say("Wielded: " + s.wn);
            this.say(concat(concat("--Normal Damage: ", s.wd * 100), "%"));
            this.say(concat(concat("--Piercing Damage: ", s.wpd * 100), "%"));
            this.say(concat(concat("--Magic Damage: ", s.wmd * 100), "%"));
            this.say("Off-Wielded: " + s.w2n);
            this.say(concat(concat("--Normal Damage: ", s.w2d * 100), "%"));
            this.say(concat(concat("--Piercing Damage: ", s.w2pd * 100), "%"));
            this.say(concat(concat("--Magic Damage: ", s.w2md * 100), "%"));
            this.say("Bow: " + s.bn);
            this.say(concat("--Normal Damage: ", s.bd));
            this.say(concat("--Piercing Damage: ", s.bpd), 1);
            if (s.bn == "composite bow") {
                this.say(" + " + String(round(s.msp / 6)), 1);
            }
            this.say();
            this.say(concat("--Magic Damage: ", s.bmd));
            this.say(concat("Armor: ", s.acn));
            this.say(concat("--Normal Armor: ", s.ac));
            this.say(concat("--Piercing Armor: ", s.acpd));
            this.say(concat("--Magic Armor: ", s.acmd));
            this.say();
            if (s.bn == "none") {
                s.bn = "";
            }
            return;
        }
        if (s.v == "i") {
            await this.Inventory();
            return;
        }
        if (s.v == "n" || s.v == "s" || s.v == "e" || s.v == "w") {
            if (Math.floor(s.hilev * Math.random()) >= 25 && (s.flags[13] == 0 || s.v != "e")) {
                v_mov = Math.floor(Math.random() * 4) + 1;
                if (v_mov == 1) {
                    s.v = "n";
                }
                if (v_mov == 2) {
                    s.v = "s";
                }
                if (v_mov == 3) {
                    s.v = "e";
                }
                if (v_mov == 4) {
                    s.v = "w";
                }
            }
            if (s.hilev < 50 && s.higain == 0) {
                s.flags[13] = 0;
            }
            if (s.v == "n") {
                await this.Move(s.no[s.r]);
            }
            if (s.v == "s") {
                await this.Move(s.so[s.r]);
            }
            if (s.v == "e") {
                await this.Move(s.ea[s.r]);
            }
            if (s.v == "w") {
                await this.Move(s.we[s.r]);
            }
            return;
        }
        if (v_cm_str == "maynard rose" && this.InvOBJ("talisman") == 1) {
            this.ink(9);
            this.say("There is a bright flash of light...");
            await this.Pause(2);
            s.r = 459;
            await this.Look();
            return;
        }
        // The two ladder landings are on different floors, with no compass exit between them.
        if ((s.r === 541 || s.r === 542) &&
            ["climb", "climb ladder", "climb up", "climb down", "up", "down", "u", "d"].includes(v_cm_str)) {
            const up = s.r === 541;
            if ((up && ["down", "d", "climb down"].includes(v_cm_str)) ||
                (!up && ["up", "u", "climb up"].includes(v_cm_str))) {
                this.say("The ladder only goes " + (up ? "up." : "down."));
                return;
            }
            await this.Move(up ? 542 : 541);
            return;
        }
        if (s.v == "look") {
            await this.Look();
            return;
        }
        if (s.v == "attack" || s.v == "shoot") {
            if (s.n == "door" && s.v == "attack" && s.r == 25) {
                if (s.msp < 70) {
                    this.say("The door is too strong.  You can't break it down.");
                    return;
                } else {
                    this.say("You kick the door to splinters.");
                    s.flags[27] = -1;
                    if (s.ass > 0) {
                        this.ink(5);
                        this.say("Assistant -- Breaking and entering, what would your mother think...");
                    }
                    return;
                }
            }
            if (s.v == "attack") {
                s.bowready = 0;
            }
            for (v_a = 1; v_a <= upperBound(s.b); v_a += 1) {
                if (s.b[v_a] == s.r && lower(s.b_n[v_a]) == lower(s.n)) {
                    s.owow = 0;
                    if (s.v == "shoot") {
                        s.owow = -1;
                    }
                    await this.Fight(v_a);
                    s.bowready = 0;
                    await this.MadCheck(1);
                    return;
                }
            }
            this.say("They are not here.");
            return;
        }
        if (s.v == "capture") {
            for (v_a = 1; v_a <= upperBound(s.b); v_a += 1) {
                if (s.b[v_a] == s.r && lower(s.b_n[v_a]) == s.n) {
                    await this.CaptureBad(v_a);
                    return;
                }
            }
            this.say("They are not here.");
            return;
        }
        if (s.v == "euthanize") {
            if (s.r != 122) {
                this.say("That can only be done by a trained veterinarian.");
                return;
            }
            v_npet = -1;
            for (v_a = 0; v_a <= s.maxpets - 1; v_a += 1) {
                if (lower(s.pet[v_a].name) == lower(s.n)) {
                    v_npet = v_a;
                }
            }
            if (v_npet == -1) {
                this.say("You don't have a pet by that name.");
                return;
            }
            this.say("Are you sure?");
            v_yn_str = await this.GetYN();
            if (v_yn_str == "n") {
                return;
            }
            this.say(
                concat(
                    concat(concat(concat("Your ", s.pet[v_npet].pettype), ", "), s.pet[v_npet].name),
                    ", was put to sleep.",
                ),
            );
            s.pet[v_npet].name = "";
            return;
        }
        if (s.v == "pets") {
            await this.Pets();
            return;
        }
        if (s.v == "rename") {
            for (v_a = 0; v_a <= s.maxpets - 1; v_a += 1) {
                if (lower(s.pet[v_a].name) == s.n) {
                    await this.NamePet(v_a);
                    return;
                }
            }
        }
        if (s.v == "talk") {
            await this.Talk();
            return;
        }
        if (s.v == "read") {
            await this.Signs();
            return;
        }
        if (s.v == "list") {
            const choice5888 = s.desc[s.r];
            if (choice5888 === "Fighters' Academy") {
                this.ink(8);
                this.say("Listing of Classes Taught at the Fighters' Academy:");
                this.say();
                this.say("Toughness      (Increases Max HP)");
                this.say("Skill          (Increases Attack)");
                this.say("Coordination   (Increases chance to hit)");
                this.say("Strength       (Increases Max SP)");
                this.say();
                this.say("To learn any of these, please type 'train' and then type the name of the class.");
                this.ink(0);
            } else if (choice5888 === "Hut of Archibald the Great") {
                this.ink(8);
                this.say("Listing of Classes Taught at Archibald's Hut:");
                this.say();
                this.say("Agility        (Increases Agility)");
                this.say("Archery        (Increases archery skill)");
                this.say("Healing        (Increases amount you heal by)");
                this.say("Offhand        (Improves ambidextrousness)");
                this.say();
                this.say("To learn any of these, please type 'train' and then type the name of the class.");
                this.ink(0);
            } else if (choice5888 === "Academy of Tiptree the Spellcaster") {
                this.ink(8);
                this.say();
                this.say("Newbie      |    (basic damage spell, easy to learn for beginners)");
                this.say("Bolt        |    (casts a bolt of lightening to damage opponent)");
                this.say("Fire        |    (stronger damage spell, shoots magical flames)");
                this.say("Blades      |    (summons magical blades from the netherworld to stab enemies)");
                this.say("Flex        |    (magically heals yourself during battle)");
                this.say("Bloodlust   |    (increases your strength during a battle)");
                this.say("Vanish      |    (creates a temporary shield of invisibility)");
                this.say("Magic       |    (increases magic level, all spells are more powerful)");
                this.ink(14);
                this.say("Mindfulness |    (raises max magic points)");
                this.ink(8);
                this.say("To learn any of these, please type 'train' and then type the name of the class.");
                this.ink(0);
            } else if (choice5888 === "Harlan's Animal Shop and Veterinary Clinic") {
                this.ink(8);
                this.say();
                this.say(" Shell       -  (increases hit points and AC)");
                this.say(" Claws       -  (increases piercing damage)");
                this.say(" Force       -  (increases normal damage)");
                this.say(" Speed       -  (increases agility)");
                this.say();
                this.say('Type "train" plus the name of the pet you want to train,');
                this.say("then type the name of the class.");
                this.say("For example:");
                this.say('"train fang"');
                this.say("<Enter>");
                this.say('"shell"');
                this.ink(0);
            } else if (choice5888 === "Old lawn, Sprouting Scrub Trees") {
                this.say("Here's what I got:");
                this.say("---------------------------------");
                this.say("Mushroom: 50 gold");
                this.say("Spritzer Hair: 30 gold");
                this.say("Acid: 80 gold");
                this.say("Draught of Visions: 140 gold");
                this.say("Vanish Potion: 200 gold");
                this.say("Healing Potion: 80 gold");
                this.say("Gold Potion: 500 gold");
                this.say("Mana Draught: 400 gold");
                this.say("Cure: 110 gold");
            } else if (choice5888 === "Mossy Hut") {
                if (s.flags[23] == 0) {
                    this.say("Sorry, young one - you must pass the test first.");
                    return;
                }
                this.say();
                this.say("Powermaxout |    (strongest damage spell)");
                this.say("Trance      |    (increases damage and accuracy)");
                this.say("Transport   |    (carries you magically to another place)");
                this.say("Conjure     |    (creates an object, weapon, or creature from thin air)");
                this.say("Magic       |    (increases magic level, all spells are more powerful)");
                this.say();
                this.say("All classes by Maynard Rose are free of charge.");
            } else {
                this.say("There are no classes offered here.");
            }
            return;
        }
        if (v_cm_str == "wear blindfold") {
            if (this.InvOBJ("blindfold") > 0) {
                if (s.flags[16]) {
                    this.say("You're already wearing it.");
                } else {
                    this.say("You put on the blindfold.");
                    s.flags[16] = -1;
                    s.blind = s.blind - 1;
                }
            } else {
                this.say("You don't have that.");
            }
            return;
        } else if (v_cm_str == "remove blindfold" || v_cm_str == "take off blindfold") {
            if (s.flags[16]) {
                s.flags[16] = 0;
                s.blind = s.blind + 1;
                this.say("You take off the blindfold.");
                if (s.blind == 0) {
                    this.say("You can see again!");
                    await this.Look();
                }
            } else {
                this.say("You aren't wearing that.");
            }
            return;
        } else if (v_cm_str == "wear ear plugs") {
            if (this.InvOBJ("ear plugs") > 0) {
                if (s.flags[21]) {
                    this.say("You're already wearing them.");
                } else {
                    this.say("You put on the ear plugs.");
                    s.flags[21] = -1;
                }
            } else {
                this.say("You don't have that.");
            }
            return;
        } else if (v_cm_str == "remove ear plugs" || v_cm_str == "take off ear plugs") {
            if (s.flags[21]) {
                s.flags[21] = 0;
                this.say("You take off the ear plugs.");
            } else {
                this.say("You aren't wearing that.");
            }
            return;
        }
        if (s.v == concat(String.fromCharCode(127), "~")) {
            this.ink(4);
            this.say("&%****!");
            await this.CreateOBJ(s.r, s.n);
            return;
        }
        if (s.bowready && s.v != "") {
            this.say("Had to unload your bow.");
            s.bowready = 0;
        }
        if (s.v == "buy") {
            await this.Buy();
            return;
        }
        if (s.v == "sell" || s.v == "pawn") {
            if (s.v == "sell" && s.r == 125 && s.b[125] == s.r) {
                await this.Sell();
            } else if (s.v == "sell" && s.r == 122 && s.b[49] == s.r) {
                await this.Sell();
            } else if (s.v == "sell" && s.r == 29 && s.b[52] == s.r) {
                await this.Sell();
            } else if (s.v == "pawn" && s.desc[s.r] == "Pawn Shop") {
                await this.Sell();
            } else {
                this.say(concat(concat("You can't ", s.v), " stuff here."));
                if (s.ass == 1) {
                    this.ink(5);
                    if (s.desc[s.r] == "Pawn Shop") {
                        this.say('Assistant -- Type "pawn".');
                    }
                }
            }
            return;
        }
        if (s.v == "cast") {
            const choice6085 = s.n;
            if (
                choice6085 === "vanish" ||
                choice6085 === "transport" ||
                choice6085 === "conjure" ||
                choice6085 === "flex"
            ) {
                await this.Spells();
            } else {
                this.say("You can only cast that in a battle.");
                return;
            }
            return;
        } else if (s.v == "transport" || s.v == "conjure" || s.v == "unvanish") {
            await this.Spells();
            return;
        }
        if (s.v == "get") {
            await this.GetOBJ();
            return;
        }
        if (s.v == "drop") {
            await this.Spells();
            return;
        }
        if (s.v == "destroy") {
            for (v_a = 1; v_a <= upperBound(s.obj); v_a += 1) {
                if (s.obj[v_a].name == s.n && s.obj[v_a].place == -1) {
                    s.obj[v_a].place = 0;
                    this.say(s.n + " destroyed.");
                    return;
                }
            }
        }
        if (s.v == "open") {
            if (s.r == 43 && (s.n == "chest" || s.n == "oak chest")) {
                if (s.flags[1]) {
                    this.say("It's already open.");
                } else if (s.flags[2] == 0) {
                    this.say("It is locked.");
                    if (s.ass == 1) {
                        this.ink(5);
                        this.say("Assistant -- If you had a key, you could type 'unlock chest'...");
                    }
                } else {
                    this.say("You pull open the heavy lid of the chest.");
                    s.flags[1] = -1;
                    await this.Pause(1);
                    this.say("<creak>");
                    await this.Pause(1);
                    s.n = "oak chest";
                    await this.Look();
                    if (s.ass == 1) {
                        this.ink(5);
                        this.say("Assistant -- Hey, someone left some good stuff in here!");
                    }
                }
            } else if (
                s.r == 538 &&
                (s.n == "gate" || s.n == "gates" || s.n == "locked gate" || s.n == "locked gates")
            ) {
                if (s.flags[28]) {
                    this.say("The gates are already open.");
                } else if (this.InvOBJ("gate key") > 0) {
                    this.say("You take out the gate key...  the gate creaks open.");
                    this.DelOBJ("gate key");
                    s.i[s.r] = 35;
                    s.flags[28] = -1;
                } else {
                    this.say("It's no good - the lock holds fast.");
                    if (s.b[99] == s.r) {
                        await this.Fight(99);
                    }
                }
            }
            return;
        } else if (s.v == "unlock" && (s.n == "chest" || s.n == "oak chest")) {
            if (s.r == 43) {
                if (s.flags[2]) {
                    this.say("It is unlocked already.");
                } else if (this.InvOBJ("brass key") == 0) {
                    this.say("You don't have the appropriate key.");
                    if (s.ass == 1) {
                        this.ink(5);
                        this.say("Assistant -- It's probably around here somewhere.");
                    }
                } else {
                    this.say("The brass key creaks in the lock, but finally clicks into place.");
                    this.ink(2);
                    this.say("Chest unlocked.");
                    s.flags[2] = -1;
                    if (s.ass == 1) {
                        this.ink(5);
                        this.say("Assistant -- Nice work.  Now you can open it.");
                    }
                }
            } else {
                this.say("There is no chest here.");
            }
            return;
        } else if ((s.v == "close" || s.v == "shut") && (s.n == "chest" || s.n == "oak chest")) {
            if (s.r == 43) {
                if (Number(!s.flags[1]) * -1) {
                    this.say("The chest is already shut.");
                } else {
                    this.say("You shut the chest.");
                    s.flags[1] = 0;
                }
            } else {
                this.say("That's not here.");
            }
            return;
        }
        if (s.v == "dig") {
            if (s.r == 308 && s.flags[7] == 0) {
                if (this.InvOBJ("shovel") == 0) {
                    this.say("You dig at the ground with your hands for a minute, but are unable");
                    this.say("to make much progress against the tough roots of the grass.");
                    if (s.ass == 1) {
                        this.ink(5);
                        this.say("Assistant -- What you need is a digging implement of some kind.");
                    }
                } else {
                    this.say("Taking out your shovel, you easily tear away the dirt.  Underneath");
                    this.say("it you find a smallish box packed with gold.");
                    this.say("Got 2400 gp.");
                    s.gp = s.gp + 2400;
                    s.flags[7] = -1;
                }
            } else if (this.InvOBJ("shovel") == 0) {
                this.say("What, with your hands?  Pssh.");
            } else {
                if (this.ObjAt(-s.r) > 0 && s.i[s.r] == 0) {
                    this.say("You reach your hands into the overturned earth and bring forth:");
                    v_a = this.ObjAt(-s.r);
                    this.say(concat(concat(s.obj[v_a].name, ".  "), s.obj[v_a].desc));
                    s.n = s.obj[v_a].name;
                    await this.GetOBJ();
                } else if (s.i[s.r] != 0) {
                    this.say("The ground here isn't suitable for digging.");
                } else {
                    this.say("You turn over some earth and look about, but find nothing.");
                }
            }
            return;
        }
        if (s.v == "eat" || s.v == "drink") {
            await this.Spells();
            return;
        }
        if (s.v == "wield" || s.v == "wield2") {
            await this.Spells();
            return;
        }
        if (s.v == "heal") {
            await this.Spells();
            return;
        }
        if (s.v == "ready") {
            for (v_a = 1; v_a <= upperBound(s.obj); v_a += 1) {
                if (s.obj[v_a].place == -1 && s.obj[v_a].name == s.n) {
                    this.Bow();
                    return;
                }
            }
            this.say("You don't have that.");
            return;
        }
        if (s.v == "use" || (s.v == "check" && s.n == "watch")) {
            const choice6282 = s.n;
            if (choice6282 === "watch") {
                if (this.InvOBJ("gold watch") > 0) {
                    this.ink(14);
                    v_st_str = " am";
                    v_hrs = new Date().getHours();
                    if (v_hrs > 12) {
                        v_hrs = v_hrs - 12;
                        v_st_str = " pm";
                    }
                    v_watch_str = concat(v_hrs, ":");
                    v_mns = new Date().getMinutes();
                    if (len(String(v_mns)) == 1) {
                        v_watch_str = concat(v_watch_str, "0");
                    }
                    v_watch_str = concat(v_watch_str, v_mns);
                    this.say(concat(concat(concat("The time is ", v_watch_str), v_st_str), "."));
                    return;
                } else {
                    this.ink(8);
                    this.say("You don't have that.");
                    return;
                }
            } else {
                if (this.InvOBJ(s.n) == 0) {
                    this.ink(8);
                    this.say("You don't have that.");
                    return;
                }
                await this.Spells();
            }
            this.ink(0);
            return;
        }
        if (s.v == "squeeze" && s.n == "lemon") {
            if (this.InvOBJ("lemon") > 0) {
                this.DelOBJ("lemon");
                await this.CreateOBJ(-1, "lemon juice");
                s.v = "add";
                s.n = "lemon juice";
            }
        }
        if (s.v == "add") {
            if (s.io[s.i[s.r]] != "A Mixing Pot") {
                this.say("There is no mixing pot here.");
                return;
            }
            if (s.n == "bag of gold") {
                if (s.gp < 100) {
                    this.say("It takes 100gp.");
                    return;
                }
                if (!(await this.CreateOBJ(-s.r, "bag of gold", 100))) return;
                s.gp -= 100;
                this.say("Added 100 gold coins to the mixing pot.");
                if (s.ass == 1) {
                    this.ink(5);
                    this.say('Assistant -- type "mix potion" to stir the ingredients together.');
                }
                return;
            }
            if (this.InvOBJ(s.n) == 0) {
                this.say("You don't have that.");
                return;
            }
            for (v_a = 1; v_a <= upperBound(s.obj); v_a += 1) {
                if (s.obj[v_a].place == -1 && s.obj[v_a].name == s.n) {
                    s.obj[v_a].place = -s.r;
                    this.CalcAllInv();
                    this.say("Added " + s.n + " to mixing pot.");
                    if (s.ass == 1) {
                        this.ink(5);
                        this.say('Assistant -- type "mix potion" to stir the ingredients together.');
                    }
                    return;
                }
            }
        }
        if (v_cm_str == "mix potion") {
            await this.Mixit();
            return;
        }
        if (s.v == "train") {
            await this.Train();
            return;
        }
        if (s.v == "") {
            return;
        }
        this.say("What?");
        return;
    }

    // A3.BAS line 6404
    MaxAttack() {
        const s = this.state;
        let result = 0;
        result = round(s.msp + -Number(s.hungry > s.msp / 4) * (s.hungry * 1.333 - s.msp / 3));
        return result;
    }

    // A3.BAS line 6410
    async Mixit(): Promise<void> {
        const s = this.state;
        let v_pot = "";
        let v_potion_str = "";
        let v_a = 0;
        let v_c = 0;
        if (s.io[s.i[s.r]] != "A Mixing Pot") {
            this.say("There is no mixing pot here.");
            return;
        }
        v_pot = concat(v_pot, repeat(this.InvOBJ("flask of wine", -s.r), "a"));
        v_pot = concat(v_pot, repeat(this.InvOBJ("spritzer hair", -s.r), "b"));
        v_pot = concat(v_pot, repeat(this.InvOBJ("water", -s.r), "c"));
        v_pot = concat(v_pot, repeat(this.InvOBJ("bag of gold", -s.r), "d"));
        v_pot = concat(v_pot, repeat(this.InvOBJ("acid", -s.r), "e"));
        v_pot = concat(v_pot, repeat(this.InvOBJ("lemon juice", -s.r), "f"));
        v_pot = concat(v_pot, repeat(this.InvOBJ("mushroom", -s.r), "g"));
        v_pot = concat(v_pot, repeat(this.InvOBJ("ochre stone", -s.r), "h"));
        v_pot = concat(v_pot, repeat(this.InvOBJ("mana draught", -s.r), "i"));
        v_pot = concat(v_pot, repeat(this.InvOBJ("healing potion", -s.r), "j"));
        v_pot = concat(v_pot, repeat(this.InvOBJ("gold potion", -s.r), "k"));
        v_pot = concat(v_pot, repeat(this.InvOBJ("barley mead", -s.r), "l"));
        v_pot = concat(v_pot, repeat(this.InvOBJ("clover leaf", -s.r), "m"));
        v_pot = concat(v_pot, repeat(this.InvOBJ("banana", -s.r), "n"));
        v_pot = concat(v_pot, repeat(this.InvOBJ("wishbone", -s.r), "o"));
        v_pot = concat(v_pot, repeat(this.InvOBJ("glammer dust", -s.r), "p"));
        v_pot = concat(v_pot, repeat(this.InvOBJ("jespridge horn", -s.r), "q"));
        v_pot = concat(v_pot, repeat(this.InvOBJ("jespridge feather", -s.r), "r"));
        v_pot = concat(v_pot, repeat(this.InvOBJ("poison", -s.r), "s"));
        v_pot = concat(v_pot, repeat(this.InvOBJ("wolf fang", -s.r), "t"));
        v_pot = concat(v_pot, repeat(this.InvOBJ("citrus jewel", -s.r), "u"));
        v_pot = concat(v_pot, repeat(this.InvOBJ("hazelnut", -s.r), "v"));
        v_pot = concat(v_pot, repeat(this.InvOBJ("boar tusk", -s.r), "w"));
        v_pot = concat(v_pot, repeat(this.InvOBJ("clear liquid", -s.r), "x"));
        v_pot = concat(v_pot, repeat(this.InvOBJ("draught of clarity", -s.r), "-"));
        v_pot = concat(v_pot, repeat(this.InvOBJ("draught of truth", -s.r), "_"));
        v_pot = concat(v_pot, repeat(this.InvOBJ("draught of visions", -s.r), "/"));
        if (v_pot == "") {
            this.say("The pot is empty.");
            return;
        }
        const choice6444 = v_pot;
        if (choice6444 === "abcehv" || choice6444 === "bcehlv" || choice6444 === "aefglo") {
            v_potion_str = "mana draught";
        } else if (choice6444 === "ac" || choice6444 === "cl") {
            v_potion_str = "watery wine";
        } else if (choice6444 === "bcn" || choice6444 === "bcev") {
            v_potion_str = "healing potion";
        } else if (choice6444 === "abc") {
            v_potion_str = "cure";
        } else if (choice6444 === "be") {
            v_potion_str = "poison";
        } else if (choice6444 === "de") {
            v_potion_str = "gold blob";
        } else if (choice6444 === "bcde") {
            v_potion_str = "gold potion";
        } else if (choice6444 === "aeg") {
            v_potion_str = "draught of visions";
        } else if (choice6444 === "abeghor") {
            v_potion_str = "vanish potion";
        } else if (choice6444 === "abeghorp") {
            v_potion_str = "invisibility potion";
        } else if (choice6444 === "bclnnv") {
            v_potion_str = "draught of strength";
        } else if (choice6444 === "egh") {
            v_potion_str = "draught of clarity";
        } else if (choice6444 === "eghp") {
            v_potion_str = "draught of truth";
        } else if (choice6444 === "beghpqt") {
            v_potion_str = "draught of the wolf";
        } else if (choice6444 === "beghpqw") {
            v_potion_str = "draught of the boar";
        } else if (choice6444 === "beghopq") {
            v_potion_str = "draught of the turkey";
        } else if (choice6444 === "beghlopqrstw") {
            v_potion_str = "draught of the monster";
        } else if (choice6444 === "ajrs") {
            v_potion_str = "antidote";
        } else if (choice6444 === "bbeir") {
            v_potion_str = "spritzer special";
        } else if (choice6444 === "ccehjknosu") {
            v_potion_str = "elixis du brozia";
        } else if (choice6444 === "aaaaaaabbbbbbbcemv") {
            v_potion_str = "brown murk";
        } else if (choice6444 === "hiorx") {
            v_potion_str = "sajis amonium";
        } else if (choice6444 === "-/") {
            v_potion_str = "draught of confusion";
        } else if (choice6444 === "_/") {
            v_potion_str = "draught of insanity";
        } else if (choice6444 === "bfhklmq") {
            v_potion_str = "draught of paradise";
        }
        this.ink(2);
        this.say("Mixing Potion", 1);
        this.say(".", 1);
        await this.Pause(1);
        this.say(".", 1);
        await this.Pause(1);
        this.say(".");
        await this.Pause(1);
        if (v_potion_str == "") {
            this.ink(0);
            this.say("The potion refuses to coalesce.  All ingredients returned.");
            for (v_a = 1; v_a <= upperBound(s.obj); v_a += 1) {
                if (s.obj[v_a].place == -s.r) {
                    s.obj[v_a].place = -1;
                    if (s.obj[v_a].name == "bag of gold") {
                        s.obj[v_a].place = 0;
                        s.gp = s.gp + 100;
                    }
                }
            }
            this.CalcAllInv();
            return;
        } else {
            for (v_a = 1; v_a <= upperBound(s.obj); v_a += 1) {
                if (s.obj[v_a].place == -s.r) {
                    s.obj[v_a].place = 0;
                }
            }
        }
        this.say("You remove the potion from the pot and wala! it is now: " + v_potion_str + ".");
        v_c = await this.CreateOBJ(-1, v_potion_str);
        for (v_a = 1; v_a <= upperBound(s.obj); v_a += 1) {
            if (s.obj[v_a].place == -s.r) {
                s.obj[v_a].place = 0;
            }
        }
        if (v_potion_str == "brown murk") {
            s.obj[v_c].desc = "brew9 clear liquid";
        }
        if (s.ass == 1) {
            this.ink(5);
            const choice6537 = v_potion_str;
            if (choice6537 === "gold potion") {
                this.say("Assistant -- if you are ever losing a battle, drink this.");
                this.say("Assistant -- Free hint: never have two of them in your inventory at once.");
            } else if (choice6537 === "mana draught") {
                this.say("Assistant -- Drink this to recharge your magic.");
            } else if (choice6537 === "gold blob") {
                this.say("Assistant -- You know, dumping potent acid on a pile of valuable gold coins was");
                this.say("          -- kind of a stupid idea.");
            } else if (choice6537 === "watery wine") {
                this.say("Assistant -- Ahh, well.");
            } else if (choice6537 === "antidote") {
                this.say("Assistant -- Drink this if you're ever poisoned.");
            } else if (choice6537 === "draught of visions") {
                this.say("Assistant -- Be careful with that stuff...");
            } else if (choice6537 === "draught of paradise") {
                if (s.flags[17] == 0) {
                    this.say("Assistant -- You did it!  Go give the potion to the governor.");
                }
            }
        }
    }

    // A3.BAS line 6562
    async Move(v_place = 0): Promise<void> {
        const s = this.state;
        if (this.Check(v_place) == 0) {
            return;
        }
        s.sp = s.sp - 1;
        s.lastroom = s.r;
        s.r = v_place;
        if (s.blind > 0) {
            s.blind = s.blind - 1;
            if (s.blind == 0) {
                this.ink(14);
                this.say("The blindness wears off.");
            }
        } else if (s.r == 136 && s.lastroom == 137 && s.trance < 6 && Number(!(s.flags[24] || s.flags[25])) * -1) {
            this.ink(0, 0);
            this.clear();
            await this.Pause(0.5);
            this.ink(0, 7);
            this.clear();
        } else if (s.r == 143 && s.lastroom == 349) {
            s.we[s.r] = 349;
        } else if (s.lastroom == 143) {
            s.we[143] = 0;
        } else if (
            ((s.lastroom == 160 && s.r == 478) || (s.lastroom == 156 && s.r == 154)) &&
            (s.blind != 0 || s.hilev > 50 || s.flags[25] == -1 || s.flags[24] == -1 || s.trance >= 6)
        ) {
            s.r = 480;
        } else if (
            ((s.lastroom == 378 && s.r == 475) || (s.lastroom == 375 && s.r == 377)) &&
            (s.blind != 0 || s.hilev > 50 || s.flags[25] == -1 || s.flags[24] == -1 || s.trance >= 6)
        ) {
            s.r = 483;
        } else if (
            s.r == 209 &&
            s.lastroom == 136 &&
            (s.blind != 0 || s.hilev > 50 || s.flags[25] == -1 || s.flags[24] == -1 || s.trance >= 6)
        ) {
            s.flags[12] = -1;
            s.flags[13] = 0;
            s.r = 137;
        } else if (
            s.r == 136 &&
            (s.blind != 0 || s.hilev > 50 || s.flags[25] == -1 || s.flags[24] == -1 || s.trance >= 6)
        ) {
            s.so[s.r] = 477;
        } else if (
            s.r == 136 &&
            Number(!(s.blind != 0 || s.hilev > 50 || s.flags[25] == -1 || s.flags[24] == -1 || s.trance >= 6)) * -1
        ) {
            s.so[s.r] = 0;
        } else if (s.r == 139 && s.lastroom == 138 && s.flags[13] == -1) {
            s.r = 138;
        } else if (s.r == 49) {
            if (s.lastroom == 277) {
                s.desc[s.r] = "Western Highway, Continues East and West";
            } else if (s.lastroom == 48) {
                s.desc[s.r] = "Western Highway, Continues West and South";
            } else if (s.lastroom == 50) {
                s.desc[s.r] = "Western Highway, Continues South and East";
            }
        } else if (s.r == 353) {
            if (s.lastroom == 352) {
                s.desc[s.r] = "Road, Continues East";
            } else if (s.lastroom == 354) {
                s.desc[s.r] = "Road, Continues South";
            }
        } else if (s.r == 538) {
            if (s.flags[28]) {
                s.i[s.r] = 35;
            }
        } else if (s.r == 4) {
            if (s.b[100] == s.r) {
                this.DelOBJ("chicken leg", s.r);
            }
        }
        await this.Look();
    }

    // A3.BAS line 6628
    Musicc(v_l = 0) {
        const s = this.state;
        let result = "";
        let v_note = Array.from({ length: 8 }, () => "");
        let v_musicl_str = "";
        let v_a = 0;
        v_musicl_str = "mlo4";
        v_note[1] = "a";
        v_note[2] = "b";
        v_note[3] = "c";
        v_note[4] = "d";
        v_note[5] = "e";
        v_note[6] = "f";
        v_note[7] = "g";
        for (v_a = 1; v_a <= v_l; v_a += 1) {
            v_musicl_str = v_musicl_str + v_note[Math.floor(7 * Math.random()) + 1];
        }
        result = v_musicl_str;
        return result;
    }

    // A3.BAS line 6647
    async NamePet(v_petnum = 0): Promise<void> {
        const s = this.state;
        let v_pname_str = "";
        let v_m = 0;
        let v_yn_str = "";
        this.ink(0);
        this.say(concat(concat("Choose a name for your ", s.pet[v_petnum].pettype), " (max 16 characters):"), 1);
        do {
            this.guard();
            v_pname_str = await this.ask("");
            for (v_m = 0; v_m <= s.maxpets - 1; v_m += 1) {
                if (lower(s.pet[v_m].name) == lower(v_pname_str) && v_pname_str != "" && v_m != v_petnum) {
                    this.say("You already have a pet by that name.");
                    this.say("Choose a new one.");
                    v_pname_str = "";
                }
            }
            if (len(v_pname_str) > 16) {
                this.say("Too long.  Type something else.");
                v_pname_str = "";
            }
            if (v_pname_str != "") {
                this.say("Are you sure? (y/n)");
                v_yn_str = await this.GetYN();
                if (v_yn_str == "n") {
                    v_pname_str = "";
                    this.say(
                        concat(
                            concat("Choose a name for your ", s.pet[v_petnum].pettype),
                            " (max 16 characters):",
                        ),
                        1,
                    );
                }
            }
        } while (-Number(v_pname_str == ""));
        s.pet[v_petnum].name = v_pname_str;
    }

    // A3.BAS line 6680
    async NewPlayerCondition(v_name = ""): Promise<void> {
        const s = this.state;
        let v_a = 0;
        let v_m = 0;
        for (v_a = 0; v_a <= upperBound(s.playerconditions); v_a += 1) {
            if (s.playerconditions[v_a].maxage == 0) {
                break;
            }
        }
        if (v_a > upperBound(s.playerconditions)) {
            await this.DIE();
        }
        s.playerconditions[v_a].age = 0;
        s.playerconditions[v_a].name = v_name;
        const choice6695 = v_name;
        if (choice6695 === "healing potion") {
            s.playerconditions[v_a].maxage = 10;
        } else if (choice6695 === "mana draught") {
            s.playerconditions[v_a].maxage = 10;
        } else if (choice6695 === "mushroom") {
            s.playerconditions[v_a].maxage = 30;
            s.playerconditions[v_a].desc = "Ate a Mushroom";
        } else if (choice6695 === "flask of wine") {
            s.playerconditions[v_a].maxage = 30;
            s.playerconditions[v_a].desc = "Drank Wine";
        } else if (choice6695 === "barley mead") {
            s.playerconditions[v_a].maxage = 30;
            s.playerconditions[v_a].desc = "Drank Barley Mead";
        } else if (choice6695 === "draught of clarity") {
            for (v_m = 0; v_m <= upperBound(s.playerconditions); v_m += 1) {
                if (s.playerconditions[v_m].name == "draught of clarity") {
                    s.playerconditions[v_m].maxage = s.playerconditions[v_m].maxage + 40;
                    return;
                }
            }
            s.playerconditions[v_a].maxage = 40;
            s.playerconditions[v_a].desc = "Drank Draught of Clarity";
        } else if (choice6695 === "draught of truth") {
            s.playerconditions[v_a].maxage = 1000;
            s.playerconditions[v_a].desc = "Drank Draught of truth";
        } else if (choice6695 === "draught of insanity") {
            s.playerconditions[v_a].maxage = 100;
            s.playerconditions[v_a].desc = "You are now a lunatic.";
        } else if (choice6695 === "draught of the wolf") {
            s.playerconditions[v_a].maxage = 100;
            s.playerconditions[v_a].desc = "Became a wolfman";
            s.mhp = s.mhp + 100;
            s.msp = s.msp + 50;
            s.coor = s.coor + 5;
            s.agility = s.agility + 3;
            s.attack = s.attack + 20;
        } else if (choice6695 === "draught of the boar") {
            s.playerconditions[v_a].maxage = 120;
            s.playerconditions[v_a].desc = "Gained boar-strength";
            s.mhp = s.mhp + 200;
            s.msp = s.msp + 200;
            s.coor = s.coor + 4;
            s.agility = s.agility - 1;
            s.attack = s.attack + 30;
            s.mp = 0;
        } else if (choice6695 === "draught of the turkey") {
            s.playerconditions[v_a].maxage = 150;
            s.playerconditions[v_a].desc = "turkey power!";
            s.maglev = s.maglev + 10;
            s.transport = s.transport + 5;
            s.hp = s.hp - 20;
            s.sp = s.sp - 20;
            s.mp = s.mp + 50;
        } else if (choice6695 === "draught of the monster") {
            s.playerconditions[v_a].maxage = 40;
            s.playerconditions[v_a].desc = "became a monster";
            s.mhp = s.mhp + 500;
            s.msp = s.msp + 500;
            s.mmp = s.mmp + 100;
            s.coor = s.coor + 10;
            s.agility = s.agility + 1;
            s.attack = s.attack + 100;
            s.maglev = s.maglev + 40;
            s.archery = s.archery + 1453;
        } else if (choice6695 === "antidote") {
            s.playerconditions[v_a].maxage = 20;
            s.playerconditions[v_a].desc = "antidote";
        } else if (choice6695 === "spritzer special") {
            s.playerconditions[v_a].maxage = 100;
            s.playerconditions[v_a].desc = "mana supercharge";
            s.maglev = s.maglev + 5;
        } else if (choice6695 === "sajis amonium") {
            s.playerconditions[v_a].maxage = 150;
            s.maglev = s.maglev + 100;
        }
    }

    // A3.BAS line 6777
    async NewPet(v_petname = "", v_number = 0): Promise<void> {
        const s = this.state;
        let v_php = 0;
        let v_pag = 0;
        let v_pac = 0;
        let v_pdam = 0;
        let v_ppdam = 0;
        let v_peta_str = "";
        [v_php, v_pag, v_pac, v_pdam, v_ppdam, v_peta_str] = this.GetPetStats(
            v_petname,
            v_php,
            v_pag,
            v_pac,
            v_pdam,
            v_ppdam,
            v_peta_str,
        );
        s.pet[v_number].pettype = v_petname;
        s.pet[v_number].mhp = v_php;
        s.pet[v_number].hp = s.pet[v_number].mhp;
        s.pet[v_number].ag = v_pag;
        s.pet[v_number].ac = v_pac;
        s.pet[v_number].damage = v_pdam;
        s.pet[v_number].pdamage = v_ppdam;
        s.pet[v_number].att = v_peta_str;
        s.pet[v_number].level = 0;
        s.pet[v_number].flag = 0;
        s.pet[v_number].xp = 0;
        await this.NamePet(v_number);
    }

    // A3.BAS line 6796
    ObjAt(v_roomnumber = 0) {
        const s = this.state;
        let result = 0;
        let v_a = 0;
        for (v_a = 1; v_a <= upperBound(s.obj); v_a += 1) {
            if (s.obj[v_a].place == v_roomnumber) {
                result = v_a;
                return result;
            }
        }
        return result;
    }

    // A3.BAS line 6808
    async ObjSetup(): Promise<void> {
        const s = this.state;
        let v_a = 0;
        let v_brewtime = 0;
        if (Math.floor(Math.random() * 2) == 1) {
            if (this.InvOBJ("mushroom", 110) == 0 && this.InvOBJ("mushroom", 115) == 0) {
                if (Math.floor(Math.random() * 2) == 0) {
                    await this.CreateOBJ(110, "mushroom");
                } else {
                    await this.CreateOBJ(115, "mushroom");
                }
            } else if (this.InvOBJ("mushroom", 115) == 0) {
                await this.CreateOBJ(115, "mushroom");
            } else if (this.InvOBJ("mushroom", 110) == 0) {
                await this.CreateOBJ(110, "mushroom");
            }
        }
        if (this.InvOBJ("mushroom", 299) == 0) {
            await this.CreateOBJ(299, "mushroom");
        }
        if (this.InvOBJ("mushroom", 456) == 0) {
            await this.CreateOBJ(456, "mushroom");
        }
        if (this.InvOBJ("mushroom", 457) == 0) {
            await this.CreateOBJ(457, "mushroom");
        }
        if (this.InvOBJ("mushroom", 458) == 0) {
            await this.CreateOBJ(458, "mushroom");
        }
        if (this.InvOBJ("mushroom", 454) == 0) {
            await this.CreateOBJ(454, "mushroom");
        }
        if (this.InvOBJ("clover leaf", 242) == 0) {
            await this.CreateOBJ(242, "clover leaf");
        }
        if (this.InvOBJ("clover leaf", 569) == 0) {
            await this.CreateOBJ(569, "clover leaf");
        }
        if (this.InvOBJ("hazelnut", -79) < 4) {
            await this.CreateOBJ(-79, "hazelnut");
        }
        if (this.InvOBJ("hazelnut", -130) < 4) {
            await this.CreateOBJ(-130, "hazelnut");
        }
        for (v_a = 1; v_a <= upperBound(s.obj); v_a += 1) {
            if (left(s.obj[v_a].desc, 4) == "brew" && s.obj[v_a].place < -1) {
                v_brewtime = val(mid(s.obj[v_a].desc, 5)) - 1;
                if (v_brewtime == 0) {
                    s.obj[v_a].name = mid(s.obj[v_a].desc, instr(1, s.obj[v_a].desc, " ") + 1);
                    const choice6855 = s.obj[v_a].name;
                    if (choice6855 === "clear liquid") {
                        s.obj[v_a].desc = "brew1 rancid brine";
                    } else if (choice6855 === "rancid brine") {
                        s.obj[v_a].desc = "brew10 acid";
                    }
                } else {
                    s.obj[v_a].desc = concat(
                        concat("brew", String(v_brewtime)),
                        mid(s.obj[v_a].desc, instr(1, s.obj[v_a].desc, " ")),
                    );
                }
            }
        }
    }

    // A3.BAS line 6872
    OpponentSpells(): void {
        const s = this.state;
        let v_num = 0;
        let v_a = 0;
        let v_d = 0;
        let v_f_str = "";
        v_num = s.sb_max * Math.random();
        if (v_num <= s.sb_min) {
            this.ink(5);
            const choice6882 = s.sb_spell;
            if (choice6882 === "sleep") {
                this.say(concat(concat(concat(s.sb_n, " opens "), s.sb_gend3), " mouth wide..."));
                s.slumber = s.sb_maglev;
                s.b_a[s.sb_bc] = "";
            } else if (choice6882 === "scream") {
                if (s.flags[24] == 0 && s.flags[25] && s.trance < 6) {
                    this.say(concat(s.sb_n, " lets out a peircing scream.  Your blood freezes in your veins."));
                    s.hp = s.hp - Math.floor(s.sb_maglev * Math.random()) - 30;
                } else {
                    this.say(concat(s.sb_n, " emits an unpleasant screech.  You cringe faintly."));
                }
            } else if (choice6882 === "vanish") {
                this.say(concat(s.sb_n, " vanishes in a bright flash."));
                if (s.sb_n == "scrub turkey") {
                    do {
                        this.guard();
                        s.b[s.sb_bc] = 161 + Math.floor(14 * Math.random());
                    } while (-Number(s.b[s.sb_bc] == s.r));
                }
                s.slumber = -1;
            } else if (choice6882 === "powermaxout") {
                this.say(concat(s.sb_n, " casts powemaxout."));
                s.hp = s.hp - Math.floor(s.sb_maglev * Math.random()) - 50;
            } else if (choice6882 === "max heal") {
                this.say(concat(concat(concat(s.sb_n, " healed "), s.sb_gend2), "self fully."));
                s.sb_hp = s.sb_mhp;
            } else if (choice6882 === "growl") {
                this.say(concat(concat(space(2), s.sb_n), " growls fiercly, your attack fell."));
                s.bonusb = s.bonusb - Math.floor(s.sb_maglev * Math.random()) + 1;
            } else if (choice6882 === "heal") {
                this.say(concat(concat(concat(concat(space(2), s.sb_n), " heals "), s.sb_gend2), "self."));
                s.sb_hp = s.sb_hp + s.sb_maglev;
                if (s.sb_hp > s.sb_mhp) {
                    s.sb_hp = s.sb_mhp;
                }
            } else if (choice6882 === "splash") {
                this.say(
                    concat(
                        concat(concat(space(2), s.sb_n + " splashes the water with "), s.sb_gend3),
                        " tail, momentarily blinding you.",
                    ),
                );
                s.blind = 1;
            } else if (choice6882 === "flee") {
                do {
                    this.guard();
                    v_a = Math.floor(Math.random() * 4);
                    if (v_a == 0) {
                        v_d = s.no[s.r];
                        v_f_str = "north";
                    }
                    if (v_a == 1) {
                        v_d = s.ea[s.r];
                        v_f_str = "east";
                    }
                    if (v_a == 2) {
                        v_d = s.we[s.r];
                        v_f_str = "west";
                    }
                    if (v_a == 3) {
                        v_d = s.so[s.r];
                        v_f_str = "south";
                    }
                } while (-Number(v_d == 0));
                s.b[s.sb_bc] = v_d;
                this.say(concat(concat(concat(s.sb_n, " flees to the "), v_f_str), "."));
                s.slumber = -1;
            } else if (choice6882 === "hum") {
                this.say(concat(space(2), s.sb_n + " hums softly to " + s.sb_gend2 + "self."));
                s.sb_hp = s.sb_hp + s.sb_maglev;
            }
        }
        this.ink(0);
    }

    // A3.BAS line 6956
    PetAttacks(): void {
        const s = this.state;
        let v_a = 0;
        let v_dam = 0;
        let v_pdam = 0;
        let v_tdam = 0;
        if (s.flags[14] == -1) {
            return;
        }
        this.ink(9);
        for (v_a = 0; v_a <= s.maxpets - 1; v_a += 1) {
            if (s.pet[v_a].name != "") {
                this.say(
                    concat(
                        concat(concat(concat("Your ", s.pet[v_a].pettype), ", "), s.pet[v_a].name),
                        ", " + s.pet[v_a].att + " " + s.sb_n + "!",
                    ),
                );
                v_dam = Math.floor(Math.random() * s.pet[v_a].damage) - Math.floor(Math.random() * s.sb_ac);
                if (v_dam < 0) {
                    v_dam = 0;
                }
                v_pdam = Math.floor(Math.random() * s.pet[v_a].pdamage) - Math.floor(Math.random() * s.sb_acpd);
                if (v_pdam < 0) {
                    v_pdam = 0;
                }
                v_tdam = v_dam + v_pdam;
                if (v_tdam > s.sb_hp) {
                    v_tdam = s.sb_hp;
                }
                if (s.pet[v_a].pettype == "wolf" && (s.sb_n == "jespridge head" || s.sb_n == "jespridge tail")) {
                    v_tdam = v_tdam + Math.floor(Math.random() * 50) + 20;
                }
                if (s.pet[v_a].pettype == "trained cobra" && s.sb_n == "snarling wolf") {
                    v_tdam = v_tdam + Math.floor(Math.random() * 20) + 5;
                }
                if (
                    (s.pet[v_a].pettype == "hunting dog" || s.pet[v_a].pettype == "rat terrier") &&
                    s.sb_n == "cloaked vagabond"
                ) {
                    v_tdam = v_tdam * 3;
                }
                s.sb_exp = s.sb_exp + v_tdam;
                s.sb_hp = s.sb_hp - v_tdam;
                if (s.pet[v_a].xp > -1) {
                    s.pet[v_a].xp = s.pet[v_a].xp + 1;
                }
                if (s.pet[v_a].xp >= s.pet[v_a].level * 20 + 30) {
                    s.pet[v_a].flag = s.pet[v_a].flag + 1;
                    s.pet[v_a].level = s.pet[v_a].level + 1;
                    s.pet[v_a].xp = -1;
                }
            }
        }
        this.ink(0);
    }

    // A3.BAS line 6986
    async Pets(): Promise<void> {
        const s = this.state;
        let v_linestotal = 0;
        let v_a = 0;
        this.ink(2);
        this.say("Information about ", 1);
        this.ink(4);
        this.say(concat(s.name, "'s"), 1);
        this.ink(2);
        this.say(" pets...");
        v_linestotal = 1;
        for (v_a = 0; v_a <= s.maxpets - 1; v_a += 1) {
            if (s.pet[v_a].name != "") {
                if (v_linestotal >= 25 - 7) {
                    this.ink(1);
                    this.say("More, press a key...");
                    await this.GetKey();
                    this.say();
                    v_linestotal = 0;
                }
                this.ink(0);
                this.say(
                    concat(concat(concat(s.pet[v_a].name, ", Level "), String(s.pet[v_a].level) + 1), " "),
                    1,
                );
                this.ink(4);
                this.say(s.pet[v_a].pettype);
                this.ink(0);
                this.say(concat(space(3), "HP:"), 1);
                this.ink(14);
                this.say(concat(concat(round(s.pet[v_a].hp), "/"), round(s.pet[v_a].mhp)));
                this.ink(0);
                this.say(concat(space(3), "Damage:"), 1);
                this.ink(14);
                this.say(round(s.pet[v_a].damage));
                this.ink(0);
                this.say(concat(space(3), "Piercing Damage:"), 1);
                this.ink(14);
                this.say(round(s.pet[v_a].pdamage));
                this.ink(0);
                this.say(concat(space(3), "Armour:"), 1);
                this.ink(14);
                this.say(round(s.pet[v_a].ac));
                this.ink(0);
                this.say(concat(space(3), "Agility:"), 1);
                this.ink(14);
                this.say(round(s.pet[v_a].ag));
                if (s.pet[v_a].flag > 0) {
                    this.ink(14);
                    this.say("+level ", 1);
                    if (s.pet[v_a].flag > 1) {
                        this.say(concat(concat("(", String(s.pet[v_a].flag)), ")"));
                    } else {
                        this.say();
                    }
                    v_linestotal = v_linestotal + 1;
                }
                v_linestotal = v_linestotal + 6;
            }
        }
    }

    // A3.BAS line 7016
    Plural(v_noun = "") {
        const s = this.state;
        let result = "";
        let v_pnoun = "";
        let v_snoun = "";
        let v_l1 = "";
        let v_l2 = "";
        let v_ofpo = 0;
        v_ofpo = instr(v_noun, " of ");
        if (v_ofpo == 0) {
            v_ofpo = instr(v_noun, " at ");
        }
        if (v_ofpo == 0) {
            v_ofpo = instr(v_noun, " in ");
        }
        if (v_ofpo == 0) {
            v_ofpo = instr(v_noun, "-of-");
        }
        if (v_ofpo == 0) {
            v_ofpo = instr(v_noun, "-in-");
        }
        if (v_ofpo == 0) {
            v_ofpo = instr(v_noun, "-at-");
        }
        if (v_ofpo > 0) {
            v_pnoun = right(v_noun, len(v_noun) - v_ofpo + 1);
            v_noun = left(v_noun, v_ofpo - 1);
        }
        v_l1 = right(v_noun, 1);
        v_l2 = right(v_noun, 2);
        v_snoun = left(v_noun, instr(1, v_noun, " "));
        v_noun = right(v_noun, len(v_noun) - instr(1, v_noun, " "));
        const choice7040 = v_noun;
        if (choice7040 === "mouse") {
            v_noun = "mice";
        } else if (choice7040 === "man") {
            v_noun = "men";
        } else if (choice7040 === "woman") {
            v_noun = "women";
        } else if (choice7040 === "child") {
            v_noun = "children";
        } else if (choice7040 === "person") {
            v_noun = "people";
        } else if (choice7040 === "stylus") {
            v_noun = "styli";
        } else if (choice7040 === "sheep") {
            v_noun = "sheep";
        } else if (choice7040 === "goose") {
            v_noun = "geese";
        } else if (choice7040 === "barley mead") {
            v_noun = "bottles of barley mead";
        } else if (choice7040 === "glammer dust") {
            v_noun = v_noun;
        } else {
            if (v_l1 == "x" || v_l1 == "s" || v_l2 == "ch" || v_l2 == "sh") {
                v_noun = v_noun + "e";
            } else if (v_l1 == "f" && v_l2 != "ff") {
                v_noun = left(v_noun, len(v_noun) - 1) + "ve";
            } else if (v_l1 == "y" && v_l2 != "ey" && v_l2 != "ay" && v_l2 != "oy" && v_l2 != "iy") {
                v_noun = left(v_noun, len(v_noun) - 1) + "ie";
            }
            v_noun = v_noun + "s";
        }
        v_noun = concat(concat(v_snoun, v_noun), v_pnoun);
        result = v_noun;
        return result;
    }

    // A3.BAS line 7080
    PriceCheck(v_objname = "", v_number = 0) {
        const s = this.state;
        let result = 0;
        let v_pgp = 0;
        const choice7081 = lower(v_objname);
        if (choice7081 === "dagger") {
            v_pgp = 9;
        } else if (choice7081 === "shortsword") {
            v_pgp = 16;
        } else if (choice7081 === "broadsword") {
            v_pgp = 45;
        } else if (choice7081 === "longsword") {
            v_pgp = 120;
        } else if (choice7081 === "claymoore") {
            v_pgp = 900;
        } else if (choice7081 === "silver sword") {
            v_pgp = 1200;
        } else if (choice7081 === "gleaming sword") {
            v_pgp = 1350;
        } else if (choice7081 === "death scythe") {
            v_pgp = 0;
        } else if (choice7081 === "scimitar") {
            v_pgp = 16;
        } else if (choice7081 === "rapier") {
            v_pgp = 24;
        } else if (choice7081 === "spear") {
            v_pgp = 120;
        } else if (choice7081 === "trident") {
            v_pgp = 500;
        } else if (choice7081 === "shovel") {
            v_pgp = 20;
        } else if (choice7081 === "rake") {
            v_pgp = 20;
        } else if (choice7081 === "magic ring") {
            v_pgp = 900;
        } else if (choice7081 === "ring of strength") {
            v_pgp = 600;
        } else if (choice7081 === "ring of life") {
            v_pgp = 800;
        } else if (choice7081 === "ring of power") {
            v_pgp = 700;
        } else if (choice7081 === "gold watch") {
            v_pgp = 60;
        } else if (choice7081 === "monogrammed pen") {
            v_pgp = 100;
        } else if (choice7081 === "gold blob") {
            v_pgp = 50;
        } else if (choice7081 === "ochre stone") {
            v_pgp = 110;
        } else if (choice7081 === "citrus jewel") {
            v_pgp = 1000;
        } else if (choice7081 === "jespridge horn") {
            v_pgp = 100;
        } else if (choice7081 === "jespridge feather") {
            v_pgp = 30;
        } else if (choice7081 === "wolf fang") {
            v_pgp = 20;
        } else if (choice7081 === "boar tusk") {
            v_pgp = 45;
        } else if (choice7081 === "ivory staff") {
            v_pgp = 950;
        } else if (choice7081 === "wand") {
            v_pgp = 105;
        } else if (choice7081 === "club") {
            v_pgp = 4;
        } else if (choice7081 === "dwarven staff") {
            v_pgp = 30;
        } else if (choice7081 === "spiked club") {
            v_pgp = 12;
        } else if (choice7081 === "mace") {
            v_pgp = 60;
        } else if (choice7081 === "spell book") {
            v_pgp = 50;
        } else if (choice7081 === "soul") {
            v_pgp = 10000;
        } else if (choice7081 === "short bow") {
            v_pgp = 35;
        } else if (choice7081 === "hand crossbow") {
            v_pgp = 84;
        } else if (choice7081 === "long bow") {
            v_pgp = 210;
        } else if (choice7081 === "crossbow") {
            v_pgp = 455;
        } else if (choice7081 === "heavy crossbow") {
            v_pgp = 890;
        } else if (choice7081 === "composite bow") {
            v_pgp = 2000;
        } else if (choice7081 === "potions of clout") {
            v_pgp = 8000;
        } else if (choice7081 === "how to kill things") {
            v_pgp = 50;
        } else if (choice7081 === "adilon's colorful history") {
            v_pgp = 50;
        } else if (choice7081 === "ferret") {
            v_pgp = round(11 + 2.2 * ((s.pet[v_number].level + 1) ** 1.5 - s.pet[v_number].flag));
        } else if (choice7081 === "owl") {
            v_pgp = round(100 + 20 * ((s.pet[v_number].level + 1) ** 1.5 - s.pet[v_number].flag));
        } else if (choice7081 === "yapping dog") {
            v_pgp = round(5 + ((s.pet[v_number].level + 1) ** 1.5 - s.pet[v_number].flag));
        } else if (choice7081 === "rat terrier") {
            v_pgp = round(8 + 1.6 * ((s.pet[v_number].level + 1) ** 1.5 - s.pet[v_number].flag));
        } else if (choice7081 === "hunting dog") {
            v_pgp = round(100 + 20 * ((s.pet[v_number].level + 1) ** 1.5 - s.pet[v_number].flag));
        } else if (choice7081 === "wolf") {
            v_pgp = round(225 + 45 * ((s.pet[v_number].level + 1) ** 1.5 - s.pet[v_number].flag));
        } else if (choice7081 === "cobra") {
            v_pgp = round(10 + 2 * ((s.pet[v_number].level + 1) ** 1.5 - s.pet[v_number].flag));
        } else if (choice7081 === "dust viper") {
            v_pgp = round(12 + 2.4 * ((s.pet[v_number].level + 1) ** 1.5 - s.pet[v_number].flag));
        } else if (choice7081 === "trained cobra") {
            v_pgp = round(49 + 9.8 * ((s.pet[v_number].level + 1) ** 1.5 - s.pet[v_number].flag));
        } else if (choice7081 === "pigeon") {
            v_pgp = round(7 + 1.4 * ((s.pet[v_number].level + 1) ** 1.5 - s.pet[v_number].flag));
        } else if (choice7081 === "falcon") {
            v_pgp = round(120 + 24 * ((s.pet[v_number].level + 1) ** 1.5 - s.pet[v_number].flag));
        } else if (choice7081 === "harpy eagle") {
            v_pgp = round(300 + 60 * ((s.pet[v_number].level + 1) ** 1.5 - s.pet[v_number].flag));
        } else if (choice7081 === "griffon") {
            v_pgp = round(400 + 80 * ((s.pet[v_number].level + 1) ** 1.5 - s.pet[v_number].flag));
        } else if (choice7081 === "dune dog") {
            v_pgp = round(250 + 50 * s.pet[v_number].level ** 1.5);
        } else if (choice7081 === "cougar") {
            v_pgp = round(300 + 60 * s.pet[v_number].level ** 1.5);
        } else if (choice7081 === "marmot") {
            v_pgp = round(20 + 4 * ((s.pet[v_number].level + 1) ** 1.5 - s.pet[v_number].flag));
        } else if (choice7081 === "full plate") {
            v_pgp = 2500;
        } else if (choice7081 === "light plate") {
            v_pgp = 1000;
        } else if (choice7081 === "chain mail") {
            v_pgp = 250;
        } else if (choice7081 === "studded leather") {
            v_pgp = 75;
        } else if (choice7081 === "leather armor") {
            v_pgp = 22;
        } else {
            v_pgp = 0;
        }
        result = v_pgp;
        return result;
    }

    // A3.BAS line 7230
    async RunPlayerConditions(): Promise<void> {
        const s = this.state;
        let v_mushrooms = 0;
        let v_drinks = 0;
        let v_a = 0;
        s.depgain = 0;
        s.flags[24] = 0;
        s.flags[25] = 0;
        for (v_a = 0; v_a <= upperBound(s.playerconditions); v_a += 1) {
            if (s.playerconditions[v_a].maxage != 0) {
                const choice7238 = s.playerconditions[v_a].name;
                if (choice7238 === "healing potion") {
                    s.hp = s.hp + s.mhp / 20;
                    if (s.hp > s.mhp) {
                        s.hp = s.mhp;
                    }
                } else if (choice7238 === "mana draught") {
                    s.mp = s.mp + s.mmp / 20;
                    if (s.mp > s.mmp) {
                        s.mp = s.mmp;
                    }
                } else if (choice7238 === "mushroom") {
                    v_mushrooms = v_mushrooms + 1;
                    if (s.playerconditions[v_a].age < 25 + Math.random() * 5) {
                        s.hilev = s.hilev + 1;
                    }
                    if (v_mushrooms == 1) {
                        s.hilev = s.hilev + 1;
                    }
                } else if (choice7238 === "flask of wine" || choice7238 === "barley mead") {
                    if (s.playerconditions[v_a].age < 5) {
                        s.mp = s.mp + s.mmp / 5;
                        if (s.mp > s.mmp) {
                            s.mp = s.mmp;
                        }
                    } else if (s.playerconditions[v_a].maxage - s.playerconditions[v_a].maxage < 5) {
                        s.mp = s.mp - s.mmp / 10;
                        if (s.mp < 0) {
                            s.mp = 0;
                        }
                    }
                    v_drinks = v_drinks + 1;
                    if (s.playerconditions[v_a].age < 25 + Math.random() * 5) {
                        s.deplev = s.deplev + 1;
                    }
                    if (v_drinks == 1) {
                        s.deplev = s.deplev + 1;
                    }
                } else if (choice7238 === "draught of clarity") {
                    this.ink(14);
                    this.say(
                        concat(
                            "Draught of Clarity: ",
                            s.playerconditions[v_a].maxage - s.playerconditions[v_a].age,
                        ),
                    );
                    s.flags[24] = -1;
                    if (s.hilev < 20) {
                        s.hilev = 20;
                    }
                    if (s.trancebonus < 0.5) {
                        s.trancebonus = 0.5;
                    }
                } else if (choice7238 === "draught of truth") {
                    this.ink(14);
                    this.say(
                        concat("Draught of Truth: ", s.playerconditions[v_a].maxage - s.playerconditions[v_a].age),
                    );
                    s.flags[25] = -1;
                    s.hilev = 100;
                    await this.Visions();
                    s.hilev = 0;
                    if (s.trancebonus < 2) {
                        s.trancebonus = 2;
                    }
                    if (s.flags[13] == -1) {
                        s.playerconditions[v_a].maxage = 0;
                        await this.NewPlayerCondition("draught of insanity");
                    }
                } else if (choice7238 === "draught of the wolf") {
                    this.ink(14);
                    this.say(
                        concat(
                            "Draught of the Wolf: ",
                            s.playerconditions[v_a].maxage - s.playerconditions[v_a].age,
                        ),
                    );
                } else if (choice7238 === "draught of the boar") {
                    this.ink(0);
                    this.say(
                        concat(
                            "Draught of the Boar: ",
                            s.playerconditions[v_a].maxage - s.playerconditions[v_a].age,
                        ),
                    );
                    s.mp = 0;
                } else if (choice7238 === "draught of the turkey") {
                    this.ink(10);
                    this.say(
                        concat(
                            "Draught of the Turkey: ",
                            s.playerconditions[v_a].maxage - s.playerconditions[v_a].age,
                        ),
                    );
                } else if (choice7238 === "draught of the monster") {
                    this.ink(4);
                    this.say(
                        concat(
                            "Draught of the Monster: ",
                            s.playerconditions[v_a].maxage - s.playerconditions[v_a].age,
                        ),
                    );
                } else if (choice7238 === "antidote") {
                    s.psn = s.psn - (s.playerconditions[v_a].maxage - s.playerconditions[v_a].age) * 3;
                    if (s.psn < 0) {
                        s.psn = 0;
                    }
                } else if (choice7238 === "spritzer special") {
                    if (s.playerconditions[v_a].age % 5 == 0) {
                        s.mmp = s.mmp + 5;
                    }
                    s.mp = s.mp + s.mmp / 20;
                    if (s.mp > s.mmp) {
                        s.mp = s.mmp;
                    }
                } else if (choice7238 === "sajis amonium") {
                    if (s.playerconditions[v_a].age % 10 == 0 && s.playerconditions[v_a].age < 100) {
                        s.maglev = s.maglev + 10;
                    }
                } else if (choice7238 === "draught of insanity") {
                    this.ink(Math.floor(Math.random() * 16), Math.floor(Math.random() * 16));
                    this.say("Draught of Insanity: 1.#inf");
                    s.flags[25] = -1;
                    s.flags[13] = -1;
                    s.hilev = 120;
                    s.higain = 0;
                    s.deplev = s.msp / 2 + 49;
                    s.playerconditions[v_a].age = 0;
                }
                s.playerconditions[v_a].age = s.playerconditions[v_a].age + 1;
                if (s.playerconditions[v_a].age > s.playerconditions[v_a].maxage) {
                    s.playerconditions[v_a].maxage = 0;
                    const choice7319 = s.playerconditions[v_a].name;
                    if (choice7319 === "draught of the wolf") {
                        s.mhp = s.mhp - 100;
                        s.msp = s.msp - 50;
                        s.coor = s.coor - 5;
                        s.agility = s.agility - 3;
                        s.attack = s.attack - 20;
                    } else if (choice7319 === "draught of the boar") {
                        s.mhp = s.mhp - 200;
                        s.msp = s.msp - 200;
                        s.coor = s.coor - 4;
                        s.agility = s.agility + 1;
                        s.attack = s.attack - 30;
                        s.mp = s.mmp;
                    } else if (choice7319 === "draught of the turkey") {
                        s.maglev = s.maglev - 10;
                        s.transport = s.transport - 5;
                        s.hp = s.hp + 20;
                        s.sp = s.sp + 20;
                        s.mp = s.mp - 50;
                    } else if (choice7319 === "draught of the monster") {
                        s.mhp = s.mhp - 500;
                        s.msp = s.msp - 500;
                        s.mmp = s.mmp - 100;
                        s.coor = s.coor - 9;
                        s.agility = s.agility - 1;
                        s.attack = s.attack - 98;
                        s.maglev = s.maglev - 40;
                        s.archery = s.archery - 1420;
                    } else if (choice7319 === "spritzer special") {
                        s.mmp = s.mmp - 95;
                        s.maglev = s.maglev - 5;
                    } else if (choice7319 === "sajis amonium") {
                        s.maglev = s.maglev - 100;
                    }
                }
            }
        }
    }

    // A3.BAS line 7464
    async Sell(): Promise<void> {
        const s = this.state;
        let v_typeofsell = "";
        let v_a = 0;
        let v_pgp = 0;
        let v_yn_str = "";
        let v_z = 0;
        let v_obs = 0;
        let v_ngp = 0;
        let v_npet = 0;
        const choice7467 = s.r;
        if (choice7467 === 125) {
            v_typeofsell = "object";
            if (this.InvOBJ(s.n) == 0) {
                for (v_a = 1; v_a <= upperBound(s.obj); v_a += 1) {
                    if (this.Plural(s.obj[v_a].name) == s.n) {
                        s.n = s.obj[v_a].name;
                    }
                }
                if (this.InvOBJ(s.n) == 0) {
                    this.say("You don't have that.");
                    return;
                }
            }
            if (s.n == "mushroom") {
                v_pgp = 25;
            } else if (s.n == "spritzer hair") {
                v_pgp = 15;
            } else if (s.n == "wishbone") {
                this.say("Sure... I'll give you 30 gp.");
                v_pgp = 30;
            } else if (s.n == "glammer dust") {
                this.say("Let's say 75 gp, shall we?");
                v_pgp = 75;
            } else {
                this.say("Not interested.  Take it to the pawn shop or something.");
                return;
            }
        } else if (choice7467 === 26) {
            v_typeofsell = "object";
            if (this.InvOBJ(s.n) == 0 && s.n != "soul") {
                for (v_a = 1; v_a <= upperBound(s.obj); v_a += 1) {
                    if (this.Plural(s.obj[v_a].name) == s.n) {
                        s.n = s.obj[v_a].name;
                    }
                }
                if (this.InvOBJ(s.n) == 0) {
                    this.say("You don't have that.");
                    return;
                }
            }
            const choice7513 = s.n;
            if (choice7513 === "Glory Blade") {
                this.say("don't look too valuable to me... I'll give you 10gp for it.");
                v_pgp = 10;
            } else if (choice7513 === "death scythe") {
                await this.Pause(1);
                this.say("Holy %$*!... Take that thing out of here!");
                this.say(" -- Higgins refuses to associate with that horrific object.");
                return;
            } else if (choice7513 === "soul") {
                if (s.soulless == -1) {
                    this.say("You don't have one anymore.");
                    return;
                }
                this.say("Are you sure you want to pawn your immortal soul?");
                v_yn_str = await this.GetYN();
                if (v_yn_str == "y") {
                    this.say("Pawned 1 soul for 10000gp.");
                    s.soulless = -1;
                    s.gp = s.gp + 10000;
                    return;
                }
            } else {
                v_pgp = this.PriceCheck(s.n);
                if (v_pgp == 0) {
                    this.say("Hmm... nice piece of equipment there.");
                    this.say("Sorry, can't give ya money for it, I'll take it though.");
                } else {
                    this.say(concat("Selling price: ", v_pgp));
                }
            }
        } else if (choice7467 === 122) {
            v_typeofsell = "pet";
            v_pgp = this.PriceCheck(s.n);
        } else if (choice7467 === 29) {
            v_typeofsell = "armor";
            v_pgp = this.PriceCheck(s.n);
        }
        const choice7551 = v_typeofsell;
        if (choice7551 === "object") {
            this.say("How many?");
            v_z = val(await this.ask(""));
            v_z = val(v_z);
            for (v_a = 1; v_a <= upperBound(s.obj); v_a += 1) {
                if (s.obj[v_a].name == s.n && s.obj[v_a].place == -1 && s.obj[v_a].desc != "conjured") {
                    if (v_obs == v_z) {
                        break;
                    }
                    v_obs = v_obs + 1;
                }
            }
            for (v_a = 1; v_a <= v_obs; v_a += 1) {
                this.DelOBJ(s.n);
                s.gp = s.gp + v_pgp;
                v_ngp = v_ngp + v_pgp;
            }
            if (v_obs == 0 && v_z > 0) {
                this.ink(5);
                this.say(concat(concat("Conjured ", s.n), " disappears as you attempt to sell it."));
            }
        } else if (choice7551 === "pet") {
            v_npet = -1;
            for (v_a = 0; v_a <= s.maxpets - 1; v_a += 1) {
                if (lower(s.pet[v_a].name) == lower(s.n)) {
                    v_npet = v_a;
                    s.n = s.pet[v_a].name;
                }
            }
            if (v_npet == -1) {
                for (v_a = 0; v_a <= s.maxpets - 1; v_a += 1) {
                    if (s.pet[v_a].pettype == s.n && s.pet[v_a].name != "") {
                        v_npet = v_a;
                    }
                }
            }
            if (v_npet == -1) {
                this.say("You don't have that.");
                return;
            }
            v_pgp = this.PriceCheck(s.pet[v_npet].pettype, v_npet);
            this.say(
                concat(
                    concat(
                        concat(
                            concat(concat(concat("Sell ", s.pet[v_npet].name), ", "), s.pet[v_npet].pettype),
                            ", for ",
                        ),
                        String(v_pgp),
                    ),
                    " gp? (y/n)",
                ),
            );
            v_yn_str = await this.GetYN();
            if (v_yn_str == "n") {
                return;
            }
            s.gp = s.gp + v_pgp;
            s.pet[v_npet].name = "";
        } else if (choice7551 === "armor") {
            if (s.acn != s.n) {
                this.say("You don't have that.");
                return;
            }
            this.say(concat(concat(concat(concat("Sell ", s.n), " for "), String(v_pgp)), " gp? (y/n)"));
            v_yn_str = await this.GetYN();
            if (v_yn_str == "n") {
                return;
            }
            s.acn = "none";
            this.Armor();
            s.gp = s.gp + v_pgp;
        }
        if (this.InvOBJ(s.wn) == 0) {
            s.wn = "fist";
            this.Weapon(0);
        }
        if (this.InvOBJ(s.w2n) == 0 || (this.InvOBJ(s.w2n) == 1 && s.w2n == s.wn)) {
            s.w2n = "fist";
            this.Weapon(1);
        }
        const choice7623 = s.r;
        if (choice7623 === 125) {
            this.say("Thanks, nice doing business with you.");
            if (v_obs == 1) {
                this.say("Sold 1 " + s.n + " for " + String(v_ngp) + "gp.");
            } else {
                this.say("Sold " + String(v_obs) + " " + this.Plural(s.n) + " for " + String(v_ngp) + "gp.");
            }
        } else if (choice7623 === 26) {
            if (v_obs > 0) {
                this.say("Thanks here's your money - heeehaahahahoo@@@!");
            }
            if (v_obs == 1) {
                this.say("Pawned 1 " + s.n + " for " + String(v_ngp) + "gp.");
            } else {
                this.say("Pawned " + String(v_obs) + " " + this.Plural(s.n) + " for " + String(v_ngp) + "gp.");
            }
        } else if (choice7623 === 122) {
            this.say("Thank you, come again.");
            this.say(concat(concat("Sold ", s.n), "."));
        } else if (choice7623 === 29) {
            this.say("Thank you.  Have a nice day.");
            this.say(concat(concat("Sold ", s.n), "."));
        }
    }

    // A3.BAS line 7652
    async Setup(): Promise<void> {
        const s = this.state;
        let v_x = 0;
        let v_ikey_str = "";
        let v_yn_str = "";
        let v_a = 0;
        this.say("Type a name for yourself:", 1);
        do {
            s.name = await this.ask("");
            if (s.name && s.name.length <= 24) break;
            this.say("Enter a name of 1 to 24 characters.");
        } while (true);
        this.clear();
        this.position(10, 1);
        this.ink(7, 0);
        this.position(9, 28);
        this.say("     Choose One          ", 1);
        this.ink(0, 7);
        this.say();
        this.ink(7, 0);
        this.position(10, 28);
        this.say("=========================", 1);
        this.ink(0, 7);
        this.say();
        v_x = 1;
        do {
            this.guard();
            if (v_x == 0) {
                this.ink(0, 4);
            } else {
                this.ink(7, 0);
            }
            this.position(11, 28);
            this.say(" Thief                   ", 1);
            this.ink(0, 7);
            this.say();
            if (v_x == 1) {
                this.ink(0, 4);
            } else {
                this.ink(7, 0);
            }
            this.position(12, 28);
            this.say(" Fighter                 ", 1);
            this.ink(0, 7);
            this.say();
            if (v_x == 2) {
                this.ink(0, 4);
            } else {
                this.ink(7, 0);
            }
            this.position(13, 28);
            this.say(" Spellcaster             ", 1);
            this.ink(0, 7);
            this.say();
            if (v_x == 3) {
                this.ink(0, 4);
            } else {
                this.ink(7, 0);
            }
            this.position(14, 28);
            this.say(" Cleric                  ", 1);
            this.ink(0, 7);
            this.say();
            do {
                this.guard();
                v_ikey_str = await this.GetKey();
            } while (!-Number(v_ikey_str != ""));
            const choice7680 = v_ikey_str;
            if (choice7680 === String.fromCharCode(0) + "P") {
                v_x = (v_x + 1) % 4;
            } else if (choice7680 === String.fromCharCode(0) + "H") {
                v_x = v_x - 1;
                if (v_x < 0) {
                    v_x = 3;
                }
            }
        } while (!(-Number(v_ikey_str == " ") || -Number(v_ikey_str == String.fromCharCode(13))));
        const choice7692 = v_x;
        if (choice7692 === 0) {
            s.class = "thief";
            s.mhp = 35;
            s.hp = s.mhp;
            s.msp = 50;
            s.sp = s.msp;
            s.mmp = 20;
            s.mp = s.mmp;
            s.attack = 9;
            s.agility = 4;
            s.coor = 4;
            s.offhand = 0.8;
            s.healed = 4;
            s.maglev = 1;
            s.archery = 24;
            s.maxpets = 4;
            s.gp = 45;
        } else if (choice7692 === 1) {
            s.class = "fighter";
            s.mhp = 50;
            s.hp = s.mhp;
            s.msp = 40;
            s.sp = s.msp;
            s.mmp = 5;
            s.mp = s.mmp;
            s.attack = 10;
            s.agility = 2;
            s.coor = 3;
            s.offhand = 0.6;
            s.healed = 3;
            s.maglev = 0;
            s.archery = 10;
            s.maxpets = 3;
            s.gp = 30;
        } else if (choice7692 === 2) {
            s.class = "spellcaster";
            s.mhp = 30;
            s.hp = s.mhp;
            s.msp = 30;
            s.sp = s.msp;
            s.mmp = 50;
            s.mp = s.mmp;
            s.attack = 6;
            s.agility = 2;
            s.coor = 2;
            s.offhand = 0.4;
            s.healed = 4;
            s.maglev = 5;
            s.archery = 6;
            s.bolt = 2;
            s.newbie = 4;
            s.maxpets = 4;
            s.gp = 20;
        } else if (choice7692 === 3) {
            s.class = "cleric";
            s.mhp = 35;
            s.hp = s.mhp;
            s.msp = 35;
            s.sp = s.msp;
            s.mmp = 40;
            s.mp = s.mmp;
            s.attack = 8;
            s.agility = 3;
            s.coor = 3;
            s.offhand = 0.65;
            s.healed = 5;
            s.maglev = 2;
            s.archery = 22;
            s.newbie = 3;
            s.maxpets = 5;
            s.gp = 30;
        }
        this.say("You have chosen " + s.class + " class.");
        this.say(concat("Archery:", s.archery));
        this.say(concat("Coordination:", s.coor));
        this.say(concat("Agility:", s.agility));
        this.say(concat("Attack:", s.attack));
        this.say(concat("Max HP:", s.mhp));
        this.say(concat("Max SP:", s.msp));
        this.say(concat("Max MP:", s.mmp));
        this.say(concat("Healing:", s.healed));
        this.say(concat(concat("OffHand:", vbStr(Math.floor(s.offhand * 100))), "%"));
        this.say(concat("Magic Level:", s.maglev));
        if (s.newbie > 0) {
            this.say(concat("Newbie skill: ", this.SkillStr(s.newbie)));
        }
        if (s.bolt > 0) {
            this.say(concat("Bolt skill: ", this.SkillStr(s.bolt)));
        }
        await this.GetKey();
        this.clear();
        await this.CreateOBJ(-1, "club");
        await this.CreateOBJ(-1, "chicken leg");
        await this.CreateOBJ(-1, "corn ear");
        if (s.class == "thief") {
            await this.CreateOBJ(-1, "short bow");
            s.arrows = 25;
        }
        if (s.class == "cleric") {
            await this.CreateOBJ(-1, "healing potion");
        }
        if (s.class == "fighter") {
            await this.CreateOBJ(-1, "shortsword");
        }
        if (s.class == "spellcaster") {
            await this.CreateOBJ(-1, "mana draught");
        }
        if (s.class == "spellcaster") {
            await this.NewPet("owl", 0);
        } else if (s.class == "thief") {
            await this.NewPet("ferret", 0);
        }
        await this.CreateOBJ(162, "magic ring");
        await this.CreateOBJ(162, "bag of gold", 1200);
        await this.CreateOBJ(84, "club");
        await this.CreateOBJ(84, "club");
        await this.CreateOBJ(84, "club");
        await this.CreateOBJ(74, "bag of gold", 1458);
        await this.CreateOBJ(-45, "pile of gold", 1200);
        await this.CreateOBJ(120, "shovel");
        await this.CreateOBJ(120, "rake");
        await this.CreateOBJ(120, "brass key");
        await this.CreateOBJ(-43, "bag of gold", 500);
        await this.CreateOBJ(-43, "longsword");
        await this.CreateOBJ(337, "pile of gold", 1563);
        await this.CreateOBJ(-133, "mushroom");
        await this.CreateOBJ(-133, "spritzer hair");
        await this.CreateOBJ(-133, "flask of wine");
        await this.CreateOBJ(-133, "acid");
        await this.CreateOBJ(133, "bag of gold", 645);
        await this.CreateOBJ(265, "bag of gold", 68);
        await this.CreateOBJ(-273, "History of Benconovic");
        await this.CreateOBJ(-273, "The Little Bug");
        await this.CreateOBJ(-273, "How to Smelt Iron");
        await this.CreateOBJ(-273, "The Unicorn of Hobbsville");
        await this.CreateOBJ(-273, "Obscure Potions");
        await this.CreateOBJ(-273, "The Five Cavaliers");
        await this.CreateOBJ(-273, "The Watertower");
        await this.CreateOBJ(314, "bag of gold", 352);
        await this.CreateOBJ(-214, "bag of gold", 1026);
        await this.CreateOBJ(339, "salt pork");
        await this.CreateOBJ(339, "bag of apples", 10);
        await this.CreateOBJ(86, "gold coin", 10);
        await this.CreateOBJ(86, "gold coin", 10);
        await this.CreateOBJ(87, "apple");
        await this.CreateOBJ(-485, "How to Kill Things");
        await this.CreateOBJ(-485, "Adilon's Colorful History");
        await this.CreateOBJ(-485, "Potions of Clout");
        s.r = 13;
        this.say("During-game assistant (recommended)? y/n");
        v_yn_str = await this.GetYN();
        if (v_yn_str == "y") {
            s.ass = 1;
        }
        this.say('Type "assistant off" or "assistant on" to toggle assistant during game.');
        s.b[10] = 9;
        s.b_n[10] = "dog";
        s.b[19] = 33;
        s.b_n[19] = "Governor Foot";
        s.b[20] = 17;
        s.b_n[20] = "peasant elder";
        s.b[21] = 163;
        s.b_n[21] = "Jonas";
        s.b[22] = 351;
        s.b_n[22] = "Mariel";
        s.b[24] = 119;
        s.b_n[24] = "spindle giant";
        s.b_a[24] = "evil";
        s.b[74] = 313;
        s.b_n[74] = "river demon";
        s.b_a[74] = "evil";
        s.b[75] = 337;
        s.b_n[75] = "serpent";
        s.b_a[75] = "evil";
        s.b[100] = 4;
        s.b_n[100] = "feral dog";
        s.b_a[100] = "evil";
        s.b[113] = 142;
        s.b_n[113] = "decapod";
        s.b_a[113] = "evil";
        s.b[114] = 146;
        s.b_n[114] = "beatific monster";
        s.b_a[114] = "evil";
        for (v_a = 115; v_a <= 118; v_a += 1) {
            s.b[v_a] = 188 + Math.floor(Math.random() * 7);
            s.b_n[v_a] = "barley moa";
            s.b_a[v_a] = "evil/wander";
        }
        s.b[119] = 195;
        s.b_n[119] = "Farmer Man";
        s.b[120] = 195;
        s.b_n[120] = "Farm Wife";
        s.b[121] = 143;
        s.b_n[121] = "wise man";
        s.b[123] = 310;
        s.b_n[123] = "crocodile";
        s.b_a[123] = "evil";
        s.b[125] = 125;
        s.b_n[125] = "potions dealer";
        s.b_a[125] = "";
        s.b[145] = 459;
        s.b_n[145] = "old sage";
        s.b_a[145] = "calm";
    }

    // A3.BAS line 7914
    async Shoot(): Promise<void> {
        const s = this.state;
        let v_a = 0;
        let v_hitted = 0;
        let v_does_str = "";
        let v_damp = 0;
        let v_dam = 0;
        let v_pdam = 0;
        let v_tdam = 0;
        s.bowready = 0;
        s.owow = 0;
        if (s.arrows == 0) {
            this.say("You are out of arrows.");
            return;
        }
        s.arrows = s.arrows - 1;
        for (v_a = 1; v_a <= 50; v_a += 1) {
            if (Math.random() * s.archery < v_a) {
                if (Math.random() * (s.archery + 1) <= Math.random() * (s.sb_ag + 1)) {
                    break;
                }
            }
            v_hitted = v_hitted + 1;
        }
        s.archery = s.archery + 0.04;
        if (s.class == "thief" || s.class == "cleric") {
            s.archery = s.archery + 0.01;
        }
        if (v_hitted == 0) {
            this.say("Your shot misses " + s.sb_gend2 + ".");
            return;
        }
        if (v_hitted >= 1) {
            v_does_str = " grazes " + s.sb_gend2 + ".";
            v_damp = 0.1;
        }
        if (v_hitted >= 4) {
            v_does_str = " scrapes " + s.sb_gend2 + ".";
            v_damp = 0.2;
        }
        if (v_hitted >= 10) {
            v_does_str = " is a decent one, and " + lower(s.sb_gend) + " winces.";
            v_damp = 0.6;
        }
        if (v_hitted >= 35) {
            v_does_str = " is almost perfect, as it strikes with a hiss.";
            v_damp = 1;
        }
        if (v_hitted >= 50) {
            v_does_str = " is perfectly sighted and imbeds its deadly shaft in " + s.sb_n + ".";
            v_damp = 1.5;
        }
        v_dam = s.bd - (Math.random() * s.sb_ac + Math.random() * s.sb_ac) / 2;
        if (v_dam < 0) {
            v_dam = 0;
        }
        v_pdam = s.bpd;
        if (s.bn == "composite bow") {
            v_pdam = v_pdam + s.sp / 6;
        }
        v_pdam = v_pdam - (Math.random() * s.sb_acpd + Math.random() * s.sb_acpd) / 2;
        if (v_pdam < 0) {
            v_pdam = 0;
        }
        v_tdam = v_pdam + v_dam;
        v_tdam = round(v_tdam * v_damp);
        this.say(concat(concat("Your shot ", v_does_str), ".."));
        this.ink(6);
        this.say("--", 1);
        this.GetDoes((v_tdam / s.sb_hp) * 100, "arrow");
        if (v_tdam > s.sb_hp) {
            v_tdam = s.sb_hp;
        }
        s.sb_hp = s.sb_hp - v_tdam;
        if (v_damp == 0.6) {
            v_tdam = v_tdam * 1.1;
        }
        if (v_damp == 1) {
            v_tdam = v_tdam * 1.25;
        }
        if (v_damp == 1.5) {
            v_tdam = v_tdam * 1.5;
        }
        s.sb_exp = s.sb_exp + v_tdam;
        this.ink(0);
        s.owow = 0;
        await this.Pause(1);
    }

    // A3.BAS line 7996
    async Signs(): Promise<void> {
        const s = this.state;
        let v_wh = 0;
        let v_a = 0;
        let v_yn_str = "";
        let v_seld = 0;
        if (Math.floor(Math.random() * s.hilev) + s.hilev > 40) {
            v_wh = Math.floor(Math.random() * 7) + 1;
            const choice8000 = v_wh;
            if (choice8000 === 1) {
                this.say("What sign?");
            } else if (choice8000 === 2) {
                this.say("You can't drink that.");
            } else if (choice8000 === 3) {
                this.say("<some gibberish>");
            } else if (choice8000 === 4) {
                this.say("That's not here.");
            } else if (choice8000 === 5) {
                this.say("There is a sign here?  You cannot see.");
            } else if (choice8000 === 6) {
                this.say("Have a cookie instead, why don't you.");
            } else if (choice8000 === 7) {
                this.say("You don't have that.");
            }
            return;
        }
        if (s.blind != 0 && s.n == "sign") {
            this.say("Is there a sign here?  You cannot see.");
            return;
        }
        if (s.n == "sign" && s.i[s.r] == 1) {
            const choice8019 = s.desc[s.r];
            if (choice8019 === "Food Market") {
                this.say("============================================");
                this.say("|| Items sold at the Adilon Food Market:  ||");
                this.say("||                                        ||");
                this.say("|| Chicken Leg.......................10gp ||");
                this.say("|| Corn Ear..........................8gp  ||");
                this.say("|| Loaf of Bread.....................10gp ||");
                this.say("|| Side of Meat......................50gp ||");
                this.say("|| Full Ration.......................30gp ||");
                this.say("|| Flask of Wine.....................25gp ||");
                this.say("||                                        ||");
                this.say("============================================");
            } else if (choice8019 === "Center of Town") {
                this.say("========================================");
                this.say("= Welcome to the great city of Adilon. =");
                this.say("= Our town is the home of many shoppes =");
                this.say("= and merchants.  If you wish to visit =");
                this.say("= the commercial district of our town, =");
                this.say("= please travel north.  From there you =");
                this.say("= will be directed to a specific store =");
                this.say("= by additional signs.  If you wish to =");
                this.say("= log a complaint, you may pay a visit =");
                this.say("= to the government center located one =");
                this.say("= block to the south.                  =");
                this.say("=           Enjoy your stay!           =");
                this.say("========================================");
            } else if (choice8019 === "Blacksmith Shop") {
                this.say("* * * * * * * * * * * * * * * * * * * *");
                this.say("* Merchandise produced by the master  *");
                this.say("* blacksmith of Adilon:               *");
                this.say("*                                     *");
                this.say("* Weapons:                            *");
                this.say("*           Dagger...............25gp *");
                this.say("*           Shortsword..........130gp *");
                this.say("*           Mace................150gp *");
                this.say("*           Spear...............300gp *");
                this.say("*           Broadsword..........400gp *");
                this.say("*           Lance...............700gp *");
                this.say("*           Longsword...........900gp *");
                this.say("*           Silver Sword.......2500gp *");
                this.say("* Armor:                              *");
                this.say("*           Leather Armor........45gp *");
                this.say("*           Studded Leather.....150gp *");
                this.say("*           Chain Mail..........500gp *");
                this.say("*           Light Plate........2000gp *");
                this.say("*           Full Plate.........5000gp *");
                this.say("* * * * * * * * * * * * * * * * * * * *");
            } else if (choice8019 === "Archery Workshop") {
                this.say("=============================");
                this.say("  short bow --- 99 gp");
                this.say("  hand crossbow --- 240 gp");
                this.say("  long bow --- 600 gp");
                this.say("  crossbow --- 1300 gp");
                this.say("  heavy crossbow --- 2500 gp");
                this.say("  composite bow --- 5800 gp");
                this.say("  arrows --- 1 gp apiece");
                this.say("=============================");
            } else if (choice8019 === "Spellcaster's Clearance Shack") {
                this.say("/////////////////////////////////////");
                this.say("//                                 //");
                this.say("//  ivory staff........only $6995  //");
                this.say("//  wand................only $599  //");
                this.say("//  healing potion......only $119  //");
                this.say("//  cure................only $149  //");
                this.say("//  acid.................only $99  //");
                this.say("//  spell book..........only $199  //");
                this.say("//  snake whistle........only $59  //");
                this.say("//  rod.................only $379  //");
                this.say("//  wishbone.............only $49  //");
                this.say("//                                 //");
                this.say("/////////////////////////////////////");
            } else if (choice8019 === "Office") {
                this.say("=================================");
                this.say("= Office of Governor Robin Foot =");
                this.say("=================================");
            } else if (choice8019 === "Pawn Shop") {
                this.say("#%@&$&&@*&$&@%#@$^@&$#@&*#^@$^@");
                this.say("$                             &");
                this.say("$ Pawn Shop                   &");
                this.say('$     type "pawn" and the     &');
                this.say("$ name of an object if you    &");
                this.say("$ want to pawn something.     &");
                this.say("$                             &");
                this.say("$  If you wish to sell your   &");
                this.say('$ soul, just type "pawn soul".&');
                this.say("$ I will pay 10000gp.         &");
                this.say("$                             &");
                this.say("$Owned and operated by Higgins&");
                this.say("$                             &");
                this.say("#%@&$&&@*&$&@%#@$^@&$#@&*#^@$^@");
            } else if (choice8019 === "Crossroad of Skulls") {
                this.say("-------------------------------");
                this.say("- - - - - - - - - - - - - - - -");
                this.say("as you value your life, refrain");
                this.say("from travelling east!");
                this.say("- - - - - - - - - - - - - - - -");
                this.say("-------------------------------");
            } else if (choice8019 === "End of Eastern Highway") {
                this.say("#########################");
                this.say("#   Dead End: Proceed   #");
                this.say("#   at your own risk.   #");
                this.say("#########################");
            } else if (choice8019 === "Academy of Tiptree the Spellcaster") {
                this.say("{~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~}");
                this.say("{  *Tiptree's Spellcasting Academy*  }");
                this.say("{~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~}");
                this.say("{  Students of all levels accepted.  }");
                this.say("{ Class fees vary by level and type. }");
                this.say("{    Details provided upon entry.    }");
                this.say("{                                    }");
                this.say('{  Type "list" to see a list of all  }');
                this.say("{        classes tought here.        }");
                this.say(" ~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~");
            } else if (choice8019 === "Snack Bar") {
                this.say(" /^^^^^^^^^^^^^^^^^^\\");
                this.say("< Burger ----- 10 gp >");
                this.say("< Sandwich ---- 8 gp >");
                this.say("< Banana ------ 5 gp >");
                this.say(" \\vvvvvvvvvvvvvvvvvv/");
                this.say("      ||      ||     ");
                this.say("      ||      ||     ");
                this.say("      ||      ||     ");
            } else if (choice8019 === "Music Store") {
                this.say(
                    "\u000e*\u000e*\u000e*\u000e*\u000e*\u000e*\u000e*\u000e*\u000e*\u000e*\u000e*\u000e*\u000e\u000e",
                );
                this.say("\u000e Jerald's Rockin' Music \u000e");
                this.say("\u000e Store...  For All Your \u000e");
                this.say("\u000e     Musical Needs.     \u000e");
                this.say("\u000e************************\u000e");
                this.say("\u000e    Items for Sale:     \u000e");
                this.say("\u000e                        \u000e");
                this.say("\u000e Flute...........100 gp \u000e");
                this.say("\u000e Horn............200 gp \u000e");
                this.say("\u000e Snake Whistle....50 gp \u000e");
                this.say("\u000e Ear Plugs........20 gp \u000e");
                this.say(
                    "\u000e\u000e*\u000e*\u000e*\u000e*\u000e*\u000e*\u000e*\u000e*\u000e*\u000e*\u000e*\u000e*\u000e",
                );
            } else if (choice8019 === "Book Shop") {
                this.say("*---------------------------*");
                this.say("  Books currently for sale:  ");
                for (v_a = 1; v_a <= upperBound(s.obj); v_a += 1) {
                    if (s.obj[v_a].place == -s.r) {
                        this.say(concat(" *", s.obj[v_a].name));
                        this.say(concat("  Price: ", this.PriceCheck(s.obj[v_a].name)));
                        this.say();
                    }
                }
                this.say("*---------------------------*");
            } else {
                const choice8180 = s.r;
                if (choice8180 === 2) {
                    this.say("\\/-/\\-\\/\\\\-/\\-\\/-\\-/\\-\\-/-\\/-\\/-\\/-\\-/");
                    this.say("/  Blacksmith - west                 \\");
                    this.say("\\/-/\\-\\/\\\\-/\\-\\/-\\-/\\-\\-/-\\/-\\/-\\/-\\-/");
                } else if (choice8180 === 3) {
                    this.say("\\/-/\\-\\/\\\\-/\\-\\/-\\-/\\-\\-/-\\/-\\/-\\/-\\-/");
                    this.say("/  Spellcaster's Shack - north       \\");
                    this.say("\\  Grocer's - west                   /");
                    this.say("\\/-/\\-\\/\\\\-/\\-\\/-\\-/\\-\\-/-\\/-\\/-\\/-\\-/");
                } else if (choice8180 === 4) {
                    this.say("\\/-/\\-\\/\\\\-/\\-\\/-\\-/\\-\\-/-\\/-\\/-\\/-\\-/");
                    this.say("/  Pawn Shop - north                 \\");
                    this.say("\\  Snack Bar - south                 /");
                    this.say("\\/-/\\-\\/\\\\-/\\-\\/-\\-/\\-\\-/-\\/-\\/-\\/-\\-/");
                } else if (choice8180 === 22) {
                    this.say("\\/-/\\-\\/\\\\-/\\-\\/-\\-/\\-\\-/-\\/-\\/-\\/-\\-/");
                    this.say("/  Music Store - East                \\");
                    this.say("\\/-/\\-\\/\\\\-/\\-\\/-\\-/\\-\\-/-\\/-\\/-\\/-\\-/");
                } else if (choice8180 === 121) {
                    this.say("\\/-/\\-\\/\\\\-/\\-\\/-\\-/\\-\\-/-\\/-\\/-\\/-\\-/");
                    this.say("/  Archery store - north             \\");
                    this.say("\\  Pet Shop - south                  /");
                    this.say("\\/-/\\-\\/\\\\-/\\-\\/-\\-/\\-\\-/-\\/-\\/-\\/-\\-/");
                } else if (choice8180 === 342) {
                    this.say("\\/-/\\-\\/\\\\-/\\-\\/-\\-/\\-\\-/-\\/-\\/-\\/-\\-/");
                    this.say("/  Book Shop - east                  \\");
                    this.say("\\/-/\\-\\/\\\\-/\\-\\/-\\-/\\-\\-/-\\/-\\/-\\/-\\-/");
                } else if (choice8180 === 9) {
                    this.say("--------------------------");
                    this.say(" Government Center East ->");
                    this.say("--------------------------");
                } else if (choice8180 === 12) {
                    this.say("-----------------------------------");
                    this.say('"Great wisdom is often found in the');
                    this.say('  youngest and simplest of minds."');
                    this.say("-----------------------------------");
                } else if (choice8180 === 84) {
                    this.say("!!!!!!!!!!!!!!!!!!!!");
                    this.say("!! Spritzers Town !!");
                    this.say("!!!!!!!!!!!!!!!!!!!!");
                } else if (choice8180 === 122) {
                    this.say("& & & & & & & & & & & & & & & & & & & & & &");
                    this.say("&       Pets for Sale Here:               &");
                    this.say("&   Ferret.......................23gp     &");
                    this.say("&   Rat Terrier..................16gp     &");
                    this.say("&   Hunting Dog..................200gp    &");
                    this.say("&   Wolf.........................450gp    &");
                    this.say("&   Pigeon.......................15gp     &");
                    this.say("&   Falcon.......................240gp    &");
                    this.say("&   Harpy Eagle..................600gp    &");
                    this.say("&   Trained Cobra................98gp     &");
                    this.say("&                                         &");
                    this.say("&   I also do veterinary surgery to       &");
                    this.say("&  heal your pets after they have been    &");
                    this.say('&  injured.  Type "heal wolf", "heal      &');
                    this.say('&  fluffy", etc.                          &');
                    this.say("&                                         &");
                    this.say("&   If you want training for your animals &");
                    this.say("&  or if you want to sell them, talk to   &");
                    this.say("&  me personally.                         &");
                    this.say("&                                         &");
                    this.say("& & & & & & & & & & & & & & & & & & & & & &");
                } else if (choice8180 === 36) {
                    this.say(" /\\/\\/\\/\\/\\/\\/\\/\\/\\/\\/\\/\\/\\/\\/\\/\\/\\/\\/\\/\\/\\/\\");
                    this.say(" \\                                          /");
                    this.say(" /   @@@   Hengderson Estate South   @@@     \\");
                    this.say(" \\   ***         \\/  \\/  \\/         ***     /");
                    this.say(" /                                          \\");
                    this.say(" \\/\\/\\/\\/\\/\\/\\/\\/\\/\\/\\/\\/\\/\\/\\/\\/\\/\\/\\/\\/\\/\\/");
                } else if (choice8180 === 270) {
                    this.say("---------------------");
                    this.say("< - library west");
                    this.say("---------------------");
                } else if (choice8180 === 477) {
                    this.say("---------------------");
                    this.say("   Meadow East ->");
                    this.say("---------------------");
                } else {
                    this.say("The sign is blank.");
                }
            }
        } else if (s.n == "sign") {
            this.say("There is no sign here.");
        } else {
            if (this.InvOBJ(s.n) == 0 && this.InvOBJ(s.n, s.r) == 0 && this.InvOBJ(s.n, -s.r) == 0) {
                this.say("You don't have that.");
                return;
            }
            if (s.blind != 0) {
                this.say("You can't.  You are blind.");
                return;
            }
            const choice8276 = s.n;
            if (choice8276 === "tattered scroll") {
                this.ink(15);
                this.say(
                    "/\\/\\/\\/\\/\\/\\/\\/\\/\\/\\/\\/\\/\\/\\/\\/\\/\\/\\/\\/\\/\\/\\/\\/\\/\\/\\/\\/\\/\\/\\/\\/\\/\\/\\/\\/\\",
                );
                this.ink(0);
                this.say("On spritzers:");
                this.say(" The spritzer is a fine beast, rightly catalouged in the Tome. In thus");
                this.say("it is said that the hair of the spritzer, eaten raw, bestows on the");
                this.say("user a permanent increase of his reserves of magical energy which may");
                this.ink(15);
                this.say(
                    "/\\/\\/\\/\\/\\/\\/\\/\\/\\/\\/\\/\\/\\/\\/\\/\\/\\/\\/\\/\\/\\/\\/\\/\\/\\/\\/\\/\\/\\/\\/\\/\\/\\/\\/\\/\\",
                );
                this.ink(0);
                this.say("in addition to a mild toxin.  When the period of sleep is over he shall");
                this.say("wake henceforth refreshed an not without vigor, his magical energies");
                this.say("having been inc", 1);
                this.ink(15);
                this.say(" /\\/\\/\\/\\/\\/\\/\\/\\/\\/\\/\\/\\/\\/\\/\\/\\/\\/\\/\\/\\/\\/\\/\\/\\/\\/\\/\\/\\");
                this.ink(15);
                this.say("/\\/\\/\\/\\/\\/\\/\\/");
                this.ink(0);
            } else if (choice8276 === "recipe") {
                this.say("             --draught of paradise--");
                this.say("  INGREDIENTS:");
                this.say("    1 cup water");
                this.say("    1 cup acid");
                this.say("    1 flask of barley mead");
                this.say("    2 spritzer hairs");
                this.say("    1 jespridge horn");
                this.say('    100 gold coins (type "add bag of gold")');
                this.say("    1 ochre stone");
                this.say("    1 clover leaf");
                this.say("    The juice of a lemon from paradise.");
                this.say();
                this.say(" Assemble all the ingredients together before you");
                this.say(" begin.  You should have ready a large mixing pot");
                this.say(" suitable for the concoction of potions.");
                this.say(" Combine water, acid, gold, and one spritzer hair");
                this.say(" together in the pot and stir vigorously.  A pure");
                this.say(" essence of liquid gold should emerge. Place this");
                this.say(" back in the pot and add barley mead, horn, lemon");
                this.say(' juice (type "squeeze lemon"), ochre stone, leaf,');
                this.say(" and the second spritzer hair. The resulting pot-");
                this.say(" ion will cure any ailment known to man");
            } else if (choice8276 === "parchment") {
                this.say();
                this.say("ingredients for draught of visions --");
                this.say(" mushroom, flask of wine, acid");
                this.say(" stir them all together in a mixing pot, and store");
                this.say(" the potion in a flask.  don't drink it until you");
                this.say(" are in a safe place.");
                this.say();
                this.say(" When you have found out how to get there, step");
                this.say(" through the opening to Benconovic.  It shouldn't");
                this.say(" be hard to find paradise from there - just go");
                this.say(" east until something stops you, then go south.");
                this.say(" If you need to get back again, just head west.");
            } else if (choice8276 === "leatherbound tome") {
            } else if (choice8276 === "list") {
            } else if (choice8276 === "spell book") {
                this.say("Table of Contents:");
                this.say();
                this.say(" 1. Healing potion");
                this.say(" 2. Mana draught");
                this.say(" 3. Spritzers");
                this.say(" 4. Barley mead");
                this.say("  --Choose One...");
                v_yn_str = await this.GetKey();
                const choice8339 = v_yn_str;
                if (choice8339 === "1") {
                    this.say();
                    this.say("><><><><><><><><><><><><><><><><><><><><><><><><><><><");
                    this.say("INGREDIENTS:");
                    this.say("  1 cup clear water");
                    this.say("  1 spritzer hair");
                    this.say("  1 banana (for potassium)");
                    this.say();
                    this.say(" Combine water, hair, and banana together in a large");
                    this.say(" steel mixing pot.  The hair should dissolve easily,");
                    this.say(" leaving an invigorating potion which will wipe away");
                    this.say(" injuries and leave you healed.");
                    this.say("><><><><><><><><><><><><><><><><><><><><><><><><><><><");
                } else if (choice8339 === "2") {
                    this.say();
                    this.say("><><><><><><><><><><><><><><><><><><><><><><><><><><><");
                    this.say("INGREDIENTS:");
                    this.say("  1 cup water");
                    this.say("  1 cup acid");
                    this.say("  1 ochre stone");
                    this.say("  1 hazelnut");
                    this.say("  1 spritzer hair");
                    this.say("  1 flask of good wine");
                    this.say();
                    this.say(" Combine combine all ingredients and remove from pot.");
                    this.say(" Drinking this mixture should have a great restorative");
                    this.say(" effect on one's magical energies.");
                    this.say("><><><><><><><><><><><><><><><><><><><><><><><><><><><");
                } else if (choice8339 === "3") {
                    this.say("Spritzers, adults and infants alike, are highly magical");
                    this.say("creatures whose long, curling hairs are greatly valued");
                    this.say("for their use in potions.  Fighting a spritzer should");
                    this.say("be done only with caution, for although they rarely");
                    this.say("kill, they have the power to put an attacker to sleep");
                    this.say("for long periods of time, which can be highly inconvenient.");
                    this.say("Adults are typically more powerful than young.");
                } else if (choice8339 === "4") {
                    this.say("Barley mead is a traditional alchoholic drink which has");
                    this.say("been produced in Adilon for centuries.  It can restore");
                    this.say("one's magical energies, similarly to good wine, in");
                    this.say("addition to having a mild intoxicating effect.  It is");
                    this.say("also used in some potions.");
                }
            } else if (choice8276 === "the little bug") {
                this.say("The little bug likes to eat, and one day he's eating some corn when");
                this.say('a farmer see him.  "Little bug, why are you eating my corn?" says');
                this.say('the farmer.  "I\'m sorry," says the little bug, "I didn\'t know it was');
                this.say('yours.  "That\'s all very well," says the farmer, "But you\'ve already');
                this.say("eaten a lot of it.  How are you going to repay me?");
                this.say();
                this.say("The little bug thinks for a while, and realizes there's not much he");
                this.say('can do.  He\'s just a bug, after all.  So he says to the farmer, "..."');
                this.say("...");
                this.say("There's a lot more.");
            } else if (choice8276 === "how to smelt iron") {
                this.say("Nothing you'd be interested in.");
            } else if (choice8276 === "the unicorn of hobbsville") {
                this.say("A story about a unicorn... too bad... the unicorn dies at the end.");
            } else if (choice8276 === "history of benconovic") {
                this.say("It's in some kind of rune language.  You can't read it.");
            } else if (choice8276 === "the five cavaliers") {
                this.say("A story about some guys on horses.  They ride around, rescue a princess,");
                this.say("the usual.");
            } else if (choice8276 === "the watertower") {
                this.say("A deep and moving novel about war, community, and the forces that");
                this.say("bind us together - and sometimes tear us apart...");
            } else if (choice8276 === "obscure potions") {
                this.say("Chapter 1. Vanish Potion");
                this.say("Chapter 2. Draught of Visions");
                this.say("Chapter 3. Draught of Strength");
                this.say("Chapter 4. Draught of Clarity");
                this.say("Choose one:");
                v_seld = val(await this.GetKey());
                this.say();
                const choice8414 = v_seld;
                if (choice8414 === 1) {
                    this.say("INGREDIENTS:");
                    this.say("One flask of wine.");
                    this.say("One spritzer hair.");
                    this.say("One bottle of brewing acid.");
                    this.say("One wishbone, from a scrub turkey.");
                    this.say();
                    this.say("INSTRUCTIONS:");
                    this.say("Mix all ingredients together in a large pot or cauldron.  Remove");
                    this.say("and store.");
                    this.say();
                    this.say("EFFECTS: the user will be rendered invisible.  This can be quite");
                    this.say("useful when sneaking past enemies or exploring in dangerous territory.");
                    this.say("It can also help in a fight: it's much harder to hit an opponent when");
                    this.say("you can't see him.");
                } else if (choice8414 === 2) {
                    this.say("INGREDIENTS:");
                    this.say("One flask of wine.");
                    this.say("One hallucinogenic mushroom.");
                    this.say("One bottle of brewing acid.");
                    this.say();
                    this.say("INSTRUCTIONS:");
                    this.say("Mix all ingredients together in a large pot or cauldron.  Remove");
                    this.say("and store.");
                    this.say();
                    this.say("EFFECTS are hard to describe.  Basically, a flood of visions is");
                    this.say("produced, some of which may be useful but most of which are pure");
                    this.say("nonsense.  The potion has often been used recreationally, as some of");
                    this.say("the visions produced can be quite entertaining.  However, recreational");
                    this.say("use is generally not recommended.  Rather, the potion should be taken");
                    this.say("only when one has a specific, non-trivial problem and needs guidance");
                    this.say("in solving it.  If conditions are right, and the user has the correct");
                    this.say("state of mind, a spirit guide will appear bearing helpful information.");
                } else if (choice8414 === 3) {
                    this.say("INGREDIENTS:");
                    this.say("One flask of barley mead.");
                    this.say("One bottle of brewing acid.");
                    this.say("One cup water.");
                    this.say("Two bananas.");
                    this.say("One hazelnut.");
                    this.say();
                    this.say("INSTRUCTIONS:");
                    this.say("Mix all ingredients together in a large pot or cauldron.  Remove");
                    this.say("and store.");
                    this.say();
                    this.say("EFFECTS: restores all strength to the user and cures hunger.");
                    this.say("Useful for long journeys and during periods of intense physical work.");
                } else if (choice8414 === 4) {
                    this.say("INGREDIENTS:");
                    this.say("One ochre stone, taken from a slain doppleganger.");
                    this.say("One hallucinogenic mushroom.");
                    this.say("One bottle of brewing acid.");
                    this.say();
                    this.say("INSTRUCTIONS:");
                    this.say("Mix all ingredients together in a large pot or cauldron.  Remove");
                    this.say("and store.");
                    this.say();
                    this.say("EFFECTS are subtle but powerful.  Put simply, the draught of clarity");
                    this.say("allows its user to see things as they really are.  In most cases, there");
                    this.say("will be little, if any, change.  If, however, a lie or magical illusion");
                    this.say("is present, you will be able to see through it to the truth that lies");
                    this.say("beneath.  This can be useful in all sorts of ways, especially as many");
                    this.say('forms of magic rely on illusion, or "glammer", to achieve their effects.');
                    this.say("For example, a person who has recently imbibed the draught of clarity");
                    this.say('should be immune to a "blades" spell, as the blades summoned by that');
                    this.say("spell are in fact illusory.");
                    this.say();
                    this.say("More, press a key...");
                    await this.GetKey();
                    this.say();
                    this.say("NOTES: the addition of one more ingredient - glammer dust - to the");
                    this.say("draught of clarity is supposed to give a severalfold increase in potency.");
                    this.say('The potion in this improved form is known as the "draught of truth", and');
                    this.say("its powers are legendary among apothecarists.  Glammer dust, however, is");
                    this.say("exceedingly rare and hard to obtain, so the authors were unable to test");
                    this.say("this assertion.  In any case, caution is advised.");
                }
            } else if (choice8276 === "potions of clout") {
                this.say("1: Draught of the Wolf/ Draught of the Boar");
                this.say("2: Spritzer Special");
                this.say("3: Draught of Truth");
                this.say("4: Sajis Amonium");
                this.say("5: Elixis du Brozia");
                this.say("6: Invisibility Potion");
                this.say("7: Draught of Insanity");
                this.say("Choose One:");
                v_seld = val(await this.GetKey());
                const choice8506 = v_seld;
                if (choice8506 === 1) {
                    this.say("Ingredients:");
                    this.say("1 spritzer hair");
                    this.say("1 flask of acid");
                    this.say("1 ochre stone");
                    this.say("1 mushroom");
                    this.say("1 jespridge horn");
                    this.say("1 wolf fang (for draught of the wolf)");
                    this.say("1 boar tusk (for draught of the boar)");
                    this.say("a pinch of glammer dust");
                    this.say();
                    this.say("Add all ingedients together and stir.  The potion will affect");
                    this.say("a temporary, partial, physical tranformation into the animal of");
                    this.say("your choice, with acompanying gains in strength, agility, fortitude,");
                    this.say("and any other characteristics associated with that animal.  Human");
                    this.say("abilities, for the most part, will remain unaffected.");
                } else if (choice8506 === 2) {
                    this.say("Ingredients:");
                    this.say("2 spritzer hairs");
                    this.say("1 flask of acid");
                    this.say("1 mana draught, any recipe");
                    this.say("1 jespridge feather");
                    this.say();
                    this.say('Simply mix the listed ingredients together.  The "spritzer special"');
                    this.say("progressively recharges, and even supercharges, the user's magical");
                    this.say("energies.  Modest gain in spell power can be expected, as well.  The");
                    this.say("potion has a long duration, and gains gradually in strength throughout,");
                    this.say("before crashing abruptly at the end.");
                } else if (choice8506 === 3) {
                    this.say("Ingredients are as follows:");
                    this.say("1 flask of brewing acid");
                    this.say("1 ochre stone");
                    this.say("1 mushroom");
                    this.say("a pinch of glammer dust");
                    this.say();
                    this.say("To concoct the potion, simply mix the listed ingredients together.");
                    this.say("Do not drink it unless you are really prepared for the truth.");
                } else if (choice8506 === 4) {
                    this.say("The following ingredients will be required:");
                    this.say("7 flasks of wine");
                    this.say("7 spritzer hairs");
                    this.say("1 cup water");
                    this.say("1 cup acid");
                    this.say("1 clover leaf");
                    this.say("1 hazelnut");
                    this.say("1 mushroom");
                    this.say("1 ochre stone");
                    this.say("1 standard mana draught, of any recipe");
                    this.say("1 wishbone");
                    this.say();
                    this.say("Add wine, spritzer hairs, water, acid, clover leaf, and hazelnut");
                    this.say("to the pot and stir.  Replace the resulting brown murk, totally");
                    this.say("useless in itself and quite toxic, in the pot and let brew for");
                    this.say("several days, until it turns clear.  Check often, as over-brewing");
                    this.say("will cause the potion to turn rancid.  When it has reached the");
                    this.say("required consistency, add the remainder of the ingredients and");
                    this.say("stir once more.  The potion will be finished.  Imbibing it will");
                    this.say("impart a temporary, but enormous, gain in magical strength.");
                    this.say("Note that once imbibed, the potion will take some time to build");
                    this.say("to its fullest effect.");
                } else if (choice8506 === 5) {
                    this.say("To make the Elixis du Brozia, take the following ingredients:");
                    this.say();
                    this.say("4 cups water");
                    this.say("3 bottles brewing acid");
                    this.say("2 bananas");
                    this.say("1 ochre stone, from a doppleganger");
                    this.say("3 spritzer hairs");
                    this.say("1 wishbone, from a scrub turkey");
                    this.say("100 gold coins");
                    this.say("1 citrus jewel");
                    this.say();
                    this.say("First, take coins, acid, water, and spritzer hair and mix together in a");
                    this.say('pot.  The result will be a powerful stimulant known as the "gold potion."');
                    this.say("Set this aside.  Next, mix water, hair, and banana to create a simple healing");
                    this.say("potion.  Set this aside also.  Third, combine acid and spritzer hair to");
                    this.say("make a poison.  All the basic ingredients are now assembled; simply add these");
                    this.say("three potions, together with the remaining ingredients, to the pot and stir");
                    this.say("until the finished product emerges.");
                    this.say();
                    this.say("More, press a key...");
                    await this.GetKey();
                    this.say();
                    this.say("When imbibed by a worthy hero, the elixis du brozia conveys a tremendous -");
                    this.say("and permanent - increase in the user's combative abilities.  Specifics");
                    this.say("vary by individual, but enormous gains in strength and fortitude may be");
                    this.say("expected, along with, in some cases, magical powers.  A brief lapse in");
                    this.say("consciousness is often observed immediately following consumption, but");
                    this.say("this usually passes quickly.");
                    this.say();
                    this.say("The elixis du brozia, as would be expected, is much sought-after by");
                    this.say("adventurers and the like.  Only the extreme rarity of citrus jewels has");
                    this.say("prevented its widespread use.  The citrus jewel, a round, honey-colored");
                    this.say("piece of amber, must be incubated in the gullet of a giant serpent for");
                    this.say("a hundred years before reaching maturity.");
                } else if (choice8506 === 6) {
                    this.say("Ingredients of the Invisibility potion:");
                    this.say();
                    this.say("1 flask of wine");
                    this.say("1 spritzer hair");
                    this.say("1 flask of acid");
                    this.say("1 wishbone");
                    this.say("1 mushroom");
                    this.say("1 ochre stone");
                    this.say("1 jespridge feather");
                    this.say("1 pinch of glammer dust");
                    this.say();
                    this.say('Combine and stir.  Though closely related to the common "vanish potion",');
                    this.say("the invisibility potion is approximately 50 times as powerful.");
                } else if (choice8506 === 7) {
                    this.say("The draught of insanity results from the combination of two potions, one");
                    this.say('a potion of truth, and one of illusions.  The first is the "draught of');
                    this.say('truth", detailed in chapter 3 of this book.  The second is the "draught');
                    this.say('of visions," which can be made in the following manner:');
                    this.say();
                    this.say("1 mushroom");
                    this.say("1 flask of wine");
                    this.say("1 flask of acid");
                    this.say();
                    this.say("The two, when mixed and imbibed together, produce a permanent, debilitating,");
                    this.say("incurable form of insanity.  Needless to say, it should only be used on enemies");
                    this.say("of the most dire sort.");
                }
            } else if (choice8276 === "how to kill things") {
                this.ink(1, 15);
                this.say("How to Kill Things");
                this.ink(1, 7);
                this.say();
                this.say("by A.A.Brown and Thomas Pritchard");
                this.say();
                this.say("INTRODUCTION:");
                this.say("If you're like most people, you're probably thinking: \"I already know how");
                this.say("to kill things.  You hit it with a club until it quits moving, and if that");
                this.say('doesn\'t work, get a bigger club."  While this "folk" method isn\'t wrong,');
                this.say("exactly, it does embody a certain brute-force mentality that is usually not");
                this.say("the easiest way of doing things.  In general, there are always two methods");
                this.say("of killing any given thing: the easy way and the hard way.  The hard way, as");
                this.say("defined by this book, is the aforementioned brute-force method.  This does,");
                this.say("of course, have its advantages: it's simple, direct, and given a strong enough");
                this.say("arm and a sufficiently large club/sword/spear/what-have-you, it almost always");
                this.say("works.  However, the authors would like to suggest a radical alternative.");
                this.say("We hold that the hours of hard work and hundreds of gold pieces expended by");
                this.say("aspiring killers in an effort to build their skills and expand their arsenal");
                this.say("are, by and large, unnecessary.  There is, invariably, an easier way.");
                this.say("Read on.");
                this.say("More, Press a Key...");
                await this.GetKey();
                this.say();
                this.say("Chapter 1: The principle.");
                this.say("The rule we propose is simple, so it will not unduly waste your time to");
                this.say('memorize it: "every monster has a weakness."  Though self-evident at first');
                this.say("glance, this rule is profound in its implications.  Why waste time scratching");
                this.say("away with a dagger at the shell of a giant fire-breathing tortise, when a couple");
                this.say("of hammer-blows from a mace will do the trick?  Usually, we have found, any");
                this.say("monster can be defeated with ease, once you know its secret.  It is finding the");
                this.say("secret that may present difficulty.  We will address this in the next chapter.");
                this.say("More, Press a Key...");
                await this.GetKey();
                this.say();
                this.say("Chapter 2: Finding the Weakness");
                this.say("Though it may be anything from an affinity for chicken to a crippling fear of");
                this.say("dogs, every monster has one.  As in the fire-breathing tortise example from the");
                this.say("previous chapter, uncovering it is often a matter of common sense.  Ask yourself:");
                this.say("what do I know about this monster?  What weapon might be best suited to its");
                this.say("demise?  What clever strategem might I use to catch it off guard?  How might I");
                this.say("protect myself from its attacks?");
                this.say();
                this.say("When these methods fail, though, research may provide the answer.  Often, you");
                this.say("will find, someone else has already discovered the monster's weakness and written");
                this.say("it down somewhere.  All you have to do, then, is locate this writing, acquire it,");
                this.say("and read it.");
                this.say();
                this.say("If the solution is still unclear, experiment.  Use your head, and play to your");
                this.say("own strengths, as well as the monster's weakness.  Often, just when you've");
                this.say("begun to despair, the answer will present itself.  When this happens, don't");
                this.say("question it, just kill the thing and see what you can loot off its corpse.");
                this.say();
                this.say("We hope this book has been helpful to you in some small way.  The authors");
                this.say("gratefully acknowledge T. Reddinhouse for his assistance in its production.");
            } else if (choice8276 === "adilon's colorful history") {
            }
        }
    }

    // A3.BAS line 8697
    SkillStr(v_number = 0) {
        const s = this.state;
        let result = "";
        v_number = Math.floor(v_number);
        const choice8699 = v_number;
        if (choice8699 === 1) {
            result = "Novice";
        } else if (choice8699 === 2) {
            result = "Amateur";
        } else if (choice8699 === 3) {
            result = "Competent";
        } else if (choice8699 === 4) {
            result = "Proficient";
        } else if (choice8699 === 5) {
            result = "Adept";
        } else if (choice8699 === 6) {
            result = "Expert";
        } else if (choice8699 === 7) {
            result = "Master";
        } else if (choice8699 >= 8) {
            result = "Grand Master";
        }
        return result;
    }

    // A3.BAS line 8740
    async Special(): Promise<void> {
        const s = this.state;
        if (s.hilev + Math.random() * 20 > 40) {
            return;
        }
        this.ink(5);
        if (s.currentmap == "map1.map") {
            const choice8746 = s.r;
            if (choice8746 === 3) {
                if (s.b[100] == 4) {
                    this.say("From the east you hear the mad snarls of a large, vicious dog.");
                }
            } else if (choice8746 === 125) {
                if (s.b[125] != 0) {
                    s.b_n[125] = "potions dealer";
                    if (s.lastroom == 133) {
                        this.say("potions dealer - Hey, how did you get in there? - that's my gold!");
                        await this.Fight(125);
                    }
                }
            } else if (choice8746 === 144) {
                if (s.b_n[114] != "x" && s.flags[24] == 0 && s.flags[25] == 0 && s.trance < 6) {
                    this.say("Drifting from the east, you can make out a quiet humming.  Though");
                    this.say("unidentifiable, it stirs forgotten memories in your soul.");
                } else {
                    this.say("From the east you hear something that sounds like wind chimes.");
                }
            } else if (choice8746 === 145) {
                if (s.b_n[114] != "x" && s.flags[24] == 0 && s.flags[25] == 0 && s.trance < 6) {
                    this.say("From the east you hear the humming again... You listen to a few bars");
                    this.say("and cannot mistake it... it is the music of paradise.");
                } else {
                    this.say("The wind chimes are fairly loud from here.");
                }
            } else if (choice8746 === 146) {
                if (s.b_n[114] != "x" && (s.flags[25] || s.trance == 7)) {
                    s.b[114] = 0;
                }
            } else if (choice8746 === 209) {
                if (s.lastroom == 136 || s.lastroom == 477) {
                    this.say("The grass here is 20 feet high and thick as moss.  It is hard enough to move");
                    this.say("through it, let alone see.");
                    this.say("If you proceed you might get lost...");
                } else {
                    this.say("The eastern highway is west from here.");
                }
            } else if (choice8746 === 308) {
                if (s.flags[7] == 0) {
                    this.say("The corner of an ancient wooden box pokes up through the grass here.");
                }
            }
            const choice8791 = s.lastroom;
            if (choice8791 === 146) {
                if (s.b_n[114] != "x") {
                    s.b[114] = 146;
                }
            }
        }
    }

    // A3.BAS line 8801
    async Spells(): Promise<void> {
        const s = this.state;
        let v_d1 = "";
        let v_d2 = "";
        let v_cs = 0;
        let v_cmp = 0;
        let v_mdam = 0;
        let v_pdam = 0;
        let v_bhit = 0;
        let v_hstr = "";
        let v_pname_str = "";
        let v_auto = 0;
        let v_tohit = 0;
        let v_hitted = 0;
        let v_tdam = 0;
        let v_dt = 0;
        let v_omp = 0;
        let v_st = 0;
        let v_a = 0;
        let v_ff = 0;
        let v_ee = 0;
        let v_peta = 0;
        let v_perc = 0;
        let v_wg = 0;
        let v_aa = 0;
        let v_gg = 0;
        let v_petnum = 0;
        let v_pgp = 0;
        s.magbonus = 0;
        if (this.InvOBJ("ring of power") > 0) {
            s.magbonus = s.maglev / 2;
        }
        if (s.wn == "wand") {
            s.magbonus = s.magbonus + 3 + s.maglev / 10;
        } else if (s.wn == "ivory staff") {
            s.magbonus = s.magbonus + 10 + s.maglev / 5;
        }
        if (s.w2n == "wand") {
            s.magbonus = s.magbonus + 3 + s.maglev / 10;
        } else if (s.w2n == "ivory staff") {
            s.magbonus = s.magbonus + 10 + s.maglev / 5;
        }
        if (s.deplev > 0) {
            s.magbonus = s.magbonus - ((s.maglev + s.magbonus) * s.deplev) / (s.msp / 2 + 50);
        }
        if (s.v == "transport") {
            s.v = "cast";
            v_pname_str = lower(s.n);
            s.n = "transport";
        }
        const choice8833 = s.v;
        if (choice8833 === "\\") {
            if (s.flags[14]) {
                this.ink(5);
                this.say("That wouldn't be fair!");
                this.ink(0);
                return;
            }
            await this.LeftAttack();
        } else if (choice8833 === "flee") {
            if (s.blind != 0) {
                this.say("You can't, you are blind!");
                return;
            } else if (Math.random() * s.deplev > 10) {
                this.say("Never!");
                return;
            } else if (Math.random() * s.hilev > 20) {
                this.ink(5);
                const choice8852 = Math.floor(Math.random() * 5);
                if (choice8852 === 0) {
                    this.say("what?");
                } else if (choice8852 === 1) {
                    this.say("how?");
                } else if (choice8852 === 2) {
                    this.say("You can't find it!@");
                } else if (choice8852 === 3) {
                    this.say("That would be cowardly.");
                } else if (choice8852 === 4) {
                    this.say("yeah, ok, in a minute...");
                }
                this.ink(0);
                return;
            }
            if (s.sp <= 0) {
                this.say("You are too weak!");
                return;
            }
            await this.Move(s.lastroom);
        } else if (choice8833 === "cast") {
            if (s.flags[14]) {
                this.ink(5);
                this.say("What?  But that would be cheating!");
                this.ink(0);
                return;
            }
            if (s.n != "trance" && s.trancebonus > 0) {
                this.say("Your trance shatters.");
                s.trancebonus = 0;
            }
            const choice8886 = s.n;
            if (
                choice8886 === "newbie" ||
                choice8886 === "bolt" ||
                choice8886 === "blades" ||
                choice8886 === "fire" ||
                choice8886 === "powermaxout"
            ) {
                const choice8890 = s.n;
                if (choice8890 === "newbie") {
                    v_cs = s.newbie;
                    v_cmp = 1;
                } else if (choice8890 === "bolt") {
                    v_cs = s.bolt;
                    v_cmp = 5;
                } else if (choice8890 === "fire") {
                    v_cs = s.fire;
                    v_cmp = 10;
                } else if (choice8890 === "blades") {
                    v_cs = s.blades;
                    v_cmp = 20;
                } else if (choice8890 === "powermaxout") {
                    v_cs = s.powermaxout;
                    v_cmp = 50;
                    if (s.flags[23] == 0) {
                        return;
                    }
                }
                if (v_cs == 0) {
                    this.say("You don't know that spell.");
                    return;
                }
                if (s.mp < v_cmp) {
                    this.say("You don't have enough magic.");
                    return;
                }
                s.mp = s.mp - v_cmp;
                const choice8916 = s.n;
                if (choice8916 === "newbie") {
                    v_mdam =
                        Math.floor(Math.random() * (1 + s.newbie / 3) * (s.maglev + s.magbonus)) +
                        Math.floor(Math.random() * 3);
                    v_bhit = 1;
                    v_hstr = concat(concat("You send a bolt of sputtering newbie magic at ", s.sb_n), ".");
                } else if (choice8916 === "bolt") {
                    v_auto = Math.floor(Math.random() * (1.5 + (s.bolt - 1) * 0.66) * (s.maglev + s.magbonus));
                    v_mdam =
                        Math.floor(
                            Math.random() * ((1.5 + (s.bolt - 1) * 0.66) * (s.maglev + s.magbonus) - v_auto),
                        ) +
                        v_auto +
                        Math.floor(Math.random() * 5);
                    v_bhit = 2;
                    v_hstr = "A sizzling bolt of lighning strikes towards " + s.sb_n + ".";
                } else if (choice8916 === "fire") {
                    v_auto = Math.floor(Math.random() * (2 + (s.fire - 1) * 0.83) * (s.maglev + s.magbonus));
                    v_mdam =
                        Math.floor(
                            Math.random() * ((2 + (s.fire - 1) * 0.83) * (s.maglev + s.magbonus) - v_auto),
                        ) + v_auto;
                    v_bhit = 1.5;
                    v_hstr = "A jet of flame shoots towards " + s.sb_n + ".";
                } else if (choice8916 === "blades") {
                    v_auto = Math.floor(Math.random() * (3 + (s.blades - 1) * 1.2) * (s.maglev + s.magbonus));
                    v_pdam =
                        Math.floor(
                            Math.random() * ((3 + (s.blades - 1) * 1.2) * (s.maglev + s.magbonus) - v_auto),
                        ) + v_auto;
                    v_bhit = 3;
                    v_hstr = "Blades sprout from your fingers and hurtle towards " + s.sb_n + ".";
                } else if (choice8916 === "powermaxout") {
                    v_auto = Math.floor(Math.random() * (5 + (s.powermaxout - 1) * 3) * (s.maglev + s.magbonus));
                    v_mdam =
                        Math.floor(
                            Math.random() * ((5 + (s.powermaxout - 1) * 3) * (s.maglev + s.magbonus) - v_auto),
                        ) + v_auto;
                    v_bhit = 2;
                    v_hstr = "A booming wave of ULTIMATE POWER rolls towards " + s.sb_n + "!";
                }
                this.ink(12);
                this.say(v_hstr);
                this.ink(0);
                v_tohit = s.sb_ag * Math.random();
                v_hitted = s.coor * Math.random() * v_bhit;
                v_hitted = v_hitted * (1 + s.trancebonus);
                v_hitted = v_hitted * (1 - (Math.random() * s.hilev) / 120);
                v_hitted = v_hitted * (1 - s.deplev / (s.msp / 2 + 50));
                if (
                    v_hitted < v_tohit ||
                    (s.blind != 0 && Math.floor(Math.random() * (4 + s.trance ** 1.5)) < 3)
                ) {
                    s.sb_exp = s.sb_exp + Math.abs(v_tohit - v_hitted) * 4;
                    this.ink(8);
                    this.say("You miss " + s.sb_n + "!");
                    this.ink(0);
                    return;
                }
                v_pdam =
                    v_pdam -
                    Math.floor((Math.random() * s.sb_acpd) / 2) -
                    Math.floor((Math.random() * s.sb_acpd) / 2) -
                    Math.floor((Math.random() * s.sb_acpd) / 2);
                if (v_pdam < 0) {
                    v_pdam = 0;
                }
                v_mdam =
                    v_mdam -
                    Math.floor((Math.random() * s.sb_acmd) / 2) -
                    Math.floor((Math.random() * s.sb_acmd) / 2) -
                    Math.floor((Math.random() * s.sb_acmd) / 2);
                if (v_mdam < 0) {
                    v_mdam = 0;
                }
                v_tdam = v_mdam + v_pdam;
                v_dt = (v_tdam / s.sb_mhp) * 100;
                this.GetDoes(v_dt, s.n);
                if (v_tdam > s.sb_hp) {
                    v_tdam = s.sb_hp;
                }
                s.sb_exp = s.sb_exp + v_tdam;
                s.sb_hp = s.sb_hp - v_tdam;
            } else if (choice8886 === "flex") {
                if (s.flex == 0) {
                    this.say("You don't know that spell.");
                    return;
                }
                if (s.mp == 0) {
                    this.say("You don't have enough magic.");
                    return;
                }
                v_omp = s.mp;
                if (s.mp > s.maglev) {
                    s.mp = s.mp - s.maglev;
                } else {
                    s.mp = 0;
                }
                v_omp = v_omp - s.mp;
                this.ink(1);
                this.say("You flex your entire body and feel a little healed.");
                s.hp = s.hp + Math.floor(((v_omp + s.magbonus) * (s.flex + 1.5)) / 5);
                if (s.hp > s.mhp) {
                    s.hp = s.mhp;
                }
                this.ink(0);
            } else if (choice8886 === "bloodlust") {
                if (s.bloodlust == 0) {
                    this.say("You don't know that spell.");
                    return;
                }
                if (s.mp < 10 + s.bloodlust * 5 && (s.class != "fighter" || s.mp + s.sp < 10 + s.bloodlust * 5)) {
                    this.say("You don't have enough magic.");
                    return;
                }
                s.mp = s.mp - 10 - s.bloodlust * 5;
                if (s.mp < 0) {
                    s.sp = s.sp + s.mp;
                    s.mp = 0;
                }
                this.ink(6);
                this.say("You chant a few words and you feel the bloodlust seeping into your veins.");
                s.bonusb = s.bonusb + ((s.maglev + s.magbonus) * (s.bloodlust + 1.5)) / 5;
                this.ink(0);
            } else if (choice8886 === "vanish") {
                if (s.vanish == 0) {
                    this.say("You don't know that spell.");
                    return;
                }
                if (s.mp < 30) {
                    this.say("You don't have enough magic.");
                    return;
                }
                s.mp = s.mp - 30;
                this.ink(14);
                if (
                    s.invisible > 0 &&
                    s.invisible < Math.trunc(((s.maglev + s.magbonus) * (1 + s.vanish ** 2 / 2)) / 6)
                ) {
                    this.say("Your vanishing spell deepens.");
                } else if (s.invisible > 0) {
                    this.say("You're already as invisible as you know how to get.");
                    return;
                } else {
                    this.say("With a puff of smoke, you disappear from sight.");
                }
                s.invisible = s.invisible + Math.trunc(((s.maglev + s.magbonus) * (1 + s.vanish ** 2 / 2)) / 12);
                await this.Pause(2);
                if (s.ass == 1) {
                    this.ink(5);
                    this.say('Assistant -- If you want to become visible again, type "unvanish".');
                }
                this.ink(0);
            } else if (choice8886 === "transport") {
                if (v_pname_str != concat(String.fromCharCode(128), "~")) {
                    if (s.transport == 0) {
                        this.say("You don't know that spell.");
                        return;
                    }
                    if (s.mp < 45) {
                        this.say("You don't have enough magic.");
                        return;
                    }
                }
                if (v_pname_str == "" || v_pname_str == concat(String.fromCharCode(128), "~")) {
                    this.say("Where to?", 1);
                    v_pname_str = await this.ask("");
                }
                s.mp = s.mp - 45;
                v_st = Math.floor(Math.random() * 300);
                v_a = v_st;
                do {
                    this.guard();
                    v_a = (v_a % 300) + 1;
                    if (v_a == v_st) {
                        v_ff = -1;
                    }
                    if (instr(s.desc[v_a], ",") != 0) {
                        v_d1 = lower(left(s.desc[v_a], instr(s.desc[v_a], ",") - 1));
                        v_d2 = "";
                    } else if (instr(s.desc[v_a], " ") != 0) {
                        v_d1 = lower(right(s.desc[v_a], len(s.desc[v_a]) - instr(s.desc[v_a], " ")));
                        v_d2 = lower(left(s.desc[v_a], instr(s.desc[v_a], " ") - 1));
                    } else {
                        v_d1 = lower(s.desc[v_a]);
                        v_d2 = "";
                    }
                    if (lower(left(v_d1, 3)) == "of ") {
                        v_d1 = right(v_d1, len(v_d1) - 3);
                    }
                    if (
                        lower(s.desc[v_a]) == v_pname_str ||
                        v_d1 == v_pname_str ||
                        v_d2 == v_pname_str ||
                        (s.desc[v_a] != "" && v_ff == -1)
                    ) {
                        s.r = v_a;
                        this.ink(11);
                        this.say("The world spins around you", 1);
                        await this.Pause(1);
                        this.say(".", 1);
                        await this.Pause(1);
                        this.say(".", 1);
                        await this.Pause(1);
                        this.say(".");
                        if (lower(s.desc[s.r]) == v_pname_str || v_d1 == v_pname_str || v_d2 == v_pname_str) {
                            this.say("You find yourself standing in: " + s.desc[s.r] + ".");
                        } else {
                            this.say("You find yourself standing in an unknown place.");
                            this.say("(Next time get the name right!)");
                        }
                        await this.Pause(1);
                        this.ink(0);
                        await this.Look();
                        return;
                    }
                } while (true);
            } else if (choice8886 === "trance") {
                if (s.trance == 0) {
                    this.say("You don't know that spell.");
                    return;
                }
                if (s.mp < 10 * s.trance) {
                    this.say("You don't have enough magic.");
                    return;
                }
                s.mp = s.mp - 10 * s.trance;
                this.ink(1);
                this.say("You chant a few words and sink into the trance.");
                s.trancebonus = 50.7 / 5.1 ** Math.sqrt(7 - s.trance) - 0.7;
            } else {
                this.say("You don't know that spell.");
                return;
            }
            s.sb_exp = s.sb_exp + v_mdam + v_pdam;
        } else if (choice8833 === "unvanish") {
            if (s.invisible == 0) {
                this.say("You are already visible.");
            }
            this.ink(14);
            this.say("In a flash, you are visible again.");
            s.mp =
                s.mp +
                round(
                    (s.invisible / Math.trunc(((s.maglev + s.magbonus) * (1 + s.vanish ** 2 / 2)) / 12)) *
                        s.vanish *
                        4.5,
                );
            if (s.mp > s.mmp) {
                s.mp = s.mmp;
            }
            s.invisible = 0;
        } else if (choice8833 === "conjure") {
            if (s.flags[14]) {
                this.ink(5);
                this.say("can't do that right now!");
                this.ink(0);
                return;
            }
            await this.Conjuref(s.n);
        } else if (choice8833 === "drink" || choice8833 === "eat") {
            if (s.soulless) {
                this.ink(8);
                this.say("You can't do that anymore.");
                this.ink(0);
                return;
            } else if (s.flags[14]) {
                this.ink(5);
                this.say("No food during the fight!");
                this.ink(0);
                return;
            }
            s.n = lower(s.n);
            if (s.v == "eat") {
                v_ee = 1;
            }
            if (s.v == "drink") {
                v_ee = 2;
            }
            for (v_a = 1; v_a <= upperBound(s.obj); v_a += 1) {
                if (s.obj[v_a].place == -1 && s.obj[v_a].name == s.n && s.obj[v_a].eat == v_ee) {
                    await this.DrinkEat();
                    return;
                } else if (s.obj[v_a].place == -1 && s.obj[v_a].name == s.n && s.obj[v_a].eat != v_ee) {
                    if (v_ee == 1) {
                        if (s.obj[v_a].eat == 2) {
                            this.say("You have to drink that.");
                            return;
                        } else {
                            this.say("That isn't edible.");
                            return;
                        }
                    } else if (v_ee == 2) {
                        if (s.obj[v_a].eat == 1) {
                            this.say("You have to eat that.");
                            return;
                        } else {
                            this.say("You can't drink that.");
                            return;
                        }
                    }
                }
            }
            v_peta = -1;
            for (v_a = 0; v_a <= upperBound(s.pet); v_a += 1) {
                if (lower(s.pet[v_a].name) == s.n && s.n != "") {
                    await this.DrinkEat();
                    return;
                }
            }
            if (v_peta == -1) {
                for (v_a = 0; v_a <= upperBound(s.pet); v_a += 1) {
                    if (lower(s.pet[v_a].pettype) == s.n && s.n != "") {
                        await this.DrinkEat();
                        return;
                    }
                }
            }
            this.say("You don't have that.");
            if (s.n == "" && s.ass == 1) {
                this.ink(5);
                this.say('Assistant -- you have to type the name of a food, like "eat banana".');
            }
        } else if (choice8833 === "xa") {
            v_perc = (s.sb_hp / s.sb_mhp) * 100;
            if (s.blind != 0) {
                this.say("You can't tell - you're blind.");
            } else if (v_perc > 90) {
                this.say(concat(s.sb_n, " is basically uninjured."));
            } else if (v_perc > 75) {
                this.say(concat(s.sb_n, " is mostly unhurt."));
            } else if (v_perc > 50) {
                this.say(concat(s.sb_n, " is still going fairly strong."));
            } else if (v_perc > 25) {
                this.say(concat(s.sb_n, " looks pretty beat up."));
            } else {
                this.say(concat(s.sb_n, " is just about dead."));
            }
        } else if (choice8833 === "use") {
            if (s.flags[14]) {
                this.ink(5);
                this.say("What?  But that would be cheating!");
                this.ink(0);
                return;
            }
            const choice9209 = s.n;
            if (choice9209 === "wishbone") {
                if (this.InvOBJ("wishbone") == 0) {
                    this.say("You don't have that.");
                    return;
                }
                await this.Pause(1);
                this.ink(14);
                this.say("You snap the wishbone in half...");
                await this.Pause(2);
                this.say("There is a blinding flash of light and the world spins dizzily around you.");
                this.say("You should be standing in the center of town.  You will have to walk");
                this.say("around awhile before the blindness wears off.");
                s.r = 1;
                if (s.blind >= 0 && s.blind < 4) {
                    s.blind = 4;
                }
                this.ink(0);
                this.DelOBJ("wishbone");
                return;
            } else if (choice9209 === "rod") {
                if (this.InvOBJ("rod") == 0) {
                    this.say("You don't have that.");
                    return;
                }
                this.ink(14);
                this.say("You snap the rod in half...");
                await this.Pause(2);
                this.say("There is a sharp crack and a puff of incandescent smoke.");
                this.say("You are now invisible!");
                s.invisible = s.invisible + 20;
                this.ink(0);
                this.DelOBJ("rod");
                return;
            } else if (choice9209 === "watch") {
                this.say("There is no time to check your watch.");
            } else if (choice9209 === "magic ring") {
                if (s.maglev + s.magbonus < 1000) {
                    this.say("Your magic level is too low to use this item.");
                    return;
                }
                this.say("You rub your finger across the surface of the ring.");
                await this.Pause(4);
                this.say("There is a sudden shock in your stomach, as though the earth");
                this.say("has dropped away beneath you.  You flail your arms, trying to");
                this.say("keep your balance, as you rush headlong into the bleak unknown.");
                await this.Pause(12);
                this.say("");
            } else if (choice9209 === "ring of doom") {
                v_mdam = round(
                    s.maglev *
                        (s.newbie / 48 +
                            s.bolt / 36 +
                            s.fire / 24 +
                            s.blades / 18 +
                            s.vanish / 6 +
                            s.conjure / 18 +
                            s.bloodlust / 18 +
                            s.flex / 24 +
                            s.transport / 12 +
                            s.trance / 6 +
                            s.powermaxout / 9 +
                            Math.random()),
                );
                if (v_mdam > s.sb_hp) {
                    v_mdam = s.sb_hp;
                }
                s.hp = s.hp + v_mdam / 2;
                if (s.hp > s.mhp) {
                    s.hp = s.mhp;
                }
                s.sb_hp = s.sb_hp - v_mdam;
                s.sb_exp = s.sb_exp + v_mdam;
                this.ink(14);
                this.say("You feel your strength returning as you steal your opponent's life force.");
                await this.Pause(1);
            }
        } else if (choice8833 === "drop") {
            v_wg = 0;
            for (v_a = 1; v_a <= upperBound(s.obj); v_a += 1) {
                if ((s.obj[v_a].name == s.n || this.Plural(s.obj[v_a].name) == s.n) && s.obj[v_a].place == -1) {
                    if (s.obj[v_a].name == "water" && s.io[s.i[s.r]] == "A Well") {
                        this.say("You toss the water back into the well.");
                        this.DelOBJ("water");
                        return;
                    }
                    s.obj[v_a].place = s.r;
                    s.allinv = s.allinv - s.obj[v_a].size;
                    if (s.n == s.obj[v_a].name) {
                        this.say("Dropped " + s.n + ".");
                        if (this.InvOBJ(s.wn) == 0) {
                            s.wn = "fist";
                            this.Weapon(0);
                        }
                        if (this.InvOBJ(s.w2n) == 0 || (this.InvOBJ(s.w2n) == 1 && s.w2n == s.wn)) {
                            s.w2n = "fist";
                            this.Weapon(1);
                        }
                        return;
                    } else {
                        v_wg = v_wg + 1;
                    }
                }
            }
            if (v_wg > 0) {
                this.say(concat(concat(concat(concat("Dropped ", String(v_wg)), " "), s.n), "."));
                if (this.InvOBJ(s.wn) == 0) {
                    s.wn = "fist";
                    this.Weapon(0);
                }
                if (this.InvOBJ(s.w2n) == 0 || (this.InvOBJ(s.w2n) == 1 && s.w2n == s.wn)) {
                    s.w2n = "fist";
                    this.Weapon(1);
                }
                return;
            }
            this.say("You don't have that.");
            return;
        } else if (choice8833 === "get") {
            this.say("There's no time, you are fighting.");
        } else if (choice8833 === "wield" || choice8833 === "wield2") {
            v_aa = 0;
            v_gg = 1;
            if ((s.wn == s.n && s.v == "wield2") || (s.w2n == s.n && s.v == "wield")) {
                v_gg = 2;
            }
            for (v_a = 1; v_a <= upperBound(s.obj); v_a += 1) {
                if ((s.obj[v_a].name == s.n && s.obj[v_a].place == -1) || s.n == "fist") {
                    v_aa = v_aa + 1;
                    if (v_aa >= v_gg) {
                        if (s.v == "wield") {
                            if (s.n == "wand" && s.maglev < 15) {
                                this.say("You need a higher magic level to use that.");
                                return;
                            }
                            if (s.n == "ivory staff" && s.maglev < 30) {
                                this.say("You need a higher magic level to use that.");
                                return;
                            }
                            if (s.n !== "fist" && s.msp / 25 < s.obj[v_a].size) {
                                this.say("You need more strength points to use that.");
                                return;
                            }
                            s.wn = s.n;
                            this.Weapon(0);
                            this.say(concat(s.wn, " successfully wielded."));
                        } else if (s.v == "wield2") {
                            if (s.n == "wand" && s.maglev < 15) {
                                this.say("You need a higher magic level to use that.");
                                return;
                            }
                            if (s.n == "ivory staff" && s.maglev < 30) {
                                this.say("You need a higher magic level to use that.");
                                return;
                            }
                            if (s.n !== "fist" && s.msp / 25 < s.obj[v_a].size) {
                                this.say("You need more strength point to use that.");
                                return;
                            }
                            if (s.n !== "fist" && (s.msp * s.offhand) / 25 < s.obj[v_a].size) {
                                this.say("Your offhand is too low to use that.");
                                return;
                            }
                            s.w2n = s.n;
                            this.Weapon(-1);
                            this.say(concat(s.w2n, " successfully off-wielded."));
                        }
                        return;
                    }
                }
            }
            this.say("You don't have that available to wield.");
        } else if (choice8833 === "heal") {
            if (s.n == "") {
                if (s.sp <= 1) {
                    this.say("You don't have enough strength!");
                } else if (s.sp <= s.msp / 5) {
                    this.say("You pull yourself together and heal some!");
                    s.hp = round(s.hp + s.healed * ((s.sp - 1) / s.msp) * 5);
                    if (s.hp > s.mhp) {
                        s.hp = s.mhp;
                    }
                    s.sp = 1;
                } else {
                    this.say("You pull yourself together and heal some!");
                    if (s.healed > s.mhp - s.hp) {
                        s.sp = s.sp - round(((s.msp / 5) * (s.mhp - s.hp)) / s.healed);
                        s.hp = s.mhp;
                    } else {
                        s.hp = s.hp + s.healed;
                        s.sp = round(s.sp - s.msp / 5);
                    }
                }
                return;
            } else {
                v_petnum = -1;
                for (v_a = 0; v_a <= s.maxpets - 1; v_a += 1) {
                    if (
                        (lower(s.pet[v_a].name) == lower(s.n) || lower(s.pet[v_a].pettype) == lower(s.n)) &&
                        s.pet[v_a].name != ""
                    ) {
                        v_petnum = v_a;
                    }
                }
                if (v_petnum == -1) {
                    this.say("What?");
                    return;
                }
                if (s.r != 122) {
                    this.say("You need a veterinarian for that.");
                    return;
                }
                v_pgp = Math.trunc((s.pet[v_petnum].mhp - s.pet[v_petnum].hp) / 2) + 1;
                if (v_pgp > s.gp) {
                    this.say("You can't afford it.");
                    return;
                }
                this.say(concat(concat("That will cost ", v_pgp), " gp.  Accept? "), 1);
                if ((await this.GetYN()) == "n") {
                    this.say(" NO");
                    return;
                }
                this.say(" YES");
                s.pet[v_petnum].hp = s.pet[v_petnum].mhp;
                s.gp = s.gp - v_pgp;
                this.say(concat(s.pet[v_petnum].name, " was healed to full hit points."));
                return;
            }
        }
    }

    // A3.BAS line 9376
    async Talk(): Promise<void> {
        const s = this.state;
        let v_a = 0;
        let v_w1_str = "";
        let v_w2_str = "";
        let v_d = 0;
        let v_yn_str = "";
        let v_stwn_str = "";
        let v_stw2n_str = "";
        let v_star_str = "";
        s.n = lower(s.n);
        for (v_a = 1; v_a <= upperBound(s.b); v_a += 1) {
            if (s.b[v_a] == s.r) {
                if (instr(s.b_n[v_a], " ") != 0) {
                    v_w1_str = left(s.b_n[v_a], instr(s.b_n[v_a], " ") - 1);
                    v_w2_str = right(s.b_n[v_a], len(s.b_n[v_a]) - instr(s.b_n[v_a], " "));
                } else {
                    v_w1_str = s.b_n[v_a];
                    v_w2_str = "";
                }
                if (s.n == lower(s.b_n[v_a]) || s.n == lower(v_w1_str) || s.n == lower(v_w2_str)) {
                    s.v = "talking";
                    break;
                }
            }
        }
        if (v_a > upperBound(s.b)) {
            this.say("They are not here.");
            return;
        }
        if (s.flags[21]) {
            this.say("You can't hear anything.");
            if (s.ass == 1) {
                this.ink(5);
                this.say("Assistant -- Maybe take off the ear plugs?");
            }
            return;
        }
        const choice9410 = s.n;
        if (choice9410 === "police chief" || choice9410 === "chief") {
            if (s.flags[3] == 0) {
                this.say("Greetings, traveler.  You come upon our little town in inauspicious");
                this.say("times: it is but a shadow of its former self.  Our protracted war");
                this.say("against the neighboring town of Ruehont has left our population");
                this.say("decimated, and much of Adilon in ruins.  But we stand firm!");
            } else {
                this.say("The governor is my cousin.  He lies now on his deathbed... There");
                this.say("can be no doubt that agents of Ruehont are to blame.  If he dies,");
                this.say("I shall be honor-bound to lead an invasion of Ruehont and exter-");
                this.say("minate its denizens to the last stray dog!");
                v_d = await this.InLineMenu("Good luck with that!", "Perhaps I can be of service?");
                if (v_d == 1) {
                    this.say('With "luck", the governor will recover and no such course will');
                    this.say("be necessary.  Let our enemies hope it comes out so!");
                } else {
                    this.say("You wish to offer your services as a guard?");
                    v_d = await this.InLineMenu("Yes!", "I had something else in mind...");
                    if (v_d == 1) {
                        this.say("Traveler, your reputation proceeds you.  I require a steady hand");
                        this.say("behind the shield that upholds the honor of Adilon.  You could");
                        this.say("not be relied on to stay at your post!");
                    } else {
                    }
                }
            }
        } else if (choice9410 === "guard conscript" || choice9410 === "guard") {
            if (s.r == 47) {
                if (s.b_t[v_a] == 0) {
                    this.say("I've been drafted into service as a guard to help");
                    this.say("protect the town from Ruehont.  Do you want to see");
                    this.say("my medals?");
                    s.b_t[v_a] = 1;
                } else if (s.b_t[v_a] == 1) {
                    this.say("Actually, this guarding business isn't all that it's cracked");
                    this.say("up to be.  Basically what it means is that when the next");
                    this.say("invasion happens, I'm the first one who gets it.  I try not");
                    this.say("to think about it too hard.");
                } else if (s.b_t[v_a] == 2) {
                    this.say("I don't know why they even have us out here... it's not like");
                    this.say("there's much left of the town to protect.  ");
                }
            } else if (s.r == 80) {
                if (s.flags[3] == 0) {
                    this.say("I am standing guard!  Against enemies from Ruehont!  Sir!");
                    this.say("Even though if they invade it will be from the other side");
                    this.say("of town!  Sir!");
                } else {
                    this.say("The news about the governor is terrible!  Sir!");
                }
            } else if (s.r == 135 || s.r == 124) {
                this.say("I wouldn't proceed any further.  There are vagrants and");
                this.say("ruffians thataway.");
            }
        } else if (choice9410 === "guard") {
            if (s.r == 291) {
                this.say("You may not pass!");
            }
        } else if (choice9410 === "watchman") {
            if (s.flags[4] == 0) {
                this.say("This town has a problem which I would pay 100 gp to have you");
                this.say("solve.  Somewhere north of here on Pensylvania Avenue there");
                this.say("is a large, ferocious dog who is terrorizing the citizens and");
                this.say("needs to be put down quickly.  If you could just nip over");
                this.say("there and dispatch the beast, I would be most grateful.");
                this.say();
                this.say("Please hurry, all the shopkeepers have closed down and gone");
                this.say("home out of fear for their lives.  If they don't reopen soon");
                this.say("the town's economy could suffer badly.");
                s.flags[4] = -1;
                if (s.ass == 1) {
                    this.ink(5);
                    this.say("Assistant -- sounds like a good deal.  Just head north...");
                    this.ink(0);
                }
            } else if (s.flags[4] == -1 && s.flags[5] == 0 && s.b[100] != 0) {
                this.say("Hurry up, why don't you?  Your reward is ready and waiting.");
            } else if (s.b[100] == 0 && s.flags[3] == 0 && s.flags[5] == 0) {
                this.say("Excellent work!  The stores can reopen now, which I'm sure");
                this.say("pleases you nearly as much as it pleases me.  And as for your");
                this.say("reward - let it never be said that I wasn't a man of my word.");
                this.say("You've certainly earned it.");
                s.gp = s.gp + 100;
                this.ink(2);
                this.say("-- recieved 100 gp");
                s.flags[5] = -1;
            } else if (s.flags[3] == -1) {
                this.say("The governor's illness is very serious and very sudden.");
                this.say("We do not know the cause of it, but some of us suspect");
                this.say("it might be poison, probably from those dirty foreigners");
                this.say("in Ruehont.  Whatever the cause, the doctors are unable");
                this.say("to help him and fear that he may die unless a cure is found");
                this.say("soon.  This is a dark day for Adilon, my friend.");
            } else {
                this.say("All is well in Adilon today, my friend.  Despite the best");
                this.say("efforts of the traitorous spies in Ruehont, we continue to");
                this.say("prosper.  Thank God for our dear governor.");
            }
        } else if (choice9410 === "clubman") {
            this.say("ummm?... whaa?... who is 'clubman'...");
        } else if (choice9410 === "fine gentleman" || choice9410 === "gentleman") {
            this.say("Are you a member of the aristocracy?  No... you're not worth my time.");
        } else if (choice9410 === "wizened dwarf" || choice9410 === "bearded dwarf" || choice9410 === "dwarf") {
            if (s.b_n[v_a] == "wizened dwarf") {
                this.say("Ho up, laddybuck!  A couple of things ye might want to know before ye proceed");
                this.say("any further.  First off, there're some of my kin in these here woods who're a");
                this.say("good sight younger and less peaceable than I am.  They're good lads, but they");
                this.say("can be a trifle hotheaded at times - some of 'em may even try to kill ye.  If");
                this.say("ye give 'em a good beating the first time round, though, they should leave ye");
                this.say("alone in the future- hotheaded they may be, but any dwarf knows when he's met");
                this.say("his match.");
                this.say("Second thing... <shudder>... ye'll do well to keep an eye out for the Spindle");
                this.say("Giant.  Mostly keeps to his corner in the south-west of the woods, but he's");
                this.say("been known to wander a bit now and then...  Killed more of my kinsmen than I");
                this.say("care to think about, that one has.  If ye see him, I'd advise ye to turn");
                this.say("around the other way and run til yer legs give out.  That's what the rest of");
                this.say("us do.");
            } else {
                this.say("All us dwarves in this forest live in constant fear of the Spindle Giant.");
                this.say("He's been here ever since we can remember... which is a long way back.  No");
                this.say("one even tries to fight him anymore, too many of us have already died trying.");
                this.say();
                this.say("A hard blow with a blunt object is the only thing likely to shatter those");
                this.say("spindly legs of his... though you'd have a job hitting him, he's pretty quick.");
            }
        } else if (choice9410 === "governor foot" || choice9410 === "governor") {
            if (s.flags[3] == 0 && s.flags[17] == 0) {
                this.say("Good evening, citizen!  I'm afraid I can't talk much,");
                this.say("as I'm slightly busy at the moment, but you may rest");
                this.say("assured that I have the best interests of the town at");
                this.say("heart at all times.  Now excuse me please, there are");
                this.say("papers to be filed, alas...");
            } else if (this.InvOBJ("draught of paradise") == 0 && s.flags[17] == 0) {
                this.say("Get out... let an old man die in peace...");
            } else if (s.flags[17] == -1) {
                this.say("The threat of invasion from Ruehont looms from the west.");
                this.say("However, thanks to you I am healthy and strong again and");
                this.say("well enough to lead the troops into battle in our defense.");
            } else {
                this.say("What is this?  Surely that bottle in your hand is not");
                this.say("what it looks like?");
                this.say("Give governor Foot your draught of paradise? (y/n)");
                v_yn_str = await this.GetYN();
                if (v_yn_str == "y") {
                    this.say(concat(s.name, " - With my compliments, governor."));
                    await this.Pause(4);
                    this.say();
                    this.say("The governor takes the draught of paradise from your hand and drains");
                    this.say("it with one swallow.  A look of rapture creeps across his face. In");
                    this.say("seconds you can see his strength returning.");
                    await this.Pause(6);
                    this.say(
                        concat(
                            String.fromCharCode(34),
                            "Thank you, my son.  As we speak I feel stronger than ever.  Now",
                        ),
                    );
                    this.say(concat("let all of Ruehont tremble!", String.fromCharCode(34)));
                    await this.Pause(4);
                    this.say();
                    this.say("Cleric tendant: ring the town bell!  The other one this time!  The");
                    this.say("governor is healed!");
                    s.flags[3] = 0;
                    this.DelOBJ("draught of paradise");
                    this.CalcAllInv();
                    s.flags[17] = -1;
                    s.b[72] = 0;
                } else {
                    this.say(concat(s.name, " - Never!"));
                    await this.Pause(4);
                    this.say();
                    this.say("The governor lurches to his feet.");
                    this.say('"Fool!  I am the only person in this town keeping the armies of');
                    this.say("Ruehont at bay, and you would deny me the only treatment likely to");
                    this.say('be effective!  You are worse than a fool. You are a traitor!"');
                    this.say();
                    await this.Pause(8);
                    this.say("The governor rises from his place on the bed and reaches out");
                    this.say("for his sword.  In a delerium of fever, he raises it above");
                    this.say("his head and advances toward you.");
                    this.say();
                    await this.Pause(6);
                    this.say(
                        concat(
                            concat(String.fromCharCode(34), "Die, treasonous wretch!"),
                            String.fromCharCode(34),
                        ),
                    );
                    this.say();
                    await this.Pause(2);
                    this.say("Before he can reach you, however, his legs give out and he");
                    this.say("falls, smashing expensive china with his sword.  He does not");
                    this.say("get up.  He takes a last, gasping breath and then lays still.");
                    await this.Pause(7);
                    this.say();
                    this.say("Cleric tendant: ring the town bell!  The governor is dead!");
                    s.govdead = -1;
                    if (s.ass == 1) {
                        this.ink(5);
                        this.say("Assistant -- Uh-oh.");
                    }
                    s.b[19] = 0;
                    s.b[72] = 0;
                }
            }
        } else if (choice9410 === "cleric tendant" || choice9410 === "cleric") {
            this.say("Shhh!  The governor needs his rest, if he is to recover.");
        } else if (choice9410 === "bow maker") {
            this.say("Make yourself at home!  I've got bows, arrows... well, thats about it, I guess.");
            this.say("If you want to buy something please read the sign.");
        } else if (choice9410 === "harlan") {
            this.say("Greetings, I'm Harlan.  I am the greatest master of animals you will ever");
            this.say("meet.  If you want to buy animals, read the sign to see what types and prices");
            this.say('I have available.  Otherwise, if you want training for your pets, type "list".');
            this.say('If you want to get rid of unwanted animals, type "sell" and the name or species');
            this.say('of the pet.  For example, "sell wolf" or "sell Daisy".  The price you\'ll get');
            this.say("varies depending on the pet's species and level.");
            this.say('You can also type "heal" to have your pets\' hit points restored.  For');
            this.say('example, type "heal falcon" or "heal owl".');
        } else if (choice9410 === "beggar") {
            if (s.flags[8] == 0 && s.flags[9] == 0) {
                this.say("Could you afford me 10 gp of spare change? (y /n)");
                v_yn_str = await this.GetYN();
                if (v_yn_str == "y") {
                    if (s.gp < 10) {
                        this.say("You don't have that.");
                        return;
                    }
                    this.say("Hey, thanks!");
                    s.gp = s.gp - 10;
                    s.flags[8] = -1;
                } else {
                    this.say("Generosity is a virtue.");
                }
            } else if ((s.flags[9] == 0 && s.flags[8] == -1) || (s.flags[9] == -1 && s.flags[8] == 0)) {
                if (s.flags[9] == 0) {
                    this.say("Oh, right, you gave me ten bucks, didn't you?  I owe you something in");
                    this.say("exchange.  I will share some of my knowledge with you:");
                    this.say("This whole area was once a part of Adilon.  There were houses, shops, all");
                    this.say("kinds of things here.  Then about a hundred years ago a violent civil war");
                    this.say("broke out, and the whole town was burned to the ground.  They just never");
                    this.say("got around to rebuilding this part.");
                    await this.Pause(11);
                    this.say("Hey, I'll bet you didn't know I used to be a history professor?  For");
                    this.say("another $20 I can tell you the way to paradise, as according to Heron the");
                    this.say("ancient scholar.");
                } else {
                    this.say("You want to hear about the way to paradise now?");
                    this.say("If you've got 20 gold, my offer still stands.");
                }
                this.say("Pay 20gp?  (Y/N)");
                if ((await this.GetYN()) == "y") {
                    s.gp = s.gp - 20;
                    this.say("Alright, here's what you need to know:");
                    this.say("  According to Heron, paradise is actually quite close by.  Closer than");
                    this.say("you would guess, in fact, but not easy to get to.  The nearest entrance ");
                    this.say("is somewhere in our very own town.  The exact location is lost, most");
                    this.say("unfortunately - but, there may still be a way to find it.  I will tell");
                    this.say("you about that, too.");
                    await this.Pause(10);
                    this.say("  This is just something I dug up in the ancient scrolls when I was a");
                    this.say("young doctorate student, understand.  The text was incomplete, but here's");
                    this.say("what I learned from it:");
                    this.say("  To start with you are going to have to go to the mushroom forest and");
                    this.say("find yourself a nice dwarf mushroom.  They aren't too common, but look");
                    this.say("hard enough and you are sure to find one laying around somewhere.  Next");
                    this.say("you need a good flask of wine, probably from the grocer's downtown, and a");
                    this.say("beaker of special brewing acid from the magic store.  All this is going");
                    this.say("to make you a potion which will put you into a special magical trance,");
                    this.say("where hopefully a vision will appear and tell you where the entrance to");
                    this.say("paradise is.  The real potent ingredients here are the mushroom and the");
                    this.say("wine - the acid is just to act as a sort of catalyst.  In fact the");
                    this.say("mushroom by itself is good for some minor insights, but for the kind of");
                    this.say("genuine spiritual illumination you need, it's going to take a much more");
                    this.say("powerful dose.");
                    this.say("More, press a key...");
                    await this.GetKey();
                    this.say();
                    this.say("  OK... now, once you have the mushroom, the wine, and the acid, find a");
                    this.say("big steel mixing pot and mix them all together.  You should end up with");
                    this.say("a blue, translucent liquid which you can store in a flask.  This is known");
                    this.say("as the 'Druaght of Visions'.  It was well known to the ancients.  Before");
                    this.say("you drink it, make sure you are in a safe place.  You might wander around");
                    this.say("without noticing it while you are in the trance, and you wouldn't want");
                    this.say("to get killed or anything...");
                    this.say("Here - I'll jot down all this on this scrap of parchment, just in case");
                    this.say("you forget.");
                    await this.CreateOBJ(-1, "parchment");
                    this.ink(2);
                    this.say("--Recieved parchment--");
                    this.ink(0);
                    this.say("More, press a key...");
                    await this.GetKey();
                    this.say();
                    this.say("  Once you locate the right entrance, you should be able to step through");
                    this.say("into Benconovic, which is a little village just west of paradise itself.");
                    this.say("From there it should be an easy journey down to the crossroad of skulls.");
                    this.say("Once you find the crossroads, just head east, through the gate, and you're");
                    this.say("there.  I should tell you though, according to Heron there is a monster");
                    this.say("of some kind guarding the entrance.");
                    this.say("  But keep in mind, this is all just research and speculation on my part.");
                    this.say("I have no idea whether it will actually work or not.  Thanks for the $20!");
                    s.flags[8] = -1;
                    s.flags[9] = -1;
                } else {
                    this.say("Alright, suit yourself...");
                    s.flags[8] = 0;
                    s.flags[9] = -1;
                }
            } else if (s.flags[9] == -1 && s.flags[8] == -1) {
                this.say("You've given me enough.  Get out!");
            }
        } else if (choice9410 === "peasant man" || choice9410 === "bill") {
            if (v_a == 39) {
                if (s.hilev > 20) {
                    this.say("Are you all right, man?  Your eyes look kind of funny...");
                } else if (s.flags[3] == 0) {
                    this.say("I'm working as hard as I can, to make this town run");
                    this.say("It would be nice to get paid for it, but that wouldn't be fair, would it?");
                    this.say("economic stability");
                    this.say("Would you guess it?  I write Haikus in my spare time.");
                } else {
                    this.say("Heard tell the governor was sick");
                    this.say("Wish I could say I cared, but what's he ever done for me?");
                    this.say("voice of the people");
                    this.say('Economy of this town is so damn "stable" there hasn\'t been');
                    this.say("a job opening in three years.");
                }
                if (s.b_n[v_a] == "peasant man") {
                    this.say("Name's Bill, by the way.");
                    s.b_n[v_a] = "Bill";
                }
            } else if (v_a == 51 && s.n != "bill") {
                if (s.flags[3] == 0 || s.hilev > 20) {
                    this.say("Out of my way, please, I'm busy.");
                } else if (s.b_t[51] == 0) {
                    this.say("The governor's sick, you know.  Too bad no one around here knows anything");
                    this.say("about medicine.  Actually there was an old sage in town once who might");
                    this.say("have been able to help, but he gave up the scholarly life and went up north");
                    this.say("to the ruins to become a beggar.  Who can say why.  He may still be alive");
                    this.say("up there, but I couldn't tell you for sure...");
                    if (s.ass == 1) {
                        this.ink(5);
                        this.say();
                        this.say("Assistant -- may be you should find this old scholar...");
                    }
                }
            }
        } else if (choice9410 === "peasant woman") {
            if (v_a == 40) {
                if (s.flags[3] == 0 || s.hilev > 20) {
                    this.say("Excuse me, pardon me, I have lots of work to do.");
                } else {
                    this.say("Have you heard about the governor?  Dreadful news, isn't it?");
                    this.say("I heard he might be dying...");
                }
            } else if (v_a == 41) {
                if (s.flags[3] == 0 || s.hilev > 20) {
                    this.say("Beautiful day out, isn't it?  I'm thinking of heading to the beach soon.");
                } else {
                    this.say("You've heard about the governor, haven't you?  Of course you have.");
                    this.say("I suppose my old aunt the herbalist will be wanting to get involved.");
                    this.say("She really shouldn't, though, she's much too old to be off hunting");
                    this.say("after potions.");
                }
            }
        } else if (choice9410 === "peasant child") {
            if (s.flags[3] == 0) {
                this.say("My parents said I shouldn't talk to strangers...");
            } else if (s.hilev > 20) {
                this.say("Hehe!  You're funny, mister.  What's wrong with your eyes?");
            } else {
                this.say("If the governor is sick, why doesn't someone ask my grandma");
                this.say("what to do?  She's a great herbalist.  She lives on the north");
                this.say("side of Ebon street, just past the well.");
            }
        } else if (choice9410 === "errand girl") {
            if (s.b_t[8] == 1) {
                if (s.b_a[8] == "wander") {
                    this.say("Hey, I've been looking for you.  I ate that mushroom, and I had this");
                    this.say("crazy dream...  You were in it.  You were fighting demons and things, and");
                    this.say("you had this glowing sword.  Actually no, it wasn't a sword, it was a");
                    this.say("pitchfork or something.  Anyway this Voice kept talking, but I couldn't");
                    this.say('tell what it was saying.  Then it said really clearly, "go north, go');
                    this.say('north, go north," three times, like that.  Then I pretty much woke up.');
                    this.say();
                    this.say("Sorry if I just wasted your time, but I heard people have visions sometimes,");
                    this.say("so I thought maybe it meant something.  Maybe not though, I don't know.  Anyway,");
                    this.say("thanks for the 'shroom, but I think that's the last one I'm going to eat for a");
                    this.say("while.");
                    s.b_t[8] = 2;
                } else {
                    this.say("Thanks for the mushroom, mister.  Haven't got around to eating it");
                    this.say("yet, I'll let you know when I do...");
                }
            } else if (s.b_t[8] == 2) {
                if (this.InvOBJ("razortine") > 0) {
                    this.say("Whoa!  That's the pitchfork from my dream, isn't it?  How did you");
                    this.say("find it?  So that was real?  But that means...");
                    this.say("...I think I'm going to sit down for a while.");
                    s.b_t[8] = 3;
                    s.b_a[8] = "sitting";
                } else if (s.flags[3] == -1 && s.govdead == 0 && s.flags[17] == 0) {
                    this.say("Hey... good luck saving the governor.  And take it easy on those");
                    this.say("'shrooms, ok?");
                } else {
                    this.say("Live long and prosper, friend.");
                }
            } else if (s.b_t[8] == 3) {
                if (s.b_a[8] == "sitting") {
                    this.say("Don't worry about me, I'm just sitting out this headache.");
                    this.say("I mean... that was REAL?");
                } else {
                    this.say("I'm glad you found the pitchfork... razortine, huh?  Hope it");
                    this.say("helps you out.  No more mushrooms for me though, all right?");
                    s.b_t[8] = 4;
                }
            } else if (s.b_t[8] == 4) {
                this.say("How's everything?  Yeah, peachy.  See you around, right?");
            } else if (s.hilev > 20) {
                this.say("I've got to get me some of whatever you're on.");
                if (this.InvOBJ("mushroom") == 0) {
                    this.say(concat(s.name, " - sorry, I'm all out..."));
                } else {
                    this.say("Give errand girl a mushroom? (y/n)");
                    v_yn_str = await this.GetYN();
                    if (v_yn_str == "n") {
                        this.say("Oh... well, that's all right then...");
                    } else {
                        this.DelOBJ("mushroom");
                        this.say("Oh ho, thank you, sir!  Rest assured I'll put this to good use.");
                        s.b_t[8] = 1;
                        s.b_a[8] = "wander/wait";
                    }
                }
            } else if (s.flags[3]) {
                this.say("These are heady times, mister... I wouldn't want to be in your shoes.");
            } else {
                this.say("Morning.  Nice day out.  Have a good one.");
            }
        } else if (choice9410 === "peasant worker") {
            if (s.flags[3]) {
                this.say("");
            } else {
            }
        } else if (choice9410 === "street sweeper" || choice9410 === "sweeper") {
            if (s.flags[3] == 0) {
                this.say("Hello, nice day out.");
            } else {
                this.say("The governor is sick... it's terrible, isn't it?");
            }
        } else if (choice9410 === "old man") {
            this.say("You have no idea, youngun.  No idea whatsoever.");
        } else if (choice9410 === "seamstress") {
            this.say("Good afternoon, sir!");
        } else if (choice9410 === "bookkeeper") {
            this.say("You want to buy something?  Read the sign.");
        } else if (choice9410 === "blacksmith") {
            this.say("Good day, mate.");
            this.say("Take a look at the sign, you'll see what I have to offer.");
        } else if (choice9410 === "grocer") {
            this.say("I sell food.");
        } else if (choice9410 === "cashier") {
            this.say("cashier -- Don't ask me, I just work here.");
        } else if (choice9410 === "mr. higgins" || choice9410 === "higgins") {
            this.say("Thank god i'm back in the pawnshop now, where I belong!");
            this.say("If you have any extra weapons or anything, I'll be glad to take them off");
            this.say("your hands.");
        } else if (choice9410 === "potions dealer") {
            if (s.flags[20] == 0) {
                this.say("I am a dealer of potions and magic.  I work out here in the ruins to");
                this.say("avoid the taxes of the city, which are very high.  Because I don't have");
                this.say("this expense, I can give you better prices on many things than the city");
                this.say("dwellers will.");
                this.say('If you want to see my list of items for sale, type "list".');
                await this.Pause(6);
                this.say("Right now I am a bit short on ingredients for my potions.  Would you");
                this.say("like a job gathering wild mushrooms for me in the forest?  If so I");
                this.say("would pay you 25 gold per mushroom.  Believe me, you won't find a better");
                this.say("price.  I'll also buy sritzer hairs for 15 gold apiece.");
                s.flags[20] = -1;
            } else {
                this.say("Have you got any mushrooms for me?  Remember, I pay 25 gold apiece.");
                this.say('To sell them to me just type "sell mushroom".  To sell spritzer');
                this.say('hairs, type "sell spritzer hair".  I\'ll pay 15 gold for those. Any');
                this.say("other items of a magical nature that you've got, I may or may not");
                this.say("be interested in.  We'll have to go on a case-by-case basis.  If");
                this.say('you want to see my list of items for sale, type "list".');
            }
        } else if (choice9410 === "farmer man" || choice9410 === "farmer") {
            if (s.flags[10]) {
                this.say("Salutations, my boy!  You know you're as welcome here as if you were my own");
                this.say("son.  If you've come back for some more of that fine barely mead, speak to my");
                this.say("wife.  I'm sure she'll be more than happy to oblige.");
            } else if (s.flags[11]) {
                this.say("Come closer, boy... do my eyes decieve me?  Ain't you the one who exterminated");
                this.say("all them barely moas for us, then made off with our last reserves of cash?");
                this.say("Well, you have my undying gratitude and all for what you done with them barley");
                this.say("moas, but that money... well, I don't mind telling you I think my wife was a");
                this.say("fool to offer it to you, and you was a real bastard to accept.  That was our");
                this.say("life savings, son!");
            } else if (s.b_n[115] == "x" && s.b_n[116] == "x" && s.b_n[117] == "x" && s.b_n[118] == "x") {
                this.say("Praise Heaven for you, son!  Them dang Barley Moas were eating us alive!  Ain't");
                this.say("there anything we can do to repay you?");
            } else {
                this.say("Howdy, son.  You'll have to forgive me if I ain't too friendly to a guest, but");
                this.say("I'm a bit distraught. You can speak to my wife if you want to hear about it,");
                this.say("she's the real talker in this household.");
            }
        } else if (choice9410 === "farm wife" || choice9410 === "wife") {
            if (s.flags[10]) {
                this.say("Why look!  It's our absolutely favorite customer.  Would you like some more");
                this.say("barely mead?  We've got heaps of it in the cellar.  (Y/N)");
                v_yn_str = await this.GetYN();
                if (v_yn_str == "y") {
                    this.say("Here you are, dear.  And if you ever need more, don't hesitate to call!");
                    this.ink(2);
                    this.say("--recieved barley mead");
                    await this.CreateOBJ(-1, "barley mead");
                } else {
                    this.say("No?  Well, anytime, then.  I must be off now, I've got some brewing to do.");
                }
            } else if (s.flags[11]) {
                this.say(
                    concat(
                        concat("My, my, look who it is!  It's that bold young ", s.class),
                        " who saved our crops.",
                    ),
                );
                this.say("Have you spent that 200 gp you took from us yet, dear?  I hope you do well with");
                this.say("it - it was our life savings, after all.");
            } else if (s.b_n[115] == "x" && s.b_n[116] == "x" && s.b_n[117] == "x" && s.b_n[118] == "x") {
                this.say("You saved us!  Thanks to you our crops should be enough to last us until the");
                this.say("next harvest.  Here, take this money - surely it is the least we can do for you?");
                this.say("-- farm wife offers you 200gp.  Accept? (y/n)");
                v_yn_str = await this.GetYN();
                if (v_yn_str == "y") {
                    this.say("Here, take it - it's the last of our money, but you have saved our crops.");
                    this.ink(2);
                    this.say("--recieved 200 gp");
                    s.gp = s.gp + 200;
                    if (s.ass == 1) {
                        this.ink(5);
                        this.say("Assistant -- Accepting that money may have been a slight breach of courtesy -");
                        this.say("          -- but hey, it's 200 bucks!");
                    }
                    s.flags[11] = -1;
                } else {
                    this.say("No?  Well, take something at least.  How about this nice flask of barley mead?");
                    this.say("And come back anytime if you want some more.");
                    this.ink(2);
                    this.say("--recieved barley mead");
                    await this.CreateOBJ(-1, "barley mead");
                    s.flags[10] = -1;
                }
            } else {
                this.say("-sniff- oh, pardon me, it's just the woes of an old farmstead that i'm crying");
                this.say("over.  I don't suppose you want to hear about it, do you?");
                this.say("Hear about the old farm wife's troubles? (y/n)");
                v_yn_str = await this.GetYN();
                if (v_yn_str == "y") {
                    this.say();
                    this.say("Oh, it's these -sniff- dang barley moas that are the trouble.  I'd never heard");
                    this.say("a word about them before last Thursday, but from the way they have devestated");
                    this.say("our crops I know they must be among the most vile, avaracious pests in God's ");
                    this.say("creation.  Just since Thursday, a third of our crops have been lost.  In another");
                    this.say("few days, we won't have enough grain to last through the winter.  Oh, can't you");
                    this.say("help us?  I would pay dearly if you could.");
                } else {
                    this.say("No... didn't think so...");
                }
            }
        } else if (choice9410 === "wise man") {
            this.say("Ahh.. greetings to you, traveler.  It is lonely here, out at the far reaches of");
            this.say("the road.  I have not seen another person in ages.  But, although I have been");
            this.say("solitary for nearly as long as I remember, I still recall how to speak and I");
            this.say("have a story to tell you, if you will listen.");
            this.say("Would you like me to tell you of my travels?  (Y/N)");
            if ((await this.GetYN()) == "y") {
                this.say();
                this.say("It all began long ago, eons it seems, when I was only a young lad. I remember...");
                this.say("I was nothing but the son a poor farmer, seemingly doomed to a life of hard work");
                this.say("and toil in the fields, but my heart was filled with adventurousness, and I");
                this.say("contrived to escape from my home and set off down the Eastern Highway.  For");
                this.say("several days I snuck food from the dinner table and packed it away in a rucksack");
                this.say("which I hid under my bed.  When at last I departed my ration still amounted to");
                this.say("little more than three full meals, but my overboiling optimism would scarcely");
                this.say("allow me to pack more.  Always, in my youth, I was a staunch optimist.  Every time");
                this.say("I pitted my wits against those of the cup-shuffled at the marketplace, I was sure");
                this.say("that this was the time I'd finally beat him - although experience had proven me");
                this.say("wrong on this point again and again.  Likewise, the day I set off in search of");
                this.say("paradise, I believed absolutely that I would reach my goal within three days, all");
                this.say("despite the factual knowledge that at least a dozen men from our town had already");
                this.say("perished in pursuit of the same goal.");
                this.say("More, press a key...");
                await this.GetKey();
                this.say();
                this.say("It was no less than paradise I sought. From my readings in the towns library");
                this.say("I had learned much, and I believed that I knew the exact location of the land");
                this.say("that I looked for.  The chronicles of Heron told me all that I needed to know:");
                this.say("Paradise lay to the east, down the highway past the forest of mushrooms, the");
                this.say("mountains, the tangled swamp, and finally past the tiny village of Benconovic,");
                this.say("just west of the crossroad of skulls.  From Heron I also learned of the monster");
                this.say("that had been set in place at the gates near the beginning of time, to guard");
                this.say("paradise from those who would enjoy its benefits undeservedly.");
                this.say("More, press a key...");
                await this.GetKey();
                this.say();
                this.say("Before I left I spent most of a day locked away in the cellar, carefully brewing");
                this.say("the potion that I knew from my studies I would need to overpass the magical");
                this.say("barrier between our world and that of Benconovic. I had gathered the ingredients");
                this.say("weeks in advance, often in the middle of the night.  As I stirred the liquid in");
                this.say("the old cauldron I was using, it began to froth and sparkle.  Finally it settled");
                this.say("down to a vibrant, poisonous-looking blue translucency, and I knew it was ready.");
                this.say("More, press a key...");
                await this.GetKey();
                this.say();
                this.say("One of the few things I carried in my sack of provisions was an old sword of my");
                this.say("father's, a family heirloom which had hung over the mantle in our home since");
                this.say("long before I was born.  With this I planned to slay the monster and gain access");
                this.say("to paradise.  It is all I can do now to recall the brashness - the absolute,");
                this.say("utter foolishness which possessed my mind in those days.  I was so young!  I");
                this.say("knew nothing at all, yet, of the world or my place in it.  I could not guess");
                this.say("what would befall me at the end of this road.  But listen, and I will tell you,");
                this.say("so that perhaps you can avoid my fate.");
                this.say("More, press a key...");
                await this.GetKey();
                this.say();
                this.say("I waited until midnight, then snuck off into the road without alerting my");
                this.say("family.  Before one o'clock had passed, I stood hesitating at the precarious");
                this.say("dead end of the Eastern Highway.  I knew that if I drank the potion and it did");
                this.say("not work as I hoped, I would end up stumbling into the endless meadow ahead of");
                this.say("me, where the grass grew twenty feet high and thick as a broom-tuft, and from");
                this.say("which I might never escape.  It was with some trepidation that I drank the");
                this.say("draught I had prepared.  But almost the moment the thin blue liquid touched my");
                this.say("lips, all caution vanished as ludicrous color exploded around me.  North became");
                this.say("south, up became down, and I was upended from all sides with the most profound");
                this.say("and bludgeoning visions.  No longer sure of where I was or which direction I");
                this.say("meant to go, I stumbled forward, by some miracle managing to choose the right");
                this.say("course and head east.  Soon afterward I fell over an obstacle in the road, and");
                this.say("lay there unmoving for some part of an hour until the visions began to subside.");
                this.say("It was still dark then, and the blue liquid had sapped much of my strength, so");
                this.say("I lay back again and slept until morning.  When I finally awoke, I was in ");
                this.say("Benconovic.");
                this.say("More, press a key...");
                await this.GetKey();
                this.say();
                this.say("Benconovic, to me, was almost like paradise itself, so wondrous and foreign it");
                this.say("all seemed.  But delightful as the little village was, I still chastened to come");
                this.say("to the end of my journey.  So of course I was dismayed and terrified (as indeed");
                this.say("you must also have been) to find the fearsome decapod in his burning crater bar-");
                this.say("ring the way onward.  Now some of my bravado left me; however sure I still was");
                this.say("that I could defeat the monster of paradise, I did not dare face this ten-legged");
                this.say("fiend alone.  Since there was no one in the town brave or foolish or strong en-");
                this.say("ough to help me, I knew that I must find another way past.  Here luck seemed to");
                this.say("be with me.  When I inquired around the town, I learned in secret from one of");
                this.say("the villagers that there was a hidden cave extending under the decapod's crater");
                this.say("and on to the road on the other side.  I could be guided through this, she said-");
                this.say("for a price.  Gladly it was that I parted with the last of the coins I had");
                this.say("brought with me, and with a light heart that I braved the gloomy caves of Ben-");
                this.say("conovic.  You must understand - I was on my way to paradise!  What could");
                this.say("possibly depress me?");
                this.say("More, press a key...");
                await this.GetKey();
                this.say();
                this.say("At last I was at the far end of the highway, the roaring drone of the decapod");
                this.say("far behind me.  I came now to the crossroad of skulls, the very same place where");
                this.say("I sit now.  In those days the pile of skulls here was fresh and tall, and some");
                this.say("of them were still rotting.  The stench was horrific.  But it did very little to");
                this.say("dampen my high spirits.  Consulting the notes I had brought with me for");
                this.say("guidance I saw that from here I must continue east.  I set forth boldly on the");
                this.say("path towards paradise.");
                this.say("More, press a key...");
                await this.GetKey();
                this.say();
                this.say("The path began as a simple dirt road, and then, as I moved farther along it,");
                this.say("changed to cobblestones.  A most heavenly and delightful music filled the air, ");
                this.say("dancing at the edge of hearing like something vaporous and intoxicating.  At");
                this.say("first, it gave rise to my spirits, but slowly, as I listened further, I began");
                this.say("to detect a subtle discord to the cosmic strains, something deadly and under-");
                this.say("mining, a subtlest hint of death.  For the first time I felt afraid.  I almost");
                this.say("backed away, fled down the eastern highway again and through the caves, back to");
                this.say("where I had come from. At that point I could almost have given in to the impos-");
                this.say("sibility of my quest and returned home.  But I had been acting and feeling bold");
                this.say("for so long that it had grown into a habit, and I had come an awfully long way");
                this.say("in order to get where I was.  So squaring my shoulders and drawing my sword, I");
                this.say("opened the gate and stepped heroically forward into the most amazing place I");
                this.say("had ever laid eyes on.  I was in paradise, I tasted the very breath of the");
                this.say("gods - but oh, the monster they had set to guard it!");
                this.say("More, press a key...");
                await this.GetKey();
                this.say();
                this.say("The monster was horrific.  I cannot describe her.  All that I can say is that if");
                this.say("I every believed that I would slay that awful creature, every such hope vanished");
                this.say("in the very instant I first beheld her awesome visage.  Her soft and horrible");
                this.say("humming; the glancing slice of her terrible scythe... I was incredibly lucky to");
                this.say("escape with my life.  All the gods must know that I should certainly have died");
                this.say("in that moment... but for some reason, I was spared.  Barely alive, I was cast");
                this.say("from the gates onto the cobblestone path outside.  ");
                this.say("More, press a key...");
                await this.GetKey();
                this.say();
                this.say("My strength was broken, and I knew that I would never fully heal.  Worse yet, I");
                this.say("was now unquestionably barred from paradise forever.  Still, I hoped at least");
                this.say("that I might return to old home and to my family now to live out my life as a");
                this.say("farmer.  I was somewhat weaker of body than I had been, but surely all the wiser");
                this.say("for my experience in the great lands east of Adilon.  I must still have some");
                this.say("contribution to make somewhere, if not as a hand on the farm, then perhaps in");
                this.say("one of the intellectual establishments.  The knowledge I had gained in travel-");
                this.say("ing was considerable.  But it was not to be.");
                this.say("More, press a key...");
                await this.GetKey();
                this.say();
                this.say("When I returned down the road to where the cave had been, I found my way home");
                this.say("barred by an insurmountable wall of sheer, solid rock.  The entrance of the");
                this.say("cave I sought was no where to be found.  In vain, I searched for weeks, but in");
                this.say("the end I had no choice but to give up.  The path from the village, I reasoned,");
                this.say("must have been blocked by a landslide, or else only openable by magic from the");
                this.say("opposite side.  In despair I returned to this crossroads, planning to end my");
                this.say("life with a swift thrust of my father's old sword.  My skull would join the");
                this.say("others in the pile, and would rot as surely as they had.  A future traveler");
                this.say("down this same road might someday see my desiccated skeleton with this sword");
                this.say("poking sharply through the ribs and perhaps surmise the utter destitution that");
                this.say("must have caused my suicide, while I was nearly on the doorstep of paradise");
                this.say("itself.  Perhaps he would even turn back before it was too late and be saved");
                this.say("from his own folly.  It was with this hope that I drew the sword to my heart");
                this.say("and prepared to die.  But from this, too, I was deterred.");
                this.say("More, press a key...");
                await this.GetKey();
                this.say();
                this.say("As I raised the sword to my breast, a vision overtook me.  I saw myself");
                this.say("standing tall, hand raised in victory, gloriously alive.  I could not make");
                this.say("head nor tail of it, but the vision persisted, and when at last it subsided");
                this.say("I found that the sword lay at my feet, unused.  Each time since then that");
                this.say("I have tried to end my miserable existence, the same thing has happened.");
                this.say("Just as I was once spared from the monster at the gate of paradise, so I");
                this.say("have repeatedly been spared, unwillingly, from myself.  So I have grown");
                this.say("old here, never eating, never sleeping, sustained by the distant echoes of");
                this.say("the music that I fancy I can still hear, blowing from the east.  From so");
                this.say("far away it is impossible to detect the terrible undertones that once so");
                this.say("frightened me, and the music, sweeter now than when I first heard it, has");
                this.say("kept me alive.  For fifty years I have sat here, kept company by nothing");
                this.say("and no one, never dreaming, never hoping for anything.  Only that distant");
                this.say("music has brough me any joy in all these years.");
                this.say("More, press a key...");
                await this.GetKey();
                this.say();
                this.say("My only possible purpose now, I have reasoned, is to stay here, watching,");
                this.say("guarding, preventing other young fools such as I once was from throwing away");
                this.say("their own lives to a vain, impossible hope.  The monster will not spare");
                this.say("another soul, I know that. Lately I have felt the feeble thread of my life");
                this.say("beginning to slip away, and I know that I will not be here to warn for much");
                this.say("longer.  So I have made this sign, and posted it for all to see and read");
                this.say("after I am gone.  Read it and take heed!  As you value your life, stay");
                this.say("away from the east!");
            }
        } else if (choice9410 === "villager man") {
            if (s.desc[s.b[v_a]] == "Cougar Forest") {
                this.say("Praise Jupiter!  I am sooo lost...");
            } else if (s.b_n[113] != "x") {
                this.say("Foolish traveler!  You will never find paradise.  You");
                this.say("should have stayed home and looked after your knitting!");
            } else if (s.b_n[114] != "x") {
                this.say("You may have beaten the decapod, traveler, but the monster");
                this.say("of paradise is unconquerable!  Go home!");
            } else {
                this.say("You amaze us, traveler!  You are welcome to our village!");
            }
        } else if (choice9410 === "villager woman") {
            if (s.b_n[113] != "x") {
                this.say("Can I offer you hospitality?  The customs of our tribe");
                this.say("tell us that a man's last meal should be a good one.");
            } else if (s.b_n[114] != "x") {
                this.say("Was the monster of paradise too much for you?  Do not worry -");
                this.say("there are plenty of clubmen for you back home, I'm sure.");
            } else {
                this.say("The lemon of paradise!  It should be wonderful in a salad,");
                this.say("don't you think?");
            }
        } else if (choice9410 === "plains warrior" || choice9410 === "warrior") {
            if (s.b_n[113] != "x") {
                this.say("The way to the east looks very dangerous.");
                this.say("I do not dare go onward myself.  If you");
                this.say("continue, you are braver than I.");
            } else if (s.b_n[114] != "x") {
                this.say("You impress me, traveler!  Only conquer the monster");
                this.say("of paradise and I shall bow down and worship you.");
            } else {
                this.say("Hail to you, great hero!");
            }
        } else if (choice9410 === "plains chief" || choice9410 === "chief") {
            if (s.flags[15] == 0) {
                this.say("You are just in time, traveler!  My cousins and I have");
                this.say("been boring ourselves stiff.  In another minute we would");
                this.say("have gone mad and eaten each other!");
                this.say("<There is more to this, press a key...>");
                await this.GetKey();
                this.say();
                this.say("I know a way that you can help us.");
                this.say("In this village we have a little game.  It is called");
                this.say('"pin the traveler\'s head to the ground with a tent peg".');
                this.say("It's very fun.  Do you want to play?  (y/n)");
                v_yn_str = await this.GetYN();
                this.say();
                if (v_yn_str == "y") {
                    this.say("Excellent!", 1);
                } else {
                    this.say("Too bad!", 1);
                }
                this.say("  Here is how the game works...");
                this.say("First, you put on this blindfold.  Then, we take your");
                this.say("weapons, armor, and pets, and put them in a bag for");
                this.say("safe keeping.  Then I get blindfolded, and we fight.");
                this.say("If you win, you get to keep the blindfold.  If I win,");
                this.say("then we see how this game gets its name!  Still want");
                this.say("to play?  (y/n)");
                v_yn_str = await this.GetYN();
                this.say("Great!  Let's begin.");
                v_stwn_str = s.wn;
                s.wn = "fist";
                v_stw2n_str = s.w2n;
                s.w2n = "fist";
                v_star_str = s.acn;
                s.acn = "";
                this.Weapon(-1);
                this.Weapon(0);
                this.Armor();
                s.blind = -1;
                s.flags[14] = -1;
                await this.Fight(67);
                s.b_n[67] = "plains chief";
                s.b[67] = 138;
                s.b_a[67] = "";
                await this.CreateOBJ(-1, "blindfold");
                s.acn = v_star_str;
                s.wn = v_stwn_str;
                s.w2n = v_stw2n_str;
                this.Weapon(-1);
                this.Weapon(0);
                this.Armor();
                this.ink(0);
                this.say(" -- Chief -- That was quite a fight, traveler!  You may keep");
                this.say("          -- the blindfold!");
                s.blind = 0;
                s.flags[15] = -1;
                if (s.ass == 1) {
                    this.ink(5);
                    this.say("Assistant -- If you ever want to be blind again, for whatever reason,");
                    this.say("          -- type 'wear blindfold'.");
                }
            } else {
                this.say("All right, I admit it!  You are a");
                this.say("very good fighter, traveler!");
            }
        } else if (choice9410 === "forest custodian" || choice9410 === "custodian") {
            this.say("Welcome to my home, traveler!");
            this.say("Be warned, the cougars in this forest are very dangerous.  You would do");
            this.say("well to go armed.");
        } else if (choice9410 === "fugitive thief" || choice9410 === "thief") {
            this.say("Please, don't turn me in!  I only did it to pay for my grandmother's surgery!");
        } else if (choice9410 === "archibald") {
            if (s.flags[3] == 0) {
                this.say("Well hello there young person!  If you're interested in training please");
                this.say("read my sign, which I had carved by a woodcarver.  It will tell you about");
                this.say('the "other" classes I teach.  Otherwise feel free to have a cookie.');
            } else {
                this.say("I'm so distraught to hear about the governor.  He's usually such a healthy");
                this.say("man.  It's too bad that old herbalist woman isn't around anymore.  She'd");
                this.say("probably able to help.  You know actually she might still be around someplace.");
                this.say("Was it Ebon street she used to live on?  I'm not sure.  I went to her a couple");
                this.say("of times for lung remedies years ago before I quit smoking.  They worked very");
                this.say("well. You know, I think she had a grandchild a while back too.  Yes, the more I");
                this.say("think of it the more I realize she's probably still alive.  You should find her.");
                this.say("Her grandchild probably knows where she lives.  Anywho...  about this thing...");
            }
        } else if (choice9410 === "tiptree") {
            if (s.flags[18] == 0 && this.InvOBJ("ring of power") == 0) {
                this.say("I'm very busy... read the sign and get back to me, please.");
            } else if (s.flags[18] == 0 && this.InvOBJ("ring of power") == 1) {
                this.say("My God! Is that what I think it is? Could I see that ring");
                this.say("you're wearing, please?");
                this.say("Show Tiptree your ring? (y/n)");
                v_yn_str = await this.GetYN();
                this.say();
                if (v_yn_str == "y") {
                    this.say("It is!  It's the ring of power! I haven't seen this in years...");
                    this.say("It was made by my old teacher, Maynard Rose, one of the greatest");
                    this.say("sorcerors of our time.  He lost it while on a fishing trip.  Soon");
                    this.say("afterwards he left town to become a hermit.  I have no idea where");
                    this.say("he is now or if he's even still alive.  That ring, though... I");
                    this.say("never thought I'd see it again.  It increases the power of any spell ");
                    this.say("you cast by half.  And all you have to do is wear it, like you're ");
                    this.say("doing now.  Make good use of it, it's quite a treasure.");
                    this.say();
                    this.say("One more thing... if you ever come across a man named Maynard Rose in");
                    this.say("in your travels, let me know, would you?  I'd really like to see my ");
                    this.say("old teacher again.");
                    s.flags[18] = -1;
                } else {
                    this.say("Well, all right... Most unusual though...");
                }
            } else {
                this.say(
                    concat(concat("Good afternoon, ", s.name), ".  I trust you're putting that ring to good use?"),
                );
            }
        } else if (choice9410 === "rex" || choice9410 === "rex the fighter") {
            this.say("I can kill a man with one blow... I can break boards with my eyeballs.");
            this.say("Don't mess with me.");
        } else if (choice9410 === "peasant elder") {
            if (s.flags[3] == 0) {
                this.say("You don't need my help yet.  But, being very old, I can see");
                this.say("into the future a little ways and I believe you will be back");
                this.say("to see me soon.  Call on me again if you hear any news about");
                this.say("the governor.");
            } else if (s.flags[6] == 0) {
                this.ink(2);
                this.say("Old peasant woman looks up from her knitting...");
                await this.Pause(2);
                this.ink(0);
                this.say("Oh, hello, young one.");
                this.say("I am old and have lived a long time.  Once, in my youth, I");
                this.say("might have gone out myself to try to do battle with Ruehont.");
                this.say("Now I am very old and can scarcely hobble over to my bed at");
                this.say("night, let alone swing a sword.  But there may still be a way");
                this.say("that I can help the younger generation.  Listen carefully...");
                this.say("More, press a key...");
                await this.GetKey();
                this.say();
                this.say("When I was a girl I studied with my grandmother, the old");
                this.say("herbalist.  She tought me many things: how to set a broken");
                this.say("bone, how to heal a knife wound, how to bait a trap for");
                this.say("cougars, and many more.  But, she also handed down to me");
                this.say("a recipe that had been in our family since ancient times.");
                this.say("More, press a key...");
                await this.GetKey();
                this.say();
                this.say("It is the recipe for the draught of paradise, reputed to cure");
                this.say("all the ailments of man with a single swallow.  I bequeathed");
                this.say("it to my own daughter years ago, but alas, she shows little");
                this.say("interest in herbalism or the clerical arts, and I fear the");
                this.say("family secret will die with me.  It might still be some use");
                this.say("to someone, however.  Here, I have kept a copy of the recipe");
                this.say("through all these years.  Take it.");
                this.ink(2);
                this.say("--recieved recipe");
                this.say();
                await this.CreateOBJ(-1, "recipe");
                this.ink(0);
                this.say("More, press a key...");
                await this.GetKey();
                this.say();
                this.say("The ingredients are by no means easy to find, and as far as");
                this.say("I know no one in all the generations of my family has ever");
                this.say("managed to gather enough of them to actually make the potion.");
                this.say("However, you look very strong... perhaps you can succeed");
                this.say("where I and my ancestors have failed.  At any rate it may be");
                this.say("the only hope for our dear governor, and probably for Adilon");
                this.say("as well.  I must be getting back to bed now.  Good luck with");
                this.say("the potion, God knows you are going to need it.  Oh dear, I");
                this.say("think my kettle's boiling over...");
                s.flags[6] = -1;
                if (s.ass == 1) {
                    this.ink(5);
                    this.say("Assistant -- You should read the recipe the old woman gave you.");
                    this.say("Assistant -- Type 'read recipe'.");
                }
            } else if (s.flags[17] == 0) {
                this.say("What are you doing here?  Go to work on that potion!");
                this.say("Hurry - the governor's condition is worsening.");
            } else if (s.govdead) {
                this.say("Alas, you were too late.  The governor's illness has overtaken him.");
                this.say("Woe be upon us all!");
            } else {
                this.say("Good work, young one.  I knew you would come through for us!");
                this.say("Thanks to you the town is safe once again.  I can die happy now");
                this.say("knowing that my grandmother's recipe was finally put to good use.");
            }
        } else if (
            choice9410 === "old sage" ||
            choice9410 === "sage" ||
            choice9410 === "maynard rose" ||
            choice9410 === "maynard"
        ) {
            if (s.b_n[145] == "old sage") {
                s.b_n[145] = "Maynard Rose";
                this.say("Well, HELLO, young one.  You must have journeyed a long way to find");
                this.say("me here.  It's been quite a while since I've seen anyone here.  Quite");
                this.say("a LONG while.");
                this.say();
                this.say("I suppose you're wondering who I am?");
                this.say("More, press a key...");
                await this.GetKey();
                this.say();
                this.say("My name is Maynard Rose, and I was once considered one of the world's");
                this.say("greatest sorcerers.  I daresay you might have heard of me?  ", 1);
                if (s.flags[18] == -1) {
                    this.say("You have!");
                    this.say("Well, I'm glad to hear I'm still well known.  Fame is a fickle friend -");
                    this.say("that's one of the reasons I moved away - but one does begin to miss");
                    this.say("it after a while.");
                } else {
                    this.say("No?  Well,");
                    this.say("no matter.  Once that would have been unthinkable, but one's renown");
                    this.say("does begin to wane after a twenty years absence.  I imagine most of");
                    this.say("my old colleagues probably think I'm dead.");
                }
                this.say("Anyhow:");
                this.say("More, press a key...");
                await this.GetKey();
                this.say();
                this.say("You must have had some reason to seek me out, way out here in the wilderness.");
                this.say("I suppose you want to learn from me.  Is that it?  (y/n)");
                v_yn_str = await this.GetYN();
                this.say();
                if (v_yn_str == "y") {
                    s.flags[22] = -1;
                    this.say("Well, why didn't you say so?  Teaching's one thing I still do, on occasion.");
                    this.say("I only take the very best pupils, however... and to make sure the deadweight");
                    this.say("is weeded out, I usually set a task of some kind.  Complete it, and I'll teach");
                    this.say("you what I know.  Fail, and you'll most likely be dead.  In your case... let's");
                    this.say("see...");
                    this.say("More, press a key...");
                    await this.GetKey();
                    this.say();
                    this.say("Ah, yes, I have just the thing.  I should warn you, though, it's going to");
                    this.say("be rather difficult.  It involves surviving for forty days in a remote desert");
                    this.say("with no food.  There's ways it can be done, but none of them are easy, and");
                    this.say("you're going to have to be clever to find them.  If you come back dead I won't");
                    this.say("be at all surprised.  On the other hand, if you do manage to survive, I'll");
                    this.say("take you on as my student.  I can promise you I know some serious tricks,");
                    this.say("stuff on one in Adilon will be able to teach you.  Whatever it is you're");
                    this.say("looking to achieve, my instruction will help you do it.  You can become");
                    this.say("great - anyone can.  All you need is the right teacher.");
                    this.say("Well, what do you say?  Think you're up to it? (y/n)");
                    v_yn_str = await this.GetYN();
                    if (v_yn_str == "y") {
                        await this.DesertMission("");
                        return;
                    } else {
                        this.say();
                        this.say("Damn.  I was looking forward to having a new student.  But, if you don't");
                        this.say("think you can handle it... it's up to you, of course.  If you change");
                        this.say("your mind come and speak with me again.  My offer still stands.");
                        return;
                    }
                } else {
                    this.say("Well, what did you bother me for, then?  I was all ready for a nice relaxing");
                    this.say("walk in the swamp, and now I've postponed, all because of you.  I suppose you");
                    this.say("want my autograph or some rot like that?  Well, bugger off!");
                    return;
                }
            } else if (s.flags[22] == 0) {
                this.say("What's up, there, young one?  Changed your mind about learning from me?");
                this.say("Change your mind? (y/n)");
                v_yn_str = await this.GetYN();
                this.say();
                if (v_yn_str == "y") {
                    s.flags[22] = -1;
                    this.say("Excellent!  I'm not sure if I told you before, but there's a test");
                    this.say("required before you can sign on as my student.  In your case... it's");
                    this.say("going to involve forty days in a desert with no food.  Survive, and I");
                    this.say("guarantee I'll teach you things no one in Adilon has even heard of.");
                    this.say("It's a difficult task, I'll grant that, but in my estimation the");
                    this.say("rewards will be well worth it.  What do you say?");
                    this.say("Accept?  (y/n)");
                    v_yn_str = await this.GetYN();
                    if (v_yn_str == "y") {
                        await this.DesertMission("");
                        return;
                    } else {
                        this.say();
                        this.say("Scared off again, are we?  Well, if you should happen to change your mind a");
                        this.say("second time, I'm right here.  My offer still stands.");
                    }
                } else {
                    this.say("Well, bugger off then!");
                }
            } else if (s.flags[23] == 0) {
                this.say("Have you changed your mind?  Going to take on the desert");
                this.say("after all?  (y/n)");
                v_yn_str = await this.GetYN();
                if (v_yn_str == "y") {
                    await this.DesertMission("");
                    return;
                } else {
                    this.say("Get out of here, then.  I dislike dilly-dallyers.");
                    return;
                }
            } else {
                this.say("Good day to you too, young sir, and good luck on your adventures.");
            }
        } else if (choice9410 === "peasant worker") {
            this.say("<grumble>");
        } else if (choice9410 === "jonas" || choice9410 === "mariel") {
            this.say("Hey, buddy.  Nice swamp, eh?");
        } else {
            if (s.v == "talking") {
                this.say("They're not here.");
            } else {
                this.say("They don't want to talk.");
            }
        }
    }

    // A3.BAS line 10560
    async Train(): Promise<void> {
        const s = this.state;
        let v_npet = 0;
        let v_pxp = 0;
        let v_pgp = 0;
        let v_rclass_str = "";
        let v_startime = 0;
        let v_pgm = 0;
        let v_a = 0;
        let v_lvd = 0;
        let v_yn_str = "";
        let v_ghp = 0;
        let v_gac = 0;
        let v_gpd = 0;
        let v_gd = 0;
        let v_gag = 0;
        let v_pd = 0;
        s.n = lower(s.n);
        const choice10563 = s.desc[s.r];
        if (choice10563 === "Hut of Archibald the Great") {
            const choice10565 = s.n;
            if (choice10565 === "agility") {
                v_pxp = 150 * s.agility + 75;
                v_pgp = 35 + 20 * s.agility;
                v_rclass_str = "thief";
            } else if (choice10565 === "offhand") {
                v_pxp = Math.floor(200 * s.offhand);
                v_pgp = 35;
                v_rclass_str = "thief/fighter";
                if (s.offhand == 1) {
                    this.say("You are already fully ambidextrous.");
                    return;
                }
            } else if (choice10565 === "archery") {
                v_pxp = 8 * Math.floor(s.archery) + 15;
                v_pgp = 10 + round(2.5 * Math.floor(s.archery / 10));
                v_rclass_str = "thief/cleric";
            } else if (choice10565 === "healing") {
                v_pxp = 30 + 15 * s.healed;
                v_pgp = 20 + 5 * Math.floor(s.healed / 8);
                v_rclass_str = "cleric";
            }
        } else if (choice10563 === "Fighters' Academy") {
            const choice10589 = s.n;
            if (choice10589 === "coordination") {
                v_pxp = 150 * s.coor + 100;
                v_pgp = 30 + s.coor * 20;
                v_rclass_str = "thief/fighter";
            } else if (choice10589 === "skill") {
                v_pxp = 80 + 40 * s.attack;
                v_pgp = 25 + 5 * Math.floor(s.attack / 5);
                v_rclass_str = "fighter/thief";
            } else if (choice10589 === "toughness") {
                v_pxp = 2 * s.mhp;
                v_pgp = 30 + 10 * Math.floor(s.mhp / 50);
                v_startime = 0;
                v_rclass_str = "fighter";
            } else if (choice10589 === "strength") {
                v_pxp = 2 * s.msp;
                v_pgp = 15 + 5 * Math.floor(s.msp / 50);
                v_startime = 0;
                v_rclass_str = "thief/cleric";
            }
        } else if (choice10563 === "Academy of Tiptree the Spellcaster") {
            const choice10611 = s.n;
            if (choice10611 === "mindfulness") {
                v_pxp = 4 * s.mmp;
                v_pgp = 30 + 10 * Math.floor(s.mmp / 50);
                v_startime = 0;
                v_rclass_str = "cleric/spellcaster";
            } else if (choice10611 === "magic") {
                v_pxp = 100 + s.maglev * 30;
                if (s.maglev > 25) {
                    v_pxp = round(v_pxp + (s.maglev - 25) ** 3);
                }
                v_pgp = 40 * (Math.floor(s.maglev / 10) + 1);
                v_rclass_str = "spellcaster";
            } else if (choice10611 === "newbie") {
                if (s.newbie >= 6) {
                    this.say("There is no more I can teach you.  Your skill with that spell is equal to my own.");
                    return;
                }
                v_pxp = 100 + 20 * s.newbie;
                v_pgp = 10 + 5 * s.newbie;
                v_pgm = 1 + Math.trunc(s.newbie / 2);
                v_rclass_str = "spellcaster";
            } else if (choice10611 === "bolt") {
                if (s.bolt >= 6) {
                    this.say("There is no more I can teach you.  Your skill with that spell is equal to my own.");
                    return;
                }
                v_pxp = 375 + 125 * s.bolt;
                v_pgp = 40 + 20 * s.bolt;
                v_pgm = 3 + s.bolt;
                v_rclass_str = "spellcaster";
            } else if (choice10611 === "fire") {
                if (s.fire >= 6) {
                    this.say("There is no more I can teach you.  Your skill with that spell is equal to my own.");
                    return;
                }
                v_pxp = 700 + 250 * s.fire;
                v_pgp = 75 + 25 * s.fire ** 2;
                v_pgm = 6 + 2 * s.fire;
                v_rclass_str = "spellcaster";
            } else if (choice10611 === "blades") {
                if (s.blades >= 6) {
                    this.say("There is no more I can teach you.  Your skill with that spell is equal to my own.");
                    return;
                }
                v_pxp = 1200 + 400 * s.blades;
                v_pgp = 100 + 40 * s.blades ** 2;
                v_pgm = 10 + 3 * s.blades;
                v_rclass_str = "spellcaster";
            } else if (choice10611 === "flex") {
                if (s.flex >= 6) {
                    this.say("There is no more I can teach you.  Your skill with that spell is equal to my own.");
                    return;
                }
                v_pxp = 350 + 100 * s.flex;
                v_pgp = 45 + 25 * s.flex;
                v_pgm = 4 + 2 * s.flex;
                v_rclass_str = "cleric/spellcaster";
            } else if (choice10611 === "bloodlust") {
                if (s.bloodlust >= 6) {
                    this.say("There is no more I can teach you.  Your skill with that spell is equal to my own.");
                    return;
                }
                v_pxp = 425 + 125 * s.bloodlust;
                v_pgp = 50;
                v_pgm = 4 + 2 * s.bloodlust;
                v_rclass_str = "fighter/spellcaster";
            } else if (choice10611 === "vanish") {
                if (s.vanish >= 6) {
                    this.say("There is no more I can teach you.  Your skill with that spell is equal to my own.");
                    return;
                }
                v_pxp = 770 + 330 * s.vanish;
                v_pgp = 50 + 20 * s.vanish;
                v_pgm = 10 + 3 * s.vanish;
                v_rclass_str = "thief/spellcaster";
            }
        } else if (choice10563 === "Harlan's Animal Shop and Veterinary Clinic") {
            v_npet = -1;
            for (v_a = 0; v_a <= s.maxpets - 1; v_a += 1) {
                if (lower(s.n) == lower(s.pet[v_a].name) && s.pet[v_a].flag > 0) {
                    v_npet = v_a;
                    break;
                } else if (lower(s.n) == lower(s.pet[v_a].name)) {
                    v_npet = v_a;
                }
            }
            if (v_npet == -1) {
                for (v_a = 0; v_a <= s.maxpets - 1; v_a += 1) {
                    if (lower(s.n) == lower(s.pet[v_a].pettype) && s.pet[v_a].flag > 0) {
                        v_npet = v_a;
                        break;
                    } else if (lower(s.n) == lower(s.pet[v_a].pettype)) {
                        v_npet = v_a;
                    }
                }
            }
            if (v_npet == -1) {
                this.say(concat(concat("You don't have a pet named ", s.n), "."));
                return;
            }
            v_pxp = -1;
            v_lvd = -Number(s.pet[v_npet].flag <= 0);
            s.v = s.pet[v_npet].name;
            s.n = await this.ask("Choose a class for your pet (shell, claws, force, or speed):");
            const choice10694 = s.n;
            if (choice10694 === "shell") {
                v_pgp = 40;
            } else if (choice10694 === "claws") {
                v_pgp = 65;
            } else if (choice10694 === "force") {
                v_pgp = 20;
            } else if (choice10694 === "speed") {
                v_pgp = 30;
                if (s.pet[v_npet].pettype == "owl") {
                    this.say("There would be no point to that.  Did you notice that it is already");
                    this.say("IMPOSSIBLE to hit an owl?");
                    s.gp = s.gp + v_pgp;
                    return;
                }
            } else {
                this.say("That is not a valid class.");
                return;
            }
        } else if (choice10563 === "Mossy Hut") {
            const choice10716 = s.n;
            if (choice10716 === "magic") {
                v_pxp = 100 + s.maglev * 30;
                v_rclass_str = "spellcaster";
            } else if (choice10716 === "fire") {
                if (s.fire >= 8) {
                    this.say("You have already mastered that spell.");
                    return;
                }
                v_pxp = 700 + 250 * s.fire;
                v_pgm = 6 + 2 * s.fire;
                v_rclass_str = "spellcaster";
            } else if (choice10716 === "blades") {
                if (s.blades >= 8) {
                    this.say("You have already mastered that spell.");
                    return;
                }
                v_pxp = 1200 + 400 * s.blades;
                v_pgm = 10 + 3 * s.blades;
                v_rclass_str = "spellcaster";
            } else if (choice10716 === "powermaxout") {
                if (s.powermaxout >= 8) {
                    this.say("You have already mastered that spell.");
                }
                v_pxp = 2000 + s.powermaxout * 800;
                v_pgm = 20 + 4 * s.powermaxout;
                v_rclass_str = "spellcaster";
            } else if (choice10716 === "trance") {
                if (s.trance >= 8) {
                    this.say("You have already mastered that spell.");
                    return;
                }
                v_pxp = 400 + 600 * s.trance;
                v_pgm = 4 + 7 * s.trance;
                v_rclass_str = "";
            } else if (choice10716 === "transport") {
                if (s.transport > 0) {
                    this.say("You already know that spell.");
                    return;
                }
                v_pxp = 5000;
                v_pgm = 16;
                v_rclass_str = "spellcaster";
            } else if (choice10716 === "conjure") {
                if (s.conjure >= 8) {
                    this.say("You have already mastered that spell.");
                    return;
                }
                v_pxp = 500;
                for (v_a = 1; v_a <= s.conjure; v_a += 1) {
                    v_pxp = v_pxp + 500 * v_a;
                }
                v_pgm = 5 + 6 * s.conjure;
                v_rclass_str = "spellcaster";
            }
        } else {
            this.say("There are no classes offered here.");
            return;
        }
        if (v_pxp == 0) {
            this.say("That class is not taught here.");
            return;
        }
        this.say();
        this.say();
        this.say("It will require the following attributes:");
        if (instr(v_rclass_str, s.class) != 0) {
            if (s.n == "healing" && s.class == "cleric") {
                this.say('Because you are of the cleric class, "healing"');
                this.say("will take 50% less gold and experience.");
                v_pgp = Math.floor(v_pgp * 0.5);
                v_pxp = Math.floor(v_pxp * 0.5);
            } else if (s.n == "agility" && s.class == "thief") {
                this.say('Because you are of the thief class, "agility"');
                this.say("will take 50% less gold and experience.");
                v_pgp = Math.floor(v_pgp * 0.5);
                v_pxp = Math.floor(v_pxp * 0.5);
            } else if (s.n == "magic" && s.class == "spellcaster") {
                this.say('Because you are of the spellcaster class, "magic"');
                this.say("will take 50% less gold and experience.");
                v_pgp = Math.floor(v_pgp * 0.5);
                v_pxp = Math.floor(v_pxp * 0.5);
            } else if (s.n == "skill" && s.class == "fighter") {
                this.say('Because you are of the fighter class, "skill"');
                this.say("will take 50% less gold and experience.");
                v_pgp = Math.floor(v_pgp * 0.5);
                v_pxp = Math.floor(v_pxp * 0.5);
            } else {
                this.say("Because you are of the " + s.class + ' class, "' + s.n + '"');
                this.say("will take 25% less gold and experience.");
                v_pgp = Math.floor(v_pgp * 0.75);
                v_pxp = Math.floor(v_pxp * 0.75);
            }
        }
        if (v_pxp > 0) {
            this.say("EXP:" + vbStr(v_pxp));
        }
        if (v_pgm > 0) {
            this.say("Magic level" + vbStr(v_pgm) + " or higher.");
        }
        this.say("Gold:" + vbStr(v_pgp));
        this.say();
        if (s.gp < v_pgp || s.xp < v_pxp || s.maglev < v_pgm || v_lvd) {
            if (s.xp < v_pxp) {
                this.say("You do not have enough experience.");
            }
            if (s.gp < v_pgp) {
                this.say("You do not have enough gold.");
            }
            if (s.maglev < v_pgm) {
                this.say("You are too low of a magic level.");
            }
            if (v_lvd) {
                this.say("Your pet is not a high enough level.");
            }
            this.say("You will not be able to train at this time.");
            this.say("Press any key.");
            await this.GetKey();
            return;
        }
        this.say("Procede with training? [y/n]");
        v_yn_str = await this.GetYN();
        if (v_yn_str == "n") {
            return;
        }
        this.say("Your training begins", 1);
        await this.Pause(1);
        this.say(".", 1);
        await this.Pause(1);
        this.say(".", 1);
        await this.Pause(1);
        this.say(".");
        s.xp = s.xp - v_pxp;
        s.gp = s.gp - v_pgp;
        const choice10830 = s.n;
        if (choice10830 === "coordination") {
            s.coor = s.coor + 1;
            this.say(concat("Your coordination improved.  Congradulations, it is now: ", s.coor));
        } else if (choice10830 === "skill") {
            s.attack = s.attack + 1;
            this.say(
                concat("Your raw fighting POWER increased.  Congradulations, your attack is now: ", s.attack),
            );
        } else if (choice10830 === "offhand") {
            s.offhand = s.offhand + (1 - s.offhand) / 4 + 0.01;
            if (s.offhand > 0.995) {
                s.offhand = 1;
            }
            this.say(
                concat(
                    concat(
                        concat(
                            "Your offhand capabilities improved.  Congradulations, you are now ",
                            String(Math.floor(s.offhand * 100)) + "%",
                        ),
                        String.fromCharCode(13),
                    ),
                    "ambidextrous.",
                ),
            );
        } else if (choice10830 === "archery") {
            s.archery = s.archery + 1;
            this.say(
                concat(
                    "Your archery skills improved.  Congradulations, you now have archery: ",
                    Math.floor(s.archery),
                ),
            );
        } else if (choice10830 === "healing") {
            s.healed = s.healed + 1;
            this.say(concat("Your healing skills increased.  Congradulations, you now heal by: ", s.healed));
        } else if (choice10830 === "agility") {
            s.agility = s.agility + 1;
            this.say(concat("Your agility improved.  Congradulations, it is now: ", s.agility));
        } else if (choice10830 === "toughness") {
            s.mhp = s.mhp + 5;
            this.say(concat("Your toughness improved.  Congradulations, your max HP is now: ", s.mhp));
        } else if (choice10830 === "strength") {
            s.msp = s.msp + 5;
            this.say(concat("Your strength improved.  Congradulations, your max SP is now: ", s.msp));
        } else if (choice10830 === "mindfulness") {
            s.mmp = s.mmp + 5;
            this.say(concat("Your mind improved.  Congradulations, your max MP is now: ", s.mmp));
        } else if (choice10830 === "magic") {
            s.maglev = s.maglev + 1;
            this.say(concat("Your magical skill improved.  Congradulations, your magic level is now: ", s.maglev));
        } else if (choice10830 === "newbie") {
            s.newbie = s.newbie + 1;
            this.say(
                concat("Learned newbie.  Congradulations, your newbie skill is now: ", this.SkillStr(s.newbie)),
            );
        } else if (choice10830 === "bolt") {
            s.bolt = s.bolt + 1;
            this.say(concat("Learned bolt.  Congradulations, your bolt skill is now: ", this.SkillStr(s.bolt)));
        } else if (choice10830 === "fire") {
            s.fire = s.fire + 1;
            this.say(concat("Learned fire.  Congradulations, your fire skill is now: ", this.SkillStr(s.fire)));
        } else if (choice10830 === "blades") {
            s.blades = s.blades + 1;
            this.say(
                concat("Learned blades.  Congradulations, your blades skill is now: ", this.SkillStr(s.blades)),
            );
        } else if (choice10830 === "powermaxout") {
            s.powermaxout = s.powermaxout + 1;
            this.say(
                concat(
                    "Learned powermaxout.  Congradulations, your powermaxout skill is now: ",
                    this.SkillStr(s.powermaxout),
                ),
            );
        } else if (choice10830 === "flex") {
            s.flex = s.flex + 1;
            this.say(concat("Learned flex.  Congradulations, your flex skill is now: ", this.SkillStr(s.flex)));
        } else if (choice10830 === "bloodlust") {
            s.bloodlust = s.bloodlust + 1;
            this.say(
                concat(
                    "Learned bloodlust.  Congradulations, your bloodlust skill is now: ",
                    this.SkillStr(s.bloodlust),
                ),
            );
        } else if (choice10830 === "transport") {
            s.transport = 1;
            this.say("Learned transport.");
        } else if (choice10830 === "vanish") {
            s.vanish = s.vanish + 1;
            this.say(
                concat("Learned vanish.  Congradulations, you vanishing skill is now: ", this.SkillStr(s.vanish)),
            );
        } else if (choice10830 === "conjure") {
            s.conjure = s.conjure + 1;
            this.say(
                concat(
                    "Learned conjure.  Congradulations, your conjuring skill is now: ",
                    this.SkillStr(s.conjure),
                ),
            );
            await this.Conjuref("");
            if (s.ass == 1) {
                this.ink(5);
                if (s.conjure < 3) {
                    this.say('Assistant -- Type "conjure" and the name of an object to conjure up that object.');
                }
                if (s.conjure == 6) {
                    this.say("Assistant -- You can still train one more time...");
                }
            }
        } else if (choice10830 === "trance") {
            s.trance = s.trance + 1;
            this.say(
                concat("Learned trance.  Congradulations, your trance skill is now:", this.SkillStr(s.trance)),
            );
            if (s.ass == 1 && s.trance == 1) {
                this.ink(5);
                this.say("Assistant -- Type 'cast trance' to use this spell.");
                this.say("Assistant -- It will strengthen your resolve and weaken your enemies.");
                this.say("Assistant -- It is especially effective against enemies without a physical form...");
            }
        } else if (
            choice10830 === "shell" ||
            choice10830 === "force" ||
            choice10830 === "claws" ||
            choice10830 === "speed"
        ) {
            s.pet[v_npet].flag = s.pet[v_npet].flag - 1;
            const choice10911 = s.pet[v_npet].pettype;
            if (choice10911 === "wolf") {
                v_ghp = 10;
                v_gac = 1;
                v_gpd = 5;
                v_gd = 6;
                v_gag = 2;
            } else if (choice10911 === "trained cobra") {
                v_ghp = 4;
                v_gac = 2;
                v_gpd = 4;
                v_gd = 1;
                v_gag = 2;
            } else if (choice10911 === "falcon") {
                v_ghp = 4;
                v_gac = 2;
                v_gpd = 3;
                v_gd = 4;
                v_gag = 4;
            } else if (choice10911 === "harpy eagle") {
                v_ghp = 6;
                v_gac = 2;
                v_gpd = 4;
                v_gd = 4;
                v_gag = 4;
            } else if (choice10911 === "pigeon") {
                v_ghp = 4;
                v_gac = 1;
                v_gpd = 1;
                v_gd = 2;
                v_gag = 3;
            } else if (choice10911 === "owl") {
                v_ghp = 5;
                v_gac = Math.trunc(s.pet[v_npet].mhp / 25) - s.pet[v_npet].ac;
                v_gpd = 7;
                v_gd = 2;
            } else if (choice10911 === "griffon") {
                v_ghp = 12;
                v_gac = 3;
                v_gpd = 2;
                v_gd = 6;
                v_gag = 2;
            } else if (choice10911 === "ferret") {
                v_ghp = 3;
                v_gac = 1;
                v_gpd = 2;
                v_gd = 2;
                v_gag = 4;
            } else if (choice10911 === "marmot") {
                v_ghp = 6;
                v_gac = 1;
                v_gpd = 4;
                v_gd = 3;
                v_gag = 8 / 3;
            } else if (choice10911 === "rat terrier") {
                v_ghp = 3;
                v_gac = 1;
                v_gpd = 1;
                v_gd = 2;
                v_gag = 3;
            } else if (choice10911 === "hunting dog") {
                v_ghp = 8;
                v_gac = Math.trunc(s.pet[v_npet].mhp / 15) - s.pet[v_npet].ac;
                v_gpd = 2;
                v_gd = 4;
                v_gag = 3;
            } else if (choice10911 === "seven-headed dog") {
                v_ghp = 24;
                v_gac = Math.trunc(s.pet[v_npet].mhp / 15) - s.pet[v_npet].ac;
                v_gpd = 8;
                v_pd = 8;
                v_gag = 1;
            } else {
                this.say("You can't train that creature.");
                s.gp = s.gp + v_pgp;
                return;
            }
            if (s.n == "shell") {
                s.pet[v_npet].mhp = s.pet[v_npet].mhp + v_ghp;
                s.pet[v_npet].hp = s.pet[v_npet].mhp;
                s.pet[v_npet].ac = s.pet[v_npet].ac + v_gac;
                this.say(concat(s.pet[v_npet].name, "'s skeletal strength improved."));
                this.say(concat("Congradulations, its hit points are now: ", round(s.pet[v_npet].mhp)));
                this.say(concat("Armor:", round(s.pet[v_npet].ac)));
            } else if (s.n == "claws") {
                s.pet[v_npet].pdamage = s.pet[v_npet].pdamage + v_gpd;
                this.say("Your " + s.pet[v_npet].name + "'s claw damage improved.");
                this.say(concat("Congradulations, it is now: ", round(s.pet[v_npet].pdamage)));
            } else if (s.n == "force") {
                s.pet[v_npet].damage = s.pet[v_npet].damage + v_gd;
                this.say(concat(s.pet[v_npet].name, "'s brute force damage improved."));
                this.say(concat("Congradulations, it is now: ", round(s.pet[v_npet].damage)));
            } else if (s.n == "speed") {
                s.pet[v_npet].ag = s.pet[v_npet].ag + v_gag;
                this.say(concat(s.pet[v_npet].name, "'s agility improved."));
                this.say(concat("Congradulations, it is now: ", round(s.pet[v_npet].ag)));
            }
        }
    }

    // A3.BAS line 10999
    async Visions(): Promise<void> {
        const s = this.state;
        let v_visnum = 0;
        let v_a = 0;
        let v_vis = 0;
        let v_wh = 0;
        v_visnum = Math.floor((s.hilev / 20) * Math.random() + s.hilev / 40);
        if (v_visnum == 0 && s.hilev * Math.random() > (s.hilev + 1) * Math.random()) {
            v_visnum = 1;
        }
        if (v_visnum > 4) {
            v_visnum = Math.floor(Math.random() * 4) + Math.floor(Math.random() * 2) + 1;
        }
        if (v_visnum > 3) {
            v_visnum = 3;
        }
        if (v_visnum > 2 && Math.floor(Math.random() * 3) == 1) {
            v_visnum = 2;
        }
        if (Math.floor(Math.random() * 2) == 1) {
            v_visnum = 1;
        }
        this.ink(5);
        for (v_a = 1; v_a <= v_visnum; v_a += 1) {
            v_vis = (Math.random() * s.hilev) / 2 + s.hilev / 2;
            if (v_vis > 120 + s.msp / 50) {
                this.say("Hmmmfff..?");
                s.sb_n = "grinning darkness";
                await this.Lose();
            } else if (v_vis >= 130) {
                s.hp = 1;
            } else if (v_vis > 100) {
                v_wh = Math.floor(Math.random() * 21) + 1;
                const choice11025 = v_wh;
                if (choice11025 === 1) {
                    this.say("A Voice - I don't know what to do with you.  I really don't.");
                } else if (choice11025 === 2) {
                    this.say("A Voice - Lookit here, Gardner.  Lookit here.  I want -");
                } else if (choice11025 === 3) {
                    this.say("A Voice - SIR!  Yes SIR!");
                } else if (choice11025 === 4) {
                    this.say("A Voice - You don't know what you're into here.  You don't have a clue.");
                } else if (choice11025 === 5) {
                    this.say("A Voice - YOU ARE NOT WANTED HERE GET OUT OUT GET OUT.");
                } else if (choice11025 === 6) {
                    this.say("A Voice - THIS IS NOT A PLACE FOR YOU YOU'RE GOING TO DIE YOU MUST LEAVE.");
                } else if (choice11025 === 7) {
                    this.say("A Voice - You are ONE INCH from the edge, bucko.  One lousy inch.");
                } else if (choice11025 === 8) {
                    this.say(
                        concat(
                            'A Voice - Please, do have a care.  The princess is "sleeping".',
                            String.fromCharCode(1),
                        ),
                    );
                } else if (choice11025 === 9) {
                    this.say("A Voice - Oh, dear.  These bloodstains are so hard to scrub out...");
                } else if (choice11025 === 10) {
                    this.say("A Voice - By the orders of Sergeant Bunterscotch, SIR!");
                } else if (choice11025 === 11) {
                    this.say("A Voice - Oh, but it's not about the money, highness.  It's about YOU.");
                } else if (choice11025 === 12) {
                    this.say("A Voice - What do you think you're doing?  Can't you take a hint?");
                } else if (choice11025 === 12) {
                    this.say("A Voice - Come on.  I DARE you.");
                } else if (choice11025 === 13) {
                    this.say("A Voice - Oh, hohoho.  Ah, hahahaha.  Ha.  You crack me up, princess.");
                } else if (choice11025 === 14) {
                    this.say("A Voice - Don't make me laugh.  There IS no way out.");
                } else if (choice11025 === 15) {
                    this.say("A Voice - As sargeant Bunterscotch commands...");
                } else if (choice11025 === 16) {
                    this.say("A Voice - BACK YOU ARE TOO FAR GO BACK TURN AROUND GO YOU MUST GO");
                } else if (choice11025 === 17) {
                    this.say("A Voice - I'm truly sorry, but there aren't enough unsevered heads to go around.");
                } else if (choice11025 === 18) {
                    this.say("A Voice - Yes SIR!  Right away, Sgt. Butterscotch SIR!");
                } else if (choice11025 === 19) {
                    this.say(
                        concat(
                            concat(
                                concat(
                                    concat("A Voice - Tick, tock, princess.  I'm ", String.fromCharCode(14)),
                                    "waiting",
                                ),
                                String.fromCharCode(14),
                            ),
                            ".",
                        ),
                    );
                } else if (choice11025 === 20) {
                    this.say("A Voice - One more jibe like that, and you'll be drinking your own spinal fluid.");
                } else if (choice11025 === 21) {
                    this.say("A Voice - BE WARNED IT IS TOO FAR YOU MUST STOP YOU WILL DIE GO OUT");
                }
            } else if (v_vis > 80) {
                v_wh = Math.floor(Math.random() * 82) + 1;
                const choice11074 = v_wh;
                if (choice11074 === 1) {
                    this.say("A Voice - I warn you, she had better die screaming.");
                } else if (choice11074 === 2) {
                    this.say("Why are you looking for your left foot?  You don't have one.");
                } else if (choice11074 === 3) {
                    this.say("A Voice - Not a chance, do you hear me?  Not a CHANCE!");
                } else if (choice11074 === 4) {
                    this.say("Red... everything is red.  It's melting.");
                } else if (choice11074 === 5) {
                    this.say("Believe me, I wish it wasn't.");
                } else if (choice11074 === 6) {
                    this.say("A Voice - look away, look away!");
                } else if (choice11074 === 7) {
                    this.say("Well - if it isn't sergeant butterscotch.");
                } else if (choice11074 === 8) {
                    this.say("A Voice - God is behind you.  Turn around.");
                } else if (choice11074 === 9) {
                    this.say("Where is my other foot?");
                } else if (choice11074 === 10) {
                    this.say("I said your left head, not that one!");
                } else if (choice11074 === 11) {
                    this.say("A Voice - you really don't get it, do you?");
                } else if (choice11074 === 12) {
                    this.say("A Voice - I do NOT want another screw-up.  This time bring me her head!");
                } else if (choice11074 === 13) {
                    this.say("A Voice - He's a devious one, that.  Dangerous.  Butterscotch.");
                } else if (choice11074 === 14) {
                    this.say("The king is in the room.  Hail him!");
                } else if (choice11074 === 15) {
                    this.say("I told you, she's dead.  Now, if you'll excuse me...");
                } else if (choice11074 === 16) {
                    this.say("A Voice - I like the consistency of this one.  Tell me, what was her name?");
                } else if (choice11074 === 17) {
                    this.say("A little barky, but perhaps with some ketchup...");
                } else if (choice11074 === 18) {
                    this.say("Doesn't that tree look delicious?  Positively scrumptious?  Bumptious even?");
                } else if (choice11074 === 19) {
                    this.say("Jess came back.  She - she didn't make it.");
                } else if (choice11074 === 20) {
                    this.say("The problem is, you missed something.  Something important.");
                } else if (choice11074 === 21) {
                    this.say("Nice work.  But are you sure the hole's big enough?");
                } else if (choice11074 === 22) {
                    this.say("I've had it up to HERE, bucko.");
                } else if (choice11074 === 23) {
                    this.say("A Voice - Don't give it to him, Harry!  He's a murdering bastard!");
                } else if (choice11074 === 24) {
                    this.say("Show me your tail feathers OR I'LL KILL YOU!!!");
                } else if (choice11074 === 25) {
                    this.say("We never give up/ we never give in/ we never surrender/ we're going to win...");
                } else if (choice11074 === 26) {
                    this.say("A Voice - Here they come, lads!  Hold your ground!");
                } else if (choice11074 === 27) {
                    this.say("A Voice - Rest easy, men. We'll camp here for the night.");
                } else if (choice11074 === 28) {
                    this.say("Cheers for discordia!  There's hope yet!  AHHG.!.. #-P.  OH NO");
                } else if (choice11074 === 29) {
                    this.say("ALL RIGHT ALL RIGHT ALL RIGHT ALL RIGHT ALL RIGHT ALL RIGHT ALL RIght al|;,. ");
                } else if (choice11074 === 30) {
                    this.say("Shhh... we can hear you....                              *");
                } else if (choice11074 === 31) {
                    this.say("A Voice - Don't let it get to you.  He's like that with everyone.");
                } else if (choice11074 === 32) {
                    this.say("A Voice - Save it, chump.  The alligators will just LOVE to listen.");
                } else if (choice11074 === 33) {
                    this.say("A Voice - Better hand it over, son.  Someone could get hurt.");
                } else if (choice11074 === 34) {
                    this.say("Quote([Text], [carry])");
                } else if (choice11074 === 35) {
                    this.say("It's true... there's not much time left...");
                } else if (choice11074 === 36) {
                    this.say("here's your order of bunsen border of broiled chowder thankyou goodbye, ahhh");
                } else if (choice11074 === 37) {
                    this.say("A Voice - ...I expected, Drio...  we can all see where your loyalties lie...");
                } else if (choice11074 === 38) {
                    this.say("A Voice - ...terrible.  I think they know.");
                } else if (choice11074 === 39) {
                    this.say("A Voice - How much did he let on?");
                } else if (choice11074 === 40) {
                    this.say("I think it's something much fouler than just ", 1);
                    this.ink(14);
                    this.say("c", 1);
                    this.ink(13);
                    this.say("o", 1);
                    this.ink(12);
                    this.say("l", 1);
                    this.ink(11);
                    this.say("o", 1);
                    this.ink(10);
                    this.say("r", 1);
                    this.ink(9);
                    this.say("s", 1);
                    this.ink(5);
                    this.say(", if you get me.");
                } else if (choice11074 === 41) {
                    this.say("Ah, well, it's all over, save yourselves, why not...");
                } else if (choice11074 === 42) {
                    this.say("DE DE DE DE De De De De de de de de _de _de _de _de...");
                } else if (choice11074 === 43) {
                    this.say("A Voice - Grin and bear it, lad.  I HIGHLY recommend it.");
                } else if (choice11074 === 44) {
                    this.say("Salamander stroganoff... casserole... eyes...");
                } else if (choice11074 === 45) {
                    this.say("A Voice - Having second thoughts, princess?  Well, you know the alternative...");
                } else if (choice11074 === 46) {
                    this.say("Go ahead and scream. . But I don't think they can hear you.");
                } else if (choice11074 === 47) {
                    this.say("*grin*");
                } else if (choice11074 === 48) {
                    this.say("Oh yeah... I forgot... you don't have a face...");
                } else if (choice11074 === 49) {
                    this.say("A Voice - Oh, god... please don't look");
                } else if (choice11074 === 50) {
                    this.say("Assistant -- I'm going away now...");
                } else if (choice11074 === 51) {
                    this.say("A Voice - Time to die now, friend.");
                } else if (choice11074 === 52) {
                    this.say('A Voice - Would you like some more "special sauce", sir?');
                } else if (choice11074 === 53) {
                    this.say("Assistant -- you're going to scream like a little girl.");
                } else if (choice11074 === 54) {
                    this.say("Assistant -- do you want some more crumbcake?  I sure do.");
                } else if (choice11074 === 55) {
                    this.say("A Voice - So they're dead.  Big deal.  Or haven't you got a shovel?");
                } else if (choice11074 === 56) {
                    this.say("Look at it this way... as long as they're alive, he won't come after US.");
                } else if (choice11074 === 57) {
                    this.say("We don't know.  He may never wake up.");
                } else if (choice11074 === 58) {
                    this.say("Look at it this way: at least now he's not snoring.");
                } else if (choice11074 === 59) {
                    this.say("Here, have another... they're only human livers.");
                } else if (choice11074 === 60) {
                    this.say("So, whack him again.  What's the problem?");
                } else if (choice11074 === 61) {
                    this.say("Assistant -- You should DEFINITELY eat that.");
                } else if (choice11074 === 62) {
                    this.say("Look behind you, my son.  Do it now.");
                } else if (choice11074 === 63) {
                    this.say("My word!  Who would have guessed the pancreas went so well with crackers?");
                } else if (choice11074 === 64) {
                    this.say("Glowing eyes, forked tail, no soul - he'll fit right in.");
                } else if (choice11074 === 65) {
                    this.say("Seven and seven... nine plus nine... all that's yours will soon be mine...");
                } else if (choice11074 === 66) {
                    this.say("A Voice - They're coming to get you...");
                } else if (choice11074 === 67) {
                    this.say("Banana + acid + left arm of user = potion of ultimate mega-power! eat one today");
                } else if (choice11074 === 68) {
                    this.say("A Voice - I'll give you some time to think, princess.  You've got until dawn.");
                } else if (choice11074 === 69) {
                    this.say("A Voice - It's head cheese, the sargeant's own.  And no, he doesn't use cows.");
                } else if (choice11074 === 70) {
                    this.say("Assistant -- Never underestimate me again.");
                } else if (choice11074 === 71) {
                    this.say("Assistant -- Have another mushroom.  It won't kill you.");
                } else if (choice11074 === 72) {
                    this.say(
                        concat(
                            concat(
                                concat(
                                    concat(
                                        concat(
                                            concat('Assistant -- Type "', String.fromCharCode(8)),
                                            String.fromCharCode(128),
                                        ),
                                        String.fromCharCode(12),
                                    ),
                                    String.fromCharCode(33),
                                ),
                                String.fromCharCode(14),
                            ),
                            '" to turn into a magic flying wolf.',
                        ),
                    );
                } else if (choice11074 === 73) {
                    this.say("A Voice - No one move.  He hasn't seen us yet.");
                } else if (choice11074 === 74) {
                    this.say("A Voice - All right, hop on.  I can take you to the next crossroads.");
                } else if (choice11074 === 75) {
                    this.say("A Voice - Never mind that.  Just give me the map.");
                } else if (choice11074 === 76) {
                    this.say("..so young as a babe, never so old as a hill, the middle-aged the dragons kill..");
                } else if (choice11074 === 77) {
                    this.say("A Voice - This is my legacy.  All of this.");
                } else if (choice11074 === 78) {
                    this.say("A Voice - As we've seen, it's never too late to screw up and ruin everything.");
                } else if (choice11074 === 79) {
                    this.say("A Voice - Just don't ask me what the pancakes are made from.");
                } else if (choice11074 === 80) {
                    this.say("A Voice - They're ideal finger food.  Haha, Get it?  FINGER food?");
                } else if (choice11074 === 81) {
                    this.say("A Voice - We DO we eat so many human body parts?  Is it just to be evil?");
                } else if (choice11074 === 82) {
                    this.say("A Voice - Bar the gates, arm the troops, fortify everything - he's coming.");
                }
            } else if (v_vis > 60) {
                v_wh = Math.floor(Math.random() * 90) + 1;
                const choice11243 = v_wh;
                if (choice11243 === 1) {
                    this.say("Frankly, I don't know WHAT he's on about.");
                } else if (choice11243 === 2) {
                    this.say("A Voice - Give up, you don't have a chance.");
                } else if (choice11243 === 3) {
                    this.say("If you turn on your head, you'll see a butterfly.");
                } else if (choice11243 === 4) {
                    this.say("Red... nothing is red.  Nothing has ever been red.  There's no such thing.");
                } else if (choice11243 === 5) {
                    this.say("A Voice - Y'all have good time, now.");
                } else if (choice11243 === 6) {
                    this.say("A Voice - If only you hadn't asked me that.");
                } else if (choice11243 === 7) {
                    this.say("Careful. Sergeant Butterscotch takes no prisoners - at least not for long.");
                } else if (choice11243 === 8) {
                    this.say("A Voice - Dance, baby, Dance!  Put your head on top of it!");
                } else if (choice11243 === 9) {
                    this.say("I think someone must be in the room with me.  Hello?");
                } else if (choice11243 === 10) {
                    this.say("But if it's not mine - then whose IS it?");
                } else if (choice11243 === 11) {
                    this.say("Shut up!  You jerk!");
                } else if (choice11243 === 12) {
                    this.say("Molotov, Molotov...  Ah, yes.  He was a good man.");
                } else if (choice11243 === 13) {
                    this.say("Good heavens!  It's a blowfish.");
                } else if (choice11243 === 14) {
                    this.say("It's the end, chums.  It's the end, Paratikos.");
                } else if (choice11243 === 15) {
                    this.say("After all this, he's going to need a scotch.  And some butter.");
                } else if (choice11243 === 16) {
                    this.say("Right turns are better, anyway.");
                } else if (choice11243 === 17) {
                    this.say("we don't like it here.");
                } else if (choice11243 === 18) {
                    this.say("A Voice - You don't get out much, do you?");
                } else if (choice11243 === 19) {
                    this.say("Put out that candle!  Do you want me to go blind?");
                } else if (choice11243 === 20) {
                    this.say("A Voice - AHHHHHHH!");
                } else if (choice11243 === 21) {
                    this.say("Nice one, genius.  Now get off the swingset.");
                } else if (choice11243 === 22) {
                    this.say("You must keep this to yourself.  It wouldn't do to go spreading like jam.");
                } else if (choice11243 === 23) {
                    this.say("Now just put your mouth here and blow real hard.");
                } else if (choice11243 === 24) {
                    this.say("Hang tight, lads!  This ship's going all the way!");
                } else if (choice11243 === 25) {
                    this.say("We're going to win!  Victory is in the air!");
                } else if (choice11243 === 26) {
                    this.say("There'd be something on it for you, too, of course.");
                } else if (choice11243 === 27) {
                    this.say("HA HA HA HA HA HA HA HA HA HA HA HA HA! HA HA Ha Ha ha ha he heh h...");
                } else if (choice11243 === 28) {
                    this.say("Well, it's not like I eat avacadoes or anything.");
                } else if (choice11243 === 29) {
                    this.say("Yeah, right.  You wouldn't have the guts.");
                } else if (choice11243 === 30) {
                    this.say("Give it to me straight... Am I going to die?... or are you?");
                } else if (choice11243 === 31) {
                    this.say("A carrying case for FOOLS, may be!  Which I ain't.");
                } else if (choice11243 === 32) {
                    this.say("Ok... Just checking in...");
                } else if (choice11243 === 33) {
                    this.say(
                        concat(
                            "You know, I had a space ship too, when I was your age. and on moon we",
                            String.fromCharCode(1),
                        ),
                    );
                } else if (choice11243 === 34) {
                    this.say("Look at that, eh Jess?  Just don't know when to quit, do they?");
                } else if (choice11243 === 35) {
                    this.say("You know what?  I don't think he's even listening.");
                } else if (choice11243 === 36) {
                    this.say("Hey old man, here it comes, man!  's like a big one, wot?");
                } else if (choice11243 === 37) {
                    this.say("Ten ducats if you can guess when his feeding time is.");
                } else if (choice11243 === 38) {
                    this.say("But how can we do that?  I've never even seen one!");
                } else if (choice11243 === 39) {
                    this.say("Firin' away, boss!  Jus' like there's no tomorrow!");
                } else if (choice11243 === 40) {
                    this.say("Better leave, guys.  This place is starting to turn.");
                } else if (choice11243 === 41) {
                    this.say("A juggernaut, coming fast.  Just over the next hill.");
                } else if (choice11243 === 42) {
                    this.say("When you get the light, swim for nobody's tomorrow!");
                } else if (choice11243 === 43) {
                    this.say("At LEAST a dozen, probably more...");
                } else if (choice11243 === 44) {
                    this.say("And I suppose you'll be wanting a medal?");
                } else if (choice11243 === 45) {
                    this.say("Get a leg on, mate, we've only just reached the moat.");
                } else if (choice11243 === 46) {
                    this.say("It'll never sink in... We'll be doing this forever...");
                } else if (choice11243 === 47) {
                    this.say("It won't last forever.  Wiser men than you have grown old.");
                } else if (choice11243 === 48) {
                    this.say("Yeah, but you can hardly expect me to tell her... she'd die laughing...");
                } else if (choice11243 === 49) {
                    this.say("A Voice - Now, now, Perkins.  Don't be brash.");
                } else if (choice11243 === 50) {
                    this.say('Give me an "O"!  Give me a box!  Give me a cake to put it in!');
                } else if (choice11243 === 51) {
                    this.say("A Voice - B 114... imaginary monster...  paradise... old man. sign");
                } else if (choice11243 === 52) {
                    this.say("FOr A laRk.!");
                } else if (choice11243 === 53) {
                    this.say("Just close your eyes, mate!  That's what I did.");
                } else if (choice11243 === 54) {
                    this.say("Please sir... at least make it quick");
                } else if (choice11243 === 55) {
                    this.say("Not on my watch, laddie.  Put it down.");
                } else if (choice11243 === 56) {
                    this.say("Go on, then.  Give me an excuse.  I'd LOVE that.");
                } else if (choice11243 === 57) {
                    this.say("Ok, if I'm so crazy, then WHERE IS HE?");
                } else if (choice11243 === 58) {
                    this.say("A Voice - odd... it's always stayed on the ground up til now.");
                } else if (choice11243 === 59) {
                    this.say("A Voice - Come back to bed, honey.  It's only a fox.");
                } else if (choice11243 === 60) {
                    this.say("All right, NOW you're going crazy.");
                } else if (choice11243 === 61) {
                    this.say("I'm growing a tail!  Oh GOD!");
                } else if (choice11243 === 62) {
                    this.say("For God's sake... put down the hedge clippers...");
                } else if (choice11243 === 63) {
                    this.say("NO!  EDDIE!!  NOOOOOO!!!");
                } else if (choice11243 === 64) {
                    this.say("Zookeeper... isn't that sort of an ENTRY level job?");
                } else if (choice11243 === 65) {
                    this.say("Let it go, man.  You're getting off easy.");
                } else if (choice11243 === 66) {
                    this.say("Sorry, I think we got off on the wrong foot.  My name's Jim.");
                } else if (choice11243 === 67) {
                    this.say("My daddy says I can eat anyone I want.");
                } else if (choice11243 === 68) {
                    this.say("A Voice - Twelve years I've been doing this, and I'm STILL broke.");
                } else if (choice11243 === 69) {
                    this.say("A Voice - All right, who broke my drumstick?");
                } else if (choice11243 === 70) {
                    this.say("A Voice - I prefer the spotted variety, myself.");
                } else if (choice11243 === 71) {
                    this.say("What that man needs, is a good telescope.");
                } else if (choice11243 === 72) {
                    this.say("Have a blast for me, Neddie-baby!");
                } else if (choice11243 === 73) {
                    this.say("A Voice - I heard the new one's really good.");
                } else if (choice11243 === 74) {
                    this.say("How do you turn this thing on?");
                } else if (choice11243 === 75) {
                    this.say("Sorry - things got a little rowdy while you were out.");
                } else if (choice11243 === 76) {
                    this.say("How do you eat the new one, pal.");
                } else if (choice11243 === 77) {
                    this.say("Yeah, but who the hell knows what THAT means?");
                } else if (choice11243 === 78) {
                    this.say("A Voice - I do, I do!");
                } else if (choice11243 === 79) {
                    this.say("Seventy percent lard content, and it STILL tastes like goats.");
                } else if (choice11243 === 80) {
                    this.say("A Voice - Four's strong, three's lucky.");
                } else if (choice11243 === 81) {
                    this.say("Get out of my house, you shadow-goat!");
                } else if (choice11243 === 82) {
                    this.say("She's very charming, and she's got a dry streak that I like.");
                } else if (choice11243 === 83) {
                    this.say("Nine times out of ten he's bluffing - it's the tenth you've got to watch for.");
                } else if (choice11243 === 84) {
                    this.say("Ha!  I could make a better teacake than THAT!");
                } else if (choice11243 === 85) {
                    this.say("Don't believe me?  Ask the king!");
                } else if (choice11243 === 86) {
                    this.say("I'll give you ten to one odds we come out of this alive.");
                } else if (choice11243 === 87) {
                    this.say("Look, Zolan, we're going to be millionaires!");
                } else if (choice11243 === 88) {
                    this.say("I'd like a steak and some ham, please.");
                } else if (choice11243 === 89) {
                    this.say("Mama, the cat won't smile at me!");
                } else if (choice11243 === 90) {
                    this.say("Chapter 20 - the reverse lathe.");
                }
            } else if (v_vis > 40) {
                v_wh = Math.floor(Math.random() * 98) + 1;
                const choice11428 = v_wh;
                if (choice11428 === 1) {
                    this.say("A Voice - Never mind.");
                } else if (choice11428 === 2) {
                    this.say("My God, he's a GORILLA!");
                } else if (choice11428 === 3) {
                    this.say("If, for example, I were to take this ordinary frog, I would find that...");
                } else if (choice11428 === 4) {
                    this.say("it's all within the neon brown, don't you think?");
                } else if (choice11428 === 5) {
                    this.say("we cannot find you.  where should we look?");
                } else if (choice11428 === 6) {
                    this.say(
                        concat(
                            concat(
                                String.fromCharCode(34),
                                "Clad in silver, standing astride the dawn, he bows to the spectators.",
                            ),
                            String.fromCharCode(34),
                        ),
                    );
                } else if (choice11428 === 7) {
                    this.say("'I didn't ask for sergeant Butterscotch.");
                } else if (choice11428 === 8) {
                    this.say("Take it back!  I didn't send for this.");
                } else if (choice11428 === 9) {
                    this.say("But it's mostly a land-dweller!");
                } else if (choice11428 === 10) {
                    this.say("<shakes head> no... I'm still alive...");
                } else if (choice11428 === 11) {
                    this.say("You - you don't really think - ");
                } else if (choice11428 === 12) {
                    this.say("Give me that, please.  It's not safe.");
                } else if (choice11428 === 13) {
                    this.say("You'll never die, I know you much too well.");
                } else if (choice11428 === 14) {
                    this.say("To prepare!  A lemon!");
                } else if (choice11428 === 15) {
                    this.say("Oh, I don't know.  Why don't YOU try it?");
                } else if (choice11428 === 16) {
                    this.say("Where are you going?  She didn't sing yet.");
                } else if (choice11428 === 17) {
                    this.say("So long, sun.  It's been a while.");
                } else if (choice11428 === 18) {
                    this.say("I wouldn't proceed any further, but it's just so enticing.  All that gold!");
                } else if (choice11428 === 19) {
                    this.say("Tomorrow might not be there anymore.");
                } else if (choice11428 === 20) {
                    this.say("No more, all right?  I don't want it.");
                } else if (choice11428 === 21) {
                    this.say("A Voice - I said NOTHING MUCH, alright?  All right?");
                } else if (choice11428 === 22) {
                    this.say("Oh, dear god.  You're not onto THAT again, are you?");
                } else if (choice11428 === 23) {
                    this.say("I hope not.  I really do.");
                } else if (choice11428 === 24) {
                    this.say("Never hurts to try, though, does it?");
                } else if (choice11428 === 25) {
                    this.say("You have a tendency to look at these things frondly.");
                } else if (choice11428 === 26) {
                    this.say("Chow.... Chow.  CHOMP");
                } else if (choice11428 === 27) {
                    this.say("Oh, all right.  But be quick about it.");
                } else if (choice11428 === 28) {
                    this.say("Oh... ho.  If I only had a chain.");
                } else if (choice11428 === 29) {
                    this.say("Frippely doodle day, motherf***ers!");
                } else if (choice11428 === 30) {
                    this.say("Oh yeah?  Well, mine has CARTWHEELS.");
                } else if (choice11428 === 31) {
                    this.say("I didn't know you had it in you.");
                } else if (choice11428 === 32) {
                    this.say("Just a hollow tube.  See?");
                } else if (choice11428 === 33) {
                    this.say("Would you like some turkey?");
                } else if (choice11428 === 34) {
                    this.say("Just wait a few minutes... it will probably stop on its own.");
                } else if (choice11428 === 35) {
                    this.say("All that, and a ten-spot to rest your laurels on.");
                } else if (choice11428 === 36) {
                    this.say("Just give it one good CHOMP and I'll buy you a CANDY BAR.");
                } else if (choice11428 === 37) {
                    this.say(concat(concat("Oh, I knew you could do it, Bartolom", String.fromCharCode(9)), "!"));
                } else if (choice11428 === 38) {
                    this.say("You don't know the half of it.");
                } else if (choice11428 === 40) {
                    this.say("Can you breathe all right down there?");
                } else if (choice11428 === 41) {
                    this.say("ja, I' save'd 'em all, 'em all.");
                } else if (choice11428 === 42) {
                    this.say(
                        concat(
                            concat(String.fromCharCode(14), "Here we come, walking the red carpet to nowhere"),
                            String.fromCharCode(14),
                        ),
                    );
                } else if (choice11428 === 43) {
                    this.say("Downhill mover decapitulating WHAT?");
                } else if (choice11428 === 44) {
                    this.say("Cut me some slack, cheese!  I'm only trying to help!");
                } else if (choice11428 === 45) {
                    this.say("sell it.  NOW");
                } else if (choice11428 === 46) {
                    this.say("You don't need that old 5");
                } else if (choice11428 === 46) {
                    this.say("frinnin, my frin, like a bar in henhouse, for a star");
                } else if (choice11428 === 48) {
                    this.say("Keep it up, frin, it'll get sharper yet!");
                } else if (choice11428 === 49) {
                    this.say("Oh, you've got the wit of a parrot, homie!  Who knew?");
                } else if (choice11428 === 50) {
                    this.say("Just keep walking, you've got ten paces to go.");
                } else if (choice11428 === 51) {
                    this.say('"For want of a better want."');
                } else if (choice11428 === 52) {
                    this.say('She said it was "urgent."');
                } else if (choice11428 === 53) {
                    this.say("Well, stir me in a cupcake!  Never thought I'd see YOU here!");
                } else if (choice11428 === 54) {
                    this.say("Well, I'm not going to pretend it wasn't interesting!");
                } else if (choice11428 === 55) {
                    this.say("Speak up, I'm deaf.");
                } else if (choice11428 === 56) {
                    this.say("Have it your way, I'm leaving...");
                } else if (choice11428 === 57) {
                    this.say("For a hard-tooth wrench, you're pretty frood, you know?");
                } else if (choice11428 === 58) {
                    this.say("Here... have a cracker...");
                } else if (choice11428 === 59) {
                    this.say("Say true, sai?");
                } else if (choice11428 === 60) {
                    this.say("Ten pounds, anyone?  A rat, maybe?");
                } else if (choice11428 === 61) {
                    this.say("Ah, he's just peckish.  They'll be all right.");
                } else if (choice11428 === 62) {
                    this.say("Please leave now.  I'm very busy.");
                } else if (choice11428 === 63) {
                    this.say("Have a heart cream, puffy.");
                } else if (choice11428 === 64) {
                    this.say("Take it, take it!");
                } else if (choice11428 === 65) {
                    this.say("Arms at the ready, all?");
                } else if (choice11428 === 66) {
                    this.say("What?!  That's not what he told ME!");
                } else if (choice11428 === 67) {
                    this.say("So they're shaped like animals, you say?");
                } else if (choice11428 === 68) {
                    this.say("Quick, put it out!  It's turning!");
                } else if (choice11428 === 69) {
                    this.say("How did it happen?  Hold still!");
                } else if (choice11428 === 70) {
                    this.say("Will you put that AWAY?");
                } else if (choice11428 === 71) {
                    this.say("This is the LAST time I let you talk me into this.");
                } else if (choice11428 === 72) {
                    this.say("Typical doormouse...");
                } else if (choice11428 === 73) {
                    this.say("But I already GAVE you a flower.");
                } else if (choice11428 === 74) {
                    this.say("Several times already, today.");
                } else if (choice11428 === 75) {
                    this.say("Come on!  Hurry up!");
                } else if (choice11428 === 76) {
                    this.say("If we're late he's going to KILL us!");
                } else if (choice11428 === 77) {
                    this.say("That's what we did LAST time, remember?");
                } else if (choice11428 === 78) {
                    this.say("ted's here.  he's angry.  he wants to talk.");
                } else if (choice11428 === 79) {
                    this.say("Tell me something I don't know.");
                } else if (choice11428 === 80) {
                    this.say("You can't know that!");
                } else if (choice11428 === 81) {
                    this.say("Just give him a crumpet and he'll roll over real easy.");
                } else if (choice11428 === 82) {
                    this.say("Please, sir - a penny for the lazy?");
                } else if (choice11428 === 83) {
                    this.say("I'll have you in arms, ya hooligan!");
                } else if (choice11428 === 84) {
                    this.say("Just bear with me for a second.");
                } else if (choice11428 === 85) {
                    this.say("The monster fiddle-golem.");
                } else if (choice11428 === 86) {
                    this.say("So you mean EVERYONE forgot?");
                } else if (choice11428 === 87) {
                    this.say("Time to start looking for a new job, pal.");
                } else if (choice11428 === 88) {
                    this.say("Nine times nine times nine times nine times nine....  Times two...");
                } else if (choice11428 === 89) {
                    this.say("Why don't we try something different today?");
                } else if (choice11428 === 90) {
                    this.say("SOMEONE's been at the cookie jar...");
                } else if (choice11428 === 91) {
                    this.say("Girl in a red striped raincoat... Boy with a blue plaid sleeve...");
                } else if (choice11428 === 92) {
                    this.say("Several at once, you say?");
                } else if (choice11428 === 93) {
                    this.say("But those four are MINE!");
                } else if (choice11428 === 94) {
                    this.say("...at over two hundred miles per hour, the diving falcon is among the fastest...");
                } else if (choice11428 === 95) {
                    this.say("Brighten the mood with some frood food, dude.");
                } else if (choice11428 === 96) {
                    this.say("Listen to your mother, now.");
                } else if (choice11428 === 97) {
                    this.say("Not until you finish your peas.");
                } else if (choice11428 === 98) {
                    this.say("Haven't you ever seen one before?");
                }
            } else if (v_vis > 20) {
                v_wh = Math.floor(Math.random() * 77) + 1;
                const choice11627 = v_wh;
                if (choice11627 === 1) {
                    this.say("Who ever really believed that, anyways?");
                } else if (choice11627 === 2) {
                    this.say("But what if god is real - wouldn't he be angry?");
                } else if (choice11627 === 3) {
                    this.say("False alarm.");
                } else if (choice11627 === 4) {
                    this.say("Green... it's fading.");
                } else if (choice11627 === 5) {
                    this.say("Could be, could be...");
                } else if (choice11627 === 6) {
                    this.say("Tomorrow might be an alright day to die...");
                } else if (choice11627 === 7) {
                    this.say("-- Nirvana.");
                } else if (choice11627 === 8) {
                    this.say("Why is this happening?");
                } else if (choice11627 === 9) {
                    this.say("Everything has this odd bluish tinge...");
                } else if (choice11627 === 10) {
                    this.say("That Didn't Really Happen.");
                } else if (choice11627 === 11) {
                    this.say("My, but you're a clever one.");
                } else if (choice11627 === 12) {
                    this.say("I've been there already.  It's not actually that great.");
                } else if (choice11627 === 13) {
                    this.say("All this will seem very funny when you're an octagenarian.");
                } else if (choice11627 === 14) {
                    this.say("Give it my best.");
                } else if (choice11627 === 15) {
                    this.say("A comet, a prophecy of doom!  Forsooth!");
                } else if (choice11627 === 16) {
                    this.say("and you forgot to feed the dog.");
                } else if (choice11627 === 17) {
                    this.say("Your favorite color is cheese.");
                } else if (choice11627 === 18) {
                    this.say("You're too late.  You missed it.");
                } else if (choice11627 === 19) {
                    this.say("Grab hold, heathens!  Save yourselves...");
                } else if (choice11627 === 20) {
                    this.say("Well, yes, but given the current state of interrency...");
                } else if (choice11627 === 21) {
                    this.say("Averages are the key here.");
                } else if (choice11627 === 22) {
                    this.say("Frumply... heh, heh.");
                } else if (choice11627 === 23) {
                    this.say("Curie, curei, curiathon.");
                } else if (choice11627 === 24) {
                    this.say("Generally speaking, no.");
                } else if (choice11627 === 25) {
                    this.say("Once more, chums - from the top.");
                } else if (choice11627 === 26) {
                    this.say("Well, that was certainly entertaining.");
                } else if (choice11627 === 27) {
                    this.say("Hard to say, really.  But I think you might be right.");
                } else if (choice11627 === 28) {
                    this.say("No, I doubt it.");
                } else if (choice11627 === 29) {
                    this.say("shimmering water");
                } else if (choice11627 === 30) {
                    this.say("Have a care, will you?  This is a brand-new day!");
                } else if (choice11627 === 31) {
                    this.say("A very, very, VERY slow horse.");
                } else if (choice11627 === 32) {
                    this.say(concat(concat("Good one, man.  Touch", String.fromCharCode(9)), "."));
                } else if (choice11627 === 33) {
                    this.say("It didn't seem like any big deal to me.");
                } else if (choice11627 === 34) {
                    this.say("So many fronds in this pond!");
                } else if (choice11627 === 35) {
                    this.say(concat(concat("Weasely weasely weasely weel - ", String.fromCharCode(14)), " -"));
                } else if (choice11627 === 36) {
                    this.say("a bar in a henhouse, a toy in a tree, a cripple is running, a blindy can see");
                } else if (choice11627 === 37) {
                    this.say("Hey!  What's up?");
                } else if (choice11627 === 38) {
                    this.say("Ten more paces should finish it, yeah?");
                } else if (choice11627 === 39) {
                    this.say("Seven years to rensignhouse, seven beers'll do ya.");
                } else if (choice11627 === 40) {
                    this.say("Let's have a round of applause... for the KING!");
                } else if (choice11627 === 41) {
                    this.say("What I wouldn't give for a couple of sausages right now!");
                } else if (choice11627 === 42) {
                    this.say("I met a sorry bloke one evening, coming home from tea...");
                } else if (choice11627 === 43) {
                    this.say("It's all good...  give it a second.");
                } else if (choice11627 === 44) {
                    this.say("No, not especially.");
                } else if (choice11627 === 45) {
                    this.say("everyone has their favorites, it's true...");
                } else if (choice11627 === 46) {
                    this.say("Well, at least it's not so glossy now...");
                } else if (choice11627 === 47) {
                    this.say("None too garish, though, is it?");
                } else if (choice11627 === 48) {
                    this.say("Lie, nut core a lever nun.");
                } else if (choice11627 === 49) {
                    this.say("No, but nothing does, does it?");
                } else if (choice11627 === 50) {
                    this.say("Oh, you bloody weasel!");
                } else if (choice11627 === 51) {
                    this.say("WHEEE!  One more time!");
                } else if (choice11627 === 52) {
                    this.say("Are we there yet?");
                } else if (choice11627 === 53) {
                    this.say("Oh what a fine day it is!");
                } else if (choice11627 === 54) {
                    this.say("Badabum, badabing!");
                } else if (choice11627 === 55) {
                    this.say("Oh, would you look at the time...");
                } else if (choice11627 === 56) {
                    this.say("I hope it's tuesday tomorrow...  we haven't had one in such a long time...");
                } else if (choice11627 === 57) {
                    this.say("ooh, that smarts!");
                } else if (choice11627 === 58) {
                    this.say("Heh heh heh... oh, that was pretty good...");
                } else if (choice11627 === 59) {
                    this.say("Hoot Hoot!");
                } else if (choice11627 === 60) {
                    this.say("Say hello to greener pastures, baby.");
                } else if (choice11627 === 61) {
                    this.say("Hellooo mister Sun!");
                } else if (choice11627 === 62) {
                    this.say("Now THIS is what I call consciousness.");
                } else if (choice11627 === 63) {
                    this.say("How much gold have I got now?  I forget.");
                } else if (choice11627 === 64) {
                    this.say("Well it isn't easy, being master of your own destiny.");
                } else if (choice11627 === 65) {
                    this.say("Nice, dude.  Nice.");
                } else if (choice11627 === 66) {
                    this.say("Never again!");
                } else if (choice11627 === 67) {
                    this.say("Frum diddle diddle um, frum diddle ay...");
                } else if (choice11627 === 68) {
                    this.say("Gee, that's glum.");
                } else if (choice11627 === 69) {
                    this.say("But how could that be?");
                } else if (choice11627 === 70) {
                    this.say("Whoa-oh, whoa, whoa, whoa, whoa, whoa-oh!");
                } else if (choice11627 === 71) {
                    this.say("Reality - who needs it?");
                } else if (choice11627 === 72) {
                    this.say("I do believe I just heard a wombat.");
                } else if (choice11627 === 73) {
                    this.say("Ok, we don't have time for this.");
                } else if (choice11627 === 74) {
                    this.say("I've got everything I need, right here.");
                } else if (choice11627 === 75) {
                    this.say("I'll just give 'em the old one-two.");
                } else if (choice11627 === 76) {
                    this.say("Just give me a couple of sea-biscuits, and I'm good to go.");
                } else if (choice11627 === 77) {
                    this.say("Wouldn't you know it, I'm a completely miserable poet.");
                }
            } else {
                v_wh = Math.floor(Math.random() * 10) + 1;
                const choice11786 = v_wh;
                if (choice11786 === 1) {
                    this.say("-- All you need is love...");
                } else if (choice11786 === 2) {
                    this.say("-- I am the eggman...  I am the walrus!");
                } else if (choice11786 === 3) {
                    this.say("-- coo coo cachoo!");
                } else if (choice11786 === 4) {
                    this.say("-- pick up the duck... emily cries.");
                } else if (choice11786 === 5) {
                    this.say("-- Who, indeed?");
                } else if (choice11786 === 6) {
                    this.say("Shhhh...");
                } else if (choice11786 === 7) {
                    this.say("I am he as you are he as you are me as we are all together!...");
                } else if (choice11786 === 8) {
                    this.say("What's going on?");
                } else if (choice11786 === 9) {
                    this.say("'^^^////*'");
                } else if (choice11786 === 10) {
                    this.say("Hey, I'm alive!");
                }
            }
        }
        if (false) // Dormant lines from the original visions routine
        {
            this.say("He's had a jigger, and then some.");
            this.say("A Voice - All right, I admit it is a bit odd...");
            this.say("A Voice - Don't toy with me, friend.");
            this.say("Several more today... I think they're spreading...");
            this.say("A Voice - Sigh... Portugese roses always were the queen's favorite...");
            this.say("Yavelspigot!");
            this.say("You get out of here this instant!");
            this.say("But Gardon, honey, they've ALL got weak spots.");
            this.say("Assistant -- Every time you do that, I get the shivers.");
            this.say("I hate it when they get all crumbly like this.");
            this.say("Nothing doing, buster, I'm still eating your house.");
            this.say("No time like yesterday, but it's too late for that.");
            this.say("Assistant -- No one in his right mind would do such a thing.");
            this.say("Ah, good... these will make ideal nesting material.");
            this.say("I wish we had more food.");
            this.say("You think you can do better?  Fine.");
            this.say("I wonder what makes it do that...");
            this.say("They've lived here for centuries... some say they make excellent cookies.");
            this.say("By Jove, man!  I think we've done it!");
            this.say("The largest we've ever seen.  Just give me five men and a rowboat.");
            this.say("A Voice - You'll have to get past me, first.");
            this.say("A Voice - Damn it, I've cut myself.");
            this.say("With a little more gold, I could buy a ");
        }
        if (s.flags[12] == 0 && s.higain == 0 && s.flags[13]) {
            this.ink(4);
            if (s.hilev == 99) {
                this.say("A Voice - Ignore the others.  They are only a distraction.");
            } else if (s.hilev == 98) {
                this.say("A Voice - I am your spirit guide.  Listen carefully.");
            } else if (s.hilev == 97) {
                this.say("A Voice - You are seeking the entryway to paradise.");
            } else if (s.hilev == 93) {
                this.say("A Voice - The entryway is at the end of the Eastern Highway.");
            } else if (s.hilev == 92) {
                this.say("A Voice - You can only enter while you are in this trance.");
            } else if (s.hilev == 90) {
                s.invisible = 30;
                s.r = 1;
                s.hilev = 0;
                await this.Look();
                this.ink(4);
                this.say("A Voice - You are now in the center of town.");
                s.hilev = 90;
            } else if (s.hilev == 89) {
                this.say("A Voice - Quickly now, before the trance wears off - go east.");
            } else if (s.hilev == 88) {
                this.say("A Voice - Step off the end of the highway, into the meadow...");
            } else if (s.hilev == 86) {
                this.say("A Voice - It will no longer be the meadow.  You will find Benconovic.");
            } else if (s.hilev == 85) {
                this.say("hurry!");
            } else if (s.hilev == 84) {
                this.say("A Voice - if you screw it up this time, you'll have to mix up another");
                this.say("          batch of visions.");
            } else if (s.hilev == 82) {
                this.say("Good luck...");
            }
        } else if (s.b_n[114] != "x" && s.flags[12] && s.higain == 0 && s.flags[13]) {
            this.ink(4);
            if (s.hilev == 95) {
                this.say("A Voice - I am your spirit guide.  You know what to do.");
            } else if (s.hilev == 94) {
                s.invisible = 30;
                s.r = 1;
                s.hilev = 0;
                await this.Look();
                this.ink(4);
                this.say("A Voice - You are now in the center of town.");
                s.hilev = 94;
            } else if (s.hilev == 93) {
                this.say("A Voice - Head east.  You will encounter no opposition.");
            } else if (s.hilev == 92) {
                this.say("A Voice - Good luck");
            } else if (s.hilev == 91) {
                this.say("A Voice - Go!");
            } else if (s.hilev == 90) {
                this.say("A Voice - Hurry on!");
            }
        }
        this.ink(0);
    }

    // A3.BAS line 11901
    Weapon(v_left = 0): void {
        const s = this.state;
        let v_w = "";
        let v_wtype = "";
        let v_dam = 0;
        let v_pdam = 0;
        let v_mdam = 0;
        if (v_left) {
            v_w = s.w2n;
        } else {
            v_w = s.wn;
        }
        if (v_w == "") {
            v_w = "fist";
        }
        const choice11910 = lower(v_w);
        if (choice11910 === "fist") {
            v_wtype = "Club";
            v_dam = 1;
        } else if (choice11910 === "club") {
            v_wtype = "Club";
            v_dam = 1.8;
        } else if (choice11910 === "dwarven staff") {
            v_wtype = "Club";
            v_dam = 2.1;
        } else if (choice11910 === "rake") {
            v_wtype = "Club";
            v_dam = 1;
            v_pdam = 0.5;
        } else if (choice11910 === "shovel") {
            v_wtype = "Club";
            v_dam = 1.6;
            v_pdam = 0.2;
        } else if (choice11910 === "spiked club") {
            v_wtype = "Club";
            v_dam = 2;
            v_pdam = 0.8;
        } else if (choice11910 === "mace") {
            v_wtype = "Club";
            v_dam = 2.5;
            v_pdam = 0.5;
        } else if (choice11910 === "metal bar") {
            v_wtype = "Club";
            v_dam = 3;
        } else if (choice11910 === "shortsword") {
            v_wtype = "Sword";
            v_dam = 1;
            v_pdam = 2;
        } else if (choice11910 === "broadsword") {
            v_wtype = "Sword";
            v_dam = 0.8;
            v_pdam = 2.5;
        } else if (choice11910 === "scimitar") {
            v_wtype = "Sword";
            v_dam = 0.2;
            v_pdam = 3.2;
            v_mdam = 0;
        } else if (choice11910 === "longsword") {
            v_wtype = "Sword";
            v_dam = 1.2;
            v_pdam = 2.5;
        } else if (choice11910 === "silver sword") {
            v_wtype = "Sword";
            v_dam = 2;
            v_pdam = 3.45;
        } else if (choice11910 === "channeled blade") {
            v_wtype = "Sword";
            v_dam = 0;
            v_pdam = 4.5;
            v_mdam = 1;
        } else if (choice11910 === "gleaming sword") {
            v_wtype = "Sword";
            v_dam = 1;
            v_pdam = 1.8;
            v_mdam = 2;
        } else if (choice11910 === "mighty excalabor") {
            v_wtype = "Sword";
            v_dam = 3;
            v_pdam = 3;
            v_mdam = 2;
        } else if (choice11910 === "glory blade") {
            v_wtype = "Sword";
            v_dam = 5;
            v_pdam = 5;
            v_mdam = 5;
        } else if (choice11910 === "death scythe") {
            v_wtype = "Sword";
            v_pdam = 16;
        } else if (choice11910 === "monogrammed pen") {
            v_wtype = "Spear";
            v_pdam = 1;
            v_dam = 0.5;
        } else if (choice11910 === "dagger") {
            v_wtype = "Spear";
            v_pdam = 1.8;
            v_dam = 0.3;
        } else if (choice11910 === "rapier") {
            v_wtype = "Spear";
            v_pdam = 2.4;
        } else if (choice11910 === "spear") {
            v_wtype = "Spear";
            v_pdam = 2.5;
            v_dam = 0.5;
        } else if (choice11910 === "lance") {
            v_wtype = "Spear";
            v_pdam = 3.25;
            v_dam = 0.5;
        } else if (choice11910 === "trident") {
            v_wtype = "Spear";
            v_pdam = 4;
            v_dam = 1;
        } else if (choice11910 === "razortine") {
            v_wtype = "Spear";
            v_pdam = 4.5;
            v_dam = 2;
            v_mdam = 3;
        } else if (choice11910 === "wand") {
            v_wtype = "Burn";
            v_mdam = 1;
        } else if (choice11910 === "ivory staff") {
            v_wtype = "Burn";
            v_mdam = 2.25;
        }
        if (v_left == 0) {
            s.wn = v_w;
            s.wntype = v_wtype;
            s.wd = v_dam;
            s.wpd = v_pdam;
            s.wmd = v_mdam;
        } else {
            s.w2n = v_w;
            s.wntype2 = v_wtype;
            s.w2d = v_dam;
            s.w2pd = v_pdam;
            s.w2md = v_mdam;
        }
    }
}
