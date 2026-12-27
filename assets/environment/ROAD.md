# CodePark parkway

The main road, asphalt bevel, dirt branch, start grid, turning pads, wildflowers and
timber fences are built from the CodePark route in Blender. See the
[source scene](../../resources/terrain/codepark-meadow.blend) and
[build script](../../tools/build_road.py). The main road and turning pads have
a 5.8 cm rolled edge with grass and wildflowers growing alongside it.
In the browser the verge uses the surrounding meadow's instanced blades,
five-petal flowers, wind and vehicle response. The placement code measures
the outer boundary of the three connected road surfaces, including the fork.
Keep the Blender mesh `Road_Wildflowers` for preview and as a fallback when
the meadow assets fail to load. It is removed from the live scene once the
meadow is ready.
The earlier `codepark-road.blend` and `codepark-parkway.blend` scenes are kept
for visual comparison. The game loads only the exported GLB and texture.

The local texture `asphalt_pit_lane_diff_1k.jpg` is the unmodified 1K diffuse
map from [Asphalt Pit Lane](https://polyhaven.com/a/asphalt_pit_lane) by
Dimitrios Savva, supplied under [CC0](https://polyhaven.com/license).
[Original JPG](https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/asphalt_pit_lane/asphalt_pit_lane_diff_1k.jpg).
The Blender file packs a copy. The game samples its luminance to retain the
vertex-colour palette in sunlight, shade and headlight beams.

The short stretches of fencing and open sightlines take inspiration from
[Designing the Blue Ridge Parkway](https://www.nps.gov/blri/learn/historyculture/designing-the-blue-ridge-parkway.htm).
No National Park Service photographs or models are bundled.
