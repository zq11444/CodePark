// Write only the survey data. All of the road meshes are built in Blender.
import { mkdirSync, writeFileSync } from 'node:fs';
import { registerHooks } from 'node:module';

const hook = registerHooks({
  resolve(id, context, next) {
    return id === 'three'
      ? { url: new URL('../vendor/three.module.js', import.meta.url).href, shortCircuit: true }
      : next(id, context);
  }
});
const { roadModelInput } = await import('../src/env.js');
hook.deregister();
const dir = new URL('../artifacts/', import.meta.url);
mkdirSync(dir, { recursive: true });
writeFileSync(new URL('road-plan.json', dir), JSON.stringify(roadModelInput()));
