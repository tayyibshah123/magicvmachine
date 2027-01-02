import { bindPortrait } from './operator-motion.js';

// Keep the original sunset on the first skyline. Other sectors change the skyline,
// materials and ambient light, leaving the die and battery colours tied to choices.
const palettes = {
    2: { sky: ['#030f22','#07405d','#3e9db9','#9ff9fa','#0a2b45'], glow: '#83ffff', shade: '#144359', moon: '#aefff9' },
    3: { sky: ['#170917','#561627','#c63610','#ffad42','#370b1f'], glow: '#ff8328', shade: '#5c171d', moon: '#ffac32' },
    4: { sky: ['#0f0824','#451d69','#8520bc','#db90ff','#270936'], glow: '#dc7bff', shade: '#3e175a', moon: '#deaeff' },
    5: { sky: ['#16091a','#350826','#a90b38','#ff3455','#330815'], glow: '#ff435c', shade: '#520e26', moon: '#ff4862' },
    6: { sky: ['#0f0b24','#302447','#77536b','#ffdd9e','#1d1031'], glow: '#ffd680', shade: '#50365b', moon: '#ffdf9b' }
};

const T = Math.PI * 2;
const ink = '#06081a';

// Paint each plate once. CSS moves the plates, and the existing portrait clock
// animates the operator. The scene never advances the campaign random stream.
export function paintRestScene(el, kind, sector, choice = 0, classId = 'tactician') {
    if (!el) return;
    el.replaceChildren();
    el.setAttribute('aria-hidden', 'true');
    if (typeof Path2D === 'undefined') return;
    const theme = palettes[sector];
    const width = el.getBoundingClientRect().width || 390;
    const scale = Math.max(1, Math.min(3, Math.ceil(width * (window.devicePixelRatio || 1) / 390)));
    let ctx;
    let seed = 8197;
    const rand = () => (seed = Math.imul(seed, 16807) >>> 0) / 4294967296;
    const R = (a, b) => a + (b - a) * rand();

    function plate(cls = '') {
        const cv = document.createElement('canvas');
        cv.width = 390 * scale;
        cv.height = 420 * scale;
        cv.className = cls;
        ctx = cv.getContext('2d');
        if (!ctx?.createLinearGradient) return false;
        ctx.scale(scale, scale);
        el.append(cv);
        return true;
    }

    const save = () => ctx.save();
    const reset = () => ctx.restore();
    const p = (x, y) => ctx.translate(x, y);
    const rot = a => ctx.rotate(a);
    function gradient(g, cs) {
        cs.forEach((v, i) => g.addColorStop(i / (cs.length - 1), v));
        return g;
    }
    const lin = (y, h, ...c) => gradient(ctx.createLinearGradient(0, y, 0, y+h), c);
    function box(x, y, w, h, c) {
        ctx.fillStyle = c;
        ctx.fillRect(x, y, w, h);
    }
    function poly(c, ...pts) {
        ctx.beginPath();
        for (let i=0; i<pts.length; i+=2) ctx.lineTo(pts[i], pts[i+1]);
        ctx.closePath();
        ctx.fillStyle = c;
        ctx.fill();
    }
    function path(c, data, w = 0) {
        const q = new Path2D(data);
        if (w) {
            ctx.strokeStyle = c;
            ctx.lineWidth = w;
            ctx.stroke(q);
        } else {
            ctx.fillStyle = c;
            ctx.fill(q);
        }
    }
    function line(x, y, u, v, c, w = 1) {
        ctx.strokeStyle = c;
        ctx.lineWidth = w;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(u, v);
        ctx.stroke();
    }
    function oval(x, y, w, h, c, l = 0, a = 0, b = T) {
        ctx.beginPath();
        ctx.ellipse(x, y, w, h, 0, a, b);
        if (l) {
            ctx.lineWidth = l;
            ctx.strokeStyle = c;
            ctx.stroke();
        } else {
            ctx.fillStyle = c;
            ctx.fill();
        }
    }
    function dot(x, y, w, c) { oval(x, y, w, w, c); }
    function glow(x, y, r, c, sy = 1) {
        save();
        p(x, y);
        ctx.scale(1, sy);
        const g = gradient(ctx.createRadialGradient(0,0,0,0,0,r), [c,c.slice(0,7)+'00']);
        box(-r, -r, 2*r, 2*r, g);
        reset();
    }
    function spark(x, y, r, c) {
        glow(x, y, 4*r, c.slice(0,7)+'65');
        poly(c, x-r,y, x-r*.14,y-r*.14, x,y-r*1.55, x+r*.14,y-r*.14,
            x+r,y, x+r*.14,y+r*.14, x,y+r*1.55, x-r*.14,y+r*.14);
    }
    function mirror(fn) {
        for (const k of [1,-1]) {
            save();
            ctx.scale(k, 1);
            fn(k);
            reset();
        }
    }
    function sky(...cs) {
        box(0,0,390,420,lin(0,340,...(theme?.sky || cs)));
        for (let i=0; i<100; i++) {
            const x=R(0,390), y=R(0,230);
            dot(x,y,R(.1,.72),'#deeeff99');
            if (i%19===0) spark(x,y,1.9,'#fbf6ff');
        }
    }

    // Perspective silhouettes seen through the shrine gate or behind the stall.
    function city(base, min, d, col, lit) {
        for (let x=-20; x<390;) {
            const w=R(d,d*2.6), y=R(min,base-10);
            if (sector === 2) {
                poly(col,x,base, x+w*.47,y-13, x+w,y+18, x+w,base);
                poly(lit[1]+'66',x+w*.47,y-13, x+w*.5,base, x+w,y+18);
            } else if (sector === 3) {
                poly(col,x,base, x+w*.28,y+6, x+w*.7,y, x+w+6,base);
                line(x+w*.28,y+6,x+w*.7,y,lit[0],2);
                glow(x+w*.48,y,w,lit[1]+'81',.5);
            } else if (sector === 5) {
                const centre = x+w*.5;
                poly(col,x,base, centre,y-6, x+w,base);
                line(centre,y-4,centre,y+12,lit[1],1.2);
                dot(centre,y-7,1.4,lit[0]);
            } else {
                box(x,y,w,base-y,col);
                box(x+w*.48,y-R(1,8),w*.35,10,col);
                box(x+w*.7,y-18,.8,22,col);
                if (rand()>.52) dot(x+w*.7,y-18,1,lit[0]);
                if (sector === 4) {
                    path(lit[0], 'M'+x+' '+y+'v12l6 6v11', .75);
                    dot(x+6,y+29,1.5,lit[1]);
                } else if (sector === 6) {
                    for (let j=y+3; j<base; j+=6) box(x+2,j,w*.7,.6,lit[0]+'77');
                } else {
                    for (let j=y+5; j<base; j+=R(2.5,5)) {
                        for (let a=x+1; a<x+w-2; a+=4) {
                            if (rand()>.67) box(a,j,rand()>.95?w*.5:1.8,.8,lit[Math.floor(rand()*lit.length)]);
                        }
                    }
                }
                if (rand()>.52) box(x+w-1,y,1,R(7,25),lit[1]);
            }
            x += w+R(-1,3);
        }
    }
    function skyline(base, min, d, col, lights, near = false) {
        const colour = theme ? (near ? theme.sky[0] : theme.shade) : col;
        city(base, min, d, colour, theme ? [theme.moon, theme.glow] : lights);
    }
    function haze(x, y, w, c) {
        for (let i=0;i<29;i++) glow(x+R(-w,w), y+R(-4,4), R(10,40), c, R(.016,.12));
    }
    function pad(y, r, c) {
        oval(195,y+7,r+4,r*.18,'#04081b');
        oval(195,y,r,r*.2,'#193352');
        oval(195,y+1,r,r*.2,c,.98);
        oval(195,y,r*.87,r*.16,ink);
        for (let i=0;i<32;i++) oval(195,y,r*.95,r*.19,i%4===0?'#ecffff':c,1.7,i*T/32,i*T/32+.128);
        oval(195,y,r*.68,r*.13,c,.7);
        glow(195,y,r*.93,c+'88',.21);
    }

    function market() {
        sky('#100b2b','#491a54','#ca4376','#fe9272','#330d27');
        skyline(271,95,9,'#351835',['#ffa367','#f74a89']);
        skyline(271,150,11,'#1a102c',['#ff8698','#d77986'],true);
        glow(187,203,157,theme ? theme.glow+'57' : '#ff69006a');
        for (const s of [0,1]) {
            save();
            if (s) {
                p(390,0);
                ctx.scale(-1,1);
            }
            box(0,90,23,181,'#140e22');
            for (let i=0;i<15;i++) box(4,95+i*6,16,2,theme?.glow || '#e73175');
            box(27,79,12,172,'#150e24');
            box(35,84,2,153,'#82546e');
            box(0,182,50,74,'#160f28');
            box(4,185,47,3,'#ed6b65');
            path('#190b26','M-20 66 Q65 146 175 74',2);
            for (const [x,y,k] of [[49,98,1.12],[87,108,.7],[119,101,.42]]) {
                save();
                p(x,y);
                ctx.scale(k,k);
                line(0,-22,0,21,'#180c29',1.6);
                glow(0,20,32,'#ff6d28a0');
                box(-8,3,16,37,'#31122c');
                oval(0,21,13,16,lin(4,32,'#ff3672','#ffd871','#ff4b55'));
                box(-.6,38,1.2,12,'#ff9e47');
                for (let j=0;j<8;j++) line(-10,11+j*3.1,10,11+j*3.1,'#82372e70',.65);
                poly('#ae2940',0,13,5,21,0,29,-5,21);
                poly('#fff7ba',0,16,3,21,0,26,-3,21);
                reset();
            }
            reset();
        }
        path('#180d2b','M-8 53 L390 53V73 L344 80 L296 76 L278 83 L81 83L65 75 L36 83L0 76Z');
        line(0,71,390,71,theme?.moon || '#ff6e64',2);
        line(97,78,293,78,'#ffec96',1.5);
        for (let i=0;i<32;i++) poly(i%2?'#562740':'#37162f',i*13,55,i*13+13,55,i*13+7,70,i*13-5,70);
        box(0,236,390,70,lin(236,60,'#a24446','#30162a','#0a0918'));
        box(0,243,390,6,'#220e28');
        box(0,249,390,2,'#ffc56b');
        for (let i=0;i<40;i++) box(R(0,390),R(237,242),R(3,30),.8,'#ffba9288');
        for (const [x,y] of [[68,226],[99,231],[117,235],[312,232],[341,236]]) {
            save();
            p(x,y);
            rot(R(-.14,.14));
            box(-16,-19,32,20,'#1b1433');
            box(-16,-18,32,2,'#df8560');
            box(-13,-14,26,11,'#634255');
            box(-6,-12,12,7,'#211638');
            box(-3,-10,6,2,'#ffac57');
            reset();
        }
        // shopkeeper
        glow(195,172,83,'#ffad546b');
        save();
        p(195,187);
                mirror(() => {
            path('#170e24','M0 -10L-36 0L-50 30L-38 50H0Z');
            path('#42203b','M0 24L-29 3L-41 9L-31 20L0 49Z');
            line(-31,13,0,41,'#ee785f',3);
            dot(-49,25,16,'#221832');
            oval(-51,24,16,13,'#f88054',2);
            box(-59,19,15,11,'#55374c');
            for (let i=0;i<3;i++){
                let x=-45-i*8;
                oval(x,46,5,8,'#1f1230');
                oval(x,44,3.6,6,'#ffa251');
                box(x-2,46,4,1,'#8d4140');
            }
        });
        reset();
        if (!plate('nod')) return;
        save();
        p(195,155);
                mirror(() => {
            path('#120c22','M0 -45L-30 -40L-48 -48L-48 -14L-58 1L-47 32L-16 44H0Z');
            path('#f99c54','M0 -38L-31 -34L-44 -41L-41 -9L-53 2L-42 27L-16 39H0Z');
            path('#ffc873','M0 -36L-32 -33L-42 -39L-37 -8L0 -19Z');
            path('#76263c','M-33 -29L-40 -35L-38 -21Z');
            path('#bd5245','M0 32L-39 21L-46 4L-43 22L-16 37H0Z');
            dot(-49,6,10,'#391c38');
            dot(-49,6,7,'#e98749');
            dot(-49,6,4,'#592747');
        });
        ctx.beginPath();
        roundRect(-43,-20,86,48,21);
        ctx.fillStyle='#401a31';
        ctx.fill();
        ctx.beginPath();
        roundRect(-39,-16,78,40,18);
        ctx.fillStyle='#100e25';
        ctx.fill();
                mirror(() => {
            path('#76ffed','M-26 7Q-19 -8 -12 7',3.7);
            glow(-19,3,16,'#36ffe15b');
            for (let j=0;j<3;j++) line(-29+j*4,14,-27+j*4,10,'#ed647e',1.6);
        });
        path('#fff0a1','M-6 10 Q-4 15 0 10 Q4 15 6 10',1.65);
        poly('#98442c',0,-43,7,-35,0,-26,-7,-35);
        poly('#fff8b6',0,-40,4,-35,0,-29,-4,-35);
        reset();
    }

    function cells() {
        sky('#030d1c','#052436','#164657','#052035','#06091b');
        glow(195,177,164,theme ? theme.glow+'4a' : '#02e6eb4a');
        for (let i=0;i<15;i++) {
            let x=R(0,390);
            box(x,65,1,R(60,170),'#49e9ed12');
        }
        save();
        p(195,181);
                mirror(() => {
            for (let j=0;j<3;j++){
                let u=-111-29*j;
                poly('#040c1b',u,-109,u-20,-84,u-20,76,u,110);
                line(u,-96,u,80,'#236981',1);
                line(u-12,-39,u-12,34,theme?.glow || '#37f9fd',1.8);
                glow(u-12,0,9,theme ? theme.glow+'8e' : '#03c9ed8e',5);
            }
            path(theme?.moon || '#00dfe7','M-160 -121L-147 -74L-117 -59L-113 -19 M-173 104L-164 48L-121 24L-104 24',1.1);
            for (let j=0;j<15;j++) box(-187,-33+4*j,11,1.1,j%3===0?'#cbfdfb':'#218caa');
        });
        for (const [r,w,c] of [[106,1,'#258197'],[99,6,'#051827'],[91,1,'#2dd5e5'],[83,3,'#010d21'],[78,1,'#048099']]) {
            oval(0,0,r,r,c,w);
        }
        for (let i=0;i<112;i++) {
            rot(T/112);
            box(97,0,i%4?4:8,i%4?1.1:1.7,i%4?'#40a7b0':'#87fffd');
        }
        dot(0,0,77,'#03172a');
        for (let y=-60;y<60;y+=10) for (let x=-70;x<71;x+=10) if (Math.hypot(x,y)<71) dot(x,y,.75,'#1295a4');
        for (let i=0;i<8;i++) {
            rot(T/8);
            oval(0,0,86,86,i%2?'#6ffff7':'#167985',3.4,.075,.7);
        }
        reset();
        if (!plate('spin')) return;
        save();
        p(195,181);
        for (let i=0;i<3;i++) {
            rot(T/3);
            oval(0,0,111,111,theme?.moon || '#55fff8',1.5,.1,1.17);
            glow(110.4,11,14,theme ? theme.glow+'ae' : '#2cffecae');
            dot(110.4,11,2,'#efffff');
            poly('#cbffff',90,0,83,-4,83,4);
        }
        reset();
        if (!plate('drift')) return;
        save();
        p(195,178);
                mirror(side => {
            const cash=choice===2||(choice===1&&side>0);
            p(30,0);
            rot(.075);
            glow(0,0,50,cash?'#ffbd0755':'#00fcf955',1.5);
            poly('#041227',-21,-36,-15,-42,15,-42,21,-36,21,40,13,48,-13,48,-21,40);
            ctx.beginPath();
            roundRect(-19,-39,38,83,5);
            ctx.strokeStyle=cash?'#ffde86':'#71fafa';
            ctx.lineWidth=1.2;
            ctx.stroke();
            box(-10,-48,20,7,cash?'#e8b75c':'#37aeb1');
            box(-6,-47,12,3,'#d6ffff');
            for (let j=0;j<7;j++){
                let y=29-j*10;
                poly(cash?lin(y-4,11,'#ffffeb','#ffdc67','#ff961e'):lin(y-4,11,'#eaffff','#44f9eb','#07c4d1'),-14,y+2,14,y-4,14,y+3,-14,y+9);
            }
            box(-16,-33,1.5,67,cash?'#fff7b8':'#a3fffa');
            glow(0,0,29,cash?'#ffba3e6c':'#67fff26c',1.9);
        });
        reset();
    }

    function forge() {
        const c=['#ffb03e','#62dfff','#c185ff'][choice],d=['#ff532b','#1064ff','#8f29ce'][choice];
        sky('#0d0b1e','#281629','#471e26','#190f21','#080918');
        glow(195,186,209,d+'65');
        save();
        p(195,0);
                mirror(() => {
            for (let z=0;z<7;z++){
                let x=-188+z*17,y=R(52,123);
                box(x,y,14,195,'#0f0c1f');
                box(x+9,y,2,192,theme?.shade || '#562631');
                box(x+9,y+25,2,72,(theme?.glow || d)+'bc');
                for (let j=0;j<9;j++) box(x+2,y+11*j,7,3,theme?.shade || '#622832');
            }
            path('#090a18','M-201 47H-154L-105 104L-120 120L-158 95L-168 195L-196 220Z');
            path(theme?.glow || '#7d4143','M-196 49H-152L-111 99L-120 110L-154 76H-196Z');
            path('#1b1620','M-196 52H-153L-113 99L-120 107L-154 74H-196Z');
            for (let j=0;j<3;j++) line(-171+j*8,55,-160+j*8,70,c,3);
            for (const [x,y,r] of [[-120,108,15],[-89,137,9]]){
                dot(x,y,r+3,ink);
                dot(x,y,r,'#743b3c');
                dot(x,y,r-2,'#100f1b');
                dot(x,y,r-5,c);
                dot(x,y,r-7,'#5d2732');
            }
            line(-111,116,-93,134,ink,17);
            line(-111,116,-93,134,theme?.glow || '#be6744',10);
            line(-82,141,-70,149,ink,13);
            line(-80,143,-70,149,c,6);
            glow(-69,149,36,d+'99');
            spark(-69,149,6,'#fff2ad');
            path('#0b0a19','M-210 245L-162 207H-136L-118 222L-162 302H-200Z');
            for (let i=0;i<4;i++) line(-196+i*9,250,-169+i*9,215,c,2);
        });
        reset();
        pad(253,133,c);
        pad(243,100,c);
        glow(195,226,100,d+'66',.4);
        for (let i=0;i<60;i++) {
            let x=R(1,389),y=R(99,235);
            line(x,y,x+R(-3,3),y+R(1,6),c+'90',1);
        }
        if (!plate('drift')) return;
        save();
        p(195,167);
        glow(0,0,107,d+'c2');
        function face(...pts) {
            poly(...pts);
            ctx.strokeStyle=c;
            ctx.lineWidth=2;
            ctx.stroke();
        }
        face(lin(-70,54,c,d,'#361830'),-58,-34,0,-67,58,-34,0,-2);
        face(lin(-36,97,'#562435','#130f22','#391930'),-58,-34,0,-2,0,66,-58,34);
        face(lin(-31,95,'#281427','#0d0a1a','#2c1424'),58,-34,0,-2,0,66,58,34);
        save();
        ctx.transform(1,-.56,1,.56,0,-34);
        for (const j of [-13,0,13]) dot(j,j,4.7,'#fffacf');
        reset();
        save();
        ctx.transform(.88,.5,0,1,-29,15);
        for (const x of [-15,15]) for (const y of [-15,15]) {
            dot(x,y,5,c);
            dot(x,y,3,'#fffee7');
        }
        dot(0,0,5,c);
        dot(0,0,3,'#ffffdb');
        reset();
        save();
        ctx.transform(.88,-.52,0,1,29,15);
        if (choice===0) path(c,'M-18 19L-7 4L-14 -2L-10 -6L-5 -3L12 -22L19 -23L19 -15L2 2L7 7L3 11L-2 7L-15 22Z');
        if (choice===1) path(c,'M-20 -15L0 -21L20 -15L18 4L0 23L-18 4Z M-14 -11V1L0 15L14 1V-11L0 -15Z');
        if (choice===2) {
            poly(c,0,-22,16,-1,0,22,-16,-1);
            poly(ink,0,-10,7,0,0,10,-7,0);
        }
        reset();
        spark(0,-2,8,'#fffaf2');
        spark(56,-34,4,'#fff6cc');
        reset();
    }

    function shrine() {
        sky('#110d30','#382051','#7e3960','#b6595b','#0b0e20');
        glow(203,160,154,theme ? theme.glow+'8e' : '#ff8dbb8e');
        dot(195,155,83,lin(68,155,'#fff8dd',theme?.moon || '#ffd49a',theme?.glow || '#ff8193'));
        oval(195,155,89,89,'#ffd6bf66',.85);
        oval(195,155,94,94,'#ffcbb477',.5);
        glow(195,125,96,'#fff5cb8c');
        haze(126,152,50,'#fff3bf88');
        haze(265,172,63,'#ffeab477');
        skyline(248,174,5,'#7e385d',['#f09579','#ffc996']);
        skyline(248,196,8,'#442050',['#ffa78e','#eb687f'],true);
        for (let j=0;j<3;j++) {
            let x=134+j*13,y=[121,111,117][j];
            save();
            p(x,y);
            path('#422039','M-5 -2Q-1 -2 0 1Q2 -3 6 -3',1);
            reset();
        }
        box(0,243,390,157,lin(243,140,theme?.glow || '#cf7682',theme?.shade || '#643665','#0d0e22','#080b19'));
        for (let i=0;i<270;i++) {
            const y=R(243,366),x=R(0,390);
            box(x,y,R(2,29),R(.4,1.4),Math.abs(x-180)<(y-180)*.59?'#ffd6aa80':'#25184366');
        }
        save();
        p(195,0);
                mirror(() => {
            path('#18102e','M-199 52L-182 44Q-160 74 -165 122L-136 111L-106 63L-78 51L-101 80L-120 124L-165 147L-146 201L-104 236H-200Z');
            path('#301837','M-230 92Q-157 123 -134 84L-93 59L-150 41L-200 76Z');
            for (let i=0;i<84;i++){
                let x=R(-205,-70),y=117-(x+205)*.29+R(-46,9),s=R(4,20);
                dot(x,y,s,['#2c1837','#241430','#592043','#511a42'][i%4]);
                for (let j=0;j<4;j++) oval(x+R(-s,s),y+s+R(-2,4),R(1,4),R(1,2),j===1 ? theme?.moon || '#ff88a7' : theme?.glow || '#ae3468');
            }
            for (let i=0;i<96;i++){
                let x=R(-198,-76),y=R(224,249);
                oval(x,y,R(4,13),R(1,6),'#170e29');
            }
            path('#1c112e','M-99 256L-71 239H0V256Z');
            box(-66,145,10,104,'#270f25');
            box(-58,146,3,95,'#bc3940');
            box(-67,134,13,11,'#32122c');
            path('#2a1125','M-92 126L-81 140Q-57 151 0 151V140Q-66 141 -92 126Z');
            path('#fb8154','M-89 132 Q-63 145 0 145',2);
            box(-80,159,80,6,'#492033');
            box(-79,159,79,1.7,'#ff7351');
            line(-74,165,-74,186,'#2a1125',1.4);
            box(-81,180,14,20,'#361122');
            box(-79,183,10,14,'#ffc75a');
            glow(-74,190,27,'#ff933aab');
            for (let i=0;i<5;i++){
                let x=-107-i*18,y=R(232,241);
                box(x,y-14,7,15,'#201229');
                box(x,y-12,7,7,'#ffd579');
                glow(x+3,y-10,14,'#ff594aaa');
            }
            path('#0c0e1d','M-207 245L-150 283L-124 291L-67 348H-203Z');
        });
        reset();
        for (let i=0;i<10;i++) {
            let w=50+i*8,y=246+Math.pow(i,1.65)*2;
            box(195-w,y,2*w,3+i*.62,'#110e21');
            box(195-w,y,2*w,1.4,theme?.glow || '#ed857a');
        }
        // Reuse the combat class artwork, sized to the opening under the gate.
        const portrait = document.createElement('canvas');
        portrait.width = portrait.height = 106 * scale;
        portrait.className = 'drift';
        Object.assign(portrait.style, { width:'27.1795%', height:'25.2381%', left:'36.41025%', top:'37.38095%' });
        el.append(portrait);
        bindPortrait(portrait, classId, 30 * scale);
    }


    function roundRect(x, y, w, h, r) {
        if (ctx.roundRect) ctx.roundRect(x, y, w, h, r);
        else ctx.rect(x, y, w, h);
    }

    if (!plate()) return;
    switch (kind) {
        case 'market': market(); break;
        case 'split': cells(); break;
        case 'forge': forge(); break;
        case 'shrine': shrine(); break;
        default: return;
    }

    const motes = document.createElement('div');
    motes.className = 'motes';
    for (let i = 0; i < 19; i++) {
        const mote = document.createElement('i');
        mote.style.left = R(1,99) + '%';
        mote.style.top = R(26,68) + '%';
        mote.style.animationDelay = -R(0,8) + 's';
        mote.style.animationDuration = R(3,8) + 's';
        mote.style.setProperty('--d', R(-28,32) + 'px');
        if (theme) {
            mote.style.background = theme.glow;
            mote.style.boxShadow = '0 0 7px 1px ' + theme.glow;
        }
        motes.append(mote);
    }
    el.append(motes);
}
