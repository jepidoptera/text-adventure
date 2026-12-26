import { Player } from "./player.ts";
import { magenta } from "../../game/colors.ts";
type hintParameters = {
    name: string,
    text: string[],
    condition: (player: Player) => boolean,
    repeats?: number
}
class Hint {
    text: string[];
    condition: (player: Player) => boolean;
    name: string;
    repeats: number = 1;
    constructor({ name, text, condition, repeats: repeats }: hintParameters) {
        this.name = name;
        this.text = text;
        this.condition = condition;
        if (repeats) this.repeats = repeats;
    }
}

function colonelPresent(player: Player) {
    return player.location?.name === "Center of Town" &&
        player.location.characters.some(character => character.key === 'colonel_arach' && !character.dead);
}

const hintParams: hintParameters[] = [
    {
        name: 'glowing portal',
        text: ["type 'enter portal' to go back to town."],
        condition: player => !!player.location?.landmarks.some(l => l.key === 'glowing_portal')
    }, {
        name: 'flee',
        text: ['you can type "flee" to run away.'],
        condition: (player: Player) => player.fighting && player.hp < 10,
        repeats: 5
    }, {
        name: 'wield',
        text: [
            'fighting empty-handed is not ideal.',
            'type "wield club" to equip a weapon.'
        ],
        condition: (player: Player) => player.fighting && (!player.equipment['right hand'] || player.equipment['right hand'].name === 'fist') && player.has('club'),
    }, {
        name: 'cast spell',
        text: [`type "cast bolt" to cast a spell.`],
        condition: (player: Player) => player.abilities['bolt'] > 0 && player.fighting,
        repeats: 3
    }, {
        name: 'cast newbie',
        text: ['type "cast newbie" to cast a fast and low-cost spell.'],
        condition: (player: Player) => !player.abilities['bolt'] && player.abilities['newbie'] > 0 && player.fighting,
        repeats: 3
    }, {
        name: 'heal',
        text: ['type "heal" to heal yourself.'],
        condition: (player: Player) => player.max_hp - player.hp > player.healing && !player.lastCommand.slice(0, 5).includes('heal'),
        repeats: 3
    }, {
        name: 'left attack',
        text: [
            'type "\\" to attack with your left hand.'
        ],
        condition: player => player.fighting,
        repeats: 5
    }, {
        name: 'go east',
        text: ["Go east to learn about the plot."],
        condition: (player: Player) => player.location?.key == '1' && !player.game.flags.cleric
    }, {
        name: 'talk cleric',
        text: ['talk to this cleric.  He is very wise. (Type "talk cleric".)'],
        condition: (player: Player) => player.location?.key == '14' && !player.game.flags.cleric
    }, {
        name: 'move',
        text: ['type "n", "s", "e", or "w" to move.'],
        condition: (player: Player) => true,
    }, {
        name: 'read sign',
        text: ['type "read sign" to read the sign.'],
        condition: (player: Player) => player.location?.landmarks?.some(landmark => landmark.name === 'sign') || false,
    }, {
        name: 'inventory',
        text: ['type "i" to see your inventory.'],
        condition: (player: Player) => true,
    }, {
        name: 'look',
        text: ['type "look" to look around.'],
        condition: (player: Player) => true,
    }, {
        name: 'fight',
        text: ['type "attack clubman" to smash this loser.'],
        condition: (player: Player) => (player.location?.characters.some(character => character.name === 'clubman') ?? false) && !player.fighting,
    }, {
        name: 'check equipment',
        text: [
            'type "equipment" to see your gear.',
        ],
        condition: player => !player.fighting &&
            Object.values(player.equipment).filter(item => item && item.name !== 'fist').length >
                (player.assistantHintsUsed['check equipment'] ?? 0),
        repeats: 5
    }, {
        name: 'get item',
        text: [],
        condition: function (player: Player) {
            if (player.location?.items.length == 0) return false;
            this.text = [`type "get ${player.location?.items[0].name}" to pick it up.`];
            return true;
        },
        repeats: 3
    }, {
        name: 'stats',
        text: [
            'type "stats" to check your stats.'
        ],
        condition: (player: Player) => player.lastCommand[0]?.includes('train'),
    }, {
        name: 'eat',
        text: [
            'you are hungry.',
            'your max SP will be lowered until you eat some food.'
        ],
        condition: (player: Player) => {
            if (player.hungerPenalty > 0) {

                return true;
            } else { return false; }
        },
    }, {
        name: 'save',
        text: ['Don\'t forget to save! (type "save")'],
        condition: (player: Player) => player.experience > 100 || player.has('gold', 100),
    }, {
        name: 'die',
        text: [
            "Next time be careful when you choose your fights, though",
            "sometimes its good to be daring and explore new areas where",
            "creatures may not be so friendly",
        ],
        condition: (player: Player) => player.dead,
    }, {
        name: 'mythin',
        text: [
            "the ultimate thief, Mythin!",
            "type \"list\" to see what he can teach you."
        ],
        condition: (player: Player) => player.location?.key == '78'
    }, {
        name: 'ieadon',
        text: [
            "the legendary fighter, Ieadon!",
            "type \"list\" to see what you can learn here."
        ],
        condition: (player: Player) => player.location?.key == '24'
    }, {
        name: 'eldfarl',
        text: ["the world'd greatest cleric, Eldfarl! Go south for classes."],
        condition: (player: Player) => player.location?.key == '311'
    }, {
        name: 'eldfarl classes',
        text: ['type "list" to see classes offered here.'],
        condition: (player: Player) => player.location?.key == '316'
    }, {
        name: 'eldin',
        text: [
            "the great spellcaster, Eldin!",
            "type \"list\" to see classes offered here."
        ],
        condition: (player: Player) => player.location?.key == '109'
    }, {
        name: 'arach1',
        text: [
            "talk to this colonel.",
        ],
        condition: colonelPresent,
    }, {
        name: 'arach2',
        text: [
            "talk to the colonel again - you have something he wants.",
        ],
        condition: player => colonelPresent(player) && player.has('bug repellent'),
    }
]
const hints = hintParams.map(hint => new Hint(hint));

// Leave two assistant checks between repeats, even if neither shows a hint.
const recentHints = new WeakMap<Player, string[]>();

function assistant(player: Player) {
    const recent = recentHints.get(player) ?? [];
    const hint = hints.filter(
        hint => !recent.includes(hint.name) && (player.assistantHintsUsed[hint.name] || 0) < hint.repeats
    ).find(
        hint => hint.condition(player)
    );
    recentHints.set(player, [hint?.name ?? '', ...recent.slice(0, 1)]);
    if (hint) {
        player.game.color(magenta);
        for (let line of hint.text) {
            player.game.print(`Assistant -- ${line}`);
        }
        if (!player.assistantHintsUsed[hint.name])
            player.assistantHintsUsed[hint.name] = 1;
        else
            player.assistantHintsUsed[hint.name]++;
    }
}

export { assistant }