import { debug } from '../../game/debug.js';
import { gliderAvailable } from "./utils.js";
import { Landmark } from "../../game/location.js";
import { Item, Container } from "../../game/item.js";
import { black, blue, green, cyan, red, magenta, orange, darkwhite, gray, brightblue, brightgreen, brightcyan, brightred, brightmagenta, yellow, white, qbColors } from "../../game/colors.js"
import { potions } from "./items.js"
import { Character } from "../../game/character.js";
import { GameState } from "../../game/game.js";
import type { Player } from "./player.js";

const landmarks: { [key: string]: (...args: any[]) => Landmark } = {
    sign(game: GameState, text?: string | string[]): Landmark {
        if (Array.isArray(text)) {
            text = text.join('\n')
        }
        // console.log(`Creating sign with text: ${text}`)
        return new Landmark({
            game: game,
            name: 'sign',
            description: 'A Sign',
            text: text
        }).action('read sign', async function () {
            this.game.color(gray)
            // Strip stale rows from old saves before showing today's stock.
            let message = this.text?.replace(/^ *[|] hang glider +- .*\n/gm, '');
            if (message && gliderAvailable(game)) {
                message = message
                    .replace(' | wishbone         - 45 gp |', '$&\n | hang glider      - 350 gp|')
                    .replace('| camera - 65 gp              |', '$&\n| hang glider - 350 gp        |');
            }
            if (game.flags.ieadon) {
                message = message?.replace(' | wishbone         - 45 gp |', '$&\n | portal detector  - 265 gp|');
            } else {
                message = message?.replace('| NEW - portal detector...    |\n|          only 265 gp!!!     |\n', '');
            }
            this.game.print(message)
        })
    },
    towering_tree(game: GameState): Landmark {
        return new Landmark({
            game: game,
            name: 'tree',
            description: 'A Monstrous, Sky-Touching Tree',
        }).action('climb tree', async function (player) {
            this.game.color(black)
            if (player.game.flags.turlin) {
                this.game.print("Putting one hand above the other, you begin the familiar ascent.")
                this.game.print("You climb... ")
                for (let a = 1; a <= 3; a++) {
                    await this.game.pause(1)
                    this.game.print("and climb...")
                }
                this.game.pause(2)
                this.game.print("You reach the top and look out. The world spreads before you.")
                await player.relocate(player.game.find_location("the top of the tree"))
                return;
            }
            this.game.print("You begin climbing the tree.")
            await this.game.pause(1.8)
            this.game.print("You reach the middle of the tree, the climbing gets harder.")
            await this.game.pause(3)
            this.game.print("You climb...")
            await this.game.pause(1)
            for (let a = 1; a <= 3; a++) {
                this.game.print("And climb...")
                await this.game.pause(1)
            }
            this.game.print()
            this.game.print("You are now almost at the crown.  Some sort of platform like a tree house seems")
            this.game.print("to have been build at the top.  You must be hundreds of feet in the air.  You")
            this.game.print("get a sickening stomach-wrenching feeling looking downwards.")
            this.game.print()
            await this.game.pause(3)
            this.game.print("Continue to climb? [y/n]")
            if (await this.game.getKey(['y', 'n']) === 'y') {
                this.game.print("Using your strength and agility you climb higher, maxing your physical")
                this.game.print("abilities.")
                await this.game.pause(2)
                if (player.max_sp / 10 + player.strength + player.agility * 2 > 30) {
                    // Made it
                    this.game.print("You pull yourself at last onto the hard surface of the platorm")
                    this.game.print("You lay breathing hard with only one though in your head:")
                    this.game.print("''I am glad to be up here.'', a thought, until now, your mind new to be foreign.")
                    await this.game.pause(10)
                    this.game.print("You breathe heavily and sigh raising your head...")
                    await this.game.pause(4)
                    this.game.print("Your intestines feel as if they jumped into your throat and were strangling")
                    this.game.print("you from within.  Standing before you is...")
                    await this.game.pause(4)
                    player.game.flags.turlin = true;
                    await player.relocate(player.game.find_location("the top of the tree"))
                } else {
                    // Crash Caboom
                    this.game.print("You are almost there...  You gasp")
                    await this.game.pause(2)
                    this.game.print("As you reach to grip the last branch, you feel")
                    this.game.print("your other hand begin to slide off the branch it was holding.")
                    this.game.print("Horified you realize that you are no longer on the tree... but in the air")
                    this.game.print("and the ground is rushing up ever nearer.")
                    await this.game.pause(6)
                    this.game.print("You fall...")
                    for (let a = 1; a <= 3; a++) {
                        await this.game.pause(0.5)
                        this.game.print("and fall...")
                    }
                    await this.game.pause(1)
                    this.game.print("With a sickening jolt your world fades out...")
                    await this.game.pause(2)
                    this.game.color(black, black)
                    this.game.clear()
                    await this.game.pause(1.6)
                    this.game.color(black, darkwhite)
                    this.game.clear()
                    this.game.print("You come to with a stinging sensation all over your body.  You are lucky to")
                    this.game.print("be alive.")
                    player.hp = 1
                    player.sp = 1
                    if (player.flags.assistant) {
                        this.game.color(magenta)
                        this.game.print("Assistant -- ouch.")
                        this.game.print("Assistant -- You need to train agility, strength and stamina.")
                    }
                }
            } else {
                this.game.print("You decide that you have gone far enough and begin the descent.")
                await this.game.pause(2)
                this.game.print("You reach the ground safely.")
            }
        })
    },
    treehouse_platform(game: GameState): Landmark {
        return new Landmark({
            game: game,
            name: 'treehouse platform',
            description: 'A Treehouse Platform',
        }).action('jump void', async function (player: Player) {
            if (!player.has('hang glider')) {
                this.game.print("You don't have that.");
                return;
            }
            await player.game.enter_the_void();
        }).action('climb down', async function (player: Character) {
            this.game.color(black)
            this.game.print("You begin your descent...")
            await this.game.pause(2)
            this.game.print("You continue to climb downwards...")
            await this.game.pause(3)
            this.game.print("After an exhausting climb you feel grateful to be on the ground again!")
            player.relocate(player.game.find_location(64) || null)
        })
    },
    mixing_pot(game: GameState): Landmark {
        return new Landmark({
            game: game,
            name: 'mixing pot',
            description: 'A Mixing Pot',
        }).action('look mixing pot', async function (player) {
            this.game.color(gray)
            this.game.print("  * A Mixing Pot")
            this.game.print()
            this.game.color(black)
            this.contents?.items.forEach(item => {
                this.game.print(`    ${item.name}`)
            })
            if (player.flags.assistant) {
                this.game.color(magenta)
                this.game.print(`Assistant -- type \"add\" + an ingredient to add that to the pot.`)
            }
        }).action('add', async function (player, item: string) {
            this.game.color(black)
            const itemObj = player.inventory.item(item)
            if (itemObj) {
                player.inventory.transfer(itemObj, this.contents)
                this.game.print(`Added ${itemObj.name} to mixing pot.`)
                if (player.flags.assistant) {
                    this.game.color(magenta)
                    this.game.print(`Assistant -- type \"mix potion\" to stir the ingredients together.`)
                }
            } else {
                this.game.print(`You don't have that.`)
            }
        }).action('mix potion', async function (player) {
            this.game.color(green)
            this.game.print("Mixing Potion", 1);
            await this.game.pause(1); this.game.print(".", 1);
            await this.game.pause(1); this.game.print(".", 1);
            await this.game.pause(1); this.game.print(".");
            // sort and join ingredients
            const contents = this.contents.items.map(i => i.name).sort().join(', ')
            debug?.('mixing', contents)
            const potionName = potions.get(contents);
            if (potionName) {
                // made something
                this.contents.clear()
                const potion = this.game.addItem({ name: potionName });
                debug?.(`created: ${potionName}`)
                player.inventory.add(potion);
                this.game.print(`You remove the potion from the pot and wala! it is now: `, 1)
                this.game.color(black)
                this.game.print(`${potion?.name}.`)
            } else {
                this.game.color(black)
                this.game.print("The potion refuses to coalesce.  All ingredients returned.")
                this.contents.transferAll(player.inventory)
            }
        })
    },
    scarecrow(game: GameState): Landmark {
        return new Landmark({
            game: game,
            name: 'scarecrow',
            description: 'A Scarecrow'
        })
    },
    locked_gate(game: GameState): Landmark {
        return new Landmark({
            game: game,
            name: 'gates',
            description: 'Locked Gates'
        })
    },
    open_gate(game: GameState): Landmark {
        return new Landmark({
            game: game,
            name: 'gates',
            description: 'Open Gates'
        })
    },
    slash_in_the_earth(game: GameState): Landmark {
        return new Landmark({
            game: game,
            name: 'slash',
            description: 'A Jagged, Oozing Slash in the Earth'
        }).action('e', async function (player) {
            this.game.color(black)
            this.game.print("You can't go that way. The slash is impassable.")
        }).action('go east', async function (player) {
            this.game.color(black)
            this.game.print("You can't go that way. The slash is impassable.")
        })
    },
    dead_cleric(game: GameState): Landmark {
        return new Landmark({
            game: game,
            name: 'dead cleric',
            description: 'corpse of the wise man'
        })
    },
    large_rock(game: GameState): Landmark {
        return new Landmark({
            game: game,
            name: 'rock',
            description: 'A Large Rock'
        })
    },
    spire(game: GameState): Landmark {
        return new Landmark({
            game: game,
            name: 'spire',
            description: "A Towering Sandstone Spire"
        })
    },
    glowing_portal(game: GameState): Landmark {
        async function enter(player: Player) {
            if (!player.has('ring of ultimate power')) {
                game.color(black);
                game.print("You bump into the portal like a brick wall. It won't let you through! Are you forgetting something?");
                return;
            }
            const town = game.find_location('Center of Town');
            if (!town) return;
            player.flags.path = [];
            await player.relocate(town);
        }
        async function examine() {
            game.color(black);
            game.print("Through the portal's swirling center you can see a dim view of the center of Ierdale.");
            game.print("Type 'use portal' or 'enter portal' to go back.");
        }
        return new Landmark({
            game,
            name: 'A Glowing Portal',
            description: 'A Glowing Portal'
        }).action('enter portal', enter)
          .action('use portal', enter)
          .action('look portal', examine)
          .action('examine portal', examine);
    },
    portal_stone(game: GameState): Landmark {
        return new Landmark({
            game: game,
            name: 'portal stone',
            description: "Eldin's Portal Stone"
        }).action('transport', async function (player) {
            this.game.color(blue)
            this.game.print("You touch the portal stone...")
            await this.game.pause(1)
            player.relocate(player.game.find_location("Eldin's Mountain Cottage"))
        })
    },
    slot_canyon(game: GameState): Landmark {
        async function go_down(this: Landmark, player: Character) {
            if (player.isPlayer) {
                this.game.color(black)
                this.game.print("You climb carefully down the steep canyon, picking your way among the rocks.")
                await this.game.pause(2)
                player.relocate(this.location?.adjacent?.get('down') || null)
            }
        }
        return new Landmark({
            game: game,
            name: 'slot canyon',
            description: "A Steep, Narrow Slot Canyon Descending into Twilight"
        }).action(
            'go down', go_down
        ).action(
            'climb down', go_down
        ).action(
            'down', go_down
        )
    },
    "silver tree"(game: GameState): Landmark {
        return new Landmark({
            game: game,
            name: 'silver tree',
            description: "A Silver Tree as Tall as the Sky"
        }).action('climb tree', async function (player) {
            this.game.print("You put your hand on the tree and feel the thrill of barely-contained magic.")
            this.game.print("Not knowing where this may lead, you forge heedlessly up and up.")
            await this.game.pause(5)
            this.game.print()
            this.game.print("As you climb, you realize that you are leaving the mortal world behind. The")
            this.game.print("ground falls away below you and vanishes into the fog.")
            await this.game.pause(6)
            this.game.print()
            this.game.print("You continue upwards, losing all sense of time or space. Passing through a")
            this.game.print("final layer of clouds, you find yourself in...")
            await this.game.pause(5)
            await player.relocate(this.game.find_location("fairy nest"))
        })
    },
    unknown(game: GameState, n?: number): Landmark {
        return new Landmark({
            game: game,
            name: `Unknown Landscape Item ${n}`,
            description: `Unknown Landscape Item ${n}`
        })
    }
} as const

type LandmarkNames = keyof typeof landmarks
function getLandmark(key: LandmarkNames, ...args: any[]) {
    if (!landmarks[key]) {
        throw new Error(`No landmark with key ${key}`)
    }
    const newLandmark = landmarks[key](...args)
    newLandmark.key = key.toString()
    return newLandmark
}

export { landmarks };
