# Adventure 3 Delux

From A2 Web, run `npm start` and open [Adventure 3](http://localhost:3000/?scenario=A3).
If PORT is set, use that port. The root URL still starts Adventure 2.
For a local-only session on Windows PowerShell, run

```powershell
$env:PORT = '3003'
$env:A3_LOCAL = '1'
npm start
```

Then visit [the local game](http://127.0.0.1:3003/?scenario=A3). A3 does not require MongoDB.

## Playing

Press a key, select Start New with the arrow keys and Enter, and type a name. Use the arrows and Enter to choose a class. Press another key after reviewing your stats. Thieves and spellcasters also name a pet.

Try `look`, `i`, `stats`, `hp`, `map`, and `help`. Use `wield club` or, as a fighter, `wield shortsword`. Movement uses `n`, `e`, `s`, and `w`. Head west three times and try `read sign` and `talk watchman`. At the sword prompt, press Enter to continue fighting or enter a battle command.

Use `save` before closing or refreshing. Use `load` with the character name to resume. A3 stores a single JSON save per case-insensitive character name in `saves/A3` on the server. Saving under the same name replaces that character. Use this locally with trusted players. The original .A3D format is not imported.

## Source and verification

The TypeScript routines in game.ts retain the names and source line references from A3.BAS. The state arrays preserve the original slot numbers. The room table uses the plain a3map.txt export, omitting empty placeholders. The browser map uses the original map.gif. The shared GameState terminal handles input, color, and display. A3 runs its own turn order, combat, pets, spawning, spells, quest flags, and dialogue. Browser menus and local saves replace VB file dialogs. The legacy Play music command is not implemented.

Run `npm test -- --runInBand` to test both scenarios. The A3 tests include all four classes, loading rooms, a seeded playthrough of the watchman's quest, inventory, and save restoration. Later quests have not all been playtested.
