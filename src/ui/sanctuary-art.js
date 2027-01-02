import { paintOperator } from '../effects/facets.js';
import { Achievements } from '../services/achievements.js';
import { Progress } from '../services/class-progress.js';
import { PLAYER_CLASSES } from '../constants.js';

const { sin, cos, PI } = Math;
const TAU = PI * 2;

// Restoring a save rebuilds the scene. No progress counters or awards of
// its own and no consumption of combat randomness, including for previews.
export function restoration(game, achievements = Achievements.getUnlocked(), trophies = [], records = []) {
    const owned = new Set(game.metaUpgrades || []).size;
    const victories = PLAYER_CLASSES.filter(c => achievements.includes('CLASS_' + c.id.toUpperCase()));
    const stars = PLAYER_CLASSES.filter(c => Progress.xp(c.id) >= 1400);
    const sectors = [1, 2, 3, 4, 5].filter(n => trophies.includes(n) || records.some(r => r.sector === n && r.won)
        || achievements.includes('CLEAR_SECTOR_' + n) || n === 5 && (victories.length || achievements.includes('FIRST_RUN_COMPLETE')));
    const level = sectors.at(-1) || 0;
    return { powered:owned > 0, lit:owned >= 3, level, stars, sectors,
        complete:victories.length === 6 || achievements.includes('ALL_CLASSES_S5') };
}

function brush(g) {
    function gradient(y1, y2, ...colors) {
        const gr = g.createLinearGradient(0,y1,0,y2);
        colors.forEach((c,i) => gr.addColorStop(i / (colors.length - 1), c));
        return gr;
    }
    function glow(x,y,r,colour) {
        const gr = g.createRadialGradient(x,y,0,x,y,r);
        gr.addColorStop(0,colour);
        gr.addColorStop(1,colour.slice(0,7)+'00');
        rect(x-r,y-r,r*2,r*2,gr);
    }
    function rect(x,y,w,h,c) { g.fillStyle=c; g.fillRect(x,y,w,h); }
    function oval(x,y,w,h,c,l=0,start=0,end=TAU) {
        g.beginPath();
        g.ellipse(x,y,w,h,0,start,end);
        if (l) { g.strokeStyle=c; g.lineWidth=l; g.stroke(); }
        else { g.fillStyle=c; g.fill(); }
    }
    function line(p,c,l=1,fill=false) {
        g.beginPath(); g.moveTo(p[0],p[1]);
        for(let i=2;i<p.length;i+=2) g.lineTo(p[i],p[i+1]);
        if(fill) { g.closePath(); g.fillStyle=c; g.fill(); }
        else { g.lineWidth=l; g.strokeStyle=c; g.stroke(); }
    }
    function jewel(x,y,r,c) {
        line([x,y-r*1.7,x+r*.38,y-r*.33,x+r,y,x+r*.34,y+r*.33,
            x,y+r*1.7,x-r*.3,y+r*.3,x-r,y,x-r*.3,y-r*.3],c,0,true);
    }
    return {gradient,glow,rect,oval,line,jewel};
}

function bake({ level, powered, lit }) {
    const canvas=document.createElement('canvas');
    canvas.width=975; canvas.height=1075;
    const g=canvas.getContext('2d');
    g.scale(2.5,2.5);
    const {gradient,glow,rect,oval,line,jewel}=brush(g);
    let seed=12393;
    const rand=()=> (seed=seed*16807%2147483647)/2147483647;
    const dawn=level>0, spring=level>=2, summer=level>=4;
    const sky=dawn ? level>=5?'#fff3ae':'#ffcf9f' : '#26799a';
    const rim=dawn?'#fff7b6':'#86e4ff';
    const light=lit||level===5;
    const gold=light?'#ffd366':'#1c7584';
    rect(0,0,390,430,gradient(8,260,'#040e25',dawn?'#056673':'#083452',sky,'#5bcad0'));
    glow(213,130,134,dawn?'#fff38590':'#32e5ff50');
    for(let i=0;i<140;i++) oval(390*rand(),160*rand(),.5,.5,'#fffeeb82');
    oval(209,125,56,56,gradient(67,181,dawn?'#fffddc':'#dffcff',sky));
    oval(209,125,60,60,rim+'a0',.7);
    for(let i=0;i<13;i++){
        const y=78+7*i, x=Math.sqrt(56**2-(y-125)**2);
        rect(209-x,y,x*2, i*.23, '#fef2d759');
    }
    for(let i=0;i<11;i++){
        const x=390*rand(),y=87+rand()*92;
        const col=dawn?'#fff5c985':'#548ea980';
        for(let j=0;j<7;j++)oval(x+j*7,y,9+rand()*6,rand()*6,col);
        rect(x-24,y,95,1,rim+'60');
    }
    // Four planes of the skyline, with high window banks, antennae and
    // angled glass catching the rim of the moon.
    for(let depth=0;depth<4;depth++){
        for(let x=-12;x<390;){
            const w=7+rand()*(9+depth*4),h=220+depth*9;
            const y=h-(24+rand()*75+Math.abs(190-x)*.43);
            const near=depth>1;
            const tone=['#368795','#17556b','#0e4058','#07263e'][depth];
            rect(x,y,w,h-y,gradient(y,h,tone,'#256878'));
            const left=x<195;
            const a=left?x+w:x,b=left?x:x+w;
            line([a,y-12,b,y+3,a,y+3],tone,0,true);
            line([a,y-12,a,h],near?'#80dfdc85':'#bbf7ed',.9);
            line([b,y+3,a,y-12],rim,.76);
            rect(left?a-4:a+1,y+5,2,h-y-5,'#9afdeb40');
            for(let n=0;n<12;n++) {
                const y1=y+8+n*6;
                if(rand()>.52&&y1<h)rect(x+w*.45,y1,1+rand()*2,3,light?'#ffec8f':'#92d3da44');
            }
            if(rand()>.63)line([x+w*.5,y-21,x+w*.5,y],rim,.65);
            x+=w+rand()*7;
        }
    }
    rect(0,145,390,135,gradient(145,259,'#71e7ea00','#7cdde993',dawn?'#d8f7dd':'#5aa7bf'));
    for(let row=0;row<(level>=3?3:2);row++){
        const top=[183,224,151][row],w=[40,59,29][row];
        const body=['#155062','#113550','#306176'][row];
        for(let x=-7;x<390;x+=w){
            rect(x,top,6,264-top,gradient(top,270,body,body+'22'));
            oval(x+3+w*.5,top+22,w*.5,19,body,6,PI,TAU);
            rect(x,top,w+.4,7,body);
            rect(x,top,w+.4,1,light?rim:'#5eb9b8');
            rect(x,top+7,2,29,'#a1f8ec70');
            if(light){
                rect(x,top-5,2,6,'#ffea8c');
                glow(x,top-4,6,'#fed6659a');
            }
        }
    }
    rect(0,224,390,34,gradient(226,258,'#74eddc00','#87dedc'));
    rect(0,256,390,110,gradient(256,320,'#8ce4db','#29848b','#041929'));
    for(let i=0;i<300;i++)rect(390*rand(),256+55*rand(),2+20*rand(),.65,'#ebffff65');
    const leaf=(x,y,s,col)=>{
        line([x,y,x+s*.1,y-s*.55,x+s,y-s,x+s*.8,y-s*.27],col,0,true);
    };
    function patch(x,y,count,scale=1){
        const leaves=summer?['#153f42','#147453','#80b337','#dfdf59','#39b381']
            :spring?['#153343','#085d55','#238458','#5fbe56','#c1e363']
            :['#092837','#133848','#225551','#377767','#60956e'];
        for(let i=0;i<count;i++){
            const u=x+rand()*36,v=y+rand()*10;
            const r=scale*(2+7*rand());
            const color=leaves[Math.floor(rand()*leaves.length)];
            oval(u,v,r*.6,r*.63,color);
            leaf(u,v,r,color);
            if((summer||spring)&&i%7===0){
                oval(u,v,r*.42,r*.49,summer?'#ec79d2':'#a386ef');
                oval(u+1,v-1,1.2,1.2,'#ffebc2');
            }
        }
    }
    for(const side of [-1,1]){
        g.save();
        if(side>0){g.translate(390,0);g.scale(-1,1);}
        for(let i=0;i<4;i++){
            const x=[93,65,25,0][i],y=[226,193,156,110][i]+(side>0?10:0);
            const w=[36,34,51,27][i];
            rect(x,y,w,315-y,gradient(y,319,'#0d3044','#071e30','#0d4e51'));
            rect(x+w-4,y,3,315-y,'#67ded264');
            rect(x,y,w,6,gradient(y,y+6,'#488d8b','#0a223a'));
            rect(x,y,w,1,light?'#ffe6a3':'#77ceba');
            rect(x+5,y+25,w-12,110,'#030f21');
            oval(x+w/2-1,y+25,(w-12)/2,14,'#030f21');
            oval(x+w/2-1,y+25,(w-12)/2,14,'#548880',1.5,PI,TAU);
            if(light){
                const k=x+w*.5;
                glow(k,y+39,22,'#ff8c1888');
                line([k-2,y+55,k-2,y+24,k,y+18,k+2,y+24,k+2,y+55],rim,0,true);
                rect(k-1,y+25,2,28,'#fffde3');
            }
            patch(x-5,y-11,30);
            for(let k=0;k<6;k++){
                const tx=x+rand()*w, len=2+rand()*34;
                rect(tx,y,1,len,'#2f6a4a');
                for(let j=0;j<len;j+=4) leaf(tx,y+j,2+j%3,spring?'#83b845':'#396a56');
            }
        }
        for(let i=0;i<4;i++)patch(-8+i*22,233+i*12,30,1.45);
        g.restore();
    }
    // The circular dais sits on a reflecting pool. Grid lines converge
    // at the sun and end at the front lip of each step.
    rect(0,322,390,110,gradient(315,425,'#133b44','#03182a','#030c19'));
    for(let i=0;i<7;i++){
        const x=90-i*7,y=334+13*i;
        rect(x,y,390-2*x,12,gradient(y,y+12,'#39737d','#12394d','#031021'));
        rect(x,y,390-2*x,1,'#60b7ba');
        rect(165+i*2,y,60-i*4,.9,gold);
    }
    for(let i=0;i<3;i++){
        const r=148-i*25,y=318-i*9;
        oval(195,y,r,33-i*6,gradient(y-25,y+26,'#285969','#041c29','#082938'));
        oval(195,y,r,33-i*6,powered?'#ffdb81':'#387585',1.2);
        oval(195,y-3,r-3,31-i*6,'#113754');
        oval(195,y-3,r-4,31-i*6,powered?'#84ffec':'#6fb1c5',.75);
    }
    for(let i=0;i<18;i++){
        const a=i*TAU/18;
        line([195+105*cos(a),307+24*sin(a),195+145*cos(a),315+31*sin(a)],'#abf8ff47',1);
    }
    for(const side of [-1,1]){
        g.save();
        if(side>0){g.translate(390,0);g.scale(-1,1);}
        for(let i=0;i<9;i++)patch(i*11-18,298+10*i,37,2);
        for(let i=0;i<6;i++)patch(i*12-30,361+i*8,19,3);
        if(light)for(const [x,y] of [[19,287],[64,358]]){
            rect(x-9,y-27,18,41,'#092b33');
            rect(x-4,y-23,8,27,'#c57720');
            rect(x-2,y-22,4,25,'#fffcc5');
            jewel(x,y-25,7,'#fffcc5');glow(x,y-4,25,'#ffb223a0');
        }
        g.restore();
    }
    oval(195,240,237,225,'#081f2a',16,PI,TAU);
    oval(195,240,231,222,gold,1,PI,TAU);
    for(let i=0;i<10;i++){
        patch(38*i,11+95*((i-4.5)/5)**2,21,1.4);
    }
    rect(0,0,390,108,gradient(0,98,'#030a18fa','#031328b3','#081a2800'));
    rect(0,355,390,75,gradient(355,420,'#03102000','#041125cf','#040e1e'));
    return canvas;
}

function paintScene(g,w,h,scene,ms,id,mode) {
    const {powered, lit, level, complete}=scene;
    const t=ms/1000, banner=mode==='banner', compact=mode==='hero';
    const {rect,oval,glow,line,jewel,gradient}=brush(g);
    const scale=w/390;
    // Fit short panels without non-uniformly scaling the character.
    const visible=h/scale;
    const base=compact?visible*.61:visible*.59;
    const sy=compact?.74:banner?.76:Math.min(1.16,visible/395);
    const y=compact?base-230*sy:banner?visible-239*sy:0;
    g.save();
    g.beginPath();g.rect(0,0,w,h);g.clip();
    rect(0,0,w,h,'#040e1e');
    g.scale(scale,scale);
    g.save();
    g.translate(0,y);g.scale(1,sy);
    const key=[powered,lit,level].join(':');
    if(scene.key!==key||!scene.background) {
        scene.background=bake(scene);
        scene.key=key;
    }
    g.drawImage(scene.background,0,0,390,430);
    if(level>=2){
        for(const [x,top,width] of [[84,194,12],[279,236,9],[314,203,13],[53,157,7]]){
            const end=265+(x%6)*2;
            rect(x,top,width,end-top,gradient(top,end,'#dafffd','#57deecbd','#e8ffffd4'));
            for(let j=0;j<9;j++){
                const v=top+((t*86+j*19)%(end-top));
                rect(x+(.5+.46*sin(j*8))*width,v,.9,Math.min(end-v,5+j*1.8),'#edffffbb');
            }
            for(let j=0;j<6;j++) {
                oval(x+width*j/5,end+sin(t*7+j)*2,4,3,'#e6ffffc0');
            }
            const ripple=(t*1.2+x)%1;
            oval(x+width/2,end+2,ripple*23+4,ripple*3+.2,'#e2fffaaf',1);
        }
    }
    for(let j=0;j<24;j++){
        const x=75+236*(.5+.47*sin(j*331+t*.32)),v=260+(j*7)%46;
        rect(x,v,9+7*sin(j*2+t*2),.7,'#a2fffe85');
    }
    if(level>=3) for(const top of [151,183,224]){
        const x=112+((t*45+top*31)%163);
        line([x-14,top,x+6,top],'#e1ffef',1);
        jewel(x,top,2,'#f4ffff');
    }
    if(level>=4)for(const side of [-1,1]){
        const px=195+side*95,py=146+side*12+4*cos(t*1.32+side);
        line([px-18,py,px,py-6,px+18,py,px,py+14],'#003d4f',0,true);
        oval(px,py,18,4,'#115f65');
        oval(px,py,18,4,'#f3ffab',1);
        jewel(px,py-9,5,'#bbffad');
        glow(px,py-9,21,'#eaff6e94');
    }
    for(let i=0;i<14;i++){
        const x=i<7?5+i*14:380-(i-7)*14, y1=91-Math.min(x,390-x)*.6;
        const u=3*sin(t*1.25+i);
        line([x,y1,x+u,y1+18,x+u*2,y1+24],lit?'#90c743':'#21575a',1.3);
        for(let j=0;j<3;j++){
            const dx=x+u*(j*.7),dy=y1+j*8;
            line([dx,dy,dx+5,dy,dx+1,dy+6],level>=2?'#cdf34c':'#35775f',0,true);
        }
    }
    if(!banner){
        const c=powered?'#ffdf89':'#5fdfff';
        for(let j=0;j<4;j++){
            const a=t*(.52+j*.1)*(j%2?-1:1);
            const r=29+j*30;
            oval(195,300,r,r*.205,c+'b9',1.2,a,a+PI*1.3);
            jewel(195+cos(a)*r,300+sin(a)*r*.205,1+j,c);
        }
        glow(195,294,56,powered?'#5fffe399':'#44ceff4b');
        if(powered)for(let i=0;i<12;i++) {
            const a=i*TAU/12+t*.16;
            jewel(195+142*cos(a),315+32*sin(a),2.8+.65*sin(t*3+i),c);
        }
    }
    if(complete){
        let path=[];
        for(const [x,y1] of [[114,93],[143,74],[175,81],[194,65],[233,81],[269,71]]){
            path.push(x,y1);
            glow(x,y1,10,'#fff997ad');
            jewel(x,y1,3+1.2*sin(t*2+x),'#fffad6');
        }
        line(path,'#fff2bc',.9);
    }
    for(let j=0;j<(complete?72:28);j++){
        const px=18+((j*283+9*sin(t+j))%365);
        const py=328-(j*175+t*(7+j%12))%263;
        jewel(px,py,.9+.82*sin(t*2+j),lit||level?'#ffeb93':'#9defff');
    }
    g.restore();
    if(!banner&&id){
        const r=Math.min(75,visible*.206);
        const bounce=base+sin(t*1.92)*3;
        glow(195,bounce,1.41*r,'#06112ec9');
        paintOperator(g,id,195,bounce,r,0,.35,{time:ms+1});
    }
    g.restore();
}

export function drawSanctuaryWorld(ctx,w,h,scene,ms,classId) {
    paintScene(ctx,w,h,scene,ms,classId,'world');
}

export function drawSanctuaryBanner(canvas,scene) {
    if (!canvas) return;
    const g=canvas.getContext('2d');
    if(g) paintScene(g,canvas.width,canvas.height,scene,0,null,'banner');
}

const heroes=new WeakMap();
export function drawSanctuaryHero(ctx,w,h,game,timeMs,classId=game.player?.classId||game.player?.classKey||'tactician') {
    let snapshot=heroes.get(ctx);
    const upgrades=game.metaUpgrades?.length||0;
    if(!snapshot||snapshot.count!==upgrades||snapshot.record!==game._returnRecord) {
        snapshot={count:upgrades,record:game._returnRecord,scene:restoration(game)};
        heroes.set(ctx,snapshot);
    }
    paintScene(ctx,w,h,snapshot.scene,timeMs,classId,'hero');
}
