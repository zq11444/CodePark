import * as THREE from 'three';

// Index the static XZ footprints once. Interpolate live wave heights on the
// very triangles drawn by the water mesh, including the winding outer banks.
export function surfaceSampler(geometry) {
  const pos = geometry.attributes.position, indices = geometry.index.array;
  const cells = new Map();
  const bin = x => Math.floor(x / 8);
  const key = (i,j) => i + 1024*j;
  for (let n=0; n<indices.length; n+=3) {
    const a=indices[n], b=indices[n+1], c=indices[n+2];
    const x=pos.getX(a), z=pos.getZ(a);
    const ux=pos.getX(b)-x, uz=pos.getZ(b)-z, vx=pos.getX(c)-x, vz=pos.getZ(c)-z;
    const det=ux*vz-uz*vx;
    if (Math.abs(det)<1e-9) continue;
    const face={a,b,c,x,z,ux,uz,vx,vz,det};
    for(let i=bin(x+Math.min(0,ux,vx)); i<=bin(x+Math.max(0,ux,vx)); i++) {
      for(let j=bin(z+Math.min(0,uz,vz)); j<=bin(z+Math.max(0,uz,vz)); j++) {
        const k=key(i,j);
        if (!cells.has(k)) cells.set(k,[]);
        cells.get(k).push(face);
      }
    }
  }
  return (x,z) => {
    const faces=cells.get(key(bin(x),bin(z)));
    if (faces) for(const f of faces) {
      const dx=x-f.x, dz=z-f.z;
      const u=(dx*f.vz-dz*f.vx)/f.det, v=(dz*f.ux-dx*f.uz)/f.det;
      if(u>=-1e-6 && v>=-1e-6 && u+v<=1.000001)
        return (1-u-v)*pos.getY(f.a)+u*pos.getY(f.b)+v*pos.getY(f.c);
    }
    return -Infinity;
  };
}

// Arcade buoyancy limits submersion, while larger tyres resist the current less.
// Quadratic drag dissipates entry speed without preventing a standing start.
export function waterDrag(speed, wet, radius, dt) {
  const resistance=wet*(.4/radius)*(.9+.28*Math.abs(speed));
  return speed*Math.exp(-resistance*dt);
}

export function createRiverDrive(scene, river) {
  const surface=surfaceSampler(river.geometry);
  const rings=river.material.userData.ripples;
  const spray=new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1,0),
    new THREE.MeshBasicMaterial({color:0xe1fff9}),96);
  spray.name='Wheel_Spray';
  spray.frustumCulled=false;
  spray.visible=false;
  spray.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  scene.add(spray);
  const beads=Array.from({length:spray.count},()=>({life:0}));
  spray.count=0;
  const wheels=Array.from({length:4},()=>({depth:0}));
  const dummy=new THREE.Object3D();
  let ring=0, drop=0, interval=0, immersion=0;

  function sample(i,x,z,ground,radius,lateralOffset) {
    const w=wheels[i];
    w.side=Math.sign(lateralOffset);
    w.x=x; w.z=z; w.y=surface(x,z);
    w.depth=Math.max(0,w.y-ground);
    // Keep the cabin above water even in the deepest part of the channel.
    return Math.max(ground,w.y-radius*1.24);
  }
  function finish(radius) {
    immersion=0;
    for(const w of wheels) immersion+=Math.min(1,w.depth/radius)/wheels.length;
  }
  function update(dt,speed,heading) {
    const s=Math.sin(heading), c=Math.cos(heading);
    for(const ripple of rings) ripple.z=Math.min(1,ripple.z+dt);
    interval-=dt;
    if(immersion>0 && interval<=0 && Math.abs(speed)>.18) {
      const force=Math.min(1,Math.abs(speed)/7);
      interval=.16-.09*force;
      for(const w of wheels) {
        if(w.depth<.012) continue;
        const strength=force*Math.min(1,w.depth/.2);
        rings[ring].set(w.x,w.z,0,.35+.65*strength);
        ring=(ring+1)%rings.length;
        if(strength<.1) continue;
        for(let i=0;i<1+strength*3;i++) {
          const p=beads[drop];
          drop=(drop+1)%beads.length;
          const lateral=w.side*(.5+Math.random()*2)*strength;
          p.x=w.x; p.z=w.z; p.y=w.y+.025;
          p.vx=c*lateral+s*speed*.24; p.vz=-s*lateral+c*speed*.24;
          p.vy=.6+strength*(1.3+Math.random()*2.4);
          p.size=.016+strength*Math.random()*.056;
          p.life=2*p.vy/9.81;
        }
      }
    }
    let count=0;
    for(const p of beads) {
      if(p.life<=0) continue;
      p.life-=dt;
      p.x+=p.vx*dt; p.z+=p.vz*dt;
      p.y+=(p.vy-4.905*dt)*dt; p.vy-=9.81*dt;
      if(p.life<=0) continue;
      dummy.position.set(p.x,p.y,p.z);
      dummy.scale.set(p.size,p.size*(1+.25*Math.abs(p.vy)),p.size);
      dummy.updateMatrix();
      spray.setMatrixAt(count++,dummy.matrix);
    }
    spray.count=count;
    spray.visible=count>0;
    if(count) spray.instanceMatrix.needsUpdate=true;
  }
  function reset() {
    for(const p of beads) p.life=0;
    for(const ripple of rings) ripple.z=1;
    immersion=interval=0;
    spray.count=0;
    spray.visible=false;
  }
  return {sample,finish,update,reset,get wet(){return immersion;}};
}
