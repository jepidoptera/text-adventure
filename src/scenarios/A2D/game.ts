import { debug } from '../../game/debug.js';
import { GameState } from "../../game/game.js"
import { Landmark, Location, findPath } from "../../game/location.js"
import { Buff, Character } from "../../game/character.js"
import { Container, Item, ItemParams } from "../../game/item.js"
import { items } from "./items.js"
import { landmarks } from "./landmarks.js"
import { locationTemplates, scenario, scarecrowGarden } from "./map.js"
import { Player } from "./player.js"
import { characters, clearEmissaryRoute, sellPet } from "./characters.js"
import { BuffNames, getBuff, buffs } from "./buffs.js"
import { black, blue, green, cyan, red, magenta, orange, darkwhite, gray, brightblue, brightgreen, brightcyan, brightred, brightmagenta, yellow, white, qbColors, colorDict } from "../../game/colors.js"


class A2D extends GameState {
    respawnInterval!: ReturnType<typeof setInterval>;
    declare player: Player;
    itemTemplates = items;
    locationTemplates = locationTemplates;
    characterTemplates = characters;
    buffTemplates = buffs;
    landmarkTemplates = landmarks;
    flags: {
        cleric: boolean,
        ieadon: boolean,
        colonel_arach: boolean,
        crevasse: boolean,
        biadon: boolean,
        ziatos: boolean,
        turlin: boolean,
        henge: boolean,
        cradel: boolean,
        orc_mission: boolean,
        orc_mission_complete?: boolean,
        orc_battle: boolean,
        orc_losses?: number,
        ierdale_victory?: boolean,
        ierdale_mission: string,
        sift: boolean,
        soldier_dialogue: string[]
    } = {
            cleric: false,
            ieadon: false,
            colonel_arach: false,
            crevasse: false,
            biadon: false,
            ziatos: false,
            turlin: false,
            henge: false,
            cradel: false,
            orc_mission: false,
            orc_battle: false,
            ierdale_mission: '',
            sift: false,
            soldier_dialogue: []
        }

    intro() {
        // test out the color parser first thing
        this.color(orange, darkwhite);
        this.clear();
        let introStr = "\n\n                         Redstaff Software Presents... \n\n"
        for (let color of Object.keys(colorDict)) {
            if (color === 'darkwhite') {
                introStr += `                        <darkwhite, gray>A  D  V  E  N  T  U  R  E   I I<,darkwhite>\n`
            } else {
                introStr += `                        <${color}>A  D  V  E  N  T  U  R  E   I I\n`
            }
        }
        introStr += `\n                                     <black>DELUX\n`
        introStr += `                               <gray>>Special Edition<`
        this.print(introStr)
    }

    override async loadScenario(data: Parameters<GameState['loadScenario']>[0]) {
        const garden = data.locations[17];
        if (garden?.name === 'Vegtable Garden' && !data.locations[402]) {
            // Preserve the player's items and NPCs in pre-expansion saves.
            data = { ...data, locations: {
                ...data.locations, ...scarecrowGarden,
                17: { ...garden, adjacent: { ...garden.adjacent, north: 402 } }
            } };
        }
        // The original hidden garden had a two-room loop that masked the portal.
        const opening = data.locations[407];
        const land = data.locations[408];
        if (land?.name === 'Scarecrow Land' && String(opening?.adjacent.north) === '406') {
            data = { ...data, locations: {
                ...data.locations,
                407: { ...opening, adjacent: { ...opening.adjacent, north: 16 } },
                408: { ...land, adjacent: { ...land.adjacent, east: 17 } }
            } };
        }
        await super.loadScenario(data);
        // Keep the posted classes available even when the trainer has moved.
        for (const room of this.find_all_locations([
            "Ieadon's House", "Hideout of Mythin the Forester", "Eldin's Mountain Cottage",
            "Eldfarl's Office", "Clerical Training Facilities"
        ])) {
            const readSign = room.actions.get('read sign');
            if (readSign) room.actions.set('list', readSign);
        }
        // Prokon's shop has a sign but no shopkeeper, including in existing saves.
        this.find_location("Prokon's Pet Store")?.addAction('sell', sellPet);
    }

    async start(): Promise<void> {
        this.intro();
        await this.getKey();
        let selection = 1;
        while (true) {
            this.clear();
            selection = await this.optionBox({
                title: 'Adventure 2 Setup',
                options: ['Start New', 'Load Game', 'Exit'],
                default_option: selection
            });
            this.clear();
            if (selection === 0) {
                const name = await this.cancellableInput('\n\nType a name for yourself:');
                if (name === null) continue;
                await this.loadScenario(scenario);
                this.player = await this.newPlayer(name);
                this.player.location?.addCharacter(this.player);
            } else if (selection === 1) {
                this.player = new Player('', '', this);
                let loaded: boolean | null = false;
                while (loaded === false) loaded = await this.player.loadGame();
                if (loaded === null) continue;
            } else {
                return this.start();
            }
            break;
        }
        this.saveName = this.player.name;
        this.player.game = this;
        clearInterval(this.respawnInterval);
        this.respawnInterval = setInterval(async () => {
            for (let character of this.characters) {
                if (character.respawnCountdown > 0) {
                    character.respawnCountdown -= 5;
                    if (character.respawnCountdown <= 0) {
                        debug?.('respawning', character.name)
                        character.respawnCountdown = -1;
                    }
                }
            }
        }, 5000)
        this.main();
    }

    async main() {
        debug?.('starting main loop');
        while (!this.player.dead) {
            const activePlayer = this.player;
            let characters = this.characters;
            if (!characters.includes(this.player)) {
                throw new Error('player is not in characters list');
            }
            // Finish crossings due this tick before anyone can respond to them,
            // regardless of where the player appears in the turn order.
            for (const character of characters) {
                if (!character.dead && (character !== this.player || !this.player.resting)) {
                    character.time += character.speed;
                }
            }
            for (const character of characters) {
                if (character.pendingDodge) await character.finishDodge();
            }
            for (let character of characters) {
                if (this.player.dead) {
                    break;
                } else if (!character.dead) {
                    if (debug && character.isPlayer) {
                        debug?.(`player time: ${character.time}`);
                        debug?.(`player next action: ${character.actionQueue[0]?.command}`);
                        debug?.(`player reaction queue: ${character.reactionQueue.map(r => `${r.command} in ${r.time}`).join(', ')}`);
                        (character as Player).pets.forEach(pet => {
                            if (pet.actionQueue.length > 0) {
                                debug?.(`pet ${pet.name} time: ${pet.time}`);
                                debug?.(`pet ${pet.name} next action: ${pet.actionQueue[0]?.command}`);
                            }
                        })
                    }
                    for (let reaction of character.reactionQueue) {
                        reaction.time -= character.speed;
                        if (reaction.time <= 0) {
                            // console.log(character.name, 'executing reaction', reaction.command)
                            await character.execute({ command: reaction.command, time: 0 });
                            if (reaction.repeat) {
                                reaction.time += reaction.repeat;
                            } else {
                                character.reactionQueue = character.reactionQueue.filter(r => r !== reaction);
                            }
                        }
                    }
                    if (character.time >= 0) {
                        await character.turn();
                        // Send the player's response before advancing the rest of the world.
                        if (character === activePlayer) this.flushOutput();
                        if (activePlayer.quitRequested) {
                            clearInterval(this.respawnInterval);
                            return this.start();
                        }
                        // Loading replaces the entire world, including this turn's roster.
                        if (this.player !== activePlayer) break;
                    }
                    // A rest round represents one full player turn (ten buff ticks).
                    // Advance it here instead of also applying the ordinary single tick.
                    const ticks = character === activePlayer && activePlayer.resting ? 10 : 1;
                    for (let tick = 0; tick < ticks; tick++) {
                        for (const buff of Object.values(character.buffs)) {
                            await buff.turn();
                            if (character.dead) break;
                        }
                        if (character.dead || (ticks > 1 && !activePlayer.resting)) break;
                    }
                } else if (character.respawnCountdown < 0) {
                    character.respawnCountdown = 0;
                    await character.respawn();
                }
            }
            debug?.('------------------------Character loop complete------------------------')
            // await this.pause(0.01);
        }
        clearInterval(this.respawnInterval);
        this.print('Press any key to continue.')
        await this.getKey();
        this.start();
    }

    newPlayer(name: string): Promise<Player> {
        return new Promise(async (resolve, reject) => {
            const classes = ['Thief', 'Fighter', 'Spellcaster', 'Cleric']
            const new_player = new Player(
                name,
                classes[await this.optionBox({
                    title: "     Choose One          ",
                    options: classes,
                    default_option: 1
                })],
                this
            )
            new_player.location = this.find_location('Cottage of the Young');
            this.clear();
            this.color(yellow)
            this.print("-- ", 1)
            this.color(red)
            this.print("You have declared ", 1)
            this.color(blue)
            this.print(new_player.class_name, 1)
            this.color(red)
            this.print(" Status ", 1)
            this.color(yellow)
            this.print("--")
            this.color(black)
            // show stats
            new_player.checkStats();

            await this.getKey();
            this.clear();
            this.print("During-game assistant (recommended)? y/n")
            new_player.flags.assistant = await this.getKey(['y', 'n']) === 'y';
            this.print("Type \"assistant off\" or \"assistant on\" to toggle assistant during game.")

            resolve(new_player);
        })
    }

    center(text: string) {
        const x = Math.floor((80 - text.length) / 2);
        this.print(' '.repeat(x) + text);
    }

    shutdown() {
        super.shutdown();
        clearInterval(this.respawnInterval);
    }

    get inVoid() {
        const room = this.player?.location?.name.toLowerCase();
        return room === 'the void' || room === 'the end';
    }

    override async save() {
        if (!this.inVoid) await super.save();
    }

    async load(saveName: string): Promise<boolean> {
        const previousSave = this.saveName;
        const gamestate = await this._load(saveName) as any;
        if (gamestate === null) {
            this.saveName = previousSave;
            this.print(`Character ${saveName} not found.`)
            return false;
        }
        await this.loadScenario(gamestate)
        await clearEmissaryRoute(this)
        debug?.('loaded scenario')
        this.player = new Player('', '', this);
        await this.player.load(this.playerData);
        // Earlier victories awarded the ring without recording the victory flag.
        if (this.player.has('ring of ultimate power') && !this.find_character('Ieadon')) this.flags.ieadon = true;
        return true;
    }

    async enter_the_void() {
        // Ieadon waits in the placeholder Void after Ziatos. Keep him through regeneration.
        const ieadon = this.find_character('Ieadon');
        if (!ieadon || ieadon.dead) return;
        const previous = this.find_all_locations(['the void', 'the end']);
        const void_map = (await this.spawnArea('the_void', 37, 0.25, 7)).filter(location => location instanceof Location)
        const origin = void_map[0]
        const grid = new Map((void_map).map(location => [`${location.x},${location.y}`, location]))

        function getFurthestPoint(start: Location) {
            let pathMap = new Map(Array.from(grid.values()).map(location => {
                const path = findPath(start, location)
                return [location, path.length]
            }))
            let longestPath = Array.from(pathMap.entries()).reduce((acc, [location, length]) => {
                if (length > acc[1]) {
                    return [location, length]
                }
                return acc
            }, [start, 0])
            return longestPath
        }

        // find the (probably) longest path through the whole maze
        const startPoint = getFurthestPoint(origin)[0]
        const longestPath = getFurthestPoint(startPoint)
        const endPoint = longestPath[0]
        debug?.(`longest path is from ${startPoint.key} to ${endPoint.key} with length ${longestPath[1]}`)
        debug?.(`path is ${findPath(startPoint, endPoint)}`)
        endPoint.name = 'the end'

        // the player has to find their way to Ieadon
        await ieadon.relocate(endPoint)
        this.player.flags.path = [];
        await this.player.relocate(startPoint)
        for (const room of previous) await this.removeLocation(room);

        // add some monsters and random objects
        const interior = void_map.filter(room => room !== startPoint && room !== endPoint);
        const monsters = ['voidfish', 'voidfish', 'wraith', 'wraith', 'voidrat', 'voidrat', 'voidrat'] as const;
        monsters.forEach((key, i) => this.addCharacter({ key, location: interior[12 + i] }));

        this.addItem({ name: 'cranberries_cd', container: void_map[6], quantity: 100 })
        this.addItem({ name: 'mighty_warfork', container: void_map[0] })
        this.addItem({ name: 'banana', container: void_map[1] })
        this.addItem({ name: 'voidstone', container: void_map[19] })
        this.addItem({ name: 'comb', container: void_map[20] })
        this.addItem({ name: 'crumpled_paper', container: void_map[21] })
        this.addItem({ name: 'pen', container: void_map[22] })
        this.addItem({ name: 'paperclip', container: void_map[23] })
        this.addItem({ name: 'pokemon_card', container: void_map[24] })
        this.addItem({ name: 'sock', container: void_map[25] })
        this.addItem({ name: 'pile_of_gold', container: void_map[26], quantity: 650 })
        this.addItem({ name: 'negative_gold', container: void_map[27], quantity: this.player.itemCount('gold') })

        // all the rest of this is just making a pretty map for the console

        const sortedLocations = Array.from(grid.values()).sort((a, b) => a.y - b.y || a.x - b.x)
        let min_y = sortedLocations[0].y;
        let max_y = sortedLocations[sortedLocations.length - 1].y;
        let min_x = sortedLocations.reduce((acc, loc) => Math.min(acc, loc.x), 0);
        let max_x = sortedLocations.reduce((acc, loc) => Math.max(acc, loc.x), 0);
        let stringRep = '\n';
        for (let y = min_y; y <= max_y; y++) {
            stringRep += '` ';
            let nextRow = '` ';
            for (let x = min_x; x <= max_x; x++) {
                const loc = grid.get(`${x},${y}`)
                const nexLoc = grid.get(`${x + 1},${y}`)
                if (loc) {
                    const voidNumber = parseInt(loc.key.split(' ')[1])
                    stringRep += `${Math.floor(voidNumber / 10)}*${voidNumber % 10}${loc.adjacent.has('east') ? '-' : ' '}`
                    nextRow += loc.adjacent.has('south') ? ' | ' : '   '
                } else if (nexLoc?.adjacent.has('west')) {
                    nextRow += '   '
                    stringRep += '   -'
                } else {
                    stringRep += '    '
                    nextRow += '   '
                }
                if (nexLoc?.adjacent.has('southwest')) {
                    if (!loc?.adjacent.has('southeast')) nextRow += '/'
                    else nextRow += 'X'
                } else if (loc?.adjacent.has('southeast')) nextRow += '\\'
                else nextRow += ' '
            }
            stringRep += ' `\n' + nextRow + ' `\n'
        }
        debug?.(stringRep)
    }
}

export { A2D };
