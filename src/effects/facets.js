// Original operator designs. Share the same vector paths between tiny portraits,
// the class picker and the battlefield. Poses are sampled on a common 1500 ms clock.
const ids = ['tactician','sentinel','arcanist','bloodstalker','annihilator','summoner'];
const ink = ['#51fff3','#fef0cf','#c696ff','#ff375e','#ff9e35','#64ffaf'];
const release = [450,610,730,550,720,495];
const impact = [1130,1040,980,1050,1000,1080];
const PI = Math.PI;
const clip = n => Math.max(0, Math.min(1,n));
const smooth = n => { const f=clip(n); return f*f*(3-2*f); };
const brushes = new WeakMap();
function brush(ctx) {
    if (brushes.has(ctx)) return brushes.get(ctx);
    const stops=(gr,colors)=>{colors.forEach((c,i)=>gr.addColorStop(i/(colors.length-1),c));return gr};
    function poly(p,fill,line,width=1){
      ctx.beginPath();ctx.moveTo(p[0],p[1]);
      for(let i=2;i<p.length;i+=2)ctx.lineTo(p[i],p[i+1]);
      ctx.closePath();ctx.fillStyle=fill;ctx.fill();
      if(line){ctx.strokeStyle=line;ctx.lineWidth=width;ctx.stroke()}
    }
    function glow(x,y,r,c){
      const g=ctx.createRadialGradient(x,y,0,x,y,r);
      g.addColorStop(0,c);g.addColorStop(1,c.slice(0,7)+'00');ctx.fillStyle=g;ctx.fillRect(x-r,y-r,r*2,r*2);
    }
    function star(x,y,r,c){poly([x,y-r,x+r*.19,y-r*.18,x+r,y,x+r*.19,y+r*.18,x,y+r,x-r*.19,y+r*.18,x-r,y,x-r*.19,y-r*.18],c)}
    function tactician(wind,open,energy){
      ctx.save();ctx.translate(0,wind*6+open*8);
      for(const side of [-1,1]){
        ctx.save();ctx.scale(side,1);ctx.translate(29,0);ctx.rotate(.45*wind-.88*open);
        poly([0,-6,29,3,50,31,15,13],'#31e7e0','#cdfffa',1);
        poly([0,-6,29,3,15,13],'#087691');poly([0,-5,34,-1,1,-23],'#12314a','#e0e7e6',1);
        ctx.restore();
      }
      poly([0,-43,43,0,0,43,-43,0],'#071326','#edfaff',1.4);
      poly([0,-41,0,0,-41,0],'#143954');poly([0,1,41,1,0,41],'#081021');
      poly([0,1,-41,1,0,41],'#104065');poly([-40,0,0,-40,-18,-4],'#305771');
      poly([40,0,0,-40,18,-4],'#0c2639');
      ctx.fillStyle='#c1eaff';ctx.fillRect(-42,-.55,84,1.1);
      glow(0,0,27+energy*35,'#00fff2cb');star(0,0,16+energy*14,'#84fff7');star(0,0,10+energy*11,'#ffffff');
      for(let i=0;i<2;i++){const y=50+i*12+wind*2,a=8-i*3;poly([-a,y,a,y,0,y+a],'#67ffff')}
      ctx.restore();
    }
    function blade(p,a,b,edge){
      const g=ctx.createLinearGradient(p[0],p[1],p[4],p[5]);
      g.addColorStop(0,a);g.addColorStop(1,b);poly(p,g,edge,1);
    }
    function both(fn){for(const sign of [-1,1]){ctx.save();ctx.scale(sign,1);fn(sign);ctx.restore()}}
    function shield(lock){
      const c='#ede6de', low='#55566c';
      poly([-47,-33,47,-33,53,1,0,54,-53,1],'#070f23',low);
      both(()=>{
        ctx.save();ctx.translate((1-lock)*9,0);
        blade([4,1,48,-23,50,9,25,36,25,7],c,low,'#feeccc');
        poly([48,-22,54,-18,54,7,50,10],'#9c92a5');
        poly([25,7,48,-21,48,-14],'#fffcdf');ctx.restore();
      });
      ctx.save();ctx.translate(0,(1-lock)*-8);
      blade([-44,-26,-36,-38,36,-38,44,-26,16,-26,9,-16,-9,-16,-16,-26],c,'#b4a69d','#fff9ea');
      ctx.restore();
      ctx.save();ctx.translate(0,7*(1-lock));
      blade([-20,-1,0,6,20,-1,20,24,0,45,-20,24],c,low,c);
      poly([0,7,19,0,19,24,0,44],'#545369');
      ctx.restore();glow(0,-10,22+lock*12,'#20bfffa0');poly([-18,-11,18,-11,14,-8,-14,-8],'#bcffff');
    }
    function crystal(wind,burst){
      ctx.save();ctx.rotate(-.3+.3*wind-.11*burst);
      ctx.beginPath();ctx.ellipse(0,1,57,10,-.17-.45*burst,0,2*PI);
      ctx.strokeStyle='#c58eff';ctx.lineWidth=1.8;ctx.stroke();
      both(sign=>{
        ctx.save();ctx.rotate(sign*(wind*-1.3+burst*.5));ctx.translate(36+6*burst,0);
        blade([0,-31,10,0,-3,30,1,-1],'#ffe2ff','#7633cf','#cd9bf7');ctx.restore();
      });ctx.restore();
      blade([0,-49,20,-1,0,49,-20,-1],'#edc5ff','#6a24c9','#f3deff');
      poly([-19,-1,0,-48,0,-7],'#eedaff');poly([19,-1,0,48,0,-7],'#9544eb');
      poly([-19,-1,0,48,0,-7],'#592799');glow(0,-5,8+wind*27,'#eeccffea');
      star(0,-55,6+wind*5,'#f8e6ff');
    }
    function fangs(spread){
      both(()=>{
        ctx.save();ctx.translate(spread*11,0);ctx.rotate(-spread*.28);
        blade([0,-42,30,-29,50,0,21,44,34,-1,12,-14,0,-5],'#763956','#11061d','#ec99a1');
        poly([0,-41,30,-29,12,-15,0,-6],'#151124');
        poly([21,44,42,-1,19,-20,34,-1],'#ff2a56');
        poly([22,42,34,0,27,10],'#ff6776');ctx.restore();
      });
    }
    function furnace(e){
      both(()=>{
        ctx.save();ctx.translate(10*e,2*e);
        blade([18,-24,48,-31,74,-14,58,21,27,30,12,12],'#4b3542','#0a0c1b','#968382');
        poly([34,-18,64,-10,51,16,30,21],'#0a0c18');
        for(let i=0;i<3;i++){
          ctx.save();ctx.globalAlpha=.5+.5*e;
          poly([36,-13+10*i,61-4*i,-8+9*i,59-4*i,-5+9*i,35,-9+10*i],e>.8?'#ffdf8f':'#ff7711');ctx.restore()
        }
        ctx.restore();
      });
      poly([-16,-39,16,-39,38,0,17,36,-17,36,-38,0],'#13101c','#b48477');
      for(let j=0;j<12;j++){
        ctx.save();ctx.rotate(PI*j/6+e*.8);
        blade([-3,-29,10,-26,4,-16,-4,-16],'#533546','#ff7626','#231b24');ctx.restore()
      }
      glow(0,0,29+e*25,'#ff7900de');ctx.fillStyle='#ffcd6e';ctx.beginPath();ctx.arc(0,0,9+e*8,0,2*PI);ctx.fill();glow(0,0,17+e*15,'#fff8daff');
    }
    function petals(open,seed){
      both(()=>{
        for(let i=0;i<2;i++){
          ctx.save();ctx.translate(0,38);ctx.rotate(.15+i*.5+open*(.48+i*.17));
          const a=80-i*7;
          blade([0,0,-11,-42,-1,-a,9,-46,12,-31],'#063a46',i?'#28bfa0':'#43e59e','#c2ffda');
          poly([0,0,-1,-a,9,-46,12,-31],'#0a574d');ctx.restore()
        }
      });
      ctx.save();ctx.globalAlpha=seed;glow(0,-16,24,'#66ffc8');ctx.beginPath();ctx.arc(0,-16,8,0,PI*2);ctx.fillStyle='#ddffe7';ctx.fill();ctx.restore()
    }
    function line(x1,y1,x2,y2,c,l){
      ctx.strokeStyle=c;ctx.lineWidth=l;ctx.beginPath();ctx.moveTo(x1,y1);ctx.lineTo(x2,y2);ctx.stroke();
    }
    function strike(first,last,dist,c,who,t,healed){
      const wide = who === 1 || who === 3 || who === 4;
      if(t<first||t>last+350)return;
      const u=clip((t-first)/(last-first)),fall=smooth((t-last)/255),v=u*u;
      ctx.save();ctx.globalAlpha=1-fall;ctx.shadowColor=c;ctx.shadowBlur=12;
      if(who===1){
        ctx.translate(0,-dist*v);ctx.rotate((1-v)*.24);ctx.scale(.68+.47*v,.68+.47*v);
        both(()=>{if(wide)ctx.translate(22*(1-v),-8*(1-v));blade([0,-25,36,-15,28,8,0,36,0,-11],'#fffff2','#90839e','#fff5d1')});
        if(wide)blade([-18,-10-(1-v)*40,18,-10-(1-v)*40,0,26-(1-v)*40],'#fffddc','#c7b2a5','#faf4e2');
        star(0,0,17,'#edfeff');
      }
      if(who===2){
        ctx.beginPath();ctx.moveTo(0,-40);
        for(let i=1;i<=14;i++){
          const frac=i/14,y=-40-(dist-40)*frac*(1-(1-u)**3),off=Math.sin(frac*PI)*(13*Math.sin(i*4.75+t*.005)+8*Math.sin(i*6.5));
          ctx.lineTo(wide?0:off,y);if(!wide&&(i===6||i===9)){const d=i===6?-1:1;ctx.lineTo(off+d*24,y-16);ctx.lineTo(d*34,y-13);ctx.lineTo(d*55,y-35);ctx.moveTo(off,y)}
          
        }
        ctx.strokeStyle=c;ctx.lineWidth=7;ctx.stroke();ctx.strokeStyle='#f8efff';ctx.lineWidth=2.4;ctx.stroke();
      }
      if(who===3){
        ctx.translate(0,-dist*smooth(u));ctx.scale(.75+u*.65,.75+u*.58);
        if(wide)ctx.rotate((1-smooth(u))*(-1.45));
        fangs(.3+Math.sin(u*PI)-.68*smooth((u-.72)/.28));
      }
      if(who===4){
        const y=-dist*(1-(1-u)**2),width=wide?5+21*Math.sin(PI*u*.80):3.5;
        poly([0,0,width,y*.76,0,y,-width,y*.76],c);line(0,0,0,y,'#fffacd',3);
        star(0,y,10+u*12,'#ffefbb');
      }
      if(who===5){
        const point=f=>[(wide?14:65)*Math.sin(PI*f),-16-(dist-16)*f];
        for(let i=1;i<=14;i++){
          const a=clip(u-.38+i*.38/14);ctx.globalAlpha=i/14*(1-fall);
          line(...point(clip(a-.028)),...point(a),c,i/3);
        }
        const [x,y]=point(u);if(wide){for(let k of [-1,1]){let ex=x+k*22*Math.sin(PI*u);poly([x,y+25,ex,y+10,ex,y-2,ex+k*5,y+12],'#5fffc8')}}glow(x,y,22,'#91ffb9');star(x,y,13,'#ecffea');
      }
      ctx.restore();
      if(healed&&who===3&&t>=last){
        const a=clip((t-last)/345);ctx.save();ctx.globalAlpha=Math.sin(PI*a);
        ctx.beginPath();ctx.moveTo(0,-dist);ctx.quadraticCurveTo(46,-dist*.5,0,0);ctx.strokeStyle='#ff7595';ctx.lineWidth=1.7;ctx.stroke();
        star(92*a*(1-a),-dist*(1-a),8,'#ffbcbc');ctx.restore()
      }
    }
    
    function operator(who,x,y,radius,t,power) {
      const first=release[who],last=impact[who],flight=460,c=ink[who];
      const wind=smooth(t/(first-75))*(1-smooth((t-first+65)/155));
      const open=smooth((t-first+85)/150)*(1-smooth((t-first-270)/(flight+150)));
      
      const energy=smooth(t/(first-55))*(1-smooth((t-first-110)/240));
      
      const s=radius/[64,57,56,61,55,57][who];
      ctx.save();ctx.translate(x,y);ctx.scale(s,s);
      ctx.lineJoin='round';ctx.shadowBlur=0;
      const recoil=smooth((t-first)/110)*(1-smooth((t-first-110)/290));
      ctx.save();ctx.translate(0,who===4?14*recoil-4*wind:5*recoil);
      if(who===0)tactician(wind,open,energy);
      if(who===1)shield(smooth(t/525)*(1-smooth((t-last)/395)));
      if(who===2)crystal(wind,open);
      if(who===3){fangs(wind);glow(0,9,18+10*wind,'#ff316c88');star(0,9,8+4*wind,'#ff2b53')}
      if(who===4)furnace(Math.max(energy,power));
      if(who===5)petals(wind+open*.65,1-smooth((t-first)/80)+smooth((t-last)/365));
      if(energy>0){
        ctx.globalAlpha=energy*.9;
        for(let j=0;j<8;j++){
          const angle=(j+.22)*PI/4+wind*.24,r=(1-wind)*34+42+5*Math.sin(j);
          line(Math.cos(angle)*r,Math.sin(angle)*r,Math.cos(angle)*(r+8),Math.sin(angle)*(r+8),c,1.5);
        }
      }
      
      ctx.restore();ctx.restore();
    }
    function attack(e,t,reduced) {
      const who=ids.indexOf(e.classId);
      if(who<0)return;
      const first=release[who],last=impact[who],flight=460,c=ink[who];
      const s=Math.max(.6,Math.min(2.45,e.radius/49));
      const x=e.sx,py=e.sy,ey=e.ty;
      if(!reduced){
        if(who){
          ctx.save();ctx.translate(x,py);
          ctx.rotate(Math.atan2(e.tx-x,py-ey));
          ctx.scale(s,s);
          strike(first,last,Math.hypot(e.tx-x,py-ey)/s,c,who,t,e.healed);
          ctx.restore();
        }
        for(let k=0;who===0&&k<5;k++){
        const a=(t-first-k*55)/flight;
        if(a<=0||a>1.23)continue;
        const bend=(k-2)*36*s;
        function pos(z){z=clip(z);return [x+(e.tx-x)*(.18*z+.82*z**1.35)+Math.sin(z*PI)*bend,py-7*s-(py-7*s-ey)*(.18*z+.82*z**1.35)]}
        const [dx,dy]=pos(a),[ox,oy]=pos(a-.27);
        ctx.save();ctx.globalAlpha=1-smooth((a-1)/.22);
        const grad=ctx.createLinearGradient(ox,oy,dx,dy+.0001);
        grad.addColorStop(0,'#27dfff00');grad.addColorStop(.8,'#4bffffce');grad.addColorStop(1,'#faffff');
        ctx.beginPath();for(let i=0;i<=15;i++)ctx.lineTo(...pos(a-.27+i*.018));
        ctx.lineWidth=3*s;ctx.strokeStyle=grad;ctx.shadowColor='#00ffff';ctx.shadowBlur=11;ctx.stroke();
        glow(dx,dy,15*s,'#30ffeece');ctx.translate(dx,dy);
        const before=pos(a-.025);ctx.rotate(Math.atan2(dy-before[1],dx-before[0])+PI/2);
        poly([0,-9*s,3*s,3*s,0,s,-3*s,3*s],'#efffff');ctx.restore();
      }
      
      }
      const punch=t-last;
      if(punch>=0&&punch<=280){
        ctx.save();ctx.translate(e.tx,ey);ctx.scale(s,s);
        const f=clip(punch/280);ctx.globalAlpha=(1-smooth(f))*(reduced?.42:1);
        glow(0,0,64,c+'ce');star(0,0,27*(1-f),'#f3ffff');
        ctx.restore();
      }
    }
    function eye(hit,pulse){
      ctx.save();ctx.translate(0,-hit*10);ctx.scale(1+.07*hit,1-hit*.30);
      glow(0,0,83,'#fd304c6b');
      ctx.beginPath();ctx.moveTo(-69,0);ctx.quadraticCurveTo(0,-68,69,0);ctx.quadraticCurveTo(0,68,-69,0);
      ctx.fillStyle=stops(ctx.createLinearGradient(0,-30,0,30),['#b0274d','#500e2b','#270d2b']);ctx.fill();
      ctx.strokeStyle='#ff5567';ctx.lineWidth=3.6;ctx.stroke();
      glow(0,0,41,'#ff603aff');
      ctx.beginPath();ctx.ellipse(0,0,19,26,0,0,PI*2);ctx.fillStyle='#ff5f65';ctx.fill();
      ctx.beginPath();ctx.moveTo(0,-26);ctx.quadraticCurveTo(12,0,0,26);ctx.quadraticCurveTo(-12,0,0,-26);ctx.fillStyle='#240e27';ctx.fill();
      ctx.beginPath();ctx.moveTo(-68,0);ctx.quadraticCurveTo(0,-62,68,0);ctx.strokeStyle='#ffc2ac';ctx.lineWidth=1.25;ctx.stroke();
      ctx.restore();ctx.save();ctx.globalAlpha=pulse;glow(0,0,67,'#b7ffffee');ctx.restore();
    }
    
    // Only paint the boss itself. Escorts use their own hitboxes and lifetimes.
    const paths=new Map();
    function machine(sector,boss,time) {
        const edge=['','#ff5567','#b89fff','#ffd391','#79ffdd','#ffda86'][sector];
        const metal=stops(ctx.createLinearGradient(-54,-50,46,42),[edge,'#452950','#110d21','#263653']);
        function path(d,fill=metal,color=edge,width=1.6) {
            if (!paths.has(d)) paths.set(d,new Path2D(d));
            const p=paths.get(d);
            if(fill){ctx.fillStyle=fill;ctx.fill(p)}
            if(color){ctx.strokeStyle=color;ctx.lineWidth=width;ctx.stroke(p)}
        }
        const pulse=.5+.5*Math.sin(time*2.4);
        ctx.save();
        const scale=sector===1?2.15:sector===2?1.85:2.08;
        ctx.scale(scale,scale);ctx.shadowBlur=0;ctx.lineJoin='round';
        glow(0,0,86,edge+'3d');
        if (sector===1) {
            eye(0,0);
            star(0,0,5+pulse*4,'#fff4db');
        } else if (sector===2) {
            ctx.save();ctx.rotate(time*.27);
            for(let i=0;i<6;i++){
                ctx.rotate(PI/3);
                path('M-59 -4 Q-55 -67 8 -56 Q-31 -50 -38 -6Z',metal,'#d6bcff');
                path('M-42 -1Q-26 -64 39 -29Q-14 -50 -38 4Z','#ae81f4',null);
                path('M-75 -8L-63 -6L-67 -14Z',edge,null);
            }
            ctx.restore();
            ctx.beginPath();ctx.arc(0,0,29+2*pulse,0,2*PI);ctx.fillStyle='#020513';ctx.fill();
            ctx.strokeStyle='#7f60cf';ctx.lineWidth=1.5;ctx.stroke();
        } else if (sector===3) {
            for(const unit of boss.minions || []) {
                if (unit.currentHp<=0) continue;
                const dx=(unit.x-boss.x)/scale,dy=(unit.y-boss.y)/scale;
                line(0,0,dx,dy,'#ab5429',6);line(0,0,dx,dy,'#ffe09b',2);
            }
            path('M-74 -29L-43 -52H43L74 -29L61 12L35 24L20 51H-20L-35 24L-61 12Z');
            path('M-43 -35L-22 -45H22L43 -35L26 12L0 39L-26 12Z','#190f20','#825347',3);
            ctx.save();
            for(let i=0;i<3;i++){
                path('M-22 -27H22L17 -20H-17Z',i?'#fb762c':'#fff2b0',null);
                ctx.translate(0,12);
            }
            ctx.restore();
            glow(0,-8,20+12*pulse,'#ff7a2c8b');
            path('M-72 -27L-39 -13L-33 10L-58 4ZM72 -27L39 -13L33 10L58 4Z','#92543b');
        } else if (sector===4) {
            path('M0 -52L42 -25L42 25L0 52L-42 25L-42 -25Z');
            path('M0 -40L31 -19L31 19L0 40L-31 19L-31 -19Z','#0c1630');
            path('M-19 -13L0 -4L19 -13L11 9L0 23L-11 9Z','#2cc998');
            star(0,0,6+3*pulse,'white');
        } else {
            const sealed=boss.minions?.some(m=>m?._isTessFragment&&m.currentHp>0);
            glow(0,0,sealed?32:58+pulse*14,'#ffb83a');
            both(()=>{
                ctx.translate(sealed?0:13+3*pulse,0);
                path('M0 -49L43 -23V25L0 50V19L17 9V-7L0 -17Z');
                path('M17 -7L43 -23V25L0 50V19L17 9Z','#a56135');
            });
            star(0,0,sealed?9:21+2*pulse,'#fffdd8');
            if(sealed) path('M0 -64L56 -32V34L0 65L-56 34V-32Z',null,'#ffe290',2.1);
        }
        ctx.restore();
    }
    const instance={operator,attack,machine};brushes.set(ctx,instance);return instance;
}

export function paintOperator(ctx,id,x,y,radius,pose=0,power=0) {
    const who=typeof id==='number'?id:ids.indexOf(id);
    brush(ctx).operator(who>=0&&who<6?who:0,x,y,radius,pose,clip(power));
}

export function signatureTime(e,now) {
    return 1500 * clip((now-e.startMs)/e.duration);
}

export function paintSignature(ctx,e,now,reduced=false) {
    const t=signatureTime(e,now);
    brush(ctx).attack(e,t,reduced);
    return t>=1500;
}

export function signatureLaunch(id) {
    return release[ids.indexOf(id)]/1500;
}

export function signatureImpact(id) {
    return impact[ids.indexOf(id)] ?? 1500;
}

// Six original backdrops, packed as a single 3 x 2 image. Crop inside the gutters.
// Use the procedural environment if a frame arrives before decode or offline loading fails.
let atlas;
const shades = new WeakMap();
export function paintBackdrop(ctx,sector,w,h,now) {
    if (!atlas && typeof Image !== 'undefined') {
        atlas = new Image();
        atlas.src = new URL('../assets/sectors.png', import.meta.url).href;
    }
    if (!atlas?.naturalWidth || !ctx.drawImage) return false;
    const cell = Math.min(5, Math.max(0, sector));
    const span = 498 * w / h;
    const x = (cell % 3)*512 + 256 - span/2 + [-15,38,48,44,0,18][cell];
    ctx.drawImage(atlas, x, 7+512*Math.floor(cell/3), span, 498, 0, 0, w, h);
    let shade=shades.get(ctx);
    if (!shade || shade.h!==h) {
        const gradient=ctx.createLinearGradient(0,0,0,h);
        for (const [y,a] of [[0,.63],[.14,.23],[.34,.38],[.46,.12],[.65,.44],[.92,.89],[1,.97]]) {
            gradient.addColorStop(y,'rgba(3,6,21,'+a+')');
        }
        shade={gradient,h};
        shades.set(ctx,shade);
    }
    ctx.fillStyle=shade.gradient;
    ctx.fillRect(0,0,w,h);
    if (now) {
        ctx.fillStyle=['#ff6f797a','#ffbc9282','#d3ffff96','#ff9a426e','#c8a0ff99','#ffd68691'][cell];
        for (let n=1;n<=19;n++) {
            const y=((n*107+now*(cell===2?.021:-.011)+h*10000)%h);
            const px=(n*389)%w+11*Math.sin(n+now*.00055);
            if (Math.abs(px-w/2)>.21*w) ctx.fillRect(px,y,2+n%3,2+n%3);
        }
    }
    return true;
}

export function paintMachine(ctx,sector,boss,time) {
    brush(ctx).machine(sector,boss,time);
}
