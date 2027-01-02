import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EVENTS_DB, STATE } from '../constants.js';
import { Game } from '../game.js';
import { AudioMgr } from '../audio.js';
import { ClassAbility } from '../ui/class-ability.js';
import { ClassBriefing } from '../services/class-briefing.js';
import { Progress } from '../services/class-progress.js';
import { createCombatPlayer, setupCombatFixture, teardownCombatFixture } from './helpers/combat-fixture.js';

const event = title => EVENTS_DB.find(item => item.title === title);
const choose = (title, index = 0) => event(title).options[index].effect(Game);

beforeEach(() => {
    setupCombatFixture({ state: STATE.EVENT, profiles: ['cosmetics', 'ui', 'renderer', 'terminal-services'],
        game: { _moduleFight: {}, _runRules: null, _stagedOnboarding: false, customRunModifiers: new Set() } });
    ClassAbility.init(Game);
    vi.spyOn(Math, 'random').mockReturnValue(0.75);
    vi.spyOn(Game, 'sleep').mockResolvedValue();
    vi.spyOn(AudioMgr, 'startSectorAmbient').mockImplementation(() => {});
    vi.spyOn(AudioMgr, 'setSectorMusic').mockImplementation(() => {});
    vi.spyOn(ClassBriefing, 'show').mockResolvedValue();
});

afterEach(() => {
    ClassAbility.endCombat();
    teardownCombatFixture();
});

async function fight() {
    await Game.startCombat('combat');
    await vi.advanceTimersByTimeAsync(0);
    expect(Game.turnCount).toBe(1);
}

it('keeps recurring rerolls separate from the one-use cache token', async () => {
    choose('ROGUE CODEC', 1);
    choose("TACTICIAN'S CACHE");
    choose('NULL TERMINAL');
    await fight();
    expect(Game.rerolls).toBe(5);
    expect(Game.player.rerollTokens).toBe(1);
    expect(Game._bankedRerollTokens).toBe(0);
    await Game.startTurn();
    expect(Game.rerolls).toBe(5);
});

it('gives Annihilator tokens instead of unusable base rerolls', async () => {
    const player = createCombatPlayer('annihilator');
    choose('DETONATION DRILL');
    await fight();
    expect(Game.rerolls).toBe(0);
    expect(player.rerollTokens).toBe(3);
    expect(Game._bankedRerollTokens).toBe(0);
    expect(player.eventRerolls).toBe(1);
});

it('keeps a queued ally and Mana on the combat checkpoint, then spends each once', async () => {
    const player = createCombatPlayer('arcanist');
    event('CORRUPTED NODE').classOptions.arcanist.effect(Game);
    choose('OVERFLOW CONDUIT', 2);
    choose('LIGHT SENTRY');
    expect(event('LIGHT SENTRY').condition(Game)).toBe(false);
    expect(player.minions).toHaveLength(0);
    await fight();
    expect(Game._encounterCheckpoint.data.player).toMatchObject({ nextFightMana: 1, nextFightSentry: true });
    expect(player).toMatchObject({ nextFightMana: 0, nextFightSentry: false });
    expect(player.minions).toHaveLength(1);
    // The Arcanist gets one passive Mana on the opening turn too.
    expect(player.mana).toBe(player.baseMana + player.traits.manaPassive + 1);
});

it('charges Channel the glyph on the next fight and banks its free reroll', async () => {
    const player = createCombatPlayer('arcanist');
    event('STRANGE SIGNAL').classOptions.arcanist.effect(Game);
    await fight();
    expect(player.mana).toBe(player.baseMana + player.traits.manaPassive - 2);
    expect(player.rerollTokens).toBe(1);
    expect(Game.techFragments).toBe(30);
});

it('spends the queued sentry only if the Oracle can provide a module', () => {
    choose('LIGHT SENTRY');
    const oracle = event('BURNT-OUT ORACLE');
    expect(oracle.condition(Game)).toBe(true);
    vi.spyOn(Game, '_rollInstalledModule').mockReturnValueOnce(null);
    choose('BURNT-OUT ORACLE');
    expect(oracle.condition(Game)).toBe(true);
    choose('BURNT-OUT ORACLE');
    expect(oracle.condition(Game)).toBe(false);
    expect(Game.player.relics).toHaveLength(1);
});

it('keeps the Summoner’s fifth slot on the campaign checkpoint without overlapping a sixth ally', () => {
    const player = createCombatPlayer('summoner');
    Game.sector = 2;
    const grove = event('GROVE SAPLING');
    expect(grove.condition(Game)).toBe(true);
    choose('GROVE SAPLING');
    expect(player.maxMinions).toBe(5);
    expect(Game._serializeCampaignState().player.groveSlot).toBe(true);
    expect(grove.condition(Game)).toBe(false);
    choose('GROVE SAPLING');
    expect(player.maxMinions).toBe(5);
});

it('applies training and the Blood Archive curse only for their promised turns', async () => {
    const player = createCombatPlayer('bloodstalker');
    choose('ABANDONED COMBAT SIM');
    choose('BLOOD ARCHIVE', 2);
    await fight();
    expect(player).toMatchObject({ maxHp: 101, nextFightTraining: false, nextFightCurse: false });
    const power = () => Game.calculateCardDamage(20, 'BLD_ATTACK', Game.enemy, { peek: true });
    Game.turnCount = 2;
    expect(power()).toBe(25);
    Game.turnCount = 3;
    expect(power()).toBe(20);
    expect(player._incomingPower(20, Game.enemy)).toBe(22);
    expect(player._incomingPower(20, player)).toBe(20);
    Game.turnCount = 4;
    expect(player._incomingPower(20, Game.enemy)).toBe(20);
});

it.each([['DATA BROKER', 50], ['MERCHANT DRONE', 60], ['RECURSIVE MARKET', 120]])(
    '%s lists and charges the same price without spending below it', (title, cost) => {
        const buy = event(title).options[0];
        expect(buy.fragmentCost).toBe(cost);
        Game.player.relics = [{ id: 'crit_lens', name: 'Crit Lens' }];
        Game.techFragments = cost - 1;
        buy.effect(Game);
        expect(Game.techFragments).toBe(cost - 1);
        Game.techFragments = cost;
        buy.effect(Game);
        expect(Game.techFragments).toBe(0);
    }
);

it('does not increase Max HP when the Medbay floor is above the existing cap', () => {
    Game.player.maxHp = 8;
    Game.player.currentHp = 3;
    choose('AUTOMATED MEDBAY');
    expect([Game.player.currentHp, Game.player.maxHp]).toEqual([8, 8]);
});

describe('linked event choices', () => {
    beforeEach(() => {
        Game.sector = 2;
        Game._recentEvents = [];
        Game._customDisableLore = false;
        Game._intelVersion = null;
        Game.map.nodes[1].type = 'event';
        Game._campaignCheckpoint = { kind: 'instance', type: 'event', nodeId: Game.map.currentIdx };
        vi.spyOn(Game, 'changeState').mockImplementation(state => { Game.currentState = state; });
        vi.spyOn(Game, '_ownsCampaign').mockReturnValue(true);
        Game.saveGame.mockReturnValue(true);
        document.body.insertAdjacentHTML('beforeend', `
            <section id="screen-event"><div id="event-hero"></div>
            <h2 id="event-title"></h2><p id="event-desc"></p>
            <div id="event-result"></div><div id="event-options"></div></section>`);
    });

    it.each([
        ['CAPTIVE OPERATOR', 0, 'operatorStory', 'rescued', 'RETURN SIGNAL', 'tactician'],
        ['CAPTIVE OPERATOR', 1, 'operatorStory', 'sold', 'BOUNTY SIGNAL', 'annihilator'],
        ['CARRION CONVOY', 1, 'convoyStory', 'escorted', 'LANTERN ROUTE', 'sentinel'],
        ['CARRION CONVOY', 0, 'convoyStory', 'looted', 'MISSING CARGO', 'summoner'],
        ['SKYGLASS RELIC', 1, 'skyglassStory', 'spared', 'SECOND REFLECTION', 'arcanist'],
        ['SKYGLASS RELIC', 0, 'skyglassStory', 'broken', 'GLASS ECHO', 'bloodstalker']
    ])('%s choice %i links to a single saved consequence', (title, index, key, route, sequel, classId) => {
        const player = createCombatPlayer(classId);
        const initial = event(title);
        const followup = event(sequel);
        expect(initial.condition(Game)).toBe(true);
        expect(followup.condition(Game)).toBe(false);
        choose(title, index);
        expect(initial.condition(Game)).toBe(false);
        expect(Game._serializeCampaignState().player[key]).toBe(route);

        Game.startEvent();
        const save = Game._serializeCampaignState();
        expect(save.checkpoint.eventTitle).toBe(sequel);
        expect(document.querySelector('.event-origin').textContent).toContain(title);
        expect(player[key]).toBe(route);
        Game.startEvent(save.checkpoint.eventTitle);
        const action = document.querySelector('.event-option-class');
        expect(action.textContent).toContain(followup.classOptions[classId].text.split(' (')[0]);
        action.click();
        action.onclick();
        expect(Game.saveGame).toHaveBeenCalledTimes(1);
        expect(Game._serializeCampaignState().player[key]).toBe('done');
        expect(initial.condition(Game)).toBe(false);
        expect(followup.condition(Game)).toBe(false);
        expect(Game.map.nodes[1].status).toBe('completed');
        expect(document.querySelector('#event-result').textContent).not.toBe('');
    });

    it('preserves a pinned event without copying the same story into a future travel save', () => {
        Game.player.operatorStory = 'rescued';
        Game.startEvent('BROKEN BEACON');
        expect(Game._serializeCampaignState().checkpoint.eventTitle).toBe('BROKEN BEACON');
        Game._campaignCheckpoint = { kind: 'instance', type: 'event', nodeId: 'next' };
        expect(Game._serializeCampaignState().checkpoint.eventTitle).toBeUndefined();
        Game.startEvent();
        expect(Game._serializeCampaignState().checkpoint.eventTitle).toBe('RETURN SIGNAL');
        expect(Game.player.operatorStory).toBe('rescued');
    });

    it('never offers restricted files, rerolls, Mana or allies in a linked scene', () => {
        Game.player.operatorStory = 'rescued';
        Game._customDisableLore = true;
        vi.spyOn(Progress, 'shared').mockReturnValue(false);
        Game.startEvent();
        expect(document.querySelectorAll('.event-option-card')).toHaveLength(2);
        expect(document.querySelector('#event-options').textContent).not.toMatch(/file|reroll/i);
        const arcanist = createCombatPlayer('arcanist');
        arcanist.skyglassStory = 'spared';
        Game.startEvent();
        expect(document.querySelector('#event-options').textContent).not.toMatch(/mana/i);
        const summoner = createCombatPlayer('summoner');
        summoner.convoyStory = 'looted';
        Game.startEvent();
        expect(document.querySelector('#event-options').textContent).not.toMatch(/spirit/i);
        expect(document.querySelectorAll('.event-option-card:enabled')).toHaveLength(2);
    });

    it('credits one rescue file, even if interrupted between wallet and checkpoint writes', () => {
        Game.runStartedAt = 42;
        Game.player.operatorStory = 'rescued';
        Game.startEvent();
        const copyArchive = [...document.querySelectorAll('.event-option-card')]
            .find(button => button.textContent.includes('encrypted file'));
        copyArchive.click();
        expect(Game.encryptedFiles).toBe(1);
        expect(localStorage.getItem('mvm_encrypted')).toBe('1');
        expect(document.querySelector('#event-result').textContent).toContain('+1 encrypted file');
        expect(Game.player.operatorStory).toBe('done');
        expect(Game._awardIntelFiles(1, 'event_operator_cache')).toBe(0);
        expect(Game.encryptedFiles).toBe(1);
    });

    it.each([42, null])('resumes the paid choice after interruption with run start %s', run => {
        Game.runStartedAt = run;
        Game.player.operatorStory = 'rescued';
        Game.startEvent('RETURN SIGNAL');
        choose('RETURN SIGNAL');
        Game._loadIntelProfile();
        Game.startEvent('RETURN SIGNAL');
        const options = document.querySelectorAll('#event-options button');
        expect(options).toHaveLength(1);
        expect(options[0].textContent).toContain('Continue');
        options[0].click();
        expect(Game.player.operatorStory).toBe('done');
        expect(Game.encryptedFiles).toBe(1);
        expect(Game.map.nodes[1].status).toBe('completed');
        expect(Game._awardIntelFiles(1, 'event_operator_cache')).toBe(0);
        Game.runStartedAt = 99;
        expect(Game._awardIntelFiles(1, 'event_operator_cache')).toBe(1);
    });

    it.each([true, false])('restores only the chosen cargo payment after a crash (Spirit %s)', spirit => {
        Game.grantSparks.mockRestore();
        const player = createCombatPlayer('summoner');
        player.convoyStory = 'looted';
        Game.techFragments = 80;
        const hp = player.currentHp;
        const cargo = event('MISSING CARGO');
        (spirit ? cargo.classOptions.summoner : cargo.options[0]).effect(Game);
        expect(Game.sparks).toBe(1);
        // Only the permanent payment survived. The map save still has the original HP and funds.
        Game.techFragments = 80;
        player.currentHp = hp;
        Game.startEvent('MISSING CARGO');
        const options = document.querySelectorAll('#event-options button');
        expect(options).toHaveLength(1);
        options[0].click();
        expect(Game.sparks).toBe(1);
        expect(player.currentHp).toBe(spirit ? hp - 4 : hp);
        expect(Game.techFragments).toBe(spirit ? 80 : 40);
        expect(player.convoyStory).toBe('done');
    });

    it('leaves the decision open if another tab changes Intel while the locker is open', () => {
        Game.player.operatorStory = 'rescued';
        Game._rememberIntelVersion();
        Game.startEvent();
        localStorage.setItem('mvm_encrypted', '3');
        vi.spyOn(Game, '_showSaveProblem').mockReturnValue(false);
        const copyArchive = [...document.querySelectorAll('.event-option-card')]
            .find(button => button.textContent.includes('encrypted file'));
        copyArchive.click();
        expect(Game._showSaveProblem).toHaveBeenCalledOnce();
        expect(copyArchive.disabled).toBe(false);
        expect(Game.player.operatorStory).toBe('rescued');
        expect(localStorage.getItem('mvm_encrypted')).toBe('3');
        expect(Game.saveGame).not.toHaveBeenCalled();
    });

    it.each([['operatorStory', 'sold'], ['convoyStory', 'looted']])(
        'keeps a non-damaging escape open without Fragments on the %s route', (field, choice) => {
            Game.player[field] = choice;
            Game.startEvent();
            const buttons = [...document.querySelectorAll('.event-option-card')];
            expect(buttons.find(btn => btn.textContent.includes('Fragments')).disabled).toBe(true);
            buttons.find(btn => btn.textContent.includes('foes hit')).click();
            expect(Game.player.nextFightCurse).toBe(true);
            expect(Game.player.currentHp).toBe(100);
            expect(Game.player[field]).toBe('done');
        }
    );

    it('leaves Skyglass intact when there is no module to find', () => {
        vi.spyOn(Game, '_rollInstalledModule').mockReturnValue(null);
        choose('SKYGLASS RELIC');
        expect(Game.player.skyglassStory).toBeUndefined();
        expect(event('GLASS ECHO').condition(Game)).toBe(false);
        expect(Game.player.currentHp).toBe(100);
    });
});
