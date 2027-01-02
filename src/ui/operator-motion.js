import { paintOperator } from '../effects/facets.js';

// Every portrait uses the game loop. Updating the class reuses the canvas, and
// removing the canvas retires its entry without a timer or observer per card.
const portraits = new Map();
const colours = ['#53fff6', '#ffe4ae', '#c79aff', '#ff486e', '#ff983b', '#73ffb3'];
const tint = new Map(['tactician', 'sentinel', 'arcanist', 'bloodstalker', 'annihilator', 'summoner']
    .map((id, i) => [id, colours[i]]));

function render(entry, low) {
    const { ctx, canvas, id, radius, outcome, elapsed } = entry;
    if (canvas.id === 'select-portrait') return showClassDemo(entry, low);
    const { w, h } = entry;
    const enter = Math.min(1, elapsed / 430);
    const lost = outcome === 'defeat' ? Math.min(1, elapsed / 760) : 0;
    const won = outcome === 'victory' ? Math.min(1, elapsed / 650) : 0;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.save();
    try {
        ctx.scale(canvas.width/w, canvas.height/h);
        ctx.translate(w / 2, h / 2);
        if (!outcome) {
            const rise = (1 - enter) ** 3;
            ctx.translate(0, radius * .13 * rise);
            ctx.globalAlpha = 1 - rise * .42;
        }
        if (!low && radius > 60) {
            if (!entry.glow) {
                const colour = tint.get(id) || colours[0];
                entry.glow = ctx.createRadialGradient(0, 0, 0, 0, 0, 1.44 * radius);
                entry.glow.addColorStop(0, colour + '35');
                entry.glow.addColorStop(1, colour + '00');
            }
            ctx.fillStyle = entry.glow;
            ctx.fillRect(-w / 2, -h / 2, w, h);
        }
        paintOperator(ctx, id, 0, canvas.previewStyle?.trail ? -radius * .12 : 0, radius, 0, 0, {
            time: elapsed + 1, low, victory: won, defeat: lost, style:canvas.previewStyle
        });
    } finally {
        ctx.restore();
    }
}

// Portrait art is already drawn at double resolution. Preserve its coordinate
// system across rotations and only increase backing pixels when necessary.
let portraitZoom = 1;
function sizePortrait({canvas, w, h}) {
    if (!canvas.id || canvas.id.startsWith('rest-')) return;
    const factor = Math.min(2, Math.max(1, portraitZoom * Math.min(window.devicePixelRatio || 1, 2) / 2));
    if (canvas.width < Math.round(w * factor)) {
        canvas.width = Math.round(w * factor);
        canvas.height = Math.round(h * factor);
        return true;
    }
}

export function sizePortraits(zoom) {
    portraitZoom = zoom;
    for (const entry of portraits.values()) {
        if (entry.canvas.isConnected && sizePortrait(entry)) render(entry, true);
    }
}

export function bindPortrait(canvas, id, radius, outcome = '') {
    const ctx = canvas?.getContext('2d');
    if (!ctx?.clearRect) return;
    const { w, h } = portraits.get(canvas) || { w:canvas.width, h:canvas.height };
    const entry = { canvas, ctx, id, radius, outcome, w, h, elapsed: 0, interval: 0 };
    sizePortrait(entry);
    portraits.set(canvas, entry);
    render(entry, true);
}

export function tickPortraits(deltaMs, low, detailOpen) {
    if (document.hidden) return;
    for (const [canvas, entry] of portraits) {
        if (!canvas.isConnected) {
            portraits.delete(canvas);
            continue;
        }
        entry.interval += deltaMs;
        const fps = low ? 16 : canvas.width < 200 ? 20 : 30;
        if (entry.interval + 0.5 < 1000 / fps) continue;
        const step = Math.floor((entry.interval + .5) * fps / 1000) * 1000 / fps;
        entry.interval -= step;
        if ((detailOpen && canvas.id === 'select-portrait') || canvas.closest('.hidden, [hidden]')) continue;
        if (canvas.checkVisibility ? !canvas.checkVisibility({ visibilityProperty: true }) : !canvas.offsetWidth) continue;
        entry.elapsed += step;
        render(entry, low);
        if (entry.outcome === 'defeat' && entry.elapsed >= 760) {
            canvas.remove();
            portraits.delete(canvas);
        }
    }
}

export function outcomePortrait(host, id, outcome) {
    if (!host || !id) return;
    host.querySelector('.operator-outcome')?.remove();
    const canvas = document.createElement('canvas');
    canvas.className = 'operator-outcome ' + outcome;
    canvas.setAttribute('aria-hidden', 'true');
    canvas.width = canvas.height = 232;
    host.append(canvas);
    bindPortrait(canvas, id, 78, outcome);
}

// The six introductions use the same native artwork as combat. Only the
// selected portrait's clock advances. A new selection replaces its entry.
function showClassDemo({ctx:g, canvas, id, elapsed}, low) {
    const {sin,cos,PI,max,min,round,floor} = Math, tau = 2*PI;
    const sat = v => min(1, max(0,v));
    function smooth(v) { return sat(v)**2*(3-2*sat(v)); }
    const index = ['tactician','arcanist','bloodstalker','annihilator','sentinel','summoner'].indexOf(id);
    const z = elapsed / 1000;
    const col = id === 'arcanist' ? '#d5a1ff' : tint.get(id);
    const e = (a,b) => smooth((z-a)/(b-a));
    const start = e(0,.32);
    const pulse = e(.38,.96)-e(.96,1.48);
    const hit = e(1.38,1.41)-e(1.45,1.92);
    const strong = id === 'annihilator';
    const fade = 1-e(2.15,2.69);
    const target = id !== 'tactician' && fade > 0;
    const base = 176 + (e(.95,1.37)-e(1.37,1.46))*(strong?10:4);
    const i = index;
    const alpha=(c,a)=>c.slice(0,7)+round(sat(a)*255).toString(16).padStart(2,'0');
    const positions=(n,f)=>{for(let i=0;i<n;i++)f(i)};
    const rnd=i=>{const v=sin(i*45.137+21.83)*41857.7;return v-floor(v)};

    function local(x,y,r,fn,sx=1,sy=1){g.save();g.translate(x,y);if(r)g.rotate(r);g.scale(sx,sy);fn();g.restore()}
    function sides(f){for(let s of [-1,1])local(0,0,0,()=>f(s),s)}
    function line(a,c,w=1){g.beginPath();g.moveTo(a[0],a[1]);for(let i=2;i<a.length;i+=2)g.lineTo(a[i],a[i+1]);g.strokeStyle=c;g.lineWidth=w;g.stroke()}
    function poly(a,c,e,w=.6){g.beginPath();g.moveTo(a[0],a[1]);for(let i=2;i<a.length;i+=2)g.lineTo(a[i],a[i+1]);g.closePath();if(c){g.fillStyle=c;g.fill()}if(e){g.strokeStyle=e;g.lineWidth=w;g.stroke()}}
    function rect(x,y,w,h,c){g.fillStyle=c;g.fillRect(x,y,w,h)}
    function grad(x,y,X,Y,...s){const r=g.createLinearGradient(x,y,X,Y);s.forEach((c,i)=>r.addColorStop(i/(s.length-1),c));return r}
    function dot(x,y,r,c){g.beginPath();g.arc(x,y,r,0,tau);g.fillStyle=c;g.fill()}
    function oval(x,y,w,h,c,b=.75,rot=0,a=0,z=tau){g.beginPath();g.ellipse(x,y,w,h,rot,a,z);g.lineWidth=b;g.strokeStyle=c;g.stroke()}
    function fog(x,y,w,h,c,f){
     if(f<=0||w<=0||h<=0)return;
     local(x,y,0,()=>{const gr=g.createRadialGradient(0,0,0,0,0,w);gr.addColorStop(0,alpha(c,f));gr.addColorStop(.45,alpha(c,.41*f));gr.addColorStop(1,alpha(c,0));rect(-w,-w,w*2,w*2,gr)},1,h/w)
    }
    function star(x,y,r,c,angle=0){local(x,y,angle,()=>poly([0,-r,r*.15,-r*.15,r*.82,0,r*.15,r*.15,0,r,-r*.15,r*.15,-r*.82,0,-r*.15,-r*.15],c))}
    function text(x,y,value,size,c,weight=700,font='"Segoe UI",Arial'){g.font=weight+' '+size+'px '+font+',sans-serif';g.textAlign='center';g.textBaseline='middle';g.fillStyle=c;g.fillText(value,x,y)}
    function ring(x,y,r,n,z=0,ry=r){let p=[];positions(n,i=>{let a=i*tau/n+z;p.push(x+r*cos(a),y+ry*sin(a))});return p}
       g.save();g.setTransform(canvas.width/320,0,0,canvas.height/292,0,0);g.clearRect(0,0,320,292);
       g.globalAlpha=start;
       fog(160,174,154,143,'#090520',.96);fog(160,174,121,104,col,.16+pulse*.19);
       oval(160,249,104,13,alpha(col,.15),.65);oval(160,249,78,9,alpha(col,.5),.75);
       fog(160,249,74,7,col,.43);
       for(let j=0;j<3;j++)oval(160,249,94,11,alpha(col,.84),1,0,z*.44+j*2.09,z*.44+.53+j*2.09);
       positions(low?6:20,j=>{const v=(rnd(j+5)+z*.096)%1;dot(160+(rnd(j)*2-1)*112,248-v*158,.42+rnd(j+6),alpha(col,.6*sin(v*PI)))});
       if(target){
         const yy=49-hit*(strong?15:5);
         g.save();g.globalAlpha*=fade;
         local(160,yy,.12*hit,()=>{
           fog(0,0,34,32,'#ff354f',.58);
           sides(()=>{poly([5,-5,19,-9,25,-2,20,6,5,5],'#301427','#ff8b95',1);line([15,-4,13,3],'#ff5a76',1.8)});
           poly(ring(0,0,13,6),'#400e28','#ff7891',1.2);dot(0,0,6,'#f43154');star(0,0,5,'#ffffdb');
         });
         if(hit>0){
           const r=e(1.37,1.91);
           fog(160,48,56,35,col,.98*hit);star(160,48,28*hit,'#ffffff');
           oval(160,48,11+r*(strong?66:44),5+r*28,alpha(col,hit),1.6);
           positions(13,j=>{const a=j*tau/13,r1=16+r*(17+34*rnd(j));line([160+r1*cos(a),48+.52*r1*sin(a),160+(r1+6)*cos(a),48+.52*(r1+6)*sin(a)],alpha('#ffe6ba',hit),1.4)});
         }
         g.restore()
       }
       if(i===0){
         positions(6,j=>{
           const appear=e(j<5?.12+j*.08:.8,j<5?.34+j*.08:1.18),isExtra=j===5;
           const x=160+(j-2.5)*31,y=51-(1-appear)*11;
           g.save();g.globalAlpha*=appear;
           local(x,y,(1-appear)*1.1,()=>{
             if(isExtra)fog(0,0,25,26,col,.9);
             poly([-8,-11,8,-11,11,-8,11,8,8,11,-8,11,-11,8,-11,-8],isExtra?col:'#0c213b',isExtra?'#ffffff':'#81d9ee',1.2);
             if(isExtra){line([0,-6,0,6],'#072936',2.5);line([-6,0,6,0],'#072936',2.5)}
             else if(j%2){poly([-6,-4,0,-7,6,-4,5,2,0,7,-5,2],null,'#61f3eb',1.15);dot(0,0,1.8,col)}
             else{oval(0,0,5,5,'#d4fcff',1);line([-7,0,7,0],col,.9);line([0,-7,0,7],col,.9)}
           });g.restore()
         })
       }
       if(i===1){
         positions(4,j=>{const v=e(.27+.1*j,.83+.1*j),a=tau*j/4+z*.45;
           const x=160+(81-70*v)*cos(a),y=base+(68-56*v)*sin(a);
           local(x,y,.5,()=>{fog(0,0,16,16,'#ab6eff',1-v);star(0,0,7*(1-v),'#fff2ff')})});
       }
       if(i===4){
         const a=.24+.63*e(.23,.61)-.4*e(1.45,2.2);
         g.save();g.globalAlpha*=a;
         const radius=83-7*pulse;
         poly(ring(160,base-3,radius,6,PI/6),'#66e0ff13','#89fbff',1.7);
         poly(ring(160,base-3,radius+5,6,PI/6),null,'#b5fbff66',1);
         sidesAt(160,base-3,()=>line([0,-radius,14,-radius+8],'#fffbd4',3));g.restore()
       }
       function sidesAt(x,y,fn){local(x,y,0,()=>sides(fn))}
       if(i===5)sides(s=>local(0,0,0,()=>{
         const x=160*s+72,y=base-50+4*sin(z*1.7+s);
         const v=e(.1,.52);
         local(x,y,0,()=>{
           fog(0,0,23,23,col,.59);star(0,1,12,'#fffdda');dot(0,1,3,'#8dfdcc');
           sides(()=>poly([3,0,16,-12,11,-2,3,5],'#55dc99','#ceffc1'));
           poly([-3,7,0,19,3,7],'#7cfcaf')
         },v,v);
         if(pulse>.01)line([x,y+6,160*s+41,base-25,160*s,base],alpha(col,pulse*.65),1.6)
       }));
       paintOperator(g, id, 160, base, id === 'sentinel' ? 90 : 84,
            Math.min(1500, elapsed*.68), pulse, {time:elapsed+1, low, heat: 35});
       if(target){
         if(pulse>.2)fog(160,base-16,25,27,col,.72*pulse);
         if(z>=.99&&z<=1.38){
           const v=((z-.99)/.39)**1.6,y=base-(base-49)*v;
           const w=strong?9:4;
           poly([160-w,y,160,y-12,160+w,y,160,Math.min(base,y+56)],grad(160,y,160,y+55,col,alpha(col,0)));
           fog(160,y,w*3,w*4,col,1);star(160,y,w*2,'#ffffff')
         }
       }
       if(i===2 && z < 2.86){
          g.save();
          g.globalAlpha *= 1-e(2.36,2.86);
          rect(133,base+58,54,4,'#26192a');
          rect(133,base+58,35+8*e(1.94,2.17),4,'#79ffc8');
          g.restore();
         const v=e(1.41,2.07);
         if(v>0&&v<1){const x=160+sin(v*PI)*42,y=49+v*(base-49);fog(x,y,15,15,'#fc194b',1);dot(x,y,3,'#ffcabc')}
         if(v===1){
           const f=e(1.94,2.17)-e(2.36,2.86);
           g.save();g.globalAlpha*=f;fog(160,base-62,30,19,'#19fbbc',.62);text(160,base-62,'+2 HP',13,'#b1ffdd');g.restore()
         }
       }
    g.restore();
}
