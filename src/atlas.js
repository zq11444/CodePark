import { WORLD_SIZE } from './terrain.js';
import { LAKE, VILLAGE } from './regions.js';
import { TUNNEL, BRIDGES, passLine } from './pass.js';
import { TIMELINE_NODES } from './projects.js';

// At spawn +Z is ahead (toward the village) and +X is on the driver's left.
export const project = ({ x, z }) => [.5 - x / WORLD_SIZE, .5 - z / WORLD_SIZE];
export const CAMP_CENTER = { x:-13, z:34 };
export const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
export function viewOrigin(center, zoom) {
  return center.map(n => Math.max(1 - zoom, Math.min(0, .5 - n * zoom)));
}

const summit = passLine.reduce((a,b) => a.y > b.y ? a : b);
const scenic = [
  { title: '钟楼村', ...VILLAGE },
  { title: '麦田花海', x: 360, z: 150 },
  { title: '深林小径', x: -360, z: 145 },
  { title: '山间湖泊', x: LAKE.x, z: -336 },
  { title: '青岚隧道', ...TUNNEL },
  { title: '青岚山道', ...summit }
];
const bridges = BRIDGES.map((p,i) => ({ ...p, title: i ? '林地西桥' : '朱桥' }));
export const bearing = (from,to,yaw) => yaw - Math.atan2(to.x-from.x,to.z-from.z);

export function createAtlas(garage, onPause) {
  const arrow = new Path2D('M0 -16 L11 12 Q11 14 9 13 L0 9 L-9 13 Q-11 14 -11 12 Z');
  const $ = selector => document.querySelector(selector);
  const dialog = $('#atlas'), pane = $('.map-pane'), sheet = $('#sheet');
  const key = $('#places'), img = $('#sheet img'), badge = $('#bearing');
  const tabs = [...dialog.querySelectorAll('.map-tabs button')];
  const mini = $('#openMap canvas').getContext('2d');
  const camp = [{ title: '换车车库', ...garage }, ...TIMELINE_NODES, { title: '出发点', x: 0, z: 0 }];
  const hub = { title: '放映营地', x: -32, z: 55 };
  const nearby = [...camp, ...scenic, ...bridges];
  const car = document.createElement('div');
  car.className = 'car-pin';
  car.setAttribute('aria-label', '当前位置');
  sheet.append(car);
  let here = { x: 0, z: 0 }, yaw = 0, target = null;
  let zoom = 1, origin = [0,0], drag;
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
    turnBook(false);
  }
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
    if (highlight && !places.includes(highlight)) places.push(highlight);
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
      el.onclick = () => p === hub ? chooseTab(1) : mark(p);
      sheet.append(el);
    }
    placeAt(car,here);
    car.style.transform = 'translate(-50%, -50%) rotate(' + (-yaw) + 'rad)';
  }
  function pan(next) {
    origin = next.map(n => Math.max(1-zoom, Math.min(0,n)));
    sheet.style.left = origin[0] * 100 + '%';
    sheet.style.top = origin[1] * 100 + '%';
    for (const pin of sheet.querySelectorAll('.pin')) {
      const x = origin[0]+parseFloat(pin.style.left)*zoom/100;
      const y = origin[1]+parseFloat(pin.style.top)*zoom/100;
      pin.hidden = x<0 || x>1 || y<0 || y>1;
    }
  }
  function focus(level, center) {
    zoom = Math.max(1, Math.min(8,level));
    sheet.style.width = 100*zoom + '%';
    $('.scale').textContent = 100/zoom + ' m';
    $('#zoomOut').disabled = zoom===1;
    $('#zoomIn').disabled = zoom===8;
    labels();
    pan(viewOrigin(center,zoom));
  }
  function magnify(factor) {
    focus(zoom*factor,origin.map(n => (.5-n)/zoom));
  }
  $('#zoomIn').onclick = () => magnify(2);
  $('#zoomOut').onclick = () => magnify(.5);
  $('#locate').onclick = () => focus(4,project(here));
  pane.onwheel = e => {
    e.preventDefault();
    magnify(e.deltaY<0 ? 2 : .5);
  };
  sheet.onpointerdown = e => {
    if (e.target.closest('button') || e.button !== 0) return;
    drag = { id:e.pointerId, x:e.clientX, y:e.clientY, origin };
    sheet.setPointerCapture(e.pointerId);
  };
  sheet.onpointermove = e => {
    if (e.pointerId !== drag?.id) return;
    const d = pane.clientWidth;
    pan([drag.origin[0]+(e.clientX-drag.x)/d,drag.origin[1]+(e.clientY-drag.y)/d]);
  };
  sheet.onlostpointercapture = () => { drag = null; };
  function chooseTab(i) {
    tabs.forEach((tab,j) => tab.setAttribute('aria-pressed',String(i===j)));
    key.replaceChildren();
    (i ? camp : scenic).forEach((p,n) => {
      const button = document.createElement('button');
      button.setAttribute('aria-pressed',String(p===target));
      const number = document.createElement('b'), meters = document.createElement('small');
      number.textContent = String(n+1).padStart(2,'0');
      meters.textContent = format(p);
      button.append(number,p.title,meters);
      button.onclick = () => mark(p);
      key.append(button);
    });
    key.scrollTop = 0;
    focus(i ? 8 : 1,project(CAMP_CENTER));
  }
  tabs.forEach((tab,i) => tab.onclick = () => chooseTab(i));
  // A shared timeline lets M reverse a half-turned cover without jumping.
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let turns = [], opening = false;
  function settleBook() {
    for (const animation of turns) {
      animation.onfinish = null;
      animation.cancel();
    }
    turns = [];
    dialog.classList.remove('turning');
    if (!opening && dialog.open) dialog.close();
  }
  function turnBook(open) {
    opening = open;
    if (reduced.matches || !dialog.animate) return settleBook();
    if (!turns.length) {
      dialog.classList.add('turning');
      const single = getComputedStyle(dialog).getPropertyValue('--stacked').trim() === '1';
      const center = single ? '0%' : '-25%';
      const motion = (el,frames) => {
        const anim = el.animate(frames,{duration:1050,fill:'both'});
        anim.pause();
        anim.currentTime = open ? 0 : 1049;
        turns.push(anim);
      };
      motion(dialog,[
        {offset:0,transform:'translate('+center+',15vh) scale(.62) rotate(-7deg)',opacity:0,easing:'ease-out'},
        {offset:.24,transform:'translate('+center+',0) scale(.88) rotate(-3deg)',opacity:1},
        {offset:.36,transform:'translate('+center+',0) scale(.9) rotate(-2deg)',easing:'ease-in-out'},
        {offset:.63,transform:'translate(0,0) scale(.88) rotate(-1deg)',easing:'ease-out'},
        {offset:.94,transform:'translate(0,0) scale(1.01) rotate(.15deg)'},
        {offset:1,transform:'none'}
      ]);
      const perspective = 'perspective(3200px) rotateY(';
      function flip(el,from,to,start,end) {
        motion(el,[
          {offset:0,transform:perspective+from+'deg)'},
          {offset:start,transform:perspective+from+'deg)',easing:'cubic-bezier(.44,.04,.24,1)'},
          {offset:end,transform:perspective+to+'deg)'},
          {offset:1,transform:perspective+to+'deg)'}
        ]);
      }
      flip($('.book-cover'),0,-180,.35,.88);
      if (!single) flip($('.leaf-map'),180,0,.35,.88);
      motion($('.flyleaf'),[
        {offset:0,opacity:1,transform:perspective+'0deg)'},
        {offset:.45,opacity:1,transform:perspective+'0deg)',easing:'ease-in'},
        {offset:.66,opacity:1,transform:perspective+'-91deg) skewY(-3deg)',easing:'ease-out'},
        {offset:.83,opacity:single ? 0 : .34,transform:perspective+'-164deg)'},
        {offset:1,opacity:0,transform:perspective+'-180deg)'}
      ]);
      turns[0].onfinish = () => {
        if (turns[0]?.playState === 'finished') settleBook();
      };
    }
    for (const anim of turns) {
      anim.playbackRate = open ? 1 : -1.85;
      anim.play();
    }
  }
  function toggle() {
    if (dialog.open) return turnBook(!opening);
    onPause();
    dialog.showModal();
    $('#clearPin').hidden = !target;
    $('.map-key footer span').textContent = target ? target.title+' · '+format(target) : '点选目的地，查看直线方向与距离';
    chooseTab(target && camp.includes(target) ? 1 : 0);
    turnBook(true);
  }
  $('#openMap').onclick = badge.onclick = toggle;
  $('#closeMap').onclick = () => turnBook(false);
  dialog.addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    if (!e.repeat) turnBook(false);
  });
  dialog.oncancel = e => {
    e.preventDefault();
    turnBook(false);
  };
  $('#clearPin').onclick = () => mark(null);
  dialog.onclose = () => {
    if (dialog.open) return;
    if (turns.length) settleBook();
    if (document.activeElement === $('#openMap') || document.activeElement === badge) document.activeElement.blur();
  };
  dialog.onclick = e => {
    if (e.target !== dialog) return;
    const r = dialog.getBoundingClientRect();
    if (e.clientX<r.left || e.clientX>r.right || e.clientY<r.top || e.clientY>r.bottom) turnBook(false);
  };
  return { update, toggle, get open() { return dialog.open; } };
}
