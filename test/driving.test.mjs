import { test } from 'node:test';
import assert from 'node:assert/strict';
import { VEHICLES } from '../src/vehicles.js';
import { driveStep, projectMotion, wheelSupport } from '../src/driving.js';

const flat={pitch:0,roll:0};
const coast={turn:0,throttle:0,grip:.71,brake:false};
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-7,`${a} != ${b}`);

test('all vehicle contact patches stay on a compound grade beyond the old tilt limit',()=>{
  for(const {wheelOffsets} of VEHICLES) {
    const floor=(x,z)=>11+.83*x-.61*z;
    const lift=.12;
    const pose=wheelSupport(wheelOffsets,(_,x,z)=>floor(x,z),lift,flat,0);
    const {pitch,roll}=pose;
    assert.ok(pitch>.32 && roll>.32);
    const sp=Math.sin(pitch),cp=Math.cos(pitch),sr=Math.sin(roll),cr=Math.cos(roll);
    for(const [i,[x,z]] of wheelOffsets.entries()) {
      const y=pose.travel[i]-lift;
      near(pose.average+lift+cp*(sr*x+cr*y)-sp*z,
        floor(cr*x-sr*y,sp*(sr*x+cr*y)+cp*z));
    }
  }
});

test('wheel travel adapts independently and is bounded on a ridge',()=>{
  const measure=h=>wheelSupport(VEHICLES[0].wheelOffsets,i=>i===0?h:0,0,flat,0);
  const {travel}=measure(.2);
  assert.ok(travel[0]>0 && travel[1]<0 && travel[2]<0 && travel[3]>0);
  assert.ok(measure(2).travel.every(v=>Math.abs(v)<=.19));
});

function simulate(pose,control,initial=0,hz=100,vehicle=VEHICLES[0]) {
  let state={speed:initial,slide:0,steer:0};
  for(let i=0;i<hz;i++) {
    state=driveStep(state.speed,state.slide,state.steer,vehicle,pose,{...coast,...control},1/hz);
  }
  return state;
}

test('gravity, rolling resistance and braking distinguish slope from level coasting',()=>{
  const up={...flat,pitch:-.32},down={...flat,pitch:.32};
  assert.ok(simulate(up,{},6).speed<simulate(flat,{},6).speed);
  assert.ok(simulate(down,{},6).speed>simulate(flat,{},6).speed);
  assert.ok(simulate(up,{}).speed<0);
  near(simulate(up,{brake:true},2).speed,0);
  near(simulate(flat,{brake:true,throttle:1},4).speed,0);
  near(simulate({...flat,pitch:.05},{}).speed,0);
  assert.ok(simulate({...flat,pitch:-1.07},{throttle:1}).speed<0);
});

test('camber grip holds mild banks, slips downhill on cliffs and respects the brake',()=>{
  near(simulate({...flat,roll:.21},{}).slide,0);
  const steep={...flat,roll:.58};
  assert.ok(simulate(steep,{}).slide<0);
  near(simulate(steep,{brake:true}).slide,0);
  assert.ok(simulate({...flat,roll:-1.07},{brake:true}).slide>0);
  const {along,across}=projectMotion(8,2,{pitch:.51,roll:.83});
  const vertical=-8*Math.sin(.51)+2*Math.cos(.51)*Math.sin(.83);
  near(Math.hypot(along,across,vertical),Math.hypot(8,2));
});

test('surface grip changes acceleration and steering remains stable across timesteps',()=>{
  const gas={throttle:1,turn:1};
  const road=simulate(flat,{...gas,grip:1});
  const grass=simulate(flat,gas);
  assert.ok(road.speed>grass.speed);
  assert.ok(Math.abs(road.yaw*road.speed)<=17.01);
  assert.ok(Math.abs(grass.speed-simulate(flat,gas,0,160).speed)<.05);
  assert.ok(simulate(flat,{turn:1},-5).yaw<0);
});

