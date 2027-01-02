import { BOSS_DATA, getSpireSector } from '../constants.js';
import { objectiveStatus } from '../services/featured-objective.js';
import { getMastery } from './mastery.js';
import { Progress } from '../services/class-progress.js';
import { REST_NAMES } from '../services/rest.js';

// Route marks are paths instead of bitmaps so they stay crisp on small screens.
// The same landmarks repeat after the first five Endless sectors.
const emblems = {
    'The Archive': 'M60 75Q40 58 13 63V15Q42 12 60 25Q78 12 107 15V63Q82 59 60 75V25M23 28L49 35M23 39L49 46M97 28L71 35M97 39L71 46',
    'Relay Bastion': 'M10 69H110M20 69V26L40 33V65M100 69V26L80 33V65M60 4L42 21V46L60 61L78 46V21ZM60 15V50L50 41V27L60 15L70 27V41L60 50',
    'Frozen Signal': 'M60 10L86 37L60 65L34 37ZM40 29L7 17L16 44L45 51M80 29L113 17L104 44L75 51M60 24V52M46 37H74M51 28L69 46M69 28L51 46',
    'Copper Brood': 'M60 7L89 23V55L60 72L31 55V23ZM60 17L79 29V49L60 61L41 49V29ZM31 23L11 14L2 19M89 23L109 14L118 19M31 55L11 66L2 61M89 55L109 66L118 61',
    'Mirror Vault': 'M60 5L79 40L60 75L41 40ZM50 9L10 22L20 61L49 71L32 40ZM70 9L110 22L100 61L71 71L88 40ZM10 22L32 40L20 61M110 22L88 40L100 61',
    'Last Frequency': 'M60 9L87 24V55L60 71L33 55V24ZM33 24L60 40L87 24L60 71L33 24M60 9V71M24 16V64M16 29V51M8 22V58M96 16V64M104 29V51M112 22V58'
};

function symbol(place) {
    const path = emblems[place];
    if (!path) return '';
    return `<svg class="route-emblem" aria-hidden="true" viewBox="0 0 120 80" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round">
        <path d="${path}"/><circle cx="60" cy="39" r="4" fill="currentColor"/></svg>`;
}

function bestSector() {
    try { return parseInt(localStorage.getItem('mvm_endless_best'), 10) || 0; }
    catch (_) { return 0; }
}

function heading(el, label) {
    const title = document.createElement('strong');
    title.textContent = label;
    el.append(title);
}

export const SpecialRoutes = {
    slate(game, spire) {
        if (game.archiveMode) return symbol('The Archive');
        if (!spire) return '';
        const turns = spire.modifier === 'guard'
            ? '<div class="guard-checks"><strong>Turn 1</strong><span>Turn 4</span><span>Turn 7</span><span>Turn 10</span></div>'
            : '';
        return symbol(spire.name) + turns;
    },

    boss(game) {
        if (game._sharedGauntletStarted) return '<div class="route-boss">Tactician Gauntlet · Operator · A0 · Fortified</div>';
        const spire = game._spireSector();
        if (!spire) return '';
        const mechanic = spire.modifier === 'guard' ? 'Relay Guard' : 'Reinforcement';
        return symbol(spire.name) + `<div class="route-boss">${spire.name} · ${mechanic} inactive<br><span id="spire-boss-stats"></span></div>`;
    },

    bossStats(enemy) {
        const stats = document.getElementById('spire-boss-stats');
        if (!stats || !enemy.bossData?.actionsPerTurn) return;
        const actions = enemy.bossData.actionsPerTurn;
        stats.textContent = `${Math.floor(enemy.maxHp)} HP · ${actions} action${actions === 1 ? '' : 's'} per turn`;
    },

    map(game, el, spire, modifier) {
        if (!el) return;
        el.replaceChildren();
        el.classList.remove('route-objective');
        if (spire && modifier) {
            const next = getSpireSector(game.sector + 1);
            const best = Math.max(game.sector, bestSector());
            heading(el, `${spire.name} · Best S${best} · Next ${next.name}`);
            el.append('Combat and elite nodes only. ' + modifier.desc);
        } else if (game.challengeMode) {
            const pending = game.map.nodes.filter(n => n.status !== 'completed' && n.type !== 'start');
            const stops = pending.slice(0, 3).map(n => n.type === 'boss' ? BOSS_DATA[n.nodeSector]?.name || 'Boss'
                : n.type === 'rest' ? REST_NAMES[n.restKind] || 'Rest' : 'Pact');
            heading(el, stops.length ? 'Next · ' + stops.join(' → ') : 'Challenge complete');
            const twist = game._challengeTwist;
            if (twist) el.append(twist.name + ' · ' + twist.desc);
        } else if (game.archiveMode) {
            heading(el, 'The Archivist');
            el.append('Watch the turn clock from phase two.');
        } else {
            const goal = objectiveStatus(game.runStats);
            const id = game.player?.classId;
            if (game.runStats?.featuredObjective && id) {
                el.classList.add('route-objective');
                const tag = document.createElement('strong');
                tag.textContent = goal && !goal.complete ? 'Optional' : goal ? 'Complete' : 'Next';
                el.append(tag, goal ? goal.complete ? goal.name + ' ✓' : goal.text : getMastery(id, Progress.xp(id)).next);
            } else el.textContent = 'Choose a highlighted node to continue.';
        }
    },

    status(game, enemy) {
        if (enemy.name === 'THE ARCHIVIST' && enemy.phase >= 3) {
            return enemy._rewindUsedThisTurn
                ? { text: 'Rewind spent', hint: 'Resets next turn' }
                : { text: 'Rewind ready', hint: 'First hit of 80+ heals up to 30% max HP' };
        }
        if (enemy.name === 'THE ARCHIVIST' && enemy.phase === 2) {
            return { text: 'Time Control', hint: 'Your turn ends when the clock reaches zero' };
        }
        const mech = game._activeSectorMech;
        if (enemy.isBoss || !game.turnCount || !mech) return null;
        if (mech.spireGuard) {
            const next = game.turnCount + 3 - (game.turnCount - 1) % 3;
            const skipped = enemy._relaySkippedOn === game.turnCount;
            return {
                text: skipped ? 'Relay Guard skipped · Shield already active' : 'Relay Guard · +' + mech.spireGuard + ' at zero Shield',
                hint: 'Next check on turn ' + next
            };
        }
        const drone = mech.spireReinforcement;
        if (drone && game.turnCount < drone.turn) {
            return {
                text: 'Spire Drone · ' + (drone.turn === game.turnCount + 1 ? 'Next turn' : 'Turn ' + drone.turn),
                hint: drone.hp + ' HP · Attacks for ' + drone.damage
            };
        }
        if (drone && enemy.minions?.some(m => m.name === 'Spire Drone' && m.currentHp > 0)) {
            return { text: enemy.name + ' · Main enemy', hint: 'Spire Drone attacks for ' + drone.damage };
        }
        return null;
    },

    // Anchor brief labels to HP, in canvas coordinates. Reserve the right
    // side of the main bar for Shield and the lower edge for effect icons.
    health(game, entity, x, y, width) {
        const visible = game._visibleVitals(entity);
        if (visible.currentHp <= 0) return;
        const main = entity === game.enemy;
        let label;
        let colour = '#ffd78c';
        let centre = x - 102;
        if (main && entity.name === 'THE ARCHIVIST' && entity.phase >= 3) {
            label = entity._rewindUsedThisTurn ? 'SPENT' : 'REWIND';
        } else if (main && game._activeSectorMech?.spireGuard && entity._relaySkippedOn === game.turnCount) {
            label = 'SKIPPED';
        } else if (game._activeSectorMech?.spireReinforcement && entity.name === 'Spire Drone') {
            label = 'DRONE';
            centre = x + width / 2;
            y -= 38;
            colour = '#93faff';
        } else if (main && game._activeSectorMech?.spireReinforcement && !visible.shield
            && visible.minions?.length === 1 && visible.minions[0]?.name === 'Spire Drone'
            && game._visibleVitals(visible.minions[0]).currentHp > 0) {
            label = 'MAIN';
            centre = x + width + 102;
            colour = '#dfb5ff';
        } else return;
        if (main && entity.isBoss) {
            centre = entity.x;
            y += 68;
        }
        const ctx = game.ctx;
        ctx.save();
        ctx.fillStyle = '#0a101bee';
        ctx.fillRect(centre - 84, y - 7, 168, 38);
        ctx.font = 'bold 30px Rajdhani, sans-serif';
        ctx.textBaseline = 'middle';
        ctx.textAlign = 'center';
        ctx.fillStyle = colour;
        ctx.fillText(label, centre, y + 13, 158);
        ctx.restore();
    }
};
