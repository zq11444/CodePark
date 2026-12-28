import { WORLD_SIZE } from './terrain.js';
import { LAKE, VILLAGE } from './regions.js';
import { TUNNEL, BRIDGES, passLine } from './pass.js';
import { TIMELINE_NODES } from './projects.js';

// At spawn +Z is ahead (toward the village) and +X is on the driver's left.
export const project = ({ x, z }) => [.5 - x / WORLD_SIZE, .5 - z / WORLD_SIZE];
export const CAMP_CENTER = { x:-13, z:34 };
export const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
export function viewOrigin(center, zoom, width = 1) {
  // Both axes use the short side as a unit, so roads keep their true bearings.
  return center.map((n,i) => {
    const span = i ? 1 : width;
    return zoom <= span ? (span - zoom)/2 : Math.max(span - zoom, Math.min(0, span/2 - n*zoom));
  });
}

export function cardPosition(anchor, card, area) {
  const gap = 9, pad = 8;
  const sides = [
    ['right', area.width - anchor.right, card.width],
    ['left', anchor.left, card.width],
    ['bottom', area.height - anchor.bottom, card.height],
    ['top', anchor.top, card.height]
  ];
  // Prefer the largest free side that fits. If none fits, minimize overlap.
  const score = ([,room,size]) => room >= size + gap + pad ? room : room - size - gap - pad;
  const [side] = sides.sort((a,b) => score(b) - score(a))[0];
  let x = (anchor.left + anchor.right - card.width)/2;
  let y = (anchor.top + anchor.bottom - card.height)/2;
  if (side === 'right') x = anchor.right + gap;
  if (side === 'left') x = anchor.left - gap - card.width;
  if (side === 'bottom') y = anchor.bottom + gap;
  if (side === 'top') y = anchor.top - gap - card.height;
  const clamp = (n,max) => Math.max(pad,Math.min(max - pad,n));
  return { x:clamp(x,area.width-card.width), y:clamp(y,area.height-card.height), side };
}

const summit = passLine.reduce((a,b) => a.y > b.y ? a : b);
const scenic = [
  { title: '钟楼村', description: '沿北环路进村，红屋顶间的钟楼就是路标。', ...VILLAGE },
  { title: '麦田花海', description: '金色麦浪与花田分列路旁，沿路慢慢开吧。', x: 360, z: 150 },
  { title: '深林小径', description: '从林间小径绕进密林，听风吹过树梢。', x: -360, z: 145 },
  { title: '山间湖泊', description: '沿南岸公路看湖，留意水边的弯道。', x: LAKE.x, z: -336 },
  { title: '青岚隧道', description: '穿山而过的近路。入洞前记得打开车灯。', ...TUNNEL },
  { title: '青岚山道', description: '沿发卡弯爬上山脊，回望山谷与湖泊。', ...summit }
];
const bridges = BRIDGES.map((p,i) => ({ ...p, title: i ? '林地西桥' : '朱桥',
  description: i ? '穿过林边的小桥，沿外环路继续向南。' : '花田南侧的朱红小桥，过桥就能驶向隧道。' }));
export const bearing = (from,to,yaw) => yaw - Math.atan2(to.x-from.x,to.z-from.z);

export function createAtlas(garage, onPause) {
  const arrow = new Path2D('M0 -16 L11 12 Q11 14 9 13 L0 9 L-9 13 Q-11 14 -11 12 Z');
  const $ = selector => document.querySelector(selector);
  const dialog = $('#atlas'), pane = $('.map-pane'), sheet = $('#sheet');
  const img = $('#sheet img'), badge = $('#bearing');
  const card = $('#placeInfo'), track = $('#trackPlace'), chart = $('.chart');
  const mini = $('#openMap canvas').getContext('2d');
  const camp = [
    { title: '换车车库', description: '停进车库，在这里换一辆车再出发。', ...garage },
    ...TIMELINE_NODES,
    { title: '出发点', description: '园区中央的起点，向北出发就能驶向钟楼村。', x: 0, z: 0 }
  ];
  const hub = { title: '放映营地', description: '三座项目站和一间车库。放大地图可分别追踪。', x: -32, z: 55 };
  const nearby = [...camp, ...scenic, ...bridges];
  const car = document.createElement('div');
  car.className = 'car-pin';
  car.setAttribute('aria-label', '当前位置');
  sheet.append(car);
  let here = { x: 0, z: 0 }, yaw = 0, target = null;
  let zoom = 1, width = 1, unit, origin = [0,0], drag;
  const format = p => Math.round(distance(p,here)) + ' m';

  function drawMini() {
    const span = 225;
    const [u,v] = project(here);
    const side = 360 * WORLD_SIZE / span;
    mini.fillStyle = '#e4d7af';
    mini.fillRect(0,0,360,360);
    if (img.naturalWidth) mini.drawImage(img,180-u*side,180-v*side,side,side);
    function spot(p, color, r) {
      const k = Math.min(360/span, (164-r)/Math.max(1,distance(p,here)));
      mini.beginPath();
      mini.arc(180+(here.x-p.x)*k,180+(here.z-p.z)*k,r,0,Math.PI*2);
      mini.fillStyle = color;
      mini.fill();
      mini.lineWidth = 4;
      mini.strokeStyle = '#fff8df';
      mini.stroke();
    }
    for (const p of nearby) {
      if (distance(p,here)<span*.48) spot(p, '#20584d', 8);
    }
    if (target) {
      spot(target, '#d24927', 14);
      badge.style.setProperty('--angle',bearing(here,target,yaw)+'rad');
      badge.classList.toggle('arrived',distance(target,here)<6);
      badge.textContent = target.title.replace(/（筹备中）$/, '') + ' · ' + (distance(target,here)<6 ? '已到达' : format(target));
    }
    mini.save();
    mini.translate(180,180);
    mini.rotate(-yaw);
    mini.scale(2,2);
    mini.lineJoin = 'round';
    mini.lineWidth = 4;
    mini.strokeStyle = '#fff8df';
    mini.shadowBlur = 6;
    mini.shadowColor = '#472b16';
    mini.stroke(arrow);
    mini.fillStyle = '#ce3925';
    mini.fill(arrow);
    mini.restore();
  }
  function update(position, heading) {
    if (position.x === here.x && position.z === here.z && yaw === heading) return;
    here = { x:position.x, z:position.z };
    yaw = heading;
    drawMini();
  }
  img.addEventListener('load', drawMini);
  drawMini();

  function mark(place) {
    target = place;
    badge.hidden = !target;
    if (target) badge.setAttribute('aria-label', '查看目的地 ' + target.title);
    drawMini();
    $('#clearPin').hidden = !target;
    rollMap(false);
  }

  let selected, dismissTimer;
  function dismiss() {
    clearTimeout(dismissTimer);
    selected?.pin.classList.remove('active');
    selected?.pin.removeAttribute('aria-describedby');
    selected = null;
    card.hidden = true;
  }
  function leave() {
    clearTimeout(dismissTimer);
    dismissTimer = setTimeout(() => {
      if (!card.matches(':focus-within') && !selected?.pin.matches(':focus-visible')) dismiss();
    }, 200);
  }
  function inspect(pin, place) {
    if (drag || dialog.classList.contains('rolling')) return;
    clearTimeout(dismissTimer);
    if (selected?.pin === pin) return;
    dismiss();
    selected = { pin, place };
    pin.classList.add('active');
    pin.setAttribute('aria-describedby','placeInfo');
    $('#placeName').textContent = place.title;
    $('#placeDistance').textContent = format(place);
    card.querySelector('p').textContent = place.cardDescription || place.description;
    track.textContent = place === target ? '取消追踪' : '追踪';
    $('#enterCamp').hidden = place !== hub;
    card.hidden = false;
    const area = chart.getBoundingClientRect();
    const dot = pin.getBoundingClientRect(), label = pin.firstChild.getBoundingClientRect();
    const anchor = {
      left: Math.min(dot.left,label.left) - area.left,
      right: Math.max(dot.right,label.right) - area.left,
      top: Math.min(dot.top,label.top) - area.top,
      bottom: Math.max(dot.bottom,label.bottom) - area.top
    };
    const { x,y,side } = cardPosition(anchor,card.getBoundingClientRect(),area);
    card.style.left = x+'px';
    card.style.top = y+'px';
    card.dataset.side = side;
  }
  card.onpointerenter = () => clearTimeout(dismissTimer);
  card.onpointerleave = e => { if (e.pointerType !== 'touch') leave(); };
  card.onfocusout = leave;
  card.onfocusin = () => clearTimeout(dismissTimer);
  track.onclick = () => mark(selected.place === target ? null : selected.place);
  chart.onpointerdown = e => {
    if (!e.target.closest('.pin, #placeInfo')) dismiss();
  };
  function placeAt(el,p) {
    const [u,v] = project(p);
    el.style.left = u * 100 + '%';
    el.style.top = v * 100 + '%';
  }
  function labels() {
    sheet.querySelectorAll('.pin').forEach(el => el.remove());
    const stops = zoom >= 4 ? camp : [hub];
    const places = [...scenic, ...stops, ...(zoom >= 2 ? bridges : [])];
    const highlight = zoom < 4 && camp.includes(target) ? hub : target;
    if (bridges.includes(highlight) && zoom < 2) places.push(highlight);
    for (const p of places) {
      const el = document.createElement('button');
      el.className = 'pin';
      if (p === highlight) el.classList.add('pinned');
      if (p === hub) el.classList.add('hub');
      const title = document.createElement('span');
      title.textContent = p.title.replace(/（筹备中）$/, '');
      el.append(title);
      if (p === camp[0] || p === camp[2]) el.classList.add('east');
      if (p === camp[1] || p === camp[3] || p === camp[4]) el.classList.add('west');
      if (p === hub || p === scenic[3] || p === scenic[5]) el.classList.add('above');
      placeAt(el,p);
      el.onpointerenter = e => { if (e.pointerType !== 'touch') inspect(el,p); };
      el.onpointerleave = e => { if (e.pointerType !== 'touch') leave(); };
      el.onfocus = () => inspect(el,p);
      el.onblur = leave;
      el.onclick = e => {
        inspect(el,p);
        if (!e.detail && selected) track.focus({preventScroll:true});
      };
      sheet.append(el);
    }
    placeAt(car,here);
    car.style.transform = 'translate(-50%, -50%) rotate(' + (-yaw) + 'rad)';
  }
  function center() {
    return [(width/2-origin[0])/zoom, (.5-origin[1])/zoom];
  }
  function pan(next) {
    origin = viewOrigin(next,zoom,width);
    sheet.style.left = origin[0]*unit + 'px';
    sheet.style.top = origin[1]*unit + 'px';
    for (const pin of sheet.querySelectorAll('.pin')) {
      const x = origin[0]+parseFloat(pin.style.left)*zoom/100;
      const y = origin[1]+parseFloat(pin.style.top)*zoom/100;
      pin.hidden = x<0 || x>width || y<0 || y>1;
    }
  }
  function focus(level, point) {
    dismiss();
    zoom = Math.max(1, Math.min(8,level));
    chart.classList.toggle('zoomed',zoom>1);
    unit = pane.clientHeight;
    width = pane.clientWidth / unit;
    sheet.style.width = unit*zoom + 'px';
    $('.scale').style.width = unit*.1 + 'px';
    $('.scale').textContent = 100/zoom + ' m';
    $('#zoomOut').disabled = zoom===1;
    $('#zoomIn').disabled = zoom===8;
    labels();
    pan(point);
  }
  new ResizeObserver(() => {
    if (dialog.open && (unit !== pane.clientHeight || width !== pane.clientWidth/unit)) {
      focus(zoom,center());
    }
  }).observe(pane);
  $('#overview').onclick = () => focus(1,[.5,.5]);
  $('#enterCamp').onclick = $('#campView').onclick = () => focus(8,project(CAMP_CENTER));
  $('#zoomIn').onclick = () => focus(zoom*2,center());
  $('#zoomOut').onclick = () => focus(zoom*.5,center());
  $('#locate').onclick = () => focus(4,project(here));
  pane.onwheel = e => {
    e.preventDefault();
    const point = center();
    const rect = pane.getBoundingClientRect();
    const level = Math.max(1,Math.min(8,zoom*(e.deltaY<0 ? 2 : .5)));
    const factor = (1/zoom - 1/level)/unit;
    focus(level,[point[0]+(e.clientX-rect.left-rect.width/2)*factor,
      point[1]+(e.clientY-rect.top-rect.height/2)*factor]);
  };
  sheet.onpointerdown = e => {
    if (zoom === 1 || e.target.closest('button') || e.button !== 0) return;
    drag = { id:e.pointerId, x:e.clientX, y:e.clientY, point:center() };
    sheet.setPointerCapture(e.pointerId);
  };
  sheet.onpointermove = e => {
    if (e.pointerId !== drag?.id) return;
    pan([drag.point[0]-(e.clientX-drag.x)/(unit*zoom), drag.point[1]-(e.clientY-drag.y)/(unit*zoom)]);
  };
  sheet.onlostpointercapture = () => { drag = null; };

  // Keep the map still while the curled paper edges move apart.
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let turns = [], opening = false;
  function settle() {
    for (const animation of turns) {
      animation.onfinish = null;
      animation.cancel();
    }
    turns = [];
    dialog.classList.remove('rolling');
    if (!opening && dialog.open) dialog.close();
  }
  function rollMap(open) {
    dismiss();
    opening = open;
    if (reduced.matches || !dialog.animate) return settle();
    if (!turns.length) {
      dialog.classList.add('rolling');
      const duration = 960;
      function motion(el, frames) {
        const anim = el.animate(frames,{duration,fill:'both',easing:'cubic-bezier(.38,.04,.2,1)'});
        anim.pause();
        anim.currentTime = open ? 0 : duration;
        turns.push(anim);
      }
      motion(chart,[{clipPath:'inset(0 50%)'},{clipPath:'inset(0 0%)'}]);
      for (const edge of ['left','right']) {
        motion($('.roll.'+edge),[
          {[edge]:'50%',scale:'1 1',backgroundPosition:'center, 10% center'},
          {[edge]:'8%',scale:'.76 1',backgroundPosition:'center, 74% center',offset:.84},
          {[edge]:'0%',scale:'0 1',backgroundPosition:'center, 90% center'}
        ]);
      }
      turns[0].onfinish = () => {
        if (turns[0]?.playState === 'finished') settle();
      };
    }
    for (const anim of turns) {
      anim.playbackRate = open ? 1 : -1.65;
      anim.play();
    }
  }
  function toggle() {
    if (dialog.open) {
      if (!opening) focus(zoom,center());
      return rollMap(!opening);
    }
    onPause();
    dialog.showModal();
    if (camp.includes(target)) focus(8,project(CAMP_CENTER));
    else focus(1,[.5,.5]);
    rollMap(true);
  }
  $('#openMap').onclick = badge.onclick = toggle;
  $('#closeMap').onclick = () => rollMap(false);
  dialog.addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    if (!e.repeat) rollMap(false);
  });
  dialog.oncancel = e => {
    e.preventDefault();
    rollMap(false);
  };
  $('#clearPin').onclick = () => mark(null);
  dialog.onclose = () => {
    if (dialog.open) return;
    if (turns.length) settle();
    if (document.activeElement === $('#openMap') || document.activeElement === badge) document.activeElement.blur();
  };
  dialog.onclick = e => {
    if (e.target !== dialog) return;
    const r = dialog.getBoundingClientRect();
    if (e.clientX<r.left || e.clientX>r.right || e.clientY<r.top || e.clientY>r.bottom) rollMap(false);
  };
  return { update, toggle, get open() { return dialog.open; } };
}
