// Open tools/atlas.html with the project server to repaint after a road change.
// Bake the expensive stippling and trail sampling once, outside the game.
import { GARAGE_X, GARAGE_Z } from '../src/showcase.js';
import { atlasPlan } from '../src/env.js';
import { trailDistance } from '../src/forest-floor.js';
import { WORLD_SIZE } from '../src/terrain.js';
import { lakeDistance, deepWoods, cropAt, VILLAGE } from '../src/regions.js';
import { BRIDGES, TUNNEL, pavedDistance } from '../src/pass.js';
import { INNER_BRIDGES, bridgeX } from '../src/inner-bridges.js';

const canvas = document.querySelector('canvas');
const c = canvas.getContext('2d', {willReadFrequently:true});
const size = canvas.width, scale = size / WORLD_SIZE, half = WORLD_SIZE / 2;
const plan = atlasPlan();
let seed = 1952;
const rand = () => (seed = seed * 16807 % 2147483647) / 2147483647;
const choice = a => a[Math.floor(rand()*a.length)];
const ink = '#444b3f', paper = '#fff1ca';
c.translate(size/2,size/2);
c.scale(scale,scale);
c.lineJoin = c.lineCap = 'round';
function dot(x,y,w,h,color) {
  c.beginPath(); c.ellipse(x,y,w,h,0,0,7);
  c.fillStyle=color; c.fill();
}
function path(points,fill,stroke,width=1) {
  c.beginPath();
  for(const [x,y] of points) c.lineTo(x,y);
  if(fill){ c.closePath(); c.fillStyle=fill; c.fill(); }
  if(stroke){ c.strokeStyle=stroke; c.lineWidth=width; c.stroke(); }
}
function wash(x,y,r,color) {
  const g=c.createRadialGradient(x,y,0,x,y,r);
  g.addColorStop(0,color); g.addColorStop(1,color.slice(0,7)+'00');
  dot(x,y,r,r,g);
}
c.fillStyle='#d9df93';c.fillRect(-half,-half,WORLD_SIZE,WORLD_SIZE);
for(let i=0;i<2100;i++) wash(rand()*1000-500,rand()*1000-500,20+rand()*112,
  choice(['#fdec9d88','#91b57188','#59996966','#fdf5be77','#96b34844']));
for(let i=0;i<22000;i++) {
  let x=rand()*1000-500,y=rand()*1000-500;
  dot(x,y,rand()*8+.6,rand()*2+.3,choice(['#fffaab55','#5d94412b','#ffefca55']));
  if(i%4===0) path([[x-2,y-2],[x,y],[x+1,y-3]],null,'#63884280',.75);
}

function peak(x,y,r) {
  c.save();c.translate(x,y);c.scale(r,r);
  const p=[[-44,4],[-31,-9],[-27,-19],[-20,-22],[-7,-39],[0,-43],[14,-28],[20,-26],[32,-9],[44,1]];
  path(p,'#a7bc90','#577b6880',1.2);
  path([[0,-43],[14,-28],[20,-26],[32,-9],[44,1],[9,0],[-5,-13],[1,-10],[-8,-26],[1,-17]],'#60846eaa');
  for(let i=0;i<27;i++){
    const a=rand()*24-12,b=rand()*16-27+Math.abs(a);
    path([[a,b],[a+Math.sign(a)*(4+rand()*8),b+10]],null,choice(['#fff4bd77','#395c5044']),1.4);
  }
  path([[-20,-22],[-7,-39],[0,-43],[14,-28],[8,-31],[6,-27],[-1,-34],[-6,-26],[-8,-31]],'#f5f1cf');
  wash(0,7,49,'#95b168ee');c.restore();
}
for(let i=-500;i<=500;i+=37) {
  peak(i,-436+rand()*45,1+rand()*1.3);
  peak(i,512+rand()*42,1.1+rand()*.9);
  peak(490+rand()*25,i,1.25);
}
for(let p of [[-279,399,2.1],[-229,405,1.4],[-430,411,1.2],[-374,202,1.6],[-330,201,1.2],[243,245,1.8],[292,244,1.1],[179,-233,1.3]])peak(...p);

// Paint the exact lake, field rows and roads using the same signed distances as the terrain.
function paintSurface(roads) {
  const raster=c.getImageData(0,0,size,size), pixels=raster.data;
  for(let j=0;j<size;j++)for(let i=0;i<size;i++){
    const x=half-i/scale,z=half-j/scale;
    let rgb;
    if(roads) {
      if(Math.max(Math.abs(x),Math.abs(z))<64)continue;
      const d=trailDistance(x,z);
      if(d>6)continue;
      const paved=pavedDistance(x,z)<5.7;
      rgb=d>5.2?[121,105,66]:d>4.35?[226,183,116]:paved?[184,144,111]:[255,236,175];
    } else if(z< -325 && Math.abs(x)<118){
      const d=lakeDistance(x,z);
      if(d>=6)continue;
      rgb=d>3?[126,155,97]:d>0?[251,230,169]:d> -2?[234,243,208]:d> -7?[115,203,186]:[82,172,176];
    } else {
      const crop=cropAt(x,z);
      if(!crop)continue;
      rgb=[[0],[241,195,78],[240,143,99],[217,149,167]][crop];
    }
    const k=(j*size+i)*4, v=rand()*16-8+3*Math.sin(x)+4*Math.cos(z*.8+x*.17);
    for(let t=0;t<3;t++)pixels[k+t]=rgb[t]+v;
  }
  c.putImageData(raster,0,0);
}
paintSurface(false);
for(let i=0;i<5100;i++){
  const x=rand()*180+270,z=rand()*140+110;
  if(cropAt(x,z))dot(-x,-z,.9,1.5,choice(['#fff296','#fff4ca','#97513470','#c76a48','#fcbd45']));
}
for(let i=0;i<270;i++){
  const x=rand()*174-87,z=-405+rand()*100-50;
  if(lakeDistance(x,z)<-5)dot(-x,-z,1+rand()*8,.7,choice(['#fff9cc99','#006c8f44']));
}
const river=plan.river.map(p=>[-p.x,-p.z]);
for(const [color,w] of [['#749567',19],['#f4e8b1',15],['#fffbde',12],['#6dbfbb',10],['#55a7af',5]])
  path(river,null,color,w);
for(const [x,y] of river)dot(x,y+rand()*8-4,rand()*4,.55,'#ffffd999');
paintSurface(true);
for(const line of [plan.gravel,plan.main]){
  const pts=line.map(p=>[-p.x,-p.z]);
  path(pts,null,'#896e4d',11);path(pts,null,'#ffedb8',9);
  if(line===plan.main)path(pts,null,'#cb9161',6);
}
for(const {x,z} of BRIDGES){
  c.fillStyle='#c05b38';c.fillRect(-x-7,-z-16,14,32);
  for(let j=-14;j<=14;j+=3)path([[-x-5,-z+j],[-x+5,-z+j]],null,'#ffbd76',2);
  for(const dx of [-7,7])path([[-x+dx,-z-16],[-x+dx,-z+16]],null,'#762f20',2);
}
// Smaller golden-plank timber bridges on the inner loop, turned along each span.
for(const b of INNER_BRIDGES){
  const dx=-(bridgeX(b,10)-bridgeX(b,-10)), dz=-20, angle=Math.atan2(-dx,dz);
  c.save();c.translate(-b.x,-b.z);c.rotate(angle);
  path([[-4.8,-11.5],[4.8,-11.5],[4.8,11.5],[-4.8,11.5]],'#d99c48','#8a5632',1.7);
  for(let j=-9.2;j<=9.3;j+=2.3)path([[-3.9,j],[3.9,j]],null,'#ffd470',1.45);
  for(const x of [-3.9,3.9])path([[x,-11.3],[x,11.3]],null,'#8a5632',1.2);
  c.restore();
}
c.setLineDash([5,5]);
path([[-TUNNEL.x,-TUNNEL.z-TUNNEL.half],[-TUNNEL.x,-TUNNEL.z+TUNNEL.half]],null,'#624134',3);
c.setLineDash([]);

function tree(x,y,r,fir) {
  const [base,lit]=choice([['#558952','#9cbc5e'],['#669853','#bfd768'],['#387760','#73ad70'],['#649347','#d4da71'],['#447d52','#90b953']]);
  c.save(); c.translate(x,y); c.scale(r,r);
  dot(4,0,8,2.7,'#335c4544');
  path([[0,0],[0,-10]],null,'#634931',1.8);
  if(fir){
    const p=[[-7,-3],[-4,-9],[-6,-8],[-3,-14],[-4,-13],[0,-23],[4,-13],[3,-14],[6,-8],[4,-9],[7,-3],[0,-2]];
    path(p,base,'#325944',.85);
    path([...p.slice(0,6),[-1,-13],[1,-13],[-2,-7],[0,-8],[-4,-4]],lit);
  }else{
    dot(0,-9,8,8,'#36694d');
    for(let k=0;k<10;k++){
      const a=k*.628;
      dot(Math.cos(a)*5,-10+Math.sin(a)*5,3.4,3.8,'#345d43');
      dot(Math.cos(a)*4.6,-10+Math.sin(a)*5,3,3,base);
    }
    dot(-1,-11,6,6,base);
    for(let k=0;k<9;k++)dot(rand()*7-6,rand()*7-17,1+rand()*2,1.7,lit);
    for(let k=0;k<5;k++)dot(rand()*6-6,rand()*6-17,.8,.6,'#fff492a0');
    path([[-3,-6],[0,-3],[3,-7]],null,'#35513faa',.9);
  }
  c.restore();
}
const grove=[];
for(let i=0;i<9300;i++){
  const x=rand()*1000-500,z=rand()*1000-500;
  const mass=Math.sin(x*.031+z*.022)+Math.cos(z*.063-x*.02)+.46*Math.cos(x*.095+z*.052);
  if(mass<.94 && rand()>.085+deepWoods(x,z)*.82)continue;
  if(Math.abs(x)<94&&Math.abs(z)<102 || lakeDistance(x,z)<11 || cropAt(x,z)
    || trailDistance(x,z)<12 || trailDistance(x,z+13)<9 || Math.abs(z+60)<49
    || Math.abs(z-VILLAGE.z)<42&&Math.abs(x-VILLAGE.x)<101)continue;
  grove.push([-x,-z,.44+rand()*.77,rand()<.28+deepWoods(x,z)*.45]);
}
grove.sort((a,b)=>a[1]-b[1]).forEach(p=>tree(...p));
for(let i=0;i<185;i++){
  const p=choice(plan.river);
  if(trailDistance(p.x,p.z)>19)tree(-p.x,-p.z+choice([-13,21]),.42+rand()*.4,false);
}
function house(x,y,r,tower) {
  c.save(); c.translate(x,y); c.scale(r,r);
  dot(4,0,18,4,'#5e654f62');
  c.fillStyle='#fff0c3';c.fillRect(-11,-13,23,13);
  c.fillStyle='#b78c64';c.fillRect(3,-13,9,13);
  path([[-13,-12],[-6,-22],[8,-22],[15,-11]],'#c14d31','#693f28');
  path([[-12,-12],[-6,-21],[1,-12]],'#ffdc92','#734c2f');
  path([[0,-13],[-5,-21],[7,-21]],null,'#f58943',2);
  c.fillStyle=ink;
  c.fillRect(-7,-8,4,8); c.fillRect(-1,-8,3,4);c.fillRect(6,-8,3,4);
  if(tower){
    c.fillStyle='#f7da93';c.fillRect(-6,-32,12,21);
    path([[-9,-31],[0,-48],[9,-31]],'#45756c',ink);
    dot(0,-25,5,5,ink);dot(0,-25,4,4,paper);
    path([[0,-28],[0,-25],[2,-24]],null,ink);
    path([[0,-48],[0,-53],[8,-51],[0,-49]],'#c44730',ink);
  }
  c.restore();
}
for(let i=-3;i<=3;i++) house(-VILLAGE.x+i*26,-VILLAGE.z-7, i===0?1.45:.65+rand()*.43,i===0);
house(-GARAGE_X,-GARAGE_Z+2,.58,false);
for(let p of [[-63,-14],[30,31],[71,37],[50,-95],[-46,-94],[-95,42],[-25,49]]){
  for(let i=0;i<7;i++)tree(p[0]+rand()*28-14,p[1]+rand()*18-9,.4+rand()*.5,rand()<.35);
}
// Small wind-blown whitecaps and sailing dinghy.
path([[-39,412],[-9,412],[-15,417],[-34,417]],'#954932',ink);
path([[-23,409],[-23,386],[-38,409]],paper,ink);
path([[-20,409],[-20,393],[-10,409]],'#f8b85e',ink);
const sheet=c.getImageData(0,0,size,size);
for(let k=0;k<sheet.data.length;k+=4){
  const grain=rand()*14-7;
  for(let i=0;i<3;i++)sheet.data[k+i]+=grain;
}
c.putImageData(sheet,0,0);
document.querySelector('a').href=canvas.toDataURL('image/webp',.79);
window.ready=true;
