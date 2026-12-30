import { Character, type CharacterParams } from "../../game/character.js";
import type { GameState } from "../../game/game.js";
import type { NpcFlags } from "./state.js";
import type { A3 } from "./game.js";

const concat = (left: unknown, right: unknown) => String(left) + String(right);
type State = A3["state"];
export type BattleStats = Pick<State, Extract<keyof State, `sb_${string}`>>;

type BattleHook = (this: A3Character) => void;

interface A3CharacterParams extends CharacterParams {
    appearance?: (this: A3Character) => string;
    alternateForm?: (this: A3Character) => string | undefined;
    canEngage?: (this: A3Character) => boolean;
    weaponType?: string;
    spell?: string;
    min?: number;
    max?: number;
    hidden?: boolean;
    seesInvisible?: boolean;
    dispelsInvisibility?: boolean;
    nextForm?: string;
    offhandEvasion?: number;
    meleeDamage?: (damage: number, state: State, offhand: boolean) => number;
    petDamage?: (damage: number, pet: string) => number;
    distracted?: (this: A3Character) => boolean;
}

export class A3Character extends Character {
    declare game: A3;
    get room() { return this.isPlayer ? this.game.state.r : this.game.state.b[this.slot]; }
    slot = -1;
    stats!: BattleStats;
    destination = 0;
    gone = false;
    stuck = false;
    declare pendingDodge?: { direction: string, attempted: Set<A3Character> };
    drops: string[] = [];
    gold = 0;
    flee?: (room: number, direction: string) => void;

    readonly appearance: (this: A3Character) => string;
    readonly alternateForm?: A3CharacterParams["alternateForm"];
    readonly canEngage?: A3CharacterParams["canEngage"];
    private readonly defaultChase: boolean;
    readonly weaponType: string;
    readonly spell: string;
    readonly min: number;
    readonly max: number;
    readonly hidden: boolean;
    readonly seesInvisible: boolean;
    readonly dispelsInvisibility: boolean;
    readonly nextForm?: string;
    readonly offhandEvasion?: number;
    readonly meleeDamage?: A3CharacterParams["meleeDamage"];
    readonly petDamage?: A3CharacterParams["petDamage"];
    readonly distracted: (this: A3Character) => boolean;
    private prepare?: BattleHook;
    beforeDeath?: BattleHook;
    mainHand?: BattleHook;
    offHand?: BattleHook;
    declare flags: NpcFlags;
    attacking = false;
    fleeing = false;
    entering = false;
    private spawn?: BattleHook;
    ambush?: BattleHook;
    vanish?: BattleHook;

    constructor(params: A3CharacterParams) {
        super({
            respawns: false,
            pacifist: !params.max_hp,
            pronouns: { subject: "He", object: "him", possessive: "his" },
            fight_description: params.name ?? params.key,
            ...params,
        });
        this.appearance = params.appearance ?? (() => this.alternateForm?.() ?? this.name);
        this.alternateForm = params.alternateForm;
        this.canEngage = params.canEngage;
        this.defaultChase = this.chase;
        this.weaponType = params.weaponType ?? this.attackVerb;
        this.spell = params.spell ?? "";
        this.min = params.min ?? 0;
        this.max = params.max ?? 0;
        this.hidden = params.hidden ?? false;
        this.seesInvisible = params.seesInvisible ?? false;
        this.dispelsInvisibility = params.dispelsInvisibility ?? false;
        this.nextForm = params.nextForm;
        this.offhandEvasion = params.offhandEvasion;
        this.meleeDamage = params.meleeDamage;
        this.petDamage = params.petDamage;
        this.distracted = params.distracted ?? (() => false);

        // A3 handles recovery and retaliation in its own combat loop.
        this.offTimer("recover");
        this.off("attack").off("dialog");
        this.fightMove(async () => this.game.OpponentSpells(this.flee));
    }

    dialog(action: (this: A3Character, player: Character) => Promise<void>) {
        return super.onDialog(action.bind(this));
    }

    override onAttack(action: (this: A3Character, attacker: Character) => Promise<void>) {
        return super.onAttack(action.bind(this));
    }

    override onEncounter(action: (this: A3Character, other: Character) => Promise<void>) {
        return super.onEncounter(action.bind(this));
    }

    override onDeath(action: (this: A3Character, cause: unknown) => Promise<void>) {
        return super.onDeath(action.bind(this));
    }

    override fightMove(action: (this: A3Character) => Promise<void>) {
        return super.fightMove(action.bind(this));
    }

    onPrepare(action: BattleHook) { this.prepare = action; return this; }
    onBeforeDeath(action: BattleHook) { this.beforeDeath = action; return this; }
    onMainHand(action: BattleHook) { this.mainHand = action; return this; }
    onOffHand(action: BattleHook) { this.offHand = action; return this; }
    onAmbush(action: BattleHook) { this.ambush = action; return this; }
    onVanish(action: BattleHook) { this.vanish = action; return this; }
    onSpawn(action: BattleHook) { this.spawn = action; return this; }

    initializeSlot(flags: NpcFlags, spawning: boolean) {
        this.flags = flags;
        this.chase = flags.chase ?? this.defaultChase;
        if (spawning) this.spawn?.();
    }

    override onIdle(action: ((this: A3Character) => Promise<void>) | null) {
        return super.onIdle(action?.bind(this) ?? null);
    }

    // A3 collects simultaneous attackers before starting its shared tick scheduler.
    // Dispatch the same hooks as Character without also starting an A2D fight.
    override async encounter(other: Character, entering = true) {
        this.attacking = false;
        this.fleeing = false;
        if (this.dead || !other.isPlayer) return;
        if (this.game.state.invisible && !this.seesInvisible) return;
        this.attacking = this.hostile || !!this.flags.angry;
        this.entering = entering;
        try {
            await this._onEncounter?.(other);
        } finally {
            this.entering = false;
        }
        if (this.flags.reformed || this.flags.pacified) this.attacking = false;
    }

    override async idle() {
        this.stuck = false;
        if (this.dead || this.flags.stationary) return;
        await this._onIdle?.();
    }

    override get roomPosition() { return super.roomPosition; }
    override set roomPosition(position: string) { this.setRoomPosition(position); }

    startBattle(position: string, stats: BattleStats) {
        this.stats = stats;
        this.roomPosition = position;
        this.time = 0;
        this.gone = false;
        this.destination = 0;
        this.pendingDodge = undefined;
        this.offTimer("attack");
        this.drops = [];
        this.gold = 0;
        return this;
    }

    // Existing A3 damage formulas operate on the selected opponent's sb_* fields.
    prepareBattle() {
        const s = this.game.state;
        if (this.pacifist) return;
        s.sb_n = this.fight_description;
        s.sb_mhp = this.max_hp;
        s.sb_dam = this.base_damage.blunt ?? 0;
        s.sb_pdam = this.base_damage.sharp ?? 0;
        s.sb_mdam = this.base_damage.magic ?? 0;
        s.sb_ac = this.buff_defense_additive("blunt");
        s.sb_acpd = this.buff_defense_additive("sharp");
        s.sb_acmd = this.buff_defense_additive("magic");
        s.sb_co = this.coordination;
        s.sb_ag = this.agility;
        s.sb_wn = this.weaponName;
        s.sb_wntype = this.weaponType;
        s.sb_spell = this.spell;
        s.sb_maglev = this.magic_level;
        s.sb_min = this.min;
        s.sb_max = this.max;
        s.sb_gend = this.pronouns.subject;
        this.prepare?.();
    }
}

export const actions = {
    wander({ stayInArea = false, enabled }: {
        stayInArea?: boolean;
        enabled?: (npc: A3Character) => boolean;
    } = {}) {
        return async function (this: A3Character) {
            if (enabled && !enabled(this)) return;
            const s = this.game.state;
            const room = this.room;
            const exits = [s.no[room], s.ea[room], s.so[room], s.we[room]];
            // Four directional rolls and two chances to remain in place.
            let roll: number;
            do {
                this.game.guard();
                roll = Math.floor(Math.random() * 6);
                if (!exits.some(Boolean)) {
                    this.stuck = true;
                    this.flags.stationary = true;
                    return;
                }
            } while (this.fleeing && this.room === s.r && !s.invisible && exits[roll] === 0);
            const destination = exits[roll];
            if (!destination || (stayInArea && s.desc[destination] !== s.desc[room])) return;
            this.game.moveNpc(this, destination, roll);
        };
    },

    attackIfWeak(hp: number) {
        return async function (this: A3Character, player: Character) {
            if (player.hp < hp) this.attacking = true;
        };
    },

    async flee(this: A3Character) {
        this.fleeing = true;
    },

    async attackPlayer(this: A3Character) {
        this.attacking = true;
    },
};

export const characters: Record<string, (game: GameState) => A3Character> = {
    player(game: GameState) {
        const s = (game as A3).state;
        return new A3Character({
            game,
            key: "player",
            name: s.name,
            isPlayer: true,
            max_hp: s.mhp,
            max_sp: s.msp,
            max_mp: s.mmp,
            pacifist: false,
        });
    },

    adder(game: GameState) {
        return new A3Character({
            game,
            key: "adder",
            hostile: true,
            max_hp: 12,
            agility: 7,
            coordination: 10,
            damage: { sharp: 10 },
            armor: { blunt: 1, sharp: 2 },
            weaponName: "fangs",
            attackVerb: "stab",
            weaponType: "spear",
            spell: "poison",
            magic_level: 2,
        });
    },

    archibald(game: GameState) {
        return new A3Character({
            game,
            key: "archibald",
            name: "Archibald",
        }).dialog(async function () {
            const game = this.game;
            const s = game.state;
            if (s.flags[3] == 0) {
                game.say("Well hello there young person!  If you're interested in training please");
                game.say("read my sign, which I had carved by a woodcarver.  It will tell you about");
                game.say('the "other" classes I teach.  Otherwise feel free to have a cookie.');
            } else {
                game.say("I'm so distraught to hear about the governor.  He's usually such a healthy");
                game.say("man.  It's too bad that old herbalist woman isn't around anymore.  She'd");
                game.say("probably able to help.  You know actually she might still be around someplace.");
                game.say("Was it Ebon street she used to live on?  I'm not sure.  I went to her a couple");
                game.say("of times for lung remedies years ago before I quit smoking.  They worked very");
                game.say("well. You know, I think she had a grandchild a while back too.  Yes, the more I");
                game.say("think of it the more I realize she's probably still alive.  You should find her.");
                game.say("Her grandchild probably knows where she lives.  Anywho...  about this thing...");
            }
        });
    },

    "armed thug"(game: GameState) {
        return new A3Character({
            game,
            key: "armed thug",
            fight_description: "armed thug",
            max_hp: 300,
            agility: 5,
            coordination: 3,
            damage: { blunt: 60 },
            weaponName: "metal bar",
            attackVerb: "club",
            weaponType: "club",
            spell: "reincarnate",
            magic_level: 1,
            min: 1,
            max: 1,
        }).onDeath(async function () {
            const game = this.game;
            const s = game.state;
            this.drops.push("metal bar");
            if (s.sb_maglev == 0) {
                game.say("--Potions Dealer flees to the West");
                await game.CreateOBJ(133, "bag of gold", 771);
                await game.CreateOBJ(133, "mushroom");
                await game.CreateOBJ(133, "mushroom");
                await game.CreateOBJ(133, "flask of wine");
            }
        });
    },

    asp(game: GameState) {
        return new A3Character({
            game,
            key: "asp",
            hostile: true,
            max_hp: 16,
            agility: 8,
            coordination: 10,
            damage: { sharp: 15 },
            armor: { blunt: 1, sharp: 6, magic: 25 },
            weaponName: "fangs",
            attackVerb: "stab",
            weaponType: "spear",
            spell: "poison",
            magic_level: 2,
        });
    },

    "baby spritzer"(game: GameState) {
        return new A3Character({
            game,
            key: "baby spritzer",
            alignment: "spritzer clan",
            fight_description: "potent baby spritzer",
            max_hp: 25,
            agility: 0,
            coordination: 1,
            damage: { blunt: 8, sharp: 2 },
            armor: { blunt: 1 },
            weaponName: "spritzer power",
            attackVerb: "club",
            weaponType: "Club",
            spell: "sleep",
            magic_level: 45,
            min: 1,
            max: 4,
        }).onDeath(async function () {
            this.drops.push("spritzer hair");
        });
    },

    "barley moa"(game: GameState) {
        return new A3Character({
            game,
            key: "barley moa",
            hostile: true,
            fight_description: "gold-feathered barley moa",
            max_hp: 150,
            agility: 5,
            coordination: 5,
            damage: { blunt: 10, sharp: 20 },
            weaponName: "scythe-like beak",
            attackVerb: "sword",
            weaponType: "sword",
        }).onIdle(actions.wander({ stayInArea: true }));
    },

    "bearded dwarf"(game: GameState) {
        return new A3Character({
            game,
            key: "bearded dwarf",
            max_hp: 120,
            agility: 2,
            coordination: 8,
            damage: { blunt: 20, magic: 20 },
            armor: { blunt: 20, sharp: 10 },
            weaponName: "dwarven staff",
            attackVerb: "club",
            weaponType: "Club",
        }).onEncounter(async function () {
            if (this.slot !== 25) await actions.attackPlayer.call(this);
        }).dialog(async function () {
            const game = this.game;
            game.say("All us dwarves in this forest live in constant fear of the Spindle Giant.");
            game.say("He's been here ever since we can remember... which is a long way back.  No");
            game.say("one even tries to fight him anymore, too many of us have already died trying.");
            game.say();
            game.say("A hard blow with a blunt object is the only thing likely to shatter those");
            game.say("spindly legs of his... though you'd have a job hitting him, he's pretty quick.");
        }).onPrepare(function () {
            const game = this.game;
            const s = game.state;
            if (this.flags.reformed) {
                game.say("Now way.  You're not dragging me into THAT again.");
                s.sb_mhp = 0;
            }
        }).onDeath(async function () {
            const game = this.game;
            const s = game.state;
            this.drops.push("dwarven staff");
            this.gold = 20;
            this.flags.reformed = true;
            this.flags.angry = false;
        });
    },

    "beatific monster"(game: GameState) {
        return new A3Character({
            game,
            key: "beatific monster",
            appearance() {
                const s = this.game.state;
                if (s.flags[25] || s.trance === 7) return "";
                return s.flags[24] === -1 || s.trance === 6 ? "living statue" : this.name;
            },
            canEngage() {
                const s = this.game.state;
                return !s.blind || !!s.flags[14] || s.sb_n !== this.fight_description;
            },
            hostile: true,
            seesInvisible: true,
            dispelsInvisibility: true,
            pronouns: { subject: "She", object: "her", possessive: "her" },
            fight_description: "Beatific Monster",
            max_hp: 10000,
            agility: 19,
            coordination: 1000,
            armor: { blunt: 100, sharp: 100, magic: 100 },
            weaponName: "death scythe",
            attackVerb: "sword",
            weaponType: "sword",
            spell: "hum",
            magic_level: 150,
            min: 1,
            max: 4,
        }).onAttack(async function () {
            const s = this.game.state;
            if (s.sb_n === this.fight_description && s.hilev > 40 && (!s.blind || s.flags[14])) s.sb_hp /= 2;
        }).onAmbush(function () {
            const game = this.game;
            if (game.state.ass === 1 && game.state.sb_n === this.fight_description) {
                game.ink(5);
                game.say("Assistant -- You can't win...");
                game.ink(0);
            }
        }).onBeforeDeath(function () {
            const game = this.game;
            const s = game.state;
            if (s.sb_n !== this.fight_description) return;
            s.sb_maglev -= 50;
            if (s.sb_maglev > 0) {
                game.ink(5);
                game.say("----------------------------------------");
                game.say("Beatific monster hums softly to herself.");
                s.sb_hp = s.sb_mhp;
            }
        }).onPrepare(function () {
            const game = this.game;
            const s = game.state;
            s.sb_pdam = s.mhp + s.acpd / 2 + 100;
            if (s.trance == 6 || s.flags[24] == -1) {
                s.sb_pdam = 150;
                s.sb_mhp = 2000;
                s.sb_n = "living statue";
                s.sb_spell = "";
            }
        }).onDeath(async function () {
            const game = this.game;
            const s = game.state;
            s.sb_exp += 2000;
            this.drops.push("death scythe");
            this.drops.push("bag of gold");
            this.drops.push("gold potion");
            this.drops.push("gold potion");
            s.flags[19] = -1;
            s.i[143] = 21;
            s.b[121] = 0;
        });
    },

    beggar(game: GameState) {
        return new A3Character({
            game,
            key: "beggar",
        }).dialog(async function () {
            const game = this.game;
            const s = game.state;
            let answer: string;
            if (s.flags[8] == 0 && s.flags[9] == 0) {
                game.say("Could you afford me 10 gp of spare change? (y /n)");
                answer = await game.GetYN();
                if (answer == "y") {
                    if (s.gp < 10) {
                        game.say("You don't have that.");
                        return;
                    }
                    game.say("Hey, thanks!");
                    s.gp = s.gp - 10;
                    s.flags[8] = -1;
                } else {
                    game.say("Generosity is a virtue.");
                }
            } else if ((s.flags[9] == 0 && s.flags[8] == -1) || (s.flags[9] == -1 && s.flags[8] == 0)) {
                if (s.flags[9] == 0) {
                    game.say("Oh, right, you gave me ten bucks, didn't you?  I owe you something in");
                    game.say("exchange.  I will share some of my knowledge with you:");
                    game.say("This whole area was once a part of Adilon.  There were houses, shops, all");
                    game.say("kinds of things here.  Then about a hundred years ago a violent civil war");
                    game.say("broke out, and the whole town was burned to the ground.  They just never");
                    game.say("got around to rebuilding this part.");
                    await game.Pause(11);
                    game.say("Hey, I'll bet you didn't know I used to be a history professor?  For");
                    game.say("another $20 I can tell you the way to paradise, as according to Heron the");
                    game.say("ancient scholar.");
                } else {
                    game.say("You want to hear about the way to paradise now?");
                    game.say("If you've got 20 gold, my offer still stands.");
                }
                game.say("Pay 20gp?  (Y/N)");
                if ((await game.GetYN()) == "y") {
                    s.gp = s.gp - 20;
                    game.say("Alright, here's what you need to know:");
                    game.say("  According to Heron, paradise is actually quite close by.  Closer than");
                    game.say("you would guess, in fact, but not easy to get to.  The nearest entrance ");
                    game.say("is somewhere in our very own town.  The exact location is lost, most");
                    game.say("unfortunately - but, there may still be a way to find it.  I will tell");
                    game.say("you about that, too.");
                    await game.Pause(10);
                    game.say("  This is just something I dug up in the ancient scrolls when I was a");
                    game.say("young doctorate student, understand.  The text was incomplete, but here's");
                    game.say("what I learned from it:");
                    game.say("  To start with you are going to have to go to the mushroom forest and");
                    game.say("find yourself a nice dwarf mushroom.  They aren't too common, but look");
                    game.say("hard enough and you are sure to find one laying around somewhere.  Next");
                    game.say("you need a good flask of wine, probably from the grocer's downtown, and a");
                    game.say("beaker of special brewing acid from the magic store.  All this is going");
                    game.say("to make you a potion which will put you into a special magical trance,");
                    game.say("where hopefully a vision will appear and tell you where the entrance to");
                    game.say("paradise is.  The real potent ingredients here are the mushroom and the");
                    game.say("wine - the acid is just to act as a sort of catalyst.  In fact the");
                    game.say("mushroom by itself is good for some minor insights, but for the kind of");
                    game.say("genuine spiritual illumination you need, it's going to take a much more");
                    game.say("powerful dose.");
                    game.say("More, press a key...");
                    await game.GetKey();
                    game.say();
                    game.say("  OK... now, once you have the mushroom, the wine, and the acid, find a");
                    game.say("big steel mixing pot and mix them all together.  You should end up with");
                    game.say("a blue, translucent liquid which you can store in a flask.  This is known");
                    game.say("as the 'Druaght of Visions'.  It was well known to the ancients.  Before");
                    game.say("you drink it, make sure you are in a safe place.  You might wander around");
                    game.say("without noticing it while you are in the trance, and you wouldn't want");
                    game.say("to get killed or anything...");
                    game.say("Here - I'll jot down all this on this scrap of parchment, just in case");
                    game.say("you forget.");
                    await game.CreateOBJ(-1, "parchment");
                    game.ink(2);
                    game.say("--Recieved parchment--");
                    game.ink(0);
                    game.say("More, press a key...");
                    await game.GetKey();
                    game.say();
                    game.say("  Once you locate the right entrance, you should be able to step through");
                    game.say("into Benconovic, which is a little village just west of paradise itself.");
                    game.say("From there it should be an easy journey down to the crossroad of skulls.");
                    game.say("Once you find the crossroads, just head east, through the gate, and you're");
                    game.say("there.  I should tell you though, according to Heron there is a monster");
                    game.say("of some kind guarding the entrance.");
                    game.say("  But keep in mind, this is all just research and speculation on my part.");
                    game.say("I have no idea whether it will actually work or not.  Thanks for the $20!");
                    s.flags[8] = -1;
                    s.flags[9] = -1;
                } else {
                    game.say("Alright, suit yourself...");
                    s.flags[8] = 0;
                    s.flags[9] = -1;
                }
            } else if (s.flags[9] == -1 && s.flags[8] == -1) {
                game.say("You've given me enough.  Get out!");
            }
        });
    },

    bill(game: GameState) {
        return new A3Character({
            game,
            key: "bill",
            name: "Bill",
        }).onIdle(actions.wander()).dialog(async function () {
            const game = this.game;
            const s = game.state;
            if (s.hilev > 20) {
                game.say("Are you all right, man?  Your eyes look kind of funny...");
            } else if (s.flags[3] == 0) {
                game.say("I'm working as hard as I can, to make this town run");
                game.say("It would be nice to get paid for it, but that wouldn't be fair, would it?");
                game.say("economic stability");
                game.say("Would you guess it?  I write Haikus in my spare time.");
            } else {
                game.say("Heard tell the governor was sick");
                game.say("Wish I could say I cared, but what's he ever done for me?");
                game.say("voice of the people");
                game.say('Economy of this town is so damn "stable" there hasn\'t been');
                game.say("a job opening in three years.");
            }
        });
    },

    blacksmith(game: GameState) {
        return new A3Character({
            game,
            key: "blacksmith",
        }).dialog(async function () {
            const game = this.game;
            game.say("Good day, mate.");
            game.say("Take a look at the sign, you'll see what I have to offer.");
        });
    },

    "bog lurker"(game: GameState) {
        return new A3Character({
            game,
            key: "bog lurker",
            hostile: true,
            max_hp: 100,
            agility: 4,
            coordination: 6,
            damage: { blunt: 2, sharp: 31, magic: 4 },
            armor: { blunt: 4, sharp: 5, magic: 1 },
            weaponName: "gnashing teeth",
            attackVerb: "bite",
            weaponType: "teeth",
        });
    },

    bookkeeper(game: GameState) {
        return new A3Character({
            game,
            key: "bookkeeper",
        }).dialog(async function () {
            const game = this.game;
            game.say("You want to buy something?  Read the sign.");
        });
    },

    "bow maker"(game: GameState) {
        return new A3Character({
            game,
            key: "bow maker",
        }).dialog(async function () {
            const game = this.game;
            const s = game.state;
            game.say("Make yourself at home!  I've got bows, arrows... well, thats about it, I guess.");
            game.say("If you want to buy something please read the sign.");
        });
    },

    cashier(game: GameState) {
        return new A3Character({
            game,
            key: "cashier",
        }).dialog(async function () {
            const game = this.game;
            game.say("cashier -- Don't ask me, I just work here.");
        });
    },

    "cave troll"(game: GameState) {
        return new A3Character({
            game,
            key: "cave troll",
            hostile: true,
            max_hp: 160,
            agility: 2,
            coordination: 6,
            damage: { blunt: 40 },
            armor: { blunt: 30, sharp: 15 },
            weaponName: "spiked club",
            attackVerb: "club",
            weaponType: "Club",
        }).onIdle(actions.wander({ stayInArea: true })).onDeath(async function () {
            this.drops.push("spiked club");
        });
    },

    "cleric tendant"(game: GameState) {
        return new A3Character({
            game,
            key: "cleric tendant",
        }).dialog(async function () {
            const game = this.game;
            game.say("Shhh!  The governor needs his rest, if he is to recover.");
        });
    },

    clubman(game: GameState) {
        return new A3Character({
            game,
            key: "clubman",
            hostile: true,
            max_hp: 20,
            agility: 2,
            coordination: 2,
            damage: { blunt: 8 },
            weaponName: "club",
            attackVerb: "club",
            weaponType: "Club",
        }).onIdle(actions.wander()).dialog(async function () {
            const game = this.game;
            game.say("ummm?... whaa?... who is 'clubman'...");
        }).onDeath(async function () {
            this.drops.push("club");
            this.gold = Math.floor(Math.random() * 6);
        });
    },

    cobra(game: GameState) {
        return new A3Character({
            game,
            key: "cobra",
            hostile: true,
            max_hp: 15,
            agility: 5,
            coordination: 12,
            damage: { sharp: 22 },
            armor: { blunt: 2, sharp: 6 },
            weaponName: "dripping fangs",
            attackVerb: "stab",
            weaponType: "spear",
            spell: "poison",
            magic_level: 2,
        });
    },

    cougar(game: GameState) {
        return new A3Character({
            game,
            key: "cougar",
            fight_description: "cougar",
            max_hp: 200,
            agility: 6,
            coordination: 9,
            damage: { blunt: 10, sharp: 25 },
            armor: { blunt: 10, sharp: 10, magic: 10 },
            weaponName: "claws",
            attackVerb: "sword",
            weaponType: "sword",
            min: 1,
            max: 1,
        }).onEncounter(actions.attackIfWeak(50)).onIdle(actions.wander({ stayInArea: true }));
    },

    crocodile(game: GameState) {
        return new A3Character({
            game,
            key: "crocodile",
            hostile: true,
            fight_description: "monster crocodile",
            max_hp: 300,
            agility: 0,
            coordination: 4,
            damage: { blunt: 10, sharp: 26 },
            armor: { blunt: 30 },
            weaponName: "crushing jaws",
            attackVerb: "bite",
            weaponType: "teeth",
        }).onDeath(async function () {
            const game = this.game;
            const s = game.state;
            s.sb_exp += 130;
        });
    },

    decapod(game: GameState) {
        return new A3Character({
            game,
            key: "decapod",
            hostile: true,
            fight_description: "many-limbed decapod",
            max_hp: 4000,
            agility: 1,
            coordination: 4,
            damage: { blunt: 28, sharp: 7, magic: 13 },
            armor: { blunt: 30 },
            weaponName: "flailing arm",
            attackVerb: "club",
            weaponType: "club",
            spell: "leftattack",
            magic_level: 1,
            min: 5,
            max: 9,
        }).onDeath(async function () {
            const game = this.game;
            const s = game.state;
            s.sb_exp += 1000;
        });
    },

    deer(game: GameState) {
        return new A3Character({
            game,
            key: "deer",
            fight_description: "deer",
            max_hp: 60,
            agility: 9,
            coordination: 5,
            damage: { blunt: 10, sharp: 5 },
            armor: { blunt: 10 },
            weaponName: "antlers",
            attackVerb: "stab",
            weaponType: "spear",
            spell: "flee",
            min: 4,
            max: 5,
        }).onEncounter(actions.flee).onIdle(actions.wander({ stayInArea: true })).onDeath(async function () {
            this.drops.push("venison steak");
        });
    },

    dog(game: GameState) {
        return new A3Character({
            game,
            key: "dog",
        });
    },

    doppleganger(game: GameState) {
        return new A3Character({
            game,
            key: "doppleganger",
            alternateForm() {
                const s = this.game.state;
                return s.flags[25] === -1 || s.trance === 7 ? "mirror beast" : undefined;
            },
            hostile: true,
            fight_description: "Doppleganger",
            spell: "leftattack",
            min: 1,
            max: 1,
            pacifist: false,
        }).onPrepare(function () {
            const game = this.game;
            const s = game.state;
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
            s.sb_maglev = s.offhand;
            if (s.flags[24] == -1 || s.trance == 6) {
                s.sb_mhp = s.mhp / 2 + 50;
                s.sb_dam = (s.wd * s.attack) / 2 + 8;
                s.sb_pdam = (s.wpd * s.attack) / 2 + 24;
                s.sb_mdam = 0;
                s.sb_wn = "claws";
                s.sb_wntype = "Sword";
            }
        }).onDeath(async function () {
            const game = this.game;
            const s = game.state;
            s.sb_exp += 150;
            this.drops.push("ochre stone");
            if (s.sb_n == "Doppleganger") {
                game.say(" -- Copycat doppleganger melts away into the mists that spawned him.");
            }
        }).onMainHand(function () {
            const game = this.game;
            const s = game.state;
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
        }).onOffHand(function () {
            const game = this.game;
            const s = game.state;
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
        });
    },

    "dune dog"(game: GameState) {
        return new A3Character({
            game,
            key: "dune dog",
            fight_description: "skittish dune dog",
            max_hp: 70,
            agility: 6,
            coordination: 3,
            damage: { blunt: 7, sharp: 30 },
            armor: { blunt: 5, sharp: 25 },
            weaponName: "long teeth",
            attackVerb: "bite",
            weaponType: "teeth",
            spell: "flee",
            min: 2,
            max: 5,
        }).onIdle(actions.wander());
    },

    "dust viper"(game: GameState) {
        return new A3Character({
            game,
            key: "dust viper",
            hostile: true,
            fight_description: "spitting viper",
            max_hp: 40,
            agility: 8,
            coordination: 10,
            damage: { sharp: 15 },
            armor: { blunt: 20, sharp: 5, magic: 40 },
            weaponName: "fangs",
            attackVerb: "stab",
            weaponType: "spear",
            spell: "poison",
            magic_level: 3,
        }).onIdle(actions.wander({ stayInArea: true }));
    },

    "errand girl"(game: GameState) {
        return new A3Character({
            game,
            key: "errand girl",
        }).onIdle(actions.wander({ enabled: npc => !npc.flags.sitting })).dialog(async function () {
            const game = this.game;
            const s = game.state;
            let answer: string;
            if (s.b_t[8] == 1) {
                if (!this.flags.waiting) {
                    game.say("Hey, I've been looking for you.  I ate that mushroom, and I had this");
                    game.say("crazy dream...  You were in it.  You were fighting demons and things, and");
                    game.say("you had this glowing sword.  Actually no, it wasn't a sword, it was a");
                    game.say("pitchfork or something.  Anyway this Voice kept talking, but I couldn't");
                    game.say('tell what it was saying.  Then it said really clearly, "go north, go');
                    game.say('north, go north," three times, like that.  Then I pretty much woke up.');
                    game.say();
                    game.say("Sorry if I just wasted your time, but I heard people have visions sometimes,");
                    game.say("so I thought maybe it meant something.  Maybe not though, I don't know.  Anyway,");
                    game.say("thanks for the 'shroom, but I think that's the last one I'm going to eat for a");
                    game.say("while.");
                    s.b_t[8] = 2;
                } else {
                    game.say("Thanks for the mushroom, mister.  Haven't got around to eating it");
                    game.say("yet, I'll let you know when I do...");
                }
            } else if (s.b_t[8] == 2) {
                if (game.InvOBJ("razortine") > 0) {
                    game.say("Whoa!  That's the pitchfork from my dream, isn't it?  How did you");
                    game.say("find it?  So that was real?  But that means...");
                    game.say("...I think I'm going to sit down for a while.");
                    s.b_t[8] = 3;
                    this.flags.sitting = true;
                } else if (s.flags[3] == -1 && s.govdead == 0 && s.flags[17] == 0) {
                    game.say("Hey... good luck saving the governor.  And take it easy on those");
                    game.say("'shrooms, ok?");
                } else {
                    game.say("Live long and prosper, friend.");
                }
            } else if (s.b_t[8] == 3) {
                if (this.flags.sitting) {
                    game.say("Don't worry about me, I'm just sitting out this headache.");
                    game.say("I mean... that was REAL?");
                } else {
                    game.say("I'm glad you found the pitchfork... razortine, huh?  Hope it");
                    game.say("helps you out.  No more mushrooms for me though, all right?");
                    s.b_t[8] = 4;
                }
            } else if (s.b_t[8] == 4) {
                game.say("How's everything?  Yeah, peachy.  See you around, right?");
            } else if (s.hilev > 20) {
                game.say("I've got to get me some of whatever you're on.");
                if (game.InvOBJ("mushroom") == 0) {
                    game.say(concat(s.name, " - sorry, I'm all out..."));
                } else {
                    game.say("Give errand girl a mushroom? (y/n)");
                    answer = await game.GetYN();
                    if (answer == "n") {
                        game.say("Oh... well, that's all right then...");
                    } else {
                        game.DelOBJ("mushroom");
                        game.say("Oh ho, thank you, sir!  Rest assured I'll put this to good use.");
                        s.b_t[8] = 1;
                        this.flags.waiting = true;
                    }
                }
            } else if (s.flags[3]) {
                game.say("These are heady times, mister... I wouldn't want to be in your shoes.");
            } else {
                game.say("Morning.  Nice day out.  Have a good one.");
            }
        });
    },

    "farm wife"(game: GameState) {
        return new A3Character({
            game,
            key: "farm wife",
            name: "Farm Wife",
        }).dialog(async function () {
            const game = this.game;
            const s = game.state;
            let answer: string;
            if (s.flags[10]) {
                game.say("Why look!  It's our absolutely favorite customer.  Would you like some more");
                game.say("barely mead?  We've got heaps of it in the cellar.  (Y/N)");
                answer = await game.GetYN();
                if (answer == "y") {
                    game.say("Here you are, dear.  And if you ever need more, don't hesitate to call!");
                    game.ink(2);
                    game.say("--recieved barley mead");
                    await game.CreateOBJ(-1, "barley mead");
                } else {
                    game.say("No?  Well, anytime, then.  I must be off now, I've got some brewing to do.");
                }
            } else if (s.flags[11]) {
                game.say(
                    concat(
                        concat("My, my, look who it is!  It's that bold young ", s.class),
                        " who saved our crops.",
                    ),
                );
                game.say("Have you spent that 200 gp you took from us yet, dear?  I hope you do well with");
                game.say("it - it was our life savings, after all.");
            } else if (s.b_n[115] == "x" && s.b_n[116] == "x" && s.b_n[117] == "x" && s.b_n[118] == "x") {
                game.say("You saved us!  Thanks to you our crops should be enough to last us until the");
                game.say("next harvest.  Here, take this money - surely it is the least we can do for you?");
                game.say("-- farm wife offers you 200gp.  Accept? (y/n)");
                answer = await game.GetYN();
                if (answer == "y") {
                    game.say("Here, take it - it's the last of our money, but you have saved our crops.");
                    game.ink(2);
                    game.say("--recieved 200 gp");
                    s.gp = s.gp + 200;
                    if (s.ass == 1) {
                        game.ink(5);
                        game.say("Assistant -- Accepting that money may have been a slight breach of courtesy -");
                        game.say("          -- but hey, it's 200 bucks!");
                    }
                    s.flags[11] = -1;
                } else {
                    game.say("No?  Well, take something at least.  How about this nice flask of barley mead?");
                    game.say("And come back anytime if you want some more.");
                    game.ink(2);
                    game.say("--recieved barley mead");
                    await game.CreateOBJ(-1, "barley mead");
                    s.flags[10] = -1;
                }
            } else {
                game.say("-sniff- oh, pardon me, it's just the woes of an old farmstead that i'm crying");
                game.say("over.  I don't suppose you want to hear about it, do you?");
                game.say("Hear about the old farm wife's troubles? (y/n)");
                answer = await game.GetYN();
                if (answer == "y") {
                    game.say();
                    game.say("Oh, it's these -sniff- dang barley moas that are the trouble.  I'd never heard");
                    game.say("a word about them before last Thursday, but from the way they have devestated");
                    game.say("our crops I know they must be among the most vile, avaracious pests in God's ");
                    game.say("creation.  Just since Thursday, a third of our crops have been lost.  In another");
                    game.say("few days, we won't have enough grain to last through the winter.  Oh, can't you");
                    game.say("help us?  I would pay dearly if you could.");
                } else {
                    game.say("No... didn't think so...");
                }
            }
        });
    },

    "farmer man"(game: GameState) {
        return new A3Character({
            game,
            key: "farmer man",
            name: "Farmer Man",
        }).dialog(async function () {
            const game = this.game;
            const s = game.state;
            if (s.flags[10]) {
                game.say("Salutations, my boy!  You know you're as welcome here as if you were my own");
                game.say("son.  If you've come back for some more of that fine barely mead, speak to my");
                game.say("wife.  I'm sure she'll be more than happy to oblige.");
            } else if (s.flags[11]) {
                game.say("Come closer, boy... do my eyes decieve me?  Ain't you the one who exterminated");
                game.say("all them barely moas for us, then made off with our last reserves of cash?");
                game.say("Well, you have my undying gratitude and all for what you done with them barley");
                game.say("moas, but that money... well, I don't mind telling you I think my wife was a");
                game.say("fool to offer it to you, and you was a real bastard to accept.  That was our");
                game.say("life savings, son!");
            } else if (s.b_n[115] == "x" && s.b_n[116] == "x" && s.b_n[117] == "x" && s.b_n[118] == "x") {
                game.say("Praise Heaven for you, son!  Them dang Barley Moas were eating us alive!  Ain't");
                game.say("there anything we can do to repay you?");
            } else {
                game.say("Howdy, son.  You'll have to forgive me if I ain't too friendly to a guest, but");
                game.say("I'm a bit distraught. You can speak to my wife if you want to hear about it,");
                game.say("she's the real talker in this household.");
            }
        });
    },

    farmhand(game: GameState) {
        return new A3Character({
            game,
            key: "farmhand",
        });
    },

    "feral dog"(game: GameState) {
        return new A3Character({
            game,
            key: "feral dog",
            hostile: true,
            aliases: ["dog", "snarling dog"],
            exp: 50,
            fight_description: "snarling dog",
            max_hp: 50,
            agility: 4,
            coordination: 4,
            damage: { blunt: 4, sharp: 9 },
            armor: { blunt: 15 },
            weaponName: "ripping jaws",
            attackVerb: "bite",
            weaponType: "teeth",
            distracted() { return this.game.InvOBJ("chicken leg", this.game.state.r) > 0; },
        }).onDeath(async function () {
            const game = this.game;
            const s = game.state;
            s.sb_exp += this.exp_value;
            s.govcount = 40;
            game.DelOBJ("chicken leg", s.r);
            if (s.ass == 1) {
                game.ink(5);
                game.say("Assistant -- Go back to the watchman now and collect your payment.");
            }
        }).onEncounter(async function () {
            const game = this.game;
            if (this.entering) game.DelOBJ("chicken leg", game.state.r);
        }).fightMove(async function () {
            const game = this.game;
            if (!this.distracted()) return game.OpponentSpells(this.flee);
            if (Math.floor(Math.random() * 4) === 0) {
                game.ink(8);
                game.say("Snarling dog misses chicken bone!");
            } else game.say("Snarling dog attacks chicken leg with teeth!");
        });
    },

    ferret(game: GameState) {
        return new A3Character({
            game,
            key: "ferret",
            fight_description: "ferret",
            max_hp: 30,
            agility: 10,
            coordination: 5,
            damage: { sharp: 14 },
            weaponName: "sharp teeth",
            attackVerb: "bite",
            weaponType: "teeth",
            spell: "flee",
            min: 2,
            max: 3,
        }).onIdle(actions.wander({ stayInArea: true }));
    },

    "fine gentleman"(game: GameState) {
        return new A3Character({
            game,
            key: "fine gentleman",
            offhandEvasion: 1,
            meleeDamage: (damage, state, offhand) => offhand ? damage * 2 + 10 : damage,
            max_hp: 103,
            agility: 5,
            coordination: 10,
            damage: { sharp: 14 },
            armor: { blunt: 1, sharp: 8 },
            weaponName: "rapier",
            attackVerb: "stab",
            weaponType: "Spear",
        }).onIdle(actions.wander()).dialog(async function () {
            const game = this.game;
            game.say("Are you a member of the aristocracy?  No... you're not worth my time.");
        }).onPrepare(function () {
            const game = this.game;
            const s = game.state;
            game.ink(5);
            if (!this.flags.reformed && !this.flags.angry) {
                game.say("A duel?  How quaint!");
            } else if (this.flags.angry && !this.flags.reformed) {
                game.say("I'll finish you yet, knave!");
            } else {
                game.say("Not on your life, ruffian!");
                s.sb_mhp = 0;
            }
            game.ink(0);
        }).onDeath(async function () {
            const game = this.game;
            const s = game.state;
            this.drops.push("rapier");
            this.drops.push("gold watch");
            this.gold = 15;
            this.flags.reformed = true;
            this.flags.angry = false;
        });
    },

    "forest custodian"(game: GameState) {
        return new A3Character({
            game,
            key: "forest custodian",
        }).dialog(async function () {
            const game = this.game;
            const s = game.state;
            game.say("Welcome to my home, traveler!");
            game.say("Be warned, the cougars in this forest are very dangerous.  You would do");
            game.say("well to go armed.");
        });
    },

    "fugitive thief"(game: GameState) {
        return new A3Character({
            game,
            key: "fugitive thief",
            fight_description: "desperate thief",
            max_hp: 100,
            agility: 10,
            coordination: 9,
            damage: { sharp: 50 },
            armor: { blunt: 10, sharp: 30 },
            weaponName: "dagger",
            attackVerb: "stab",
            weaponType: "spear",
            spell: "leftattack",
            magic_level: 1,
            max: 1,
        }).onEncounter(actions.flee).onIdle(actions.wander({ stayInArea: true })).dialog(async function () {
            const game = this.game;
            game.say("Please, don't turn me in!  I only did it to pay for my grandmother's surgery!");
        }).onDeath(async function () {
            this.drops.push("dagger");
            this.drops.push("club");
            this.gold = Math.floor(Math.random() * 45) + 100;
        }).onMainHand(function () {
            const game = this.game;
            const s = game.state;
            s.sb_dam = 0;
            s.sb_pdam = 50;
            s.sb_wn = "dagger";
            s.sb_wntype = "Spear";
        }).onOffHand(function () {
            const game = this.game;
            const s = game.state;
            s.sb_dam = 20;
            s.sb_pdam = 0;
            s.sb_wn = "club";
            s.sb_wntype = "Club";
        });
    },

    fungosaur(game: GameState) {
        return new A3Character({
            game,
            key: "fungosaur",
            hostile: true,
            fight_description: "fungosaur",
            max_hp: 1000,
            agility: 0,
            coordination: 5,
            damage: { blunt: 60 },
            armor: { blunt: -10, sharp: 300, magic: 100 },
            weaponName: "stumpish arm",
            attackVerb: "club",
            weaponType: "club",
            spell: "puff",
            magic_level: 1,
        });
    },

    "fuzzmonger swarm"(game: GameState) {
        return new A3Character({
            game,
            key: "fuzzmonger swarm",
            hostile: true,
            fight_description: "fuzzmonger",
            max_hp: 20,
            agility: 10,
            coordination: 90,
            damage: { magic: 35 },
            weaponName: "static shock",
            attackVerb: "electric",
            weaponType: "electric",
            spell: "reincarnate",
            min: 1,
            max: 1,
        }).onPrepare(function () {
            const game = this.game;
            const s = game.state;
            s.sb_maglev = Math.floor(9 + Math.random() * 3);
        });
    },

    gatekeeper(game: GameState) {
        return new A3Character({
            game,
            key: "gatekeeper",
            hostile: true,
            seesInvisible: true,
            fight_description: "hideous gatekeeper",
            max_hp: 3000,
            agility: 2,
            coordination: 3,
            damage: { blunt: 5, sharp: 80, magic: 13 },
            armor: { blunt: 50, sharp: 50, magic: 400 },
            weaponName: "claws",
            attackVerb: "sword",
            weaponType: "Sword",
            spell: "poison",
            magic_level: 0.4,
        }).onDeath(async function () {
            this.drops.push("gate key");
        });
    },

    "governor foot"(game: GameState) {
        return new A3Character({
            game,
            key: "governor foot",
            name: "Governor Foot",
            max_hp: 150,
            agility: 0,
            coordination: 12,
            damage: { sharp: 30 },
            armor: { blunt: 30, sharp: 30 },
            weaponName: "monogrammed pen",
            attackVerb: "stab",
            weaponType: "Spear",
        }).dialog(async function () {
            const game = this.game;
            const s = game.state;
            let answer: string;
            if (s.flags[3] == 0 && s.flags[17] == 0) {
                game.say("Good evening, citizen!  I'm afraid I can't talk much,");
                game.say("as I'm slightly busy at the moment, but you may rest");
                game.say("assured that I have the best interests of the town at");
                game.say("heart at all times.  Now excuse me please, there are");
                game.say("papers to be filed, alas...");
            } else if (game.InvOBJ("draught of paradise") == 0 && s.flags[17] == 0) {
                game.say("Get out... let an old man die in peace...");
            } else if (s.flags[17] == -1) {
                game.say("The threat of invasion from Ruehont looms from the west.");
                game.say("However, thanks to you I am healthy and strong again and");
                game.say("well enough to lead the troops into battle in our defense.");
            } else {
                game.say("What is this?  Surely that bottle in your hand is not");
                game.say("what it looks like?");
                game.say("Give governor Foot your draught of paradise? (y/n)");
                answer = await game.GetYN();
                if (answer == "y") {
                    game.say(concat(s.name, " - With my compliments, governor."));
                    await game.Pause(4);
                    game.say();
                    game.say("The governor takes the draught of paradise from your hand and drains");
                    game.say("it with one swallow.  A look of rapture creeps across his face. In");
                    game.say("seconds you can see his strength returning.");
                    await game.Pause(6);
                    game.say(
                        concat(
                            String.fromCharCode(34),
                            "Thank you, my son.  As we speak I feel stronger than ever.  Now",
                        ),
                    );
                    game.say(concat("let all of Ruehont tremble!", String.fromCharCode(34)));
                    await game.Pause(4);
                    game.say();
                    game.say("Cleric tendant: ring the town bell!  The other one this time!  The");
                    game.say("governor is healed!");
                    s.flags[3] = 0;
                    game.DelOBJ("draught of paradise");
                    game.CalcAllInv();
                    s.flags[17] = -1;
                    s.b[72] = 0;
                } else {
                    game.say(concat(s.name, " - Never!"));
                    await game.Pause(4);
                    game.say();
                    game.say("The governor lurches to his feet.");
                    game.say('"Fool!  I am the only person in this town keeping the armies of');
                    game.say("Ruehont at bay, and you would deny me the only treatment likely to");
                    game.say('be effective!  You are worse than a fool. You are a traitor!"');
                    game.say();
                    await game.Pause(8);
                    game.say("The governor rises from his place on the bed and reaches out");
                    game.say("for his sword.  In a delerium of fever, he raises it above");
                    game.say("his head and advances toward you.");
                    game.say();
                    await game.Pause(6);
                    game.say(
                        concat(
                            concat(String.fromCharCode(34), "Die, treasonous wretch!"),
                            String.fromCharCode(34),
                        ),
                    );
                    game.say();
                    await game.Pause(2);
                    game.say("Before he can reach you, however, his legs give out and he");
                    game.say("falls, smashing expensive china with his sword.  He does not");
                    game.say("get up.  He takes a last, gasping breath and then lays still.");
                    await game.Pause(7);
                    game.say();
                    game.say("Cleric tendant: ring the town bell!  The governor is dead!");
                    s.govdead = -1;
                    if (s.ass == 1) {
                        game.ink(5);
                        game.say("Assistant -- Uh-oh.");
                    }
                    s.b[19] = 0;
                    s.b[72] = 0;
                }
            }
        }).onPrepare(function () {
            const game = this.game;
            const s = game.state;
            if (s.flags[3] == -1) {
                game.say("You can't attack a man on his death bed!");
                s.sb_mhp = 0;
            }
        }).onDeath(async function () {
            const game = this.game;
            const s = game.state;
            this.drops.push("monogrammed pen");
            this.drops.push("gold watch");
            this.gold = 40;
            if (s.ass == 1) {
                game.ink(5);
                game.say("Assistant -- These things could be worth some serious money.");
            }
        });
    },

    grocer(game: GameState) {
        return new A3Character({
            game,
            key: "grocer",
        }).dialog(async function () {
            const game = this.game;
            game.say("I sell food.");
        });
    },

    guard(game: GameState) {
        return new A3Character({
            game,
            key: "guard",
            alignment: "Ruehont",
            name: "Guard",
        }).dialog(async function () {
            const game = this.game;
            const s = game.state;
            if (s.r == 291) {
                game.say("You may not pass!");
            }
        });
    },

    "guard conscript"(game: GameState) {
        return new A3Character({
            game,
            key: "guard conscript",
            max_hp: 50,
            agility: 4,
            coordination: 4,
            damage: { blunt: 7, sharp: 15 },
            armor: { blunt: 6, sharp: 10 },
            weaponName: "shortsword",
            attackVerb: "sword",
            weaponType: "Sword",
        }).dialog(async function () {
            const game = this.game;
            const s = game.state;
            if (s.r == 47) {
                if (s.b_t[this.slot] == 0) {
                    game.say("I've been drafted into service as a guard to help");
                    game.say("protect the town from Ruehont.  Do you want to see");
                    game.say("my medals?");
                    s.b_t[this.slot] = 1;
                } else if (s.b_t[this.slot] == 1) {
                    game.say("Actually, this guarding business isn't all that it's cracked");
                    game.say("up to be.  Basically what it means is that when the next");
                    game.say("invasion happens, I'm the first one who gets it.  I try not");
                    game.say("to think about it too hard.");
                } else if (s.b_t[this.slot] == 2) {
                    game.say("I don't know why they even have us out here... it's not like");
                    game.say("there's much left of the town to protect.  ");
                }
            } else if (s.r == 80) {
                if (s.flags[3] == 0) {
                    game.say("I am standing guard!  Against enemies from Ruehont!  Sir!");
                    game.say("Even though if they invade it will be from the other side");
                    game.say("of town!  Sir!");
                } else {
                    game.say("The news about the governor is terrible!  Sir!");
                }
            } else if (s.r == 135 || s.r == 124) {
                game.say("I wouldn't proceed any further.  There are vagrants and");
                game.say("ruffians thataway.");
            }
        }).onAttack(async function () {
            const game = this.game;
            game.say("guard conscript - die, traitor!");
        }).onDeath(async function () {
            this.drops.push("shortsword");
            this.gold = Math.floor(Math.random() * 10) + 5;
        });
    },

    hamarant(game: GameState) {
        return new A3Character({
            game,
            key: "hamarant",
            hostile: true,
            fight_description: "glowering hamarant",
            max_hp: 500,
            agility: 3,
            coordination: 9,
            damage: { blunt: 36, magic: 1 },
            armor: { blunt: 44, sharp: 20 },
            weaponName: "fist",
            attackVerb: "club",
            weaponType: "Club",
            spell: "leftattack",
            magic_level: 1,
            min: 1,
            max: 1,
        });
    },

    harlan(game: GameState) {
        return new A3Character({
            game,
            key: "harlan",
            name: "Harlan",
        }).dialog(async function () {
            const game = this.game;
            game.say("Greetings, I'm Harlan.  I am the greatest master of animals you will ever");
            game.say("meet.  If you want to buy animals, read the sign to see what types and prices");
            game.say('I have available.  Otherwise, if you want training for your pets, type "list".');
            game.say('If you want to get rid of unwanted animals, type "sell" and the name or species');
            game.say('of the pet.  For example, "sell wolf" or "sell Daisy".  The price you\'ll get');
            game.say("varies depending on the pet's species and level.");
            game.say('You can also type "heal" to have your pets\' hit points restored.  For');
            game.say('example, type "heal falcon" or "heal owl".');
        });
    },

    "jespridge head"(game: GameState) {
        return new A3Character({
            game,
            key: "jespridge head",
            hostile: true,
            nextForm: "jespridge tail",
            petDamage: (damage, pet) => pet === "wolf" ? damage + Math.floor(Math.random() * 50) + 20 : damage,
            fight_description: "jespridge head",
            max_hp: 400,
            agility: 4,
            coordination: 20,
            damage: { magic: 100 },
            armor: { sharp: 100, magic: 50 },
            weaponName: "sparking eyes",
            attackVerb: "electric",
            weaponType: "electric",
            spell: "reincarnate",
        }).onIdle(actions.wander({ stayInArea: true, enabled: npc => npc.slot === 156 })).onPrepare(function () {
            const game = this.game;
            const s = game.state;
            if (s.b_t[s.sb_bc] == 0) {
                s.sb_maglev = 1;
            }
        }).onDeath(async function () {
            this.drops.push("jespridge horn");
        });
    },

    "jespridge tail"(game: GameState) {
        return new A3Character({
            game,
            key: "jespridge tail",
            hostile: true,
            nextForm: "jespridge head",
            petDamage: (damage, pet) => pet === "wolf" ? damage + Math.floor(Math.random() * 50) + 20 : damage,
            fight_description: "jespridge tail",
            max_hp: 500,
            agility: 9,
            coordination: 10,
            damage: { sharp: 100 },
            armor: { blunt: 100, magic: 100 },
            weaponName: "razor tail",
            attackVerb: "sword",
            weaponType: "sword",
            spell: "reincarnate",
        }).onIdle(actions.wander({ stayInArea: true, enabled: npc => npc.slot === 156 })).onPrepare(function () {
            const game = this.game;
            const s = game.state;
            if (s.b_t[s.sb_bc] == 0) {
                s.sb_maglev = 1;
            }
        }).onDeath(async function () {
            this.drops.push("jespridge feather");
        });
    },

    jonas(game: GameState) {
        return new A3Character({
            game,
            key: "jonas",
            name: "Jonas",
        }).dialog(async function () {
            const game = this.game;
            game.say("Hey, buddy.  Nice swamp, eh?");
        });
    },

    mariel(game: GameState) {
        return new A3Character({
            game,
            key: "mariel",
            name: "Mariel",
        }).dialog(async function () {
            const game = this.game;
            game.say("Hey, buddy.  Nice swamp, eh?");
        });
    },

    marmot(game: GameState) {
        return new A3Character({
            game,
            key: "marmot",
            fight_description: "snarling marmot",
            max_hp: 60,
            agility: 7,
            coordination: 6,
            damage: { blunt: 3, sharp: 15 },
            armor: { blunt: 1, sharp: 4, magic: 50 },
            weaponName: "teeth",
            attackVerb: "bite",
            weaponType: "teeth",
        }).onIdle(actions.wander({ stayInArea: true }));
    },

    "maynard rose"(game: GameState) {
        return new A3Character({
            game,
            key: "maynard rose",
            name: "Maynard Rose",
        }).dialog(async function () {
            const game = this.game;
            const s = game.state;
            let answer: string;
            if (s.flags[22] == 0) {
                game.say("What's up, there, young one?  Changed your mind about learning from me?");
                game.say("Change your mind? (y/n)");
                answer = await game.GetYN();
                game.say();
                if (answer == "y") {
                    s.flags[22] = -1;
                    game.say("Excellent!  I'm not sure if I told you before, but there's a test");
                    game.say("required before you can sign on as my student.  In your case... it's");
                    game.say("going to involve forty days in a desert with no food.  Survive, and I");
                    game.say("guarantee I'll teach you things no one in Adilon has even heard of.");
                    game.say("It's a difficult task, I'll grant that, but in my estimation the");
                    game.say("rewards will be well worth it.  What do you say?");
                    game.say("Accept?  (y/n)");
                    answer = await game.GetYN();
                    if (answer == "y") {
                        await game.DesertMission("");
                        return;
                    } else {
                        game.say();
                        game.say("Scared off again, are we?  Well, if you should happen to change your mind a");
                        game.say("second time, I'm right here.  My offer still stands.");
                    }
                } else {
                    game.say("Well, bugger off then!");
                }
            } else if (s.flags[23] == 0) {
                game.say("Have you changed your mind?  Going to take on the desert");
                game.say("after all?  (y/n)");
                answer = await game.GetYN();
                if (answer == "y") {
                    await game.DesertMission("");
                    return;
                } else {
                    game.say("Get out of here, then.  I dislike dilly-dallyers.");
                    return;
                }
            } else {
                game.say("Good day to you too, young sir, and good luck on your adventures.");
            }
        });
    },

    "mirror beast"(game: GameState) {
        return new A3Character({
            game,
            key: "mirror beast",
            fight_description: "mirror beast",
            max_hp: 50,
            agility: 2,
            coordination: 3,
            damage: { blunt: 8, sharp: 24 },
            armor: { blunt: 20 },
            weaponName: "claws",
            attackVerb: "sword",
            weaponType: "Sword",
        });
    },

    "mr. higgins"(game: GameState) {
        return new A3Character({
            game,
            key: "mr. higgins",
            name: "Mr. Higgins",
        }).dialog(async function () {
            const game = this.game;
            const s = game.state;
            game.say("Thank god i'm back in the pawnshop now, where I belong!");
            game.say("If you have any extra weapons or anything, I'll be glad to take them off");
            game.say("your hands.");
        });
    },

    "nomad swordsman"(game: GameState) {
        return new A3Character({
            game,
            key: "nomad swordsman",
            max_hp: 60,
            agility: 6,
            coordination: 15,
            damage: { blunt: 5, sharp: 30 },
            armor: { blunt: 10, sharp: 30 },
            weaponName: "scimitar",
            attackVerb: "sword",
            weaponType: "Sword",
        }).onDeath(async function () {
            this.drops.push("scimitar");
            this.gold = Math.floor(Math.random() * 50);
        });
    },

    "ogre king"(game: GameState) {
        return new A3Character({
            game,
            key: "ogre king",
            hostile: true,
            max_hp: 350,
            agility: 1,
            coordination: 6,
            damage: { blunt: 16, sharp: 45, magic: 10 },
            armor: { blunt: 4, sharp: 5, magic: 10 },
            weaponName: "gleaming sword",
            attackVerb: "sword",
            weaponType: "Sword",
        }).onAttack(async function () {
            const game = this.game;
            game.say("You have slaughtered my people.  Now die!");
        }).onDeath(async function () {
            this.drops.push("gleaming sword");
            this.drops.push("ring of strength");
            this.drops.push("bag of gold");
        });
    },

    "old man"(game: GameState) {
        return new A3Character({
            game,
            key: "old man",
        }).onSpawn(function () { this.flags.stationary = Math.random() >= 0.2; }).onIdle(actions.wander()).dialog(async function () {
            const game = this.game;
            game.say("You have no idea, youngun.  No idea whatsoever.");
        });
    },

    "old sage"(game: GameState) {
        return new A3Character({
            game,
            key: "old sage",
        }).dialog(async function () {
            const game = this.game;
            const s = game.state;
            let answer: string;
            s.b_n[this.slot] = "Maynard Rose";
            game.say("Well, HELLO, young one.  You must have journeyed a long way to find");
            game.say("me here.  It's been quite a while since I've seen anyone here.  Quite");
            game.say("a LONG while.");
            game.say();
            game.say("I suppose you're wondering who I am?");
            game.say("More, press a key...");
            await game.GetKey();
            game.say();
            game.say("My name is Maynard Rose, and I was once considered one of the world's");
            game.say("greatest sorcerers.  I daresay you might have heard of me?  ", 1);
            if (s.flags[18] == -1) {
                game.say("You have!");
                game.say("Well, I'm glad to hear I'm still well known.  Fame is a fickle friend -");
                game.say("that's one of the reasons I moved away - but one does begin to miss");
                game.say("it after a while.");
            } else {
                game.say("No?  Well,");
                game.say("no matter.  Once that would have been unthinkable, but one's renown");
                game.say("does begin to wane after a twenty years absence.  I imagine most of");
                game.say("my old colleagues probably think I'm dead.");
            }
            game.say("Anyhow:");
            game.say("More, press a key...");
            await game.GetKey();
            game.say();
            game.say("You must have had some reason to seek me out, way out here in the wilderness.");
            game.say("I suppose you want to learn from me.  Is that it?  (y/n)");
            answer = await game.GetYN();
            game.say();
            if (answer == "y") {
                s.flags[22] = -1;
                game.say("Well, why didn't you say so?  Teaching's one thing I still do, on occasion.");
                game.say("I only take the very best pupils, however... and to make sure the deadweight");
                game.say("is weeded out, I usually set a task of some kind.  Complete it, and I'll teach");
                game.say("you what I know.  Fail, and you'll most likely be dead.  In your case... let's");
                game.say("see...");
                game.say("More, press a key...");
                await game.GetKey();
                game.say();
                game.say("Ah, yes, I have just the thing.  I should warn you, though, it's going to");
                game.say("be rather difficult.  It involves surviving for forty days in a remote desert");
                game.say("with no food.  There's ways it can be done, but none of them are easy, and");
                game.say("you're going to have to be clever to find them.  If you come back dead I won't");
                game.say("be at all surprised.  On the other hand, if you do manage to survive, I'll");
                game.say("take you on as my student.  I can promise you I know some serious tricks,");
                game.say("stuff on one in Adilon will be able to teach you.  Whatever it is you're");
                game.say("looking to achieve, my instruction will help you do it.  You can become");
                game.say("great - anyone can.  All you need is the right teacher.");
                game.say("Well, what do you say?  Think you're up to it? (y/n)");
                answer = await game.GetYN();
                if (answer == "y") {
                    await game.DesertMission("");
                    return;
                } else {
                    game.say();
                    game.say("Damn.  I was looking forward to having a new student.  But, if you don't");
                    game.say("think you can handle it... it's up to you, of course.  If you change");
                    game.say("your mind come and speak with me again.  My offer still stands.");
                    return;
                }
            } else {
                game.say("Well, what did you bother me for, then?  I was all ready for a nice relaxing");
                game.say("walk in the swamp, and now I've postponed, all because of you.  I suppose you");
                game.say("want my autograph or some rot like that?  Well, bugger off!");
                return;
            }
        });
    },

    "peasant child"(game: GameState) {
        return new A3Character({
            game,
            key: "peasant child",
        }).onIdle(actions.wander()).dialog(async function () {
            const game = this.game;
            const s = game.state;
            if (s.flags[3] == 0) {
                game.say("My parents said I shouldn't talk to strangers...");
            } else if (s.hilev > 20) {
                game.say("Hehe!  You're funny, mister.  What's wrong with your eyes?");
            } else {
                game.say("If the governor is sick, why doesn't someone ask my grandma");
                game.say("what to do?  She's a great herbalist.  She lives on the north");
                game.say("side of Ebon street, just past the well.");
            }
        });
    },

    "peasant elder"(game: GameState) {
        return new A3Character({
            game,
            key: "peasant elder",
        }).dialog(async function () {
            const game = this.game;
            const s = game.state;
            if (s.flags[3] == 0) {
                game.say("You don't need my help yet.  But, being very old, I can see");
                game.say("into the future a little ways and I believe you will be back");
                game.say("to see me soon.  Call on me again if you hear any news about");
                game.say("the governor.");
            } else if (s.flags[6] == 0) {
                game.ink(2);
                game.say("Old peasant woman looks up from her knitting...");
                await game.Pause(2);
                game.ink(0);
                game.say("Oh, hello, young one.");
                game.say("I am old and have lived a long time.  Once, in my youth, I");
                game.say("might have gone out myself to try to do battle with Ruehont.");
                game.say("Now I am very old and can scarcely hobble over to my bed at");
                game.say("night, let alone swing a sword.  But there may still be a way");
                game.say("that I can help the younger generation.  Listen carefully...");
                game.say("More, press a key...");
                await game.GetKey();
                game.say();
                game.say("When I was a girl I studied with my grandmother, the old");
                game.say("herbalist.  She tought me many things: how to set a broken");
                game.say("bone, how to heal a knife wound, how to bait a trap for");
                game.say("cougars, and many more.  But, she also handed down to me");
                game.say("a recipe that had been in our family since ancient times.");
                game.say("More, press a key...");
                await game.GetKey();
                game.say();
                game.say("It is the recipe for the draught of paradise, reputed to cure");
                game.say("all the ailments of man with a single swallow.  I bequeathed");
                game.say("it to my own daughter years ago, but alas, she shows little");
                game.say("interest in herbalism or the clerical arts, and I fear the");
                game.say("family secret will die with me.  It might still be some use");
                game.say("to someone, however.  Here, I have kept a copy of the recipe");
                game.say("through all these years.  Take it.");
                game.ink(2);
                game.say("--recieved recipe");
                game.say();
                await game.CreateOBJ(-1, "recipe");
                game.ink(0);
                game.say("More, press a key...");
                await game.GetKey();
                game.say();
                game.say("The ingredients are by no means easy to find, and as far as");
                game.say("I know no one in all the generations of my family has ever");
                game.say("managed to gather enough of them to actually make the potion.");
                game.say("However, you look very strong... perhaps you can succeed");
                game.say("where I and my ancestors have failed.  At any rate it may be");
                game.say("the only hope for our dear governor, and probably for Adilon");
                game.say("as well.  I must be getting back to bed now.  Good luck with");
                game.say("the potion, God knows you are going to need it.  Oh dear, I");
                game.say("think my kettle's boiling over...");
                s.flags[6] = -1;
                if (s.ass == 1) {
                    game.ink(5);
                    game.say("Assistant -- You should read the recipe the old woman gave you.");
                    game.say("Assistant -- Type 'read recipe'.");
                }
            } else if (s.flags[17] == 0) {
                game.say("What are you doing here?  Go to work on that potion!");
                game.say("Hurry - the governor's condition is worsening.");
            } else if (s.govdead) {
                game.say("Alas, you were too late.  The governor's illness has overtaken him.");
                game.say("Woe be upon us all!");
            } else {
                game.say("Good work, young one.  I knew you would come through for us!");
                game.say("Thanks to you the town is safe once again.  I can die happy now");
                game.say("knowing that my grandmother's recipe was finally put to good use.");
            }
        });
    },

    "peasant man"(game: GameState) {
        return new A3Character({
            game,
            key: "peasant man",
        }).onIdle(actions.wander()).dialog(async function () {
            const game = this.game;
            const s = game.state;
            if (this.slot == 39) {
                if (s.hilev > 20) {
                    game.say("Are you all right, man?  Your eyes look kind of funny...");
                } else if (s.flags[3] == 0) {
                    game.say("I'm working as hard as I can, to make this town run");
                    game.say("It would be nice to get paid for it, but that wouldn't be fair, would it?");
                    game.say("economic stability");
                    game.say("Would you guess it?  I write Haikus in my spare time.");
                } else {
                    game.say("Heard tell the governor was sick");
                    game.say("Wish I could say I cared, but what's he ever done for me?");
                    game.say("voice of the people");
                    game.say('Economy of this town is so damn "stable" there hasn\'t been');
                    game.say("a job opening in three years.");
                }
                if (s.b_n[this.slot] == "peasant man") {
                    game.say("Name's Bill, by the way.");
                    s.b_n[this.slot] = "Bill";
                }
            } else if (this.slot == 51 && s.n != "bill") {
                if (s.flags[3] == 0 || s.hilev > 20) {
                    game.say("Out of my way, please, I'm busy.");
                } else if (s.b_t[51] == 0) {
                    game.say("The governor's sick, you know.  Too bad no one around here knows anything");
                    game.say("about medicine.  Actually there was an old sage in town once who might");
                    game.say("have been able to help, but he gave up the scholarly life and went up north");
                    game.say("to the ruins to become a beggar.  Who can say why.  He may still be alive");
                    game.say("up there, but I couldn't tell you for sure...");
                    if (s.ass == 1) {
                        game.ink(5);
                        game.say();
                        game.say("Assistant -- may be you should find this old scholar...");
                    }
                }
            }
        });
    },

    "peasant woman"(game: GameState) {
        return new A3Character({
            game,
            key: "peasant woman",
        }).onIdle(actions.wander()).dialog(async function () {
            const game = this.game;
            const s = game.state;
            if (this.slot == 40) {
                if (s.flags[3] == 0 || s.hilev > 20) {
                    game.say("Excuse me, pardon me, I have lots of work to do.");
                } else {
                    game.say("Have you heard about the governor?  Dreadful news, isn't it?");
                    game.say("I heard he might be dying...");
                }
            } else if (this.slot == 41) {
                if (s.flags[3] == 0 || s.hilev > 20) {
                    game.say("Beautiful day out, isn't it?  I'm thinking of heading to the beach soon.");
                } else {
                    game.say("You've heard about the governor, haven't you?  Of course you have.");
                    game.say("I suppose my old aunt the herbalist will be wanting to get involved.");
                    game.say("She really shouldn't, though, she's much too old to be off hunting");
                    game.say("after potions.");
                }
            }
        });
    },

    "peasant worker"(game: GameState) {
        return new A3Character({
            game,
            key: "peasant worker",
        }).onIdle(actions.wander()).dialog(async function () {
            const game = this.game;
            const s = game.state;
            if (s.flags[3]) {
                game.say("");
            } else {
            }
        });
    },

    "pennywhistle imp"(game: GameState) {
        return new A3Character({
            game,
            key: "pennywhistle imp",
            hostile: true,
            fight_description: "shrieking imp",
            max_hp: 45,
            agility: 20,
            coordination: 7,
            damage: { sharp: 30 },
            armor: { blunt: 1000, magic: 100 },
            weaponName: "barbed skewer",
            attackVerb: "stab",
            weaponType: "spear",
            min: 1,
            max: 1,
        });
    },

    "plains chief"(game: GameState) {
        return new A3Character({
            game,
            key: "plains chief",
            fight_description: "king of the plains",
            max_hp: 200,
            agility: 5,
            coordination: 2,
            damage: { blunt: 40 },
            weaponName: "fist",
            attackVerb: "club",
            weaponType: "club",
        }).dialog(async function () {
            const game = this.game;
            const s = game.state;
            let answer: string;
            if (s.flags[15] == 0) {
                game.say("You are just in time, traveler!  My cousins and I have");
                game.say("been boring ourselves stiff.  In another minute we would");
                game.say("have gone mad and eaten each other!");
                game.say("<There is more to this, press a key...>");
                await game.GetKey();
                game.say();
                game.say("I know a way that you can help us.");
                game.say("In this village we have a little game.  It is called");
                game.say('"pin the traveler\'s head to the ground with a tent peg".');
                game.say("It's very fun.  Do you want to play?  (y/n)");
                answer = await game.GetYN();
                game.say();
                if (answer == "y") {
                    game.say("Excellent!", 1);
                } else {
                    game.say("Too bad!", 1);
                }
                game.say("  Here is how the game works...");
                game.say("First, you put on this blindfold.  Then, we take your");
                game.say("weapons, armor, and pets, and put them in a bag for");
                game.say("safe keeping.  Then I get blindfolded, and we fight.");
                game.say("If you win, you get to keep the blindfold.  If I win,");
                game.say("then we see how this game gets its name!  Still want");
                game.say("to play?  (y/n)");
                answer = await game.GetYN();
                game.say("Great!  Let's begin.");
                const weapon = s.wn;
                s.wn = "fist";
                const secondWeapon = s.w2n;
                s.w2n = "fist";
                const armor = s.acn;
                s.acn = "";
                game.Weapon(-1);
                game.Weapon(0);
                game.Armor();
                s.blind = -1;
                s.flags[14] = -1;
                await game.Fight(67);
                game.placeCharacter(67, 138, "plains chief");
                await game.CreateOBJ(-1, "blindfold");
                s.acn = armor;
                s.wn = weapon;
                s.w2n = secondWeapon;
                game.Weapon(-1);
                game.Weapon(0);
                game.Armor();
                game.ink(0);
                game.say(" -- Chief -- That was quite a fight, traveler!  You may keep");
                game.say("          -- the blindfold!");
                s.blind = 0;
                s.flags[15] = -1;
                if (s.ass == 1) {
                    game.ink(5);
                    game.say("Assistant -- If you ever want to be blind again, for whatever reason,");
                    game.say("          -- type 'wear blindfold'.");
                }
            } else {
                game.say("All right, I admit it!  You are a");
                game.say("very good fighter, traveler!");
            }
        }).onPrepare(function () {
            const game = this.game;
            const s = game.state;
            if (s.flags[14] == 0) {
                game.say("Not now, friend.  Speak to me if you want to arrange a combat.");
                s.sb_mhp = 0;
            }
        });
    },

    "plains warrior"(game: GameState) {
        return new A3Character({
            game,
            key: "plains warrior",
        }).dialog(async function () {
            const game = this.game;
            const s = game.state;
            if (s.b_n[113] != "x") {
                game.say("The way to the east looks very dangerous.");
                game.say("I do not dare go onward myself.  If you");
                game.say("continue, you are braver than I.");
            } else if (s.b_n[114] != "x") {
                game.say("You impress me, traveler!  Only conquer the monster");
                game.say("of paradise and I shall bow down and worship you.");
            } else {
                game.say("Hail to you, great hero!");
            }
        });
    },

    "police chief"(game: GameState) {
        return new A3Character({
            game,
            key: "police chief",
            alignment: "Adilon",
            max_hp: 100,
            agility: 5,
            coordination: 8,
            damage: { blunt: 10, sharp: 19 },
            armor: { blunt: 10, sharp: 12 },
            weaponName: "broadsword",
            attackVerb: "sword",
            weaponType: "Sword",
        }).dialog(async function () {
            const game = this.game;
            const s = game.state;
            let choice: number;
            if (s.flags[3] == 0) {
                game.say("Greetings, traveler.  You come upon our little town in inauspicious");
                game.say("times: it is but a shadow of its former self.  Our protracted war");
                game.say("against the neighboring town of Ruehont has left our population");
                game.say("decimated, and much of Adilon in ruins.  But we stand firm!");
            } else {
                game.say("The governor is my cousin.  He lies now on his deathbed... There");
                game.say("can be no doubt that agents of Ruehont are to blame.  If he dies,");
                game.say("I shall be honor-bound to lead an invasion of Ruehont and exter-");
                game.say("minate its denizens to the last stray dog!");
                choice = await game.InLineMenu("Good luck with that!", "Perhaps I can be of service?");
                if (choice == 1) {
                    game.say('With "luck", the governor will recover and no such course will');
                    game.say("be necessary.  Let our enemies hope it comes out so!");
                } else {
                    game.say("You wish to offer your services as a guard?");
                    choice = await game.InLineMenu("Yes!", "I had something else in mind...");
                    if (choice == 1) {
                        game.say("Traveler, your reputation proceeds you.  I require a steady hand");
                        game.say("behind the shield that upholds the honor of Adilon.  You could");
                        game.say("not be relied on to stay at your post!");
                    } else {
                    }
                }
            }
        }).onDeath(async function () {
            this.drops.push("broadsword");
            this.gold = 50;
        });
    },

    "potions dealer"(game: GameState) {
        return new A3Character({
            game,
            key: "potions dealer",
            seesInvisible: true,
            fight_description: "armed thug",
            max_hp: 300,
            agility: 5,
            coordination: 3,
            damage: { blunt: 60 },
            weaponName: "metal bar",
            attackVerb: "club",
            weaponType: "club",
            spell: "reincarnate",
            magic_level: 1,
            min: 1,
            max: 1,
        }).onEncounter(async function () {
            const game = this.game;
            if (game.state.invisible) {
                game.say("potions dealer - trying to sneak past me?");
                await actions.attackPlayer.call(this);
                this.flags.angry = true;
            }
        }).dialog(async function () {
            const game = this.game;
            const s = game.state;
            if (s.flags[20] == 0) {
                game.say("I am a dealer of potions and magic.  I work out here in the ruins to");
                game.say("avoid the taxes of the city, which are very high.  Because I don't have");
                game.say("this expense, I can give you better prices on many things than the city");
                game.say("dwellers will.");
                game.say('If you want to see my list of items for sale, type "list".');
                await game.Pause(6);
                game.say("Right now I am a bit short on ingredients for my potions.  Would you");
                game.say("like a job gathering wild mushrooms for me in the forest?  If so I");
                game.say("would pay you 25 gold per mushroom.  Believe me, you won't find a better");
                game.say("price.  I'll also buy sritzer hairs for 15 gold apiece.");
                s.flags[20] = -1;
            } else {
                game.say("Have you got any mushrooms for me?  Remember, I pay 25 gold apiece.");
                game.say('To sell them to me just type "sell mushroom".  To sell spritzer');
                game.say('hairs, type "sell spritzer hair".  I\'ll pay 15 gold for those. Any');
                game.say("other items of a magical nature that you've got, I may or may not");
                game.say("be interested in.  We'll have to go on a case-by-case basis.  If");
                game.say('you want to see my list of items for sale, type "list".');
            }
        }).onPrepare(function () {
            const game = this.game;
            const s = game.state;
            game.ink(5);
            if (!this.flags.angry) {
                game.say("potions dealer - bad move, man!");
            } else {
                game.say("potions dealer - time to die now, punk.");
            }
            game.say("--from your left and right, two armed thugs step from the bushes");
            s.ohoh = -1;
            s.b_n[this.slot] = "armed thug";
            this.flags.angry = true;
        });
    },

    rattlesnake(game: GameState) {
        return new A3Character({
            game,
            key: "rattlesnake",
            hostile: true,
        });
    },

    "rex the fighter"(game: GameState) {
        return new A3Character({
            game,
            key: "rex the fighter",
            name: "Rex the Fighter",
            fight_description: "Rex the Fighter",
            max_hp: 1050,
            agility: 3,
            coordination: 7,
            damage: { blunt: 90, sharp: 5 },
            armor: { blunt: 70, sharp: 55, magic: 20 },
            weaponName: "fist",
            attackVerb: "club",
            weaponType: "club",
            spell: "leftattack",
            magic_level: 1,
            min: 1,
            max: 3,
        }).dialog(async function () {
            const game = this.game;
            const s = game.state;
            game.say("I can kill a man with one blow... I can break boards with my eyeballs.");
            game.say("Don't mess with me.");
        }).onAttack(async function () {
            const game = this.game;
            game.say("So that's how you want it eh?  Let's go!");
        });
    },

    "river demon"(game: GameState) {
        return new A3Character({
            game,
            key: "river demon",
            hostile: true,
            fight_description: "river demon",
            max_hp: 550,
            agility: 6,
            coordination: 9,
            damage: { blunt: 10, sharp: 50 },
            armor: { blunt: 20, sharp: 20, magic: 20 },
            weaponName: "trident",
            attackVerb: "stab",
            weaponType: "spear",
            spell: "splash",
            magic_level: 1,
            min: 1,
            max: 3,
        }).onDeath(async function () {
            this.drops.push("trident");
            this.drops.push("ring of power");
        });
    },

    ruffian(game: GameState) {
        return new A3Character({
            game,
            key: "ruffian",
            hostile: true,
            max_hp: 35,
            agility: 3,
            coordination: 3,
            damage: { blunt: 12 },
            weaponName: "club",
            attackVerb: "club",
            weaponType: "Club",
        }).onIdle(actions.wander({ stayInArea: true })).onDeath(async function () {
            this.drops.push("club");
            this.gold = Math.floor(Math.random() * 6);
        });
    },

    "sand golem"(game: GameState) {
        return new A3Character({
            game,
            key: "sand golem",
            max_hp: 340,
            agility: 3,
            coordination: 8,
            damage: { blunt: 64 },
            weaponName: "club",
            attackVerb: "club",
            weaponType: "Club",
        }).onDeath(async function () {
            this.drops.push("club");
        });
    },

    "sawgrass loon"(game: GameState) {
        return new A3Character({
            game,
            key: "sawgrass loon",
            hostile: true,
            fight_description: "sawgrass loon",
            max_hp: 230,
            agility: 10,
            coordination: 3,
            damage: { sharp: 40 },
            armor: { magic: 30 },
            weaponName: "talons",
            attackVerb: "stab",
            weaponType: "spear",
            min: 1,
            max: 1,
        });
    },

    scorpion(game: GameState) {
        return new A3Character({
            game,
            key: "scorpion",
            hostile: true,
            hidden: true,
            fight_description: "scorpion",
            max_hp: 5,
            agility: 4,
            coordination: 5,
            damage: { sharp: 6 },
            armor: { sharp: 20, magic: 20 },
            weaponName: "stinger",
            attackVerb: "stab",
            weaponType: "spear",
            spell: "poison",
            magic_level: 10,
        });
    },

    "scrub turkey"(game: GameState) {
        return new A3Character({
            game,
            key: "scrub turkey",
            fight_description: "gobbling turkey",
            max_hp: 40,
            agility: 5,
            coordination: 3,
            damage: { sharp: 9 },
            armor: { blunt: 10, magic: 20 },
            weaponName: "spurs",
            attackVerb: "sword",
            weaponType: "sword",
        }).onIdle(actions.wander({ stayInArea: true })).onVanish(function () {
            const s = this.game.state;
            if (s.sb_n !== this.key) return;
            do {
                this.game.guard();
                s.b[this.slot] = 161 + Math.floor(14 * Math.random());
            } while (s.b[this.slot] === s.r);
        }).onDeath(async function () {
            this.drops.push("drumstick");
            this.drops.push("wishbone");
        });
    },

    seamstress(game: GameState) {
        return new A3Character({
            game,
            key: "seamstress",
        }).dialog(async function () {
            const game = this.game;
            game.say("Good afternoon, sir!");
        });
    },

    serpent(game: GameState) {
        return new A3Character({
            game,
            key: "serpent",
            hostile: true,
            fight_description: "vile serpent",
            max_hp: 500,
            agility: 10,
            coordination: 8,
            damage: { blunt: 30 },
            armor: { blunt: 20, sharp: 20, magic: 50 },
            weaponName: "fangs",
            attackVerb: "stab",
            weaponType: "spear",
            spell: "poison",
            magic_level: 10,
            min: 1,
            max: 1,
        }).onDeath(async function () {
            const game = this.game;
            const s = game.state;
            this.drops.push("citrus jewel");
            s.sb_exp += 500;
        });
    },

    "spindle giant"(game: GameState) {
        return new A3Character({
            game,
            key: "spindle giant",
            hostile: true,
            max_hp: 210,
            agility: 18,
            coordination: 12,
            damage: { sharp: 100 },
            armor: { sharp: 60, magic: 60 },
            weaponName: "needle arms",
            attackVerb: "sword",
            weaponType: "Sword",
        }).onSpawn(function () { this.flags.stationary = Math.random() >= 1 / 9; }).onIdle(actions.wander({ stayInArea: true })).onPrepare(function () {
            const game = this.game;
            const s = game.state;
            if (s.invisible > 0) {
                s.sb_ag = 6;
            }
        }).onDeath(async function () {
            const game = this.game;
            const s = game.state;
            this.drops.push("ring of life");
            s.sb_exp += 300;
        });
    },

    spritzer(game: GameState) {
        return new A3Character({
            game,
            key: "spritzer",
            alignment: "spritzer clan",
            fight_description: "Spritzer",
            max_hp: 160,
            agility: 9,
            coordination: 10000,
            damage: { magic: 10 },
            weaponName: "Spritzer Power",
            attackVerb: "electric",
            weaponType: "electric",
            spell: "sleep",
            magic_level: 100,
            min: 1,
            max: 2,
        }).onDeath(async function () {
            this.drops.push("spritzer hair");
            this.drops.push("spritzer hair");
        });
    },

    "stone ogre"(game: GameState) {
        return new A3Character({
            game,
            key: "stone ogre",
            hostile: true,
            max_hp: 76,
            agility: 1,
            coordination: 3,
            damage: { blunt: 26, sharp: 4 },
            weaponName: "spiked club",
            attackVerb: "club",
            weaponType: "Club",
        }).onDeath(async function () {
            this.drops.push("spiked club");
            this.gold = Math.floor(Math.random() * 8) + 4;
        });
    },

    "street sweeper"(game: GameState) {
        return new A3Character({
            game,
            key: "street sweeper",
        }).onIdle(actions.wander()).dialog(async function () {
            const game = this.game;
            const s = game.state;
            if (s.flags[3] == 0) {
                game.say("Hello, nice day out.");
            } else {
                game.say("The governor is sick... it's terrible, isn't it?");
            }
        });
    },

    "swamp thing"(game: GameState) {
        return new A3Character({
            game,
            key: "swamp thing",
            hostile: true,
            max_hp: 123,
            agility: 4,
            coordination: 6,
            damage: { blunt: 40 },
            armor: { blunt: 9, magic: 13 },
            weaponName: "fingers",
            attackVerb: "club",
            weaponType: "Club",
        });
    },

    swampfish(game: GameState) {
        return new A3Character({
            game,
            key: "swampfish",
            hostile: true,
            fight_description: "writhing swampfish",
            max_hp: 50,
            agility: 14,
            coordination: 3,
            damage: { sharp: 70 },
            weaponName: "needle teeth",
            attackVerb: "sword",
            weaponType: "sword",
        }).onIdle(actions.wander({ stayInArea: true }));
    },

    swordsman(game: GameState) {
        return new A3Character({
            game,
            key: "swordsman",
        }).onDeath(async function () {
            this.drops.push("shortsword");
            this.gold = Math.floor(Math.random() * 12);
        });
    },

    tiptree(game: GameState) {
        return new A3Character({
            game,
            key: "tiptree",
            name: "Tiptree",
        }).dialog(async function () {
            const game = this.game;
            const s = game.state;
            let answer: string;
            if (s.flags[18] == 0 && game.InvOBJ("ring of power") == 0) {
                game.say("I'm very busy... read the sign and get back to me, please.");
            } else if (s.flags[18] == 0 && game.InvOBJ("ring of power") == 1) {
                game.say("My God! Is that what I think it is? Could I see that ring");
                game.say("you're wearing, please?");
                game.say("Show Tiptree your ring? (y/n)");
                answer = await game.GetYN();
                game.say();
                if (answer == "y") {
                    game.say("It is!  It's the ring of power! I haven't seen this in years...");
                    game.say("It was made by my old teacher, Maynard Rose, one of the greatest");
                    game.say("sorcerors of our time.  He lost it while on a fishing trip.  Soon");
                    game.say("afterwards he left town to become a hermit.  I have no idea where");
                    game.say("he is now or if he's even still alive.  That ring, though... I");
                    game.say("never thought I'd see it again.  It increases the power of any spell ");
                    game.say("you cast by half.  And all you have to do is wear it, like you're ");
                    game.say("doing now.  Make good use of it, it's quite a treasure.");
                    game.say();
                    game.say("One more thing... if you ever come across a man named Maynard Rose in");
                    game.say("in your travels, let me know, would you?  I'd really like to see my ");
                    game.say("old teacher again.");
                    s.flags[18] = -1;
                } else {
                    game.say("Well, all right... Most unusual though...");
                }
            } else {
                game.say(
                    concat(concat("Good afternoon, ", s.name), ".  I trust you're putting that ring to good use?"),
                );
            }
        });
    },

    troll(game: GameState) {
        return new A3Character({
            game,
            key: "troll",
            hostile: true,
            max_hp: 160,
            agility: 2,
            coordination: 6,
            damage: { blunt: 40 },
            armor: { blunt: 30, sharp: 15 },
            weaponName: "spiked club",
            attackVerb: "club",
            weaponType: "Club",
        }).onDeath(async function () {
            const game = this.game;
            const s = game.state;
            this.drops.push("spiked club");
            this.gold = 100;
            s.sb_exp += 200;
        });
    },

    vagabond(game: GameState) {
        return new A3Character({
            game,
            key: "vagabond",
            hostile: true,
            meleeDamage: (damage, state) => state.wn === "rapier" ? damage * 2 + 12 : damage,
            petDamage: (damage, pet) => ["hunting dog", "rat terrier"].includes(pet) ? damage * 3 : damage,
            fight_description: "cloaked vagabond",
            max_hp: 120,
            agility: 8,
            coordination: 4,
            damage: { sharp: 30 },
            weaponName: "dagger",
            attackVerb: "stab",
            weaponType: "spear",
        }).onDeath(async function () {
            this.drops.push("dagger");
            this.gold = Math.floor(Math.random() * 30);
        });
    },

    "villager man"(game: GameState) {
        return new A3Character({
            game,
            key: "villager man",
        }).onIdle(actions.wander({ stayInArea: true, enabled: npc => npc.slot === 135 })).dialog(async function () {
            const game = this.game;
            const s = game.state;
            if (s.desc[s.b[this.slot]] == "Cougar Forest") {
                game.say("Praise Jupiter!  I am sooo lost...");
            } else if (s.b_n[113] != "x") {
                game.say("Foolish traveler!  You will never find paradise.  You");
                game.say("should have stayed home and looked after your knitting!");
            } else if (s.b_n[114] != "x") {
                game.say("You may have beaten the decapod, traveler, but the monster");
                game.say("of paradise is unconquerable!  Go home!");
            } else {
                game.say("You amaze us, traveler!  You are welcome to our village!");
            }
        });
    },

    "villager woman"(game: GameState) {
        return new A3Character({
            game,
            key: "villager woman",
        }).dialog(async function () {
            const game = this.game;
            const s = game.state;
            if (s.b_n[113] != "x") {
                game.say("Can I offer you hospitality?  The customs of our tribe");
                game.say("tell us that a man's last meal should be a good one.");
            } else if (s.b_n[114] != "x") {
                game.say("Was the monster of paradise too much for you?  Do not worry -");
                game.say("there are plenty of clubmen for you back home, I'm sure.");
            } else {
                game.say("The lemon of paradise!  It should be wonderful in a salad,");
                game.say("don't you think?");
            }
        });
    },

    viper(game: GameState) {
        return new A3Character({
            game,
            key: "viper",
            hostile: true,
            fight_description: "spitting viper",
            max_hp: 30,
            agility: 8,
            coordination: 7,
            damage: { sharp: 11 },
            armor: { blunt: 20, sharp: 5, magic: 20 },
            weaponName: "fangs",
            attackVerb: "stab",
            weaponType: "spear",
            spell: "poison",
            magic_level: 3,
        });
    },

    watchman(game: GameState) {
        return new A3Character({
            game,
            key: "watchman",
        }).dialog(async function () {
            const game = this.game;
            const s = game.state;
            if (s.flags[4] == 0) {
                game.say("This town has a problem which I would pay 100 gp to have you");
                game.say("solve.  Somewhere north of here on Pensylvania Avenue there");
                game.say("is a large, ferocious dog who is terrorizing the citizens and");
                game.say("needs to be put down quickly.  If you could just nip over");
                game.say("there and dispatch the beast, I would be most grateful.");
                game.say();
                game.say("Please hurry, all the shopkeepers have closed down and gone");
                game.say("home out of fear for their lives.  If they don't reopen soon");
                game.say("the town's economy could suffer badly.");
                s.flags[4] = -1;
                if (s.ass == 1) {
                    game.ink(5);
                    game.say("Assistant -- sounds like a good deal.  Just head north...");
                    game.ink(0);
                }
            } else if (s.flags[4] == -1 && s.flags[5] == 0 && s.b[100] != 0) {
                game.say("Hurry up, why don't you?  Your reward is ready and waiting.");
            } else if (s.b[100] == 0 && s.flags[3] == 0 && s.flags[5] == 0) {
                game.say("Excellent work!  The stores can reopen now, which I'm sure");
                game.say("pleases you nearly as much as it pleases me.  And as for your");
                game.say("reward - let it never be said that I wasn't a man of my word.");
                game.say("You've certainly earned it.");
                s.gp = s.gp + 100;
                game.ink(2);
                game.say("-- recieved 100 gp");
                s.flags[5] = -1;
            } else if (s.flags[3] == -1) {
                game.say("The governor's illness is very serious and very sudden.");
                game.say("We do not know the cause of it, but some of us suspect");
                game.say("it might be poison, probably from those dirty foreigners");
                game.say("in Ruehont.  Whatever the cause, the doctors are unable");
                game.say("to help him and fear that he may die unless a cure is found");
                game.say("soon.  This is a dark day for Adilon, my friend.");
            } else {
                game.say("All is well in Adilon today, my friend.  Despite the best");
                game.say("efforts of the traitorous spies in Ruehont, we continue to");
                game.say("prosper.  Thank God for our dear governor.");
            }
        });
    },

    "wild boar"(game: GameState) {
        return new A3Character({
            game,
            key: "wild boar",
            fight_description: "wild boar",
            max_hp: 120,
            agility: 3,
            coordination: 6,
            damage: { blunt: 15, sharp: 6 },
            armor: { blunt: 15 },
            weaponName: "tusks",
            attackVerb: "stab",
            weaponType: "spear",
        }).onIdle(actions.wander({ stayInArea: true })).onDeath(async function () {
            this.drops.push("side of meat");
            if (Math.floor(Math.random() * 5) == 1) {
                this.drops.push("boar tusk");
            }
        });
    },

    "wild goat"(game: GameState) {
        return new A3Character({
            game,
            key: "wild goat",
        }).onEncounter(actions.attackIfWeak(80)).onIdle(actions.wander({ stayInArea: true }));
    },

    "wise man"(game: GameState) {
        return new A3Character({
            game,
            key: "wise man",
        }).dialog(async function () {
            const game = this.game;
            const s = game.state;
            game.say("Ahh.. greetings to you, traveler.  It is lonely here, out at the far reaches of");
            game.say("the road.  I have not seen another person in ages.  But, although I have been");
            game.say("solitary for nearly as long as I remember, I still recall how to speak and I");
            game.say("have a story to tell you, if you will listen.");
            game.say("Would you like me to tell you of my travels?  (Y/N)");
            if ((await game.GetYN()) == "y") {
                game.say();
                game.say("It all began long ago, eons it seems, when I was only a young lad. I remember...");
                game.say("I was nothing but the son a poor farmer, seemingly doomed to a life of hard work");
                game.say("and toil in the fields, but my heart was filled with adventurousness, and I");
                game.say("contrived to escape from my home and set off down the Eastern Highway.  For");
                game.say("several days I snuck food from the dinner table and packed it away in a rucksack");
                game.say("which I hid under my bed.  When at last I departed my ration still amounted to");
                game.say("little more than three full meals, but my overboiling optimism would scarcely");
                game.say("allow me to pack more.  Always, in my youth, I was a staunch optimist.  Every time");
                game.say("I pitted my wits against those of the cup-shuffled at the marketplace, I was sure");
                game.say("that this was the time I'd finally beat him - although experience had proven me");
                game.say("wrong on this point again and again.  Likewise, the day I set off in search of");
                game.say("paradise, I believed absolutely that I would reach my goal within three days, all");
                game.say("despite the factual knowledge that at least a dozen men from our town had already");
                game.say("perished in pursuit of the same goal.");
                game.say("More, press a key...");
                await game.GetKey();
                game.say();
                game.say("It was no less than paradise I sought. From my readings in the towns library");
                game.say("I had learned much, and I believed that I knew the exact location of the land");
                game.say("that I looked for.  The chronicles of Heron told me all that I needed to know:");
                game.say("Paradise lay to the east, down the highway past the forest of mushrooms, the");
                game.say("mountains, the tangled swamp, and finally past the tiny village of Benconovic,");
                game.say("just west of the crossroad of skulls.  From Heron I also learned of the monster");
                game.say("that had been set in place at the gates near the beginning of time, to guard");
                game.say("paradise from those who would enjoy its benefits undeservedly.");
                game.say("More, press a key...");
                await game.GetKey();
                game.say();
                game.say("Before I left I spent most of a day locked away in the cellar, carefully brewing");
                game.say("the potion that I knew from my studies I would need to overpass the magical");
                game.say("barrier between our world and that of Benconovic. I had gathered the ingredients");
                game.say("weeks in advance, often in the middle of the night.  As I stirred the liquid in");
                game.say("the old cauldron I was using, it began to froth and sparkle.  Finally it settled");
                game.say("down to a vibrant, poisonous-looking blue translucency, and I knew it was ready.");
                game.say("More, press a key...");
                await game.GetKey();
                game.say();
                game.say("One of the few things I carried in my sack of provisions was an old sword of my");
                game.say("father's, a family heirloom which had hung over the mantle in our home since");
                game.say("long before I was born.  With this I planned to slay the monster and gain access");
                game.say("to paradise.  It is all I can do now to recall the brashness - the absolute,");
                game.say("utter foolishness which possessed my mind in those days.  I was so young!  I");
                game.say("knew nothing at all, yet, of the world or my place in it.  I could not guess");
                game.say("what would befall me at the end of this road.  But listen, and I will tell you,");
                game.say("so that perhaps you can avoid my fate.");
                game.say("More, press a key...");
                await game.GetKey();
                game.say();
                game.say("I waited until midnight, then snuck off into the road without alerting my");
                game.say("family.  Before one o'clock had passed, I stood hesitating at the precarious");
                game.say("dead end of the Eastern Highway.  I knew that if I drank the potion and it did");
                game.say("not work as I hoped, I would end up stumbling into the endless meadow ahead of");
                game.say("me, where the grass grew twenty feet high and thick as a broom-tuft, and from");
                game.say("which I might never escape.  It was with some trepidation that I drank the");
                game.say("draught I had prepared.  But almost the moment the thin blue liquid touched my");
                game.say("lips, all caution vanished as ludicrous color exploded around me.  North became");
                game.say("south, up became down, and I was upended from all sides with the most profound");
                game.say("and bludgeoning visions.  No longer sure of where I was or which direction I");
                game.say("meant to go, I stumbled forward, by some miracle managing to choose the right");
                game.say("course and head east.  Soon afterward I fell over an obstacle in the road, and");
                game.say("lay there unmoving for some part of an hour until the visions began to subside.");
                game.say("It was still dark then, and the blue liquid had sapped much of my strength, so");
                game.say("I lay back again and slept until morning.  When I finally awoke, I was in ");
                game.say("Benconovic.");
                game.say("More, press a key...");
                await game.GetKey();
                game.say();
                game.say("Benconovic, to me, was almost like paradise itself, so wondrous and foreign it");
                game.say("all seemed.  But delightful as the little village was, I still chastened to come");
                game.say("to the end of my journey.  So of course I was dismayed and terrified (as indeed");
                game.say("you must also have been) to find the fearsome decapod in his burning crater bar-");
                game.say("ring the way onward.  Now some of my bravado left me; however sure I still was");
                game.say("that I could defeat the monster of paradise, I did not dare face this ten-legged");
                game.say("fiend alone.  Since there was no one in the town brave or foolish or strong en-");
                game.say("ough to help me, I knew that I must find another way past.  Here luck seemed to");
                game.say("be with me.  When I inquired around the town, I learned in secret from one of");
                game.say("the villagers that there was a hidden cave extending under the decapod's crater");
                game.say("and on to the road on the other side.  I could be guided through this, she said-");
                game.say("for a price.  Gladly it was that I parted with the last of the coins I had");
                game.say("brought with me, and with a light heart that I braved the gloomy caves of Ben-");
                game.say("conovic.  You must understand - I was on my way to paradise!  What could");
                game.say("possibly depress me?");
                game.say("More, press a key...");
                await game.GetKey();
                game.say();
                game.say("At last I was at the far end of the highway, the roaring drone of the decapod");
                game.say("far behind me.  I came now to the crossroad of skulls, the very same place where");
                game.say("I sit now.  In those days the pile of skulls here was fresh and tall, and some");
                game.say("of them were still rotting.  The stench was horrific.  But it did very little to");
                game.say("dampen my high spirits.  Consulting the notes I had brought with me for");
                game.say("guidance I saw that from here I must continue east.  I set forth boldly on the");
                game.say("path towards paradise.");
                game.say("More, press a key...");
                await game.GetKey();
                game.say();
                game.say("The path began as a simple dirt road, and then, as I moved farther along it,");
                game.say("changed to cobblestones.  A most heavenly and delightful music filled the air, ");
                game.say("dancing at the edge of hearing like something vaporous and intoxicating.  At");
                game.say("first, it gave rise to my spirits, but slowly, as I listened further, I began");
                game.say("to detect a subtle discord to the cosmic strains, something deadly and under-");
                game.say("mining, a subtlest hint of death.  For the first time I felt afraid.  I almost");
                game.say("backed away, fled down the eastern highway again and through the caves, back to");
                game.say("where I had come from. At that point I could almost have given in to the impos-");
                game.say("sibility of my quest and returned home.  But I had been acting and feeling bold");
                game.say("for so long that it had grown into a habit, and I had come an awfully long way");
                game.say("in order to get where I was.  So squaring my shoulders and drawing my sword, I");
                game.say("opened the gate and stepped heroically forward into the most amazing place I");
                game.say("had ever laid eyes on.  I was in paradise, I tasted the very breath of the");
                game.say("gods - but oh, the monster they had set to guard it!");
                game.say("More, press a key...");
                await game.GetKey();
                game.say();
                game.say("The monster was horrific.  I cannot describe her.  All that I can say is that if");
                game.say("I every believed that I would slay that awful creature, every such hope vanished");
                game.say("in the very instant I first beheld her awesome visage.  Her soft and horrible");
                game.say("humming; the glancing slice of her terrible scythe... I was incredibly lucky to");
                game.say("escape with my life.  All the gods must know that I should certainly have died");
                game.say("in that moment... but for some reason, I was spared.  Barely alive, I was cast");
                game.say("from the gates onto the cobblestone path outside.  ");
                game.say("More, press a key...");
                await game.GetKey();
                game.say();
                game.say("My strength was broken, and I knew that I would never fully heal.  Worse yet, I");
                game.say("was now unquestionably barred from paradise forever.  Still, I hoped at least");
                game.say("that I might return to old home and to my family now to live out my life as a");
                game.say("farmer.  I was somewhat weaker of body than I had been, but surely all the wiser");
                game.say("for my experience in the great lands east of Adilon.  I must still have some");
                game.say("contribution to make somewhere, if not as a hand on the farm, then perhaps in");
                game.say("one of the intellectual establishments.  The knowledge I had gained in travel-");
                game.say("ing was considerable.  But it was not to be.");
                game.say("More, press a key...");
                await game.GetKey();
                game.say();
                game.say("When I returned down the road to where the cave had been, I found my way home");
                game.say("barred by an insurmountable wall of sheer, solid rock.  The entrance of the");
                game.say("cave I sought was no where to be found.  In vain, I searched for weeks, but in");
                game.say("the end I had no choice but to give up.  The path from the village, I reasoned,");
                game.say("must have been blocked by a landslide, or else only openable by magic from the");
                game.say("opposite side.  In despair I returned to this crossroads, planning to end my");
                game.say("life with a swift thrust of my father's old sword.  My skull would join the");
                game.say("others in the pile, and would rot as surely as they had.  A future traveler");
                game.say("down this same road might someday see my desiccated skeleton with this sword");
                game.say("poking sharply through the ribs and perhaps surmise the utter destitution that");
                game.say("must have caused my suicide, while I was nearly on the doorstep of paradise");
                game.say("itself.  Perhaps he would even turn back before it was too late and be saved");
                game.say("from his own folly.  It was with this hope that I drew the sword to my heart");
                game.say("and prepared to die.  But from this, too, I was deterred.");
                game.say("More, press a key...");
                await game.GetKey();
                game.say();
                game.say("As I raised the sword to my breast, a vision overtook me.  I saw myself");
                game.say("standing tall, hand raised in victory, gloriously alive.  I could not make");
                game.say("head nor tail of it, but the vision persisted, and when at last it subsided");
                game.say("I found that the sword lay at my feet, unused.  Each time since then that");
                game.say("I have tried to end my miserable existence, the same thing has happened.");
                game.say("Just as I was once spared from the monster at the gate of paradise, so I");
                game.say("have repeatedly been spared, unwillingly, from myself.  So I have grown");
                game.say("old here, never eating, never sleeping, sustained by the distant echoes of");
                game.say("the music that I fancy I can still hear, blowing from the east.  From so");
                game.say("far away it is impossible to detect the terrible undertones that once so");
                game.say("frightened me, and the music, sweeter now than when I first heard it, has");
                game.say("kept me alive.  For fifty years I have sat here, kept company by nothing");
                game.say("and no one, never dreaming, never hoping for anything.  Only that distant");
                game.say("music has brough me any joy in all these years.");
                game.say("More, press a key...");
                await game.GetKey();
                game.say();
                game.say("My only possible purpose now, I have reasoned, is to stay here, watching,");
                game.say("guarding, preventing other young fools such as I once was from throwing away");
                game.say("their own lives to a vain, impossible hope.  The monster will not spare");
                game.say("another soul, I know that. Lately I have felt the feeble thread of my life");
                game.say("beginning to slip away, and I know that I will not be here to warn for much");
                game.say("longer.  So I have made this sign, and posted it for all to see and read");
                game.say("after I am gone.  Read it and take heed!  As you value your life, stay");
                game.say("away from the east!");
            }
        });
    },

    wisp(game: GameState) {
        return new A3Character({
            game,
            key: "wisp",
            hostile: true,
            seesInvisible: true,
            dispelsInvisibility: true,
            fight_description: "wisp",
            max_hp: 100,
            agility: 10,
            coordination: 10000,
            damage: { magic: 1000 },
            armor: { blunt: 1000, sharp: 1000 },
            weaponName: "chilling shriek",
            attackVerb: "magic",
            weaponType: "magic",
        }).onPrepare(function () {
            const game = this.game;
            const s = game.state;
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
        }).onDeath(async function () {
            const game = this.game;
            const s = game.state;
            this.drops.push("glammer dust");
            s.sb_exp += 200 + Math.floor(Math.random() * 100);
        });
    },

    "wizened dwarf"(game: GameState) {
        return new A3Character({
            game,
            key: "wizened dwarf",
        }).dialog(async function () {
            const game = this.game;
            game.say("Ho up, laddybuck!  A couple of things ye might want to know before ye proceed");
            game.say("any further.  First off, there're some of my kin in these here woods who're a");
            game.say("good sight younger and less peaceable than I am.  They're good lads, but they");
            game.say("can be a trifle hotheaded at times - some of 'em may even try to kill ye.  If");
            game.say("ye give 'em a good beating the first time round, though, they should leave ye");
            game.say("alone in the future- hotheaded they may be, but any dwarf knows when he's met");
            game.say("his match.");
            game.say("Second thing... <shudder>... ye'll do well to keep an eye out for the Spindle");
            game.say("Giant.  Mostly keeps to his corner in the south-west of the woods, but he's");
            game.say("been known to wander a bit now and then...  Killed more of my kinsmen than I");
            game.say("care to think about, that one has.  If ye see him, I'd advise ye to turn");
            game.say("around the other way and run til yer legs give out.  That's what the rest of");
            game.say("us do.");
        });
    },

    wolf(game: GameState) {
        return new A3Character({
            game,
            key: "wolf",
            petDamage: (damage, pet) => pet === "trained cobra" ? damage + Math.floor(Math.random() * 20) + 5 : damage,
            fight_description: "snarling wolf",
            max_hp: 100,
            agility: 7,
            coordination: 9,
            damage: { blunt: 7, sharp: 8 },
            weaponName: "teeth",
            attackVerb: "bite",
            weaponType: "teeth",
        }).onIdle(actions.wander({ stayInArea: true })).onDeath(async function () {
            if (Math.floor(Math.random() * 5) == 1) {
                this.drops.push("wolf fang");
            }
        });
    },

    wraith(game: GameState) {
        return new A3Character({
            game,
            key: "wraith",
            hostile: true,
            seesInvisible: true,
            dispelsInvisibility: true,
            max_hp: 500,
            agility: 8,
            coordination: 12,
            damage: { magic: 40 },
            armor: { blunt: 100, sharp: 500 },
            weaponName: "scalding breath",
            attackVerb: "fire",
            weaponType: "Fire",
        }).onDeath(async function () {
            const game = this.game;
            const s = game.state;
            this.drops.push("tattered scroll");
            this.gold = 0;
            s.sb_exp += 250;
        });
    },
};
