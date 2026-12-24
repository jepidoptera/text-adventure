import type { Character } from '../../game/character.js';

export function isPet(actor: Character) {
    return typeof actor.leader !== 'string' && actor.leader?.isPlayer;
}

export function combatName(actor: Character): string {
    if (actor.isPlayer) return 'you';
    return isPet(actor) ? actor.name : actor.fight_description || actor.name;
}
