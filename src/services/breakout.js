/* Sector 0 — The Breakout
 *
 * A scripted, hand-authored prologue that replaces the legacy auto-tutorial
 * for first-time players. Five short combats, each one a multi-beat
 * teaching sequence (intro → spotlight intent → spotlight die → wait for
 * action → spotlight next → resolve). On completion the player is granted
 * the Cellkey Shard relic and dropped into Sector 1 with their selected
 * class.
 *
 * Sequence model
 * --------------
 * Each room declares a `sequence: [...]` of beats. Each beat is:
 *   {
 *     story:   warden voice (one-line lore framing, optional)
 *     action:  imperative instruction (the one-liner the player obeys)
 *     sub:     vibrating red "system bulletin" line (optional)
 *     spot:    spotlight target ('enemy' | 'enemy_intent' | 'player' |
 *              'die:attack' | 'die:defend' | 'die:mana' | 'die:minion' |
 *              'die:signature' | 'reroll' | 'end_turn' | null)
 *     wait:    advancement trigger ('tap' | 'die_used' |
 *              'die_used:attack/defend/mana/minion/signature' |
 *              'reroll' | 'enemy_turn' | 'enemy_dies' | null)
 *     autoMs:  optional auto-advance after N ms regardless of wait
 *   }
 *
 * The controller runs beats in order. When a beat's `wait` condition is
 * met (Game calls Breakout.notify(event, data)), it advances. The final
 * beat usually waits for `enemy_dies` so the room ends with the kill.
 *
 * Design intent
 * -------------
 *   - Story-framed: the Warden narrates each room. New players get the
 *     premise (you are an organic consciousness imprisoned inside the
 *     Panopticon) before they ever face a real enemy.
 *   - Per-class fantasy: Room 3 is class-specific — forced dice + scripted
 *     enemy behaviour are tuned so each class's signature ability is the
 *     star of its own teaching beat.
 *   - Cannot lose: takeDamage clamps to 1 HP while in BREAKOUT. Failures
 *     don't end the run; the Warden just ribs the player.
 *   - Skippable: any player who has already completed the breakout
 *     (mvm_breakout_done === '1') gets a single "RELIVE" / "SKIP" option
 *     on entry instead of the full play.
 *
 * Architecture
 * ------------
 * Runs on the existing combat engine (Enemy, dice pipeline, intents). The
 * service installs scripted overrides on Game (`_breakoutForcedDice`,
 * `_breakoutScript`) and the combat code reads them ONLY when state is
 * STATE.BREAKOUT. After the Cage Guardian dies we grant the relic, set
 * the persistence flag, and hand off to changeState(STATE.MAP) so the
 * normal run flow resumes — the player keeps their class, their relic,
 * and a freshly-rolled run map.
 */

import { CONFIG, STATE, DICE_TYPES, PLAYER_CLASSES, UPGRADES_POOL } from '../constants.js';

// ────────────────────────────────────────────────────────────────────
// STORYBOARD GLYPHS
// ────────────────────────────────────────────────────────────────────
// Inline SVG line-drawings stamped at the centre of each storyboard
// slate. 60x60 viewBox; CSS handles colour + glow + float animation.
// One glyph per room; each is a simple silhouette of the threat the
// player is about to face — drone, sentry, blade, glitch-X, warden
// seal — so the slate reads as a "wanted poster" / dossier file.
const GLYPHS = {
    drone:        '<svg viewBox="0 0 60 60"><circle cx="30" cy="32" r="13"/><circle cx="30" cy="32" r="5"/><path d="M10 22 L18 26 M50 22 L42 26 M30 14 L30 18 M30 50 L30 54"/></svg>',
    hive:         '<svg viewBox="0 0 60 60"><circle cx="30" cy="30" r="14"/><circle cx="30" cy="30" r="3" fill="currentColor" stroke="none"/><path d="M16 16 L8 8 M44 16 L52 8 M16 44 L8 52 M44 44 L52 52 M30 4 L30 12 M30 48 L30 56 M4 30 L12 30 M48 30 L56 30"/></svg>',
    crest:        '<svg viewBox="0 0 60 60"><path d="M30 8 L48 18 L48 34 L30 52 L12 34 L12 18 Z"/><path d="M30 18 L30 38 M22 28 L38 28"/></svg>',
    glitch:       '<svg viewBox="0 0 60 60"><path d="M14 14 L46 46 M46 14 L14 46"/><path d="M8 30 L20 30 M40 30 L52 30 M30 8 L30 20 M30 40 L30 52"/></svg>',
    seal:         '<svg viewBox="0 0 60 60"><circle cx="30" cy="30" r="20"/><circle cx="30" cy="30" r="10"/><path d="M30 12 L30 48 M12 30 L48 30 M16 16 L44 44 M44 16 L16 44"/></svg>'
};

// ────────────────────────────────────────────────────────────────────
// ROOM SCRIPTS
// ────────────────────────────────────────────────────────────────────
//
// Each entry defines one breakout room. Fields:
//   id        — short tag for analytics + diag
//   teaches   — single-sentence summary (developer-facing)
//   enemy     — { name, hp, dmg } passed into the Enemy constructor
//   intents   — turn-by-turn enemy intent queue. Cycles if combat
//               outlasts the script (shouldn't, but defensive).
//   diceFn    — receives (classId) and returns the forced hand. Lets
//               Room 3 deliver per-class signature dice. If null, the
//               normal hand is rolled (used for the boss room so the
//               player practises real combat).
//   warden    — narration steps shown over the room: { story, action }.
//               { story } prints in the Warden's voice; { action }
//               tells the player what to do.
const ROOMS = [
    // ──────────────────────────────────────────────────────────────
    // ROOM 1 — FIRST STRIKE
    // Mechanics: attack + defend
    // Compact drone, telegraphed strike, player learns the basic
    // "swing then guard" rhythm. Hand starts mixed so the player
    // has to figure out which die goes where.
    // ──────────────────────────────────────────────────────────────
    {
        id: 'first-strike',
        teaches: 'attack + defend basics, intent reading',
        enemy: {
            name: 'SURVEILLANCE DRONE',
            hp: 21,
            dmg: 5,
            shape: 'drone',
            radius: 70
        },
        intents: [
            { type: 'attack', val: 5, label: 'STRIKE 5' }
        ],
        diceFn: (classId) => {
            const cd = classDice(classId);
            return [cd.defend, cd.attack];
        },
        storyboard: {
            tag: 'PRISON BLOCK 7 · CELL 14',
            title: 'BREATHING DETECTED',
            body: 'You wake up inside a holographic cell. A surveillance drone hovers at the bars and locks on. It will strike next turn. Read its intent and decide: shield first, or burn it before it fires.',
            glyph: 'drone'
        },
        sequence: [
            {
                story: 'The red icon above its head is its INTENT. What it will do next turn.',
                action: 'STRIKE 5 means the drone will deal 5 damage to you next turn.',
                sub: 'INTENT TELEMETRY ENABLED',
                spot: 'enemy_intent',
                wait: 'tap'
            },
            // ── ATTACK QTE TEACHING ──
            // Two-beat split: a "tell" (tap-advance) explaining the
            // timing ring, then a "do" (drag the die) so the player
            // reads the rule before the action happens.
            {
                story: 'When you ATTACK, a TIMING RING appears on the target.',
                action: 'Tap anywhere when the ring reaches the INNER TIMING BAND. PERFECT timing = CRITICAL HIT (+60% damage).',
                sub: 'TIMING PROTOCOL · CRITICAL WINDOW',
                spot: 'enemy',
                wait: 'tap'
            },
            {
                story: 'Drag the ATTACK die now. Tap anywhere as the ring reaches its inner timing band.',
                action: 'Drag the ATTACK die ONTO the drone.',
                sub: 'OFFENSIVE PROTOCOL · STRIKE AUTHORIZED',
                spot: 'die:attack',
                wait: 'die_used:attack'
            },
            // ── DEFEND TEACHING ──
            {
                story: 'SHIELD adds Shield Points. They absorb the next hit before HP.',
                action: 'Drag the SHIELD die ONTO YOURSELF (the player at the bottom).',
                sub: 'DEFENSIVE PROTOCOL · ARMOUR ACTIVE',
                spot: 'die:defend',
                wait: 'die_used:defend'
            },
            // ── DEFEND QTE / PARRY TEACHING ──
            // Read this BEFORE pressing END TURN so the player is
            // primed to tap when the parry ring appears. The defend
            // QTE only fires during the enemy phase.
            {
                story: 'When you END TURN, the drone will strike. A RING will appear ON YOU.',
                action: 'Tap anywhere at the INNER TIMING BAND to PARRY. It halves the hit and counterattacks.',
                sub: 'PARRY PROTOCOL · COUNTER-WINDOW',
                spot: 'player',
                wait: 'tap'
            },
            {
                story: 'Press END TURN now. Watch the parry ring on yourself, then tap anywhere at the timing band.',
                action: 'Press the END TURN button on the right.',
                sub: 'YIELD TO ENEMY · STAY ALERT',
                spot: 'end_turn',
                wait: 'enemy_turn'
            },
            // ── FINISH ──
            {
                story: 'Now finish the drone.',
                defenceFeedback: true,
                action: 'ATTACK to finish. Time the ring again for a critical kill.',
                sub: 'TARGET DEGRADED · TERMINATE',
                spot: null,
                wait: 'enemy_dies'
            }
        ]
    },

    // ──────────────────────────────────────────────────────────────
    // ROOM 2 — HIVE FRAGMENT
    // Mechanics: mana economy + minion summon + multiple targets
    // The fight has the boss enemy AND a swarmling that spawns on
    // turn 2. Player has [mana, minion, attack] dice — has to spend
    // mana to charge a Wisp, then chain attacks across two enemies.
    // Larger spider-shape enemy reads as bigger threat than room 1.
    // ──────────────────────────────────────────────────────────────
    {
        id: 'hive-fragment',
        teaches: 'mana spend + minion summon + multi-target',
        enemy: {
            name: 'HIVE FRAGMENT',
            hp: 33,
            dmg: 4,
            shape: 'spider',
            radius: 90
        },
        intents: [
            // Order matters: SPAWN BROOD on turn 1 so the icon the player
            // reads in beat 0 (intent telegraph) matches the narration
            // ("the hive will summon a minion this turn"). After it
            // spawns the brood, both the parent and the minion attack.
            { type: 'summon', val: 0, label: 'SPAWN BROOD' },
            { type: 'attack', val: 4, label: 'STRIKE 4' },
            { type: 'attack', val: 4, label: 'STRIKE 4' }
        ],
        diceFn: (classId) => {
            const cd = classDice(classId);
            return [cd.mana, cd.minion, cd.attack];
        },
        storyboard: {
            tag: 'CORRIDOR · NESTING SHAFT',
            title: 'HIVE FRAGMENT',
            body: 'The drone\'s death rouses something deeper. A hive-fragment crawls from a service shaft. Armoured legs, a swarmling already breaking out of its underbelly. Plant a minion of your own; let it eat the brood while you strike the parent.',
            glyph: 'hive'
        },
        sequence: [
            {
                story: 'The hive\'s intent is SPAWN BROOD. When you end your turn it will summon a minion of its own.',
                action: 'Read the intent. You will face two enemies soon.',
                sub: 'INFESTATION INCOMING',
                spot: 'enemy_intent',
                wait: 'tap'
            },
            {
                story: 'MANA dice charge your reserves for paid skills. Your class signature costs no mana.',
                action: 'Drag the MANA die ONTO YOURSELF. Watch your mana pip fill.',
                sub: 'MANA STREAM · ELEVATED',
                spot: 'die:mana',
                wait: 'die_used:mana'
            },
            {
                story: 'MINION dice summon a minion on your side. It absorbs hits and attacks back.',
                action: 'Drag the MINION die ONTO empty space.',
                sub: 'MINION DEPLOYMENT AUTHORIZED',
                spot: 'die:minion',
                wait: 'die_used:minion'
            },
            {
                story: 'The hive is the threat. Strike the parent before the brood arrives.',
                action: 'Drag ATTACK ONTO the hive (top of screen).',
                sub: 'TARGET PRIMARY: HIVE PARENT',
                spot: 'die:attack',
                wait: 'die_used:attack'
            },
            {
                story: 'End the turn. Your minion will fight while the hive spawns its brood.',
                action: 'Press END TURN. Your ally gets a short timing prompt: Perfect +30%, Good +10%, rounded up. A miss keeps base damage.',
                sub: 'TURN PHASE · MINION DEPLOYED',
                spot: 'end_turn',
                wait: 'enemy_turn'
            },
            {
                story: 'Multiple enemies on the field. ATTACK dice can target either one.',
                action: 'Finish the hive and brood. Short defensive prompts block hostile minions: Perfect prevents the hit; Good reduces it.',
                sub: 'CLEANUP PROTOCOL ACTIVE',
                spot: null,
                wait: 'enemy_dies'
            }
        ]
    },

    // ──────────────────────────────────────────────────────────────
    // ROOM 3 — GLITCH CIPHER
    // Mechanics: status effects (Weak debuff) + parry timing on a
    // heavy strike. The cipher applies WEAK to the player on its
    // first action (50% damage cut), then loads a heavy strike on
    // turn 2 that the player has to parry. Player has a 3-die hand
    // including a defend so they can buffer the heavy hit.
    // ──────────────────────────────────────────────────────────────
    {
        id: 'glitch-cipher',
        teaches: 'status effects + parry timing',
        enemy: {
            name: 'GLITCH CIPHER',
            hp: 39,
            dmg: 12,
            shape: 'spider',
            radius: 95
        },
        intents: [
            { type: 'frost_aoe', val: 4, label: 'CIPHER WAVE', isAOE: true },
            { type: 'attack', val: 12, label: 'EXECUTE 12' }
        ],
        diceFn: (classId) => {
            const cd = classDice(classId);
            return [cd.defend, cd.attack, cd.mana];
        },
        storyboard: {
            tag: 'DATA-VAULT 9',
            title: 'GLITCH CIPHER',
            body: 'A cipher unit phases out of the wall. Half-corrupted, half-spider. Its first move applies WEAK (you deal 50% less damage). Its second is an EXECUTE-class strike. Time the parry on the heavy swing.',
            glyph: 'glitch'
        },
        sequence: [
            {
                story: 'CIPHER WAVE applies the WEAK status. Your damage drops 50% for two turns.',
                action: 'Status icons appear above your HP bar. Long-press one for details.',
                sub: 'STATUS DECAY · WEAK INCOMING',
                spot: 'enemy_intent',
                wait: 'tap'
            },
            {
                story: 'SHIELD blunts the wave damage. The WEAK debuff still applies.',
                action: 'Drag the SHIELD die ONTO YOURSELF, then end turn.',
                sub: 'STATUS RESIST · DEFENSIVE ACTIVE',
                spot: 'die:defend',
                wait: 'die_used:defend'
            },
            {
                story: 'End the turn. The cipher wave hits, then it loads EXECUTE 12.',
                action: 'Press END TURN.',
                sub: 'TURN PHASE · CYCLE',
                spot: 'end_turn',
                wait: 'enemy_turn'
            },
            {
                // v1.9.47 — split this synthesis beat into a defend phase
                // (spotlight on defend die, advances when the player
                // defends) and a strike phase (spotlight on attack die,
                // advances when the enemy dies). Previous single-beat
                // design left the defend spotlight stuck on the die for
                // the entire rest of the fight because the wait was
                // 'enemy_dies' — the spotlight never refreshed mid-beat.
                story: 'EXECUTE 12 incoming. Use what you learned. SHIELD up first.',
                action: 'Defend the EXECUTE. PARRY the ring on yourself.',
                sub: 'EXECUTE INCOMING · PARRY THE RING',
                spot: 'die:defend',
                wait: 'die_used:defend'
            },
            {
                story: 'Your defensive action is ready. The EXECUTE happens when you end the turn.',
                action: 'Press END TURN, then time the defensive ring.',
                sub: 'EXECUTE INCOMING',
                spot: 'end_turn',
                wait: 'enemy_turn'
            },
            {
                story: 'Now strike as WEAK fades from your own damage.',
                defenceFeedback: true,
                action: 'ATTACK to finish the cipher.',
                sub: 'COUNTER STRIKE · CLOSE THE GAP',
                spot: 'die:attack',
                wait: 'enemy_dies'
            }
        ]
    },

    // ──────────────────────────────────────────────────────────────
    // ROOM 4 — CLASS PROVING
    // Mechanics: the player's class signature die + signature kit
    // (heal, mana feedback, plate, armour pierce, tempo, summon).
    // Per-class data lives in CLASS_ROOM_3 below. Each class's
    // signature die is forced into the hand alongside their attack
    // and defend so the player sees the full class identity.
    // ──────────────────────────────────────────────────────────────
    {
        id: 'class-fantasy',
        teaches: 'class signature die + kit',
        // populated dynamically in roomFor() based on player class.
    },

    // ──────────────────────────────────────────────────────────────
    // ROOM 5 — CAGE GUARDIAN (boss)
    // Synthesis fight. Tank-shape, ×2 radius (visually hulking),
    // 4-intent rotation cycling on a queue. Real natural-roll dice
    // (forcedHand=null) so the player practises a real run hand
    // before they leave the prologue. The Warden's lieutenant.
    // ──────────────────────────────────────────────────────────────
    {
        id: 'guardian',
        teaches: 'synthesis — everything together',
        enemy: {
            name: 'CAGE GUARDIAN',
            hp: 120,
            dmg: 8,
            shape: 'tank',
            radius: 140,
            isBoss: true
        },
        intents: [
            { type: 'attack', val: 6, label: 'STRIKE 6' },
            { type: 'shield', val: 8, label: 'PLATING +8' },
            { type: 'attack', val: 10, label: 'EXECUTE 10' },
            { type: 'multi_attack', val: 4, hits: 2, label: 'BARRAGE x2' }
        ],
        diceFn: null, // real combat — natural roll
        storyboard: {
            tag: 'OUTER GATE · WARDEN\'S DOMAIN',
            title: 'CAGE GUARDIAN',
            body: 'The cell wall fractures. Light pours through the seams. The CAGE GUARDIAN steps through the breach. The Warden\'s lieutenant. Hulking, plated, slow but devastating. Use everything: shield through plating turns, strike through gaps, parry the executes.',
            glyph: 'seal'
        },
        sequence: [
            {
                story: 'The Guardian rotates four moves: STRIKE, PLATING, EXECUTE, BARRAGE.',
                action: 'Read its intent every turn. The icon tells you exactly what is coming.',
                sub: 'BOSS ENCOUNTER · CAGE GUARDIAN',
                spot: 'enemy_intent',
                wait: 'tap'
            },
            {
                story: 'You now roll a NATURAL HAND. The dice are class-mixed, not forced.',
                action: 'You can REROLL bad hands. Tap the dial on the left to cycle dice.',
                sub: 'REROLL ENABLED · TWO PER TURN',
                spot: 'reroll',
                wait: 'tap'
            },
            {
                story: 'Diamond pips above your HP track MOMENTUM. Combos, perfect parries and crits fill them.',
                action: 'At 6 pips, APEX READY appears. Your next attack deals x1.5 damage.',
                sub: 'MOMENTUM PROTOCOL · COMBO BONUS',
                spot: 'player',
                wait: 'tap'
            },
            {
                story: 'Free combat now. Shield the EXECUTE. Strike between PLATING turns.',
                action: 'Drop the Guardian. Use everything you have learned.',
                sub: 'CONTAINMENT BREACH · TERMINATE',
                spot: null,
                wait: 'enemy_dies',
                // Cage Guardian fight is the only room where the trailing
                // narration auto-hides — the boss takes many turns and
                // the panel was occluding the action through the whole
                // fight. Earlier teaching rooms keep their final text up
                // until the enemy actually dies (combats are short and
                // the player benefits from re-reading the instruction).
                hideAfterMs: 5000
            }
        ]
    }
];

// Per-class Room 4 — class proving. Each class gets a tuned encounter
// that puts their signature die front-and-centre alongside their base
// kit. The signature die is registered as DICE_TYPES.SIGNATURE by
// `_syncSignatureDie()` (called from _buildBreakoutCombat) so we can
// reference the literal 'SIGNATURE' key here. Per-class enemies have
// distinct shapes + radii so each fight reads visually different.
const CLASS_ROOM_3 = {
    bloodstalker: {
        // Bite (SIG_BLOOD_1) — 8 dmg + 3 heal. Enemy chosen so the
        // heal matters: HP-swap encounter where a normal attack
        // sequence would leave the player low.
        enemy:  { name: 'WOUNDED HUNTER', hp: 33, dmg: 7, shape: 'spider', radius: 80 },
        intents: [{ type: 'attack', val: 7, label: 'STRIKE 7' }],
        storyboard: {
            tag: 'BLOCK 7 · SHADOWED WING',
            title: 'WOUNDED HUNTER',
            body: 'A scout-unit limps through the corridor. Already bleeding from someone else\'s pass. The BITE die heals you for 3 every time it lands. The Bloodstalker\'s fantasy: trade HP and come out richer for it.',
            glyph: 'crest'
        },
        diceFn: (cd) => ['SIGNATURE', cd.attack, cd.defend],
        sequence: [
            {
                story: 'Your SIGNATURE die is gold. For the Bloodstalker, that is BITE.',
                action: 'BITE deals 8 damage AND heals you 3 HP every time it lands.',
                sub: 'BLOODSTALKER PROTOCOL · LIFESIPHON DETECTED',
                spot: 'die:signature',
                wait: 'tap'
            },
            {
                story: 'Drag BITE onto the hunter. Trade HP. And come out richer.',
                action: 'Cast BITE on the wounded hunter.',
                sub: 'TARGET: WOUNDED · LIFESIPHON ARMED',
                spot: 'die:signature',
                wait: 'die_used'
            },
            {
                story: 'Defend the strike, then finish the hunter.',
                action: 'SHIELD up. Then ATTACK to drop the kill.',
                sub: 'TERMINATE · BLEED DETECTED',
                spot: null,
                wait: 'enemy_dies'
            }
        ]
    },
    arcanist: {
        // Spark (SIG_ARC_1) — 6 dmg + 1 mana. Enemy with a small HP
        // pool but high damage so the mana-positive cycle matters.
        enemy:  { name: 'CORRUPTED PROCESS', hp: 27, dmg: 9, shape: 'drone', radius: 80 },
        intents: [{ type: 'attack', val: 9, label: 'CORRUPT 9' }],
        storyboard: {
            tag: 'DATA-VAULT 4',
            title: 'CORRUPTED PROCESS',
            body: 'Glyphs flicker against the wall. The SPARK die deals damage AND refunds a mana. The Arcanist\'s fantasy: every cast feeds the next. Strike, refill, strike again.',
            glyph: 'crest'
        },
        diceFn: (cd) => ['SIGNATURE', cd.defend, cd.mana],
        sequence: [
            {
                story: 'Your SIGNATURE die is gold. For the Arcanist, that is SPARK.',
                action: 'SPARK deals 6 damage AND refunds 1 mana every cast.',
                sub: 'ARCANIST PROTOCOL · MANA LOOP STABILIZED',
                spot: 'die:signature',
                wait: 'tap'
            },
            {
                story: 'Cast SPARK on the corrupted process. Watch the mana pip refill.',
                action: 'Drag SPARK onto the enemy.',
                sub: 'GLYPH IGNITION · CYCLING',
                spot: 'die:signature',
                wait: 'die_used'
            },
            {
                // v1.9.47 — split: defend phase advances the moment the
                // shield die lands so the spotlight does not linger on
                // the defend die through the rest of the fight.
                story: 'It will hit hard. Shield yourself before the strike.',
                action: 'SHIELD yourself, then end turn.',
                sub: 'PROTOCOL CYCLE · DEFEND',
                spot: 'die:defend',
                wait: 'die_used:defend'
            },
            {
                story: 'Block primed. Now chain another SPARK to close the kill.',
                action: 'Drag SPARK onto the corrupted process.',
                sub: 'COUNTER · GLYPH CHAIN',
                spot: 'die:signature',
                wait: 'enemy_dies'
            }
        ]
    },
    sentinel: {
        // Bash (SIG_SENT_1) — 10 shield + 4 dmg. Enemy is a multi-hit
        // turret so the shield gain matters: the BASH die is the
        // wall, not just a hit.
        enemy:  { name: 'BARRAGE TURRET', hp: 36, dmg: 4, shape: 'tank', radius: 95 },
        intents: [{ type: 'multi_attack', val: 4, hits: 3, label: 'BARRAGE x3' }],
        storyboard: {
            tag: 'CORRIDOR · BARRAGE LANE',
            title: 'BARRAGE TURRET',
            body: 'A wall-mounted turret loads a three-shot barrage. The BASH die grants shield AND deals damage. The Sentinel\'s fantasy: every swing is also a wall.',
            glyph: 'crest'
        },
        diceFn: (cd) => ['SIGNATURE', cd.defend, cd.attack],
        sequence: [
            {
                story: 'Your SIGNATURE die is gold. For the Sentinel, that is BASH.',
                action: 'BASH grants 10 SHIELD AND deals 4 damage in one play.',
                sub: 'SENTINEL PROTOCOL · KINETIC PLATING',
                spot: 'die:signature',
                wait: 'tap'
            },
            {
                story: 'Drag BASH onto the turret. The shield will eat the barrage.',
                action: 'Cast BASH first.',
                sub: 'TARGET: BARRAGE TURRET · WALL ARMED',
                spot: 'die:signature',
                wait: 'die_used'
            },
            {
                // v1.9.47 — split so the defend spotlight clears the
                // moment the shield die lands instead of sticking on
                // the die for the rest of the fight.
                story: 'Stack a second SHIELD die for the multi-hit barrage.',
                action: 'DEFEND for the chained strikes.',
                sub: 'BARRAGE INCOMING · PLATES STACKING',
                spot: 'die:defend',
                wait: 'die_used:defend'
            },
            {
                story: 'Plates stacked. End turn and weather the barrage; finish on the rebound.',
                action: 'End turn, then strike to drop the turret.',
                sub: 'WALL HOLDS · TERMINATE',
                spot: null,
                wait: 'enemy_dies'
            }
        ]
    },
    annihilator: {
        // Blast (SIG_ANNI_1) — 12 dmg, ignore shield. Enemy carries
        // shield so the armor-pierce reads.
        enemy:  { name: 'PLATED GUARD', hp: 27, dmg: 6, shield: 12, shape: 'tank', radius: 90 },
        intents: [{ type: 'attack', val: 6, label: 'STRIKE 6' }],
        storyboard: {
            tag: 'FOUNDRY ANNEX',
            title: 'PLATED GUARD',
            body: 'A guard-unit drops, plated to the eyes. Normal hits stop on the shield. The BLAST die ignores it entirely. The Annihilator\'s fantasy: armour is for other people.',
            glyph: 'crest'
        },
        diceFn: (cd) => ['SIGNATURE', cd.attack, cd.defend],
        sequence: [
            {
                story: 'Your SIGNATURE die is gold. For the Annihilator, that is BLAST.',
                action: 'BLAST deals 12 damage AND ignores enemy SHIELD entirely.',
                sub: 'ANNIHILATOR PROTOCOL · ARMOR PIERCING',
                spot: 'die:signature',
                wait: 'tap'
            },
            {
                story: 'The Plated Guard has 12 SHIELD. Normal hits stop on it. BLAST does not.',
                action: 'Drag BLAST onto the plated guard. It bypasses shield to damage HP.',
                sub: 'TARGET: PLATED · ARMOR BREACH AUTHORIZED',
                spot: 'die:signature',
                wait: 'die_used'
            },
            {
                story: 'Plate down. Finish it.',
                action: 'ATTACK to finish. SHIELD if it hits hard.',
                sub: 'PLATE NEUTRALIZED · TERMINATE',
                spot: null,
                wait: 'enemy_dies'
            }
        ]
    },
    tactician: {
        // Volley (SIG_TACT_1) — 7 dmg + 1 reroll next turn. Enemy
        // with two-turn structure so the next-turn reroll matters.
        enemy:  { name: 'PROTOCOL OFFICER', hp: 33, dmg: 5, shape: 'drone', radius: 80 },
        intents: [{ type: 'attack', val: 5, label: 'STRIKE 5' }],
        storyboard: {
            tag: 'COMMAND VESTIBULE',
            title: 'PROTOCOL OFFICER',
            body: 'A planner-unit reads the Tactician like a bad hand. The VOLLEY die deals damage AND grants a reroll next turn. The Tactician\'s fantasy: every move is also a setup for the next.',
            glyph: 'crest'
        },
        diceFn: (cd) => ['SIGNATURE', cd.defend, cd.attack],
        sequence: [
            {
                story: 'Your SIGNATURE die is gold. For the Tactician, that is VOLLEY.',
                action: 'VOLLEY deals 7 damage AND grants +1 REROLL next turn.',
                sub: 'TACTICIAN PROTOCOL · TEMPO LOOP',
                spot: 'die:signature',
                wait: 'tap'
            },
            {
                story: 'Cast VOLLEY now. The bonus reroll banks for your next hand.',
                action: 'Drag VOLLEY onto the protocol officer.',
                sub: 'TARGET: PROTOCOL · TEMPO ARMED',
                spot: 'die:signature',
                wait: 'die_used'
            },
            {
                // v1.9.47 — split so the defend spotlight clears as
                // soon as the shield die lands; the reroll + finish
                // phase runs without a stale die-highlight.
                story: 'Defend the officer\'s strike before they reset their plan.',
                action: 'SHIELD up.',
                sub: 'CYCLE STABLE · DEFEND',
                spot: 'die:defend',
                wait: 'die_used:defend'
            },
            {
                story: 'End turn, then use the bonus reroll to find the kill shot.',
                action: 'Reroll if the hand is dry, then ATTACK.',
                sub: 'TEMPO LOOP · TERMINATE',
                spot: null,
                wait: 'enemy_dies'
            }
        ]
    },
    summoner: {
        // Call (SIG_SUM_1) — summon a spirit + 4 dmg. Enemy is a
        // swarm-spawner so two minion bodies on the field is the
        // play.
        enemy:  { name: 'SWARM AGITATOR', hp: 33, dmg: 5, shape: 'spider', radius: 90 },
        intents: [{ type: 'attack', val: 5, label: 'STRIKE 5' }],
        storyboard: {
            tag: 'SACRED HOLLOW',
            title: 'SWARM AGITATOR',
            body: 'The cell wall thins around root-veins. The CALL die plants a spirit AND strikes. The Summoner\'s fantasy: never fight alone.',
            glyph: 'crest'
        },
        diceFn: (cd) => ['SIGNATURE', cd.minion, cd.attack],
        sequence: [
            {
                story: 'Your SIGNATURE die is gold. For the Summoner, that is CALL.',
                action: 'CALL summons a spirit AND deals 4 damage in one play.',
                sub: 'SUMMONER PROTOCOL · GROVE SIGNAL',
                spot: 'die:signature',
                wait: 'tap'
            },
            {
                story: 'Cast CALL on the agitator. A spirit appears beside you.',
                action: 'Drag CALL onto the swarm agitator.',
                sub: 'TARGET: AGITATOR · SPIRIT INBOUND',
                spot: 'die:signature',
                wait: 'die_used'
            },
            {
                story: 'Two on the field now. Your spirit fights with you.',
                action: 'MINION die plants another. ATTACK to finish.',
                sub: 'GROVE EXPANDING · TERMINATE',
                spot: null,
                wait: 'enemy_dies'
            }
        ]
    }
};

// Generic Room 3 fallback (in case classId is unknown).
const ROOM_3_FALLBACK = {
    enemy: { name: 'CELL CAPTAIN', hp: 27, dmg: 4 },
    intents: [{ type: 'attack', val: 4, label: 'STRIKE 4' }],
    diceFn: (cd) => [cd.attack, cd.attack],
    warden: [{
        story: 'Practise your signature. Land a clean two-strike.',
        action: 'Play both attack dice. Time the second so it crits.'
    }]
};

// Per-class flavour line played on completion of the Cage Guardian.
// Lines must avoid implying mid-run state (HP, shield, mana, modules,
// etc.) carries forward — the run starts fresh in Sector 1.
const CLASS_OUTRO = {
    bloodstalker: 'The hunter has the cage\'s scent now. Go finish what it started.',
    arcanist:    'The glyphs are older than the Warden. Sector 1 will feel them too.',
    sentinel:    'The Panopticon watches. Let it watch a wall it cannot break.',
    annihilator: 'You did not break the cage. You denied it ever existed.',
    tactician:   'Now you have data. The Panopticon hates patterns it didn\'t write.',
    summoner:    'The seedling escaped its plot. The grove is older than steel.'
};

// Per-class teaching beat for the player's class ability widget. Played
// in the Cage Guardian sequence so the player learns their class loop
// before leaving the prologue. Each entry is one beat; the controller
// inserts it at a fixed position in the boss sequence.
const CLASS_GLYPH_BEAT = {
    tactician: {
        story: 'TACTICS — your widget tracks 3 pips. Spend dice to fill.',
        action: 'When all 3 pips light, tap the widget to pick a bonus: REROLL, SHIELD, or DAMAGE.',
        sub: 'TACTICIAN PROTOCOL · TEMPO READY',
        spot: 'class_widget',
        wait: 'tap'
    },
    annihilator: {
        story: 'OVERHEAT — every die heats your reactor. Watch the meter.',
        action: 'Tap the widget in the YELLOW zone for x1.4 next attack, RED zone for an AoE blast.',
        sub: 'ANNIHILATOR PROTOCOL · CORE REACTIVE',
        spot: 'class_widget',
        wait: 'tap'
    },
    bloodstalker: {
        story: 'BLOOD POOL — damage you take fills it. The cost is the price.',
        action: 'Tap a tribute on the widget to spend HP for: REROLL, ATTACK + BLEED, or GRAND STRIKE.',
        sub: 'BLOODSTALKER PROTOCOL · TRIBUTE READY',
        spot: 'class_widget',
        wait: 'tap'
    },
    sentinel: {
        story: 'AEGIS PLATES: every 6 shield gained banks one plate.',
        action: 'At 3 plates, AEGIS primes automatically. It nullifies the next enemy attack, including its whole multi-hit chain.',
        sub: 'SENTINEL PROTOCOL · PLATING ACTIVE',
        spot: 'class_widget',
        wait: 'tap'
    },
    arcanist: {
        story: 'GLYPH CYCLE — Fire, Ice, Lightning rotate on your widget.',
        action: 'Tap the widget when your chosen glyph is lit. One activation per turn.',
        sub: 'ARCANIST PROTOCOL · GLYPH ATTUNED',
        spot: 'class_widget',
        wait: 'tap'
    },
    summoner: {
        story: 'SACRED GROVE — 4 plots below your dice. Each summon blooms a plot.',
        action: 'Tap a bloomed plot for a free Spirit. Fill the canopy for APEX (x2 minions).',
        sub: 'SUMMONER PROTOCOL · GROVE ATTUNED',
        spot: 'class_widget',
        wait: 'tap'
    }
};

// ────────────────────────────────────────────────────────────────────
// HELPERS
// ────────────────────────────────────────────────────────────────────

function classDice(classId) {
    const cls = PLAYER_CLASSES.find(c => c.id === classId);
    const cd = (cls && cls.classDice) || {};
    return {
        attack: cd.attack || 'TAC_ATTACK',
        defend: cd.defend || 'TAC_DEFEND',
        mana:   cd.mana   || 'TAC_MANA',
        minion: cd.minion || 'TAC_MINION'
    };
}

function roomFor(roomIdx, classId) {
    const r = ROOMS[roomIdx];
    if (!r) return null;
    if (r.id === 'first-strike') {
        const sequence = r.sequence.map(beat => ({ ...beat }));
        const defence = sequence.find(beat => beat.wait === 'die_used:defend');
        defence.action = 'Drag your DEFEND die ONTO YOURSELF (the player at the bottom).';
        if (classId === 'bloodstalker') {
            defence.story = 'SANGUINE PACT heals HP instead of adding shield. At full HP, overflow feeds your Blood Pool.';
        } else if (classId === 'annihilator') {
            defence.story = 'RICOCHET PLATE reduces incoming damage by 20% next turn instead of adding shield. Three stacks grant immunity.';
        }
        if (classId === 'sentinel') {
            sequence[4].action = 'Tap anywhere at the INNER TIMING BAND. Sentinel PERFECT timing blocks the incoming attack completely.';
        }
        return { ...r, sequence };
    }
    if (r.id === 'class-fantasy') {
        const spec = CLASS_ROOM_3[classId] || ROOM_3_FALLBACK;
        const cd = classDice(classId);
        return {
            id: 'class-fantasy',
            teaches: 'class signature mechanic',
            enemy: spec.enemy,
            intents: spec.intents,
            diceFn: () => spec.diceFn(cd),
            // Per-class spec carries its own storyboard so the player
            // gets context tuned to their class. Falls back to a
            // generic line if the class spec hasn't shipped one.
            storyboard: spec.storyboard || {
                tag: 'TRAINING WING',
                title: 'CLASS PROVING',
                body: 'A class-tuned encounter. Everything you have built into your dice answers this room.'
            },
            sequence: spec.sequence || [{
                story: 'Practise your class signature.',
                action: 'Use your dice to drop the enemy.',
                sub: '',
                spot: null,
                wait: 'enemy_dies'
            }]
        };
    }
    // Cage Guardian — splice in the per-class GLYPH/WIDGET teaching beat
    // before the free-combat outro. Player has already used their
    // signature die in Room 4; the Cage Guardian fight is the right
    // moment to teach their persistent class widget (Tactic Pips,
    // Overheat reactor, Sacred Grove, etc.) since they'll need it
    // for the rest of the run.
    if (r.id === 'guardian') {
        const glyphBeat = CLASS_GLYPH_BEAT[classId];
        if (!glyphBeat) return r;
        const seq = r.sequence.slice();
        // Insert just before the final free-combat beat (last beat).
        seq.splice(seq.length - 1, 0, glyphBeat);
        return Object.assign({}, r, { sequence: seq });
    }
    if (r.id === 'glitch-cipher' && ['bloodstalker', 'annihilator'].includes(classId)) {
        const sequence = r.sequence.map(beat => ({ ...beat }));
        for (const beat of sequence.filter(beat => beat.wait === 'die_used:defend')) {
            beat.story = classId === 'bloodstalker'
                ? 'SANGUINE PACT restores HP; it does not block the hit or prevent WEAK. Time the incoming ring as well.'
                : 'RICOCHET PLATE reduces incoming damage; it does not prevent WEAK. Time the incoming ring as well.';
            beat.action = 'Drag your DEFEND die onto yourself.';
        }
        return { ...r, sequence };
    }
    return r;
}

function isUnlockedDieType(type) {
    // Signature/special die types referenced in scripts may not be in
    // DICE_TYPES on every loadout (e.g. STALK belongs to bloodstalker).
    // Fall back to a base attack die if the script names a type the
    // current loadout doesn't actually have, so the rigging never
    // produces a black/empty die slot.
    return !!(DICE_TYPES && DICE_TYPES[type]);
}

function safeType(t, fallback) {
    return isUnlockedDieType(t) ? t : (fallback || 'TAC_ATTACK');
}

// ────────────────────────────────────────────────────────────────────
// CONTROLLER
// ────────────────────────────────────────────────────────────────────

// The first-launch path introduces one tool at a time. The original rooms
// remain available to existing run checkpoints and explicit classic replay.
const LESSON_CONTINUE_DELAY_MS = 650;

const STAGED_ROOMS = [
    {
        id: 'first-attack', title: 'Attack', features: ['attack'],
        enemy: { name: 'CELL LOCK', hp: 5, dmg: 0, shape: 'drone', radius: 90 },
        intents: [{ type: 'shield', val: 0, label: 'IDLE' }],
        diceFn: () => ['TAC_ATTACK'],
        sequence: [{
            story: 'The cyan figure below is you. The lock above is your target.',
            action: 'Drag the ATTACK die onto the lock.', spot: 'die:attack', wait: 'enemy_dies', play: ['attack']
        }]
    },
    {
        id: 'shield-and-turn', title: 'Shield and End Turn', features: ['attack', 'defend', 'endTurn'],
        enemy: { name: 'WATCH DRONE', hp: 10, dmg: 4, shape: 'drone', radius: 85 },
        intents: [{ type: 'attack', val: 4, label: 'STRIKE 4' }],
        diceFn: () => ['TAC_DEFEND', 'TAC_ATTACK'],
        sequence: [
            { story: 'The red 4 above the drone means it will attack for 4 when you end your turn.',
                action: 'Drag DEFEND onto yourself for 5 Shield.', spot: 'die:defend', wait: 'die_used:defend' },
            { story: 'Shield is ready. The drone acts before you get fresh dice.',
                action: 'Press END TURN.', spot: 'end_turn', wait: 'enemy_turn' },
            { story: 'Unused dice were replaced. Defend and end the turn any time you need a new hand.',
                action: 'Use ATTACK on the drone.',
                spot: 'die:attack', wait: 'enemy_dies', play: ['attack', 'defend'], freeTurn: true }
        ]
    },
    {
        id: 'optional-timing', title: 'Timing', features: ['attack', 'defend', 'endTurn', 'timing'],
        enemy: { name: 'TIMING SENTRY', hp: 16, dmg: 4, shape: 'drone', radius: 85 },
        intents: [{ type: 'attack', val: 4, label: 'STRIKE 4' }],
        diceFn: () => ['TAC_ATTACK', 'TAC_DEFEND'],
        sequence: [
            { story: 'A miss still hits. Perfect timing adds 60% damage.',
                action: 'Tap at the inner ring.', spot: 'enemy', wait: 'tap' },
            { story: 'You can practise without needing a Perfect result.',
                action: 'Drag ATTACK onto the sentry, then try the timing tap.', spot: 'die:attack', wait: 'die_used:attack' },
            { story: 'The enemy attack will show a defensive ring after End Turn.',
                action: 'Use DEFEND on yourself first.', spot: 'die:defend', wait: 'die_used:defend' },
            { story: 'Defensive timing reduces damage. Perfect timing also counterattacks.',
                action: 'Press END TURN, then try tapping the defensive ring.', spot: 'end_turn', wait: 'enemy_turn' },
            { story: 'A miss won’t stop the lesson. Defend and end the turn if you need fresh dice.', defenceFeedback: true,
                action: 'Finish the sentry with ATTACK.',
                wait: 'enemy_dies', play: ['attack', 'defend'], freeTurn: true }
        ]
    },
    {
        id: 'keep-and-reroll', title: 'Keep and reroll', features: ['attack', 'defend', 'endTurn', 'timing', 'reroll'],
        enemy: { name: 'JAMMED LOCK', hp: 10, dmg: 0, shape: 'drone', radius: 90 },
        intents: [{ type: 'shield', val: 0, label: 'IDLE' }],
        diceFn: () => ['TAC_ATTACK', 'TAC_DEFEND'], rerollTypes: ['TAC_ATTACK'],
        sequence: [
            { story: 'A tap keeps an unused die. Reroll changes the unused dice you have not kept.',
                action: 'Tap ATTACK to keep it. Don’t drag it yet.', spot: 'die:attack', wait: 'die_selected:attack' },
            { story: 'The kept ATTACK stays. This practice reroll will turn the other die into ATTACK.',
                action: 'Press REROLL on the left.', spot: 'reroll', wait: 'reroll' },
            { story: 'You now have two attacks. Kept dice can still be played.',
                action: 'Drag both ATTACK dice onto the lock.', spot: 'die:attack', wait: 'enemy_dies', play: ['attack'] }
        ]
    },
    {
        id: 'mana-and-skill', title: 'Mana and a paid skill',
        features: ['attack', 'defend', 'endTurn', 'timing', 'reroll', 'mana', 'skill'], startMana: 0,
        enemy: { name: 'SEALED TERMINAL', hp: 5, dmg: 0, shape: 'tank', radius: 90 },
        intents: [{ type: 'shield', val: 0, label: 'IDLE' }],
        diceFn: () => ['TAC_MANA', 'TAC_MANA', 'EARTHQUAKE'],
        sequence: [
            { story: 'Mana pays for skills. This Earthquake costs 2 Mana. You currently have none.',
                action: 'Drag one MANA die onto yourself.', spot: 'die:mana', wait: 'die_used:mana' },
            { story: 'You gained 1 Mana. The skill needs 2.',
                action: 'Use the second MANA die on yourself.', spot: 'die:mana', wait: 'die_used:mana' },
            { story: 'You have enough Mana. Earthquake spends 2 and damages every enemy.',
                action: 'Drag EARTHQUAKE onto the terminal.', spot: 'die:skill', wait: 'enemy_dies', play: ['earthquake'] }
        ]
    },
    {
        id: 'ally-and-apply', title: 'Your ally', features: ['attack', 'defend', 'endTurn', 'timing', 'reroll', 'mana', 'skill', 'minion'],
        enemy: { name: 'EXIT SENTRY', hp: 16, dmg: 3, shape: 'tank', radius: 90 },
        intents: [{ type: 'attack', val: 3, label: 'STRIKE 3' }],
        diceFn: () => ['TAC_MINION', 'TAC_ATTACK', 'TAC_DEFEND'],
        sequence: [
            { story: 'A Pawn fights automatically when you end your turn and can absorb enemy hits.',
                action: 'Drag MINION into the play area beside you.', spot: 'die:minion', wait: 'die_used:minion' },
            { story: 'Your Pawn is ready. You still control your own attack.',
                action: 'Use ATTACK on the sentry.', spot: 'die:attack', wait: 'die_used:attack' },
            { story: 'Prepare for the enemy phase.',
                action: 'Use DEFEND on yourself.', spot: 'die:defend', wait: 'die_used:defend' },
            { story: 'Your Pawn attacks first. Its short timing prompt offers a bonus, and a miss keeps its base damage.',
                action: 'Press END TURN and watch your ally act.', spot: 'end_turn', wait: 'enemy_turn' },
            { story: 'Summon another Pawn if yours falls. Defend before ending your turn.',
                action: 'Finish the sentry.',
                wait: 'enemy_dies', play: ['attack', 'defend', 'minion'], freeTurn: true }
        ]
    }
];

export const Breakout = {
    _game: null,
    _roomIdx: 0,
    _active: false,
    _wardenStep: 0,

    isActive() { return !!this._active; },
    currentRoomIdx() { return this._roomIdx; },
    totalRooms() { return this._staged ? STAGED_ROOMS.length : ROOMS.length; },
    isStaged() { return !!this._active && !!this._staged; },
    getProgress() {
        return this.isStaged() ? { v: 1, roomIndex: this._roomIdx, roomId: this._room?.id } : null;
    },
    allowsFeature(feature) {
        return !this.isStaged() || !!this._room?.features?.includes(feature);
    },
    _inputBeat() {
        return this._advancing || this._lessonActionPending || this._game?._saveProblem
            ? null : this._room?.sequence[this._beatIdx];
    },
    canSelectDie(die) {
        if (!this.isStaged()) return true;
        return !die.selected && this._inputBeat()?.wait === 'die_selected:' + this._game._dieSlot(die.type);
    },
    canUseDie(die) {
        if (!this.isStaged()) return true;
        const beat = this._inputBeat();
        const slot = this._game._dieSlot(die.type) || die.type.toLowerCase();
        return beat?.wait === 'die_used:' + slot || !!beat?.play?.includes(slot);
    },
    canEndTurn() {
        if (!this.isStaged()) return true;
        const beat = this._inputBeat();
        return beat?.wait === 'enemy_turn' || !!beat?.freeTurn;
    },
    canReroll() {
        if (!this.isStaged()) return true;
        return this._inputBeat()?.wait === 'reroll'
            && this._game.dicePool.some(die => !die.used && die.selected && die.type === 'TAC_ATTACK')
            && this._game.dicePool.some(die => !die.used && !die.selected);
    },
    rerollPool() { return this.isStaged() ? this._room.rerollTypes || this.forcedHand() : null; },

    /* Determine if a fresh player should play the breakout. Veterans who
     * have already cleared it once get a one-tap skip path; first-time
     * players walk all six rooms. */
    shouldOffer() {
        try { return localStorage.getItem('mvm_breakout_done') !== '1'; }
        catch (_) { return true; }
    },
    markComplete() {
        try {
            localStorage.setItem('mvm_breakout_done', '1');
            // Also mark the legacy first-run flag so the player doesn't
            // see the old auto-tutorial on their next run. The Breakout
            // covers everything that tutorial taught (and more).
            localStorage.setItem('mvm_first_run_done', '1');
        } catch (_) {}
    },

    /* Entry point. Called from selectClass after the player object is
     * built. Sets state + opens room 0. */
    start(game, options = {}) {
        if (this._active) return false;
        if (options.staged && game.player?.classId !== 'tactician') return false;
        this._game = game;
        this._staged = !!options.staged;
        const progress = options.progress;
        this._roomIdx = this._staged && progress?.v === 1 &&
            STAGED_ROOMS[progress.roomIndex]?.id === progress.roomId ? progress.roomIndex : 0;
        this._onProgress = options.onProgress;
        this._reportedProgress = null;
        this._onComplete = options.onComplete;
        game._stagedOnboarding = this._staged;
        this._wardenStep = 0;
        this._active = true;
        // Body class drives Breakout-only CSS — narration pane becomes
        // pointer-events: none so drag drops pass through to the
        // canvas, and warden subtext styling activates.
        try { document.body.classList.add('breakout-active'); } catch (_) {}
        try {
            game.changeState(STATE.BREAKOUT);
        } catch (_) {}
        // Tap-advance — beats with `wait: 'tap'` arm `_tapAdvanceArmed`
        // so any pointerdown anywhere on the screen advances. Listener
        // is installed once for the lifetime of the breakout, removed
        // in _finish/skip. Capture phase so it sees the event before
        // child handlers (the dice tray's drag handler will still fire
        // if the player drags a die — that's covered by die_used:slot
        // beat advance).
        if (!this._tapHandler) {
            this._tapHandler = (e) => {
                if (!this._active || this._staged || !this._tapAdvanceArmed) return;
                // Don't steal taps from the storyboard slate (it has
                // its own click handler).
                if (e.target && e.target.closest && e.target.closest('#breakout-storyboard')) return;
                // CRITICAL: when a QTE is in flight, the player's tap
                // is for the QTE (crit/parry timing), NOT for advancing
                // the tutorial. Without this guard the QTE tap would
                // also pop the next teaching beat — players miss reading
                // the next instruction because it switched mid-tap.
                const g = this._game;
                if (g && g.qte && g.qte.active) return;
                this._tapAdvanceArmed = false;
                this._advanceBeat();
            };
            document.addEventListener('pointerdown', this._tapHandler, true);
        }
        this._enterRoom();
        return true;
    },

    /* One-tap skip: completes the flow and grants the relic without
     * walking the rooms. Used by veterans who've cleared it before. */
    skip() {
        const game = this._game;
        if (!game) return;
        this._active = false;
        this._grantCellkey(game);
        this.markComplete();
        try { document.body.classList.remove('breakout-active'); } catch (_) {}
        // Drop the global tap-advance listener so menu/map taps after
        // the breakout don't accidentally pulse a stale advance.
        if (this._tapHandler) {
            try { document.removeEventListener('pointerdown', this._tapHandler, true); } catch (_) {}
            this._tapHandler = null;
        }
        this._setSpotlight(null);
        // Reset run-start flags the breakout had toggled, then continue
        // into the regular run flow at the sector map.
        game._breakoutForcedDice = null;
        game._breakoutScript = null;
        game.sector = 1;
        game.changeState(STATE.MAP);
    },

    /* Build + enter the current room. Shows the storyboard slate first,
     * then spawns the scripted enemy, installs the dice + intent
     * overrides, opens the narration pane, and routes into the existing
     * combat pipeline. */
    _enterRoom() {
        const game = this._game;
        if (!game) return;
        const idx = this._roomIdx;
        const room = this._staged ? STAGED_ROOMS[idx] : roomFor(idx, game.player && game.player.classId);
        if (!room) {
            // Past the last room — finish.
            this._finish();
            return;
        }
        // Storyboard interlude before the combat. Tap-to-continue, then
        // _buildRoom() takes over. Skipped if the room has no story
        // slate defined (defensive — every room ships with one).
        if (room.storyboard) {
            this._showStoryboard(room.storyboard, () => this._buildRoom(room));
        } else {
            this._buildRoom(room);
        }
    },

    /* Per-room combat spawn, called after the storyboard slate is
     * dismissed. Separated from _enterRoom so the slate's tap-to-
     * continue handler has a clean continuation. */
    _buildRoom(room) {
        const game = this._game;
        if (!game) return;
        // Forced dice override — read by Game.rollDice's BREAKOUT branch.
        if (typeof room.diceFn === 'function') {
            // Pass the player's classId so the room.diceFn(classId) →
            // classDice(classId) lookup resolves to the right class
            // dice. Without this, classId was undefined inside the
            // generic room diceFns and `classDice` fell through to its
            // TAC_* default, so non-Tactician players saw Tactician
            // dice through the entire prologue. (Class-fantasy room is
            // unaffected — its diceFn is wrapped in roomFor with the
            // classId already closed over.)
            const cid = game.player && game.player.classId;
            const types = (room.diceFn(cid) || []).map((t, i) => safeType(t, i === 0 ? 'TAC_ATTACK' : 'TAC_DEFEND'));
            game._breakoutForcedDice = types;
        } else {
            game._breakoutForcedDice = null;
        }
        // Intent script — read by Enemy.decideTurn's BREAKOUT branch.
        game._breakoutScript = {
            roomId: room.id,
            intents: room.intents.slice(),
            cursor: 0
        };

        // Sequenced teaching beats — drives the per-step narration +
        // spotlight + waitFor advancement.
        this._room = room;
        this._beatIdx = 0;
        this._lessonActionPending = false;
        this._lastDefenceOutcome = 'none';
        this._tapAdvanceArmed = false;

        // Sector 0 — light-weight spawn. We deliberately bypass the
        // heavy `startCombat` path because it expects a valid
        // BOSS_DATA[sector] / SECTOR_CONFIG entry, applies sector
        // multipliers, and triggers boss-intro cinematics that aren't
        // appropriate for the prologue. The custom builder below
        // produces a clean enemy + initial dice pool with the scripted
        // HP/DMG values.
        game.sector = 0;
        game._inBreakout = true;
        if (typeof game._buildBreakoutCombat === 'function') {
            game._buildBreakoutCombat(room);
        }
        if (this._staged) {
            if (typeof room.startMana === 'number') game.player.mana = room.startMana;
            if (!this._reportProgress(this.getProgress())) {
                const gen = game._combatGen;
                game._afterSaveRetry(() => {
                    if (this.isStaged() && game._combatGen === gen && this._room === room) this._runBeat(0);
                });
                return;
            }
        }

        // Run the first beat AFTER the combat is built so spotlights
        // can resolve to real entity/DOM positions.
        this._runBeat(0);
    },

    /* ────────────────────────────────────────────────────────────────
     * SEQUENCE RUNNER
     * ────────────────────────────────────────────────────────────────
     *
     * _runBeat(idx) — show beat N's narration, place its spotlight,
     * arm its wait condition. notify() drains the wait condition and
     * advances when matched. */
    _runBeat(idx) {
        if (!this._active || !this._room) return;
        const seq = this._room.sequence;
        if (!Array.isArray(seq) || seq.length === 0) return;
        if (idx >= seq.length) return; // sequence ended; combat continues
        this._beatIdx = idx;
        this._lessonActionPending = false;
        const beat = seq[idx];
        if (this._staged && typeof this._game._renderFirstLaunchLesson === 'function') {
            document.getElementById('tutorial-narration')?.classList.add('hidden');
            this._tapAdvanceArmed = false;
            this._setSpotlight(beat.spot || null);
            const room = this._room;
            const gen = this._game._combatGen;
            const continueDelay = beat.wait === 'tap' ? LESSON_CONTINUE_DELAY_MS : 0;
            const continueAt = Date.now() + continueDelay;
            this._game._renderFirstLaunchLesson({
                title: `LESSON ${this._roomIdx + 1} OF ${STAGED_ROOMS.length} · ${this._room.title}`,
                story: (beat.defenceFeedback ? this._defenceFeedback() + ' ' : '') + (beat.story || ''),
                action: beat.action,
                canContinue: beat.wait === 'tap',
                continueDelay,
                onContinue: () => {
                    if (!this.isStaged() || beat.wait !== 'tap' || this._room !== room
                        || this._game._combatGen !== gen || this._inputBeat() !== beat || Date.now() < continueAt) return;
                    this._advanceBeat();
                }
            });
            return;
        }
        // Render warden text from beat fields (story / action / sub).
        const pane = document.getElementById('tutorial-narration');
        const story = document.getElementById('tutorial-narration-story');
        const action = document.getElementById('tutorial-narration-action');
        const sub = document.getElementById('breakout-warden-sub');
        const tapHint = document.getElementById('breakout-tap-hint');
        if (pane) pane.classList.remove('hidden');
        if (story) story.textContent = (beat.defenceFeedback ? this._defenceFeedback() + ' ' : '') + (beat.story || '');
        if (action) action.textContent = beat.action || '';
        if (sub) sub.textContent = beat.sub || '';
        // Tap-to-continue hint — only when the beat waits on a tap.
        // Other waits (die_used, enemy_turn, enemy_dies) advance from
        // gameplay actions, so a tap prompt would be misleading.
        if (tapHint) tapHint.classList.toggle('show', beat.wait === 'tap');
        // Spotlight placement.
        this._setSpotlight(beat.spot || null);
        // Tap-advance arming. Disarm immediately, then re-arm after a
        // 600ms grace window. Without this, the trailing tap from the
        // previous beat (a die-drop, a QTE tap, or even the storyboard
        // dismiss) would land BEFORE the player has read the new beat
        // and instantly advance again — the tutorial felt like it was
        // racing past instructions.
        this._tapAdvanceArmed = false;
        if (beat.wait === 'tap') {
            setTimeout(() => {
                if (this._active && this._beatIdx === idx) this._tapAdvanceArmed = true;
            }, 600);
        }
        // Optional auto-advance (used for purely cinematic beats).
        if (typeof beat.autoMs === 'number' && beat.autoMs > 0) {
            setTimeout(() => {
                if (this._active && this._beatIdx === idx) this._advanceBeat();
            }, beat.autoMs);
        }
        // Optional per-beat auto-hide. Opt-in via `hideAfterMs: N` in
        // the room data. Used only on the Cage Guardian's free-combat
        // beat where the boss fight runs many turns and the trailing
        // narration would otherwise obstruct the view through the
        // entire encounter. Earlier teaching rooms leave their final
        // text up — combats are short and the player benefits from
        // re-reading the instruction.
        const hideMs = (typeof beat.hideAfterMs === 'number') ? beat.hideAfterMs : 0;
        if (hideMs > 0) {
            setTimeout(() => {
                if (!this._active || this._beatIdx !== idx) return;
                const p = document.getElementById('tutorial-narration');
                if (p) p.classList.add('hidden');
                this._setSpotlight(null);
            }, hideMs);
        }
    },

    _advanceBeat() {
        if (!this._active || !this._room) return;
        this._tapAdvanceArmed = false;
        // Hide tap hint immediately so the prompt doesn't linger after
        // an action-driven advance.
        const tapHint = document.getElementById('breakout-tap-hint');
        if (tapHint) tapHint.classList.remove('show');
        const next = this._beatIdx + 1;
        const seq = this._room.sequence;
        if (next >= seq.length) {
            // Sequence ended — clear spotlight, leave the last beat's
            // text up. Combat continues normally; onCombatWin closes
            // the room when the enemy dies.
            this._setSpotlight(null);
            return;
        }
        this._runBeat(next);
    },

    /* Game-side hook. Called from useDie / rerollDice / endTurn /
     * winCombat with a labelled event. If the current beat's `wait`
     * matches, advance.
     *
     * For die_used events we delay the advance by ~1200ms so the
     * attack/defend QTE has time to resolve before the next beat's
     * narration appears. Without the delay, the player drops a die,
     * sees the panel switch to the next instruction, then notices a
     * QTE ring still shrinking on the previous target — confusing.
     * For other events (reroll, enemy_turn) the action is already
     * complete, so they advance immediately. */
    notify(event, data) {
        if (!this._active || !this._room) return;
        if (event === 'enemy_turn') this._lastDefenceOutcome = data && data.defenceOutcome || 'none';
        const seq = this._room.sequence;
        if (!Array.isArray(seq)) return;
        // Match against the CURRENT beat first.
        const matchesBeat = (b) => {
            if (!b || !b.wait) return false;
            if (b.wait === event) return true;
            if (event === 'die_used' && data && data.slot && b.wait === ('die_used:' + data.slot)) return true;
            if (event === 'die_selected' && data?.selected && b.wait === 'die_selected:' + data.slot) return true;
            if (event === 'die_used' && data && data.signature && b.wait === 'die_used:signature') return true;
            return false;
        };
        const beat = seq[this._beatIdx];
        if (matchesBeat(beat)) {
            if (this._staged && this._lessonActionPending) return;
            if (event === 'die_used' || event === 'die_selected') {
                if (this._staged) this._lessonActionPending = true;
                this._afterAction(() => this._advanceBeat());
            }
            else this._advanceBeat();
            return;
        }
        if (this._staged) return;
        // Out-of-order forgiveness — the player did something this beat
        // didn't expect, but a LATER beat in the sequence is satisfied
        // by the same action (e.g. they played MINION before the
        // tutorial pointed at it). Without this, the tutorial would
        // stall on the unmet beat until combat ended. Scan forward
        // and jump to the matching beat instead. Intermediate beats
        // are silently skipped — the player has demonstrated they
        // understand the action that beat would have taught.
        for (let i = this._beatIdx + 1; i < seq.length; i++) {
            if (matchesBeat(seq[i])) {
                const target = i + 1; // advance PAST the matched beat
                const jump = () => {
                    if (!this._active) return;
                    // Hide tap hint immediately so the prompt doesn't
                    // linger after we skipped past the tap-wait beat.
                    const tapHint = document.getElementById('breakout-tap-hint');
                    if (tapHint) tapHint.classList.remove('show');
                    this._tapAdvanceArmed = false;
                    if (target >= seq.length) {
                        this._beatIdx = seq.length - 1;
                        this._setSpotlight(null);
                    } else {
                        this._runBeat(target);
                    }
                };
                if (event === 'die_used') this._afterAction(jump);
                else jump();
                return;
            }
        }
    },

    _defenceFeedback() {
        switch (this._lastDefenceOutcome) {
            case 'perfect': return 'Perfect defensive timing.';
            case 'good': return 'Good defensive timing.';
            case 'miss': return 'The timing missed. You can try again on the next attack.';
            default: return 'The enemy phase is complete.';
        }
    },

    _afterAction(continueLesson) {
        const game = this._game;
        const room = this._room;
        const beatIdx = this._beatIdx;
        const gen = game && game._combatGen;
        const ready = () => {
            if (!this._active || this._room !== room || this._beatIdx !== beatIdx
                || game && game._combatGen !== gen) return;
            if (game && (game.paused || game.qte && game.qte.active
                || game.inputLocked || game._combatActionDepth > 0)) {
                schedule();
                return;
            }
            continueLesson();
        };
        const schedule = () => {
            if (game && game.setTimer) game.setTimer(ready, 30);
            else setTimeout(ready, 30);
        };
        schedule();
    },

    // Follow the current target through entrance motion, tray rebuilds and
    // viewport changes. Stop as soon as the teaching beat releases it.
    _setSpotlight(target) {
        this._spotlightTarget = target;
        if (!target) document.getElementById('tutorial-spotlight')?.classList.add('hidden');
    },

    layoutSpotlight() {
        const target = this._spotlightTarget;
        if (!target || !this._active) return;
        const spotlight = document.getElementById('tutorial-spotlight');
        if (!spotlight) return;
        const rect = this._game.qte?.active ? null : this._resolveSpotTarget(target);
        if (!rect) {
            spotlight.classList.add('hidden');
            return;
        }
        const host = spotlight.parentElement;
        if (!host) return;
        const bounds = host.getBoundingClientRect();
        const styles = {
            top: `${rect.top - bounds.top - host.clientTop}px`,
            left: `${rect.left - bounds.left - host.clientLeft}px`,
            width: `${rect.width}px`,
            height: `${rect.height}px`,
            borderRadius: target === 'enemy' || target === 'player' ? '50%' : '8px'
        };
        for (const [property, value] of Object.entries(styles)) {
            if (spotlight.style[property] !== value) spotlight.style[property] = value;
        }
        spotlight.classList.remove('hidden');
    },

    /* Translate a named spotlight target into a screen rect. */
    _resolveSpotTarget(target) {
        const game = this._game;
        // ── Canvas-space targets (enemy + player) ──
        if (target === 'enemy' || target === 'enemy_intent' || target === 'player') {
            const canvas = document.getElementById('gameCanvas');
            if (!canvas || !game) return null;
            const r = canvas.getBoundingClientRect();
            const sx = r.width / CONFIG.CANVAS_WIDTH, sy = r.height / CONFIG.CANVAS_HEIGHT;
            let entity = null;
            if (target === 'player') entity = game.player;
            else                     entity = game.enemy;
            if (!entity) return null;
            const ex = r.left + entity.x * sx;
            const ey = r.top  + entity.y * sy;
            const radius = entity.radius || 75;
            if (target === 'enemy_intent') {
                const intent = game.getEnemyIntentBounds(entity);
                return intent && this._padRect({
                    left: r.left + intent.left * sx,
                    top: r.top + intent.top * sy,
                    width: intent.width * sx,
                    height: intent.height * sy
                }, 6);
            }
            return this._padRect({ top: ey - radius * sy, left: ex - radius * sx,
                width: radius * sx * 2, height: radius * sy * 2 }, 12);
        }
        // ── DOM targets ──
        const isDie = target.startsWith('die:');
        const controlId = { reroll: 'btn-reroll', end_turn: 'btn-end-turn', class_widget: 'class-ability-widget' };
        const element = isDie ? this._findDieElement(target.slice(4)) : document.getElementById(controlId[target]);
        if (!element || element.classList.contains('die-entering') || getComputedStyle(element).visibility === 'hidden') return null;
        const bounds = element.getBoundingClientRect();
        return bounds.width && bounds.height ? this._padRect(bounds, isDie ? 6 : 12) : null;
    },

    _padRect(r, pad) {
        return {
            top:    r.top    - pad,
            left:   r.left   - pad,
            width:  r.width  + pad * 2,
            height: r.height + pad * 2
        };
    },

    _findDieElement(slot) {
        // Dice are rendered as children of #dice-container. Each die
        // gets `data-slot` set from its DICE_TYPES.slot (attack /
        // defend / mana / minion / skill). Signature dice are tagged
        // separately — the renderer doesn't write a 'signature' slot,
        // so for that case we fall back to scanning dicePool for the
        // isSignature flag and matching by index against the
        // container's children.
        const container = document.getElementById('dice-container');
        if (!container) return null;
        if (slot !== 'signature') {
            const found = container.querySelector(`.die[data-slot="${slot}"]:not(.used)`);
            return found || null;
        }
        // Signature path — match by dicePool index.
        const game = this._game;
        if (!game || !Array.isArray(game.dicePool)) return null;
        for (let i = 0; i < game.dicePool.length; i++) {
            const die = game.dicePool[i];
            if (!die || die.used) continue;
            const isSig = (DICE_TYPES && DICE_TYPES[die.type] && DICE_TYPES[die.type].isSignature) || die.type === 'SIGNATURE';
            if (!isSig) continue;
            // The die element sits inside a `.die-slot` wrapper; the
            // wrappers appear in dicePool order so the i-th die-slot
            // contains the i-th die.
            const slotEl = container.children[i];
            if (slotEl) {
                const dieEl = slotEl.querySelector('.die');
                if (dieEl) return dieEl;
            }
        }
        return null;
    },

    /* Show the full-screen storyboard slate. Fades in, listens for one
     * tap, fades out, then runs the supplied callback. */
    _showStoryboard(sb, onContinue) {
        const host = document.getElementById('breakout-storyboard');
        const tag = document.getElementById('breakout-storyboard-tag');
        const title = document.getElementById('breakout-storyboard-title');
        const body = document.getElementById('breakout-storyboard-body');
        const glyph = document.getElementById('breakout-storyboard-glyph');
        if (!host || !tag || !title || !body) {
            // Element missing — skip straight to the room build.
            if (typeof onContinue === 'function') onContinue();
            return;
        }
        tag.textContent = sb.tag || '';
        title.textContent = sb.title || '';
        body.textContent = sb.body || '';
        // Stamp the per-room glyph SVG. Falls back to the seal if the
        // room hasn't declared one (defensive — every room ships with
        // a glyph in the data).
        if (glyph) {
            const key = sb.glyph || 'seal';
            glyph.innerHTML = GLYPHS[key] || GLYPHS.seal;
        }
        host.style.display = 'flex';
        // Force reflow so the opacity transition fires.
        // eslint-disable-next-line no-unused-expressions
        host.offsetHeight;
        host.classList.add('show');

        const advance = () => {
            host.removeEventListener('click', advance);
            // Build the next scene UNDER the still-opaque slate first.
            // The previous order (fade out → then onContinue) revealed
            // an empty combat canvas during the 380ms fade because the
            // room hadn't been built yet. Running onContinue first and
            // waiting two frames for the canvas render loop to draw the
            // new scene means the fade now reveals a populated room.
            if (typeof onContinue === 'function') onContinue();
            requestAnimationFrame(() => {
                requestAnimationFrame(() => {
                    host.classList.remove('show');
                    setTimeout(() => {
                        host.style.display = 'none';
                    }, 380);
                });
            });
        };
        // Small delay so the same tap that closed the previous screen
        // can't immediately advance the slate.
        setTimeout(() => {
            host.addEventListener('click', advance, { once: true });
        }, 350);
    },

    /* (Legacy `_showWarden` removed — replaced by `_runBeat()` which
     * drives the same DOM nodes from the room's `sequence` data.) */

    _reportProgress(progress) {
        const previous = this._reportedProgress;
        if (previous?.roomIndex === progress.roomIndex && previous.roomId === progress.roomId
            && !!previous.complete === !!progress.complete) return true;
        const game = this._game;
        if (game._saveProblem) return false;
        if (this._onProgress?.(progress) === false) {
            const gen = game._combatGen;
            return game._saveFailure(() => {
                if (!this.isStaged() || this._game !== game || game._combatGen !== gen) return false;
                return this._reportProgress(progress);
            });
        }
        this._reportedProgress = progress;
        return true;
    },

    checkpointWin() {
        if (!this.isStaged()) return;
        const next = STAGED_ROOMS[this._roomIdx + 1];
        const progress = next ? { v: 1, roomIndex: this._roomIdx + 1, roomId: next.id }
            : { ...this.getProgress(), complete: true };
        return this._reportProgress(progress);
    },

    /* Called after the player kills the room's scripted enemy. Advances
     * the room cursor, runs a beat of warden flavour, and opens the
     * next room.
     *
     * Idempotency: a deferred VFX kill (Bomb Bot, lifesteal, reflect,
     * thorns, etc.) can fire `winCombat` a second time on the same
     * dead enemy. The combat-side guard (`_winCombatRunning`) catches
     * most of those, but the BREAKOUT branch resets the flag eagerly
     * to allow the next room's combat to proceed — leaving a small
     * window where a second `onCombatWin` could double-advance the
     * room cursor. The `_advancing` latch closes that window. */
    onCombatWin() {
        if (!this._active) return;
        if (this._advancing) return;
        this._advancing = true;
        this._setSpotlight(null);
        const game = this._game;
        if (this._staged) {
            // The kill may already have attempted the write before its VFX.
            // Both the save and the presentation must finish before moving on.
            const gen = game._combatGen;
            const current = () => this.isStaged() && this._game === game && game._combatGen === gen;
            const advance = () => {
                if (!current()) return;
                // A lifecycle save may have failed just before the killing
                // blow. Its retry alone does not save the next lesson.
                if (!this.checkpointWin()) {
                    game._afterSaveRetry(advance);
                    return;
                }
                this._roomIdx++;
                game.setTimer(() => {
                    if (!current()) return;
                    this._advancing = false;
                    this._enterRoom();
                }, 300);
            };
            advance();
            return;
        }
        const room = roomFor(this._roomIdx, game && game.player && game.player.classId);
        // Last room = guardian → grant relic + finish.
        if (room && room.id === 'guardian') {
            this._advancing = false;
            this._finish();
            return;
        }
        this._roomIdx++;
        // Brief delay so the kill VFX lands before the next spawn.
        setTimeout(() => {
            this._advancing = false;
            // Defensive: a state change during the timeout (e.g.
            // selectClass re-entry, manual skip) could deactivate the
            // flow. Don't spawn a room into a dead controller.
            if (!this._active) return;
            this._enterRoom();
        }, 600);
    },

    /* Called when the player's HP hits 0 inside a breakout room. The
     * fight should never be lost — we restore HP, reset the room, and
     * print a Warden ribbing line. */
    onPlayerWouldDie() {
        const game = this._game;
        if (!game || !game.player || !this._active) return;
        if (this._staged) {
            if (this._advancing) return;
            this._advancing = true;
            this._setSpotlight(null);
            const gen = game._combatGen;
            game._renderFirstLaunchLesson?.({
                title: `LESSON ${this._roomIdx + 1} OF ${STAGED_ROOMS.length} · ${this._room.title}`,
                story: 'The sentry defeated you this time.',
                action: 'This lesson will restart with full health.'
            });
            game.setTimer(() => {
                if (!this.isStaged() || game._combatGen !== gen) return;
                this._advancing = false;
                this._enterRoom();
            }, 1100);
            return;
        }
        game.player.currentHp = Math.max(1, Math.floor(game.player.maxHp * 0.5));
        // Re-spawn the same room so the player can try again. Keeps run
        // intact (no death cinematic, no GAMEOVER state).
        const pane = document.getElementById('tutorial-narration');
        const story = document.getElementById('tutorial-narration-story');
        const action = document.getElementById('tutorial-narration-action');
        const sub = document.getElementById('breakout-warden-sub');
        if (story) story.textContent = 'The cage holds. Try again. There is no penalty here.';
        if (action) action.textContent = 'Resetting room...';
        if (sub) sub.textContent = 'CONTAINMENT FAILSAFE · RESPAWN AUTHORIZED';
        if (pane) pane.classList.remove('hidden');
        setTimeout(() => {
            // Defensive: if the controller was deactivated during the
            // delay (e.g. user skipped, app backgrounded + lifecycle
            // restarted), don't spawn a room into stale state.
            if (!this._active) return;
            this._enterRoom();
        }, 900);
    },

    /* Final beat: grant Cellkey Shard, set persistence flag, route into
     * the regular run on the sector map. Plays a closing warden line
     * tuned to the player's class. */
    _finish() {
        const game = this._game;
        if (!game) return;
        if (this._staged) {
            const complete = this._onComplete;
            this.cancelStaged();
            complete?.();
            return;
        }
        this._active = false;
        this._grantCellkey(game);
        this.markComplete();
        try { document.body.classList.remove('breakout-active'); } catch (_) {}
        if (this._tapHandler) {
            try { document.removeEventListener('pointerdown', this._tapHandler, true); } catch (_) {}
            this._tapHandler = null;
        }
        this._setSpotlight(null);
        game._breakoutForcedDice = null;
        game._breakoutScript = null;
        game._inBreakout = false;
        // Cancel any in-flight QTE so a stale qte.active doesn't keep
        // the document-level QTE pointerdown handler intercepting taps
        // on the closing screen / Sector 1 map.
        if (game.qte) game.qte.active = false;
        // Hide the in-combat narration pane immediately. The closing
        // beat lives in a full-screen storyboard slate instead, so
        // the pane lingering on top of the kill cinematic just
        // crowds the moment.
        const pane = document.getElementById('tutorial-narration');
        if (pane) pane.classList.add('hidden');

        // Closing storyboard slate. Replaces the previous "tap the
        // narration pane" handoff which softlocked when the pane's
        // pointer-events state was racy. A full-screen slate with its
        // own dedicated click handler is foolproof and gives the
        // outro line the cinematic moment it deserves before the
        // sector map opens.
        const cid = game.player && game.player.classId;
        const out = CLASS_OUTRO[cid] || 'You are out. The Panopticon is awake. Sector 1 begins.';
        this._showStoryboard({
            tag: 'CONTAINMENT BREACH · ESCAPE',
            title: 'YOU ARE OUT',
            // textContent flattens \n to spaces, so pack the lore
            // into a single readable paragraph.
            body: out + ' The surveillance net has logged your name. Sector 1 begins now.',
            glyph: 'crest'
        }, () => {
            game.sector = 1;
            game.changeState(STATE.MAP);
        });
    },

    cancelStaged() {
        if (!this._staged) return false;
        const game = this._game;
        this._active = false;
        this._staged = false;
        this._advancing = false;
        this._lessonActionPending = false;
        this._onProgress = this._onComplete = null;
        game._combatGen = (game._combatGen || 0) + 1;
        game._cancelQTE?.();
        for (const group of [...(game._combatPresentations || [])]) group.finish(false);
        game.clearTrackedTimers?.();
        game._clearRerollIntervals?.();
        game._combatActionDepth = 0;
        game._endTurnRunning = game._winCombatRunning = false;
        game._stagedOnboarding = false;
        game._breakoutForcedDice = game._breakoutScript = null;
        game._inBreakout = false;
        game.effects = [];
        if (this._tapHandler) document.removeEventListener('pointerdown', this._tapHandler, true);
        this._tapHandler = null;
        this._setSpotlight(null);
        document.body.classList.remove('breakout-active');
        document.getElementById('tutorial-narration')?.classList.add('hidden');
        game._clearFirstLaunchLesson?.();
        return true;
    },

    _grantCellkey(game) {
        if (!game || !game.player || !game.player.addRelic) return;
        if (game.player.hasRelic && game.player.hasRelic('cellkey_shard')) return;
        // The relic is always defined in UPGRADES_POOL (constants.js).
        // No icon-set fallback needed — if the pool entry is missing,
        // something has gone very wrong upstream and a synthetic
        // relic without a real icon would just paper over the bug.
        const relic = UPGRADES_POOL && UPGRADES_POOL.find(r => r.id === 'cellkey_shard');
        if (!relic) return;
        game.player.addRelic(relic);
        // Apply the Max HP portion immediately. Reroll behaviour is
        // wired in Game.endTurn via hasRelic('cellkey_shard').
        game.player.maxHp += 3;
        game.player.currentHp += 3;
    },

    /* Combat pipeline reads this when state === BREAKOUT to decide which
     * dice to deal. Returns a hand of die-type strings for the current
     * roll, or null to fall back to natural rolling (e.g. boss room). */
    forcedHand() {
        const game = this._game;
        if (!game || !this._active) return null;
        return game._breakoutForcedDice || null;
    },

    /* Called by Enemy.decideTurn when state === BREAKOUT. Returns the
     * next scripted intent, cycling on the queue if combat outlasts
     * the script. */
    nextScriptedIntent() {
        const game = this._game;
        if (!game || !game._breakoutScript) return null;
        const s = game._breakoutScript;
        if (!s.intents || s.intents.length === 0) return null;
        const intent = s.intents[s.cursor % s.intents.length];
        s.cursor++;
        return Object.assign({}, intent);
    }
};
