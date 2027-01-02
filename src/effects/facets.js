// Original operator designs. Share the same vector paths between tiny portraits,
// the class picker and the battlefield. Signature poses run on a 1500 ms clock.
import { equippedStyle } from '../ui/mastery.js';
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
    function blade(p,a,b,edge){
      const g=ctx.createLinearGradient(p[0],p[1],p[4],p[5]);
      g.addColorStop(0,a);g.addColorStop(1,b);poly(p,g,edge,1);
    }
    function both(fn){for(const sign of [-1,1]){ctx.save();ctx.scale(sign,1);fn(sign);ctx.restore()}}
    function ellipse(rx,ry,start,end,color,width) {
      ctx.beginPath();
      ctx.ellipse(0,0,rx,ry,0,start,end);
      ctx.strokeStyle=color;
      ctx.lineWidth=width;
      ctx.stroke();
    }

    // Two pyramids with a rotating octagonal waist. Project just the four
    // camera-facing facets, with a fixed light so highlights cross the seams.
    function gem(w,h,phase,dark,bright,rim) {
      const step=PI/4, offset=(phase+step/2)%step-step/2;
      const shade=stops(ctx.createLinearGradient(0,-h,0,h),[rim,bright,dark]);
      for(let j=0;j<4;j++){
        const a=offset+j*step, b=a+step;
        const x1=w*Math.cos(a), y1=h*.12*Math.sin(a)**2;
        const x2=w*Math.cos(b), y2=h*.12*Math.sin(b)**2;
        const lit=clip(Math.sin((a+b)/2-.55));
        poly([0,-h,x1,y1,x2,y2],shade,bright,.5);
        poly([0,h,x1,y1,x2,y2],dark,bright,.5);
        ctx.save();
        ctx.globalAlpha*=lit*lit*.9;
        poly([0,-h,x1,y1,x2,y2],rim);
        ctx.globalAlpha*=.84;
        poly([0,h,x1,y1,x2,y2],bright);
        ctx.restore();
        line(x1,y1,x2,y2,rim,.95);
      }
    }

    function crystal(p) {
      const {z,wind,open,won,lost,kick,low}=p;
      const charge=clip((p.mana??5)/10);
      const tilt=-.30+.15*Math.sin(z*.45)+wind*.3-open*.33;
      const phase=z*2*PI/11.5+.16;
      const r=49+open+won*3+lost*19;
      const element=p.action==='fire'?'#ffab45':p.action==='ice'?'#84edff':'#ead5ff';
      // Draw far and near halves separately. A blade appears behind the
      // prism on the outward pass and in front on its return.
      function orbit(front) {
        const start=front?0:PI;
        ctx.save();
        ctx.rotate(tilt);
        ellipse(r+5,14,start,start+PI,'#d5a4ff',1.35);
        if(!low) {
          ellipse(r+9,16,start,start+PI,'#b58cee8c',.7);
          for(let i=0;i<14;i++){
            const a=start+PI*i/14;
            star(Math.cos(a)*(r+9),Math.sin(a)*16,i%3?.83:1.7,'#f7deff');
          }
        }
        for(let side of [-1,1]){
          const depth=side*Math.sin(phase);
          if((depth>=0)!==front)continue;
          const size=(.92+.11*depth)*(1-.50*depth**8);
          ctx.save();
          ctx.translate(r*side*Math.cos(phase),depth*14+side*3*Math.sin(z*1.46)+lost*18);
          ctx.rotate(.04-.15*side*Math.cos(phase)+.12*Math.sin(z)+side*(wind*.86-open*.52+lost));
          ctx.scale(size,size);
          if(!low)glow(0,0,14,'#b852ff8f');
          blade([0,-23,7,1,0,23,-7,1],'#ffedff','#762ad8','#d9b9ff');
          poly([-7,1,0,-23,0,-2],'#fff5ff');
          poly([7,1,0,-2,0,23],kick>.3?element:'#a062eb');
          star(0,-24,2.8,'#fff8ff');
          ctx.restore();
        }
        ctx.restore();
      }
      orbit(false);
      ctx.save();
      ctx.translate(0,Math.sin(z*1.14)*3-won*3+lost*15);
      ctx.rotate(lost*.32);
      gem(20+wind*3,43,z*.42+.26+wind*.85,'#4e208a','#ba76ff','#fff7ff');
      glow(0,4,10+charge*9+wind*20+kick*22,kick>0?element+'cb':'#f6cfffaa');
      star(0,4,4+charge*5+wind*7,'#fffaff');
      star(0,-50,6+Math.cos(z*1.49)*1.8+wind*4,'#fff5ff');
      star(0,49,3,'#ecd6ff');
      ctx.restore();
      orbit(true);
      if(kick>0){
        ctx.save();
        ctx.globalAlpha*=kick;
        if(p.action==='ice') {
          for(let i=0;i<6;i++){
            ctx.rotate(PI/3);
            line(0,-44,0,-56,element,2);
            line(-4,-53,0,-49,element,1.4);
            line(4,-53,0,-49,element,1.4);
          }
        }else if(p.action==='fire'){
          for(let i=0;i<7;i++){
            const x=(i-3)*9, y=-20-28*((p.progress+i/7)%1);
            poly([x-3,y,x+2,y-12,x+3,y,x,y+4],element);
          }
        }else{
          for(let i=0;i<3;i++){
            ctx.rotate(2*PI/3);
            poly([-1,-21,10,-40,1,-37,8,-55,-10,-32,0,-34],element);
          }
        }
        ctx.restore();
      }
    }

    function tactician(p) {
      const {z,wind,open,energy,won,lost,kick}=p;
      ctx.save();
      ctx.translate(0,wind*6+open*5);
      both(side=>{
        ctx.translate(20+lost*12,lost*14);
        ctx.scale(.90,.92);
        ctx.rotate(-.14+.14*Math.cos(z*1.36)+side*.025+.54*wind-.85*open-.48*won+lost*.66-.2*kick);
        blade([0,0,6,-18,35,0,18,3,42,26,16,14,-6,4],'#265783','#071930','#beeffd');
        poly([0,0,6,-18,18,1],'#638ba7');
        poly([0,0,18,3,42,26],'#64fef1');
        poly([0,0,42,26,16,14],'#069bb4');
        line(18,2,40,24,'#ecffff',1.4);
        ctx.translate(14,13);
        ctx.rotate(.15*Math.sin(z*1.45-.62)+open*.47);
        poly([0,0,22,17,7,12],'#0cbfce','#b6ffff');
      });
      poly([0,-36,33,0,0,36,-33,0],'#071930','#efffff',1.4);
      both(sign=>{
        poly([0,-35,32,0,14,-4],sign<0?'#85c6de':'#1a536d');
        poly([0,-35,14,-4,0,0],sign<0?'#275f86':'#10395c');
        poly([32,0,0,35,0,0],sign<0?'#0e4560':'#070f2b');
        line(0,23,20,0,'#84faff67',.86);
      });
      line(-33,0,33,0,'#cafff8',1.2);
      const focus=1.8*Math.sin(z*2.2)+13*energy+kick*7;
      glow(0,0,27+focus,'#00fff2cb');
      star(0,0,13+focus,'#84fff7');
      star(0,0,9+.76*focus,'#ffffff');
      for(let i=0;i<3;i++){
        const y=39+i*6+2*Math.sin(z*1.84-i*.86)+lost*i*6;
        const a=10-i*2,lit=i<(p.pips??3)||won;
        poly([-a,y,0,y+3,a,y,0,y+6],lit?'#73ffff':'#245072');
      }
      ctx.restore();
    }

    function shield(p,lock) {
      const {z,plates,won,lost,kick}=p;
      const acquired=p.time&&p.platesAt?smooth(((p.now??p.time)-p.platesAt)/270):1;
      const baseLock=plates===3?(.77+.08*Math.sin(z))*acquired:0;
      const gap=(1-baseLock)*(1-lock)*(1-won)+.32*kick+lost*1.5;
      poly([-39,-28,39,-28,43,1,0,43,-43,1],'#0a1226','#898398');
      both(side=>{
        ctx.translate(gap*(8+3*Math.sin(z*.99)),gap*2.5*Math.sin(z*1.22+.34*side)+lost*7);
        ctx.rotate(-.08*gap-lost*.28);
        blade([6,-5,43,-24,45,4,21,30,21,4],'#fff0c9','#505370','#ffedc4');
        poly([21,4,43,-24,44,3,21,28],'#756f83');
        poly([6,-5,43,-24,21,4],'#fff9de');
        poly([43,-24,49,-17,49,4,45,5],'#ba9c79','#ebdbb5');
        const charged=plates>=(side===-1?1:2)||won;
        poly([24,6,40,-14,40,-6,24,12],charged?'#86faff':'#152b4a');
        line(21,4,21,28,'#fff7dc',1.35);
        if(kick>0) {
          ctx.globalAlpha*=kick;
          for(let i=0;i<4;i++)star(36+i*4,-13+i*i*3,3,'#b4ffff');
        }
      });
      ctx.save();
      ctx.translate(0,gap*(-6+Math.sin(z*1.17)*2));
      blade([-38,-22,-30,-35,30,-35,38,-22,15,-22,8,-15,-8,-15,-15,-22],'#fff7d3','#947766','#fff7dc');
      poly([-22,-28,0,-35,22,-28,0,-25],'#fff8dd');
      star(0,-28,4,'#ffd581');
      ctx.restore();
      glow(0,-11,22+12*lock+7*Math.sin(z*1.66),'#10c9ffe6');
      poly([-16,-12,16,-12,13,-9,-13,-9],'#cbffff');
      ctx.save();
      ctx.translate(0,gap*(5+3*Math.cos(z*1.36))+lost*12);
      blade([-16,0,0,6,16,0,16,22,0,41,-16,22],'#fff2ce','#665b66','#ffecc9');
      poly([16,0,16,22,0,41,0,6],'#66677d');
      poly([-8,11,0,15,8,11,0,31],plates===3||won?'#98ffff':'#273a51');
      ctx.restore();
    }

    // Also used by the Bloodstalker signature projectile. Its spread must
    // follow the attack trajectory rather than the operator's breathing.
    function fangs(spread,offset=0,fall=0){
      both(side=>{
        ctx.translate(spread*11+fall*10,offset*side+fall*20);
        ctx.rotate(-spread*.28+fall*.45);
        blade([0,-42,30,-29,50,0,21,44,34,-1,12,-14,0,-5],'#763956','#11061d','#ec99a1');
        poly([0,-41,30,-29,12,-15,0,-6],'#151124');
        poly([21,44,42,-1,19,-20,34,-1],'#ff2a56');
        poly([22,42,34,0,27,10],'#ff6776');
      });
    }
    function blood(p) {
      const {z,wind,won,lost,kick}=p;
      const charge=clip((p.pool||0)/10);
      const tier=p.action==='tribute-grand'?3:p.action==='tribute-major'?2:1;
      const beat=Math.pow(Math.max(0, Math.sin(z*3.45)),5)*(.4+.6*charge)+.23;
      const spread=.32+.23*Math.sin(z*1.27)+.14*charge+.65*wind+.29*won+.17*tier*kick;
      fangs(spread,Math.sin(z*1.32)*2.4,lost);
      ctx.save();
      ctx.translate(0,8+lost*21);
      glow(0,0,21+16*beat+16*wind,'#ff24409a');
      gem(8+2*beat,16+2*beat,.5*z,'#970827','#ee1152','#ffe0c8');
      star(0,0,7*beat,'#fff6e4');
      if(!p.low&&p.time>0) {
        for(let i=0;i<3;i++){
          const f=(z*.29+i/3)%1;
          const x=Math.sin(f*7+i*2)*5, y=44-f*31;
          star(x,y,(1.5+charge)*Math.sin(PI*f),'#ff5167');
        }
      }
      if(kick>0){
        ctx.globalAlpha*=kick;
        for(let i=0;i<tier;i++){
          const x=(i-(tier-1)/2)*14;
          const y=12-54*p.progress;
          poly([x-5,y,x,y-11,x+5,y,x,y+6],'#ff385c','#ffbbaa');
        }
      }
      ctx.restore();
    }
    function furnace(p,heat) {
      const {z,energy,recoil,won,lost,kick}=p;
      const power=Math.max(energy,heat,kick);
      const hot=heat>=.8;
      both(()=>{
        ctx.translate(1+2*Math.sin(z*1.52)+4*power+won*3+lost*14,2*power+lost*15);
        ctx.scale(.96,1);
        ctx.rotate(-.045*Math.cos(z*1.23)+lost*.6);
        blade([10,-20,36,-26,57,-14,44,19,23,27,8,10],'#b07b63','#161223','#ffc283');
        poly([26,-14,49,-9,38,15,21,18],'#110d1c','#732120');
        for(let j=0;j<3;j++){
          const y=-12+j*9+Math.sin(z*1.97-j*.73)*1.5;
          poly([27,y,47-j*3,y+4-j,45-j*3,y+7-j,26,y+4],hot?'#ffce57':'#ff7311');
          line(27,y,46-j*3,y+4-j,'#fff0a7',1);
          if(!p.low&&(hot||kick>0)) {
            const u=(z*1.1+j/3)%1;
            star(49+3*u,9+14*u,3*power*Math.sin(PI*u),'#ffca7e');
          }
        }
        line(39,-23,55,-13,'#fff1ce',1.1);
        if(!p.low)glow(35,0,11+14*power,hot?'#ffb92798':'#ff590c67');
      });
      poly([-16,-35,16,-35,35,0,17,34,-17,34,-35,0],'#171322','#ffcf93',1.5);
      for(let j=0;j<12;j++){
        ctx.save();
        ctx.rotate(PI*j/6+z*.46+power*.41+recoil*.43+won*.75);
        ctx.translate(0,-lost*20);
        blade([-3,-29,10,-26,4,-16,-4,-16],'#57404a',hot?'#ffbf42':'#fe7626','#171326');
        line(-3,-26,5,-24,'#f5b981',.87);
        ctx.restore();
      }
      glow(0,0,27+17*power,hot?'#ff7711ee':'#ff590ab0');
      ctx.fillStyle=hot?'#ffed93':'#ffb736';
      ctx.beginPath();ctx.arc(0,0,9+power*4,0,PI*2);ctx.fill();
      star(0,0,10+power*5+1.4*Math.sin(z*2.47),'#fffae1');
      glow(0,0,10+power*9,'#fff9bfd5');
    }

    function links(points,z,gold,kick) {
      const color=gold?'#ffdc90':'#83ffbd';
      for(let i=0;i<points.length;i++){
        const {x,y}=points[i];
        const u=(z*.28+.27*i)%1;
        // Trail curls under each ally so it never crosses their health bar.
        const bend=Math.min(62,Math.abs(x)*.27);
        ctx.beginPath();
        ctx.moveTo(0,0);
        ctx.quadraticCurveTo(x*.5,y*.5+bend,x,y);
        ctx.strokeStyle=color+'64';
        ctx.lineWidth=1.8;
        ctx.stroke();
        if(z>0){
          const px=x*u, py=y*u+2*bend*u*(1-u);
          star(px,py,(5+3*kick)*Math.sin(PI*u),color);
        }
      }
    }
    function petals(p,seed) {
      const {z,wind,open,blooms,won,lost,kick}=p;
      const gold=p.style?.trim&&!p.combat||won||p.apex||p.action==='apex'&&kick>0;
      const spread=.26*wind+.55*open+won*.28+lost*.65+kick*.16;
      const crown=gold?'#fff3ac':'#a9ffd9';
      both(side=>{
        for(let i=2;i>=0;i--){
          const hinge=.34+i*.35+Math.sin(z*1.12-i*.74+side*.19)*(.11+.02*i);
          ctx.save();
          ctx.translate(lost*12,32+lost*13-16*open);
          ctx.rotate(hinge+spread*(.59+i*.12)+.05*(blooms||0));
          const h=69-7*i,w=10+i;
          blade([0,0,-w,-33,0,-h,w,-38],gold?'#b17526':'#095642',crown,crown);
          poly([0,0,0,-h,w,-38],gold?'#886039':i===1?'#154553':'#097264');
          line(0,0,0,-h,crown,.8);
          if(i>0&&(blooms>=i*2-(side<0?1:0)||gold))star(0,-h,4.7,'#ffffcf');
          ctx.restore();
        }
      });
      ctx.save();
      ctx.translate(0,-25+4*Math.sin(z*1.24)-wind*7+lost*15);
      ctx.globalAlpha*=clip(seed);
      glow(0,0,28+kick*12,gold?'#ffd884b3':'#66ffc8ae');
      gem(8,14,z*.49,gold?'#a56414':'#067255',gold?'#ffdf7d':'#53e6a7','#ffffbf');
      star(0,0,6,'#fffdee');
      if(!p.low)for(let i=0;i<3;i++){
        const a=z*.87+i*2*PI/3;
        star(19*Math.cos(a),8*Math.sin(a),2.6+1.3*Math.sin(a),'#fffcca');
      }
      ctx.restore();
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
    
    // The idle clock is independent of signature time. Poses only sample the
    // inputs supplied by the caller, including the frozen pose at time zero.
    // Each trail is a tapered ribbon projected across the back of the
    // operator. It folds independently of the attack and ally link paths.
    function masteryTrail(who,p) {
      const {z,low,combat}=p;
      const c=['#1cfff1','#ffb84c','#be66ff','#ff2855','#ff831a','#4efca8'][who];
      ctx.save();
      ctx.translate(0,combat?29:14);
      ctx.scale(combat?.72:1,combat?.4:1);
      const edge=stops(ctx.createLinearGradient(0,0,0,65),[c+'00',c,'#ffffed',c,c+'00']);
      const fill=stops(ctx.createLinearGradient(0,0,0,65),[c+'00',c+'55',c+'af',c+'05']);
      for(let j=0;j<(low||combat?1:2);j++){
        const phase=z*(1.3+.08*who)+j*.45, u=4*Math.sin(phase);
        const right=82+12*Math.cos(phase),left=68+12*Math.sin(phase);
        ctx.globalAlpha*=j?.44:.83;
        ctx.beginPath();ctx.moveTo(8,0);
        ctx.bezierCurveTo(right,-2+u,right,19,1,31+u);
        ctx.bezierCurveTo(-left,42+u,-left,50,24,65);
        ctx.bezierCurveTo(-left-21,57,-left-13,39+u,0,30+u);
        ctx.bezierCurveTo(right-18,16,right-13,5+u,8,0);
        ctx.fillStyle=fill;ctx.fill();ctx.strokeStyle=edge;ctx.lineWidth=j?.6:1;ctx.stroke();
      }
      if(!low&&!combat)for(let j=0;j<12;j++) {
        const u=(z*(.24+.02*(j%3))+j/12)%1;
        const x=55*Math.sin(j*3.9+z*.3), y=58-u*52;
        const r=(j%2+1.3)*Math.sin(PI*u);
        if(who===5)poly([x,y,x+2*r,y-3*r,x+2*r,y-r,x,y+r],c);
        else if(who===4)line(x,y,x+1,y-4*r,'#ffe78b',r*.76);
        else star(x,y,r,c);
      }
      ctx.restore();
    }

    function masteryTrim(who,p) {
      const {z,combat,wind}=p, gold='#ffda7e',light='#fff8d6';
      const rise=Math.sin(z*1.73)*3;
      if(who===0){
        ctx.save();ctx.translate(0,-43+rise);
        ellipse(28,6,0,2*PI,'#ff8b2d60',5);
        ellipse(28,6,0,2*PI,gold,1.6);
        star(28*Math.cos(z),6*Math.sin(z),3,light);
        ctx.restore();
        both(()=>{
          ctx.rotate(.055*rise-.12*wind);
          blade([27,-8,50,-14,78,-1,42,6],'#00829c','#6effff',light);
          poly([38,-8,77,-1,52,-4],'#f8faff');
          line(39,2,72,-2,gold,1.1);
        });
      }else if(who===1){
        both(()=>{
          ctx.translate(2+rise,0);
          blade([31,-37,60,-19,57,5,41,23,51,0,53,-13],'#ffec9c','#bd571b',light);
          blade([40,29,26,40,15,44,18,36],'#983411','#ffdc72',light);
          line(56,-11,53,1,'#fffbd6',1.3);
        });
        ellipse(65,47,z*.57,z*.57+PI*.76,'#a2faff',1.3);
        ellipse(65,47,z*.57+PI,z*.57+1.76*PI,gold,1.3);
      }else if(who===2){
        ctx.save();ctx.rotate(.4*Math.cos(z*.66));
        ellipse(71,19,0,2*PI,'#dbaaff',1);
        both(()=>{
          ctx.translate(65*Math.cos(z*.6),19*Math.sin(z*.6));
          ctx.rotate(.32*Math.cos(z));
          gem(6,14,z*.38,'#691399','#e69bff','#ffecff');
        });ctx.restore();
      }else if(who===3){
        both(()=>{
          ctx.translate(1+rise,0);
          ctx.rotate(-.25*wind);
          blade([10,-43,40,-33,62,-4,28,49,47,-3,30,-26],'#6b112d','#ff1b44','#ffb6c4');
          poly([61,-4,28,49,49,4],'#ff325d');
          line(37,-27,57,-4,'#fff4e4',1);
        });
      }else if(who===4){
        both(()=>{
          ctx.translate(3+rise,0);
          blade([26,-24,52,-30,64,-11,48,23,24,26],'#ff9639','#4a1516',gold);
          for(let i=0;i<3;i++){
            const y=9*i-13+Math.sin(z*2+i);
            line(45,y,60-i*4,y+4,i===1?'#ffec9b':'#ff9c09',3);
          }
        });
      }else{
        both(()=>{
          for(let i=0;i<2;i++){
            ctx.save();
            ctx.translate(51+i*4+rise,-38+44*i+4*Math.sin(z*1.24+i));
            ctx.rotate(.8+i*.6+.23*Math.sin(z));
            blade([0,13,-5,0,0,-14,5,0],'#007f56','#6bffc2',light);
            line(0,-10,0,11,'#fffdda',.9);
            ctx.restore();
          }
        });
      }
    }

    function masteryFront(who,p) {
      const {z,style,combat}=p;
      const gold='#ffda7e',light='#fffbd0';
      ctx.save();
      if(style.trim){
        if(combat) {
          both(()=>blade([37,29,45,26,32,38,26,39],ink[who],gold,light));
        }else if(who===1) {
          const offset=Math.sin(z*1.5)*6;
          both(()=>poly([9,-1+offset,37,-21+offset,29,-8+offset,16,1+offset],'#aafaff80'));
        }else if(who===3) {
          ctx.save();ctx.translate(0,8);
          gem(11,20+Math.sin(z*3)*1.3,.45*z,'#9b0433','#ff234a','#ffe8c1');
          star(0,0,5+Math.sin(z*3)*3,'#ffedd7');ctx.restore();
        }else if(who===4) {
          for(let i=0;i<6;i++) {
            ctx.rotate(PI/3);
            const sy=Math.cos(z*1.9+i*.8)*1.4;
            blade([-14,-37+sy,14,-37+sy,11,-33,-11,-33],'#d87f24','#ffcb5e',gold);
          }
        }
      }
      if(style.crest){
        ctx.translate(0,(combat?-44:-59)+2*Math.sin(z*1.4));
        if(combat)ctx.scale(.7,.7);
        if(!p.low)glow(0,0,19,'#ff9e258c');
        gem(5,10,z*.45,'#d38016',gold,light);
        star(0,0,6,light);
        both(()=>{
          line(9,1,18,-5,gold,1.6);
          line(18,-5,15,1,light,1.3);
          star(19,-6,1.8,light);
        });
      }
      ctx.restore();
    }

    function operator(who,x,y,radius,t,power,motion) {
      const first=release[who],last=impact[who],c=ink[who];
      const time=motion?.time||0;
      const progress=motion?.action&&time>0&&Number.isFinite(motion.actionAt)
        ?clip(((motion.now??time)-motion.actionAt)/480):1;
      const kick=smooth(progress/.26)*(1-smooth((progress-.26)/.74));
      const pose={
        ...motion,time,progress,kick,z:time/1000,
        style:motion?.style||equippedStyle(ids[who]),
        won:smooth(motion?.victory||0),lost:smooth(motion?.defeat||0),
        wind:smooth(t/(first-75))*(1-smooth((t-first+65)/155)),
        open:smooth((t-first+85)/150)*(1-smooth((t-first-270)/460)),
        energy:smooth(t/(first-55))*(1-smooth((t-first-110)/240)),
        recoil:smooth((t-first)/110)*(1-smooth((t-first-110)/290))
      };
      const {z,won,lost,wind,energy,recoil}=pose;
      ctx.save();
      ctx.translate(x,y);
      ctx.shadowBlur=0;
      ctx.lineJoin='round';
      if(who===5&&motion?.allyLinks?.length&&!lost){
        links(motion.allyLinks,z,motion.apex||motion.action==='apex'&&kick>0,kick);
      }
      const scale=radius/62;
      ctx.scale(scale,scale);
      // Projected ground light remains still during recoil and during the
      // final lift, avoiding motion of the entire silhouette.
      if(time>0&&!pose.low&&!lost) {
        ctx.save();
        ctx.translate(0,50);
        ellipse(43+4*Math.sin(z*1.31),6,0,PI*2,c+'60',.9);
        ellipse(55,9,0,PI*2,c+'37',.75);
        ctx.restore();
      }
      ctx.save();
      ctx.translate(0,(who===4?10*recoil-4*wind:4*recoil)-won*4);
      if(lost)ctx.globalAlpha*=1-lost;
      if(pose.style.trail) masteryTrail(who,pose);
      if(pose.style.trim&&!pose.combat) masteryTrim(who,pose);
      if(who===0)tactician(pose);
      if(who===1)shield(pose,smooth(t/525)*(1-smooth((t-last)/395)));
      if(who===2)crystal(pose);
      if(who===3)blood(pose);
      if(who===4)furnace(pose,motion?.heat==null?power:clip(motion.heat/100));
      if(who===5)petals(pose,1-smooth((t-first)/80)+smooth((t-last)/365));
      if(pose.style.trim||pose.style.crest) masteryFront(who,pose);
      ctx.restore();
      if(energy>0||kick>0||won||lost) {
        const scatter=lost>0;
        ctx.globalAlpha*=scatter?Math.sin(lost*PI):Math.max(energy*.9,kick*.75,won*.86);
        for(let j=0;j<8;j++){
          const a=(j+.22)*PI/4+wind*.24+won*.49+lost*.61;
          const r=scatter?12+lost*(49+j):57-wind*16+3*Math.sin(j);
          const dx=Math.cos(a),dy=Math.sin(a);
          if(scatter||won)star(dx*r,dy*r+lost*19,2+j%3,won?'#ffe9b7':c);
          else line(dx*r,dy*r,dx*(r+6),dy*(r+6),c,1.5);
        }
      }
      ctx.restore();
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

export function paintOperator(ctx,id,x,y,radius,pose=0,power=0,motion=null) {
    const who=typeof id==='number'?id:ids.indexOf(id);
    brush(ctx).operator(who>=0&&who<6?who:0,x,y,radius,pose,clip(power),motion);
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
// Work in each 512 px tile's own coordinates. The camera crops the painting
// and its light together, including on the wider sector arrival and map.
const sectorFocus = [241, 294, 304, 300, 256, 274];
const lightInk = ['#ff4359', '#ff9063', '#74eaff', '#ff8723', '#cd89ff', '#ffcb71'];
const atmospheres = new WeakMap();

function sectorPainter(ctx) {
    if (atmospheres.has(ctx)) return atmospheres.get(ctx);
    // One gradient per colour per canvas. The CTM sizes the same brush for
    // a long light shaft, reflected sky or very small passing glint.
    const glows = new Map();
    function light(x, y, width, height, colour, opacity, angle = 0) {
        if (opacity <= .004) return;
        let paint = glows.get(colour);
        if (!paint) {
            paint = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
            paint.addColorStop(0, colour);
            paint.addColorStop(.42, colour + '77');
            paint.addColorStop(1, colour + '00');
            glows.set(colour, paint);
        }
        ctx.save();
        ctx.globalAlpha = clip(opacity);
        ctx.translate(x, y);
        if (angle) ctx.rotate(angle);
        ctx.scale(width, height);
        ctx.fillStyle = paint;
        ctx.fillRect(-1, -1, 2, 2);
        ctx.restore();
    }
    function polygon(points, colour, opacity, stroke = 0, closed = false) {
        ctx.beginPath();
        ctx.moveTo(points[0], points[1]);
        for (let i = 2; i < points.length; i += 2) ctx.lineTo(points[i], points[i + 1]);
        ctx.globalAlpha = opacity;
        if (stroke) {
            if (closed) ctx.closePath();
            ctx.lineWidth = stroke;
            ctx.strokeStyle = colour;
            ctx.stroke();
        } else {
            ctx.closePath();
            ctx.fillStyle = colour;
            ctx.fill();
        }
    }
    // A trail travels through authored waypoints without teleporting at a
    // bend or flashing when the loop restarts.
    function runner(path, clock, colour, strength, size) {
        const last = path.length / 2 - 1;
        const n = (clock % 1) * last;
        const i = Math.floor(n) * 2;
        const f = n - i / 2;
        const x = path[i] + (path[i + 2] - path[i]) * f;
        const y = path[i + 1] + (path[i + 3] - path[i + 1]) * f;
        const a = strength * Math.min(1, n * 2, (last - n) * 2);
        light(x, y, size, size * .34, colour, a, Math.atan2(path[i+3]-path[i+1], path[i+2]-path[i]));
        light(x, y, 1.55, 1.55, '#fff4dc', a);
    }
    const prisonTrack = [163,345, 248,331, 302,321, 391,305];
    function prison(t, low) {
        const sweep = .5 + .5 * Math.sin(t * .61);
        const y = 195 + 88 * sweep;
        polygon([168,179, 377,y-19, 377,y+16], '#ff2e50', .075);
        polygon([168,179, 377,y], '#ff425b', .39, .55);
        light(168,181, 9,28, '#ff233f', .49 + .28*sweep);
        light(376,y, 21,13, '#ff233f', .34);
        if (low) return;
        runner(prisonTrack, t / 8, '#ff382a', .79, 18);
        light(165,337, 6,17, '#ff363c', .4 + .3*Math.sin(t*1.77));
        light(256+Math.sin(t*.27)*43,389, 119,35, '#de4d6a', .19);
    }

    const bridge = [206,231, 246,225, 305,216, 357,208, 396,202];
    function city(t, low, intensity) {
        // Wisps pass across the coral sun, above the distant viaduct.
        const warm = .5+.5*Math.cos(t*.41);
        light(381,70, 82,52, '#ff8555', .13 + .23*warm);
        for (let i=0; i<(low ? 2 : 5); i++) {
            const z = (t / (23 + i*2) + i*.22) % 1;
            const x = 125 + 395*z, y = 71 + 9*i + 5*Math.sin(t*.34 + i);
            const a = Math.sin(PI*z);
            light(x, y, 116, 14, '#451c55', .56*a, .035);
            light(x+9, y-6, 68, 2.8, '#ff9078', .61*a, .035);
        }
        runner(bridge, t/8.4, '#ff9c6a', .94, 14);
        if (low) return;
        runner(bridge, t/8.4+.12, '#ffa376', .45, 9);
        for (let i=0; i<5; i++) {
            light(361+i*12, 116-i*1.5, 1.2, 10, '#ff9d76', .14*(1+Math.sin(t+i)));
        }
        light(280 + 46*Math.sin(t*.22),286, 138,24, '#9a77d6', .2);
        // The Panopticon sweeps both outer columns with searchlights.
        if (intensity) for (const side of [-1,1]) {
            const x = 300+side*113, v = x-side*(28+24*Math.sin(t*.69+side));
            polygon([x,155,v-15,333,v+15,333], '#ff4361', .097*intensity);
            light(x,155, 12,16, '#ff4867', .55*intensity);
            light(v,328, 36,9, '#ff6572', .29*intensity);
        }
    }

    const crack = [273,395, 300,398, 338,405, 290,420, 253,440, 226,465];
    const ridge = [145,198, 173,182, 196,179, 224,165, 243,162, 270,148, 291,112, 369,86, 392,42];
    function cryo(t, low, intensity) {
        // Fold narrow columns of light into the aurora already painted in
        // the sky. Clip to the line of the rock, leaving the ice face solid.
        ctx.save();
        polygon([15,5, 416,5, 369,68, 288,110, 269,147, 183,182, 110,186, 15,115], '#000000', 0);
        ctx.clip();
        const colour = intensity ? '#ab88ff' : '#3afacd';
        const step = low ? 19 : 8;
        for (let x=77; x<356; x+=step) {
            const u = Math.sin(t*.64+x*.049);
            const y = 92 + 32*Math.sin(x*.024-t*.37) + 10*u;
            const power = .21 + .13*Math.sin(x*.17+t*.9) + intensity*.07;
            light(x, y-34, step*1.53, 74+18*u, colour, power, .16);
            if (!low) light(x-6, y, step*1.76, 13, '#7affff', .26+.17*u, .16);
        }
        ctx.restore();
        if (low) return;
        runner(ridge, t/12, '#d9ffff', .91, 14);
        runner(crack, t/9.5, '#4feaff', .9, 21);
        for (let i=0; i<11; i++) {
            const x = 372+28*Math.sin(i*12.27+t*.32);
            light(x, 299+i*5.1, 15+(i%4)*8, 1.15, colour, .17+.12*Math.sin(t*1.6+i));
        }
        if (intensity) {
            // NULL_POINTER's cold front slowly builds from the two shores.
            light(412,202,62,106,'#a896ff',.21*intensity);
            light(177,256,53,142,'#898aff',.2*intensity);
        }
    }

    const metal = [429,166, 389,177, 352,195, 332,239, 321,285];
    const spill = [349,291, 301,296, 263,302, 248,307, 276,312, 302,320, 268,330];
    function foundry(t, low, intensity) {
        const power = .5+.5*Math.sin(t*1.8);
        light(386,253,71,79,'#ff6d0f', .21+.16*power+intensity*.12);
        for (let i=0; i<(low ? 3 : 7); i++) {
            const x = 357+i*9;
            const f = (i*.44+t*(.2+.07*Math.sin(i)))%1;
            const y = 199-i*2+f*(87-i*4);
            light(x,y,2+i%3,21,'#ffdf79', Math.sin(f*PI)*.68, .1);
        }
        runner(spill,t/6.45,'#ffd066',.97,14);
        if (low) return;
        runner(metal,t/7.8,'#ff7e20',.86,19);
        light(279+24*Math.sin(t*.44),313, 88,15,'#ff7244',.2+.21*power);
        // Blast vents open in the upper frame in the Compiler encounter.
        if (intensity) {
            light(325,89,84,41,'#ff5c1c', .35*intensity);
            light(410,64,4,31,'#ffbe6b',(.3+.26*power)*intensity);
            light(195,219,112,24,'#ff5b15',.25*intensity);
        }
    }

    const tiles = [
        [265,84, 297,72, 326,86, 318,114, 291,125, 265,109],
        [293,63, 306,46, 339,35, 363,45, 351,59, 314,71],
        [325,74, 370,60, 409,82, 399,113, 357,127, 323,105],
        [391,31, 425,21, 463,42, 451,73, 416,82, 385,60],
        [401,120,418,90,450,80,480,95,474,122,441,140]
    ];
    const circuit = [139,308, 141,254, 144,202, 145,184, 167,190, 183,197];
    function hive(t, low, intensity) {
        for (let i=0; i<tiles.length; i++) {
            const progress = (1+Math.cos(t*.96-i*.96))*.5;
            const a = progress**4;
            const c = intensity && i%2===0 ? '#5dffcc' : '#c173ff';
            polygon(tiles[i],c,.28*a);
            polygon(tiles[i], c,.72*a,.85,true);
            if (!low) light(tiles[i][0], tiles[i][1], 23,15,c,a*.53);
        }
        runner(circuit,t/7.6,'#d684ff',.97,16);
        if (low) return;
        light(145,303,10,37,'#d982ff',.35+.23*Math.sin(t*.92));
        light(213+33*Math.sin(t*.28),348,113,29,'#a491ff',.19);
        if (intensity) {
            for (let i=0; i<4; i++) {
                const x = 153+i*12, y=122+Math.sin(t*.75+i)*17;
                light(x,y,2.6,1.4,'#a9ffde',.73*intensity);
            }
        }
    }

    const crown = [149,133, 178,101, 227,67, 278,45, 329,31, 367,27, 407,37];
    function source(t, low, intensity, archive) {
        const metal = archive ? '#a6d5ff' : '#ffd073';
        // The suspended key stones orbit the cutout inside the painted arch.
        const x = 280, y = 163;
        const phase = t*.126, opening = 20+7*Math.sin(t*.47);
        const r = 118-opening*intensity;
        ctx.save();
        ctx.translate(x, y);
        ctx.strokeStyle = metal;
        ctx.lineWidth = .65;
        const count = low ? 6 : 12;
        for (let i=0; i<count; i++) {
            ctx.save();
            ctx.rotate(i*2*PI/count + phase);
            const d = r+4*Math.sin(t*.87+i*1.5)*(1-intensity);
            ctx.beginPath();
            ctx.arc(0,0,d,-.17,.17);
            ctx.globalAlpha = .33+intensity*.3;
            ctx.stroke();
            const h = i%3 ? 2 : 5;
            polygon([d-h,0, d,-8, d+h,0, d,8], metal, .65);
            polygon([d-h,0, d,-8, d,8], '#f9ffed', .48);
            if (!low && i%3===0) light(d,0,9,17,metal,.42);
            ctx.restore();
        }
        if (intensity) {
            ctx.rotate(-phase*.73);
            ctx.globalAlpha = .25*intensity;
            for (let j=0; j<6; j++) {
                ctx.beginPath();
                ctx.arc(0,0,r-14,0,.89);
                ctx.stroke();
                ctx.rotate(PI/3);
            }
        }
        ctx.restore();
        light(232,331,128,26,metal,.13+.11*Math.sin(t*.58));
        if (low) return;
        runner(crown,t/12,metal,.92,29);
        if (archive) {
            for (let i=0; i<6; i++) {
                const row = (i/6+t*.055)%1;
                light(245,300-212*row,171,2,'#7eefff',Math.sin(PI*row)*.27);
            }
        }
    }

    const scenes = [prison, city, cryo, foundry, hive, source];
    let phaseStart = 0, target = 0, from = 0, previous = -1;
    function draw(cell, now, {low=false, boss=false, phase=1, hit=0, archive=false} = {}) {
        // Smooth changes in a boss's phase without easing over the moment
        // of contact. A new arena or paused clock must never inherit a flash.
        const next = boss ? Math.min(1,.45+.22*(phase-1)) : 0;
        if (previous !== cell || !boss || !target || now<phaseStart) {
            previous=cell;
            from=target=next;
            phaseStart=now;
        } else if (next!==target) {
            from += (target-from)*smooth((now-phaseStart)/2000);
            target=next;
            phaseStart=now;
        }
        const intensity = from + (target-from)*smooth((now-phaseStart)/2000);
        const t=now*.001;
        ctx.save();
        scenes[cell](t, low, intensity, archive);
        const c = archive ? '#a6d5ff' : lightInk[cell];
        if (hit>0 || intensity>0) {
            const glow = .12*intensity + clip(hit)*.32;
            light(sectorFocus[cell]-136,183,84,148,c,glow);
            light(sectorFocus[cell]+136,183,84,148,c,glow);
        }
        if (!low) {
            const frost = cell===2;
            ctx.fillStyle = c;
            for (let i=0; i<21; i++) {
                const progress = (i*.3327 + i*i*.1593 + t*(.022+.006*(i%4)))%1;
                const y = 33+(frost ? progress : 1-progress)*349;
                const side = i%2 ? -1 : 1;
                const x = sectorFocus[cell] + side*(70 + (i*41)%81)+6*Math.sin(i+t*.94);
                ctx.globalAlpha = (.26 + .34*(i%3)/2)*Math.sin(progress*PI);
                ctx.fillRect(x,y,.65+i%4*.2,cell===3 ? 2.1 : 1);
            }
        }
        ctx.restore();
    }
    atmospheres.set(ctx,draw);
    return draw;
}

export function paintBackdrop(ctx,sector,w,h,now,lightState) {
    if (!atlas && typeof Image !== 'undefined') {
        atlas = new Image();
        atlas.src = new URL('../assets/sectors.png', import.meta.url).href;
    }
    if (!atlas?.naturalWidth || !ctx.drawImage) return false;
    const cell = Math.min(5, Math.max(0, sector));
    const span = Math.min(498, 498*w/h);
    const x = Math.min(505-span, Math.max(7,sectorFocus[cell]-span/2));
    ctx.drawImage(atlas, (cell%3)*512+x, 7+512*Math.floor(cell/3), span,498, 0,0,w,h);
    if (now && ctx.createRadialGradient && ctx.save && ctx.scale && ctx.translate && ctx.restore) {
        ctx.save();
        ctx.scale(w/span,h/498);
        ctx.translate(-x,-7);
        sectorPainter(ctx)(cell,now,lightState);
        ctx.restore();
    }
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
    return true;
}

// The route and arrival are square CSS atlas tiles. Reuse their exact
// framing and animate only the translucent layer over the static image.
const sectorLights = new Map();
export function mountSectorLight(host, sector) {
    if (!host?.isConnected || !(sector>=1 && sector<=5) ||
        typeof CanvasRenderingContext2D==='undefined') return;
    const screen = host.parentElement;
    if (!screen || host.querySelector('.sector-light')) return;
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx?.createRadialGradient) return;
    canvas.className='sector-light';
    canvas.width = canvas.height = 512;
    canvas.setAttribute('aria-hidden','true');
    host.appendChild(canvas);
    sectorLights.set(screen, {canvas, ctx, sector, paint:sectorPainter(ctx), age:0, wait:0, low:false});
}

// Piggyback on the existing visual clock, even on DOM-only screens.
// Maps can be mounted several frames before the animated entrance starts.
export function tickSectorLights(deltaMs, low) {
    for (const [screen, layer] of sectorLights) {
        if (!layer.canvas.isConnected || !screen.contains(layer.canvas)) {
            sectorLights.delete(screen);
            continue;
        }
        if (document.hidden || !screen.classList.contains('active') || screen.classList.contains('hidden')) continue;
        // Rest and its module chooser sit on top of the still-mounted map.
        if (screen.id === 'screen-map' && (mapCoveredBy('screen-rest') || mapCoveredBy('screen-module-pick'))) continue;
        const interval = low ? 80 : 1000/24;
        layer.age += deltaMs;
        layer.wait += deltaMs;
        if (layer.wait < interval) continue;
        layer.wait %= interval;
        layer.low = low;
        layer.ctx.clearRect(0,0,512,512);
        layer.paint(layer.sector, layer.age, layer);
    }
}

function mapCoveredBy(id) {
    const classes = document.getElementById(id)?.classList;
    return classes?.contains('active') && !classes.contains('hidden');
}

export function paintMachine(ctx,sector,boss,time) {
    brush(ctx).machine(sector,boss,time);
}
