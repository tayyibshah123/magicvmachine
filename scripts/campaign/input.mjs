// In-page reads observe the current hand and the live canvas only. Every
// action, including QTEs, uses real touch input on this profile. Don't freeze
// the timing ring or route input through the game's own combat methods.
export async function createControls(page, trace, timings) {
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
    async function tapTiming(qte) {
        try {
            const handle = await page.waitForFunction(
                ({ id, waveIdx }) => {
                    const q = Game.qte;
                    if (!q?.active || q.id !== id || q.waveIdx !== waveIdx) return { missed: true };
                    if (
                        q.phase !== 'active' ||
                        Game.inputCooldown > 0 ||
                        q.radius > 39 * (q.qteScale || 1) ||
                        q.radius < 16 * (q.qteScale || 1)
                    )
                        return false;
                    const r = Game.canvas.getBoundingClientRect();
                    return {
                        x: r.x + (q.targetX / 1080) * r.width,
                        y: r.y + (q.targetY / 1920) * r.height,
                        radius: q.radius,
                        pattern: q.pattern
                    };
                },
                qte,
                { polling: 'raf', timeout: 4000 }
            );
            const point = await handle.jsonValue();
            if (!point.missed && Number.isFinite(point.x) && Number.isFinite(point.y)) {
                await nativeTap(point.x, point.y);
                timings.taps++;
            } else timings.missedWindows++;
            trace('qte', { id: qte.id, wave: qte.waveIdx, type: qte.type, ...point });
            await handle.dispose();
        } catch (error) {
            if (error.name !== 'TimeoutError') throw error;
            timings.timedOut++;
            trace('qte-timeout', { id: qte.id, wave: qte.waveIdx, type: qte.type });
        }
    }
    return { click, drag, inspect: () => inspect(page), short, tapTiming, visible, wait };
}

const inspect = (page) =>
    page.evaluate(async () => {
        const { Breakout } = await import(new URL('src/services/breakout.js', location.href).href);
        const { DICE_TYPES, STATE } = await import(new URL('src/constants.js', location.href).href);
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
        return {
            state: Object.keys(STATE).find((k) => STATE[k] === g.currentState),
            room: Breakout._room?.id,
            wait: Breakout._room?.sequence?.[Breakout._beatIdx]?.wait,
            sector: g.sector,
            node: g.map?.currentIdx,
            checkpoint: g._campaignCheckpoint,
            classId: player?.classId,
            runs: Number(localStorage.getItem('mvm_runs_started') || 0),
            sparks: g.sparks,
            meta: [...g.metaUpgrades],
            assist: [1, 2, 3, 4, 5].filter((i) => localStorage.getItem('mvm_assist_active' + i) === '1'),
            stage: g._firstCampaignStage(),
            rewardReceipt: g.pendingReward,
            pace: g.combatPaceMult || 1,
            wider: !!g.qteWiderWindow,
            rematch: show('#opening-rematch[open] #retry-opening'),
            opening: g._opening,
            openingResult: JSON.parse(localStorage.getItem('mvm_opening_result_v1') || 'null'),
            historyCount: JSON.parse(localStorage.getItem('mvm_run_history') || '[]').length,
            currencyLifetime: g.sparksLifetime,
            fastBanners: !!g.fastPhaseBanners,
            reducedMotion: !!g._userReducedMotion,
            rules: g._runRules,
            qteAuto: g.autoQTE,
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
            qte: g.qte?.active
                ? {
                      id: g.qte.id,
                      phase: g.qte.phase,
                      waveIdx: g.qte.waveIdx,
                      type: g.qte.type,
                      radius: g.qte.radius,
                      cooldown: g.inputCooldown,
                      ...rel({ x: g.qte.targetX, y: g.qte.targetY })
                  }
                : null,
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
                return {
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
            qteRerolls: player?.qteRerolls || 0,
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
                perfect: g.runStats.perfectQTEs,
                prompts: g.runStats.totalQTEs,
                rerolls: g.runStats.rerollsUsed,
                damageTaken: g.runStats.damageTaken
            }
        };
    });

export function auditDefaults(s) {
    if (s.qteAuto || s.qte?.phase === 'auto' || s.pace !== 1 || s.wider || s.fastBanners || s.reducedMotion)
        throw new Error('Unexpected non-default timing or presentation setting ' + JSON.stringify(s));
    if (s.state === 'MAP' && (s.rules?.difficulty !== 'operator' || s.rules?.ascension !== 0 || s.endlessMode))
        throw new Error('Not an Operator campaign ' + JSON.stringify(s));
}
