// Repeatable decisions over the current screen, with no RNG seeding, hidden
// rolls or retries of losing checkpoints. These preferences are not assertions
// about how the game's rules work.
export const rewardScore = (text, player = {}) => {
    const choices = [
        [
            /Digital Rot|CONSTRICT.*(?:reduce|upgrade)|Starfall|Cataclysm|Holo Barrier|Second Life|early warning|iron vault/i,
            137
        ],
        [/Hull Plating|Reinforced Shell|Eagle Eye|Static Field|spike armour|Double Edge/i, 127],
        [/Flux Cycler|Recycle Bin|heal.*Mana|heal.*combat|Siphon Blade|Med Dispenser|Pressure Valve/i, 123],
        [
            /Titan Module|gain.*shield every turn|shield gen|mirror.null|Reflection Glass|Iron Lung|Field Barrier|Hologram|Power Shield/i,
            120
        ],
        [/Fractal Armor|Azure Ward|Polarity Guard|healing.*Shield|Mana Syphon|Mana Core|frail|fan the flame/i, 107],
        [/full heal|heal on.*turn|restore.*per turn|barkskin|gaia|vampiric|thorn aura/i, 100],
        [/shield.*turn|damage.*received|damage.*reduc|damage.*reflect|second chance|second life|revive/i, 89],
        [/more damage|increased damage|\+\d+% (dmg|damage)|titan module|tactician's eye/i, 82],
        [/momentum|reroll|die.*turn|shield|mana/i, 53],
        [
            /\+\d+ max hp|start combat with \d+ wisp|gain \d+ (shield|block) every turn|damage output|static (field|capacitor)/i,
            85
        ],
        [/max hp|heal|damage|parry/i, 25],
        [/fragments|file/i, 7]
    ];
    if (/Second Life|Phoenix Protocol|Starfall|Digital Rot/i.test(text)) return 195;
    if (
        player.classId === 'sentinel' &&
        /Fortress Strike|Reinforced Plate|Bastion Protocol|Shield Counter|Kinetic Battery|Iron Lung/i.test(text)
    )
        return 155;
    if (
        player.classId === 'summoner' &&
        /Elder Spirit|Deep Roots|Neural Link|Spirit Bond|Wisp Engine|Wisp Vitality/i.test(text)
    )
        return 148;
    if (player.classId === 'annihilator' && /Munitions Belt|Dusk Protocol|Dawn Protocol|Reactor Core/i.test(text))
        return 140;
    if (
        player.classId === 'arcanist' &&
        /Hex Fragment|Echo Chamber|Flux Overload|Resonance|Pressure Valve/i.test(text)
    )
        return 152;
    if (player.classId === 'bloodstalker' && /Crimson Tithe|Vermilion Hunger|Blood Tithe/i.test(text)) return 188;
    if (
        player.classId === 'summoner' &&
        /Living Fortress|Wrath of the Wild|Elder Spirit|Sacred Grove|Entity Shield/i.test(text)
    )
        return 145;
    if (player.classId === 'annihilator' && /Deflector Array|Plasma Cannon/i.test(text)) return 145;
    if (player.classId === 'annihilator' && /Gambler's Chip|reroll chip/i.test(text)) return 1;
    if (
        player.classId === 'arcanist' &&
        /Arcane Barrage|Prismatic Ward|Mana Syphon|Leyline Tap|Leyline Flux/i.test(text)
    )
        return 145;
    if (player.classId === 'bloodstalker') {
        if (player.sector >= 4 && /FUSE: Celestial Sync/i.test(text)) return 0;
        if (/Digital Rot|Cataclysm|Transfusion|Alpha Thrall/i.test(text)) return 185;
        if (/Celestial Sync|Titan Module|Reflection Glass|Mirror.Null/i.test(text)) return 181;
        if (/Second Life|Shield Gen|Tempo Loop|Iron Lung|Kinetic Battery|Blood Well/i.test(text)) return 165;
        if (player.sector <= 2 && player.max < 45 && /Hull Plating|Power Cell/i.test(text)) return 166;
        if (
            /Med Dispenser|Static Field|Firewall|Reinforced Shell|Nano-Shield|Hull Plating|Emergency Kit|Reroll Chip/i.test(
                text
            )
        )
            return 152;
        if (
            /Siphon Blade|Crimson Cascade|Alpha Thrall|Blood Well|Mana Core|Mana Syphon|Cataclysm|Digital Rot|Starfall/i.test(
                text
            )
        )
            return 147;
    }
    if (player.max - player.hp >= 12 && /Nano-Repair|Field Repair|heal (?:30|50)% Max HP \(Instant\)/i.test(text))
        return 148;
    if (
        player.sector <= 2 &&
        player.max < 45 &&
        /Power Cell|\+\d+ Max HP/i.test(text) &&
        !/-\d+ max HP|damage taken/i.test(text)
    )
        return 145;
    return (
        Math.max(1, ...choices.filter(([re]) => re.test(text)).map(([, score]) => score)) -
        (/-\d+ max HP|below 33% HP|Perfect QTEs/i.test(text) ? 60 : 0)
    );
};

export function chooseRoute(s) {
    const { classId } = s;
    const scores = {
        event: s.sector < 3 ? 6 : 3.5,
        rest: s.hp < s.max * 0.78 ? 7 : 5,
        shop: s.frags > 95 ? 5.5 : 4,
        boss: 3,
        combat: s.sector === 1 && s.hp >= 25 && s.stat?.kills < (s.classId === 'arcanist' ? 1 : 2) ? 6.5 : 2,
        elite: 1
    };
    if (classId === 'bloodstalker') {
        scores.rest = s.hp < s.max * 0.9 ? 10 : 8;
        if (s.frags >= 30 && s.max < 45) scores.shop = 9;
        scores.combat = s.sector === 1 && s.hp >= 26 && s.stat.kills < 3 ? 7 : 3;
        if (s.sector === 5 && s.frags >= 80) scores.shop = 8.5;
    }
    const preferred = (n) =>
        (scores[n.type] || 0) -
        (n.shift && n.type === 'event' ? 2 : 0) -
        (classId === 'bloodstalker' && s.sector >= 4 && n.shift && n.type === 'combat' ? 2 : 0);
    return s.route?.filter((node) => !node.iced).sort((a, b) => preferred(b) - preferred(a))[0];
}

export function chooseEvent(buttons, s) {
    const score = (text) =>
        (/free module|\+\d+ max HP/i.test(text) ? 80 : 0) +
        (/heal/i.test(text) && s.hp < s.max * 0.75 ? 65 : 0) +
        (/\+\d+ Frag/i.test(text) ? 30 : 0) +
        (/leave|ignore|decline|walk away|take a detour|disable (the )?signal/i.test(text) ? 35 : 0) -
        (/-\d+\s*%?\s*(?:max )?HP|lose|risk|pact|ambush|danger|seal (ATTACK|DEFEND)/i.test(text) ? 90 : 0) -
        (/engage elite|elite combat|starts combat|provoke (?:the )?drone|accept challenge/i.test(text) ? 145 : 0);
    return buttons.map((text, i) => ({ text, i, score: score(text) })).sort((a, b) => b.score - a.score)[0];
}

function assess(s) {
    const unused = s.dice.filter((d) => !d.used && !d.archived);
    const afford = unused.filter((d) => d.cost <= s.mana);
    const defend = afford.find((d) => d.slot === 'defend');
    const atk = afford.find((d) => d.slot === 'attack');
    const minion = afford.find((d) => d.slot === 'minion');
    const mana = afford.find((d) => d.slot === 'mana');
    const control = afford.find((d) => d.type === 'CONSTRICT');
    const aoe = afford.find((d) => d.type === 'EARTHQUAKE');
    const nuke = afford.find((d) => d.type === 'METEOR');
    const sig = afford.find((d) => d.type === 'SIGNATURE');
    const bloodFinale = s.classId === 'bloodstalker' && s.enemy?.name === 'TESSERACT PRIME';
    const roughDamage = s.incoming * 0.55;
    const enemyMinionThreat =
        s.hostiles.filter((h) => !h.pacifist).length * (s.sector === 1 && s.enemy?.boss ? 8 : 3);
    const targetedShield =
        s.classId === 'sentinel' && s.incoming === 0
            ? 0
            : s.enemy?.boss
              ? s.sector === 1
                  ? 26
                  : s.sector === 2
                    ? 28
                    : 36
              : s.sector < 3
                ? 12
                : 18;
    const needShield = s.shield < Math.max(targetedShield, roughDamage + enemyMinionThreat);
    const reflectsDamage = s.enemy?.kind === 'mirror' || s.enemy?.affixes.includes('Reflector');
    const effectiveHealth = s.hp + s.shield;
    const reflectRate = (s.enemy?.kind === 'mirror' ? 0.4 : 0) + (s.enemy?.affixes.includes('Reflector') ? 0.5 : 0);
    const mirrorRisk = reflectsDamage && effectiveHealth < Math.min(180, 20 + s.enemy.hp * reflectRate);
    const canRiskHeavyAttack = !mirrorRisk || effectiveHealth > s.enemy.hp * reflectRate + Math.max(12, roughDamage);
    const fragments = s.sector === 5 && s.enemy?.boss && s.hostiles.length > 0;
    const compilerMechs = s.sector === 3 && s.enemy?.name === 'THE COMPILER' && s.hostiles.length > 0;
    const dangerous = s.incoming >= (s.hp <= 25 ? 7 : 13) || enemyMinionThreat >= 8 || mirrorRisk;
    const oneUnspent = unused.length === 1;
    const spendableRerolls = unused.some((d) => !d.sealed) ? s.rerolls + s.qteRerolls : 0;
    const emergency = s.hp <= 18 && dangerous;
    const defendReroll =
        (needShield && dangerous && !defend && !atk && oneUnspent && spendableRerolls > 0) ||
        (emergency && !defend && spendableRerolls > 0 && unused.length > 1 && !nuke && s.enemy.hp > 22);
    return {
        unused,
        afford,
        defend,
        atk,
        minion,
        mana,
        control,
        aoe,
        nuke,
        sig,
        bloodFinale,
        roughDamage,
        needShield,
        reflectsDamage,
        mirrorRisk,
        canRiskHeavyAttack,
        fragments,
        compilerMechs,
        dangerous,
        spendableRerolls,
        defendReroll
    };
}

async function activateAbility(s, hand, { page, visible, click, short, log }) {
    const { unused, atk, nuke, sig, aoe, roughDamage, needShield, reflectsDamage, mirrorRisk } = hand;
    const command =
        '#class-ability-widget [data-action="tact-' +
        (needShield || s.realityShift ? 'shield' : 'dmg') +
        '"]:enabled';
    if (s.classId === 'tactician' && (await visible(command))) {
        await click(command);
        log('used class ability', { classId: s.classId, action: needShield || s.realityShift ? 'Command Shield' : 'Command attack',
            sector: s.sector, turn: s.turn });
        await short(55);
        return true;
    }
    const widgetSelector = '#class-ability-widget';
    const canUseGlyph =
        s.classId === 'arcanist' &&
        !s.widget?.includes('used') &&
        (await visible(widgetSelector + ' .ca-glyph-wheel'));
    const preferIce =
        canUseGlyph && (s.realityShift || mirrorRisk || (needShield && (s.enemy?.boss || s.incoming > 9)));
    if (preferIce) {
        await page
            .locator(widgetSelector + ' .ca-glyph.active[data-idx="1"]')
            .waitFor({ timeout: 2300 })
            .catch(() => null);
    }
    const glyph = canUseGlyph
        ? await page
              .locator(widgetSelector + ' .ca-glyph.active')
              .first()
              .getAttribute('data-idx', { timeout: 500 })
              .catch(() => null)
        : null;
    if (
        canUseGlyph &&
        (((needShield || preferIce) && glyph === '1') ||
            (!s.realityShift &&
                !mirrorRisk &&
                !(s.sector === 5 && s.enemy?.boss && s.hostiles.length) &&
                !preferIce &&
                glyph === '0') ||
            (!unused.length && glyph === '2'))
    ) {
        await click(widgetSelector + ' .ca-glyph-wheel');
        const usedGlyph = await page.locator(widgetSelector + '.used').isVisible();
        if (usedGlyph) {
            log('used class ability', { classId: s.classId, action: 'glyph', glyph, sector: s.sector, turn: s.turn });
            return true;
        }
    }
    if (
        s.classId === 'summoner' &&
        (s.allies < s.maxAllies || s.widget?.includes('apex-ready')) &&
        (await visible(widgetSelector + ' .stage-bloom'))
    ) {
        await click(widgetSelector + ' .stage-bloom');
        log('used class ability', {
            classId: s.classId,
            action: s.allies < s.maxAllies ? 'sprout' : 'apex',
            sector: s.sector,
            turn: s.turn
        });
        return true;
    }
    if (
        s.classId === 'annihilator' &&
        !s.realityShift &&
        /zone-(yellow|red)/.test(s.widget) &&
        (s.widget.includes('zone-yellow')
            ? !!(atk || nuke || sig || aoe || (s.heat >= 60 && unused.length))
            : s.hp > Math.max(22, roughDamage + 7) && !mirrorRisk && (s.hostiles.length > 0 || s.heat >= 90))
    ) {
        await click(widgetSelector + ' [data-action="heat-vent"]');
        log('used class ability', { classId: s.classId, action: 'vent', sector: s.sector, turn: s.turn });
        return true;
    }
    if (
        s.classId === 'bloodstalker' &&
        !reflectsDamage &&
        !['THE COMPILER', 'TESSERACT PRIME'].includes(s.enemy?.name) &&
        !s.realityShift &&
        s.hp > Math.max(24, s.max * 0.82, roughDamage + Math.ceil(0.15 * s.max) + 10) &&
        (await visible(widgetSelector + ' [data-action="tribute-major"]:enabled'))
    ) {
        await click(widgetSelector + ' [data-action="tribute-major"]');
        log('used class ability', { classId: s.classId, action: 'major tribute', sector: s.sector, turn: s.turn });
        return true;
    }
    return false;
}

function chooseDie(s, hand) {
    const {
        unused,
        afford,
        defend,
        atk,
        minion,
        mana,
        control,
        aoe,
        nuke,
        sig,
        bloodFinale,
        roughDamage,
        needShield,
        reflectsDamage,
        mirrorRisk,
        canRiskHeavyAttack,
        fragments,
        compilerMechs,
        dangerous,
        spendableRerolls,
        defendReroll
    } = hand;
    // During Reality Shift, attacking heals the boss and healing can harm
    // the player. Take a safe action or look for a new hand.
    if (s.realityShift) {
        const safeBlock = s.classId !== 'bloodstalker' && defend;
        return safeBlock || (!s.constrict && control) || (s.allies < s.maxAllies && minion) || null;
    }
    const prioritizeDefense =
        (s.classId === 'annihilator' && dangerous && s.ricochet < 3) ||
        (s.classId === 'sentinel' && !!atk && s.shield < 50) ||
        (s.classId === 'bloodstalker' && s.hp < s.max - 3) ||
        (needShield && (dangerous || s.classId === 'summoner'));
    let die =
        ((s.enemy.boss || reflectsDamage) && s.constrict <= 1 && dangerous && control) ||
        (prioritizeDefense && defend) ||
        (s.enemy?.boss && !s.constrict && s.mana < 3 && mana) ||
        (mirrorRisk && s.mana < 9 && ['arcanist', 'sentinel'].includes(s.classId) && mana) ||
        (fragments && aoe) ||
        (canRiskHeavyAttack && nuke) ||
        (!mirrorRisk && sig) ||
        (s.hostiles.length && aoe) ||
        (s.allies < s.maxAllies && s.enemy.hp > 10 && minion) ||
        (s.classId === 'arcanist' && s.mana < 8 && mana) ||
        ((!mirrorRisk || s.hp + s.shield > 14) && atk) ||
        (!mirrorRisk && aoe) ||
        (s.enemy.hp > 12 && s.mana < 8 && mana) ||
        defend ||
        (!s.constrict && control);
    if (defendReroll) die = null;
    if (['sentinel', 'tactician'].includes(s.classId) && s.enemy?.boss && !mirrorRisk) {
        const expensive = unused.find((d) => d.type === 'METEOR');
        const realShieldNeeded = s.incoming > 0 && s.shield < Math.max(24, roughDamage + 8);
        const spendOnDefense = realShieldNeeded && defend;
        const largeAttack = nuke || sig || (!fragments && atk && s.shield > 40 && atk);
        const saveMana = expensive && s.mana < expensive.cost && mana;
        const extraMana = s.mana < 8 && mana;
        const coreAttack = !s.hostiles.length && s.enemyShield >= 75 && nuke;
        const possibleRerolls = s.rerolls + s.qteRerolls;
        die =
            spendOnDefense ||
            coreAttack ||
            saveMana ||
            (control && s.incoming > 0 && !s.constrict && control) ||
            (fragments && aoe) ||
            (compilerMechs && nuke) ||
            largeAttack ||
            extraMana ||
            (compilerMechs && aoe) ||
            atk ||
            minion ||
            defend ||
            mana;
        if (
            s.incoming === 0 &&
            possibleRerolls > 0 &&
            !nuke &&
            !sig &&
            !saveMana &&
            s.enemyShield > 65 &&
            unused.length > 0 &&
            s.mana >= 5
        )
            die = null;
    }
    if (s.classId === 'bloodstalker' && s.enemy?.boss && !mirrorRisk) {
        const highThreat = s.incoming > 15 || s.hostiles.length;
        const useMana = s.mana < (control || s.constrict ? 5 : 6) && s.hp > 3 && mana;
        const sustain = s.hp <= s.max - 3 && defend;
        const challengeMinions = s.hostiles.length && (aoe || (s.sector === 5 && (nuke || sig)) || atk);
        die =
            (highThreat && s.constrict <= 1 && (control || (s.mana < 3 && useMana))) ||
            challengeMinions ||
            sig ||
            sustain ||
            (minion && s.allies < s.maxAllies && highThreat && minion) ||
            (highThreat && s.shield < roughDamage && useMana) ||
            nuke ||
            atk ||
            useMana ||
            defend ||
            (minion && s.allies < s.maxAllies && minion) ||
            aoe ||
            (!s.constrict && control);
        if (s.sector === 5 && s.incoming >= 85 && s.hp + s.shield < s.incoming * 0.7 && s.constrict <= 1) {
            die =
                control ||
                (s.mana < 3 && useMana) ||
                sustain ||
                (s.allies < s.maxAllies && minion) ||
                (s.rerolls <= 0 && die);
        }
    }
    if (bloodFinale && s.incoming >= 100) {
        const enoughMana = mana && s.mana < 3 && s.hp > 3 && mana;
        const concession = s.constrict <= 1 && (control || enoughMana);
        if (concession && s.hp + s.shield < s.incoming * 0.73) die = concession;
    }
    if (bloodFinale && !s.hostiles.length) {
        if (s.hp < s.max - 6 && defend && s.incoming >= 60) die = defend;
        if (s.incoming >= 100 && s.constrict <= 1 && control) die = control;
    }
    if (s.classId === 'bloodstalker' && mirrorRisk) {
        die =
            (!s.constrict && control) ||
            (s.hp < s.max && defend) ||
            (s.allies < s.maxAllies && minion) ||
            (mana && s.mana < 8 && s.hp > 3 && mana) ||
            (s.hp + s.shield > 36 && (sig || atk));
    }
    if (
        bloodFinale &&
        s.incoming > 55 &&
        s.hp + s.shield < s.incoming * 0.48 &&
        s.constrict === 0 &&
        !control &&
        spendableRerolls > 0
    ) {
        const defensiveOrLethal = defend || (!s.hostiles.length && s.enemy.hp <= 115 && (nuke || sig));
        die = defensiveOrLethal || null;
    }
    if (s.hostiles.length && s.hp < 12 && !needShield && atk && s.hostiles[0].hp <= 7) die = atk;
    // Only use the visible hand, current threats and owned effects. Never advance RNG or preview future rolls.
    if (!mirrorRisk) {
        if (s.classId === 'arcanist') {
            if (mana && s.mana < 5 && (atk || defend || unused.some((d) => d.type === 'METEOR'))) die = mana;
            else if (defend && needShield && dangerous && s.mana >= 5) die = defend;
        }
        if (s.classId === 'sentinel' && atk && s.shield <= 40 && !s.enemy.armed) {
            if (defend || mana || sig) die = defend || mana || sig;
        }
        if (s.classId === 'summoner' && !s.enemy.armed) {
            if (minion && s.allies < s.maxAllies && !dangerous) die = minion;
            if (s.allies === s.maxAllies && !dangerous && (mana || minion)) die = mana || minion;
            if (!die && minion && s.allies) die = minion;
        }
        if (s.classId === 'annihilator') {
            if (!dangerous && s.heat < 50 && mana && s.mana < 5 && unused.some((d) => d.type === 'METEOR'))
                die = mana;
            if (s.ricochet >= 3 && die === defend && spendableRerolls > 0 && !s.hostiles.length)
                die = atk || sig || nuke;
        }
        if (
            s.classId === 'bloodstalker' &&
            s.upgrades?.includes('BLD_MANA') &&
            !s.enemy.frail &&
            (atk || sig || nuke) &&
            mana &&
            s.hp > 8
        )
            die = mana;
        const amplify = afford.find((d) => d.type === 'OVERCHARGE');
        if (amplify && !s.enemy.frail && !fragments && (atk || sig || nuke || aoe) && !s.enemy.nullify) die = amplify;
        if (!s.enemy.nullify && s.enemy.armed) die = nuke || sig || atk || aoe || die;
        if (s.enemy.nullify) die = minion || mana || defend || atk || die;
    }
    return die?.type ? die : null;
}

function chooseTarget(s, die, { fragments, compilerMechs }) {
    const weakest = [...s.hostiles].sort((a, b) => a.hp + (a.shield || 0) - (b.hp + (b.shield || 0)))[0];
    const priorityMinion =
        s.hostiles.find((h) => h.name === 'Tesseract Mender') || s.hostiles.find((h) => h.marked) || weakest;
    const weakestAlly = [...s.companions].sort((a, b) => a.hp + (a.shield || 0) - (b.hp + (b.shield || 0)))[0];
    const reinforce = s.classId === 'summoner' && s.allies === s.maxAllies && weakestAlly;
    const hive = s.enemy?.name === 'HIVE PROTOCOL';
    const stopMarked = hive && priorityMinion?.marked && (s.hp + s.shield < 25 || s.hp <= s.max * 0.45);
    const targetAdd =
        priorityMinion &&
        !['CONSTRICT', 'EARTHQUAKE', 'OVERCHARGE', 'VOODOO'].includes(die.type) &&
        (fragments ||
            compilerMechs ||
            stopMarked ||
            (s.sector === 1 && s.enemy.boss && priorityMinion.hp <= 19 && die.type !== 'METEOR') ||
            (!hive && s.hostiles.length >= 2 && die.slot === 'attack' && priorityMinion.hp <= 12));
    return die.slot === 'minion'
        ? reinforce || s.summon
        : ['enemy', 'all_enemies'].includes(die.target)
          ? targetAdd
              ? priorityMinion
              : s.enemy
          : s.player;
}

export async function combatAction(s, controls, usedRerolls) {
    const hand = assess(s);
    if (await activateAbility(s, hand, controls)) return { kind: 'ability' };
    const die = chooseDie(s, hand);
    if (die) return { kind: 'die', die, target: chooseTarget(s, die, hand) };
    const cap = s.enemy.boss ? 5 : 2;
    if (hand.spendableRerolls > 0 && usedRerolls < cap && (await controls.visible('#btn-reroll'))) {
        return { kind: 'reroll' };
    }
    return { kind: 'end' };
}
