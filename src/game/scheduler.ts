export interface ScheduledActor {
    time: number;
    speed: number;
    reactionQueue: { command: string, time: number, repeat?: number }[];
}

export class CombatScheduler {
    readonly attackTicks = 10;

    attackTimer(remaining = this.attackTicks) {
        return { command: "attack", time: Math.min(remaining, this.attackTicks), repeat: this.attackTicks };
    }

    async tick<T extends ScheduledActor>(actors: T[], hooks: {
        active(actor: T): boolean;
        paused?(actor: T): boolean;
        stopped(): boolean;
        finish(actor: T): Promise<void>;
        react(actor: T, command: string): Promise<void>;
        turn(actor: T): Promise<void>;
        after?(actor: T): Promise<void>;
        inactive?(actor: T): Promise<void>;
    }) {
        for (const actor of actors) {
            if (hooks.active(actor) && !hooks.paused?.(actor)) actor.time += actor.speed;
        }
        // A crossing due now completes before any reaction or input on this tick.
        for (const actor of actors) {
            if (hooks.stopped()) return;
            await hooks.finish(actor);
        }
        for (const actor of actors) {
            if (hooks.stopped()) return;
            if (!hooks.active(actor)) {
                await hooks.inactive?.(actor);
                continue;
            }
            for (const reaction of actor.reactionQueue) {
                reaction.time -= actor.speed;
                if (reaction.time <= 0) {
                    await hooks.react(actor, reaction.command);
                    if (reaction.repeat) reaction.time += reaction.repeat;
                    else actor.reactionQueue = actor.reactionQueue.filter(r => r !== reaction);
                    if (hooks.stopped()) return;
                }
            }
            if (actor.time >= 0 && hooks.active(actor)) await hooks.turn(actor);
            if (hooks.stopped()) return;
            await hooks.after?.(actor);
        }
    }
}
