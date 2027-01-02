import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Game } from '../game.js';
import { STATE, UPGRADES_POOL, CORRUPTED_RELICS, MODULE_FUSIONS, PLAYER_CLASSES, EVENTS_DB } from '../constants.js';
import { setupCombatFixture, teardownCombatFixture } from './helpers/combat-fixture.js';
import { Player } from '../entities/player.js';
import {
    RANKS, step, rankName, rankCost, rankUp, validRankSave, describeModule, refundFor, fieldRepair,
    canOffer, rankedDraft, moduleIncome, partIds, phalanxCount, hasModuleFuture, canPromote
} from '../services/module-ranks.js';

const catalog = [...UPGRADES_POOL,...CORRUPTED_RELICS,...MODULE_FUSIONS];
const item = (id,rank=0) => ({...catalog.find(m=>m.id === id),rank});
const fresh = (...relics) => ({classId:'tactician',currentHp:40,maxHp:40,relics,moduleProgress:{v:1,rotation:[],drafts:0}});
const context = player => ({player,sector:1,_manaCap:()=>10,_getRunCorruption:()=>0});

it('visits every obtainable tier of all 105 entries without stacking or exceeding Legendary',()=>{
    expect(catalog.map(m=>m.id).sort()).toEqual(Object.keys(RANKS).sort());
    expect(catalog.length).toBe(105);
    let count=0;
    for (const module of catalog) {
        const {id} = module;
        const p = fresh(item(id));
        const seen = new Set();
        for (const [index,text] of RANKS[id].entries()) {
            expect(text.trim(),id).toBeTruthy();
            if (index) {
                const cost = rankCost(p,id,1);
                expect([40,75,120]).toContain(cost);
                expect(rankUp(p,id,{cost,sector:1,perk:'backlash'}),id).toBeTruthy();
            }
            const entry = p.relics[0];
            expect(step(p,id)).toBe(index);
            expect(p.relics).toHaveLength(1);
            expect(validRankSave(JSON.parse(JSON.stringify(p))),id).toBe(true);
            expect(describeModule(entry)).toBeTruthy();
            seen.add(rankName(entry));
            count++;
        }
        expect(seen.size,id).toBe(RANKS[id].length);
        if (seen.size>1) expect(rankName(p.relics[0])).toBe('legendary');
        expect(rankUp(p,id)).toBe(false);
        expect(rankCost(p,id)).toBeNull();
    }
    expect(count).toBe(215);
});

it('requires a final perk, refunds only actual payments and rejects invalid rank history',()=>{
    const p = fresh(item('nano_shield'),item('loot_bot',3));
    expect(rankCost(p,'nano_shield',1)).toBe(30);
    expect(rankUp(p,'nano_shield',{cost:40,sector:1})).toBe(false);
    rankUp(p,'nano_shield',{cost:30,sector:1});
    expect(rankCost(p,'nano_shield',1)).toBe(75);
    expect(rankCost(p,'nano_shield',2)).toBe(65);
    rankUp(p,'nano_shield');
    expect(rankUp(p,'nano_shield')).toBe(false);
    const result=rankUp(p,'nano_shield',{cost:120,sector:1,perk:'rebound'});
    expect(result.paid).toEqual([30,0,120]);
    expect(refundFor(result)).toBe(75);
    expect(refundFor({...item('spike_armor',1),paid:[75]})).toBe(35);
    expect(describeModule(result)).toContain('restores 5');
    for (const bad of [{perk:'bad'}, {paid:[40,75,121]}, {paid:[]}, {rank:4}]) {
        expect(validRankSave(fresh({...result,...bad}))).toBe(false);
    }
    expect(validRankSave(fresh(result,result))).toBe(false);
    expect(validRankSave({relics:[result,result]})).toBe(true);
});

it('rotates one promotion slot every other offer and honours a preference just once',()=>{
    const p=fresh(item('loot_bot'),item('nano_shield'),item('stim_pack'),item('manifestor'));
    p.moduleProgress.favourite='stim_pack';
    const offer = () => rankedDraft(context(p),null,'elite',()=>.24);
    const views = Array.from({length:6},offer);
    expect(views.map(o=>o.promote)).toEqual([undefined,'stim_pack',undefined,'loot_bot',undefined,'nano_shield']);
    expect(p.moduleProgress.favourite).toBeUndefined();
    for (const view of views) {
        const ids=view.options.filter(m=>!m._isFusion).map(m=>m.id);
        expect(new Set(ids).size).toBe(4);
        expect(ids.filter(id=>step(p,id)>=0)).toEqual(view.promote?[view.promote]:[]);
    }
});

it('separates fusion recipes from normal offers and counts only assembled parts for discoveries',()=>{
    const p=fresh(item('minion_core'),item('wisp_hp'));
    const g=context(p);
    const recipe=MODULE_FUSIONS.find(m=>m.id==='fusion_wisp_engine');
    p.relics=recipe.ids.map(id=>item(id));
    expect(rankedDraft(g,null,'combat',()=>.4).options.some(m=>m._isFusion && m.id===recipe.id)).toBe(true);
    g.firedFusions=new Set([recipe.id]);
    expect(rankedDraft(g,null,'combat',()=>.4).options.some(m=>m.id===recipe.id)).toBe(false);
    p.relics=[item(recipe.id)];
    expect(phalanxCount(p)).toBe(2);
    expect(partIds(p,true).size).toBe(1);
    p.relics[0].assembled=true;
    expect(partIds(p,true).size).toBe(3);
});

it('excludes incompatible or unusable rewards for each class and restricted hands',()=>{
    for (const cls of PLAYER_CLASSES) {
        const g=context(new Player(cls,true));
        for (const m of catalog.filter(m=>m.classLocked && m.classLocked!==cls.id)) expect(canOffer(g,m)).toBe(false);
        if (cls.id === 'annihilator') expect(canOffer(g,item('reroll_chip'))).toBe(false);
        g._customDisableReroll=true;
        for (const id of ['c_fracture','dice_cache','spark_battery','reroll_chip','kinetic_battery','gamblers_chip']) {
            expect(canOffer(g,item(id))).toBe(false);
        }
    }
    const p=fresh(item('hex_fragment'),item('ghost_cache'),item('c_void_shell'));
    const g=context(p);
    p.classId='arcanist';
    g._getAvailableDiceTypes=()=>['OVERCHARGE'];
    expect(canOffer(g,item('hex_fragment'),true)).toBe(false);
    g._getAvailableDiceTypes=()=>['VOODOO'];
    expect(canOffer(g,item('hex_fragment'),true)).toBe(true);
    p.moduleProgress.ghostUsed='run';
    expect(canPromote(p,'ghost_cache')).toBe(false);
    p.diceCount=3;
    expect(canOffer(g,item('c_amputation'))).toBe(false);
    expect(canOffer(g,item('nano_shield'))).toBe(false);
    expect(canOffer(g,item('reflection_glass'))).toBe(false);
    p.classId='sentinel';
    expect(canOffer(g,item('warden_protocol'))).toBe(true);
});

it('pays flat bonuses after multipliers and never spends a shop refresh twice',()=>{
    const p=fresh(item('loot_bot',3),item('leyline_cache',1),item('data_miner',3),item('salvage_arm',3),item('salvage_protocol',3));
    expect(moduleIncome(p,100,true,10,true)).toBe(252+25+35+15+36);
    expect(p.moduleProgress.freeRefresh).toBe(true);
    Object.assign(p.moduleProgress,{refreshUsed:true,freeRefresh:false});
    p.currentHp=32;
    expect(moduleIncome(p,100,true,0,false)).toBe(210+10+35+15+12);
    expect(p.moduleProgress.freeRefresh).toBe(false);
    const g={...context(p),sector:5,map:{currentIdx:'a',nodes:[
        {id:'a',connections:['b']},{id:'b',type:'rest',connections:['c']},{id:'c',type:'boss'},{id:'d',type:'shop'}
    ]}};
    expect(hasModuleFuture(g,'shop')).toBe(false);
    expect(canOffer(g,item('manifestor'))).toBe(false);
    g.map.nodes[1].connections.push('d');
    expect(hasModuleFuture(g,'shop')).toBe(true);
});

beforeEach(()=>{
    setupCombatFixture({profiles:['cosmetics','ui'],game:{sector:2,techFragments:150}});
    Game.player.moduleProgress={v:1,rotation:[],drafts:0};
    Game.player.relics=[];
});
afterEach(teardownCombatFixture);

it('restores a ranked shop and charges for the displayed repair amount',()=>{
    const p=Game.player;
    Object.assign(p,{maxHp:50,currentHp:10});
    Game.generateShop({stock:[{id:'repair',type:'item',cost:15},{id:'spike_armor',type:'item',cost:45}]});
    expect(Game.shopInventory[1].desc).toEqual(describeModule(item('spike_armor')));
    expect(fieldRepair(p)).toBe(20);
    Game.shopInventory[0].action();
    expect(p.currentHp).toBe(30);
    p.currentHp=48;
    expect(fieldRepair(p)).toBe(2);
});

it('will not charge a stale offer or promote twice in one shop',()=>{
    const p=Game.player;
    p.relics=[item('nano_shield')];
    Object.assign(Game,{currentState:STATE.SHOP,shopInventory:[],_promotionUsed:false});
    for(const name of ['saveGame','_ownsCampaign','renderShop','checkSynergies']) vi.spyOn(Game,name).mockReturnValue(true);
    const buy = (stock,cost)=>Game.buyPromotion(stock,p.relics[0],cost);
    expect(buy([],40)).toBe(false);
    expect(buy(Game.shopInventory,39)).toBe(false);
    expect(buy(Game.shopInventory,40)).toBe(true);
    expect(buy(Game.shopInventory,75)).toBe(false);
    expect(Game.techFragments).toBe(110);
    expect(p.relics[0].paid).toEqual([40]);
});

it('does not waste Fragments on maxed modules or an unresolved perk at Recursive Market',()=>{
    Game.player.relics=[item('nano_shield',2),item('iron_vault'),item('ghost_cache',3)];
    const buy=EVENTS_DB.find(e=>e.title==='RECURSIVE MARKET').options[0].effect;
    buy(Game);
    expect(Game.techFragments).toBe(150);
    Game.player.relics.push(item('crit_lens'));
    buy(Game);
    expect(step(Game.player,'crit_lens')).toBe(1);
    expect(Game.techFragments).toBe(30);
});

it('replaces exactly one new Manifestor reward per sector and leaves promotions alone',()=>{
    Game.player.relics=[item('manifestor',1),item('nano_shield')];
    const receipt={options:['nano_shield','stim_pack','loot_bot','crit_lens'],status:'offered',encounterType:'combat',promote:'nano_shield'};
    Game.pendingReward=receipt;
    for (const key of ['saveGame','generateRewards','_ownsCampaign']) vi.spyOn(Game,key).mockReturnValue(true);
    Game.replaceReward(receipt,'nano_shield');
    expect(Game.saveGame).not.toHaveBeenCalled();
    Game.replaceReward(receipt,'loot_bot');
    expect(receipt.options).not.toContain('loot_bot');
    expect(new Set(receipt.options).size).toBe(4);
    expect(Game.player.moduleProgress.replaceSector).toBe(Game.sector);
    Game.replaceReward(receipt,'crit_lens');
    expect(Game.saveGame).toHaveBeenCalledOnce();
    expect(receipt.options).toContain('crit_lens');
});
it('restores only the favourite to the encounter checkpoint when changed during a fight',()=>{
    const p=Game.player;
    p.moduleProgress.favourite='stim_pack';
    const data={player:{hp:30,moduleProgress:{v:1,rotation:[],drafts:3}},checkpoint:{kind:'combat'}};
    Object.assign(Game,{_practiceSession:false,_firstLaunchSession:false,_opening:null,_saveProblem:null,
        _campaignFinale:null,pendingReward:null,currentState:STATE.COMBAT,map:{currentIdx:'fight'},
        _encounterCheckpoint:{gen:Game._combatGen,player:p,nodeId:'fight',data}});
    vi.spyOn(Game,'_serializeCampaignState').mockReturnValue({player:{hp:2}});
    const save=vi.spyOn(Game,'_writeSaveRaw').mockReturnValue(true);
    Game.saveGame();
    expect(JSON.parse(save.mock.calls[0][0]).player).toEqual({hp:30,moduleProgress:{v:1,rotation:[],drafts:3,favourite:'stim_pack'}});
});

