import { smoothstep } from './terrain.js';

export const LAKE = { x:0, z:-405, rx:90, rz:57, level:16 };
export const VILLAGE = { x:-60, z:350, level:11 };
export const CROSSINGS = [-360,-160,160,360];
export const crossingDistance = x=>Math.min(Math.abs(Math.abs(x)-160),Math.abs(Math.abs(x)-360));

export const SIGNS = [
    [366,6,0,'↑  朱桥 · 青岚隧道'],
    [354,-224,0,'↑ 湖畔   山岭线 →'],
    [162,-345,Math.PI*.5,'青岚山道  →'],
    [244,-104,Math.PI*1.5,'↑  青岚隧道'],
    [-68,96,Math.PI,'↑  乡间环线'],
    [-54,161,Math.PI,'← 花田   村庄 ↑   深林 →'],
    [-52,189,Math.PI,'↑  钟楼村'],
    [184,90,Math.PI*1.5,'↑  麦田花海'],
    [-184,90,Math.PI*.5,'↑  深林小径'],
    [-13,-188,0,'↑  山间湖泊'],
    [354,103,Math.PI,'↑  麦田花海'],
    [-354,105,Math.PI,'↑  深林小径'],
    [-354,-3,0,'↑  湖畔公路'],
  ];

// Signed shoreline in metres. One function drives the basin, tree reserve,
// wave mask and the closely spaced collision circles around the bank.
export function lakeRadius(a) {
  return 1+.052*Math.sin(3*a+.6)+.04*Math.cos(5*a)+.028*Math.sin(8*a);
}
export function lakeDistance(x,z) {
  const dx=(x-LAKE.x)/LAKE.rx,dz=(z-LAKE.z)/LAKE.rz;
  return (Math.hypot(dx,dz)-lakeRadius(Math.atan2(dz,dx)))*LAKE.rz;
}

export function deepWoods(x,z) {
  return 1-smoothstep(.56,1.12,Math.hypot((x+355)/142,(z-126)/180));
}

export function villageWeight(x,z) {
  return 1-smoothstep(0,46,Math.max(Math.abs(x+60)-66,Math.abs(z-350)-30));
}

// Rounded country circuit. Keep the street through town, the cropland and
// both causeways straight. Crossroads join all four sides of the inner loop.
export function avenueX(z) {
  return 360 + 5*Math.sin(z*.045)*smoothstep(13,38,z)*(1-smoothstep(50,100,z));
}
export function districtRoad(x,z) {
  const north=z>0;
  const dz=Math.abs(z)-(north ? 350 : 330) + (north?1-villageWeight(x,z):smoothstep(90,180,Math.abs(x)))*9*Math.sin(x*.029);
  const dx=Math.abs(x)-avenueX(z);
  const ring=Math.hypot(Math.max(0,dx+84),Math.max(0,dz+84))+Math.min(0,Math.max(dx,dz)+84)-84;
  let d=Math.abs(ring);
  if (x>148 && x<=360 && z<0) {
    const cut=-114+7*Math.sin((x-160)*.032);
    d=Math.min(d,Math.hypot(z-cut,Math.max(0,159-x)));
  }
  if (z>155 && z<=350) {
    const lane=-60-6*(1-smoothstep(175,205,z))+10*Math.sin((z-175)*.038)*(1-smoothstep(264,311,z));
    d=Math.min(d,Math.hypot(x-lane,Math.max(0,169-z)));
  }
  if (z< -160 && z>=-330) d=Math.min(d,Math.hypot(x-12*Math.sin((z+172)*.04)*smoothstep(-330,-257,z),Math.max(0,z+171)));
  if (Math.abs(x)>130 && Math.abs(x)<=avenueX(z)) {
    const link=90+9*Math.sin((Math.abs(x)-160)*.031);
    d=Math.min(d,Math.hypot(z-link,Math.max(0,151-Math.abs(x))));
  }
  // Footpaths between pickets and doorsteps. The belfry court is wider.
  if (Math.abs(x+60)<55 && Math.abs(z-350)<10) {
    const slot=Math.round((x+60)/13);
    d=Math.min(d,Math.abs(x+60-13*slot)+(slot===0 ? 0 : 1.62));
  }
  if (Math.abs(x+60)<50 && Math.abs(z-350)<13) {
    // Small packed-earth yards (well/bench->belfry, entrance stall/cart and
    // western stall). Cached once: no per-call allocation or random draws.
    const yards=districtRoad.earthYards || (districtRoad.earthYards=[
      [-63.5, 355.8, 6.2, 2.85], [-52, 344.95, 5.2, 2.6], [-93.5, 354.8, 2.1, 1.55],
    ]);
    for (const [px,pz,rx,rz] of yards) {
      const q=Math.hypot((x-px)/rx,(z-pz)/rz)+.02*Math.sin(x*1.31+z*1.77);
      d=Math.min(d,(q-1)*Math.min(rx,rz)+.25);
    }
  }
  return d;
}

// Keep the original planting reserve independent of decorative row edges.
// Changing a margin must not advance the seeded forest generator.
export function fieldReserve(x,z) {
  return x>=275 && x<=442 && z>=113 && z<=245 && Math.abs(x-360)>=3 && (z<174 || z>180);
}

export function cropAt(x,z) {
  if (!fieldReserve(x,z)) return 0;
  if (Math.abs(x-360)<4.25+1.14*Math.sin(z*.16)+.35*Math.cos(z*.53)) return 0;
  const side=x>360;
  const row=z-1.9*Math.sin(.12*x)-.74*Math.sin(.31*x);
  if (row<173.5) return side ? 1 : 2;
  if (row>180.5) return side ? 3 : 1;
  return 0;
}

export function regionalHeight(x,z,h) {
  if (x>206 && z>44) {
    const t=1-smoothstep(0,66,Math.max(Math.abs(x-360)-85,Math.abs(z-179)-70));
    h+=(10+.85*Math.sin(x*.045)+.62*Math.cos(z*.059)-h)*t;
  }
  if (z>260) h+=(VILLAGE.level-h)*villageWeight(x,z);
  if (z< -200 && Math.abs(x)<230) {
    const d=lakeDistance(x,z);
    const ridge=(26+10*Math.sin(.064*x)+7*Math.cos(.07*z))*smoothstep(4,32,d);
    const rise=1-smoothstep(22,95,d);
    const basin=LAKE.level-2.4+3.35*smoothstep(-7,4,d)+ridge*smoothstep(347,419,-z);
    h+=(basin-h)*rise;
  }
  return h;
}
