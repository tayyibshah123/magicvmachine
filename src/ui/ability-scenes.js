// A scene is an example, never a combat simulation. Keep the player's instruction
// and its visual outcome together. Commands with the same effect share artwork.
import { paintOperator, paintMachine, paintSignature, signatureImpact } from '../effects/facets.js';

function step(action, cue, text) {
    return { action, cue, text };
}
const signature = (hit, result, follow) => [
    step('special', 'SPECIAL', 'Drag the SPECIAL die onto an enemy.'),
    step('signature', hit, result), follow
].filter(Boolean);
const command = (name, effect, cue, text) => [
    step('charge', '3 / 3 COMMAND', 'Fill Command with dice. ATTACK adds 2, other dice add 1.'),
    step(effect, cue, 'Tap ' + name + ' to ' + text + '.'),
    step('draw', '+1 DIE', 'Draw an extra die next turn.')
];
const fallen = (name, action, cue, text) => [
    step('loss', name + ' lost', 'An enemy destroys your ' + name + '.'),
    step(action, cue, 'Gain ' + text + ' per lost ally next turn.')
];
const spell = name => step('charge', name, 'Tap ' + name + '. You can cast one free spell per turn.');
const tribute = (name, cost, ...effects) => [
    step('blood', 'POOL FULL', 'Losing 10 HP fills the Blood Pool.'),
    step('pay', cost + '% max HP', 'Tap ' + name + ' to spend the pool and pay ' + cost + '% of max HP.'),
    ...effects
];
const grove = step('grow', 'BLOOM', 'Keep a Spirit alive to grow the Grove at turn end.');

const scenes = {
    tactician: {
        100: signature('7 base damage', 'Volley hits one enemy for 7 base damage.',
            step('reroll', '+1 REROLL', 'Gain a reroll next turn.')),
        300: command('Guard', 'shield', '+8 SHIELD', 'gain 8 Shield'),
        600: command('Reroll', 'reroll', '+1 REROLL', 'gain a reroll now'),
        1000: fallen('Pawn', 'reroll', '+1 REROLL', 'a reroll'),
        1400: command('Boost', 'power', '+5 DAMAGE', 'add 5 damage to your next attack')
    },
    arcanist: {
        100: signature('6 base damage', 'Spark hits for 6 base damage.',
            step('mana', '+1 MANA', 'Gain 1 Mana.')),
        300: [spell('Ice'), step('shield', '+8 SHIELD', 'Gain 8 Shield, plus 1 per Mana you have.'),
            step('weak', '50% LESS', 'The enemy deals half damage for one turn.')],
        600: [spell('Fire'), step('strike', '12 base damage', 'Hit the enemy for 12 base damage.')],
        1000: fallen('Wisp', 'mana', '+1 MANA', '1 Mana'),
        1400: [spell('Lightning'), step('reroll', '+1 REROLL', 'Gain a reroll this turn.')]
    },
    bloodstalker: {
        100: signature('8 base damage', 'Bite hits for 8 base damage.',
            step('heal', '+3 HP', 'Heal 3 HP on top of any lifesteal.')),
        300: tribute('Minor', 5, step('reroll', '+1 REROLL', 'Gain a reroll now.')),
        600: tribute('Major', 15, step('bleed', '20 + BLEED', 'Deal 20 base damage, then 5 Bleed per turn for 3 turns.')),
        1000: [step('combo', 'ATTACK · ATTACK · HEAL', 'Roll two ATTACK dice and one HEAL die together.'),
            step('heal', '+5 HP', 'Play all three for 5 extra HP.')],
        1400: tribute('Grand', 30, step('bleed', '40 + BLEED', 'Deal 40 base damage, then 8 Bleed per turn for 3 turns.'),
            step('mana', '+2 MANA  /  +2 REROLLS', 'Gain 2 Mana and 2 rerolls now.'))
    },
    annihilator: {
        100: signature('SHIELD BYPASSED', 'Blast deals 12 base damage directly to HP. Enemy Shield stays intact.'),
        300: [step('power', '×1.4 DAMAGE', 'At 50 to 79 Heat, tap Overclock to boost your next damage die.'),
            step('vent', '20 base damage to all', 'At 80 or more, Vent instead hits all enemies for 20 base damage and you for 5.')],
        600: [step('empty', '0 REROLLS', 'Use up your rerolls and tokens.'),
            step('pay', '20% max HP', 'Tap reroll to pay 20% of max HP. You need more HP than the cost.'),
            step('reroll', 'NEW ROLL', 'Reroll every unused die except the ones you kept.')],
        1000: [
            step('arm', '2 CHARGES', 'Drop a second ALLY die on the same Bomb Bot.'),
            step('fire', '1 CHARGE LEFT', 'End your turn. It spends 1 charge to hit all enemies for 10.'),
            step('counter', '15 DAMAGE TO ALL', 'If destroyed before its last shot, the bot still hits all enemies for 15.'),
        ],
        1400: [step('combo', 'ATTACK · MANA · ATTACK', 'Roll two ATTACK dice and one MANA die together.'),
            step('strike', '×1.5 DAMAGE', 'Play all three. Finish with ATTACK to give that hit ×1.5 damage.')]
    },
    sentinel: {
        100: signature('+10 SHIELD', 'Gain 10 Shield and hit for 4 base damage.'),
        300: [step('plates', '3 / 3 PLATES', 'Every 6 Shield gained charges one plate.'),
            step('block', 'BLOCKED', 'Three plates automatically block the next enemy attack against you.')],
        600: [step('break', 'SHIELD BROKEN', 'An attacker breaks your Shield.'),
            step('strike', '4 DAMAGE  /  SECTOR 1', 'Hit back for 4 damage in Sector 1, plus 2 per sector after that.')],
        1000: [step('summon', 'GUARDIAN', 'Play an ALLY die on empty space.'),
            step('protect', '+10 SHIELD', 'Each new Guardian starts with 10 Shield.')],
        1400: [step('combo', 'DEFEND · DEFEND · DEFEND', 'Roll three DEFEND dice together.'),
            step('thorns', '+5 THORNS', 'Play all three to gain 5 Thorns. Attackers take damage when they hit you.')]
    },
    summoner: {
        100: signature('4 base damage', 'Call summons a Spirit if you have room and hits for 4 base damage.'),
        300: [grove, step('summon', '+1 SPIRIT', 'Tap a Bloom with a free ally slot to summon a Spirit.')],
        600: [step('combo', 'ALLY · ALLY · ATTACK', 'Roll two ALLY dice and one ATTACK die together.'),
            step('pack', '+3 HP  /  +3 DAMAGE', 'Play both ALLY dice, then ATTACK. Each ally gains 3 HP and 3 damage.')],
        1000: [step('loss', 'SPIRIT LOST', 'A Spirit falls in battle.'),
            step('revive', '30% CHANCE', 'It has a 30% chance to return with half its max HP.')],
        1400: [step('full', '4 / 4 BLOOMS', 'Fill every ally slot and grow all four Blooms.'),
            step('apex', '×2 HP  /  ×2 DAMAGE', 'Tap a Bloom to double all allies\' HP and damage for this fight.')]
    }
};

export function abilityScene(id, xp) {
    return scenes[id]?.[xp];
}

// All coordinates are local to the example. No Game, RNG, VFX queue or entities.
export function exampleCue({action, cue}, t) {
    if (action === 'arm' && t < .55) return '1 CHARGE';
    if (action === 'fire' && t < .22) return 'END TURN';
    if (action === 'counter' && t < .69) return t < .36 ? 'ENEMY ATTACK' : 'COUNTER';
    return cue;
}

const clip = x => Math.max(0, Math.min(1, x));
const phase = (t, start, end) => clip((t - start) / (end - start));
const red = '#ff6181', mint = '#52ffb8', blue = '#52deff', gold = '#ffba50';
const hero = [59, 68], ally = [148, 68], foe = [276, 68];
const group = [[276, 35], [276, 101]];

export function paintExample(ctx, id, scene, index, t, color) {
    const { action } = scene[index];
    const bot = scene[0].action === 'arm';
    const victims = bot || action === 'vent' ? group : [foe];
    const sig = action === 'signature';
    const cast = phase(t, .04, .81) * 1500;
    const progress = phase(t, .12, .6);
    ctx.save();
    ctx.setTransform(ctx.canvas.width / 340, 0, 0, ctx.canvas.height / 136, 0, 0);
    ctx.clearRect(0, 0, 340, 136);
    ctx.lineCap = ctx.lineJoin = 'round';

    function circle([x,y], r, ink, fill = false, end = 1) {
        ctx.beginPath();
        ctx.arc(x,y,r,-Math.PI/2,Math.PI*(2*end-.5));
        if (fill) { ctx.fillStyle = ink; ctx.fill(); }
        else { ctx.strokeStyle = ink; ctx.lineWidth = 2; ctx.stroke(); }
    }
    function line(a,b,ink,width = 2) {
        ctx.beginPath(); ctx.moveTo(...a); ctx.lineTo(...b);
        ctx.lineWidth = width; ctx.strokeStyle = ink; ctx.stroke();
    }
    function label(x,y,value,ink = '#ffffff') {
        ctx.font = 'bold 15px sans-serif';
        ctx.textAlign = 'center';
        ctx.lineWidth = 3; ctx.strokeStyle = '#070e21'; ctx.strokeText(value,x,y);
        ctx.fillStyle = ink; ctx.fillText(value,x,y);
    }
    function burst(pos, f, ink) {
        if (f <= 0 || f >= 1) return;
        ctx.save();
        ctx.globalAlpha = 1 - f;
        circle(pos, 4 + 37 * f, ink);
        for (let i=0; i<10; i++) {
            const a = i * Math.PI/5;
            const ray = r => [pos[0]+Math.cos(a)*r, pos[1]+Math.sin(a)*r];
            line(ray(4 + f*26),ray(10 + f*(i%2 ? 40 : 32)),ink,3);
        }
        ctx.restore();
    }
    function shoot(from,to,f,ink) {
        if (f <= 0 || f >= 1) return;
        const point = n => from.map((v,i) => v + (to[i]-v) * clip(n));
        ctx.save(); ctx.shadowBlur=12; ctx.shadowColor=ink;
        line(point(f-.2),point(f),ink,5);
        line(point(f-.1),point(f),'white');
        circle(point(f),4,'white',true);
        ctx.restore();
    }
    function shield(pos, r, f = 1) {
        circle(pos,r, blue+'1f', true);
        circle(pos,r, blue, false, f);
    }
    function pips(x,y,count,filled,ink) {
        for(let n=0;n<count;n++) {
            const pos = [x+(n-(count-1)*.5)*18,y];
            circle(pos,5,ink);
            if (n < filled) circle(pos,3,ink,true);
        }
    }
    function spirit([x,y], scale, ink) {
        ctx.save();
        ctx.translate(x,y); ctx.scale(scale,scale);
        for (let j=0;j<6;j++) {
            ctx.rotate(Math.PI/3);
            ctx.beginPath(); ctx.ellipse(0,-9,4,9,0,0,Math.PI*2);
            ctx.fillStyle=ink+'4d';ctx.fill();ctx.lineWidth=1.35;ctx.strokeStyle=ink;ctx.stroke();
        }
        circle([0,0],5,'#ffe587',true);
        ctx.restore();
    }
    function bomb(charges) {
        const [x,y] = ally;
        ctx.save();
        ctx.translate(x,y);
        ctx.shadowColor = gold; ctx.shadowBlur = 9;
        line([0,-20],[7,-32],gold,3);
        circle([7,-32],3,'#fff7cf',true);
        const metal = ctx.createLinearGradient(-8,-22,9,22);
        ['#ffc274','#92461c','#261421','#080d1d','#ce5624'].forEach((c,i)=>metal.addColorStop(i/4,c));
        circle([0,0],23,metal,true); circle([0,0],23,gold);
        line([-15,0],[15,0],'#210d19',13);
        line([-12,-2],[12,-2],'#ff3922',5);
        line([-9,-2],[9,-2],'#fff3c2');
        for(let i=-1;i<=1;i++) line([i*7-2,14],[i*7+1,10],gold,3);
        ctx.restore();
        pips(x,y+34,2,charges,gold);
        label(x,23,'×'+charges,gold);
    }

    for (const [x,y] of victims) {
        ctx.save(); ctx.translate(x,y); ctx.scale(.21,.21);
        paintMachine(ctx,1,{},t*2);
        ctx.restore();
    }
    paintOperator(ctx,id,...hero,31,sig?cast:0,0,{time:t*2000});
    if (bot) {
        const destroyed = action === 'counter' && t >= .36;
        const charged = (action === 'arm' && t >= .55) || (action === 'fire' && t < .22);
        if (!destroyed) bomb(charged ? 2 : 1);
        if (action === 'arm') {
            const f = phase(t,.13,.55);
            ctx.save(); ctx.translate(101+47*f,107-39*f-Math.sin(f*Math.PI)*33);
            ctx.globalAlpha=1-phase(t,.5,.55);
            ctx.fillStyle='#261b19';ctx.fillRect(-22,-17,44,34);ctx.strokeStyle=gold;ctx.strokeRect(-22,-17,44,34);
            label(0,5,'ALLY',gold);
            ctx.restore();
            burst(ally,phase(t,.55,.82),gold);
        } else {
            const counter = action === 'counter';
            if (counter) {
                shoot(group[0],ally,phase(t,.07,.36),red);
                burst(ally,phase(t,.36,.67),red);
                if (destroyed) label(ally[0],110,'Destroyed',red);
            }
            const launch = counter ? .39 : .22, hit = launch+.3;
            for(const target of victims) {
                shoot(ally,target,phase(t,launch,hit),gold);
                burst(target,phase(t,hit,hit+.26),gold);
                if (t >= hit) label(target[0],target[1]+6,counter?'−15':'−10','#fff4cb');
            }
        }
    } else if (action === 'special') {
        const x = 106 + 168 * phase(t,.14,.72), y = 85 - 17 * phase(t,.14,.72);
        ctx.fillStyle='#0b1126'; ctx.fillRect(x-40,y-22,80,44);
        ctx.strokeStyle=color; ctx.strokeRect(x-40,y-22,80,44);
        label(x,y+5,'SPECIAL',color);
    } else if (sig) {
        if (id === 'annihilator') shield(foe,38);
        if (id === 'sentinel') shield(hero,38);
        if (id === 'summoner') spirit(ally,phase(t,.05,.3),mint);
        paintSignature(ctx,{classId:id,sx:hero[0],sy:hero[1],tx:foe[0],ty:foe[1],radius:31,startMs:0,duration:1500},cast);
        if (cast >= signatureImpact(id)) label(foe[0],125,id === 'annihilator'?'HP hit':'Hit',red);
    } else if (['loss','revive','summon','protect'].includes(action)) {
        const loss = action === 'loss';
        if (loss) shoot(foe,ally,progress,red);
        if (loss ? progress<1 : action === 'protect' || progress>.2) {
            if (id === 'summoner') spirit(ally,loss ? 1 : progress,mint);
            else {
                circle(ally,18,'#16263f',true); circle(ally,18,color);
                circle(ally,6,color,true);
            }
        }
        if (action === 'protect') shield(ally,27,progress);
        if (action === 'revive' && progress===1) label(148,111,'½ HP',mint);
        burst(ally,phase(t,.6,.93),loss ? red : color);
    } else if (['pack','apex','full','grow'].includes(action)) {
        const growing = action === 'grow', pack = action === 'pack';
        const size = action === 'apex' ? .7 + .42*progress : pack ? .7 + .22*progress : .7;
        const slots = growing ? [ally] : pack ? [[145,68],[190,68]] : [[145,42],[190,42],[145,94],[190,94]];
        slots.forEach(pos=>spirit(pos,size,mint));
        if (growing || action === 'full') pips(166,122,4,Math.floor(progress*(growing?1:4)),mint);
        else slots.forEach(pos=>burst(pos,phase(t,.43,.86),mint));
    } else if (['strike','weak','bleed','vent'].includes(action)) {
        for (const target of victims) {
            shoot(hero,target,progress,action === 'bleed' ? red : color);
            burst(target,phase(t,.6,.95),color);
            if (progress===1 && action === 'weak') label(276,105,'½ DMG',blue);
            if (progress===1 && action === 'bleed') label(276,105,'Bleed',red);
        }
        if (action === 'vent' && progress===1) label(59,124,'−5',red);
    } else if (action === 'block' || action === 'break') {
        shoot(foe,[98,68],progress,red);
        if (action === 'block' || progress<1) shield(hero,39);
        burst([98,68],phase(t,.6,.98),blue);
        if (action === 'block' && progress===1) label(59,124,'0 HP lost',mint);
    } else if (action === 'shield' || action === 'plates' || action === 'thorns') {
        shield(hero,39,progress);
        if (action === 'plates') pips(59,120,3,Math.floor(progress*3),blue);
        if (action === 'thorns') for(let i=0;i<10;i++){
            const a = i*Math.PI/5;
            const pos = r => [59+r*Math.cos(a),68+r*Math.sin(a)];
            line(pos(39),pos(39+progress*12),gold,3);
        }
    } else if (action === 'combo') {
        const keys = scene[index].cue.split(' · ');
        keys.forEach((key,i)=>{
            const x = 108+i*55;
            const active = progress*3>i;
            ctx.fillStyle=active ? '#202944' : '#080f1d';ctx.fillRect(x-26,46,52,44);
            ctx.strokeStyle=active ? color : '#4d576c';ctx.strokeRect(x-26,46,52,44);
            ctx.save();ctx.translate(x,73);ctx.scale(.73,1);
            label(0,0,key,active?'#ffffff':'#aabacf');
            ctx.restore();
        });
    } else {
        const negative = action === 'pay' || action === 'blood';
        const ink = negative ? red : action === 'heal' ? mint : action === 'mana' ? blue : color;
        const marks = { power:'↑', charge:'◆', blood:'♥', pay:'−HP', heal:'+HP', mana:'◆',
            empty:'0' };
        ctx.save();ctx.translate(166,68);
        circle([0,0],28,ink+'20',true);
        circle([0,0],28,ink,false,action === 'pay' ? 1-progress : progress);
        if (action === 'reroll') ctx.rotate(progress*2*Math.PI);
        if (action === 'draw' || action === 'reroll') {
            ctx.fillStyle='#162439'; ctx.fillRect(-15,-15,30,30);
            ctx.strokeStyle=ink; ctx.strokeRect(-15,-15,30,30);
            if (action === 'draw') label(0,5,'+1',ink);
            else {
                circle([-7,-7],2,ink,true); circle([7,7],2,ink,true);
                if (progress > .5) circle([0,0],2,ink,true);
            }
        } else {
            ctx.font='bold 23px sans-serif';ctx.textAlign='center';ctx.fillStyle=ink;
            ctx.fillText(marks[action],0,8);
        }
        ctx.restore();
        if (action === 'mana' || action === 'heal') shoot([166,68],hero,progress,ink);
        if (action === 'pay' || action === 'blood') shoot(hero,[166,68],progress,ink);
        if (action === 'charge' && id === 'tactician') pips(166,112,3,Math.floor(progress*3),ink);
        burst(hero,phase(t,.57,.94),ink);
    }
    ctx.restore();
}
