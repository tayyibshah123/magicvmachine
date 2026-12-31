import { beforeEach, afterEach, describe, it, expect, vi } from 'vitest';
import { Progress } from '../services/class-progress.js';
import { PLAYER_CLASSES, DICE_TYPES } from '../constants.js';
import { SaveSync } from '../services/save-sync.js';
import { isRegularModuleEligible } from '../services/reward-rarity.js';
import { renderClassReward } from '../ui/ability-preview.js';

const classes = PLAYER_CLASSES.map(c => c.id);
function match(id, run = 70, node = 'fight') {
    return { player: { classId: id }, runStartedAt: run, sector: 1, map: { currentIdx: node } };
}
function earn(id, count, type = 'combat') {
    const receipt = Progress.plan(match(id, 70, 'node-' + count), type);
    Progress.commit(receipt);
    return receipt;
}
beforeEach(() => { localStorage.clear(); expect(Progress.open()).toBe(true); });
afterEach(() => { vi.restoreAllMocks(); document.body.replaceChildren(); localStorage.clear(); });

describe('one career across six independent classes', () => {
    it.each(classes)('%s earns all five moves once and still earns lifetime XP', id => {
        expect(Progress.next(id).xp).toBe(100);
        expect(Progress.xp(id)).toBe(0);
        const earned = [];
        for (let n = 1; n <= 15; n++) {
            const receipt = earn(id, n);
            Progress.commit(receipt);
            expect(Progress.xp(id)).toBe(100 * n);
            earned.push(...receipt.unlocks.map(m => m.xp));
            expect(Progress.open()).toBe(true);
            expect(Progress.plan(match(id, 70, 'node-' + n), 'combat')).toBeNull();
        }
        expect(earned).toEqual([100, 300, 600, 1000, 1400]);
        expect(Progress.next(id)).toBeNull();
        expect(earn(id, 16, 'boss')).toMatchObject({ before: 1500, after: 1700, unlocks: [] });
        for (const other of classes.filter(k => k !== id)) expect(Progress.xp(other)).toBe(0);
    });

    it.each([0,100,200,300,400,1400])('keeps shared actions and hands in all 30 class switches at %i XP', async total => {
        const { Game } = await import('../game.js');
        const { Player } = await import('../entities/player.js');
        for (const id of classes) {
            localStorage.clear();
            Progress.open();
            for (let n = 0; n < total/100; n++) earn(id,n);
            for (const cls of PLAYER_CLASSES.filter(c => c.id !== id)) {
                expect(Progress.open()).toBe(true);
                Game.player = new Player(cls);
                Game.player.classId = cls.id;
                const dice = Game._getAvailableDiceTypes();
                expect(dice).toContain(cls.classDice.attack);
                expect(dice).toContain(cls.classDice.defend);
                expect(dice.includes(cls.classDice.minion)).toBe(total >= 300);
                expect(dice.includes(cls.classDice.mana)).toBe(total >= 200);
                expect(dice.includes('EARTHQUAKE')).toBe(total >= 200);
                expect(Game._showMana(Game.player)).toBe(total >= 200 || cls.id === 'arcanist');
                expect(Progress.shared('reroll')).toBe(total >= 100);
                expect(Progress.shared('combo')).toBe(total >= 400);
                expect(Progress.has(cls.id,100)).toBe(false);
                expect(Progress.xp(id)).toBe(total);
                expect(Progress.xp(cls.id)).toBe(0);
            }
        }
    });
    it.each(classes)('announces Keep & Reroll on the first %s reward and its resume, never again for another class', id => {
        document.body.innerHTML = '<p id="reward-instruction"></p>';
        const reward = { options: ['nano_shield'] };
        const award = earn(id, 1);
        renderClassReward(reward, award);
        const caption = () => document.querySelector('#class-award .xp-move span').textContent;
        expect(caption()).toContain('Keep & Reroll unlocked');
        expect(Progress.open()).toBe(true);
        renderClassReward(reward, JSON.parse(JSON.stringify(award)));
        expect(caption()).toContain('Keep & Reroll unlocked');
        renderClassReward(reward, earn(classes.find(other => other !== id), 2));
        expect(caption()).not.toContain('Keep & Reroll');
    });
    it.each([
        ['tactician', 0], ['arcanist', 0], ['bloodstalker', 1000],
        ['summoner', 600], ['annihilator', 1400], ['sentinel', 1400]
    ])('shows the %s combo in the Class Guide only once playable', async (id, required) => {
        const { Game } = await import('../game.js');
        const { AudioMgr } = await import('../audio.js');
        vi.spyOn(AudioMgr, 'playSound').mockImplementation(() => {});
        document.body.innerHTML = '<div id="screen-char-select"></div><span id="operator-ability"></span>' +
            '<div id="char-detail-overlay"><div class="char-detail-name"></div><div class="char-detail-desc"></div>' +
            '<div class="char-detail-rows"></div><div class="char-detail-difficulty"></div></div>';
        const combo = () => {
            Game.openCharDetail(PLAYER_CLASSES.find(c => c.id === id));
            return document.querySelector('.char-detail-rows').textContent.includes(Game._classMeta[id].combo);
        };
        expect(combo()).toBe(false);
        for (let i = 1; i <= 4; i++) earn(classes.find(other => other !== id), i);
        for (let xp = 0; xp < required; xp += 100) {
            expect(combo()).toBe(false);
            earn(id, 5 + xp / 100);
        }
        expect(combo()).toBe(true);
    });
    it('keeps Mana visible when an early encounter deals a Mana die or paid skill', async () => {
        const { Game } = await import('../game.js');
        for (const type of ['EARTHQUAKE', 'SUM_MANA']) {
            const die = { type };
            const show = () => Game._showMana.call({ dicePool: [die] }, { classId: 'summoner' });
            expect(show()).toBe(true);
            die.used = true;
            expect(show()).toBe(false);
            die.used = false;
            die.archived = true;
            expect(show()).toBe(false);
        }
    });
    it('does not offer modules and dice that require locked actions', () => {
        for (const id of ['mana_battery', 'minion_core', 'reroll_chip'])
            expect(isRegularModuleEligible(id, 'tactician')).toBe(false);
        expect(Progress.die(DICE_TYPES.TAC_ATTACK)).toBe(true);
        expect(Progress.die(DICE_TYPES.TAC_MINION)).toBe(false);
        earn('tactician',1,'elite');
        expect(isRegularModuleEligible('reroll_chip','tactician')).toBe(true);
        expect(Progress.shared('mana')).toBe(false);
        earn('tactician',2,'elite');
        expect(isRegularModuleEligible('minion_core','tactician')).toBe(true);
    });
    it('keeps challenge, archive and endless victories distinct and excludes shared presets and practice', () => {
        const g = match('summoner');
        for (const mode of ['_practiceSession', '_sharedGauntletStarted'])
            expect(Progress.plan({ ...g, [mode]:true }, 'boss')).toBeNull();
        for (let sector = 1; sector <= 5; sector++)
            Progress.commit(Progress.plan({ ...g, challengeMode:true, sector }, 'boss'));
        expect(Progress.xp('summoner')).toBe(1000);
        for (const mode of ['archiveMode','_endlessActive']) {
            const win = { ...g, sector:6, [mode]:true };
            Progress.commit(Progress.plan(win, 'boss'));
            expect(Progress.plan(win,'boss')).toBeNull();
        }
        expect(Progress.xp('summoner')).toBe(1400);
        Progress.commit(Progress.plan(match('summoner', 71), 'elite'));
        expect(Progress.xp('summoner')).toBe(1550);
    });
    it('finishes an interrupted receipt once and refuses stale tabs, damaged saves and incompatible backups', () => {
        const award = Progress.plan(match('arcanist'),'boss');
        const write = vi.spyOn(Storage.prototype, 'setItem').mockImplementationOnce(() => { throw new Error('Full'); });
        expect(() => Progress.commit(award)).toThrow();
        write.mockRestore();
        expect(Progress.xp('arcanist')).toBe(0);
        Progress.commit(award);
        const backup = SaveSync.exportAll();
        expect(SaveSync.canImport(backup)).toBe(true);
        expect(SaveSync.importAll({ version:1, data:{ sparks:'200' }})).toBe(false);
        expect(Progress.open()).toBe(true);
        Progress.commit(award);
        expect(Progress.xp('arcanist')).toBe(200);
        localStorage.removeItem('mvm_profile_ready');
        expect(Progress.open()).toBe(true);
        expect(Progress.xp('arcanist')).toBe(200);
        localStorage.setItem('mvm_class_progress_v1','{"v":9}');
        expect(Progress.current()).toBe(false);
        expect(() => Progress.commit(award)).toThrow();
        expect(Progress.open()).toBe(false);
        expect(localStorage.getItem('mvm_class_progress_v1')).toBe('{"v":9}');
    });
    it('restores XP after defeat without a campaign and never shares signature-use markers', () => {
        earn('arcanist',1);
        Progress.mark('dealt-arcanist');
        expect(Progress.seen('used-arcanist')).toBe(false);
        const blob = SaveSync.exportAll();
        earn('sentinel',2);
        expect(SaveSync.importAll(blob)).toBe(true);
        expect(Progress.open()).toBe(true);
        expect(Progress.xp('arcanist')).toBe(100);
        expect(Progress.xp('sentinel')).toBe(0);
        expect(Progress.seen('dealt-arcanist')).toBe(true);
        expect(Progress.seen('dealt-sentinel')).toBe(false);
    });
    it('shows the settled loot and the next threshold without spending the offer on Watch', () => {
        const receipt = { options:['nano_shield'], loot:{frags:92, sparks:4} };
        const award = earn('tactician',1);
        document.body.innerHTML = '<p id="reward-instruction"></p>';
        renderClassReward(receipt,award);
        const panel = document.getElementById('class-award');
        expect(panel.textContent).toContain('92 Fragments');
        expect(panel.textContent).toContain('Guard at 300');
        expect(panel.textContent).toContain('Volley unlocked');
        const before = SaveSync.exportAll().data;
        panel.querySelector('button').click();
        expect(panel.querySelector('.move-sample')).toBeTruthy();
        panel.querySelector('button').click();
        expect(receipt.options).toEqual(['nano_shield']);
        expect(SaveSync.exportAll().data).toEqual(before);
    });
});
