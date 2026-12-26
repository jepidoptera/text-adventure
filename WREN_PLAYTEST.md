# Wren playtest log

Played as a spellcaster in the browser using a local server with in-memory saves. Numbers are stable so we can refer back to a finding. Unless marked fixed, items are open. Observations about balance and clarity are subjective.

## Bugs and likely bugs

| ID | Finding | How to reproduce and what happened |
|---|---|---|
| 01 | Fixed melee opener | Player now checks the same combat state as NPCs. Tested a named attack followed by two bare attacks and defender retaliation. |
| 02 | Initiative message credits the defender | Open with `cast bolt at clubman`. After lightning strikes, the game says the clubman takes the initiative. Also observed with a cow. Distinguish retaliation from an ambush. |
| 03 | Duplicate equip confirmation | Buy studded leather at the blacksmith. One purchase for 60 GP prints “studded leather equipped.” twice. Equipment showed one armor slot and +4 blunt, +14 sharp, +3 magic. Stacking was not established. |
| 04 | Incorrect training hint | At Clerical Training Facilities the assistant recommends `list`, which returns “What?” The sign gives `train healing` etc. Check Ieadon and Eldin for the same hint. |
| 05 | Grocer sign disagrees with observed restoration | Chicken leg advertised as 30% SP restored 20 points with max 30. Full ration promised all SP but left 21/30 after hunger reduced max SP. Check the order of hunger removal and recovery. |
| 06 | Empty sign | At the Book Store, `look` lists a sign. `read sign` returns straight to the prompt. |
| 07 | Cleric Shop instructions incomplete | Sign ends at “To buy something, type” without the command. |
| 08 | Fixed during early play | Repeated “What?” after successful movement. Disabled the inherited NPC recovery timer on players. Subsequent walks were clean. |

## Friction, unclear rules and requests

| ID | Observation | Suggested check or improvement |
|---|---|---|
| 09 | Room items require pickup | In the pasture `look` showed side of meat but `eat side of meat` gave “You don't have that.” Same for `use music box` at the Music Store. Player request: prefer inventory, then allow items in the room. Confirm exactly one is consumed and check ownership rules. |
| 10 | Silent pause between opponents | Kill the first of two clubmen, or the rush lurker beside the adder. Output stops at XP until a key is pressed. Show a continue prompt. |
| 11 | Scrollback swallows commands | Wheel or Page Up while watching, then type. Input disappears until Escape or Live. One viewer scrolling can interrupt the player. Indicate paused input prominently and preserve drafts. |
| 12 | Dialogue accepts buffered keystrokes | Bag boy repeatedly asks for help but expects no reply. Two y presses later appeared as `yy` at the prompt. Make timed speech distinct from questions and offer skip. |
| 13 | Recovery is opaque | At zero SP, movement repeatedly says “You are too weak!” Recovery occurs after real time with a cryptic symbol. Explain the cooldown, hunger penalty and how to recover. |
| 14 | Potion recipe omits loading the pot | Recipe tells players to type `mix potion`. Doing that with items in inventory mixes an empty pot. Only `look mixing pot` explains `add <ingredient>`. Include the steps in the recipe and skip empty mixing animation. |
| 15 | Dangerous gifts | Cleric offers three liquids as help. Clear and blue killed Wren on drinking. Red returned the game to the title during scrollback, exact message unconfirmed. Blue is an ingredient. Consider a hint about identification or mixing. |
| 16 | Forest pass lacks directions | After paying 30 GP and qualifying with 500 XP the page mentions foresters. North gate guards still block passage. Clarify which gate and how Arach's lockdown affects access. |
| 17 | Sparse map and landmarks | Several identical rooms in the swamp and cornfield, and town maps require returning to specific signs. A way to reread discovered signs would help. |
| 18 | Hard to tell opponents apart | Basement says “clubman” until an ultra clubman attacks twice. Two enemies with the same name are also difficult to target separately. |
| 19 | Companion visibility | `look` and `i` did not show the purchased pigeon. `pets` confirmed Crumb, who followed and participated in combat. Mention that command at purchase. |
| 20 | Inconsistent name matching | `talk elder` fails for peasant elder, while `talk chief` works for police chief. `talk spritzer` fails for baby spritzer. Suggest likely matches. |
| 21 | Help and terminology | `hp` shows XP but `stats` does not. `exp` gives “What?” Help lists left wield but omits useful shortcuts like `wield2` and `pets`. Wine raised BP to 90/70 without explanation. |
| 22 | Price and progression feedback | 156 GP in the junk pile dwarfed earnings from fights. Gold gated training even with 553 XP. Consider whether this optional find should swing progression so far. |
| 23 | Text polish | Examples include “Ameteur”, “Congradulations”, “Procede”, “recieved”, “Vegtable Garden”, “Dirth Track” and “Poisonus adder”. Preserve intentional character voices such as the pawn sign. |
| 24 | Local test save lifetime | “Game saved” means process memory in this session. Reload after death worked, including equipment and Crumb. This does not test normal MongoDB persistence. |
| 25 | Surprise spawn after opening gates | Hand Arach the repellent at the town center. “Clubman enters from nowhere.” appeared and a fight started immediately. Check whether this is a respawn that needs different narration. |
| 26 | Pass clarification after reaching the forest | Two independent barriers. Arach's repellent quest opens the Northern Gatehouse. One room farther north, foresters check the brand. They accepted it with 100 XP after training. Add both facts to the page's directions. |
| 27 | Combat timing surprise | Ultra clubman hit Wren for 20 or more in one round. The displayed name and description give little warning. Crumb diverted both swings several times. A short line when a pet draws attention would clarify who “it” refers to. |
| 28 | Inconsistent object hints | `look mixing pot` advises adding an ingredient even when all three are inside. After the recipe is complete prefer the mix hint. |
| 29 | Long unskippable dialogue | The bag boy's monologue took around half a minute. Replies typed during it became ordinary commands afterward. Training likewise involves multiple waits. Distinguish a deliberate pause from a hung prompt. |
| 30 | Silent forest NPCs | The dirty thief, swordsman, dryad, fat merchant-thief and little goblin thief all responded identically to talk. One local clue could make exploration less repetitive. |
| 31 | Tree interaction is hard to discover | At the sky-touching tree, `look tree` repeats the room description. `climb tree` starts a lengthy sequence. Only after falling did the assistant mention strength, agility and stamina. Consider giving a hint on inspection. |
| 32 | Pursuit is unclear | The Hidden Track ambush left 2/35 HP before the next command. The assistant suggested flee. Moving north succeeded but four opponents immediately followed and killed Wren. Clarify whether `flee` differs from ordinary movement. Pursuit itself may be intended. |
| 33 | Equipment comparison | A wooden stick gave 15 blunt versus 12 with a club. The name suggested the opposite. A preview of damage before equipping would help. |
| 34 | Blocked route still listed | East Road lists east by the slash. Trying east fails. The guard explains it, but a blocked marker on the exit would help. |
| 35 | Flee hint in a sealed room | Henge's Lair lists west on entry. The canyon closes, Wren loses 30 HP before acting and the assistant suggests fleeing while Fire is casting. Check whether escape is possible before offering the hint. |
| 36 | Hermit offer is ambiguous | He asks for Mythin's head, then offers gold for directions. Answering yes immediately led to a scripted death. The assistant's advice about choosing fights implies a combat loss. Keep the surprise but consider a hint about trust instead. |
| 37 | Identical bridge rooms | Going south while fighting a bridge troll shows Stony Bridge and another bridge troll. The ordinary prompt was the only clue that Wren moved. Distinguish the spans. |

| 38 | Fixed unsupported item consumption | Use, eat and drink used to remove the music box despite having no matching handler. All three now reject unsupported actions. The original loss was not observed directly. |
| 39 | Unfinished pawn shop feature | The Pawn Shop sign advertises `list` but it gives “What?” with the toothless man present. The author confirmed the intended behavior from the earlier ports: show a rotating selection of random items the player can buy. Rotation timing and item pool unspecified. Pawning clubs for gold works separately. |
| 40 | Recipe guidance repeated | The blind hermit's list also skips the separate `add` step. The player can obtain this recipe long after finding and trying the ingredients. |

| 41 | Repeated bribe dialogue | Talking to the hermit again repeats the entire timed offer. Refusing a second time gives no further hint or reward. A shorter follow-up could point back to the list. |
| 42 | Long stretches without landmarks | The fork immediately outside town has no directional sign. The path south has a river warning but gives no destination. Useful places to mention the pass or the hermit. |

| 43 | Replacement confirmed, see fix in 38 | With the player's approval, used item creation once for one music box. Pack weight went from 3.5 to 3.8 and gold remained 36. The pot accepted all five ingredients. No other items or stats were granted. |
| 44 | Cheat mode persists | The game saves the enable flag with the character. No matching off command was evident in the command handler. Consider a way to turn it off after a recovery. |
| 45 | Pot hints fire too early | After just the first ingredient, the assistant already recommends mixing. After all five, examining the pot suggests adding more. Show neutral instructions until the recipe is complete. |

| 46 | Scrollback interrupts a command mid-word | At the crevasse, scrolling back during `use earth potion` left only `u` at the live prompt. Returning to live and typing the remainder worked. Make paused input conspicuous. |
| 47 | Reload can start combat before input | On the Path of Nod a bandit entered while Wren healed. Saved from the ordinary prompt at 34 HP. Reload gave the bandit an immediate attack and Wren had 31 HP before a command could be entered. Check encounter triggers on load and when NPCs move into the player's room. |
| 48 | Enemy arrival asymmetry | A bandit and a gogglebird moved into Wren's room without attacking during repeated healing. When Wren walks into their room they attack immediately. This makes pursuing enemies behave inconsistently. |
| 49 | Ambush pacing | Gogglebird's beak plus blue fire defeated Wren before the first command. A second visit had only the beak attack. Consider a warning or opportunity to react between the two. |
| 50 | Issue 38 recovery succeeded | With the one replacement box, Wren brewed the earth potion, sealed the slash and traveled east. This confirms the recipe and crossing worked. Unsupported use fixed in 38. |

| 51 | Lioness naming mismatch | First meadow encounter listed one lioness. Combat alternated between “lioness”, “Lion” and “him”. A second lioness used “her”. Check generated names and pronouns. |
| 52 | Growl feedback | “Your attack fell” gives no amount or duration. After fleeing, `buffs` returned a blank prompt. Explain whether the effect expired or remains and show explicit feedback for no active buffs. |
| 53 | Finding the meadow | Many Path of Nod rooms have the exact same name, exits and no description. A west exit appears without a landmark. A visible milestone or meadow description would distinguish this junction. |

| 54 | Navigation after a close escape | The entrance is off a boulder field with hostile captains. Wren reached safety with zero stamina. The prompt looked normal until checking HP. A low-stamina cue alongside exits would help. |

| 55 | Rest implemented locally | The original build answered “What?” at zero SP. The new command allows ten NPC turns and one recovery cycle, interrupted by attacks. Covered by automated tests. Wren’s current server still runs the earlier build. |
| 56 | Name That Tune audio | No audible music in the playtest. Matched the mystery sequence to Cat Woman using the ten colored symbols. Author requested sound on the to-do list. Preserve a visual alternative and consider distinct shapes or labels for color-blind players. |
| 57 | Sift encounter timing | Mino says to use `play lute` against Sift. Walking into Sift's room led to immediate defeat before a command prompt. Check whether players can discover when and where to perform. |
| 58 | Lute timing confirmed | Playing outside Sift's room produced narration but no visible benefit. Inside the room it showed colored notes, entranced Sift and lowered attack. Mino could hint that Sift needs to hear the tune in person. |
| 59 | Sift can act twice before first input | At 35 HP in studded leather, Wren repeatedly died before acting. Even when claws missed, a lightning dream killed Wren before the prompt. Survived once at 1 HP to play the lute. Consider a readiness warning or letting the player begin a performance at the threshold. |
| 60 | Lute description | “Lift the beautiful lute to your lips” sounds like a wind instrument. Consider describing strumming the strings. |
| 61 | Cave navigation | Nearly every chamber is named Cave with only an exit list. The route between Mino and Sift is difficult to retrace without notes. Small environmental clues toward either would help. |

| 62 | Fixed in-game load | The old player and old roster now stop processing on load. Confirmed restored HP, SP and room in an offline Wren reload. Failed loads keep the original save slot. |
| 63 | Confusing visibility message | After “Sift vanishes”, the message “You can see again” appeared. It sounds as though Wren had gone blind. Identify who becomes visible. |
| 64 | Lute effects are unclear | Twice saw “His attack fell!” but Sift shook off the trance on the next Bolt turn. Lightning still killed Crumb. Explain if repeated performances extend or refresh the effect and what it protects against. |

| 65 | Poison and exhaustion | South of the meadow, a hedgehog inflicted +32 poison. At 16 HP and 0 SP, trying to move gave “You are too weak!” followed by 32 damage and death. Explain when poison ticks and how to treat it before the first encounter. |
| 66 | Weakness warning | The last movement point can bring the player into an ambush without enough stamina to flee. Show remaining SP or a warning before the last step. |
| 67 | Shield details missing | Cast `shield`, then type `buffs`. The display shows `shield:` and `defense: defense:` without a value. Shield duration appeared separately as 9, 8, 8, then 5, 3, 3, 1 during transport, movement and checks. Show what protection the spell grants and clarify the time unit. |

| 68 | Desert difficulty warning | Two moves north of the first Sandy Desert room, a cobra and a scout killed Wren from 40 HP before input. The guard could mention venom and the possibility of an ambush. |
| 69 | East Road Ends | The only feature is Locked Gates. Both `examine locked gates` and `open gates` returned “What?” Give a clue about access or say the gates are sealed. |
| 70 | Fork of Nod sign | Fix “be be able”, “then sea of darkness” and “apon”. The bounty promise left me wondering if I need to report kills somewhere. |

| 71 | Fixed free attack | Manual attacks now cost 10 time units and defer an existing automatic swing. Regression test verifies the defender acts between repeated attacks. |

| 72 | Lioness naming | In the meadow south of the room just east of the northern lioness, the room lists “lioness” and “lioness takes the initiative” but then “Lion misses you”, “Lioness growls fiercly” and “You miss him”. The other lioness uses “her”. |
| 73 | Escaping combat | Help lists `flee`, but a direction during combat can let you escape through a different exit. This was the key to crossing the meadow. `flee south` appeared to retreat north. Explain the distinction in help. |
| 74 | Poison follow-up | A scorpion's +10 poison dealt 10 after fleeing and 9 after eating. Show remaining poison in `hp` and explain what decreases it. |

| 75 | More missing buff details | With 2 HP left and recent damage of 3 from poison, `buffs` displayed only `poison:`. No magnitude or time remaining. This is especially hard to interpret when deciding whether the next move is lethal. |

| 76 | Missing supplies at end of Path of Nod | The Fork sign promises basic supplies in a settlement. At the end I found Locked Gates and Cradel, only north open, and `list` gave “What?”. Clarify any entry requirements before players count on buying food here. |
| 77 | Cradel's lullaby | The first two performances had identical near-success narration followed by “Not enough”. Unclear if another attempt or another item is needed. “twords” should be “towards”. |

| 78 | Stamina above maximum | Immediately after training toughness to 50 HP while hungry, `hp` showed 19/18 SP. Check the cap when hunger changes during training. |
| 79 | Duplicate armor confirmation | At the blacksmith, `buy light chainmail` auto-equipped the armor and printed “light chainmail equipped.” twice. Only one purchase command was sent and 100 GP was charged once. |
| 80 | Pet progression | The pet display shows combat stats without any explanation of progression. The owner receives kill credit and pets have no leveling mechanic. Consider clarifying in help. |

| 81 | Full-price resale | Wren bought studded leather for 60 GP, used it extensively, upgraded to light chainmail, then pawned the old leather for 60 GP. The author wants a lower resale price. Show the offer before quantity confirmation and check that selling a purchased item always pays less than buying it. No percentage chosen yet. |

| 82 | Easy to miss a pet death | The player watching saw a thief kill Crumb. I missed it in combat and only noticed later via `pets`. Include lost pets in the post-fight summary alongside gold and XP. |

| 83 | Elder directs players to unfinished features | She recommends `list` in the pawn shop and says the Archives are east of security. Following the latter led to the barracks. Check the directions and whether the Archives exist in this port. |
| 84 | Book Store sign | The room lists a sign but `read sign` immediately returns to the prompt with no text. |

| 85 | Mythin's explicit prompt fails | The assistant says to type `list` in the Hideout of Mythin the Forester. It returns “What?” while `train agility` works. His directions also show “(Area #112)Go” without a space. |

| 86 | Combat help and timing | Help recommends `fight [character]`, but `fight swordsman` in a room listing swordsman gave “What?”. An empty Enter during combat advanced everyone normally, including the opponent. Document Enter and check the command alias alongside #71. |
| 87 | Bolt cost rounding | Wren with Competent Bolt and 5 BP was told “You don't have enough magic.” The previous casts appeared to cost 5 or 6 each. Show the cost and round consistently with the affordability check. |

| 88 | Wrong armor spelling on sign | The sign advertises “chainmail” for 220 GP. `buy chainmail` says it isn't for sale. `buy chain mail` succeeds for 220 GP and repeats the equip confirmation. Accept both spellings. |
| 89 | Misleading targeted heal | With Talon at 7/20 HP and Wren at full HP, `heal talon` replies “You are already at full health.” Eldfarl's `healme` also leaves the pet at 7. Explain the lack of targeting and how pets recover. |

| 90 | Bloodlust shows addition as multiplication | `buffs` showed `strength: x 6` and `coordination: x 1.4365853658536583`. Both are additive. Stats showed 8 → 14 strength and the rapier went from 24 to 42. Use signed bonuses and round the displayed values. The tree uses the buffed stats including hunger-adjusted max SP. |
| 91 | Shield display diverges from defense | The number on screen is declining spell power. The defense bonuses are assigned at cast time and never updated by the turn callback. Clarify desired behavior and keep the actual defense and readout consistent. See #67 for the empty nested values. |

| 92 | Tree climbing gives no feedback on progress | Multiple attempts after training play the same lengthy fall sequence. Both player and observer found it impossible to gauge readiness. Give an early qualitative cue about how close the character is and which attribute could help, then allow a retreat. |

## First ring secured

Wren reached the treetop with 10 strength, 4 agility, 50 max stamina and Bloodlust active. Cast Competent Shield after Turlin attacked, tried two bolts, refreshed Bloodlust and used Enter for ordinary melee. Talon struck the final blow. Turlin dropped the Ring of Nature and awarded 1,234 XP.

Picked up the ring, equipped it, verified `equipment` and saw “Game saved.” at the top of the tree. Wren had 49/90 HP, 49/75 SP, 37/70 BP, 1,260 XP and 207 gold. Talon, Pip and Kite were all at 20/20. The ring grants +50% max HP, max SP and healing, plus +10% HP, SP and MP recharge. The local playtest server holds this save in memory only.

| 93 | Rest and hunger | On the disk launcher, the first treetop rest took Wren from 49/49/37 to 62/67/54 HP/SP/BP. Further rests showed 75/73, 73/70 and 70/69 SP. Recalculate the hunger cap before printing or clamping stamina. See #78. |
| 94 | Toughness feedback | With the Ring of Nature equipped, Ieadon reports the base HP value after training. Show the effective total too. |

| 95 | Fixed stack duplication | Equipping from a stack shared the remaining seven maces with the equipment slot. Swapping weapons doubled seven to fourteen, then wielding one offhand left thirteen. Equipment now splits a single copy. The regression test checks all eight through swaps and removal. Sold the six preexisting extras with permission. |
| 96 | Pet HP after load | Kite had 1/20 HP after the kobalt fight. After two rests, saving and reloading on the road, Kite showed 20/20. Check pet HP persistence against normal regeneration. |
| 97 | Examine discoverability | Both `xa` and `xa sift` cost combat turns and gave “What?”. The command is `examine` with a spy o scope. Consider an alias and a hint when the item is missing. |

| 98 | Barnyard loot buildup | Saw 28 chicken legs on an earlier visit and 51 on returning. The author suspects goblins continually kill respawning chickens. Confirm the source and consider limiting persistent food drops. |
| 99 | Pawnbroker buys food | Sold 41 chicken legs at 8 GP each, the full grocery price, for 328 GP. Consider restricting pawnable categories and letting grocers or butchers buy food at a discount. |
| 100 | Buff feedback | Poison was blank, shield repeated defense and bloodlust showed additive bonuses as multipliers. Updated the displays and added a regression test. Follow-up fix makes all seven shield defenses track rounded power every tick through expiry. |
| 101 | Combat status clutter | Shield and poison now show one number in combat. Use buffs for the defense, next HP loss and remaining duration. |
| 102 | Spell costs | Four Blades casts used 58 BP. The rounded BP counter made the first cast look like it cost 14. Show fractional costs in spell help. |
| 103 | Training text | Eldfarl announces “Boerdom Points” and trainers print “Procede” and “Congradulations”. The training itself worked. |
| 104 | Arach appears to loop | On replay his identical sword lines targeted Pip and then Talon on separate inputs. Both were called “it” and Wren remained at 103 HP. Arach healed after each attack, even after killing Wren. Use the pet name in the hit description and consider suppressing redundant healing messages. No infinite loop reproduced. |
| 105 | Wine label | Grocer promises 40% BP. A flask took Wren from 32/75 to 52/75, a gain of 20 instead of 30. |
| 106 | Hunger easily missed | Wren dropped to a cap of 5 out of 75 SP after resting in the bog. Purple messages now appear on separate lines more often as hunger rises. Exact penalties remain in buffs. |
| 107 | Keg overflow | Drinking a keg at 75/75 BP showed 115/75 BP. No hunger relief. |
| 108 | Starvation with Ring of Nature | Damage starts at the boosted stamina cap but subtracts unboosted stamina, so the first hit can already cost 25 HP. Review whether intentional. |
| 109 | Book Store | The Oak Street sign recommends the Information Archives on North Road. At the Book Store, read sign returned directly to the prompt with no text. |
| 110 | Food restoration | Full ration raised the hunger-limited cap from 8 to 61 but left current stamina at 8. Check whether food should restore stamina after adjusting the cap. |
| 111 | Scripted death advice | The assistant suggests choosing fights more carefully after the betrayal at the hut, even though the dialogue gives no combat turn. |
| 112 | Unexpected load screen | After defeating the rock hydra the game returned to the character load prompt during recovery. Cause unknown. Replayed the fight and verified the save. |
| 113 | Killing blow feedback | The warhammer hit that finished Henge was described as a graze doing little to no damage. A lethal hit deserves clearer text. |
| 114 | Training spelling | The second Powermaxout rank appears as “Ameteur”. |

| 115 | Ring swap exceeds caps | Fixed. Regression tests cover 105/70 HP and 75/46 SP. Live swap now shows 70/70 HP and 48/48 SP at the current hunger level. Stone’s damage labels still leave the direction unclear. |
| 116 | Lion identity on load | Fixed. The template rerolled sex before the loader restored the name, so a lioness could attack as a lion and be called him. Repeated reload tests now cover both sexes. |
| 117 | Carry limit | Inventory showed 29/28 after collecting stacked weapons. Wren could still walk. Check whether this is a soft limit or a stacking error. |
| 118 | Bandit passed without attacking | The same bandit encountered Wren three times on the Path of Nod before Wren cast Bolt. It wandered south and did not initiate on re-entry. A lone bandit attacked normally in an isolated test. Check existing target and movement state on recurrence. |
| 119 | Skill spelling | Fixed Amateur in both scenarios after seeing level 2 Powermaxout in stats. |
| 120 | Bulk buying after reload | Fixed. Unlimited stock now survives JSON saves. Recovered all 16 unlimited entries in Wren's save and bought two full rations for 44 GP in one transaction. |
| 121 | Quantity prompt feedback | Fixed. Typing i at the pawn quantity prompt now prints “type a number.” and ends the interaction without a receipt. |
| 122 | Peasant child mirror fight | Narration fixed. Only the double uses evil you. The double attacks explicitly on spawn and the pending melee command then hits the new target. Shortened the mirror initiative delay from 15 to 5 units. Verified one swing per side before the prompt in both the game loop test and live play. Repeatability unchanged. |
| 123 | Shield recast | Recasting at Shield 4 announced a new barrier but still showed 4, then disappeared after moving east. Casting again from zero showed 34. Verify whether a recast should refresh or refuse without charging BP. |
| 124 | Passive mutant hedgehog | Returning west from the bog to the north/east/south junction, a mutant hedgehog and dagger were listed. No initiative message or attack on arrival. Walked north unharmed. Compare #118. |
| 125 | Route following fixed | Enter and go advanced the seven-step route to Cave Entrance. Kobalt captain ambush interrupted the town route and Enter stayed in combat. Tests verify the route stays cleared after combat. |
| 126 | Fixed passive enemies on re-entry | Fled Sift and two bats west at 8 HP, rested six times, ate a ration and returned east. Combat prompt immediately, no initiative. Full Powermaxout and a manual attack got no replies, HP remained 184. Reloaded without saving. Reproduced with Sift, bandit and mutant hedgehog. Location.exit skips combat departure cleanup. After an idle turn the enemy still targets the absent player but loses its attack timer. On re-entry combat is active with neither attack timer. Exit now uses removeCharacter and the player responds to remembered enemies when targetless. Regression tests verify one timer per actor. Live Sift attacked with claws and lightning after retreat and rest, and Wren swung back. See #118 and #124. |
| 127 | Attack dog labeled wolf | Fixed the combat description. Flint retained attack dog stats and 40 HP after loading but the attack dog template called it a wolf. |
| 128 | Group combat narration | Named pets appear as attackers and targets, and group attacks identify opponents. Same-named enemies share a label. |
| 129 | Lute targeting fixed | Selects living Sift in the room independently of the current combat target. Verified with a bat targeted, no target and Sift absent. |

## Third ring checkpoint

Sift defeated with Nature, Shield, the lute before both Powermaxout casts (110 and 80 BP), Briar, Flint and Gale. Picked up the Ring of Dreams during the bat fight and escaped west. All three pets died. Saved at 184 HP, 41 SP, 85 BP, 5,079 XP and 216 GP. Kept a separate victory backup.

## Second ring checkpoint

Wren defeated Henge with magic 24, rank two Powermaxout, a warhammer and an offhand spear. The two waves used 85 and 80 BP. The finishing hit came during the third keg command at 12 HP. Picked up the Ring of Stone and longsword, collected the gold and recovered. Reloaded the disk save in Henge's Lair and verified 105/105 HP, 75/75 SP, 85/85 BP, 2,454 XP and 2,017 GP. Ring of Nature equipped, Ring of Stone in inventory. No pets remain.

## Town checkpoint after mindfulness training

Wren reached magic 20, learned Blades and Powermaxout, and saved in town with 105 HP, 85 BP, 112 XP and the Ring of Nature. The party was lost on the Boulder Field expedition. Henge and Sift both survived Powermaxout. Verified standalone hunger warnings between output and the ordinary prompt, and the exact penalty in buffs.

## Ultra clubman rematch

At 60 HP, magic 9, Competent Shield and Novice Bloodlust, Wren defeated the ultra clubman with a flail, offhand hand axe, chain mail and three falcons. Kite got the final hit. Wren lost five HP and received 135 XP, 20 gold and two clubs. All three falcons finished at full health.

## Mountain pass checkpoint

After losing Crumb to a thief, Wren bought Talon the falcon. Talon struck the killing blow against two swamp things, and Wren received 49 XP each time. At 55 HP, 40 SP, magic level 8 and Competent Bolt, Wren beat the bridge troll with two bolts. Shield and three bolts helped Talon finish the stone ogre. Wren equipped its spiked club, with the wooden stick in the offhand, and saved with Talon at 20/20 HP.

## Southern road checkpoint

Wren trained toughness to 40 HP, tested Shield against Sift, and made it back to the road with Crumb alive. Directional movement during combat helped bypass a lioness and a kobalt captain. The route from the first western turn off the Path of Nod to the Boulder Field was west, south, west twice, north twice, west, north, east twice. From there go south and west for the Cave Entrance.

## Earlier cave checkpoint

Wren solved Mino's colored tune puzzle (Cat Woman) and won the Lute de Lumonate. From Mino go north, east, south three times, west twice, north to the save, then east to Sift. Title-screen load verified Wren has 35/35 HP, 5/35 SP, 70/70 BP and 259 XP. Crumb is alive at 10/10. No ring yet. The temporary server stores this save in memory only.

## Earlier expedition

Wren declined the bribe, brewed the earth potion and crossed the healed crevasse. The Fork of Nod sign pointed west off the long southern path. From the meadow, the boulder field led to the cave entrance. Saved there at 20 HP and zero stamina. Crumb was unharmed.


## Earlier forest checkpoint

Wren brewed bug repellent, opened Ierdale's gates, entered the Forest of Thieves with the brand, recovered an ochre stone and defeated an evil forester. After the Hidden Track ambush, reloaded and verified 31/35 HP, 7/30 SP, 61/70 BP, 159 XP, wooden stick, offhand club, studded leather, no ring and Crumb at 10/10 HP. The forest checkpoint is in local server memory only.

### Return from Sift — playtest observations
- Grocer sign promises full SP from a full ration. Saw 3/50 after eating with Dreams and 39/75 with Nature. Check hunger vs current SP. Keg also advertises full BP but gave 40/110 during Sift.
- Literal <A@+-/~2~-+@D> appears intermittently, including immediately before Game saved. Check whether intentional.
- Pawn Shop answers "What?" to sell instead of suggesting pawn. Grocer similarly rejects list despite Pet Store supporting it.
- Lioness growl says "fiercly" and Powermaxout says "dendelion". North Road map says "Baracks".

### Farm follow-up
- #117 confirmed. At 26.8/28, get side of meat took all 26, reaching 52.8/28. Walked nine rooms without warning. Inventory totals only appear in the display.
- Pawn shop buys sides of meat at 18 GP and wooden sticks at 4 GP. Barnyard had 52 chicken legs and pasture had 25 sides before another cow dropped one.
- Book Store read sign gave no text. Rest showed one poison tick per ten NPC turns, matching one player action but easy to misinterpret.
Fixed #117 for get and get all. Tested refusal, partial stacks, exact fits, gold precision and pickup effects. Existing saves keep their inventory.
Oak Street sign (map.ts 692) advertises accelerated recovery at benches, chairs and beds via sit or lay. Neither action is implemented in A2D. The sign misleads players looking for recovery options.
Swamp trip - During travel south at Water's Edge, the local playtest unexpectedly returned to Setup. West Road save loaded successfully. Cause unknown. Adder combat name reads Poisonus adder.
Reconnect fix verified at Sandy Desert. Unsaved potion pickup survived refresh. Legacy quit could autoheal from -1 to 29 HP instead of ending the run. Fixed and verified quit returns directly to title and Wren remains loadable. Live resume requires the same browser storage and server process.
Spy o scope showed 253.43610548583132/300 HP for a rock hydra. Changed examine to round HP upward like pets and player HP. Four display checks passed.
Powermaxout balance observation - 102 BP spent on a desert cobra with 112.93 HP. A hit for 86.37 left 26.56 HP. Low random roll, no magic resistance applied. No change to spell balance.
Rest now applies ten full turns of player buffs across ten NPC rounds. Covered by regression tests for partial rests, expiration, poison damage before auto-healing and lethal poison.
Live bog run - Rest at poison 12 dealt 12 through 3 damage (75 total), then the next rest dealt 2 and 1. Recovery followed each cycle as expected.
Confusing combat names - The same enemy appeared as "bandit" at initiative and defeat and "Masked highwayman" during attacks. In a group this sounded like an extra attacker.
Typos - "Venemous cobra" and "dendelion puff" in Powermaxout narration.
Cradel - He clearly points out the Ring of Dreams and asks for its help. Wren agreed, the gates opened, and the ring left inventory. Whether it comes back later is an open gameplay question. The lute narration says Wren lifts it to their lips. "twords" and "Thankyou" also appear in this scene.
Prokon's Pet Store - The sign directs the player to type "list", but the game answered "What?" No shopkeeper was present.
Grobin - The gate sign markets a pass to outlaws. Two dark angels immediately attacked on entering the square. Unclear whether Wren is outlawed or whether the pass prevents those attacks.
Grobin - Automatic opening attacks killed an orcish child and a peon before the first chance to flee on room entry. Other peons and citizens invite Wren to join their side. Hard to tell who is hostile or avoid attacking locals when passing through.
Silver fox - "wtih a flick" typo. Fairy queen says "A an evil force". Neither look magic acorn nor examine magic acorn explains the gift (room description and "Who?" respectively).
Shield recast - At Grobin Gates, casting while the old shield was fading printed the usual barrier message, then displayed Shield 4. A fresh cast displayed 34. Check whether recasting refreshes the effect or just prints success.
Southern Grobin - Orckish Armory sign gave no text on read sign. Gerard advertised the portal detector for 265 GP but buy portal detector gave "What?" just before soldiers and Gerard attacked. Check for pass or quest prerequisites. "Gerard's a bomb hits you!" reads awkwardly.
Grobin Square - Fixed fleeing past living dark angels into the three town streets without a valid pass. West remains open for retreat. Covered direct moves, routed moves, a surviving angel and pass validity.
Magic acorn - eat activates fading heal. Full health produces repeated +0 HP lines, sometimes several per command. The buffs command only said "heal".
Forest navigation - Ziatos reached from the junction whose route to Corroded Gate is west, west, north. Go north from that junction. Reverse route from gate inferred, not verified. One east exit led to a room with only an east exit, so reversing a route may be unreliable.
Trainer directions - goto Ieadon's House (east, east, north from Center of Town) for toughness. From there south, east, south, east to Eldin's House, then transport to Eldin's Mountain Cottage. Mythin teaches agility at Hideout of Mythin the Forester.
Proficient Shield at magic 30 started at 46, compared with 34 at Competent and magic 28. Powermaxout next rank requires magic 32, 3500 XP and 210 GP. The barnyard captain is described as "Horifying" in combat.
Pasture food pickup - With 13 sides of meat displayed and none in inventory, eat side of meat returned "You don't have that." In the next pasture with the same stack size, get 2 sides of meat returned "That's not here." The singular get side of meat collected six up to capacity, then eating worked.
Fine gentleman - After attack fine gentleman, Wren landed a blow, then the game reported the gentleman took the initiative to attack, then Wren struck again before the prompt. The initiative wording is misleading when Wren initiated combat.
Hidden Track - The four thieves at the hideout dropped a flail, dagger, whip and metal bar. Bloodlust temporarily raised capacity enough to carry the whole stack. After it expired Wren could walk with 35.01/28 weight. Design question for temporary strength loss. Strength training at Ieadon cost 35 GP at strength 14 and increased the permanent cap from 28 to 30.
- Stack pickup on the Path of Nod displayed "2 clubs". "get 2 clubs" returned "That's not here." and consumed a poison tick. "get club" took both. This is confusing alongside "eat 2 chicken legs", which accepts the displayed count and plural.
- Forest and farm text has several typos. The tattoo check says "sleve" and "tatoo", Mythin’s sign says "conatacts", and the goblin captain is "horifying".
- The magic acorn cleared 30 poison and fully restored HP. The only effect shown by buffs afterward was "heal". It was hard to tell what had cured the poison or how much healing remained.
- Partial pickup worked in the pasture. With 20 sides of meat present, Wren took one and stopped at 29.795/30. The barnyard had accumulated 28 chicken legs, and several hens entered from nowhere after the goblins fell.
- Pawn shop convenience idea. Selling nine different loot stacks took nine pawn commands and nine separate quantity answers, including for single items. A way to sell selected stacks together would save time.
- Reloading the browser at the barnyard restored the exact saved prompt without returning to the title. Input occasionally stalled mid-command in the automated browser, including after "cast po". Cause unclear.
- Eldin training correction. From Proficient to Adept Powermaxout cost 4,200 XP and 244 GP at magic 36 as a spellcaster. Verified Adept in stats and saved.
- Wine retest at magic 36. One keg took BP from 140/140 to 180/140. The hp command confirmed it, buffs printed nothing, and the next combat prompt after walking to the hideout showed 140/140 before casting. The reason for the loss was unclear.
- A wandering wisp's scream in the Dark Forest says "siezing" instead of "seizing". It dealt 120 HP through Stone and Shield 56, while the preceding reaper hit cost only 2 HP through Shield 70. The defense breakdown against screams is unclear.
- Ziatos pursued Wren immediately on fleeing south and took three swings. Master Shield starts at 93 and costs 20 BP. Even with Stone, the six attacks before Adept Powermaxout fired were lethal on the first test.
- In battle "heal" reports "You pull yourself together and heal some!" but the simultaneous incoming attacks obscure the amount. Wren went from 138 HP and 52 SP to 132 HP and 45 SP after a blue fire hit on that turn. No way to separate healing from damage in the displayed totals.
- A full 140 BP Adept Powermaxout with magic 36 landed on Ziatos after a clean opening. Examine showed 1,611/2,100 HP. Wren had 45 HP left before examining. Single roll, not a damage cap.
- The northbound Path of Nod often chains combat across more than ten consecutive rooms. Pursuers can arrive before the first prompt after fleeing. Survival varies sharply with scorpion and mutant poison rolls. The red liquid killed Wren when tried at 40 HP and 29 poison.
- Starvation on North Road. East to the grocer returned "You are too weak!" at zero stamina and again after a 1/1 combat display. Wren entered after Bloodlust and an autoheal. Which change helped is unclear. At the grocer Wren spent 18 of 20 GP on a side of meat and reached 49/49 SP with just 21 HP left. Bloodlust showed "(1 turns)".
- Testing after Master Shield. Eldin says the spell is mastered. Three mindfulness lessons from 140 BP cost 40, 41 and 42 GP, leaving Wren at 155 BP. The cleric still reports "Boerdom Points".

- Pawn Shop asks "How many?" even for a single flail or shortsword. Repeated prompts slow down selling mixed loot.
- Mindfulness training shows "Procede", "Congradulations" and "Boerdom". Forest entrance shows "sleve" and "tatoo". Goblin captain appears as "Horifying".
- Wine follow-up for #105. A keg raised 215/215 to 255/215 through the next hp check. The sign promises full restoration. Both wine handlers add fixed amounts without a cap.
- Grocer quantity zero. Entering 0 for a keg reported a 0 GP purchase, added a keg to inventory and dropped gold from 57 to 0. Rest returned BP to 215/215.
- Path of Nod population growth confirmed. Wren encountered 20 opponents in two adjacent rooms, then another hedgehog arrived. Four enemy types added a random replacement and also returned themselves. Fixed future respawns to replace one for one. Existing populations unchanged. All five death/respawn tests pass.
- Wren save repair verified. Removed 97 excess Path of Nod enemies from 102, retaining one per original type and home. Kept 3,006 XP. Restarted with the replacement fix and survived a lone gogglebird at 6 HP.
- Post-fix southbound Path of Nod crossing had four separate solo encounters, with no growing crowd. Dark Forest text typos include "dendelion" and "siezing". Ziatos can move south ahead of a fleeing Wren and immediately attack again. This makes retreat unusually costly.
- Balance question: Bloodlust let Wren pick up additional loot, then walk to the pawn shop as the spell expired. Inventory showed 41.25/30. The pickup limit works, but travel remains possible after losing the strength bonus.
- Dark Forest combat text: a wandering wisp was described as having limbs severed by the axe of the cat. Bloodlust also displays "(1 turns)" on its final turn.
- Shield and Bloodlust charged BP on recast but kept the decayed buff. Fixed both to refresh without stacking. Bloodlust now rejects zero-duration or weaker replacement casts before charging BP. Regression tests cover both spells.

- Dark Forest navigation was confusing. Identical bends made separate goblin encounters look like a forest reset. The goblin was listed on arrival, whereas the wandering wisp explicitly entered from the west. No duplicate spawn confirmed.
- After Ziatos, the fairy sprite scene says "apears" and "Congradulations". The hint disappears automatically and explicitly suggests taking a screenshot.
- Path of Nod with Ring of Time equipped. Bandit joined a gogglebird fight. After the bird died, the screen stopped at 140 exp with no prompt for several seconds. Enter advanced to "Bandit continues the attack!" Check whether the pause requires input.
- Possible missing reward. After Ziatos, the sprite printed <received magic acorn>. Wren was over capacity. After saving, reloading and reaching the pawn shop, two inventory checks showed no acorn. No acorn was used or sold. Check the grant and save/load. Also, inventory returned What? while i worked.
  - Confirmed in src/scenarios/A2D/characters.ts. The post-Ziatos sprite prints the receipt at line 4958 without granting anything. The fairy queen calls giveItem at line 2781. The sprite needs the same grant. Wren has not received a replacement.
  - Fixed the sprite grant before the receipt. Regression test verified zero acorns before the fix and exactly one afterward with a full pack. Existing saves unchanged.
- Reproduced silent wait between clubmen and at all three target transitions in the hideout. Enter resumed combat each time. Displayed SP dropped one at each transition before a visible swing. Check stamina accounting. Ring of Time timing itself looked correct. The merchant attacked on Wren swings 2, 4, 6 and 8 of 9 across four targets.
- Fixed distant gogglebird blue fire leaking into pawn shop output. Both local and remote damage tested. Target switching pause confirmed to be an explicit getKey regardless of ring.
- After Ziatos, the general says the gates are locked. Eastern Gatehouse showed Open Gates and Wren walked out east. Check whether the siege dialogue is premature.
- The training sign at Ieadon's House still invites "train stamina" in his absence. Command returns "What?" with only the general present.
- Fixed remembered orc hostility overriding the emissary pass. Replayed from Grobin Gates without paying. Both dark angels stood down and Wren reached Main Street with all 761 GP. Confirmed automatic greeting and escort. Full ration restored the cap to 50 but only filled SP to 45/50 when hungry despite the sign promising all SP.
- Fixed "drop 4 clubs" treating the entire argument as a name. Added tests for counts, room stacks and invalid quantities.
- After accepting command, Grogren still asks the player to talk to Blobin for the mission. The emissary promised a weapon, but only the troops and gryphon were apparent at the stronghold.
- Critical. On reloading the Orcish Stronghold after accepting command, the amazon, two behemoths and gryphon remained behind when Wren went west. Returning east and talking to Blobin produced both NOW GET BACK TO BATTLE and victory over the entire army in one conversation. Wren has not fought the army or collected Arach’s sword. Do not count this as completion.
- East Road fight after siding with Grobin. Switching from a defeated soldier to an Ierdale general printed "undefined has turned against you!" Also 11 soldier weapons shown as "claymoores" rather than claymores.
- Grocer allowed buying six full rations while carrying 31.425 against a 16.458 limit. Possibly intentional for food. First ration when faint from hunger left 18/72 SP, another left 47/75.
- Critical after legitimate turn-in. Arach defeated, 22 soldiers and two generals killed, mighty excalabor carried. Blobin confirms victory without a refusal. Ieadon steps from shadows text, four extra passive orcs, no Ieadon in look or adjacent barracks. Talk says absent. Attack returned to prompt. Preserved pre-dialogue save.
- Fixed Blobin victory fallthrough while Arach lives and started the four scripted attackers. Six Grobin tests passed. In a crowded room the usual faction defense also brings bystanders into the fight. Blobin repeatedly appears as a target despite refusing combat.
- Ierdale security guards still call Colonel Arach for help after his death.
- Mighty Excalabor equipped and no hunger penalty listed. Outside combat max SP was 50 and carry limit 25. Combat showed 100 max SP. Check whether the sword bonus is intentionally combat-only.
- During the stronghold ambush defeated behemoths still appear in the list of continuing attackers. Ieadon can kill Wren before a prompt while Wren targets a soldier.
- Victory confirmed. Wren defeated Ieadon with 255 BP Powermaxout, equipped his ring and saved with the glory blade. The victory callback enables saving but never sets the ieadon flag. Gerard still recommends a hang glider. His sign advertises a portal detector for 265 GP, but list, buy portal detector and buy telescope all return What? No shop interaction or detector use implemented.
- Critical. Isolated Eastern Gatehouse test with observer elsewhere confirmed reciprocal NPC damage for both the captain siege and Blobin escort placed with guards. Extended escort combat exhausted the test heap. Seed 42 exceeded 1,000 fight calls by tick 10. Security guard call_help (characters.ts:1475) and escort onAttack call_help (3280) recursively re-enter fight (character.ts:558). The short test caps calls to contain this. No fix applied.
  The temporary harness was removed because detached combat continued after the assertions passed. Full-map runs timed out. The escort was positioned at the gate for the isolated test, so its travel from Grobin remains unverified.
  Fixed reinforcement recursion. Siege and escort now complete 300 simulated ticks with mutual damage, casualties and an isolated observer. Remote reinforcements check the target at the destination. Regression tests in src/tests/orc-battle.test.ts use no combat cap.
- Passive full-map siege after reinforcement fix. Fresh world with Biadon mobilization and captain turn-in, observer isolated, 36 defenders vs 21 invaders, seeds 7919 times 1 through 10. Ierdale eliminated the invaders 8 times by ticks 351–580. Arach survived all ten and the captain died in all ten. Possible stalled invasion at 2500 ticks. Seed 47514 left 12 idle invaders on East Road and 2 at Eastern Gatehouse, seed 55433 left one idle orcish soldier on Beet Street. Small contact test with Blobin escort lost all 100 against Arach, captain and two guards.
- Confirmed room-capacity deadlocks replaying both seeds. Tick 500–2500 seed 47514 orcs queue east into full East Road 95.1 and 95.2, idle troops hold spaces. Seed 55433 last orc in 305 queued north into room 10 at 5/5 for 1973 observations. Blocked go retries before assist can revalidate its target. Also saw duplicate orcish_soldier IDs during breach.
  Fixed hostile entry for route planning and movement. Replayed full-map seeds 47514 and 55433 with the observer isolated. All 21 invaders died by ticks 201 and 220 respectively. Ordinary capacity limits, departure checks and existing player size remain unchanged.
- Fixed three high-priority issues. NPC IDs remain reserved during travel, generated counters persist and duplicate legacy IDs are reassigned on load (first claimant keeps the old ID). NPCs retry three times before detouring or abandoning a route. Invalid assist orders expire en route. Escorts follow until military contact, then hunt reachable Ierdale defenders and occupy the center or its approaches when full. The two formerly blocked full-map battles finished at 242 and 382 ticks with 21 unique attackers. A separate saved-squad test verified occupation after the player killed the last guard.
  Void test. Debug entry fails in spawnArea because the_void returns a plain object with adjacent {} instead of a Location with a Map. With a test-only Location template the maze had 38 rooms and no external exit. Removing the staging room loses Ieadon after his departure. Before departure he appeared at the end but did not initiate combat.
  Fixed Void generation, preserved Ieadon through the transition, enabled jump void from the treehouse platform with a carried hang glider, and fixed southwest movement. Verified automatic combat at the end with both fresh and reloaded mazes. No return path or glider shop added.

### Endgame follow-up

- Ieadon now sets the victory flag for player and pet kills. The Void blocks saves throughout, including after victory. A Glowing Portal appears in the final room after victory. Both portal commands return the party to the Center of Town. The ring goes directly to the player and must be carried or worn to leave. Collect any other loot before leaving. The portal is one-way.
- Both glider shops charge 350 GP. Both signs and sales require Ierdale victory and no commitment to Blobin. The first successful climb unlocks repeat climbs without another challenge.
- Ierdale victory triggers at fifteen invading casualties, counting all units in the invasion. The retreat ends combat and sends survivors home. Verified on the full map with Cradel's gate open.
- Blobin requires Arach's Mighty Excalabor, carried or equipped. Surrender transfers it to Blobin. Refusal keeps the sword and changes the betrayal dialogue. Both paths lead to the four fighters and then Ieadon. The instruction to kill every soldier and general still exceeds the actual requirement.
- Fixed. The pawn shop refuses the Gigasarm until the captain accepts the report and Excalabor until the player answers Blobin's sword demand.
- Fixed for new purchases. Both shops withhold gliders until Ierdale victory. A glider already owned on an older save still works.
- Shop audit. Gerard advertises a telescope and camera. The doo-dad man advertises a rod and wishbone. Neither vendor sells those items. Fixed composite bow stock in new and saved games. The blacksmith accepts both chainmail and chain mail. Both pet stores now buy named pets at half price. Prokon still lacks list and pet purchases. The pawn shop lacks its advertised list.
- Scarecrow Land. From the southwest garden walk north/south three times, then west. The east exits reset the route. After Ieadon both Gerard and the doo-dad man sell a reusable portal detector for 265 GP. It compares each exit with the shortest path back. Tested legacy garden and victory saves.
- Fixed #85. In all four training rooms and Eldfarl's office, list now uses the same command as read sign. Verified the output in each room.
- Fixed #98. Hens, roosters and cows retry once a minute while any living goblin occupies their own respawn room. Existing food piles are unchanged.
- Fixed #09. Eat, drink, use and custom item commands work on room items. Counted meals use inventory first, then the floor stack. Failed earth potion use preserves the item.
- Fixed counted pickup. get 2 clubs takes up to two, limited by stock and carrying capacity.
- Fixed #10. Between combat targets, press any key... appears temporarily on the bottom row. Verified dismissal, scrollback and full-screen rendering in a simulated client.
- Fixed #108. Starvation damage uses the same equipment-adjusted stamina cap as its onset. Verified zero damage at the threshold and one HP one point beyond it, with and without the Ring of Nature.
- Fixed sleep clearing unrelated command restrictions. Verified save locks, explicit re-enables, new restrictions, repeated sleep and serialized reload.
- Fixed #89. Healing a pet by name, type or alias now gives the veterinary message without self-healing or spending stamina.
- Onboarding audit. The starting sign points to help, which advertises fight rather than the registered attack command. Setup promises assistant on/off but neither command is registered. Help omits read sign, use, wear, pets, buffs, ready, shoot and targeted casting. First-use equipment and left attack hints compare against missing counters and may never fire.
- Fixed onboarding commands. Fight and inventory now match attack and i, assistant on/off work, and help covers gear, aimed spells, pets, buffs, trading and training on one screen.
- Added explicit short names for characters and monsters, including captain, child, doo-dad and scorpion. Shared aliases still select the first match, with exact names taking priority.
- Fixed equipment, offhand and newbie hints, checked for a living colonel, prioritized combat advice and spaced repeat hints by two intervening assistant checks.
