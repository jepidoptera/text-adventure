import { debug } from './debug.js';
import { Character } from './character.js';
import { GameState } from './game.js';
import { Location } from './location.js';

interface CombatAction {
    type: 'attack' | 'spell' | 'defend' | 'flee';
    actor: Character;
    target?: Character;
    weapon?: string;
    spell?: string;
    data?: any;
}

interface CombatState {
    participants: Set<Character>;
    hostilities: Map<Character, Set<Character>>; // who is hostile to whom
    activeCombats: Map<Location, Combat>;
}

class Combat {
    location: Location;
    participants: Set<Character> = new Set();
    hostilities: Map<Character, Set<Character>> = new Map();
    active: boolean = false;
    
    constructor(location: Location) {
        this.location = location;
    }

    addParticipant(character: Character): void {
        this.participants.add(character);
        if (!this.hostilities.has(character)) {
            this.hostilities.set(character, new Set());
        }
    }

    removeParticipant(character: Character): void {
        this.participants.delete(character);
        this.hostilities.delete(character);
        character.attackTarget = null;
        character.offTimer?.('attack');
        character.offTimer?.('repel');
        for (const [other, enemies] of this.hostilities) {
            enemies.delete(character);
            if (other.attackTarget === character) {
                other.attackTarget = this.findBestTarget(other);
                if (!other.attackTarget) {
                    other.offTimer?.('attack');
                    other.offTimer?.('repel');
                }
            }
        }
        if (this.active && !this.getTotalHostilities()) this.endCombat();
    }

    addHostility(attacker: Character, target: Character): void {
        if (attacker.pacifist || target.pacifist) return;
        if (attacker === target) return;
        
        this.addParticipant(attacker);
        this.addParticipant(target);
        
        if (!this.hostilities.has(attacker)) {
            this.hostilities.set(attacker, new Set());
        }
        this.hostilities.get(attacker)!.add(target);
        
        if (!this.active && this.getTotalHostilities() > 0) {
            this.startCombat();
        }
    }

    removeHostility(attacker: Character, target: Character): void {
        this.hostilities.get(attacker)?.delete(target);
        
        if (this.getTotalHostilities() === 0) {
            this.endCombat();
        }
    }

    clearHostilities(character: Character): void {
        this.hostilities.set(character, new Set());
        
        if (this.getTotalHostilities() === 0) {
            this.endCombat();
        }
    }

    getEnemies(character: Character): Character[] {
        return Array.from(this.hostilities.get(character) || [])
            .filter(enemy => enemy.location === this.location && !enemy.dead);
    }

    hasEnemies(character: Character): boolean {
        return this.getEnemies(character).length > 0;
    }

    isInCombat(character: Character): boolean {
        return this.active && this.participants.has(character) && this.hasEnemies(character);
    }

    private getTotalHostilities(): number {
        let total = 0;
        for (const enemies of this.hostilities.values()) {
            total += enemies.size;
        }
        return total;
    }

    private startCombat(): void {
        this.active = true;
        debug?.(`Combat started at ${this.location.name}`);
        
    }

    private endCombat(): void {
        this.active = false;
        debug?.(`Combat ended at ${this.location.name}`);
        
        // Clean up combat timers
        for (const participant of this.participants) {
            if (typeof participant.offTimer === 'function') {
                participant.offTimer('repel');
                participant.offTimer('attack');
            }
        }
        
        this.participants.clear();
        this.hostilities.clear();
    }

    findBestTarget(character: Character): Character | null {
        const enemies = this.getEnemies(character);
        if (enemies.length === 0) return null;
        
        // Simple targeting: closest enemy with lowest HP
        return enemies.reduce((best, current) => {
            if (!best) return current;
            if (current.hp < best.hp) return current;
            return best;
        });
    }
}

class CombatManager {
    private game: GameState;
    private combats: Map<Location, Combat> = new Map();
    
    constructor(game: GameState) {
        this.game = game;
    }

    getCombat(location: Location): Combat {
        if (!this.combats.has(location)) {
            this.combats.set(location, new Combat(location));
        }
        return this.combats.get(location)!;
    }

    initiateCombat(attacker: Character, target: Character): void {
        if (!attacker.location || attacker.location !== target.location) {
            debug?.(`Cannot initiate combat - characters not in same location`);
            return;
        }

        const combat = this.getCombat(attacker.location);
        
        // Add hostility from attacker to target
        combat.addHostility(attacker, target);
        
        // If target is not pacifist, they should fight back (mutual hostility)
        if (!target.pacifist) {
            combat.addHostility(target, attacker);
        }
        
        // Set attack targets
        attacker.attackTarget = target;
        
        debug?.(`${attacker.name} initiates combat with ${target.name}`);
    }

    addHostility(attacker: Character, target: Character): void {
        if (!attacker.location) return;
        const combat = this.getCombat(attacker.location);
        combat.addHostility(attacker, target);
    }

    removeHostility(attacker: Character, target: Character): void {
        if (!attacker.location) return;
        const combat = this.getCombat(attacker.location);
        combat.removeHostility(attacker, target);
    }

    endCombat(character: Character): void {
        if (!character.location) return;
        this.combats.get(character.location)?.removeParticipant(character);
        character.attackTarget = null;
    }

    isInCombat(character: Character): boolean {
        if (!character.location) return false;
        const combat = this.getCombat(character.location);
        return combat.isInCombat(character);
    }

    getEnemies(character: Character): Character[] {
        if (!character.location) return [];
        const combat = this.getCombat(character.location);
        return combat.getEnemies(character);
    }

    findTarget(character: Character): Character | null {
        if (!character.location) return null;
        const combat = this.getCombat(character.location);
        return combat.findBestTarget(character);
    }

    handleCharacterDeath(character: Character): void {
        if (!character.location) return;
        const combat = this.getCombat(character.location);
        combat.removeParticipant(character);
        character.attackTarget = null;
    }

    handleCharacterDeparture(character: Character, fromLocation: Location): void {
        this.combats.get(fromLocation)?.removeParticipant(character);
        character.attackTarget = null;
    }

    // Target selection for spells and attacks
    selectTarget(caster: Character, targetName?: string): Character | null {
        if (!caster.location) return null;
        
        // If specific target name provided, try to find it
        if (targetName) {
            const namedTarget = caster.location.character(targetName);
            return namedTarget && !namedTarget.dead && namedTarget !== caster ? namedTarget : null;
        }
        
        // Fall back to current attack target
        if (caster.attackTarget && 
            caster.attackTarget.location === caster.location && 
            !caster.attackTarget.dead) {
            return caster.attackTarget;
        }
        
        // Find any available enemy
        const enemies = this.getEnemies(caster);
        return enemies.length > 0 ? enemies[0] : null;
    }

    // Execute a combat action
    async executeCombatAction(action: CombatAction): Promise<void> {
        const { type, actor, target, weapon, spell } = action;
        
        switch (type) {
            case 'attack':
                if (target) {
                    await actor.attack(target, weapon, actor.base_damage);
                }
                break;
                
            case 'spell':
                if (spell && target) {
                    // Ensure actor has an attack target for spell requirements
                    if (!actor.attackTarget) {
                        actor.attackTarget = target;
                    }
                    
                    // Cast the spell
                    const spells = (actor as any).game?.spells || {};
                    if (spells[spell]) {
                        await spells[spell].call(actor, target);
                    }
                }
                break;
                
            case 'defend':
                // Implement defensive actions
                break;
                
            case 'flee':
                this.endCombat(actor);
                break;
        }
    }
}

export { CombatManager, Combat, CombatAction, CombatState };