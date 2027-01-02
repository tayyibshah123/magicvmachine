// The prison opens class selection directly. Later attempts use the
// full class picker to select the requested class and difficulty.
import { rewardScore } from './strategy.mjs';

export function createJourney({ page, requestedClass, controls, log, screenshot }) {
    const { click, drag, inspect, short, visible, wait } = controls;
    async function startRequestedClass({ afterTutorial = false } = {}) {
        if (afterTutorial) {
            await page.locator('#screen-char-select.active .char-card').first().waitFor();
            await wait(() => {
                const button = document.getElementById('btn-view-operator');
                return button?.offsetHeight && getComputedStyle(button).visibility === 'visible'
                    && Number(getComputedStyle(button).opacity) >= .95;
            });
            await short(350);
            await screenshot('choose-first-class');
        } else {
            await click('#btn-browse-classes');
            await click(`.diff-frame[data-tier="operator"]`);
        }
        await click(`.char-card[data-class-id="${requestedClass}"]`);
        await page.locator('#btn-view-operator[data-class-id="' + requestedClass + '"]').waitFor();
        if (await visible('#char-detail-overlay')) throw new Error('Class guide opened during selection');
        await short(450);
        await screenshot('selected-' + requestedClass);
        await click('#btn-view-operator');
        await wait(
            (expected) =>
                Game.player?.classId === expected &&
                Game.map?.currentIdx === 'start' &&
                !!document.querySelector('#screen-map.active'),
            requestedClass
        );
        const start = await inspect();
        if (start.stat?.turns || start.sector !== 1 || start.stat?.kills || start.classId !== requestedClass)
            throw new Error('Campaign did not reset properly ' + JSON.stringify(start));
        const saved = await page.evaluate(() => {
            const data = JSON.parse(Game._readSaveRaw());
            return { classId: data?.player?.classId, sector: data?.sector, node: data?.map?.currentIdx };
        });
        if (saved.classId !== requestedClass || saved.sector !== 1 || saved.node !== 'start')
            throw new Error('Selected class missing from the initial map save ' + JSON.stringify(saved));
        return start;
    }

    async function spendEarnedSparks(attempt) {
        await click('#btn-upgrades');
        await page.locator('#upgrade-list .sanctuary-category').first().waitFor();
        if (await visible('#sanctuary-intro.show')) await click('#btn-sanctuary-intro-dismiss');
        const cards = await page.evaluate(async () => {
            const { META_UPGRADES, SPARKS_UPGRADES } = await import(new URL('src/constants.js', location.href).href);
            return [...META_UPGRADES, ...SPARKS_UPGRADES].map(({ id, name, cost }) => ({ id, name, cost }));
        });
        const priorities = [
            'm_life',
            'm_shield',
            'm_dmg',
            'cls_' + requestedClass,
            'm_thorn',
            ...(requestedClass === 'annihilator' ? [] : ['m_reroll']),
            'm_mana',
            'm_relic',
            'm_minion_atk',
            's_signature',
            'm_cache_primer',
            'm_discount',
            'm_greed'
        ];
        const purchases = [];
        for (const id of priorities) {
            const s = await inspect();
            if (s.meta.includes(id)) continue;
            const card = cards.find((c) => c.id === id);
            if (!card || s.sparks < card.cost) break;
            // A recommendation lives above the catalogue. Other cards
            // require a real tap on their category before they are reachable.
            const item = id.startsWith('cls_') ? '.specialisation-pick' : '[data-upgrade="' + id + '"]';
            const closed = page.locator('#upgrade-list details:not([open])').filter({ has: page.locator(item) });
            if (await closed.count()) await closed.locator('summary').tap();
            if (id === 'cls_' + requestedClass) {
                const portrait = page.locator(`#upgrade-list .specialisation-pick[data-operator="${requestedClass}"]`);
                await portrait.tap({ timeout: 8000 });
                if (await portrait.getAttribute('aria-pressed') !== 'true')
                    throw new Error('Sanctuary did not select ' + requestedClass);
            }
            const target = page
                .locator('#upgrade-list .upgrade-card:not(.unlocked)')
                .filter({ has: page.getByText(card.name, { exact: true }) });
            await target.tap({ timeout: 8000 });
            await wait((id) => Game.metaUpgrades.includes(id), id, 3500);
            const result = await inspect();
            if (result.sparks !== s.sparks - card.cost)
                throw new Error(
                    'Sanctuary purchase mismatch ' + JSON.stringify({ card, before: s.sparks, after: result.sparks })
                );
            purchases.push(card);
            log('earned purchase', { card, before: s.sparks, after: result.sparks });
        }
        attempt.purchases = purchases;
        await screenshot('sanctuary');
        await click('#btn-back-meta');
    }

    async function reward(selector) {
        const player = await inspect();
        const review = await visible('#screen-reward.active.ranked-win');
        const hasFusions = review && await visible('#screen-reward .fusion-list-button');
        const cards = page.locator(selector);
        if (!hasFusions) await cards.first().waitFor({ state: 'visible', timeout: 15000 });
        const choices = (await cards.allTextContents()).map((text, i) => ({ text, i }));
        // Fusion recipes have their own page. Inspect it before applying the same
        // selection policy so a good fusion is still considered alongside cards.
        if (hasFusions) {
            await click('#screen-reward .fusion-list-button');
            const recipes = page.locator('#reward-review button[data-fusion]');
            await recipes.first().waitFor();
            for (const recipe of await recipes.all()) {
                choices.push({ text: await recipe.innerText(), fusion: await recipe.getAttribute('data-fusion') });
            }
        }
        const ranked = choices
            .map(choice => ({ ...choice, text: choice.text.trim().replace(/\s+/g, ' '), score: rewardScore(choice.text, player) }))
            .sort((a, b) => b.score - a.score);
        if (!ranked.length) throw new Error('Missing reward cards ' + selector);
        const best = ranked[0];
        const selectedId = best.fusion || (review
            ? await cards.nth(best.i).getAttribute('data-module')
            : player.rewardReceipt?.options?.[best.i]);
        if (review && !player.rewardReceipt?.options?.includes(selectedId))
            throw new Error('Module missing from the saved reward ' + selectedId);
        log('pick module', { sector: player.sector, node: player.node,
            choice: best.text, selectedId, choices: ranked.map((r) => r.text),
            score: best.score, declined: ranked.slice(1) });
        if (best.fusion) {
            await click(`#reward-review button[data-fusion="${best.fusion}"]`);
        } else {
            if (hasFusions) await click('#reward-review button.win-back');
            await cards.nth(best.i).tap({ timeout: 30000 });
        }
        if (review) {
            const perk = '#reward-review button[data-perk="rebound"]';
            if (await visible(perk)) await click(perk);
            await click('#confirm-module');
            // Legendary rewards have a short spotlight before the map appears.
            await page.locator('#screen-reward.active').waitFor({ state: 'detached' });
        }
        if (player.stage === 'first-fight' && selectedId) {
            await wait(() => !!document.querySelector('#screen-map.active'), null, 8000);
            const after = await inspect();
            if (
                after.rewardReceipt ||
                after.stat.kills < 1 ||
                after.node !== player.node ||
                (selectedId === 'hull_plating'
                    ? after.max !== player.max + 10 || after.hp !== player.hp + 10
                    : !after.relics.includes(selectedId))
            )
                throw new Error('First reward was not applied ' + JSON.stringify({ selectedId, after }));
        }
    }

    async function shop(s) {
        await screenshot('sector-' + s.sector + '-shop');
        for (let purchase = 0; purchase < 3; purchase++) {
            const selector = '.shop-item:not(:disabled,.purchased,.unaffordable,.rank-refresh,[aria-disabled="true"]):visible';
            const menu = await page.locator(selector).allTextContents();
            const ranked = menu
                .map((text, i) => ({ text, i, score: rewardScore(text, s) }))
                .sort((a, b) => b.score - a.score);
            const best = ranked[0];
            const threshold = s.classId === 'bloodstalker' ? 45 : 55;
            const context = { sector: s.sector, node: s.node, threshold, frags: s.frags,
                baseMana: s.baseMana, upgrades: s.upgrades, relics: s.relics };
            if (!best || best.score < threshold) {
                log('shop declined', { ...context, reason: best ? 'below threshold' : 'no affordable items',
                    declined: ranked });
                break;
            }
            await page.locator(selector).nth(best.i).tap({ timeout: 3000 });
            const perk = '#screen-shop #reward-review button[data-perk="rebound"]';
            if (await visible?.(perk)) {
                await click(perk);
                await click('#screen-shop #reward-review .win-confirm');
            } else await click('#shop-purchase-confirm');
            log('shop purchase', { ...context, text: best.text.trim().replace(/\s+/g, ' '),
                score: best.score, alternatives: ranked.slice(1) });
            if (s.classId === 'bloodstalker' || s.classId === 'annihilator') s = await inspect();
        }
        await click('#btn-leave-shop');
        await click('#shop-exit-confirm');
    }

    async function lesson(s) {
        if (s.damageLocked || !s.wait) {
            await short(90);
            return;
        }
        let die;
        if (s.wait === 'tap') {
            if (await visible('#first-launch-continue')) await click('#first-launch-continue').catch(() => null);
            await short(120);
            return;
        }
        if (s.wait.startsWith('die_selected:')) {
            die = s.dice.find((d) => !d.used && d.slot === 'attack');
            if (die && !die.selected) await click('#dice-container .die[data-die-id="' + die.id + '"]');
            await short(100);
            return;
        }
        if (s.wait === 'reroll') {
            await click('#btn-reroll');
            await short(140);
            return;
        }
        if (s.wait === 'enemy_turn') {
            await click('#btn-end-turn');
            await short(130);
            return;
        }
        const slot = s.wait.replace('die_used:', '');
        die = s.dice.find((d) => !d.used && (d.slot === slot || (slot === 'signature' && d.type === 'SIGNATURE')));
        if (s.wait === 'enemy_dies')
            die =
                s.dice.find((d) => !d.used && (d.slot === 'attack' || d.type === 'EARTHQUAKE')) ||
                s.dice.find((d) => !d.used && d.slot === 'defend');
        if (die)
            await drag(
                die,
                die.slot === 'minion'
                    ? s.summon
                    : die.slot === 'attack' || die.target === 'all_enemies'
                      ? s.enemy
                      : s.player
            );
        else if ((await visible('#btn-end-turn')) && s.wait === 'enemy_dies') await click('#btn-end-turn');
        await short(160);
        return;
    }

    return { startRequestedClass, spendEarnedSparks, reward, shop, lesson };
}
