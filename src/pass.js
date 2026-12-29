import { avenueX } from './regions.js';
import { smoothstep } from './terrain.js';
import { innerBridgeDeckAt, deckY as innerDeckY } from './inner-bridges.js';

// The short lakeside road remains open. This longer alternate route climbs
// the south-east ridge and comes back down to the same road by the lake.
export const BRIDGES=[{x:360,z:-45},{x:-360,z:-31}];
export const TUNNEL={x:360,z:-174,half:36,level:11};
const controls=[
  [360,-234,11],[387,-253,12],[441,-269,16],[461,-292,20],
  [444,-317,23],[390,-327,26],[342,-331,29],[318,-352,32],
  [345,-375,35],[411,-381,39],[439,-403,42],[425,-431,45],
  [368,-451,48],[288,-449,48],[218,-437,41],[167,-412,32],
  [147,-380,24],[151,-336,16]
];

const bins=new Map();
const bin=x=>Math.floor(x/16);
export const passLine=[];
function cubic(a,b,c,d,t) {
  return b+.5*t*((c-a)+t*((2*a-5*b+4*c-d)+t*(3*(b-c)+d-a)));
}
for(let i=0;i<controls.length-1;i++) {
  const [a,b,c,d]=[-1,0,1,2].map(k=>controls[Math.max(0,Math.min(controls.length-1,i+k))]);
  const n=Math.ceil(Math.hypot(c[0]-b[0],c[1]-b[1])/2);
  for(let j=i?1:0;j<=n;j++) {
    const [x,z,y]=b.map((v,k)=>cubic(a[k],v,c[k],d[k],j/n));
    const p=passLine.at(-1);
    const point={x,z,y,s:p?p.s+Math.hypot(x-p.x,z-p.z):0};
    passLine.push(point);
    if(!p) continue;
    const dx=x-p.x,dz=z-p.z;
    const segment={p,dx,dz,dy:y-p.y,inv:1/(dx*dx+dz*dz)};
    for(let u=bin(Math.min(p.x,x)-18);u<=bin(Math.max(p.x,x)+18);u++) {
      for(let v=bin(Math.min(p.z,z)-18);v<=bin(Math.max(p.z,z)+18);v++) {
        const key=u*100+v;
        if(!bins.has(key)) bins.set(key,[]);
        bins.get(key).push(segment);
      }
    }
  }
}

// Distance-only callers (grass, collision exclusions) don't allocate.
export function passDistance(x,z,result) {
  if(x<120 || z> -215) return Infinity;
  const candidates=bins.get(bin(x)*100+bin(z));
  if(!candidates) return Infinity;
  let best=18*18;
  for(const seg of candidates) {
    const {p,dx,dz,inv}=seg;
    const a=x-p.x,b=z-p.z;
    const f=Math.min(1,Math.max(0,(a*dx+b*dz)*inv));
    const dist=(a-f*dx)**2+(b-f*dz)**2;
    if(dist>=best) continue;
    best=dist;
    if(result) result.y=p.y+seg.dy*f;
  }
  return best<324 ? Math.sqrt(best) : Infinity;
}

export function pavedDistance(x,z) {
  const trunk=Math.hypot(x-360,Math.max(0,z-7,-242-z));
  return Math.min(trunk,passDistance(x,z));
}

export function deckProfile(t) {
  return 2.16+1.07*Math.cos(t*Math.PI/32)**2;
}
export function driveHeight(x,z,ground) {
  if(Math.abs(Math.abs(x)-360)<=4.18) {
    const t=Math.abs(z-(x>0?BRIDGES[0]:BRIDGES[1]).z);
    if(t<16) {
      const i=Math.floor(t);
      return deckProfile(i)+(deckProfile(i+1)-deckProfile(i))*(t-i);
    }
  }
  const inner=innerBridgeDeckAt(x,z);
  if(inner) return innerDeckY(z-inner.z);
  return ground(x,z);
}

const mix=(a,b,t)=>a+(b-a)*t;
export function roadbed(x,z,h) {
  if(z>124 || Math.abs(x)<110) return h;
  const lateral=Math.abs(Math.abs(x)-avenueX(z));
  if(lateral<19) {
    const dz=Math.abs(z-(x>0?BRIDGES[0]:BRIDGES[1]).z);
    if(dz<140) {
      // Ease the approaches over the river valley instead of following
      // its steep banks. The centre of the stream stays open under the span.
      const uphill=x>0 && z<BRIDGES[0].z;
      const length=uphill ? 79 : 98;
      const grade=mix(2.16,uphill ? 11 : 10,smoothstep(17,length,dz));
      const w=(1-smoothstep(5,19,lateral))*(1-smoothstep(length,140,dz));
      h=mix(h,grade,w*smoothstep(10,16,dz));
    }
  }
  if(x>285 && x<435 && z< -94 && z> -270) {
    const across=Math.abs(x-TUNNEL.x), along=Math.abs(z-TUNNEL.z);
    const spine=1-smoothstep(15,71,across);
    const relief=26+4*Math.cos(.13*z+.065*x)+2*Math.sin(.19*x-.038*z);
    const shoulder=spine*relief*(1-smoothstep(20,44,along));
    h=mix(h,TUNNEL.level,(1-smoothstep(6,24,across))*smoothstep(-270,-234,z)*(1-smoothstep(-138,-117,z)));
    h+=shoulder*smoothstep(6,14,across);
  }
  if(x>298 && x<358 && z> -134 && z< -95) {
    const cut=-114+7*Math.sin((x-160)*.032);
    const w=smoothstep(298,337,x)*(1-smoothstep(352,358,x))*(1-smoothstep(3,14,Math.abs(z-cut)));
    h=mix(h,9.75+.93*smoothstep(329,352,x),w);
  }
  if(x<120 || z> -215) return h;
  const slope=smoothstep(135,266,x)*(1-smoothstep(450,506,x));
  const high=smoothstep(287,447,-z)*(1-smoothstep(455,510,-z));
  const shoulder=34+4*Math.sin(x*.045+z*.081)+3*Math.cos(x*.094-z*.034);
  h+=slope*high*shoulder;
  const q={};
  const d=passDistance(x,z,q);
  if(d<18) h=mix(q.y,h,smoothstep(4.4,18,d));
  return h;
}

