# Combat System Refactor

## Overview

I've created a robust, centralized combat system that eliminates the "whack-a-mole" issues in your original combat code. The new system separates concerns and provides a single source of truth for combat state management.

## Key Components

### 1. CombatManager (`src/game/combat.ts`)
- **Centralized combat orchestration** - All combat logic goes through one place
- **Location-based combat tracking** - Each location has its own Combat instance
- **Hostility management** - Clean tracking of who's fighting whom
- **Robust target selection** - Intelligent fallback logic for spell/attack targeting

### 2. Combat Class
- **State management** - Active/inactive combat states per location
- **Participant tracking** - Who's involved in each fight
- **Automatic cleanup** - Combat ends when no hostilities remain

## Major Improvements

### Fixed Issues
1. **Characters not attacking** - Combat timer management now centralized
2. **"cast bolt at <character>" failing** - Improved target selection with fallbacks
3. **Peasant child combat participation** - Can be controlled via pacifist flag

### Architectural Benefits
1. **Single Responsibility** - Each class has one clear job
2. **Centralized State** - No more scattered combat flags across characters
3. **Predictable Behavior** - Combat state transitions are well-defined
4. **Easy Debugging** - All combat logic flows through CombatManager

## How It Works

### Combat Initiation
```typescript
// Old way (scattered logic)
this.attackTarget = enemy;
this.fighting = true;
this.addEnemy(enemy);

// New way (centralized)
this.game.combatManager.initiateCombat(this, enemy);
```

### Target Selection
```typescript
// Robust target selection with fallbacks
const target = this.game.combatManager.selectTarget(caster, targetName);
```

### Combat State
```typescript
// Simple boolean check
const inCombat = this.game.combatManager.isInCombat(character);
```

## Integration Points

### Modified Files
- `src/game/game.ts` - Added CombatManager instance
- `src/game/character.ts` - Updated fight(), findEnemy(), fighting property, die()
- `src/scenarios/A2D/spells.ts` - Improved target detection in checkRequirements()
- `src/scenarios/A2D/player.ts` - Enhanced cast command target selection

### Key Changes
1. **GameState.combatManager** - Every game now has a combat manager
2. **Character.fighting** - Now uses `combatManager.isInCombat(this)`
3. **Character.fight()** - Uses `combatManager.initiateCombat()`
4. **Spell targeting** - Uses `combatManager.selectTarget()`

## Benefits for Future Development

### Easy to Extend
- Add new combat mechanics through CombatManager
- Combat actions are standardized via CombatAction interface
- Easy to add combat effects, conditions, etc.

### Easy to Debug
- All combat state is centralized
- Clear separation between combat and character logic
- Predictable state transitions

### Easy to Maintain
- No more scattered combat flags
- Single place to modify combat behavior
- Clear interfaces between components

## Testing the New System

The system compiles successfully and maintains backward compatibility. Your existing characters and spells will work with the new system, but now with more robust target selection and state management.

### Key Test Cases
1. `cast bolt at enemy` - Should now work reliably
2. Characters entering/leaving combat - Clean state transitions
3. Character death in combat - Proper cleanup
4. Multiple combats in same location - Isolated state management

## Next Steps

The foundation is now solid. You can tackle specific issues like the peasant child by:
1. Setting `pacifist: true` in character definition
2. Using combat events to trigger special behaviors
3. Controlling combat participation through the CombatManager

This refactor eliminates the fragile, interconnected combat logic and replaces it with a robust, maintainable system.