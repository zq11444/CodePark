# Forest Kit — source and extraction

Runtime environment kit used by the main CodePark scene. It is derived from the
Forest Pond source scene and contains only low-poly nature assets suitable for instancing.

## Files

| File | Purpose |
| --- | --- |
| `forest-kit.glb` | Runtime kit: 3 pines, 3 grass clumps, 4 rocks, 3 fallen branches. One `CP_VertexColor` material, per-face colors baked into `COLOR_0`, no textures, no animations. |
| `forest-kit.json` | Machine-readable manifest: source object names, triangle counts, normalization and credit note. |

## Source and credits

- Original scene and modeling assets: **Uncle.Ami — Forest Pond**, preserved at
  [`resources/terrain/forest-pond.blend`](../../resources/terrain/forest-pond.blend). The author's readme states:
  “Everything is provided as is. Nothing is optimized. Made for learning and practice purposes.”
  No additional license is inferred.
- Author links: <https://linktr.ee/Uncle.Ami>
- The original Poly Haven "Hilly Terrain 01" HDRI is **not** used by this kit; the runtime
  scene has its own lighting. The original HDRI remains packed inside the preserved source `.blend`.
- Reuse in the main CodePark scene was requested by the project owner for local experimentation.

## Extracted assets

| Kit node | Source object(s) | Triangles | Normalization |
| --- | --- | ---: | --- |
| `Pine_A` | `Pine1.001` + 5 crown children | 572 | base at y=0, 4.0 m tall |
| `Pine_B` | `Pine2.005` + 5 crown children | 572 | base at y=0, 4.0 m tall |
| `Pine_C` | `Pine3.001` + 5 crown children | 572 | base at y=0, 4.0 m tall |
| `Grass_A` | `Grass.B1` | 40 | base at y=0, 0.55 m tall, no Solidify |
| `Grass_B` | `Grass.B2` | 40 | base at y=0, 0.55 m tall, no Solidify |
| `Grass_C` | `Grass.B3` | 56 | base at y=0, 0.55 m tall, no Solidify |
| `Rock_A` | `rock.006` | 56 | base at y=0, max dimension 1.0 m |
| `Rock_B` | `rock.005` | 72 | base at y=0, max dimension 1.0 m |
| `Rock_C` | `rock.007` | 70 | base at y=0, max dimension 1.0 m |
| `Rock_D` | `rock.009` | 68 | base at y=0, max dimension 1.0 m |
| `Branch_A` | `Vert.002` | 284 | laid flat, base at y=0, max dimension 1.0 m |
| `Branch_B` | `Vert.004` | 340 | laid flat, base at y=0, max dimension 1.0 m |
| `Branch_C` | `Vert.006` | 264 | laid flat, base at y=0, max dimension 1.0 m |

All pieces are exported in Blender's glTF Y-up convention, so runtime bounds are height along
`+Y`. `Pine_A/B/C`, `Grass_A/B/C`, `Rock_A–D` and `Branch_A–C` are deterministic names the
loader groups by prefix (`Pine_`, `Grass_`, `Rock_`, `Branch_`).

## Regenerating

Open `resources/terrain/forest-pond.blend` in Blender 5.3.1 and run
[`tools/extract_forest_kit.py`](../../tools/extract_forest_kit.py) from Blender's Python console
(or through the live Blender MCP session). The script never saves the source `.blend`; it builds
temporary normalized meshes, exports the kit, writes the manifest and cleans up after itself.

The runtime loader lives at [`src/environment-assets.js`](../../src/environment-assets.js). If
`forest-kit.glb` is missing or fails to load, `env.js` keeps its original procedural trees,
grass and rocks and skips the decorative deadwood scatter.
