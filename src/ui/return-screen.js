import { Assist } from '../services/assist.js';
import { AudioMgr } from '../audio.js';
import { META_UPGRADES, PLAYER_CLASSES, STATE, UPGRADES_POOL } from '../constants.js';
import { paintOperator, paintBackdrop } from '../effects/facets.js';
import { paintEnemy, enemyDesign } from '../effects/enemy-art.js';
import { describeModule } from '../services/module-ranks.js';
import { getMastery, equippedStyle } from './mastery.js';
import { drawSanctuaryHero } from './sanctuary-art.js';
import { recommendUpgrade } from './sanctuary.js';
import { moduleIcon } from './icons.js';

const tips = [
    '',
    'When your next die is cancelled, use your least valuable die first.',
    'Clear Void Spawns before the next wave can strengthen them.',
    'Save a burst of damage for the turn its Shield breaks.',
    'Build Shield before ending your turn. The swarm can strike several times.',
    'Use your strongest attacks together to break through before it heals.'
];
const byId = id => document.getElementById(id);
function add(host, tag, name, text) {
    const el = document.createElement(tag);
    el.className = name;
    if (text) el.textContent = text;
    host.append(el);
    return el;
}

let release = null;
export function cleanupReturn() {
    release?.();
    release = null;
}

export function departReturn(game, record) {
    const screen = byId('screen-gameover');
    if (!screen || record.reduced) return;
    const shards = add(screen, 'div', 'return-shards');
    shards.setAttribute('aria-hidden','true');
    const figure = add(shards,'canvas','');
    figure.width = figure.height = 320;
    const ctx = figure.getContext('2d');
    if (ctx) paintOperator(ctx, record.classId, 160,160,94,0,0,{time:1,style:equippedStyle(record.classId)});
    shards.style.setProperty('--travel',record.first ? '1650ms' : '830ms');
    for (let i=0;i<32;i++) {
        const node = add(shards,'i','');
        node.style.setProperty('--x',Math.sin(i*12.4)*35+'cqw');
        node.style.setProperty('--y',-(28+i%11*5)+'cqh');
        node.style.setProperty('--delay',(record.first ? 320 : 90) + i%7 * 25 + 'ms');
    }
    release = () => shards.remove();
}

function mountHero(canvas, game, record, revival, installed) {
    const ctx = canvas.getContext('2d');
    if (!ctx) return () => {};
    const {classId, boss, sector, reduced} = record;
    const design = boss && enemyDesign({name:boss.name,isBoss:true,phase:boss.percent<30?3:boss.percent<65?2:1},sector);
    const style = equippedStyle(classId);
    const scale = Math.min(3, Math.max(2, Math.ceil((window.devicePixelRatio||1) * canvas.clientWidth / 390)));
    canvas.width = 390 * scale;
    canvas.height = 214 * scale;
    ctx.scale(scale,scale);
    let frame, last = 0;
    const start = performance.now();
    function paint(now) {
        if (!canvas.isConnected || game.currentState !== STATE.GAMEOVER) return;
        if (!reduced) frame = requestAnimationFrame(paint);
        if (document.hidden || canvas.closest('[hidden],.return-details') || last && now - last < 31) return;
        last = now;
        const ms = reduced ? 2300 : now-start;
        ctx.clearRect(0,0,390,214);
        ctx.save();
        if (revival) {
            drawSanctuaryHero(ctx,390,214,game,ms,classId);
        } else {
            ctx.save();
            ctx.globalAlpha=.85;
            paintBackdrop(ctx,sector,390,365,ms);
            ctx.restore();
            if (design) {
                ctx.save();
                ctx.translate(195,121);
                ctx.scale(.248,.248);
                paintEnemy(ctx,design,ms/1000,{u:0,m:'idle',mirrored:false});
                ctx.restore();
            } else {
                const y = 129 + Math.sin(ms*.002)*4;
                ctx.strokeStyle = '#68e8ffbb';
                ctx.beginPath();ctx.ellipse(195,187,82,9,0,0,Math.PI*2);ctx.stroke();
                paintOperator(ctx,classId,195,y,47,0,0,{time:ms,style});
            }
        }
        if (ms<850) {
            ctx.fillStyle = installed ? '#9affd7' : '#b0fbff';
            const u = 1 - ms/850;
            ctx.globalAlpha = Math.sin(Math.PI*u);
            for(let i=0;i<32;i++) {
                ctx.fillRect(195+Math.cos(i*5)*u*196,125+Math.sin(i*5)*u*122,2+i%3,3);
            }
        }
        ctx.restore();
    }
    paint(start);
    return () => cancelAnimationFrame(frame);
}

export function showReturn(game, record, options = {}) {
    cleanupReturn();
    const screen = byId('screen-gameover');
    if (!screen || !record) return;
    const {classId,first,sector,boss,reduced} = record;
    const cls = PLAYER_CLASSES.find(c => c.id === classId) || PLAYER_CLASSES[0];
    const mastery = getMastery(cls.id, record.xp);
    const choices = record.offers.map(id => UPGRADES_POOL.find(m => m.id === id)).filter(Boolean);
    const salvage = !first && !!choices.length && (!boss || options.choose);
    const installed = META_UPGRADES.find(u => u.id === record.purchased);
    const upgrade = !installed && (first && !game.isMetaOwned('m_life')
        ? META_UPGRADES.find(u => u.id === 'm_life') : recommendUpgrade(game, cls.id, record.stats));
    const wallet = game.sparks || 0;
    const buy = first && upgrade && wallet >= upgrade.cost;
    const intro = !options.immediate && !reduced;
    const panel = add(screen,'section','return-panel');
    screen.classList.add('show-return');
    screen.scrollTop = 0;
    panel.setAttribute('aria-labelledby','return-heading');
    panel.classList.toggle('arrive',intro && first);
    panel.classList.toggle('installed',!!installed && !reduced);
    const art = add(panel,'div','return-art');
    const canvas = add(art,'canvas','');
    canvas.setAttribute('aria-hidden','true');
    const top = add(art,'div','return-top');
    add(top,'span','','◇  Sector ' + sector + ' · Run ended');
    add(top,'b','','✦ ' + wallet + (wallet === 1 ? ' Spark' : ' Sparks'));
    const heading = add(panel,'h2','', salvage ? 'Bring one back' : first ? 'Sanctuary' : boss ? boss.name : 'Run ended');
    heading.id = 'return-heading';
    const subtitle = salvage ? 'Take one Common module into your next run for free.'
        : first ? 'Your class XP and Sparks are safe.'
        : boss ? boss.percent + '% HP left' + (boss.assisted ? ' · Assisted' : '')
        : 'Defeated by ' + (record.enemy || 'the machines');
    add(panel,'p','return-caption',subtitle);
    const progress = add(panel,'div','return-xp');
    const xpLine = add(progress,'div','');
    add(xpLine,'b','',cls.name);
    add(xpLine,'span','',mastery.xp.toLocaleString('en-GB') + (mastery.trail ? ' lifetime' : ' / ' + mastery.goal.toLocaleString('en-GB')) + ' XP');
    if (!mastery.trail) {
        const meter = add(progress,'progress','');
        meter.max = mastery.goal;
        meter.value = mastery.xp;
        meter.setAttribute('aria-label',cls.name + ' XP');
    }
    add(progress,'span','',mastery.next);
    const body = add(panel,'div','return-benefit');
    const actions = add(panel,'div','return-actions');
    const footer = add(panel,'nav','return-links');
    footer.setAttribute('aria-label','After this run');
    const originals = [];
    function place(id,host,label) {
        const node = byId(id);
        if (!node) return;
        const marker = document.createComment(id);
        const old = node.textContent;
        node.replaceWith(marker);
        host.append(node);
        node.textContent = label;
        originals.push(() => { marker.replaceWith(node); node.textContent = old; });
        return node;
    }
    const button = (parent, name, label, fn) => {
        const node = add(parent,'button',name,label);
        node.type = 'button';
        node.onclick = () => {
            if (!panel.isConnected || game.currentState !== STATE.GAMEOVER || game._saveProblem) return;
            fn(node);
        };
        return node;
    };
    if (salvage) {
        let selected = choices.find(m => m.id === record.selected) || choices[0];
        const start = button(actions,'return-primary','Start with ' + selected.name, () => {
            AudioMgr.recoveryCue('recovery');
            game.retryReturn(selected.id);
        });
        for (const item of choices) {
            const option = button(body,'return-choice','',node => {
                if (!game.selectReturnModule(item.id)) return;
                selected = item;
                for (const child of body.children) child.setAttribute('aria-pressed',String(child === node));
                start.textContent = 'Start with ' + item.name;
            });
            option.setAttribute('aria-pressed',String(selected === item));
            add(option,'i','').innerHTML = moduleIcon(item.id,item.icon);
            const label = add(option,'span','');
            add(label,'b','',item.name);
            add(label,'span','',describeModule(item,0));
        }
    } else if (first && (upgrade || installed)) {
        const chosen = installed || upgrade;
        const card = add(body,'div','return-upgrade');
        add(card,'i','').innerHTML = chosen.icon;
        const label = add(card,'div','');
        add(label,'small','',installed ? 'Permanent · Installed' : 'Permanent · All classes');
        add(label,'strong','',chosen.name);
        add(label,'span','',chosen.id === 'm_life' ? '+20 starting HP' : chosen.desc);
        if (chosen.id === 'm_life') add(label,'b','','30 HP → 50 HP');
        if (buy) button(actions,'return-primary','Buy for ' + upgrade.cost + ' Sparks ✦', () => {
            if (!game.buyReturnUpgrade(upgrade.id)) return;
            AudioMgr.recoveryCue('upgrade');
            showReturn(game,game._returnRecord,{immediate:true});
        });
        else if (!installed) add(label,'b','',upgrade.cost - wallet + ' more Sparks needed');
    } else {
        const advice = add(body,'div','return-advice');
        if (boss) {
            const recordText = boss.previous == null ? 'First attempt' : boss.best
                ? 'Personal best · Previously ' + boss.previous + '%'
                : boss.previous === 0 ? 'Previously defeated' : 'Closest attempt · ' + boss.previous + '% HP left';
            add(advice,'strong','',recordText);
            add(advice,'span','',tips[boss.id] || 'Build Shield before the next heavy attack.');
            if (choices.length) button(actions,'return-primary','Recover a module',() => showReturn(game,record,{choose:true, immediate:true}));
        } else {
            add(advice,'strong','','+' + record.earned + ' Sparks retained');
            add(advice,'span','',upgrade ? upgrade.name + ' · ' + upgrade.desc + ' ' +
                (wallet >= upgrade.cost ? upgrade.cost + ' Sparks in Sanctuary.' : (upgrade.cost-wallet) + ' more Sparks needed.')
                : byId('defeat-debrief-response')?.textContent || 'Use Shield to absorb incoming damage.');
        }
    }
    const hasAction = !!actions.firstChild;
    place('btn-retry-class',actions, buy ? 'Run again and keep my Sparks' : hasAction ? 'Run again without a module' : 'Run again as ' + cls.name);
    actions.classList.toggle('has-action',hasAction);
    const details = byId('loss-details');
    if (boss && !boss.ascension && Assist.activeFor(game,sector)) {
        if (details) add(details,'p','return-assist','On your next standard run, the Sector ' + sector + ' boss starts with 10% less HP.');
    }
    const back = add(screen,'button','return-back','Back to run summary');
    back.type='button';
    const detailBtn = button(footer,'','Details',() => {
        screen.classList.remove('show-return');
        screen.classList.add('return-details');
        details.open = true;
        screen.scrollTop = 0;
        back.focus({preventScroll:true});
    });
    back.onclick = () => {
        screen.classList.remove('return-details');
        screen.classList.add('show-return');
        details.open = false;
        screen.scrollTop = 0;
        detailBtn.focus({preventScroll:true});
    };
    screen.prepend(back);
    place('btn-defeat-sanctuary',footer,first ? 'Upgrades' : 'Sanctuary');
    place('btn-menu',footer,'Home');
    const stop = mountHero(canvas,game,record,first,installed);
    if (!options.immediate) AudioMgr.recoveryCue(first ? 'sanctuary' : boss?.best ? 'best' : 'sanctuary');
    panel.inert = true;
    const tokens = setTimeout(() => {
        if (game.currentState === STATE.GAMEOVER && record.earned && first && intro) AudioMgr.recoveryCue('sparks');
    },740);
    const ready = setTimeout(() => { panel.inert = false; },intro ? first ? 1800 : 550 : 160);
    release = () => {
        stop();
        clearTimeout(tokens);
        clearTimeout(ready);
        originals.forEach(restore => restore());
        screen.classList.remove('show-return','return-details');
        details?.querySelector('.return-assist')?.remove();
        back.remove();
        panel.remove();
    };
}
