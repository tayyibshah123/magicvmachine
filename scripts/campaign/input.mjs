// In-page reads observe the current hand and the live canvas only. Every
// action uses real touch input. Timing prompts are forbidden.
export async function createControls(page, trace) {
    const touch = await page.context().newCDPSession(page);
    await touch.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 2 });
    const touchPoint = (type, x, y) =>
        touch.send('Input.dispatchTouchEvent', {
            type,
            touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }]
        });
    async function nativeTap(x, y) {
        await touchPoint('touchStart', x, y);
        await touchPoint('touchEnd');
    }

    const short = (ms) => page.waitForTimeout(ms);
    async function wait(predicate, arg, timeout = 15000) {
        const handle = await page.waitForFunction(predicate, arg, { timeout });
        await handle.dispose();
    }
    const visible = async (selector) => page.locator(selector).first().isVisible();
    const click = async (selector) => {
        trace('tap', { selector });
        const locator = page.locator(selector).first();
        if (selector.startsWith('#class-ability-widget [data-action="tribute-')) {
            // Grand Tribute pulses continuously. Its centre stays put, so
            // check what a real touch would hit without waiting for stillness.
            const point = await locator.evaluate(button => {
                const box = button.getBoundingClientRect();
                const x = box.left + box.width / 2, y = box.top + box.height / 2;
                if (button.disabled || !button.contains(document.elementFromPoint(x, y))) return null;
                return { x, y };
            }, undefined, { timeout: 3000 });
            if (!point) throw new Error('Tribute is not reachable by touch: ' + selector);
            await nativeTap(point.x, point.y);
            return;
        }
        if (['#btn-end-turn', '#btn-reroll'].includes(selector)) {
            if (!(await locator.isEnabled())) return;
            const rect = await locator.boundingBox();
            if (rect) await nativeTap(rect.x + rect.width / 2, rect.y + rect.height / 2);
            return;
        }
        if (selector.startsWith('#dice-container ')) {
            await wait(
                (selector) => !document.querySelector(selector)?.classList.contains('die-entering'),
                selector,
                7000
            );
        }
        await locator.tap({ timeout: 10000 });
    };
    async function drag(die, target) {
        const selector = '#dice-container .die[data-die-id="' + die.id + '"]';
        await wait(
            (selector) => !document.querySelector(selector)?.classList.contains('die-entering'),
            selector,
            6000
        );
        if (!target || !Number.isFinite(target.x) || !Number.isFinite(target.y))
            throw new Error('No reachable die target ' + JSON.stringify({ die, target }));
        const box = await page
            .locator(selector)
            .boundingBox({ timeout: 1000 })
            .catch(() => null);
        // Support actions and rerolls can replace the original DOM face in the
        // frame between reading the hand and starting the drag. Re-read state.
        if (!box) return false;
        trace('drag', { die: die.type, slot: die.slot, target });
        const startX = box.x + box.width / 2;
        const startY = box.y + box.height / 2;
        await touchPoint('touchStart', startX, startY);
        for (let step = 1; step <= 7; step++) {
            await touchPoint(
                'touchMove',
                startX + ((target.x - startX) * step) / 7,
                startY + ((target.y - startY) * step) / 7
            );
        }
        await touchPoint('touchEnd');
        return true;
    }
    return { click, drag, inspect: () => inspect(page), short, visible, wait };
}

const inspect = (page) => page.evaluate(campaignSnapshot);

// This function runs in the page. Unit fixtures supply the same game modules
// directly, so they exercise the browser snapshot without a second copy.
export async function campaignSnapshot(modules) {
        const { Breakout } = modules ?? await import(new URL('src/services/breakout.js', location.href).href);
        const { DICE_TYPES, SKILL_DAMAGE, REFLECT_DAMAGE, STATE } = modules ?? await import(new URL('src/constants.js', location.href).href);
        const { ClassAbility } = modules ?? await import(new URL('src/ui/class-ability.js', location.href).href);
        const { Progress } = modules ?? await import(new URL('src/services/class-progress.js', location.href).href);
        const { isDirectAttack } = modules ?? await import(new URL('src/services/intent-inspection.js', location.href).href);
        const g = Game,
            rect = g.canvas.getBoundingClientRect();
        const rel = (entity) =>
            entity && { x: rect.x + (entity.x / 1080) * rect.width, y: rect.y + (entity.y / 1920) * rect.height };
        const show = (selector) => {
            const el = document.querySelector(selector);
            return !!el && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
        };
        const enemy = g.enemy,
            player = g.player;
        const combat = !!(player && enemy && g.currentState === STATE.COMBAT);
        const visible = combat && enemy.showIntent !== false && !g._customHideIntentNumbers && !g._stagedOnboarding;
        const locked = g.inputLocked || g._combatActionDepth > 0 || g._endTurnRunning ||
            g._winCombatRunning || g._rerollTimeout != null || g._revivePending != null;
        const acting = combat && player.currentHp > 0 && enemy.currentHp > 0 && !locked &&
            !g.paused && !document.hidden && !g._saveProblem && !g._isCombatHelpOpen();
        const allies = (player?.minions || []).filter(m => m.currentHp > 0);
        // A Bomb Bot using its final charge disappears before Eye Lock checks
        // for allies. A surviving upgraded bot can still prevent the doubling.
        const survivors = !combat || g.hasPact('hunger') ? [] : allies.filter(m =>
            player.traits.minionName !== 'Bomb Bot' || m.charges > 1);
        const intents = [];
        const blindRate = enemy?.blindProtocol ? enemy.blindRate ?? 0.2 : 0;
        let risk = 0, remainingShield = player?.shield || 0, riskUncertain = !visible || !!blindRate;
        if (visible) {
            // Forecast with separate actor views. Use the same incoming damage
            // rules as the HUD without spending live Shield, armour or Ricochet.
            const view = Object.create(g);
            const hero = view.player = Object.assign(Object.create(player), { minions: survivors });
            view._HP_THREATENING_INTENTS = new Set([...g._HP_THREATENING_INTENTS, 'self_destruct', 'minion_strike']);
            const defence = g._forecastDefences();
            const forecast = (intent, source = enemy, possiblyRandom = false) => {
                const { type } = intent;
                const direct = isDirectAttack(type);
                const random = possiblyRandom || !!(direct && survivors.length && (intent.random || enemy.dimensionActive));
                const ally = direct && !random && survivors.includes(intent.target) && intent.target;
                const area = ['aoe_sweep', 'frost_aoe', 'immolate', 'cataclysm'].includes(type);
                const hits = type === 'multi_attack' ? intent.hits || 1 : 1;
                const target = random ? 'random' : ally ? ally.name : area ? 'all' :
                    view._HP_THREATENING_INTENTS.has(type) ? 'player' : 'enemy';
                // Reserve a possible hit on the player. Never sample a target.
                const value = source === enemy ? g._intentValue(intent, ally || player) : intent.val;
                view.enemy = source;
                const preview = view._intentShieldSplit({ ...intent, target: ally || hero, random: false }, value, defence);
                const hpLoss = preview?.bleed ?? (defence.uncertain && view._HP_THREATENING_INTENTS.has(type) ? value * hits : 0);
                const uncertain = random || !!defence.uncertain || !!blindRate || type === 'mirror_attack';
                intents.push({ type, hits, target, value, hpLoss, uncertain });
                risk += hpLoss;
                riskUncertain ||= uncertain;
            };
            for (const intent of enemy.nextIntents || []) forecast(intent);
            let available = survivors.length;
            for (const m of enemy.minions || []) {
                if (m.currentHp <= 0 || m._pacifist) continue;
                if (m.isVoidSpawn && available > 0) { available--; continue; }
                const mirror = enemy.kind === 'mirror';
                const random = !mirror && m !== enemy._markedDrone && available > 0;
                forecast({ type: 'minion_strike', val: g._hostileShotPower(m, mirror) }, m, random);
            }
            remainingShield = defence.shield;
        }
        const freeReroll = combat && (g.hasPact('silence') || (player.hasRelic('dice_cache') && !g.freeRerollUsedThisTurn));
        const rerollButton = document.getElementById('btn-reroll');
        const canReroll = combat && Progress.shared('reroll') && !g._customDisableReroll &&
            g._rerollCandidates().length && show('#btn-reroll');
        // The game labels replacement costs, including Blood rerolls and Fracture.
        const rerollCost = canReroll ? Number(rerollButton.getAttribute('aria-label')?.match(/(\d+) HP/)?.[1] || 0) : null;
        const rerollReady = !!(acting && canReroll && !rerollButton.disabled && player.currentHp > rerollCost);
        const heatSelector = '#class-ability-widget [data-action="heat-vent"]';
        const vent = combat && player.classId === 'annihilator' && Progress.has('annihilator', 300) &&
            show(heatSelector) && document.querySelector(heatSelector);
        const ventReady = !!(acting && vent && !vent.disabled);
        const baseVent = vent && Number(vent.title.match(/^Vent for (\d+) base damage/)?.[1] || 0);
        const ventPrice = baseVent ? Number(vent.title.match(/(\d+) self damage/)?.[1]) : 0;
        // Budget for status penalties even when shields might absorb the hit.
        const ventCost = ventPrice ? Math.max(ventPrice,
            player._incomingPower(ventPrice, null) + Number(player._glassLensIncomingDebt > 0)) : 0;
        const ventPower = baseVent ? g.calculateCardDamage(baseVent, 'EARTHQUAKE', enemy, { peek: true }) : 0;
        const ventBonus = ventReady && !baseVent ? Number(vent.title.match(/×(\d+(?:\.\d+)?)/)?.[1] || 1) : 1;
        const blood = combat && player.classId === 'bloodstalker' ? (() => {
            const tributes = {};
            for (const btn of document.querySelectorAll('#class-ability-widget .ca-tribute:enabled')) {
                if (!btn.getClientRects().length) continue;
                const cost = Number(btn.title.match(/\((\d+) HP\)/)?.[1]);
                const base = Number(btn.title.match(/(\d+) base damage/)?.[1]);
                if (cost) tributes[btn.dataset.action.slice('tribute-'.length)] = {
                    cost, power: base ? g.calculateCardDamage(base, 'ATTACK', enemy, { peek: true }) : 0
                };
            }
            return {
                risk, tributes, firstDefend: !g.firstDefendUsedThisTurn,
                recompileSoon: /Recompile in 1(?!\d)/i.test(document.querySelector('#boss-combat-status')?.textContent || ''),
                weak: !!enemy.hasEffect('weak'),
                freeReroll: !!player.hasRelic('dice_cache') && !g.freeRerollUsedThisTurn
            };
        })() : undefined;
        return {
            blood,
            risk, remainingShield, riskUncertain, intents, blindRate,
            eyeLock: !!(enemy?.eyeLockTurns > 0),
            survivingAllies: survivors.length,
            weak: !!enemy?.hasEffect('weak'), frail: !!player?.hasEffect('frail'), playerWeak: !!player?.hasEffect('weak'),
            overflow: !!g.comboOverflow, freeReroll, rerollReady, rerollCost,
            rerollEarned: !!g._firstDamageDiePlayed,
            ventReady, ventCost, ventPower, ventBonus,
            overclock: vent ? ClassAbility.peekDamageMultiplier('ANH_ATTACK') : 1,
            state: Object.keys(STATE).find((k) => STATE[k] === g.currentState),
            room: Breakout._room?.id,
            wait: Breakout._room?.sequence?.[Breakout._beatIdx]?.wait,
            sector: g.sector,
            node: g.map?.currentIdx,
            checkpoint: g._campaignCheckpoint,
            classId: player?.classId,
            career: g._lastClassAward,
            xp: JSON.parse(localStorage.getItem('mvm_class_progress_v1') || 'null')?.xp?.[player?.classId],
            runs: Number(localStorage.getItem('mvm_runs_started') || 0),
            sparks: g.sparks,
            meta: [...g.metaUpgrades],
            assist: [1, 2, 3, 4, 5].filter((i) => localStorage.getItem('mvm_assist_active' + i) === '1'),
            stage: g._firstCampaignStage(),
            rewardReceipt: g.pendingReward,
            pace: g.combatPaceMult || 1,
            rematch: show('#opening-rematch[open] #retry-opening'),
            opening: g._opening,
            openingResult: JSON.parse(localStorage.getItem('mvm_opening_result_v1') || 'null'),
            historyCount: JSON.parse(localStorage.getItem('mvm_run_history') || '[]').length,
            currencyLifetime: g.sparksLifetime,
            fastBanners: !!g.fastPhaseBanners,
            reducedMotion: !!g._userReducedMotion,
            rules: g._runRules,
            maxAllies: player?.maxMinions || 3,
            turn: g.turnCount,
            hp: player?.currentHp,
            max: player?.maxHp,
            mana: player?.mana,
            baseMana: player?.baseMana,
            manaCap: player ? g._manaCap(player) : undefined,
            shield: player?.shield || 0,
            enemyShield: enemy?.shield || 0,
            frags: g.techFragments,
            currentRest: show('#screen-rest.active'),
            currentShop: show('#screen-shop.active'),
            module: show('#screen-module-pick.active'),
            pause: show('#pause-overlay.active'),
            recap: show('.combat-recap.active [data-action="skip"]'),
            consent: show('[data-consent="denied"]'),
            unexpectedPrompt: !!g.qte?.active || typeof g.startQTE === 'function',
            damageLocked: locked,
            rerolls: g.rerolls,
            dice: g.dicePool.map((d) => {
                const data = DICE_TYPES[d.type];
                const cost = player ? g._dieCost(data).effectiveCost : 0;
                const slot = g._dieSlot(d.type);
                const pierce = d.type === 'SIGNATURE' && player?.classId === 'annihilator';
                let power, hits, reflect;
                if (combat && data && !d.used && !d.archived && g._isAttackSlot(d.type)) {
                    const upgraded = player.hasDiceUpgrade(d.type);
                    const base = data.isSignature ? g._signaturePower(data.signatureTier)
                        : g._attackDieBaseDamage(d.type, upgraded, Math.max(0, player.mana - cost));
                    hits = (slot === 'attack' && g.comboDoubleStrike && !g.comboFlurry)
                        ? 2 : (upgraded && SKILL_DAMAGE[d.type]?.hits) || 1;
                    const peek = target => g.calculateCardDamage(base, d.type, target, { peek: true, die: d, upgraded });
                    const damage = peek(enemy);
                    power = damage * hits;
                    reflect = 0;
                    const area = data.target === 'all_enemies' || (slot === 'attack' && g.comboFlurry);
                    const splash = upgraded && d.type === 'ANH_ATTACK';
                    for (const target of area || splash ? [enemy, ...enemy.minions] : [enemy]) {
                        if (target.currentHp <= 0) continue;
                        const mirror = target.reflectsOnContact();
                        const elite = target.affixes?.includes('Reflector');
                        if (!mirror && !elite && !target.thorns && target.glitchMod?.id !== 'thorns') continue;
                        const hit = target === enemy ? damage : area ? peek(target) : Math.max(1, Math.floor(damage * 0.2));
                        let shield = pierce ? 0 : target.shield || 0, hp = target.currentHp;
                        for (let i = 0; i < hits && hp > 0; i++) {
                            const dealt = Math.max(0, hit - shield);
                            shield = Math.max(0, shield - hit);
                            if (!dealt) continue;
                            hp -= dealt;
                            if (mirror) reflect += Math.max(1, Math.floor(dealt * REFLECT_DAMAGE.mirror));
                            if (elite) reflect += Math.max(1, Math.floor(dealt * REFLECT_DAMAGE.elite));
                            reflect += (target.thorns || 0) + (target.glitchMod?.id === 'thorns' ? 2 : 0);
                        }
                    }
                }
                return {
                    power, hits, reflect, pierce,
                    playable: !!(acting && data && !d.used && !d.archived && cost <= player.mana),
                    id: d.id,
                    type: d.type,
                    used: d.used,
                    sealed: d.sealed,
                    archived: d.archived,
                    selected: d.selected,
                    slot,
                    target: data?.target,
                    cost
                };
            }),
            enemy: enemy && {
                name: enemy.name,
                hp: enemy.currentHp,
                max: enemy.maxHp,
                boss: enemy.isBoss,
                assistActive: !!enemy.assistActive,
                floor: enemy.isBoss && enemy.phase < 3
                    ? Math.max(0, Math.ceil(enemy.maxHp * (enemy.phase === 1 ? 0.5 : 0.2)) - 1) : 0,
                kind: enemy.kind,
                thorns: (enemy.thorns || 0) + (enemy.glitchMod?.id === 'thorns' ? 2 : 0),
                affixes: enemy.affixes || [],
                nullify: !!player?._panopticonNullifyFirst,
                frail: !!enemy.hasEffect('frail'),
                armed: !!enemy._armedDetonate && !enemy._detonated,
                ...rel(enemy)
            },
            hostiles: Array.isArray(enemy?.minions)
                ? enemy.minions
                      .filter((x) => x.currentHp > 0)
                      .map((x) => ({
                          hp: x.currentHp,
                          shield: x.shield,
                          name: x.name,
                          marked: enemy.showIntent !== false && x === enemy._markedDrone,
                          pacifist: !!x._pacifist,
                          ...rel(x)
                      }))
                : [],
            companions: allies.map((x) => ({ name: x.name, hp: x.currentHp, shield: x.shield, charges: x.charges, ...rel(x) })),
            allies: allies.length,
            player: rel(player),
            summon: rel({ x: 540, y: 950 }),
            upgrades: player?.diceUpgrades,
            relics: player?.relics.map((r) => r.id),
            endlessMode: g.endlessMode,
            damageTier: g._activeSectorMech,
            phase: enemy?.phase,
            realityShift: !!player?.hasEffect('reality_shift'),
            constrict: enemy?.hasEffect('constrict')?.duration || 0,
            ricochet: player?.ricochetStacks || 0,
            rerollTokens: player?.rerollTokens || 0,
            widget: document.getElementById('class-ability-widget')?.className,
            heat: Number.parseInt(document.querySelector('.ca-heat-fill')?.style.width || '0', 10),
            incoming: (visible ? enemy.nextIntents || [] : [])
                .filter((intent) => {
                    if (['aoe_sweep', 'frost_aoe', 'immolate'].includes(intent.type)) return true;
                    return (
                        [
                            'attack',
                            'multi_attack',
                            'purge_attack',
                            'chaotic_act',
                            'mirror_attack',
                            'observer_strike',
                            'burrow_resurge'
                        ].includes(intent.type) &&
                        (!intent.target || intent.target === player || intent.target.currentHp <= 0)
                    );
                })
                .reduce((total, intent) => total + (intent.effectiveVal ?? intent.val ?? 0) * (intent.hits || 1), 0),
            route: g.map?.nodes
                .filter((n) => n.status === 'available')
                .map((n) => ({
                    id: n.id,
                    type: n.type,
                    shift: n.shifting,
                    iced: g.map.icedEdges?.has?.(g.map.currentIdx + '|' + n.id)
                })),
            hazards: Array.from(g.map?.icedEdges || []),
            glitched: Array.from(g.map?.glitchedEdges || []),
            stat: g.runStats && {
                turns: g.runStats.turns,
                kills: g.runStats.kills,
                damage: g.runStats.totalDamage,
                criticalHits: g.runStats.criticalHits,
                fullBlocks: g.runStats.perfectBlocks,
                rerolls: g.runStats.rerollsUsed,
                damageTaken: g.runStats.damageTaken
            }
        };
}

export function auditDefaults(s) {
    if (s.unexpectedPrompt || s.pace !== 1 || s.fastBanners || s.reducedMotion)
        throw new Error('Unexpected non-default timing or presentation setting ' + JSON.stringify(s));
    if (s.state === 'MAP' && (s.rules?.difficulty !== 'operator' || s.rules?.ascension !== 0 || s.endlessMode))
        throw new Error('Not an Operator campaign ' + JSON.stringify(s));
}
