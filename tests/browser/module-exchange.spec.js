import { readFile } from 'node:fs/promises';
import { test, expect, storagePrefix } from './fixtures.js';

// A cold Fabricator resume includes the backdrop transition and touch dispatch.
test.use({ actionTimeout: 15000 });

const returning = JSON.parse(await readFile(new URL('./returning-save.json', import.meta.url), 'utf8'));
const modules = [
  { id: 'nano_shield', name: 'Shield Matrix', desc: 'Start combat with 5 Block.' },
  { id: 'solar_battery', name: 'Solar Battery', desc: 'Every 2nd turn, gain +1 Mana.', rarity: 'gold' },
  { id: 'loot_bot', name: 'Loot Bot', desc: '+20% Fragment gain.' },
  { id: 'data_miner', name: 'Data Miner', desc: 'Gain 20 Fragments if you end combat with full HP.' },
  { id: 'wisp_hp', name: '★ Wisp Vitality', desc: 'Minions have +5 HP.', fused: true },
  { id: 'static_capacitor', name: 'Static Capacitor', desc: 'Deal damage with 3+ Mana.', rarity: 'gold' },
  { id: 'hologram', name: 'Hologram', desc: '15% dodge chance.' },
  { id: 'shard_reactor', name: 'Shard Reactor', desc: 'Gain 1 Mana when a minion dies.' },
];

const shopSave = {
  ...returning,
  v: 9,
  sector: 3,
  fragments: 85,
  currentIdx: 'fabricator',
  checkpoint: {
    kind: 'instance', nodeId: 'fabricator', type: 'shop',
    shop: { stock: [{ id: 'nano_shield', type: 'item', cost: 40, purchased: true }] },
  },
  map: {
    currentIdx: 'fabricator',
    nodes: [
      { id: 'start', type: 'start', status: 'completed', x: 50, y: 92, connections: ['fabricator'] },
      { id: 'fabricator', type: 'shop', status: 'available', x: 50, y: 65, connections: [] },
    ],
  },
  player: { ...returning.player, relics: modules, upgrades: ['TAC_DEFEND'] },
};

function readShopCheckpoint(page) {
  return page.evaluate(() => JSON.parse(Game._readSaveRaw()));
}

for (const width of [360, 390]) {
  test(`Fabricator trade survives a reload before and after confirmation at ${width}px`, async ({ page }, testInfo) => {
    test.setTimeout(90000);
    await page.setViewportSize({ width, height: width === 360 ? 740 : 844 });
    await page.addInitScript(({ prefix, save }) => {
      const marker = prefix + 'mvm_qa_module_exchange_seeded';
      if (localStorage.getItem(marker)) return;
      localStorage.setItem(prefix + 'mvm_onboarding_done', '1');
      localStorage.setItem(prefix + 'mvm_first_run_done', '1');
      localStorage.setItem(prefix + 'mvm_analytics_consent', 'denied');
      localStorage.setItem(prefix + 'mvm_active_slot', 'A');
      localStorage.setItem(prefix + 'mvm_save_v1__A', JSON.stringify(save));
      localStorage.setItem(marker, '1');
    }, { prefix: storagePrefix, save: shopSave });

    const shop = page.locator('#screen-shop');
    const common = page.locator('#btn-shop-exchange-common');
    const rare = page.locator('#btn-shop-exchange-rare');
    const dialog = page.locator('#shop-exchange-dialog');
    const sources = dialog.getByRole('checkbox');
    const targets = dialog.getByRole('radio');
    const confirm = dialog.getByRole('button', { name: 'Confirm trade' });
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await expect(shop).toBeVisible();
    await expect(rare).toBeEnabled();
    await common.tap();
    await expect(dialog).toBeVisible();
    await expect(sources).toHaveCount(4);
    await expect(dialog.getByRole('checkbox', { name: 'Wisp Vitality' })).toHaveCount(0);
    await expect(targets).toHaveCount(2);
    const before = await readShopCheckpoint(page);
    expect(before.checkpoint.shop.exchange).toMatchObject({ used: null, common: [expect.any(String), expect.any(String)] });
    const choiceIds = await targets.evaluateAll(inputs => inputs.map(input => input.value));
    expect(choiceIds).toEqual(before.checkpoint.shop.exchange.common);
    expect(before.player.relics.map(module => module.id)).toEqual(modules.map(module => module.id));

    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(shop).toBeVisible();
    await expect(dialog).toBeHidden();
    await common.tap();
    await expect(targets).toHaveCount(2);
    expect(await targets.evaluateAll(inputs => inputs.map(input => input.value))).toEqual(choiceIds);
    await targets.first().tap();
    await expect(confirm).toBeDisabled();
    await sources.nth(0).tap();
    await sources.nth(1).tap();
    await expect(confirm).toBeDisabled();
    await sources.nth(2).tap();
    await expect(confirm).toBeEnabled();
    expect(await readShopCheckpoint(page)).toEqual(before);

    await confirm.scrollIntoViewIfNeeded();
    const bounds = await confirm.evaluate(element => {
      const control = element.getBoundingClientRect();
      const panel = document.getElementById('shop-exchange-dialog').getBoundingClientRect();
      return { control: control.toJSON(), panel: panel.toJSON(), viewport: { width: innerWidth, height: innerHeight },
        reachable: element.contains(document.elementFromPoint(control.x + control.width / 2, control.y + control.height / 2)) };
    });
    expect(bounds.panel.left).toBeGreaterThanOrEqual(0);
    expect(bounds.panel.right).toBeLessThanOrEqual(bounds.viewport.width);
    expect(bounds.panel.bottom).toBeLessThanOrEqual(bounds.viewport.height);
    expect(bounds.control.height).toBeGreaterThanOrEqual(44);
    expect(bounds.reachable).toBe(true);
    await testInfo.attach(`fabricator-trade-${width}-bounds`, { body: JSON.stringify(bounds), contentType: 'application/json' });
    await testInfo.attach(`fabricator-trade-${width}`, { body: await page.screenshot(), contentType: 'image/png' });
    const { x, y, width: buttonWidth, height: buttonHeight } = bounds.control;
    for (let tap = 0; tap < 3; tap++) await page.touchscreen.tap(x + buttonWidth / 2, y + buttonHeight / 2);

    await expect(dialog).toBeHidden();
    await expect(page.locator('#shop-exchange-status')).toContainText('Traded for');
    const after = await readShopCheckpoint(page);
    expect(after.player.relics.map(module => module.id)).toEqual([...modules.slice(3).map(module => module.id), choiceIds[0]]);
    expect(after.player.relics.at(-1)).toMatchObject({ rarity: 'epic' });
    expect(after.player.upgrades).toEqual(['TAC_DEFEND']);
    expect(after.fragments).toBe(85);
    expect(after.checkpoint.shop.exchange).toEqual({ common: choiceIds, used: choiceIds[0] });

    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(shop).toBeVisible();
    await expect(page.locator('#shop-exchange-status')).toContainText(after.player.relics.at(-1).name);
    expect(await rare.isHidden() || await rare.isDisabled()).toBe(true);
    expect(await readShopCheckpoint(page)).toEqual(after);
  });
}
