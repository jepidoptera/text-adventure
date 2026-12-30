export interface NpcFlags {
    angry?: boolean;
    reformed?: boolean;
    pacified?: boolean;
    stationary?: boolean;
    sitting?: boolean;
    waiting?: boolean;
    chase?: boolean;
    retreating?: boolean;
    roomPosition?: string;
}

// Version 1 combined AI instructions and quest state in a single per-slot string.
// Only restore mutable state. The factories now supply the actions themselves.
export function importNpcFlags(legacy: string[]): Record<number, NpcFlags> {
    const result: Record<number, NpcFlags> = {};
    legacy.forEach((value, slot) => {
        if (typeof value !== "string") return;
        const flags: NpcFlags = {};
        if (value.includes("angry")) flags.angry = true;
        if (value.includes("reformed")) flags.reformed = true;
        if (value.includes("chase")) flags.chase = true;
        if (value.includes("retreating")) flags.retreating = true;
        if (value.includes("sitting")) flags.sitting = true;
        if (value.includes("wait")) flags.waiting = true;
        if (slot === 24 && !value.includes("areaw")) flags.stationary = true;
        if (slot === 35 && !value.includes("wander")) flags.stationary = true;
        if (value === "angry") flags.stationary = true;
        if (Object.keys(flags).length) result[slot] = flags;
    });
    return result;
}

export function initialState() {
    return {
        playerPosition: "center",
        entrances: {} as Record<number, {room: number, position: string}>,
        b_n: Array.from({ length: 301 }, () => ""),
        b: Array.from({ length: 301 }, () => 0),
        npcFlags: {} as Record<number, NpcFlags>,
        b_t: Array.from({ length: 301 }, () => 0),
        sb_hp: 0,
        sb_mhp: 0,
        sb_attack: 0,
        sb_ag: 0,
        sb_co: 0,
        sb_spell: "",
        sb_maglev: 0,
        sb_n: "",
        sb_gend: "",
        sb_gend2: "",
        sb_gend3: "",
        sb_exp: 0,
        sb_wntype: "",
        sb_min: 0,
        sb_max: 0,
        sb_wn: "",
        sb_bc: 0,
        sb_dam: 0,
        sb_pdam: 0,
        sb_mdam: 0,
        sb_acpd: 0,
        sb_ac: 0,
        sb_acmd: 0,
        ohoh: 0,
        obj: Array.from({ length: 301 }, () => ({ name: "", place: 0, eat: 0, size: 0, quantity: 0, desc: "" })),
        io: Array.from({ length: 101 }, () => ""),
        hp: 0,
        mhp: 0,
        sp: 0,
        msp: 0,
        mp: 0,
        mmp: 0,
        acmd: 0,
        acpd: 0,
        ac: 0,
        acn: "none",
        invisible: 0,
        maglev: 0,
        agility: 0,
        coor: 0,
        attack: 0,
        offhand: 0,
        healed: 0,
        name: "",
        class: "",
        hungry: 0,
        w2n: "",
        wn: "",
        slumber: 0,
        psn: 0,
        xp: 0,
        gp: 0,
        wd: 0,
        wpd: 0,
        w2d: 0,
        w2pd: 0,
        wmd: 0,
        w2md: 0,
        wntype: "",
        wntype2: "",
        bn: "",
        arrows: 0,
        bd: 0,
        bpd: 0,
        bmd: 0,
        archery: 0,
        owow: 0,
        bowready: 0,
        allinv: 0,
        maxpets: 0,
        blind: 0,
        ass: 0,
        soulless: 0,
        bonusb: 0,
        magbonus: 0,
        trancebonus: 0,
        flags: Array.from({ length: 100 }, () => 0),
        hilev: 0,
        higain: 0,
        deplev: 0,
        depgain: 0,
        currentmap: "",
        r: 0,
        lastroom: 0,
        newbie: 0,
        bolt: 0,
        fire: 0,
        blades: 0,
        flex: 0,
        bloodlust: 0,
        transport: 0,
        vanish: 0,
        conjure: 0,
        trance: 0,
        powermaxout: 0,
        pet: Array.from({ length: 5 }, () => ({
            pettype: "",
            name: "",
            hp: 0,
            mhp: 0,
            ac: 0,
            damage: 0,
            pdamage: 0,
            ag: 0,
            att: "",
            flag: 0,
            xp: 0,
            level: 0,
        })),
        playerconditions: Array.from({ length: 100 }, () => ({ name: "", desc: "", age: 0, maxage: 0 })),
        quest: 0,
        govdead: 0,
        govcount: 0,
        desertquest: 0,
        healtime: 0,
        badtime: 0,
        objtime: 0,
        daytime: 0,
        n: "",
        v: "",
        no: Array.from({ length: 1001 }, () => 0),
        so: Array.from({ length: 1001 }, () => 0),
        ea: Array.from({ length: 1001 }, () => 0),
        we: Array.from({ length: 1001 }, () => 0),
        i: Array.from({ length: 1001 }, () => 0),
        desc: Array.from({ length: 1001 }, () => ""),
        mapx: Array.from({ length: 1001 }, () => 0),
        mapy: Array.from({ length: 1001 }, () => 0),
        ospawn: Array.from({ length: 301 }, () => ({ obj: "", r: "", spawntime: 0, spawnrate: 0 })),
        totalinv: 0,
        pettd: 0,
        verid: "Version 4.5",
    };
}
