// Vector artwork from the approved escape storyboard. Cache each moving part
// once, then composite in the combat render loop at the real contact frame.
const definitions = `<defs>
  <linearGradient id="ce-night" x2="0" y2="1"><stop stop-color="#0b0e28"/><stop offset=".37" stop-color="#382467"/><stop offset=".68" stop-color="#ae4167"/><stop offset=".8" stop-color="#ff9479"/><stop offset="1" stop-color="#314375"/></linearGradient>
  <linearGradient id="ce-steel" x2=".4" y2="1"><stop stop-color="#202842"/><stop offset=".55" stop-color="#0d1126"/><stop offset="1" stop-color="#070819"/></linearGradient>
  <linearGradient id="ce-shadow" x2="0" y2="1"><stop stop-color="#060713" stop-opacity=".86"/><stop offset=".22" stop-color="#09081b" stop-opacity="0"/><stop offset=".65" stop-color="#08091a" stop-opacity="0"/><stop offset=".86" stop-color="#060818" stop-opacity=".85"/><stop offset="1" stop-color="#050713"/></linearGradient>
  <linearGradient id="ce-floor" x2="0" y2="1"><stop stop-color="#1c1735"/><stop offset=".54" stop-color="#080f21"/><stop offset="1" stop-color="#030616"/></linearGradient>
  <linearGradient id="ce-shackle" x2="1" y2=".32"><stop stop-color="#fd697c"/><stop offset=".25" stop-color="#ffdec8"/><stop offset=".58" stop-color="#ff5165"/><stop offset=".8" stop-color="#bc1446"/><stop offset="1" stop-color="#ff8d86"/></linearGradient>
  <linearGradient id="ce-metal" x2=".14" y2="1"><stop stop-color="#c14457"/><stop offset=".09" stop-color="#762341"/><stop offset=".72" stop-color="#2a122c"/><stop offset="1" stop-color="#4f233b"/></linearGradient>
  <linearGradient id="ce-ice" x2="1" y2=".9"><stop stop-color="#edffff"/><stop offset=".34" stop-color="#50e7fa"/><stop offset=".63" stop-color="#178db5"/><stop offset="1" stop-color="#111a41"/></linearGradient>
  <radialGradient id="ce-hot"><stop stop-color="#ff604d" stop-opacity=".88"/><stop offset=".4" stop-color="#fc1446" stop-opacity=".35"/><stop offset="1" stop-color="#fb004f" stop-opacity="0"/></radialGradient>
  <radialGradient id="ce-glow"><stop stop-color="#eaffff"/><stop offset=".13" stop-color="#adffff" stop-opacity=".86"/><stop offset=".3" stop-color="#19e8ff" stop-opacity=".5"/><stop offset="1" stop-color="#00cfff" stop-opacity="0"/></radialGradient>
  <radialGradient id="ce-sun"><stop stop-color="#ffefe2"/><stop offset=".38" stop-color="#ffbf83"/><stop offset=".42" stop-color="#ff8b76" stop-opacity=".84"/><stop offset="1" stop-color="#ff4a91" stop-opacity="0"/></radialGradient>
  <linearGradient id="ce-ray" x2="0" y2="1"><stop stop-color="#78ffff"/><stop offset="1" stop-color="#3fffff" stop-opacity="0"/></linearGradient>
  <linearGradient id="ce-redray" x2="0" y2="1"><stop stop-color="#fc284f" stop-opacity="0"/><stop offset="1" stop-color="#ff836d"/></linearGradient>
  <filter id="ce-halo" x="-80%" y="-80%" width="260%" height="260%"><feGaussianBlur stdDeviation="2.2" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
  <pattern id="ce-hatch" width="8" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(30)"><path d="M2 0V7" stroke="#fd5262" stroke-width="3"/></pattern>
  <pattern id="ce-slats" width="9" height="5" patternUnits="userSpaceOnUse"><path d="M0 1H9" stroke="#414360" stroke-width=".75"/></pattern>
  <pattern id="ce-scans" width="4" height="3" patternUnits="userSpaceOnUse"><path d="M0 2H4" stroke="#a392da" stroke-opacity=".045"/></pattern>
  <g id="ce-door">
    <path d="M-5 -8H160V316H-5Z" fill="#050616"/>
    <path d="M0 0H153V68L140 82V236L153 248V312H0Z" fill="url(#ce-steel)" stroke="#535071"/>
    <path d="M16 0V75L36 94V216L19 235V312M22 0V68L42 89V216L25 239V312" fill="none" stroke="#050818" stroke-width="4"/>
    <path d="M21 0V71L41 91V215L24 235V312M58 0V50L80 70H117L130 56V0M51 314V255L79 227H112L139 253V312" fill="none" stroke="#3c4055" stroke-width="1"/>
    <path d="M64 0V47L82 64H113L124 51V0M57 314V258L82 233H109L133 256V312" fill="none" stroke="#07091e" stroke-width="5"/>
    <path d="M84 24H113V54H84ZM77 266H110V298H77Z" fill="url(#ce-slats)"/>
    <path d="M43 105L58 89H102L120 108V204L106 218H56L43 207Z" fill="#100c20" stroke="#37344b"/>
    <path d="M66 107H91V203H66Z" fill="#080916"/><path d="M76 116H81V196H76Z" fill="url(#ce-hatch)" opacity=".55"/>
    <path d="M0 123H50L64 136V182L49 195H0" fill="#14152a" stroke="#514258"/>
    <path d="M3 137H42L52 146V173L42 182H3" fill="#06091a" stroke="#333451"/>
    <path d="M157 0V71L145 84V238L157 250V317" fill="none" stroke="#fa274e" stroke-width="1.5" filter="url(#ce-halo)"/>
    <path d="M26 9V66L38 78M43 232L28 247V291M11 147H40M11 172H40" fill="none" stroke="#ff435c" stroke-width="2" filter="url(#ce-halo)"/>
    <path d="M60 73H76M32 248V262M54 266V283M121 254V274M143 17V44M113 59H96" fill="none" stroke="#b18e9a" stroke-width="1.2"/>
    <g fill="#ff7b84"><circle cx="54" cy="104" r="1.3"/><circle cx="54" cy="203" r="1.3"/><circle cx="134" cy="61" r="1.3"/><circle cx="141" cy="290" r="1.3"/></g>
    <path d="M0 308H152" stroke="#ff3f69" stroke-width="2" filter="url(#ce-halo)"/>
  </g>
  <g id="ce-bar">
    <path d="M45 143H132V175H45L37 168V150Z" fill="#180e23" stroke="#78435c"/>
    <path d="M43 150H129V167H43Z" fill="url(#ce-metal)" stroke="#64243c"/>
    <path d="M43 150H115M43 166H115" stroke="#ff7872" stroke-width="1"/>
    <path d="M51 156H114" stroke="#fd134e" stroke-width="2.4" filter="url(#ce-halo)"/>
    <path d="M61 140L69 134H84L90 140V179L84 185H69L61 179Z" fill="url(#ce-steel)" stroke="#78505f"/><path d="M70 140V179M77 140V179M84 140V179" stroke="#fb435f" stroke-width="1"/>
  </g>
  <g id="ce-drone-arm"><path d="M-14 -6L-37 -13 -51 -4 -40 13 -23 9Z" fill="url(#ce-steel)" stroke="#ff5770" stroke-width="1.4"/><path d="M-41 -6L-36 7M-34 -4L-30 6M-27 -2L-24 5" stroke="#ff566c" stroke-width="2"/><path d="M-43 -11L-28 -23 -6 -18 -10 -14 -29 -17Z" fill="#23162b" stroke="#ff8f7a"/></g>
</defs>`;
const parts = {
    skyline: `<rect width="320" height="568" fill="#050918"/>
<g>
  <rect width="320" height="355" fill="url(#ce-night)"/>
  <circle cx="185" cy="207" r="95" fill="url(#ce-sun)"/>
  <path d="M60 153L259 106M92 164L219 133M135 106L280 85M114 221L261 198" stroke="#ffafa8" stroke-width=".8" opacity=".5"/>
  ${city()}
  <path d="M0 0H92V17L28 57V294L82 313H0ZM320 0H228V17L292 57V294L238 313H320Z" fill="#0e1024"/>
  <path d="M31 238V80L90 33M289 238V80L230 33" stroke="#3c6add" stroke-width="1.5" fill="none"/>
</g>
<rect y="311" width="320" height="257" fill="url(#ce-floor)"/>
<g opacity=".65" stroke="#59416e" stroke-width=".7" fill="none">
  <path d="M0 317H320M0 325H320M0 337H320M0 355H320M0 381H320M0 416H320M0 465H320M0 532H320"/>
  <path d="M13 311L-405 568M55 311L-202 568M92 311L-65 568M125 311L47 568M149 311L121 568M171 311L199 568M195 311L273 568M228 311L385 568M265 311L522 568M307 311L725 568"/>
</g>
<path d="M100 311L-15 510M220 311L335 510" stroke="#ff3f76" opacity=".55" stroke-width="1.4"/>
<ellipse cx="160" cy="319" rx="206" ry="39" fill="url(#ce-hot)" opacity=".35"/>`,
    gate: `<use href="#ce-door"/>`,
    bolt: `<use href="#ce-bar"/>`,
    loop: `    <g fill="none">
      <path d="M132 139V109A28 28 0 0 1 188 109V139" stroke="#230c1f" stroke-width="22"/>
      <path d="M132 139V109A28 28 0 0 1 188 109V139" stroke="#ff2343" stroke-width="17" filter="url(#ce-halo)"/>
      <path d="M132 139V109A28 28 0 0 1 188 109V139" stroke="url(#ce-shackle)" stroke-width="14"/>
      <path d="M127 134V108A33 33 0 0 1 193 108V122" stroke="#fff1c9" stroke-width="1.8"/>
      <path d="M133 135V109A27 27 0 0 1 187 109V139" stroke="#ffb19c" stroke-width="1.3"/>
    </g>`,
    lock: `    <path d="M112 125H208L217 135V202L205 213H115L103 202V135Z" fill="#220c21" stroke="#f02c52" stroke-width="2" filter="url(#ce-halo)"/>
    <path d="M115 124H205L214 133V196L204 206H116L106 196V133Z" fill="url(#ce-metal)" stroke="#ff7d75" stroke-width="2"/>
    <path d="M115 130H205L209 135V193L202 200H118L111 193V135Z" fill="#270f22" stroke="#ff3852"/>
    <path d="M116 134H204V145L119 188Z" fill="#681e37" opacity=".6"/>
    <path d="M118 144V136H131M202 144V136H189M118 185V194H131M202 185V194H189" fill="none" stroke="#ff6873" stroke-width="2.25"/>
    <ellipse cx="160" cy="162" rx="49" ry="48" fill="url(#ce-hot)"/>
    <path d="M154 165A12 12 0 1 1 166 165L171 185H149Z" fill="#ffe6b2" stroke="#ff6958" stroke-width="2.5" filter="url(#ce-halo)"/>
    <path d="M120 125H201" stroke="#fff0c7" stroke-width="2.5"/>`,
    drone: `  <ellipse cx="0" cy="0" rx="76" ry="68" fill="url(#ce-hot)"/>
  <path d="M0 1L-35 124H35Z" fill="url(#ce-redray)" opacity=".13"/>
  <use href="#ce-drone-arm"/><use href="#ce-drone-arm" transform="scale(-1 1)"/>
  <path d="M-17 -19H17L26 0 13 20 0 28 -13 20 -26 0Z" fill="#1a0e25" stroke="#ff8587" stroke-width="1.4"/>
  <path d="M-17 -19H17L10 -10H-10Z" fill="#b93453"/><path d="M-13 20H13L0 28Z" fill="#fb395a"/>
  <circle r="14" fill="#630e37" stroke="#f72567" stroke-width="2"/>
  <circle r="8" fill="#ff3c47" stroke="#ff9a6b" stroke-width="1.4" filter="url(#ce-halo)"/>
  <path d="M-9 0H9M0 -5V5" stroke="#fff3bd" stroke-width="2"/>
  <path d="M-42 13L-40 24 -35 13M42 13L40 24 35 13" fill="#fb507a" filter="url(#ce-halo)"/>`
};

function city() {
    let seed = 115;
    const rand = () => (seed = seed * 16807 % 2147483647) / 2147483647;
    const rect = (x, y, w, h, fill) => `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" fill="${fill}"/>`;
    let shapes = '';
    for (const [row, tint] of ['#56365c', '#27234c', '#0d132d'].entries()) {
        for (let x = -12; x < 335;) {
            const w = 7 + rand()*17;
            const y = 215 + row*32 - rand()*64 - Math.abs(x-160)*.26;
            shapes += rect(x,y,w+1,320-y,tint) + rect(x+3,y-7,w*.44,8,tint);
            if (rand() > .55) shapes += rect(x+4,y-22,1,16,tint);
            for (let line = 0; line < 6; line++) if (rand() > .38) {
                shapes += rect(x+w*.17,y+6+line*7,w*.52,1.2,rand()>.48?'#b95d8f':'#4d8fac');
            }
            x += w;
        }
    }
    return shapes;
}

let art;
const frames = {
    skyline: [0,0,320,568], gate: [0,0,160,320], bolt: [25,125,120,72],
    loop: [100,54,120,95], lock: [88,109,144,118], drone: [-80,-70,160,195]
};
export function prepareEscape() {
    if (art || typeof Image === 'undefined') return;
    art = {};
    for (const [key, markup] of Object.entries(parts)) {
        const box = frames[key], image = new Image();
        const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${box[2]*3}" height="${box[3]*3}" viewBox="${box.join(' ')}">${definitions}${markup}</svg>`;
        image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
        art[key] = image;
    }
}

export function showSkyline(screen) {
    prepareEscape();
    if (art && !screen.style.getPropertyValue('--escape-sky')) {
        screen.style.setProperty('--escape-sky', 'url("' + art.skyline.src + '")');
    }
}

const ease = t => (t = Math.max(0, Math.min(1,t)), t*t*(3-2*t));
const bright = 1.4;
const recoil = 1.4;

export function acceptsEscapeDrop(enemy, x, y) {
    const dx = Math.abs(x - enemy.x), dy = y - enemy.y;
    return enemy.shape === 'lock' ? dx <= 208 && dy >= -320 && dy <= 187
        : dx <= 183 && Math.abs(dy) <= 112;
}

// No timer can skip the end of an opening or flight on a stalled frame.
// The only signal back to combat is that its settled result has been shown.
export function waitForEscape(game, current) {
    const scene = game._escapeScene;
    if (!scene || !game._boundLoop || scene.finished) return Promise.resolve();
    return new Promise(resolve => {
        const done = () => {
            if (!current() || game._escapeScene !== scene || scene.finished) return resolve();
            requestAnimationFrame(done);
        };
        requestAnimationFrame(done);
    });
}

export function drawEscape(game, width, height, onOpen) {
    const ctx = game.ctx, enemy = game.enemy, scene = game._escapeScene;
    const reduced = game._isReducedMotion();
    const now = game._sceneMs || 0;
    const door = enemy.shape === 'lock';
    const dead = game._visibleVitals(enemy).currentHp <= 0;
    if (dead && scene.contact == null) {
        scene.contact = now;
        if (door) onOpen();
    }
    const t = dead ? (now - scene.contact)/1000 : 0;
    const open = !door ? 1 : reduced ? ease(t/.24) : ease((t-.74)/1.5);
    const flight = door ? 0 : reduced ? ease(t/.22) : ease((t-.42)/1.08);
    scene.finished = dead && (door ? open : flight) >= 1;
    const scale = width/320, sy = height/568;
    const paint = key => {
        if (art?.[key]?.naturalWidth) ctx.drawImage(art[key], ...frames[key]);
    };
    const lit = (x,y,r,opacity) => {
        if (opacity <= 0) return;
        ctx.save();
        ctx.globalAlpha *= Math.min(1,opacity);
        const light = ctx.createRadialGradient(x,y,0,x,y,r);
        light.addColorStop(0, '#fffdf4');
        light.addColorStop(.23, '#9ffbffb0');
        light.addColorStop(1, '#61eeff00');
        ctx.fillStyle = light;
        ctx.fillRect(x-r,y-r,r*2,r*2);
        ctx.restore();
    };
    ctx.save();
    ctx.scale(scale,sy);
    if (art?.skyline?.naturalWidth) paint('skyline');
    else { ctx.fillStyle = '#10112a'; ctx.fillRect(0,0,320,568); }
    if (!reduced) {
        ctx.save();
        ctx.translate(160,314); ctx.scale(1,.43);
        lit(0,0,170,open*.58);
        ctx.restore();
    }
    if (door && open < 1) {
        const snap = reduced ? 0 : ease(t/.20);
        const fall = reduced ? 0 : ease((t-.32)/.68);
        const fade = reduced ? open : ease((t-.56)/.46);
        for (const side of [1,-1]) {
            ctx.save();
            if (side < 0) { ctx.translate(320,0); ctx.scale(-1,1); }
            if (reduced) ctx.globalAlpha = 1-open;
            else ctx.translate(-160*open,0);
            paint('gate');
            ctx.globalAlpha = 1-fade;
            ctx.translate(-105*ease((t-.20)/.61),0);
            paint('bolt');
            ctx.restore();
        }
        ctx.save();
        ctx.globalAlpha = 1-fade;
        ctx.translate(enemy.x/scale,enemy.y/sy+fall*124+snap*4*recoil);
        ctx.rotate(-fall*.47);
        const kick = 1 + .055*Math.sin(Math.PI*snap)*recoil;
        ctx.scale(kick,kick);
        ctx.translate(-160,-161);
        ctx.save();
        ctx.translate(132,123-14*snap);
        ctx.rotate(-.56*snap);
        ctx.translate(-132,-123);
        paint('loop');
        ctx.restore();
        paint('lock');
        if (!reduced) lit(160,161,106,(1-ease(t/.42))*bright*(dead?1:0));
        ctx.restore();
    } else if (!door) {
        const enter = reduced ? 1 : ease((now-scene.enter)/600);
        const die = ease(t/.32);
        const size = reduced ? 1 : .26+.74*enter;
        ctx.save();
        ctx.translate(enemy.x/scale,enemy.y/sy);
        ctx.globalAlpha = enter*(1-die);
        ctx.save();
        if (!reduced) {
            ctx.translate(die*23,28*(1-enter)+2*Math.sin(now*.003)+die*13);
            ctx.rotate(.45*die);
            ctx.scale(size,size);
        }
        paint('drone');
        ctx.restore();
        if (!dead && game.turnCount === 0) {
            ctx.fillStyle = '#2d0e24';
            ctx.strokeStyle = '#fe5470';
            ctx.fillRect(-46,-75,92,25); ctx.strokeRect(-46,-75,92,25);
            ctx.fillStyle = '#fff0de';
            ctx.font = 'bold 13px Rajdhani, sans-serif';
            ctx.textAlign = 'center';
            ctx.fillText('STRIKE 4',0,-58);
            ctx.setLineDash([7,5]);
            ctx.beginPath(); ctx.moveTo(0,33); ctx.lineTo(0,119); ctx.stroke();
        }
        ctx.restore();
    }
    if (!dead && game.dragState?.active && game.dragState.hoverTarget === enemy) {
        ctx.strokeStyle = '#80ffef'; ctx.lineWidth = 2;
        ctx.strokeRect(96,door?62:125,128,door?160:70);
    }
    ctx.restore();
    return flight;
}
