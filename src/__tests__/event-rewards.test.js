import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { EVENTS_DB, STATE } from '../constants.js';
import { Game } from '../game.js';
import { AudioMgr } from '../audio.js';
import { ClassAbility } from '../ui/class-ability.js';
import { ClassBriefing } from '../services/class-briefing.js';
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
