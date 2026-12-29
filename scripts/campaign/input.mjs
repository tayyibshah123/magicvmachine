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

const inspect = (page) =>
    page.evaluate(async () => {
        const { Breakout } = await import(new URL('src/services/breakout.js', location.href).href);
        const { DICE_TYPES, SKILL_DAMAGE, STATE } = await import(new URL('src/constants.js', location.href).href);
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
        // Use the same read-only previews as Inspect Move and the die tooltips.
        // No rolls, live defence spending or predictions of random targets.
        const bloodCombat = player?.classId === 'bloodstalker' && enemy && g.currentState === STATE.COMBAT;
        const blood = bloodCombat ? (() => {
            const defence = g._forecastDefences();
            let risk = 0;
            const visible = enemy.showIntent !== false && !g._customHideIntentNumbers;
            if (visible) {
                for (const intent of enemy.nextIntents || []) {
                    const value = g._intentValue(intent);
                    const preview = g._intentShieldSplit(intent, value, defence);
                    if (preview) risk += preview.bleed;
                    else if (intent.type === 'self_destruct' || (defence.uncertain && g._HP_THREATENING_INTENTS.has(intent.type)))
                        risk += value * (intent.hits || 1);
                }
            }
            // Reserve for enemy minions separately. Even with Thralls alive,
            // a random shot can still hit the player.
            for (const m of enemy.minions || []) {
                if (m.currentHp <= 0 || m._pacifist) continue;
                const hit = player._incomingPower(g._hostileShotPower(m, enemy.kind === 'mirror'), m, defence.frail);
                const leak = Math.max(0, hit - defence.shield);
                defence.shield = Math.max(0, defence.shield - hit);
                if (leak) risk += leak + 1;
            }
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
            damageLocked:
                g.inputLocked ||
                g._combatActionDepth > 0 ||
                g._endTurnRunning ||
                g._winCombatRunning ||
                g._rerollTimeout != null ||
                g._revivePending != null,
            rerolls: g.rerolls,
            dice: g.dicePool.map((d) => {
                const data = DICE_TYPES[d.type];
                const cost = player ? g._dieCost(data).effectiveCost : 0;
                let power;
                if (blood && !d.used && !d.archived && g._isAttackSlot(d.type)) {
                    const upgraded = player.hasDiceUpgrade(d.type);
                    const base = data.isSignature ? g._signaturePower(data.signatureTier)
                        : g._attackDieBaseDamage(d.type, upgraded, Math.max(0, player.mana - cost));
                    const hits = (d.type === 'BLD_ATTACK' && g.comboDoubleStrike && !g.comboFlurry)
                        ? 2 : (upgraded && SKILL_DAMAGE[d.type]?.hits) || 1;
                    power = g.calculateCardDamage(base, d.type, enemy, { peek: true, die: d, upgraded }) * hits;
                }
                return {
                    power,
                    id: d.id,
                    type: d.type,
                    used: d.used,
                    sealed: d.sealed,
                    archived: d.archived,
                    selected: d.selected,
                    slot: g._dieSlot(d.type),
                    target: data?.target,
                    cost
                };
            }),
            enemy: enemy && {
                name: enemy.name,
                hp: enemy.currentHp,
                max: enemy.maxHp,
                boss: enemy.isBoss,
                kind: enemy.kind,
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
            companions: (player?.minions || [])
                .filter((x) => x.currentHp > 0)
                .map((x) => ({ name: x.name, hp: x.currentHp, shield: x.shield, ...rel(x) })),
            allies: player?.minions.filter((x) => x.currentHp > 0).length || 0,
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
            incoming: (enemy?.showIntent === false ? [] : enemy?.nextIntents || [])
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
    });

export function auditDefaults(s) {
    if (s.unexpectedPrompt || s.pace !== 1 || s.fastBanners || s.reducedMotion)
        throw new Error('Unexpected non-default timing or presentation setting ' + JSON.stringify(s));
    if (s.state === 'MAP' && (s.rules?.difficulty !== 'operator' || s.rules?.ascension !== 0 || s.endlessMode))
        throw new Error('Not an Operator campaign ' + JSON.stringify(s));
}
