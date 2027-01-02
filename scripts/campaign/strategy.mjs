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
        [/max hp|heal|damage|shield/i, 25],
        [/fragments|file/i, 7]
    ];
    if (player.classId === 'bloodstalker') {
        const has = id => player.relics?.includes(id);
        // Test the dependent module before matching Hologram in its description.
        if (/Reflection Glass/i.test(text)) return has('hologram') ? 145 : 0;
        if (/Hologram/i.test(text)) return has('hologram') ? 0 : 187;
        if (/Tidal Recycler/i.test(text) && !(player.shield > player.max / 2)) return 0;
        if (/Iron Lung/i.test(text) && has('iron_lung') && !/Voltaic Bulwark/i.test(text)) return 0;
        if (player.sector >= 2 && /Starfall|Digital Rot/i.test(text)) return 200;
        if (/Alpha Thrall|Crimson Cascade|Blood Tithe/i.test(text)) return 198;
        if (/Transfusion|Crimson Tithe|Vermilion Hunger|Predator['’]s Mark/i.test(text)) return 188;
        if (/Voltaic Bulwark|Tyrant Engine|Shield Gen/i.test(text)) return 190;
        if (/Iron Lung|Thorn Mail|Titan Module|Static Field|Cataclysm|Static Capacitor|Tesla Lens/i.test(text)) return 177;
        if (/Celestial Sync|Bait Drone|Firewall|Reroll Chip|Reinforced Shell/i.test(text)) return 170;
        if (/Hull Plating|Power Cell/i.test(text)) return player.max < 45 ? 180 : 155;
        if (/Luck Drive|Reflect Drive|Shield Matrix|Mana Core/i.test(text)) return 140;
        if (/Kinetic Battery|Coolant Loop/i.test(text))
            return has('iron_lung') || has('shield_gen') || has('thorn_mail') ? 160 : 22;
        if (/Med Dispenser|Nano-Shield|Emergency Kit|Siphon Blade|Mana Syphon|Overcharge Vent/i.test(text)) return 152;
    }
    if (player.classId === 'annihilator' && player.sector === 1 && /Starfall/i.test(text)) {
        // A five-Mana Meteor competes with Constrict. Avoid spending almost
        // the entire first shop on a die the current build rarely affords.
        const income = (player.relics || []).filter(id => id === 'mana_syphon').length +
            (player.relics?.includes('fusion_flux_cycler') ? 2 : 0);
        if ((player.baseMana ?? 3) + income < 5 && !player.upgrades?.includes('ANH_MANA')) return 45;
    }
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
    if (player.classId === 'annihilator') {
        const has = id => player.relics?.includes(id);
        const shieldBuild = has('iron_lung') || has('shield_gen') || has('thorn_mail') || has('fusion_voltaic_bulwark');
        // Base rerolls are zeroed by this class. Free rolls from Shield
        // triggers and Overflow still work.
        if (/Gambler['’]s Chip|Reroll Chip/i.test(text)) return 0;
        if (/Reflection Glass/i.test(text)) return has('hologram') ? 126 : 0;
        if (/Hologram/i.test(text)) return has('hologram') ? 0 : 159;
        if (/Tidal Recycler/i.test(text)) return has('iron_vault') && shieldBuild ? 99 : 4;
        if (/Kinetic Battery/i.test(text) && !/Voltaic Bulwark/i.test(text)) return shieldBuild ? 151 : 47;
        if (/Iron Lung|Shield Gen|Voltaic Bulwark|Static Field/i.test(text)) return 167;
        if (player.sector === 1 && /Heavy Bomb Bot/i.test(text)) return 158;
        if (player.sector === 1 && /Power Cell/i.test(text)) return player.max < 45 ? 145 : 100;
        if (/Coolant Loop|Thorn Mail/i.test(text)) return shieldBuild ? 135 : 111;
        if (/Pressure Valve/i.test(text)) return has('mana_syphon') ? 177 : 144;
        if (/Mana Syphon|Reactor Core/i.test(text)) return has('pressure_valve') || player.upgrades?.includes('METEOR') ? 166 : 142;
        if (/Munitions Belt/i.test(text)) return player.upgrades?.some(id => ['METEOR', 'EARTHQUAKE'].includes(id)) ? 164 : 140;
        if (/Dawn Protocol|Deflector Array|Plasma Cannon/i.test(text)) return 145;
        if (/Dusk Protocol/i.test(text)) return player.sector === 1 ? 108 : 140;
    }
    if (
        player.classId === 'arcanist' &&
        /Hex Fragment|Echo Chamber|Flux Overload|Resonance|Pressure Valve/i.test(text)
    )
        return 152;
    if (
        player.classId === 'summoner' &&
        /Living Fortress|Wrath of the Wild|Elder Spirit|Sacred Grove|Entity Shield/i.test(text)
    )
        return 145;
    if (
        player.classId === 'arcanist' &&
        /Arcane Barrage|Prismatic Ward|Mana Syphon|Leyline Tap|Leyline Flux/i.test(text)
    )
        return 145;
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
        (/-\d+ max HP|below 33% HP/i.test(text) ? 60 : 0)
    );
};

export function chooseRest(s) {
    if (s.hp < s.max * 0.86 || (s.hp < 30 && s.hp < s.max)) return 'sleep';
    // Prefer a named die upgrade at the market. Build towards two per sector
    // through Sector 3 so the pilot has more than basic dice against the Mechs.
    let target = 2;
    if (s.classId === 'bloodstalker' && s.sector >= 2) {
        target = s.sector === 2 ? 4 : 6;
        if (!s.upgrades.includes('METEOR')) target++;
    }
    return s.classId !== 'arcanist' && s.upgrades?.length < target ? 'tinker' : 'module';
}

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
        (/leave|ignore|decline|walk away|take a detour|disable (the )?signal/i.test(text) && !/pay up to/i.test(text) ? 35 : 0) -
        (/-\d+\s*%?\s*(?:max )?HP|\d+ (?:recoil )?damage|foes hit|as damage|lose|risk|pact|ambush|danger|seal (ATTACK|DEFEND)/i.test(text) ? 90 : 0) -
        (/engage elite|elite combat|starts combat|provoke (?:the )?drone|accept challenge/i.test(text) ? 145 : 0);
    return buttons.map((text, i) => ({ text, i, score: score(text) })).sort((a, b) => b.score - a.score)[0];
}

function assess(s, usedRerolls) {
    const unused = s.dice.filter((d) => !d.used && !d.archived);
    const afford = unused.filter((d) => d.playable !== false && d.cost <= s.mana);
    const defend = afford.find((d) => d.slot === 'defend');
    const atk = afford.find((d) => d.slot === 'attack');
    const minion = afford.find((d) => d.slot === 'minion');
    const mana = afford.find((d) => d.slot === 'mana');
    const control = afford.find((d) => d.type === 'CONSTRICT');
    const aoe = afford.find((d) => d.type === 'EARTHQUAKE');
    const nuke = afford.find((d) => d.type === 'METEOR');
    const sig = afford.find((d) => d.type === 'SIGNATURE');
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
    const risk = s.risk ?? Math.max(0, roughDamage + enemyMinionThreat - s.shield);
    const needShield = risk > 0 || s.shield < targetedShield;
    const reflectsDamage = s.enemy?.kind === 'mirror' || s.enemy?.affixes.includes('Reflector') ||
        s.enemy?.thorns > 0 || unused.some(d => d.reflect > 0);
    const effectiveHealth = s.hp + s.shield;
    const reflectRate = (s.enemy?.kind === 'mirror' ? 0.4 : 0) + (s.enemy?.affixes.includes('Reflector') ? 0.5 : 0);
    const mirrorRisk = reflectsDamage && effectiveHealth < Math.min(180, 20 + s.enemy.hp * reflectRate);
    const canRiskHeavyAttack = !mirrorRisk || effectiveHealth > s.enemy.hp * reflectRate + Math.max(12, roughDamage);
    const fragments = s.sector === 5 && s.enemy?.boss && s.hostiles.length > 0;
    const compilerMechs = s.sector === 3 && s.enemy?.name === 'THE COMPILER' && s.hostiles.length > 0;
    const dangerous = risk >= Math.min(s.hp, s.hp <= 25 ? 4 : 7) || mirrorRisk;
    const oneUnspent = unused.length === 1;
    const canReroll = usedRerolls < (s.enemy.boss ? 5 : 2);
    const spendableRerolls = canReroll && s.rerollReady !== false && !s.rerollCost && unused.some(d => !d.sealed && !d.selected)
        ? s.rerolls + (s.rerollTokens || 0) + Number(!!(s.freeReroll || s.blood?.freeReroll)) : 0;
    const emergency = risk >= s.hp;
    const defendReroll =
        (needShield && dangerous && !defend && !atk && oneUnspent && spendableRerolls > 0) ||
        (emergency && !defend && spendableRerolls > 0 && unused.length > 1 && !nuke && !control);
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
        risk,
        emergency,
        roughDamage,
        needShield,
        reflectsDamage,
        mirrorRisk,
        canRiskHeavyAttack,
        fragments,
        compilerMechs,
        dangerous,
        canReroll,
        spendableRerolls,
        defendReroll
    };
}

function chooseTribute(s, hand) {
    if (!s.blood || s.realityShift) return;
    const { risk, tributes: { minor, major, grand }, recompileSoon } = s.blood;
    const { reflectsDamage, fragments, unused, spendableRerolls, nuke, sig, atk, control } = hand;
    const hp = s.enemy.hp + s.enemyShield;
    const offensive = !reflectsDamage && !fragments;
    // Prefer a free finish. The preview includes Shield and visible modifiers,
    // but rolls like dodge, Blind and sector damage variance remain uncertain.
    if (!s.enemy.nullify && unused.some(d => d.cost <= s.mana && d.power >= hp)) return;
    if (offensive && major?.power >= hp) return 'major';
    if (offensive && grand?.power >= hp) return 'grand';
    if (risk >= s.hp && !control && minor && !spendableRerolls && hand.canReroll && unused.some(d => !d.sealed)
        && !nuke && !sig && !atk) return 'minor';
    if (!offensive || recompileSoon || s.hp < s.max * 0.7) return;
    // Fight through the shield with dice before spending HP. In an exposed
    // window, follow Blood Tithe's Frail with Tribute, then heal via the hand.
    if (!s.enemy.frail && s.upgrades?.includes('BLD_MANA') && hand.mana && !s.enemy.nullify) return;
    if (grand && s.hp >= s.max * 0.9 && s.hp - grand.cost > risk + 12 && unused.length >= 2
        && s.enemy.boss && !s.hostiles.length && s.enemyShield < grand.power) return 'grand';
    if (major && s.hp - major.cost > risk + 8 && s.enemyShield < major.power) return 'major';
}

// Compare the current, visible hand only. The preview is a possibility:
// a miss, one-use bonus, dodge or phase change can alter the next play.
// Reinspect the actual result before deciding on any subsequent die.
function finishingLine(s, hand) {
    if (s.realityShift || s.enemy.nullify || s.enemy.floor || hand.fragments) return [];
    const gain = s.classId === 'annihilator' && hand.mana
        ? Math.min(s.upgrades.includes('ANH_MANA') ? 2 : 1, Math.max(0, (s.manaCap ?? 5) - s.mana)) : 0;
    const hits = hand.unused.filter(d => d.power > 0 && (d.playable !== false ||
        (gain && d.cost > s.mana && d.cost <= s.mana + gain))).sort((a, b) =>
        (a.reflect || 0) - (b.reflect || 0) || a.cost - b.cost || b.power - a.power);
    let best = [];
    function visit(start, line, mana, shieldDamage, piercing, reflect) {
        for (let i = start; i < hits.length; i++) {
            const d = hits[i];
            if (d.cost > mana) continue;
            const returned = reflect + (d.reflect || 0);
            // Budget for a critical hit and its reflection, even on a kill.
            if (hand.reflectsDamage && (d.reflect == null || 2 * returned >= s.hp + s.shield)) continue;
            const normal = shieldDamage + (d.pierce ? 0 : d.power);
            const direct = piercing + (d.pierce ? d.power : 0);
            const next = [...line, d];
            if (direct + Math.max(0, normal - s.enemyShield) >= s.enemy.hp) {
                if (!best.length || next.length < best.length) best = next;
            } else if (!best.length || next.length + 1 < best.length) {
                visit(i + 1, next, mana - d.cost, normal, direct, returned);
            }
        }
    }
    visit(0, [], s.mana, 0, 0, 0);
    if (!best.length && gain) visit(0, [hand.mana], s.mana + gain, 0, 0, 0);
    return best;
}

function shouldVent(s, hand) {
    if (!s.ventReady || s.realityShift || hand.reflectsDamage) return false;
    if (s.ventCost) {
        // Red Vent hits the player too, even if it kills the enemy.
        const finish = !s.enemy.floor && s.ventPower >= s.enemy.hp + s.enemyShield;
        return s.hp > s.ventCost && (finish || (s.hp > hand.risk + s.ventCost &&
            (s.heat === 100 || s.hostiles.length > 0 || hand.unused.length >= 2)));
    }
    if (s.overclock > 1 || !(s.ventBonus > 1)) return false;
    // Store the bonus before a support die can push the core into red.
    return s.heat >= 65 || !!(hand.atk || hand.nuke || hand.aoe || hand.sig);
}

// Preserve attacks by playing them before rerolling. When a volley would
// kill us, keep enough unspent dice to actually find protection.
function annihilatorPlay(s, h) {
    const { defend, mana, atk, sig, aoe, minion, control, nuke, unused, spendableRerolls, risk } = h;
    const play = (die, reason) => ({ die, reason });
    const room = s.allies < s.maxAllies;
    const summon = room && minion;
    const reduce = !s.constrict && control;
    const danger = h.emergency || risk >= Math.max(4, s.hp - 5);
    const free = spendableRerolls > 0;
    const cheap = [atk, sig, aoe, nuke].filter(Boolean).sort((a,b) => a.power - b.power);
    if (s.enemy.nullify) {
        const duplicate = h.afford.find(d => h.afford.some(other => d !== other && d.type === other.type));
        return play(duplicate || mana || (!room && minion) || (!danger && defend) ||
            cheap[0] || minion || defend || control, 'Spend a spare face on Analyse and protect scarce options');
    }
    if (h.reflectsDamage) {
        if (defend) return play(defend, 'Build Shield before taking reflected damage');
        if (reduce && risk) return play(reduce, 'Reduce the next hit while facing reflection');
        if (summon) return play(minion, 'Use a Bomb Bot to avoid direct reflection');
        // Avoid a large reflected hit when available Shield can cover a
        // smaller one. Reserve the incoming volley and a critical-hit margin.
        const reserve = s.hp + (s.remainingShield || 0) - risk;
        const safe = cheap.find(d => d.reflect != null && 2 * d.reflect < reserve);
        if (safe && (safe.reflect <= s.shield || !free || (!s.rerollEarned && !danger)))
            return play(safe, 'Chip safely after reserving HP for reflection and the volley');
        if (free) return play(null, 'Seek Shield or a summon before risking reflected damage');
        if (safe) return play(safe, 'Use the smallest safe reflected hit');
        return play(reduce || (!danger && s.mana < 5 && mana), 'Avoid a potentially lethal reflection');
    }
    if (s.eyeLock && !s.survivingAllies && minion) {
        const bot = s.companions.find(m => m.charges === 1 && m.name.includes('Bomb'));
        if (bot) return { ...play(minion, 'Give a Bomb Bot a second charge to break Eye Lock'), target: bot };
        if (room && (s.upgrades.includes('ANH_MINION') || unused.filter(d => d.slot === 'minion' && d.playable !== false).length > 1))
            return play(minion, 'Deploy a Bomb Bot that can be reinforced for Eye Lock');
    }
    if (reduce && (risk > 0 || s.enemy.boss)) return play(reduce, 'Reduce the incoming attack with Constrict');
    if (defend && (risk > 0 || s.riskUncertain)) return play(defend, 'Protect HP with Shield and Ricochet');
    if (danger && aoe && s.upgrades.includes('EARTHQUAKE') && !s.weak)
        return play(aoe, 'Weaken the volley with Cataclysm');
    const gain = s.upgrades.includes('ANH_MANA') ? 2 : 1;
    if (danger && mana && !s.constrict && unused.some(d => d.type === 'CONSTRICT' && d.cost > s.mana && d.cost <= s.mana + gain))
        return play(mana, 'Fund Constrict before the incoming volley');
    if (danger && free) {
        // A first attack replaces its token. Keep several chances to roll
        // protection, especially when Overflow has dealt three or four Mana.
        if (!s.rerollEarned && unused.length > 2 && (sig || nuke || atk))
            return play(sig || nuke || atk, 'Earn a token while reserving dice for defence');
        return play(null, 'Reroll surplus dice for defence before a dangerous volley');
    }
    if (danger && s.overflow && mana && unused.length > 1 && !free && h.canReroll)
        return play(mana, 'Use one Overflow die to fund a defensive reroll');
    if (s.enemy.armed && (nuke || sig || atk)) return play(nuke || sig || atk, 'Interrupt self-destruct');
    if (nuke) return play(nuke, 'Use an affordable Meteor before spending Mana elsewhere');
    if (sig) return play(sig, 'Use Blast before spending Mana');
    if (atk) return play(atk, 'Use a free attack before rerolling');
    if (summon) return play(minion, 'Deploy a Bomb Bot before the ally phase');
    if (mana && s.mana < s.manaCap && unused.some(d => d.type === 'METEOR' && d.cost > s.mana))
        return play(mana, 'Build Mana for Meteor');
    if (aoe && (s.hostiles.length || !free || unused.length === 1 || s.mana >= 5 || !s.rerollEarned))
        return play(aoe, 'Damage enemies with Earthquake');
    if (mana && s.mana < s.manaCap && (s.mana < 5 || s.relics.includes('pressure_valve')) && (!free || unused.length > 1))
        return play(mana, 'Build a Mana reserve for the next skill or Pressure Valve');
    if (free) return play(null, 'Trade surplus or unaffordable faces for usable dice');
    return play(aoe || defend || reduce || (s.mana < s.manaCap && mana), 'Use remaining support without spending HP');
}

async function activateAbility(s, hand, { page, visible, click, short, log }) {
    const { unused, needShield, mirrorRisk } = hand;
    const guardOnly = s.classId === 'tactician' && !(await visible('#class-ability-widget [data-action="tact-dmg"]'));
    const command =
        '#class-ability-widget [data-action="tact-' +
        (needShield || s.realityShift || guardOnly ? 'shield' : 'dmg') +
        '"]:enabled';
    if (s.classId === 'tactician' && (await visible(command))) {
        await click(command);
        log('used class ability', { classId: s.classId, action: needShield || s.realityShift || guardOnly ? 'Command Shield' : 'Command attack',
            sector: s.sector, turn: s.turn });
        await short(55);
        return needShield || s.realityShift || guardOnly ? 'Command Shield' : 'Command attack';
    }
    const widgetSelector = '#class-ability-widget';
    const canUseGlyph =
        s.classId === 'arcanist' &&
        !s.widget?.includes('used') &&
        (await visible(widgetSelector + ' .ca-glyph[data-idx="1"]:enabled'));
    const preferIce =
        canUseGlyph && (s.realityShift || mirrorRisk || (needShield && (s.enemy?.boss || s.incoming > 9)));
    if (canUseGlyph) {
        let glyph = preferIce || mirrorRisk || s.realityShift ? '1'
            : (!unused.length || (s.sector === 5 && s.enemy?.boss && s.hostiles.length)) ? '2' : '0';
        if (!await visible(widgetSelector + ' .ca-glyph[data-idx="' + glyph + '"]:enabled')) glyph = '1';
        await click(widgetSelector + ' .ca-glyph[data-idx="' + glyph + '"]:enabled');
        const usedGlyph = await page.locator(widgetSelector + '.used').isVisible();
        if (usedGlyph) {
            log('used class ability', { classId: s.classId, action: 'glyph', glyph, sector: s.sector, turn: s.turn });
            return ['Fire', 'Ice', 'Reroll'][glyph];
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
        return s.allies < s.maxAllies ? 'Sprout' : 'Apex';
    }
    if (s.classId === 'annihilator' && shouldVent(s, hand)) {
        await click(widgetSelector + ' [data-action="heat-vent"]');
        log('used class ability', { classId: s.classId, action: 'vent', sector: s.sector, turn: s.turn });
        return s.ventCost ? 'Vent' : 'Overclock';
    }
    const tribute = s.classId === 'bloodstalker' && chooseTribute(s, hand);
    const selector = widgetSelector + ' [data-action="tribute-' + tribute + '"]:enabled';
    if (tribute && await visible(selector)) {
        await click(selector);
        log('used class ability', { classId: s.classId, action: tribute + ' tribute', sector: s.sector, turn: s.turn });
        return tribute + ' tribute';
    }
    return false;
}

function bloodDie(s, hand) {
    const { unused, afford, defend, atk, minion, mana, control, aoe, nuke, sig, reflectsDamage,
        fragments, compilerMechs, spendableRerolls } = hand;
    const { risk, firstDefend, weak } = s.blood;
    const highRisk = risk >= s.hp - 5;
    const room = s.allies < s.maxAllies;
    const panopticon = s.enemy.name === 'THE PANOPTICON';
    const needsThrall = panopticon && !s.allies && s.phase !== 3;
    const healing = s.hp <= s.max - 3 && defend;
    const shieldGain = firstDefend ? (s.relics.includes('iron_lung') ? 5 : 0)
        + (s.relics.includes('fusion_voltaic_bulwark') ? 8 : 0) : 0;
    const protection = shieldGain && defend;
    const generate = mana && s.hp > 3 && mana;
    const weaken = !weak && s.upgrades.includes('EARTHQUAKE') && aoe;
    const hit = nuke || sig || atk || aoe;
    if (s.enemy.nullify) {
        // Feed Analyse a low-value face. Never sacrifice the only summon
        // when Eye Lock would double the incoming volley.
        return mana || (!needsThrall && minion) || (!protection && defend) || atk || aoe || sig || defend || control || nuke || minion;
    }
    if (reflectsDamage) {
        // Reflection is per strike. A healthy Mirror is still safe to chip
        // with Bite or Rend. Leave room for the next volley and for crits,
        // and never rely on Lifesteal to survive a lethal reflection.
        const rate = (s.enemy.kind === 'mirror' ? 0.4 : 0) + (s.enemy.affixes.includes('Reflector') ? 0.5 : 0);
        const safe = [sig, atk].find(d => d?.power > 0
            && s.hp + s.shield > Math.ceil(d.power * rate * 2) + risk + 4);
        return (!s.constrict && control) || protection || healing || (room && minion)
            || safe || (s.mana < 3 && generate) || (!spendableRerolls && minion);
    }
    const finish = afford.find(d => d.power >= s.enemy.hp + s.enemyShield);
    if (finish) return finish;
    if (needsThrall && minion) return minion;
    if (!s.constrict && risk >= 8 && control) return control;
    if (highRisk && weaken) return weaken;
    if (s.mana < 5 && generate && unused.some(d => d.cost > s.mana && ['METEOR', 'CONSTRICT', 'EARTHQUAKE'].includes(d.type))) return mana;
    if (s.upgrades.includes('BLD_MANA') && !s.enemy.frail && !fragments && !compilerMechs && hit && s.hp > 8 && mana) return mana;
    if (s.enemy.armed && hit) return hit;
    const amplify = afford.find(d => d.type === 'OVERCHARGE');
    if (amplify && !fragments && !compilerMechs && hit && !s.enemy.frail) return amplify;
    // Re-evaluate the threat after each play. When only one die remains,
    // reroll for control instead of using an action that still leaves us dead.
    if (unused.length === 1 && spendableRerolls && highRisk && !nuke) {
        if ((protection || healing) && risk < shieldGain + Math.min(s.max, s.hp + (s.upgrades.includes('BLD_DEFEND') ? 5 : 3))) return defend;
        if (sig && s.hp < s.max && risk < s.max) return sig;
        return null;
    }
    if (protection && (risk || s.hp < s.max)) return defend;
    if (nuke) return nuke;
    if (aoe && (fragments || weaken)) return aoe;
    if (sig || atk) return sig || atk;
    if (healing) return defend;
    if (minion && room) return minion;
    if (protection) return defend;
    if (aoe && s.hostiles.length >= 2) return aoe;
    if (s.mana < 3 && generate && (unused.length > 1 || !spendableRerolls)) return mana;
    if (spendableRerolls) return null;
    return aoe || (!s.constrict && control) || (s.hp < s.max && defend) || minion
        || (s.mana < 5 && generate) || defend;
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
    if (s.classId === 'bloodstalker') return bloodDie(s, hand) || null;
    const prioritizeDefense =
        (s.classId === 'sentinel' && !!atk && s.shield < 50) ||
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
        const possibleRerolls = s.rerolls + s.rerollTokens;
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
    const reinforce = ['summoner', 'bloodstalker'].includes(s.classId) && s.allies === s.maxAllies && weakestAlly;
    const hive = s.enemy?.name === 'HIVE PROTOCOL';
    const stopMarked = hive && priorityMinion?.marked && (s.hp + s.shield < 25 || s.hp <= s.max * 0.45);
    const targetAdd =
        priorityMinion &&
        !(s.classId === 'bloodstalker' && die.power >= s.enemy.hp + s.enemyShield) &&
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

export async function combatAction(s, controls, usedRerolls = 0) {
    const hand = assess(s, usedRerolls);
    const line = finishingLine(s, hand);
    const decision = (action, reason) => Number.isFinite(s.risk)
        ? { ...action, reason, lethal: line.map(d => d.type) } : action;
    if (line.length) {
        const die = line[0];
        if (die.slot === 'mana') return decision({ kind: 'die', die, target: s.player }, 'Fund a possible finish with Mana');
        return decision({ kind: 'die', die, target: s.enemy }, s.blindRate
            ? 'Attempt the finish before rerolling, then check for a Blind miss'
            : 'Attempt the shortest affordable finish');
    }
    const ability = await activateAbility(s, hand, controls);
    if (ability) return decision({ kind: 'ability', ability }, 'Use ' + ability + ' before spending a die');
    const plan = s.classId === 'annihilator' && !s.realityShift ? annihilatorPlay(s, hand) : null;
    const die = plan ? plan.die : chooseDie(s, hand);
    if (die) return decision({ kind: 'die', die, target: plan?.target || chooseTarget(s, die, hand) }, plan?.reason ||
        (s.enemy.nullify ? 'Break Analyse' : 'Play ' + die.type + ' according to class priorities'));
    if (hand.spendableRerolls > 0 && hand.canReroll && (await controls.visible('#btn-reroll'))) {
        return decision({ kind: 'reroll' }, plan?.reason || (hand.emergency ? 'Seek protection against lethal damage'
            : hand.reflectsDamage ? 'Avoid a dangerous reflection' : 'Search for a better playable die'));
    }
    return decision({ kind: 'end' }, s.rerollCost > 0 ? 'Preserve HP instead of buying a reroll'
        : 'No preferred playable die or free reroll remains');
}
