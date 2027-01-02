import { UPGRADES_POOL, MODULE_FUSIONS } from '../constants.js';
import { moduleIcon } from './icons.js';
import { paintVictoryBadge, victoryCue } from './victory-reveal.js';
import { describeModule, rankName, step, RANKS, phalanxCount, canPromote, promoteCandidates, rankCost, refundFor, fieldRepair, discoverySets, partIds, moduleHelp } from '../services/module-ranks.js';
import { reviewPurchase } from './progression.js';



const titles = {common:'Common', rare:'Rare', epic:'Epic', legendary:'Legendary', corrupted:'Corrupted', fusion:'Fusion'};
const byId = id => document.getElementById(id);
const held = (player,id) => player.relics.find(item => item.id === id);
function add(parent, tag, style, text) {
    const el = document.createElement(tag);
    if (style) el.className = style;
    if (text != null) el.textContent = text;
    if (tag === 'button') el.type = 'button';
    parent.append(el);
    return el;
}
function icon(parent,item) {
    const node = add(parent,'span','win-glyph');
    node.innerHTML = moduleIcon(item.id,item.icon);
    node.setAttribute('aria-hidden','true');
}
function compare(item,rank) {
    if (item.id === 'nano_shield' && rank < 3) return 'Opening Shield  ' + [5,8][rank-1] + ' → ' + [8,12][rank-1];
    return describeModule(item,rank);
}
function preview(game,item,rank) {
    const p = game.player;
    switch (item.id) {
        case 'repair': return 'Recover ' + fieldRepair(p) + ' HP now.';
        case 'hull_plating': case 'reinforced_shell': {
            const gain = item.id === 'hull_plating' ? 10 : 20;
            return `Gain ${gain} HP and ${gain} max HP now.`;
        }
        case 'mana_battery': return `Base Mana ${p.baseMana} → ${p.baseMana+1} · cap ${game._manaCap()} → ${game._manaCap()+1}`;
        case 'stim_pack': return 'Heal ' + [5,7,8][rank] + ' HP after each victory.' + (rank===2 ? ' Excess becomes up to 5 Shield.' : '');
        case 'nano_shield': if (!rank) return 'Start each fight with 5 Shield.'; break;
        case 'minion_core': {
            const count = rank + 1, slots = Math.max(0,(p.maxMinions || 2) - (p.traits?.startMinions || 0)
                - (step(p,'nano_forge') >= 0 ? 1 : 0));
            if (slots < count) return `${Math.min(slots,count)} extra allies. Share ${5*(count-slots)} overflow Shield. New allies gain 5 Shield.`;
            break;
        }
        case 'phalanx_drive': {
            const count = phalanxCount(p);
            return 'Allies gain +' + count + ' damage' + (rank ? ' and +' + 2*count + ' HP' : '') + ' from ' + count + ' qualifying modules.';
        }
        case 'c_amputation': return 'Draw '+Math.max(3,p.diceCount - 1 + (game._ascEffects?.diceCountPenalty || 0))+' dice each turn. Attacks deal 50% more damage.';
    }
    return rank ? compare(item,rank) : describeModule(item,rank);
}
function discovery(game,item) {
    const ids = partIds(game.player,true);
    ids.add(item.id);
    const ready = discoverySets(game.player).find(s => s.ids.includes(item.id)
        && s.ids.every(id => ids.has(id)) && !game.synergiesTriggered?.has(s.id));
    return ready ? 'Completes ' + ready.name + (game.firstSynergyAwardedRun ? '' : ' · +30 Fragments') : '';
}
function protectTap(button,accept) {
    let start, cancelled;
    button.onpointerdown = e => { start = [e.clientX,e.clientY]; cancelled = false; };
    button.onpointermove = e => {
        if (start && Math.hypot(e.clientX-start[0],e.clientY-start[1]) > 10) cancelled = true;
    };
    button.onpointercancel = () => { cancelled = true; start = null; };
    button.onpointerup = () => { start = null; };
    button.onclick = e => { if (!cancelled || !e.detail) accept(); };
}
function review(host,origin,onBack) {
    const layer = add(host,'section','win-review');
    layer.id = 'reward-review';
    layer.setAttribute('role','dialog');
    layer.setAttribute('aria-modal','true');
    const locked = [...host.children].filter(c => c !== layer && !c.inert);
    locked.forEach(c => c.inert = true);
    function close(back) {
        if (!layer.isConnected) return;
        layer.remove();
        locked.forEach(c => c.inert = false);
        if (back) {
            origin?.focus({preventScroll:true});
            onBack?.();
        }
    }
    const back = add(layer,'button','win-back','‹   Back');
    back.onclick = () => close(true);
    const list = add(layer,'div','win-review-body');
    layer.onkeydown = e => {
        if (e.key === 'Escape') { e.stopPropagation(); close(true); }
        if (e.key === 'Tab') {
            const buttons = [...layer.querySelectorAll('button:enabled')];
            if (e.shiftKey && e.target === buttons[0]) {e.preventDefault();buttons.at(-1)?.focus();}
            if (!e.shiftKey && e.target === buttons.at(-1)) {e.preventDefault();buttons[0].focus();}
        }
    };
    back.focus({preventScroll:true});
    return {list,layer,close};
}
const perks = [
    ['rebound','Rebound','After the hit, gain 5 Shield.'],
    ['backlash','Backlash','Deal 8 damage to the attacker.']
];
function choosePerk(list,confirm,select,cost = 0) {
    add(list,'p','win-info','Keep 12 opening Shield. Choose a perk for the first Shield break each fight.');
    confirm.disabled = true;
    for (const [id,title,desc] of perks) {
        const b=add(list,'button','win-branch');
        b.dataset.perk=id;
        b.setAttribute('aria-pressed','false');
        add(b,'b','',title);
        add(b,'span','',desc);
        protectTap(b,()=>{
            for (const node of list.querySelectorAll('[data-perk]')) node.setAttribute('aria-pressed',String(node===b));
            confirm.textContent = cost ? 'Buy ' + title + ' · ' + cost + ' Fragments' : 'Choose ' + title;
            confirm.disabled = false;
            select(id);
        });
    }
}
function losesShield(item,rank) {
    return ['stim_pack','brutalize','firewall','static_capacitor','shard_reactor','retaliator','iron_lung',
        'reflection_glass','celestial_sync','dervish_mode','last_stand','spark_battery','overcharge_vent',
        'echo_round','tacticians_eye','fusion_voltaic_bulwark','fusion_reflective_plating','fusion_aegis_field']
        .includes(item.id) && describeModule(item,rank).includes('Shield');
}
function price(offer,item,game) {
    const cost = (offer.relicHpCost || 0) + (item.instant || offer.promote === item.id ? 0 : game._customRelicPickDmg || 0);
    return cost ? 'Costs ' + cost + ' HP' + (cost >= game.player.currentHp ? ' · Lethal' : '') : '';
}
function tierList(list,item,rank) {
    const steps = RANKS[item.id] || [];
    if (steps.length < 2) return;
    for (const [index,description] of steps.entries()) {
        const row=add(list,'div','win-step');
        const name = rankName(item,index);
        row.dataset.tier = name;
        if (rank === index) row.classList.add('target-rank');
        add(row,'strong','',titles[name]);
        add(row,'span','',description);
    }
}
export function showRankedDraft(game,container,offer,cards) {
    const host=container?.closest('#screen-reward');
    if (!host) return;
    const player=game.player;
    host.classList.add('ranked-win');
    host.querySelectorAll('.win-mast,.win-picks,.win-stamp').forEach(n => n.remove());
    host.scrollTop=0;
    const title = byId('reward-title');
    const boss = offer.encounterType === 'boss';
    if (title) {
        title.textContent = 'VICTORY';
        const heading = add(host,'div','win-mast','Sector ' + String(offer.sector).padStart(2,'0') + '   /   ' +
            (boss ? 'Cleared' : offer.encounterType === 'elite' ? 'Elite defeated' : 'Combat won'));
        title.before(heading);
        const badge = add(host,'canvas','win-stamp');
        badge.setAttribute('aria-hidden','true');
        paintVictoryBadge(badge, player.classId,boss);
        title.after(badge);
    }
    const caption = byId('reward-instruction');
    if (caption) caption.textContent = offer.noChoiceReason || 'Choose one for this run';
    const active = () => game.pendingReward === offer && offer.status === 'offered'
        && !game._saveProblem && !host.hasAttribute('data-revealing') && game._ownsCampaign();
    const fusions = [];
    const openChoice = ({item,card,apply},origin) => {
        if (!active() || byId('reward-review')) return;
        const {list,layer,close} = review(host,origin || card);
        const confirm = add(layer,'button','win-confirm');
        confirm.id = 'confirm-module';
        const promotion = offer.promote === item.id, fusion=!!item._isFusion;
        const rank = promotion ? step(player,item.id)+1 : 0;
        const tier=rankName(item,rank);
        layer.dataset.tier=tier;
        const hero = add(list,'div','win-chosen');
        icon(hero,item);
        const text = add(hero,'div');
        add(text,'span','win-label',titles[tier] + (promotion?' · Upgrade':''));
        add(text,'h3','',item.name);
        layer.setAttribute('aria-label',item.name);
        let perk;
        confirm.textContent = (promotion ? 'Upgrade to ' + titles[tier] : fusion ? 'Fuse ' + item.name : 'Take ' + item.name);
        if (item.id === 'nano_shield' && rank===3) choosePerk(list,confirm,id=>perk=id);
        else {
            add(list,'p','win-info',preview(game,item,rank));
            if (fusion) {
                const parts = item.ids.map(id=>held(player,id));
                if (parts.some(m=>!m)) { close(true); return; }
                add(list,'h4','', 'Replaces both modules');
                for (const part of parts) {
                    const row = add(list,'div','win-lost');
                    add(row,'b','',part.name+' · '+titles[rankName(part)]);
                    add(row,'span','',describeModule(part));
                }
                const retained = discoverySets(player).filter(set => set.ids.some(id=>item.ids.includes(id)));
                if (retained.length) add(list,'p','win-info','Still counts towards ' + retained.map(set=>set.name).join(', ') + '.');
                const money = parts.reduce((n,m)=>n+refundFor(m),0);
                add(list,'p','win-refund',money ? `Refund  +${money} Fragments` : 'No paid upgrades to refund.');
            } else {
                if (promotion) add(list,'p','win-old','Current · '+describeModule(held(player,item.id)));
                tierList(list,item,rank);
                if (!promotion) {
                    const bonus = discovery(game,item);
                    if (bonus) add(list,'p','win-refund',bonus);
                }
                if (['c_quantum_core','gamblers_chip','c_void_siphon'].includes(item.id))
                    add(list,'p','win-risk','Max HP  '+player.maxHp+' → '+(player.maxHp-(item.id==='c_quantum_core'?10:5)));
                if (item.id==='c_void_shell') {
                    const mirror = step(player,'c_mirror_shard') >= 0;
                    add(list,'p','win-risk',(mirror?'Mirror Shard reduces the opening Shield to 32. ':'') +
                        (step(player,'iron_vault') >= 0 ? 'Iron Vault can keep unused Shield.' : 'Unused Shield expires next turn.'));
                }
                if (item.id==='c_entropy') add(list,'p','win-risk','A 10 damage hit becomes 15 before Shield.');
            }
        }
        if (step(player,'c_void_shell') >= 0 && losesShield(item,rank)) add(list,'p','win-risk',
            'Void Shell blocks the Shield you would gain. Allies can still gain Shield.');
        if (price(offer,item,game)) add(list,'p','win-risk',price(offer,item,game));
        protectTap(confirm,()=>{
            if (!active() || !layer.isConnected || confirm.disabled) return;
            close(false);
            apply(null,perk);
        });
    };
    for (const entry of cards.values()) {
        const {item,card,cancelled}=entry;
        if (item._isFusion) {card.remove();fusions.push(entry);continue;}
        const promoting = offer.promote===item.id;
        const rank = promoting ? step(player,item.id)+1 : 0;
        const tier=rankName(item,rank);
        card.dataset.module=item.id;
        card.dataset.tier=tier;
        card.className='reward-card win-option'+(promoting?' win-up':'');
        card.removeAttribute('style');
        card.replaceChildren();
        icon(card,item);
        const words = add(card,'span','win-words');
        const label = add(words,'span','reward-rarity win-label');
        if (promoting) add(label,'b','', 'Upgrade ↑  ');
        else if (!item.instant) label.append('New · ');
        label.append(titles[tier]+(item.instant?' · Instant':''));
        add(words,'strong','reward-name',item.name);
        add(words,'span','reward-desc',preview(game,item,rank));
        const hint = discovery(game,item);
        if (hint) add(words,'span','win-refund',hint);
        if (step(player,'c_void_shell') >= 0 && losesShield(item,rank)) add(words,'span','reward-hp-cost','Void Shell blocks your Shield gain.');
        if (price(offer,item,game)) add(words,'span','reward-hp-cost',price(offer,item,game));
        const chevron=add(card,'span','win-more','›');
        chevron.setAttribute('aria-hidden','true');
        card.setAttribute('aria-haspopup','dialog');
        card.onclick = e=>{if (!e?.detail || !cancelled()) openChoice(entry);};
    }
    if (fusions.length) {
        const button=add(container,'button','fusion-list-button',`◇  ${fusions.length} fusion${fusions.length>1?'s':''} available   ›`);
        protectTap(button,()=>{
            if (!active() || byId('reward-review')) return;
            const {list,layer,close}=review(host,button);
            layer.setAttribute('aria-label','Fusion recipes');
            layer.dataset.tier='fusion';
            add(list,'h3','','Choose a fusion');
            add(list,'p','win-info','Fusing uses your reward and replaces both ingredients.');
            for (const entry of fusions) {
                const {item}=entry;
                const row = add(list,'button','win-branch');
                row.dataset.fusion=item.id;
                add(row,'span','win-label',item.ids.map(id=>held(player,id)?.name).join(' + '));
                add(row,'b','',item.name);
                add(row,'span','',describeModule(item));
                protectTap(row,()=>{close(false);openChoice(entry,button);});
            }
        });
        add(container,'span','win-foot','Fusing uses your reward');
    }
    const manifestor = step(player,'manifestor')===1;
    if (manifestor && [...cards.values()].some(({item})=>!item._isFusion && item.id!==offer.promote)
        && player.moduleProgress.replaceSector!==game.sector && !offer.replaced && !offer.noChoiceReason) {
        const reroll=add(container,'button','win-replace','Manifestor · Replace a new reward');
        reroll.onclick=()=>{
            if (!active()) return;
            const {list,layer,close}=review(host,reroll);
            layer.setAttribute('aria-label','Replace one reward');
            add(list,'h3','','Replace one reward');
            add(list,'p','win-info','Once per sector. The other choices stay the same.');
            for (const {item} of cards.values()) if (!item._isFusion && item.id!==offer.promote) {
                const b=add(list,'button','win-branch',item.name);
                b.onclick=()=>{if (active()){close(false);game.replaceReward(offer,item.id);}};
            }
        };
    }
}


export function moduleDetail(game,row,item) {
    if (!item || !RANKS[item.id]) return;
    const head = row.querySelector('dt'), p = game.player;
    row.dataset.tier = rankName(item);
    const rank=add(head,'span','rank-badge',titles[row.dataset.tier]);
    if (!rank.textContent) rank.remove();
    const info = moduleHelp(game,item);
    if (info) add(row.querySelector('dd'),'small','rank-help',info);
    const recipeNames=MODULE_FUSIONS.filter(f=>f.ids.includes(item.id)).map(f=>f.name);
    const other = discoverySets(p).filter(s=>s.ids.includes(item.id));
    const next = canPromote(p,item.id);
    if (!next && !recipeNames.length && !other.length) return;
    const details = add(row.querySelector('dd'),'details','rank-more');
    add(details,'summary','',next?'Next rank & combinations':'Combinations');
    if (next) {
        const nextRank = (item.rank||0)+1;
        add(details,'p','',titles[rankName(item,nextRank)]+' · '+describeModule(item,nextRank));
        const state=p.moduleProgress;
        if (state.promoted) {
            const lock=add(details,'button','rank-star');
            const update=()=>{
                const on=state.favourite===item.id;
                lock.setAttribute('aria-pressed',String(on));
                lock.textContent=on?'★ Preferred next upgrade':'☆ Prefer this upgrade once';
            };
            lock.onclick=()=>{
                if (game.player!==p || !game._ownsCampaign() || game._saveProblem) return;
                if (state.favourite===item.id) delete state.favourite;
                else state.favourite=item.id;
                for (const button of row.parentElement?.querySelectorAll('.rank-star') || []) {
                    button.textContent='☆ Prefer this upgrade once';
                    button.setAttribute('aria-pressed','false');
                }
                update();
                game.saveGame();
            };
            update();
        }
    }
    if (recipeNames.length) add(details,'p','','Fuses into '+recipeNames.join(' or '));
    const ids=partIds(p,true);
    for (const set of other) add(details,'p','',set.name+' · '+ (game.synergiesTriggered?.has(set.id)
        ? 'Discovered' : set.ids.filter(id=>ids.has(id)).length+'/'+set.ids.length));
}
export function shopPromotions(game,grid) {
    const p = game.player, stock = game.shopInventory;
    if (!game._promotionUsed) for (const item of promoteCandidates(game)) {
        const next = (item.rank || 0)+1, cost = rankCost(p,item.id,game.sector);
        const b=add(grid,'button','shop-item shop-fuse rank-buy');
        b.dataset.tier=rankName(item,next);
        b.dataset.upgrade=item.id;
        b.disabled = game.techFragments < cost;
        b.dataset.shelf = 'trade';
        icon(b,item);
        const info=add(b,'span','shop-info');
        add(info,'b','shop-title',item.name+' ↑ '+titles[b.dataset.tier]);
        add(info,'span','shop-desc',compare(item,next));
        add(b,'span','cost-tag',cost);
        b.onclick=()=>{
            if (game._promotionUsed || game._saveProblem || !game._ownsCampaign() || !b.isConnected) return;
            const buy=perk=>game.buyPromotion(stock,item,cost,perk);
            if (item.id==='nano_shield' && next===3) {
                const sheet=review(byId('screen-shop'),b);
                sheet.layer.setAttribute('aria-label','Legendary Nano-Shield');
                sheet.layer.dataset.tier='legendary';
                add(sheet.list,'h3','','Nano-Shield · '+cost+' Fragments');
                add(sheet.list,'p','win-old',game.techFragments+' now → '+(game.techFragments-cost)+' Fragments left · One upgrade per visit');
                let choice;
                const action=add(sheet.layer,'button','win-confirm','Choose a perk');
                choosePerk(sheet.list,action,v=>choice=v,cost);
                protectTap(action,()=>{sheet.close(false);buy(choice);});
            } else reviewPurchase(game,{title:'Upgrade '+item.name,details:describeModule(item)+' → '+describeModule(item,next)
                +'\nOne upgrade per shop visit.',cost,accept:()=>buy()});
        };
    }
    if (p.moduleProgress.freeRefresh && !game._shopHacked && !stock.some(m=>m.purchased)) {
        const b=add(grid,'button','shop-item rank-refresh','Salvage Arm · Refresh stock free');
        b.dataset.shelf='item';
        b.onclick=()=>game.refreshModuleShop(stock);
    }
}
export function rewardSpotlight(game,item,done) {
    const host=byId('screen-reward');
    if (!host?.isConnected || typeof Path2D==='undefined') return done();
    const layer=add(host,'div','win-review win-legend');
    layer.dataset.tier='legendary';
    layer.setAttribute('role','status');
    icon(layer,item);
    add(layer,'strong','win-label','Legendary');
    add(layer,'h3','',item.name);
    add(layer,'p','win-info',describeModule(item));
    const b=add(layer,'button','spotlight-close','Continue');
    const p=game.player;
    const finish=()=>{
        if (!layer.isConnected) return;
        layer.remove();
        if (p===game.player && host.classList.contains('active')) done();
    };
    const timer=setTimeout(finish,1050);
    b.onclick=()=>{clearTimeout(timer);finish();};
}

