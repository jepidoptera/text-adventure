export interface Mover<T> {
    time: number;
    roomPosition: string;
    isPlayer: boolean;
    pendingDodge?: { direction: string, attempted: Set<T> };
}

/** Rules shared by the character engine and the slot-based A3 engine. */
export class RoomMovement {
    readonly stepTicks = 10;
    readonly dodgeTicks = 15;
    readonly blockTicks = 5;

    async start<T extends Mover<T>>(mover: T, direction: string, others: T[],
        hostile: (other: T) => boolean, intercept: (other: T) => Promise<void>, paid = 0) {
        const blockers = others.filter(other => other !== mover && hostile(other) &&
            this.crosses(mover.roomPosition, direction, other.roomPosition));
        mover.time -= (blockers.length ? this.dodgeTicks : this.stepTicks) - paid;
        if (!blockers.length) return false;
        mover.pendingDodge = { direction, attempted: new Set() };
        blockers.sort((a, b) => Number(b.roomPosition === 'center') - Number(a.roomPosition === 'center'));
        for (const blocker of blockers) {
            if (!mover.pendingDodge) break;
            if (!blocker.isPlayer) await intercept(blocker);
        }
        return true;
    }

    canBlock<T extends Mover<T>>(blocker: T, mover: T) {
        const move = mover.pendingDodge;
        return !!move && !move.attempted.has(blocker) &&
            this.crosses(mover.roomPosition, move.direction, blocker.roomPosition);
    }

    async block<T extends Mover<T>>(blocker: T, mover: T, strike: (hit: () => void) => Promise<void>) {
        if (!this.canBlock(blocker, mover)) return;
        mover.pendingDodge!.attempted.add(blocker);
        await strike(() => { mover.pendingDodge = undefined; });
        blocker.time -= this.blockTicks;
    }

    finish<T extends Mover<T>>(mover: T) {
        if (mover.time < 0) return;
        const move = mover.pendingDodge;
        mover.pendingDodge = undefined;
        return move;
    }

    best<T>(candidates: T[], chance: (candidate: T) => number) {
        return candidates.reduce((best, c) => chance(c) > chance(best) ? c : best);
    }

    pursuitTicks() {
        return 5 + Math.floor(Math.random() * 6);
    }

    crosses(position: string, exit: string, blocker: string) {
        return blocker === exit || (blocker === 'center' && position !== 'center' && position !== exit);
    }

    afterAction(position: string, hostileCenter: boolean) {
        return hostileCenter ? position : 'center';
    }

    // Probability of winning the independent coordination and agility rolls.
    hitChance(accuracy: number, evasion: number, invisible = false) {
        const hit = evasion <= 0 ? 1 : accuracy <= evasion
            ? accuracy / (2 * evasion) : 1 - evasion / (2 * accuracy);
        return invisible ? hit / 4 : hit;
    }
}
