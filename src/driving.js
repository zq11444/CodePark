// Local chassis axes are +Z forward, +X across. Distances are metres.
// All five wheel layouts are symmetric about both axles. Fit the support
// plane first, then sample where the tilted chassis actually puts the tyres.
export function wheelSupport(offsets, sample, lift, previous, dt) {
  let sumX=0, sumZ=0, xx=0, zz=0;
  for(let i=0;i<offsets.length;i++) {
    const [x,z]=offsets[i], h=sample(i,x,z);
    sumX+=x*h; sumZ+=z*h;
    xx+=x*x; zz+=z*z;
  }
  // YXZ composes pitch before applying world yaw. Correct roll for pitch
  // so a diagonal traverse lands on the same plane as a straight climb.
  const slope=sumZ/zz, cross=sumX/xx;
  const targetPitch=-Math.atan(slope);
  const targetRoll=Math.atan(cross*Math.cos(targetPitch));
  const blend=dt>0 ? 1-Math.exp(-21*dt) : 1;
  const pitch=previous.pitch+(targetPitch-previous.pitch)*blend;
  const roll=previous.roll+(targetRoll-previous.roll)*blend;
  const sp=Math.sin(pitch),cp=Math.cos(pitch),sr=Math.sin(roll),cr=Math.cos(roll);
  let average=0;
  const residual=[];
  for(let i=0;i<offsets.length;i++) {
    const [x,z]=offsets[i];
    const dx=x*cr+lift*sr, dz=z*cp+sp*(x*sr-lift*cr);
    const y=cp*(x*sr-lift*cr)-sp*z;
    const support=sample(i,dx,dz)-y-lift;
    residual.push(support);
    average+=support/offsets.length;
  }
  // Suspension moves along the chassis normal, not world Y.
  const travel=residual.map(y=>Math.max(-.19,Math.min(.19,(y-average)*cp*cr)));
  return {average,pitch,roll,travel};
}

const clamp=(v,bound)=>Math.max(-bound,Math.min(bound,v));
const resist=(v,amount)=>Math.sign(v)*Math.max(0,Math.abs(v)-amount);

// Speeds live on the contact plane. Integrate in short steps even on a
// slow frame, then project the travelled distance onto the collision grid.
export function driveStep(speed,slide,steer,drive,pose,control,dt) {
  const {throttle,turn,brake,grip}=control;
  const sp=Math.sin(pose.pitch),cp=Math.cos(pose.pitch);
  const sr=Math.sin(pose.roll),cr=Math.cos(pose.roll);
  const normal=cp*cr;
  const traction=grip*normal;
  const load=9.81*normal;
  const downhill=9.81*sp;
  const cross=-9.81*sr*cp;
  const engine=throttle>0 ? drive.accel : drive.reverseAccel;
  const opposing=throttle*speed<0;
  // Drag grows with speed. A grass bank eventually exceeds the
  // available tyre grip even under full throttle.
  const power=engine*throttle*(opposing ? 1.45 : .68);
  const thrust=brake ? 0 : clamp(power,(opposing ? 20 : 16)*traction);
  const drag=drive.drag*(.48+.18*Math.abs(speed)/drive.maxSpeed);
  const resistance=brake ? drive.brakeDamp*2.45*traction :
    (throttle ? 0 : .75 + (1-grip)*1.9);
  speed=resist(speed+(thrust+downhill)*dt,resistance*dt)*Math.exp(-drag*dt);
  speed=Math.max(-drive.maxReverse,Math.min(drive.maxSpeed,speed));
  const limit=drive.maxSteer/(1+Math.abs(speed)*.06);
  steer+=(turn*limit-steer)*(1-Math.exp(-10*dt));
  const turnRate=speed*Math.tan(steer)/drive.wheelbase;
  const yaw=clamp(turnRate,Math.max(.42,17*traction/Math.max(1,Math.abs(speed))));
  // Side grip can hold a moderate camber, but cannot park a car on a cliff.
  const sideFriction=load*grip*(brake ? 1.05 : .77);
  slide=resist(slide+cross*dt,sideFriction*dt)*Math.exp(-.85*dt);
  return {speed,slide,steer,yaw};
}

export function projectMotion(speed,slide,{pitch,roll}) {
  return {
    along:Math.cos(pitch)*speed+Math.sin(pitch)*Math.sin(roll)*slide,
    across:Math.cos(roll)*slide
  };
}

