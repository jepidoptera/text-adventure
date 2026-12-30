import { debug } from './debug.js';
import type { WebSocket } from 'ws';
import { Landmark, Location } from './location.js';
import { Item, ItemParams, Container } from './item.js'
import { Character, Buff } from './character.js'
import { randomChoice, parseColoredText, generateSessionID } from './utils.js'
import { colorDict } from './colors.js';
import { CombatManager } from './combat.js';
import { CombatScheduler } from './scheduler.js';
import { RoomMovement } from './movement.js';

abstract class GameState {
    readonly scheduler = new CombatScheduler();
    readonly movement = new RoomMovement();
    private outputCache: any[] = [];
    private wss?: WebSocket;
    flags: { [key: string]: any } = {};
    private _locations: Map<string | number, Location> = new Map();
    private assignedIds = new Set<string>();
    private reservedIds = new Set<string>();
    private nextNpcId = new Map<string, number>();

    private allocateNpcId(key: string, saved?: string) {
        let id = saved;
        if (id?.startsWith(key + '_')) {
            const suffix = Number(id.slice(key.length + 1));
            if (Number.isSafeInteger(suffix) && suffix >= (this.nextNpcId.get(key) ?? 0)) {
                this.nextNpcId.set(key, suffix + 1);
            }
        }
        if (!id || this.assignedIds.has(id)) {
            let next = this.nextNpcId.get(key) ?? 0;
            do { id = `${key}_${next++}`; }
            while (this.assignedIds.has(id) || this.reservedIds.has(id));
            this.nextNpcId.set(key, next);
        }
        this.assignedIds.add(id);
        return id;
    }
    private batchCommands: { [key: string]: string | number | undefined }[] = [];
    on_input: ((input: string) => void) | null = null;
    _save: (saveName: string, gameState: object) => Promise<void>;
    _load: (saveName: string) => Promise<object | null>;
    itemTemplates: { [key: string]: (game: GameState) => Item } = {};
    locationTemplates: { [key: string]: (game: GameState, args: any) => Location } = {};
    buffTemplates: { [key: string]: ({ character, power, duration }: { character: Character, power: number, duration: number }) => Buff } = {};
    landmarkTemplates: { [key: string]: (game: GameState, args: any) => Landmark } = {};
    abstract readonly characterTemplates: Record<string, (game: GameState, savedName?: string) => Character>;
    player!: Character;
    playerData: any = {};
    private currentSessionID: string | null = null;
    saveName: string = '';
    combatManager: CombatManager;

    constructor(
        wss: WebSocket,
        save: (saveName: string, gameState: object) => Promise<void>,
        load: (saveName: string) => Promise<object | null>
    ) {
        this.wss = wss;
        this._save = save;
        this._load = async (saveName: string) => {
            this.saveName = saveName;
            return await load(saveName);
        }
        this.combatManager = new CombatManager(this);
        // (global as any).print = this.quote.bind(this);
        // (global as any).input = this.query.bind(this);
        // (global as any).getKey = this.getKey.bind(this);
        // (global as any).pause = this.pause.bind(this);
        // (global as any).color = this.color.bind(this);
        // (global as any).locate = this.locate.bind(this);
        // (global as any).optionBox = this.optionBox.bind(this);
        // (global as any).clear = this.clear.bind(this);
    }

    send(output: Object) {
        // Replay only flushed output. Queued text is still in batchCommands.
        if (Array.isArray(output)) {
            for (const command of output) this.cacheCommand(command);
        }
        if (this.wss && (this.wss.readyState === undefined || this.wss.readyState === this.wss.OPEN)) {
            this.wss.send(JSON.stringify(output));
        }
    }

    print(text?: string, extend?: any) {
        const textLines = parseColoredText(text || '');
        if (textLines.length == 0) {
            this.batchCommands.push({ command: 'print', text: text, extend });
        } else {
            for (let i = 0; i < textLines.length; i++) {
                const [color, text] = textLines[i];
                const [fg, bg] = color.split(',');
                if (fg || bg) {
                    let command = { command: 'color', fg: colorDict[fg as keyof typeof colorDict], bg: colorDict[bg as keyof typeof colorDict] }
                    this.batchCommands.push(command);
                }
                let command = { command: 'print', text: text, extend: i == textLines.length - 1 ? extend : 1 }
                this.batchCommands.push(command);
            }
        }
    }

    clear() {
        this.batchCommands.push({ command: 'clear' });
    }

    locate(x: number, y?: number) {
        this.batchCommands.push({ command: 'locate', x, y });
    }

    color(fg: string, bg?: string) {
        this.batchCommands.push({ command: 'color', fg, bg });
    }

    flushOutput() {
        if (!this.batchCommands.length) return;
        this.send(this.batchCommands);
        this.batchCommands = [];
    }

    optionBox({
        title,
        options,
        colors,
        default_option
    }: {
        title: string,
        options: string[],
        colors?: { box: { fg: string, bg: string }, text: { fg: string, bg: string }, background: string },
        default_option?: number
    }) {
        debug?.(options);
        this.currentSessionID = generateSessionID()
        this.flushOutput();
        const command = { command: 'optionBox', title, options, colors, default_option, sessionID: this.currentSessionID }
        this.send([command]);
        return new Promise<number>((resolve) => {
            this.on_input = (response: string) => {
                debug?.(response);
                this.endPrompt();
                resolve(parseInt(response));
            };
        });
    }

    async cancellableInput(prompt: string): Promise<string | null> {
        const result = await this.input(prompt, true);
        return result === '\x1b' ? null : result;
    }

    input(prompt: string = '', cancellable = false): Promise<string> {
        this.flushOutput();
        this.currentSessionID = generateSessionID();
        this.send([{ command: 'input', prompt, cancellable, sessionID: this.currentSessionID }]);
        return new Promise<string>((resolve) => {
            this.on_input = (input: string) => {
                this.endPrompt();
                if (!cancellable || input !== '\x1b') {
                    this.cacheCommand({ command: 'print', text: prompt + input, extend: false });
                }
                resolve(input);
            }
        });
    }

    getKey(options?: string[], prompt?: string): Promise<string> {
        if (options) {
            options = options.map(option => option.slice(0, 1).toLowerCase());
        }
        this.flushOutput();
        this.currentSessionID = generateSessionID();
        const command = { command: 'getKey', options, prompt, sessionID: this.currentSessionID }
        this.send([command]);
        debug?.('waiting for key');
        return new Promise<string>((resolve) => {
            this.on_input = (input: string) => {
                debug?.('got key', input);
                if (!options || options.includes(input.toLowerCase())) {
                    this.endPrompt();
                    resolve(input);
                }
                else {
                    this.send([command]);
                }
            };
        });
    }

    pause(seconds: number) {
        this.flushOutput();
        return new Promise(resolve => setTimeout(resolve, seconds * 1000));
    }

    private prompt?: any;
    private replayColors = { fg: '', bg: '' };

    private endPrompt() {
        this.on_input = null;
        this.prompt = undefined;
    }

    private cacheCommand(command: any) {
        if (command.sessionID) {
            this.prompt = command;
            return;
        }
        this.outputCache.push(command);
        // Keep a bounded terminal history, preserving colors across the cut.
        if (this.outputCache.length > 512) {
            for (const old of this.outputCache.splice(0, 128)) {
                if (old.command === 'color') {
                    this.replayColors.fg = old.fg || this.replayColors.fg;
                    this.replayColors.bg = old.bg || this.replayColors.bg;
                }
            }
        }
    }

    getCachedOutput() {
        return [
            { command: 'color', ...this.replayColors },
            { command: 'clear' },
            ...this.outputCache,
            ...(this.prompt ? [this.prompt] : [])
        ];
    }

    disconnect(socket: WebSocket) {
        if (this.wss === socket) this.wss = undefined;
    }

    reconnect(wss: WebSocket) {
        this.wss = wss;
        wss.send(JSON.stringify(this.getCachedOutput()));
    }

    shutdown() {
        // clear intervals or whatever
        return;
    }

    async process_input(input: string = '') {
        if (this.on_input) {
            this.on_input(input);
        }
    }

    // ^^ webinterface stuff ^^ //
    // vv   gamestate stuff  vv //


    async start() {
        // sample game setup
        // this.quote('Welcome to the game!');
        // this.quote('press any key');
        // await this.getKey();
        // this.clear();
        // const opt = await this.optionBox({
        //     title: 'Adventure 2 Setup',
        //     options: ['Start New', 'Load Game', 'Exit']
        // })
        // this.quote('You chose ' + opt);
        // if (opt === 0) {
        //     this.quote('Starting new game');
        // } else if (opt === 1) {
        //     this.quote('Loading game');
        //     // todo: load game
        // } else {
        //     this.quote('Exiting game');
        //     return;
        // }
        // const classOptions = ['Warrior', 'Mage', 'Rogue']
        // const className = classOptions[await this.optionBox({
        //     title: "choose your class:",
        //     options: classOptions
        // })];
        // let player = new Character({ name: "you", game: this });
        // switch (className) {
        //     case 'Warrior':
        //         player.base_stats.strength = 10;
        //         player.base_stats.max_hp = 50;
        //         player.base_stats.max_sp = 40;
        //         player.base_stats.max_mp = 5;
        //         player.abilities = { 'berserk': 5 }
        //         break;
        //     case 'Mage':
        //         player.base_stats.strength = 5;
        //         player.base_stats.max_hp = 30;
        //         player.base_stats.max_sp = 20;
        //         player.base_stats.max_mp = 50;
        //         player.base_stats.magic_level = 10;
        //         player.abilities = { 'bolt': 5 }
        //         break;
        //     case 'Rogue':
        //         player.base_stats.strength = 8;
        //         player.base_stats.max_hp = 40;
        //         player.base_stats.max_sp = 40;
        //         player.base_stats.max_mp = 10;
        //         player.abilities = { 'sneak': 5 }
        //         break;
        // }
        // player.addAction('', async () => { });
        // player.addAction('n', async function () { await player.go('north') });
        // player.addAction('s', async function () { await player.go('south') });
        // player.addAction('e', async function () { await player.go('east') });
        // player.addAction('w', async function () { await player.go('west') });
        // player.addAction('get', (itemName) => player.getItem(itemName || ''));
        // player.addAction('drop', (itemName) => player.dropItem(itemName || ''));
        // player.location = this.locations.values().next().value || null;
        // let command = ''
        // while (command != 'exit') {
        //     let player_input = await this.query('What do you want to do?');
        //     let [command, ...args] = player_input.split(' ');
        //     if (player.actions.has(command)) {
        //         player.useAction(command, args.join(' '));
        //     } else {
        //         for (let item of player.items) {
        //             if (item.name === command) {
        //                 item.getAction(command)?.(args.join(' '));
        //             }
        //         }
        //         this.quote('I don\'t understand that command');
        //     }
        // }
    }

    async loadScenario(
        scenario: {
            nextNpcId?: Record<string, number>,
            locations: {
                [key: string | number]: {
                    name: string,
                    description?: string,
                    adjacent: { [key: string]: string | number },
                    x?: number,
                    y?: number,
                    size?: number,
                    landmarks?: {
                        name: string,
                        description?: string,
                        text?: string | string[],
                        items?: { key?: string, name?: string, quantity?: number }[]
                    }[],
                    items?: {
                        key?: string,
                        name?: string,
                        quantity?: number
                    }[],
                    characters?: {
                        unique_id?: string,
                        pets?: { unique_id?: string }[],
                        key?: string,
                        name?: string,
                        respawn?: boolean,
                        respawnLocation?: string | number,
                        respawnCountdown?: number,
                        attackPlayer?: boolean,
                        chase?: boolean,
                        following?: string,
                        actionQueue?: string[],
                        timeCounter?: number,
                        buffs?: { name: string, power: number, duration: number }[],
                        items?: { key?: string, name?: string, quantity: number }[],
                        enemies?: string[],
                        isPlayer?: boolean
                    }[]
                }
            },
            flags: { [key: string]: any }
        }
    ) {
        debug?.('loading scenario');
        this.locations.clear();
        this.assignedIds.clear();
        this.reservedIds.clear();
        this.nextNpcId = new Map(Object.entries(scenario.nextNpcId ?? {}));
        // Reserve later saves before repairing an earlier duplicate.
        for (const room of Object.values(scenario.locations)) {
            for (const npc of room.characters ?? []) {
                if (npc.unique_id) this.reservedIds.add(npc.unique_id);
                for (const pet of npc.pets ?? []) {
                    if (pet.unique_id) this.reservedIds.add(pet.unique_id);
                }
            }
        }
        this.combatManager = new CombatManager(this);
        for (let [key, location] of Object.entries(scenario.locations)) {
            this._locations.set(key.toString(), new Location({
                game: this,
                name: location.name,
                key: key.toString(),
                description: location.description || '',
                x: location.x,
                y: location.y,
                size: location.size
            }));
        }
        for (let [key, location] of this.locations.entries()) {
            debug?.(`loading location ${key}`);
            const temp = scenario.locations[key];
            for (let [direction, adjacent] of Object.entries(temp.adjacent || {})) {
                const neighbor = this.find_location(adjacent.toString());
                if (neighbor) location.adjacent.set(direction, neighbor);
                else (debug?.(`could not find location ${adjacent} ${direction} of ${location.name}`));
            }
            for (let character of temp.characters || []) {
                if (!character.isPlayer) {
                    // console.log(character);
                    if (character.name && !character.key) {
                        character.key = character.name;
                        character.name = undefined;
                    }
                    const newCharacter = this.addCharacter({
                        location: location,
                        key: character.key!,
                        ...character
                    });
                    if (newCharacter && character.enemies) {
                        newCharacter.enemies = character.enemies;
                        debug?.(`${newCharacter.key} has enemies ${newCharacter.enemies}`);
                    }
                } else {
                    debug?.(`found player at ${location.name}`);
                    this.playerData = { location: location, ...character };
                    debug?.(this.playerData);
                }
            }
            for (let landmark of temp.landmarks || []) {
                const newLandmark = this.addLandmark(landmark.name, location, Array.isArray(landmark.text) ? landmark.text?.join('\n') : landmark.text);
                if (newLandmark) {
                    for (let item of landmark.items || []) {
                        this.addItem({ name: item.key || item.name || '', quantity: item.quantity ?? 1, container: newLandmark.contents });
                    }
                }
            }
            for (let item of temp.items || []) {
                this.addItem({ name: item.key || item.name || '', quantity: item.quantity ?? 1, container: location });
            }
        }
        for (const flag of Object.keys(scenario.flags)) {
            this.flags[flag] = scenario.flags[flag];
        };
    }

    find_character(name: string) {
        name = name.toLowerCase();
        const roster = this.characters;
        const character = roster.find(c => c.unique_id.toLowerCase() === name)
            ?? roster.find(c => c.key.toLowerCase() === name || c.name.toLowerCase() === name) ?? null;
        if (!character) {
            debug?.(`could not find character ${name}`);
        }
        return character;
    }

    find_all_characters(key: string | string[]) {
        if (typeof key === 'string') {
            key = [key];
        }
        const chars = [] as Character[];
        for (let name of key) {
            name = name.toLowerCase();
            chars.push(...this.characters.filter(character => character.key.toLowerCase() == name || character.name.toLowerCase() == name || character.unique_id.toLowerCase() == name));
        }
        return chars;
    }

    addCharacter<K extends keyof this['characterTemplates']>(
        {
            key,
            name,
            unique_id,
            location,
            respawns,
            respawnLocation = null,
            respawnCountdown = 0,
            attackPlayer,
            chase,
            following = '',
            leader = '',
            actionQueue = [],
            timeCounter = 0,
            persist,
            items,
            buffs,
            flags,
            alignment,
            hostile
        }: {
            key: K,
            name?: string,
            unique_id?: string,
            location: string | number | Location,
            respawns?: boolean,
            respawnLocation?: string | number | null,
            respawnCountdown?: number,
            attackPlayer?: boolean,
            chase?: boolean,
            following?: string,
            leader?: string,
            actionQueue?: string[],
            timeCounter?: number,
            persist?: boolean,
            buffs?: { name: string, power: number, duration: number }[],
            items?: { name?: string, key?: string, quantity: number | 'unlimited' | null }[],
            flags?: { [key: string]: any },
            alignment?: string,
            hostile?: boolean
        }
    ) {

        if (!Object.keys(this.characterTemplates).includes(key.toString())) {
            console.warn('invalid character name', key);
            return;
        }
        // Character.save omits the name when it matches the template key.
        const savedName = name ?? (unique_id ? key.toString() : undefined);
        const newCharacter = this.characterTemplates[key as keyof typeof this.characterTemplates](this, savedName);
        const passedAttributes: { [key: string]: any } = {};
        if (respawnLocation) { passedAttributes['respawnLocation'] = respawnLocation }
        if (respawnCountdown) { passedAttributes['respawnCountdown'] = respawnCountdown }
        if (attackPlayer) { passedAttributes['attackPlayer'] = attackPlayer }
        if (chase) { passedAttributes['chase'] = chase }
        if (following) { passedAttributes['following'] = following }
        if (actionQueue) { passedAttributes['actionQueue'] = actionQueue }
        if (timeCounter) { passedAttributes['timeCounter'] = timeCounter }
        if (persist) { passedAttributes['persist'] = persist }
        if (leader) { passedAttributes['leader'] = leader }
        if (alignment) { passedAttributes['alignment'] = alignment }
        if (hostile) { passedAttributes['hostile'] = hostile }
        if (name) { passedAttributes['name'] = name }
        passedAttributes['unique_id'] = this.allocateNpcId(key.toString(), unique_id);
        Object.assign(newCharacter, passedAttributes);
        if (respawns !== undefined) newCharacter.respawns = respawns;
        newCharacter.key = key.toString();
        const newLocation = location instanceof Location ? location : this.find_location(location?.toString());
        newLocation?.addCharacter(newCharacter);
        newCharacter.location = newLocation;
        if (items) {
            // Legacy JSON saves contain null, or 1 after a second save/load.
            // Restore only goods this character actually stocks without limit.
            const unlimited = newCharacter.items.filter(item => item.quantity === Infinity);
            newCharacter.clearInventory();
            for (let item of items) {
                const name = item.key || item.name || '';
                const legacy = (item.quantity === null || item.quantity === 1) &&
                    unlimited.some(stock => stock.key === name || stock.name === name);
                const quantity = legacy || item.quantity === 'unlimited' ? Infinity : item.quantity ?? 1;
                this.addItem({ name, quantity, container: newCharacter.inventory });
            }
        }
        if (buffs) {
            for (let buff of buffs) {
                newCharacter.addBuff(this.buffTemplates[buff.name]?.({ character: newCharacter, power: buff.power, duration: buff.duration }));
            }
        }
        if (flags) {
            newCharacter.flags = flags
        }
        if (newCharacter?.respawns && newLocation && !respawnLocation) {
            newCharacter.respawnLocation = newLocation.key
        }
        debug?.(`Created ${newCharacter.key} with name ${newCharacter.name} at ${newLocation?.name}`)
        return newCharacter;
    }

    async removeCharacter(character: string | number | Character | null) {
        if (typeof character === 'number') {
            character = character.toString();
        }
        if (typeof character === 'string') {
            character = this.find_character(character) || null;
        }
        if (!character) {
            console.warn('character not found');
            return;
        }
        character.location?.removeCharacter(character);
    }

    private get locations() {
        return this._locations;
    }

    find_location(name: string | number) {
        if (!name) return null;
        name = name.toString().toLowerCase();
        const location = Array.from(this.locations.values()).find(location => location.name.toLowerCase() === name || location.key == name) || null;
        if (!location) {
            debug?.(`could not find location ${name}`);
        }
        return location;
    }

    find_all_locations(name: string | number | string[] | number[]) {
        if (typeof name === 'number') {
            name = [name.toString()];
        } else if (typeof name === 'string') {
            name = [name];
        }
        const locs = [] as Location[];
        for (name of name) {
            name = name.toString().toLowerCase();
            locs.push(...Array.from(this.locations.values()).filter(location => location.name.toLowerCase() === name || location.key == name));
        }
        return locs;
    }

    get characters() {
        return Array.from(this.locations.values()).flatMap(location => [...location.characters]);
    }

    addLocation<K extends keyof this['locationTemplates']>(
        {
            name,
            x,
            y,
        }: {
            name: K, x: number, y: number
        }
    ) {
        if (!Object.keys(this.locationTemplates).includes(name.toString())) {
            console.warn('invalid location name', name);
            return;
        }
        const newLocation = this.locationTemplates[name as keyof typeof this.locationTemplates](this, { x, y });
        newLocation.game = this;
        newLocation.key = name.toString();
        let i = 0;
        while (this.locations.has(newLocation.key + ` ${i}`)) { i++ }
        newLocation.key += ` ${i}`;
        this.locations.set(newLocation.key, newLocation);
        return newLocation;
    }

    addLandmark<K extends keyof this['landmarkTemplates']>(name: string, location: Location, args?: any) {
        if (!name || !Object.keys(this.landmarkTemplates).includes(name.toString())) {
            console.warn('invalid landmark name', name);
            return;
        }
        const newLandmark = this.landmarkTemplates[name as keyof typeof this.landmarkTemplates](this, args);
        newLandmark.key = name.toString();
        location.addLandmark(newLandmark);
        return newLandmark;
    }

    async removeLocation(location: string | number | Location | null) {
        if (typeof location === 'number') {
            location = location.toString();
        }
        if (typeof location === 'string') {
            location = this.find_location(location);
        }
        if (!location) {
            console.warn('location not found');
            return;
        }
        this.locations.delete(location.key);
    }

    addItem<K extends keyof typeof this['itemTemplates']>(
        {
            name,
            quantity = 1,
            container,
        }: {
            name: K,
            quantity?: number,
            container?: Container
        }
    ) {
        if (!(quantity > 0)) return;
        if (!Object.keys(this.itemTemplates).includes(name.toString())) {
            console.warn('invalid item name', name);
            return;
        }
        const newItem = this.itemTemplates[name as keyof typeof this.itemTemplates](this);
        newItem.quantity = quantity;
        newItem.key = name.toString();
        if (container) container.add(newItem);
        return newItem;
    }

    async spawnArea(
        areaName: keyof typeof this.locationTemplates,
        areaSize: number,
        connectedness: number = 0.5,
        portality: number = 0) {

        // spawn the void!
        const origin = this.addLocation({ name: areaName, x: 0, y: 0 })
        if (!origin) return [];
        const grid = new Map([[`0,0`, origin]])

        const adjacents = {
            'north': [0, -1],
            'east': [1, 0],
            'west': [-1, 0],
            'south': [0, 1],
            'northeast': [1, -1],
            'northwest': [-1, -1],
            'southeast': [1, 1],
            'southwest': [-1, 1]
        }
        const oppositeDirection: {} = {
            'north': 'south',
            'east': 'west',
            'west': 'east',
            'south': 'north',
            'northeast': 'southwest',
            'northwest': 'southeast',
            'southeast': 'northwest',
            'southwest': 'northeast'
        } as const
        type Direction = keyof typeof oppositeDirection;
        const alterjacents = {
            'east': [1, 0],
            'north': [0, -1],
            'south': [0, 1],
            'west': [-1, 0],
            'northwest': [-1, -1],
            'northeast': [1, -1],
            'southwest': [-1, 1],
            'southeast': [1, 1],
        }

        function vacancies(location: Location): [number, number][] {
            return Object.entries(adjacents).reduce((acc, [key, direction]) => {
                if (location.adjacent.get(key) === undefined && !grid.has(`${direction[0] + location.x},${direction[1] + location.y}`)) {
                    acc.push([direction[0] + location.x, direction[1] + location.y])
                }
                return acc
            }, [] as [number, number][])
        }

        // grid locations which are adjacent to the existing grid but aren't used yet
        let borderLands = vacancies(origin)

        for (let i = 0; i < areaSize; i++) {
            // console.log(`round ${i}:\n`, borderLands)
            const coors = randomChoice(borderLands)
            // console.log(`chose ${coors}`)
            const newLocation = this.addLocation({ name: areaName, x: coors[0], y: coors[1] })!
            grid.set(`${coors[0]},${coors[1]}`, newLocation)
            // draw connections to existing locations
            let connects = 0;
            for (const [direction, [dx, dy]] of Object.entries(randomChoice([adjacents, alterjacents]))) {
                if (Math.random() * connects > connectedness) continue;
                const neighbor = grid.get(`${coors[0] + dx},${coors[1] + dy}`)
                if (neighbor) {
                    newLocation.adjacent.set(direction, neighbor)
                    neighbor.adjacent.set(Object.keys(adjacents).find(key => {
                        const [x, y] = adjacents[key as keyof typeof adjacents]
                        return x === -dx && y === -dy
                    })!, newLocation)
                    connects++;
                }
            }
            // reset the borders
            borderLands = borderLands.filter(([x, y]) => x !== coors[0] || y !== coors[1])
            borderLands.push(...vacancies(newLocation))
        }
        // console.log(Array.from(grid.entries()).reduce((acc, [key, value]) => {
        //     const [x, y] = key.split(',').map(Number)
        //     acc += `${x},${y}:${value.key}\n${Array.from(value.adjacent.entries()).reduce((acc, [key, value]) => {
        //         acc += `  ${key} -> ${value.x},${value.y}\n`
        //         return acc
        //     }, '')
        //         }\n`
        //     return acc
        // }, ''))

        // hook up some portals
        const portalOptions = Array.from(grid.values()).sort((a, b) => a.adjacent.size - b.adjacent.size)
        const portalLocations = []
        for (let i = 0; i < portality; i++) {
            const loc1 = portalOptions.shift()!
            const loc2 = portalOptions.shift()!
            const portalDirection = randomChoice(Object.keys(adjacents).filter(direction =>
                !loc1.adjacent.has(direction) && !loc2.adjacent.has(oppositeDirection[direction as Direction])
            )) as Direction
            if (!portalDirection) continue;
            loc1.adjacent.set(portalDirection, loc2)
            loc2.adjacent.set(oppositeDirection[portalDirection], loc1)
            portalLocations.push(`${loc1.key.split(' ')[1]}-${loc2.key.split(' ')[1]}`)
        }
        debug?.(`portal locations: ${portalLocations.join(', ')}`)

        return Array.from(grid.values())
    }

    async save(): Promise<void> {

        const gameStateObj: any = {
            nextNpcId: Object.fromEntries(this.nextNpcId),
            locations: {},
            flags: this.flags
        };

        this.locations.forEach((location, key) => {
            gameStateObj.locations[key] = location.save();
        });

        await this._save(this.saveName, gameStateObj);
    }
}

function withGameState<This, Args extends any[], Return>(
    target: (this: This, ...args: Args) => Return,
    context: ClassMethodDecoratorContext<This, (this: This, ...args: Args) => Return>
) {
    return function (this: This, ...args: Args): Return {
        const gameState = (this as any).game

        if (!gameState) {
            throw new Error('No GameState found for object');
        }

        gameState.enterContext();
        try {
            return target.apply(this, args);
        } finally {
            gameState.exitContext();
        }
    }
}
export { GameState, withGameState };
