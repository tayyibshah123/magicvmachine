import { META_UPGRADES, PLAYER_CLASSES, BOSS_DATA } from '../constants.js';
import { Progress } from '../services/class-progress.js';
import { readBossRecords } from '../services/return-flow.js';
import { getMastery } from './mastery.js';
import { drawSanctuaryBanner, restoration } from './sanctuary-art.js';

const byId = id => document.getElementById(id);
const recommendationIds = ['m_life','m_shield','m_reroll','m_greed','m_minion_atk','m_dmg','m_mana'];
function lastClass() {
    try { return localStorage.getItem('mvm_last_class'); } catch (_) { return null; }
}

export function recommendUpgrade(game, classId, stats) {
    const record = game._returnRecord;
    const id = classId || record?.classId || game.player?.classId || lastClass();
    const s = stats || record?.stats || game.runStats || {};
    const affordable = u => u.cost <= (game.sparks || 0);
    const owned = new Set(game.metaUpgrades || []);
    const score = {
        m_life: record?.first || record?.firstLoss ? 200 : 1,
        m_shield: s.earlyHits >= 2 ? 90 : 0,
        m_reroll: s.rerollsEmpty >= 2 ? 80 : 0,
        m_greed: s.shopShort ? 70 : 0,
        m_minion_atk: s.alliesPlayed >= 3 ? 60 : 0,
        m_dmg: s.slowTurns >= 2 ? 50 : 0,
        m_mana: s.manaShort >= 2 ? 40 : 0
    };
    const suggestions = recommendationIds.map(key => META_UPGRADES.find(u => u.id === key)).filter(u => {
        if (!u || owned.has(u.id) || game.isMetaOwned?.(u.id)) return false;
        if (u.id === 'm_reroll') return id !== 'annihilator' && Progress.shared('reroll');
        if (u.id === 'm_mana') return Progress.shared('mana');
        if (u.id === 'm_minion_atk') return Progress.shared('ally');
        return true;
    });
    return suggestions.sort((a, b) => Number(affordable(b)) - Number(affordable(a)) ||
        (!affordable(a) ? a.cost - b.cost : 0) || score[b.id] - score[a.id])[0] || null;
}

export function showSanctuaryIntro(game, overlay) {
    const card = overlay.querySelector('.sanctuary-example');
    if (!card) return;
    const u = recommendUpgrade(game);
    const wallet = game.sparks || 0;
    card.querySelector('small').textContent = 'You have ' + wallet + (wallet === 1 ? ' Spark' : ' Sparks');
    card.querySelector('strong').textContent = u?.name || 'Permanent upgrades';
    card.querySelector('span').textContent = u?.desc || 'Browse the catalogue or explore your world.';
    card.querySelector('b').textContent = u ? wallet >= u.cost
        ? 'Spend ' + u.cost + ' · Keep ' + (wallet - u.cost)
        : 'Need ' + (u.cost - wallet) + ' more' : '';
}

export function featureUpgrade(list, u, buildCard, wallet) {
    if (!u) return;
    const feature = document.createElement('section');
    feature.className = 'recommended-upgrade sanctuary-section-grid';
    feature.innerHTML = '<h3>For your next run</h3>';
    const card = buildCard(u, { accent:'#ffdd80' });
    card.querySelector('.upgrade-cost').textContent = wallet >= u.cost ?
        'Buy · ' + u.cost + ' Sparks' : u.cost + ' Sparks';
    feature.append(card);
    list.prepend(feature);
}

const icons = [
    'M3 8h18v13H3zM8 8V4h8v4M7 12v5m10-5v5',
    'M3 3h4l13 14-3 3L3 7ZM4 20 20 4m0 0h-4m4 0v4M4 14l6 6m4 0 6-6',
    'M3 7a9 4 0 1 1 18 0 9 4 0 1 1-18 0M3 7v10a9 4 0 0 0 18 0V7M3 12a9 4 0 0 0 18 0',
    'M12 2 3 7v10l9 5 9-5V7zM3 7l9 5 9-5m-9 5v10',
    'M2 18 5 7l4 4 3-8 3 8 4-4 3 11-10 4z',
    'M2 12 12 2l10 10-10 10zM7 12h10m-5-5v10'
];
export function addCategory(list, title, accent, expanded) {
    const panel = document.createElement('details');
    panel.open = expanded.includes(title);
    panel.className = 'sanctuary-category';
    panel.style.setProperty('--category',accent);
    const path = icons[list.querySelectorAll('details').length] || icons[0];
    panel.innerHTML = '<summary><svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.65"><path d="' +
        path + '"/></svg>' + title + '</summary><div class="sanctuary-section-grid"></div>';
    list.append(panel);
    return panel.lastElementChild;
}

export function setWorld(world) {
    byId('screen-meta')?.classList.toggle('viewing-mode',world);
    byId('btn-view-sanctuary')?.setAttribute('aria-pressed',String(world));
    byId('btn-sanctuary-upgrades')?.setAttribute('aria-pressed',String(!world));
}

const unlocks = ['Sunrise','Waterfalls','Sky bridges','Hanging gardens','The city restored'];
const trophyPaths = [
    'M5 9l5 9 8 4M3 14l8 8 7 2M43 9l-5 9-8 4m15-8-8 8-7 2M15 18a9 9 0 1 1 18 0 9 9 0 1 1-18 0M21 18a3 3 0 1 1 6 0 3 3 0 1 1-6 0',
    'M24 3C10 20 14 29 24 29S38 20 24 3ZM18 26 9 13m21 13 9-13M24 15v7',
    'M24 29 11 22l2-13 11 7 11-7 2 13zM17 9 24 3l7 6m-7 7v7',
    'M24 29 5 15l12 2-1-9 8 10 8-10-1 9 12-2zM24 4v6',
    'M24 4 11 12v12l13 7 13-7V12zM11 12l13 6 13-6M24 18v13M24 10l-7 5v6l7 4 7-4v-6z'
];
function trophyIcon(index) {
    return '<svg width="44" height="44" aria-hidden="true" fill="none" viewBox="0 0 48 48" stroke="currentColor" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"><path d="' +
        trophyPaths[index] + 'M24 31v4m-9 0h18l2 6H13z"/></svg>';
}

export function refreshWorld(game, records = readBossRecords()) {
    const trophies = game._readTrophyWall();
    game._trophySectors = Object.keys(trophies).map(Number).sort((a,b) => a-b);
    const scene = restoration(game,undefined,game._trophySectors,records);
    game._sanctuaryCache = scene;
    const host = byId('sanctuary-world');
    if (!host) return;
    drawSanctuaryBanner(byId('sanctuary-banner'),scene);
    const classes = scene.stars;
    const preferred = game._returnRecord?.classId || game.player?.classId || lastClass();
    let i = Math.max(0,classes.findIndex(c => c.id === preferred));
    const show = step => {
        const focus = byId('sanctuary-focus');
        const count = classes.length;
        i = count ? (i + step + count) % count : 0;
        const cls = classes[i];
        scene.selected = cls?.id || PLAYER_CLASSES.find(c => c.id === preferred)?.id || 'tactician';
        const title = cls?.name || (scene.powered ? scene.lit ? 'City lights' : 'Power restored' : 'Sleeping city');
        focus.querySelector('b').textContent = scene.complete ? '✦ ' + title : title;
        focus.querySelector('span').textContent = cls ? getMastery(cls.id).next :
            !scene.powered ? 'Install your first upgrade' : !scene.lit ? 'Install 3 upgrades to light the city' : 'Reach 1,400 class XP to settle here';
        for(const button of focus.querySelectorAll('button')) button.hidden = count < 2;
    };
    byId('sanctuary-prev').onclick = () => show(-1);
    byId('sanctuary-next').onclick = () => show(1);
    show(0);

    const strip = byId('sanctuary-trophies');
    const details = byId('sanctuary-trophy-detail');
    strip.replaceChildren();
    details.replaceChildren();
    if (!scene.sectors.length) {
        details.textContent = 'Defeat a sector boss to earn your first trophy.';
    }
    for (const sector of scene.sectors) {
        const button = document.createElement('button');
        const name = BOSS_DATA[sector].name.replaceAll('_',' ').toLowerCase().replace(/\b\w/g,v=>v.toUpperCase());
        button.type = 'button';
        button.setAttribute('aria-label', name + ' · Sector ' + sector);
        button.innerHTML = trophyIcon(sector-1);
        button.onclick = () => {
            for (const choice of strip.children) choice.setAttribute('aria-pressed',String(choice===button));
            const label = document.createElement('span');
            const title = document.createElement('strong');
            title.textContent = name;
            label.textContent = 'Sector ' + sector + ' cleared · ' + unlocks[sector-1];
            details.replaceChildren(title,label);
            const victory = records.filter(r=>r.sector===sector&&r.won).at(-1);
            if (victory) {
                const info = document.createElement('span');
                const cls = PLAYER_CLASSES.find(c=>c.id===victory.classId);
                info.textContent = [cls?.name, victory.difficulty].filter(Boolean).join(' · ');
                details.append(info);
            }
            const src = trophies[sector];
            if (src?.startsWith('data:image/')) {
                const shot = document.createElement('img');
                shot.alt = name + ' victory';
                shot.src = src;
                details.prepend(shot);
            }
        };
        strip.append(button);
    }
    strip.lastElementChild?.onclick();
}
