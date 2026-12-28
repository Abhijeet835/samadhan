import {
  BoxGeometry, BufferGeometry, Color, CylinderGeometry, ExtrudeGeometry, Float32BufferAttribute,
  Group, Mesh, MeshBasicMaterial, MeshStandardMaterial, Object3D, SphereGeometry, Vector3,
} from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// Paint each solid with vertex colours, then batch everything that moves together.
// The whole static block, including its windows and trees, is one draw call.
export function model() {
  const pieces = [];
  const shadows = [];
  const place = (shape, paint, x, y, z) => {
    const part = new Object3D();
    part.position.set(x, y, z);
    const g = shape.index ? shape.toNonIndexed() : shape;
    const color = new Color(paint);
    const colors = new Float32Array(g.attributes.position.count * 3);
    for (let i = 0; i < colors.length; i += 3) color.toArray(colors, i);
    g.setAttribute('color', new Float32BufferAttribute(colors, 3));
    pieces.push({ part, g });
    return part;
  };
  const box = (c, x, y, z, w, h, d, r = 0) => place(
    r ? new RoundedBoxGeometry(w, h, d, r > .14 ? 3 : 1, r) : new BoxGeometry(w, h, d), c, x, y, z);
  const ball = (c, x, y, z, w, h = w, d = w) =>
    place(new SphereGeometry(1, 18, 12).scale(w, h, d), c, x, y, z);
  const cylinder = (c, x, y, z, radius, height, top = radius, sides = 24) =>
    place(new CylinderGeometry(top, radius, height, sides), c, x, y, z);
  const line = (c, from, to, r) => {
    const a = new Vector3(...from);
    const b = new Vector3(...to);
    const center = a.clone().lerp(b, .5);
    const mesh = cylinder(c, ...center.toArray(), r, a.distanceTo(b), r, 8);
    mesh.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), b.sub(a).normalize());
    return mesh;
  };
  const relief = (c, shape, x, y, z, depth, bevel) =>
    place(new ExtrudeGeometry(shape, { depth, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 4, curveSegments: 16 }), c, x, y, z);
  // A small radial contact shadow anchors an object even when dynamic shadows are off.
  function shade(x, y, z, rx, rz, opacity = .29) {
    for (let i = 0; i < 24; i++) {
      shadows.push(x, y, z, opacity);
      for (const step of [i + 1, i]) {
        const angle = step * Math.PI / 12;
        shadows.push(x + rx * Math.cos(angle), y, z + rz * Math.sin(angle), 0);
      }
    }
  }
  function finish() {
    const group = new Group();
    const merged = mergeGeometries(pieces.map(({ part, g }) => {
      part.updateMatrix();
      return g.applyMatrix4(part.matrix);
    }));
    const object = new Mesh(merged, new MeshStandardMaterial({ vertexColors: true, roughness: .73 }));
    object.castShadow = object.receiveShadow = true;
    group.add(object);
    if (shadows.length) {
      const points = [], colors = [];
      for (let i = 0; i < shadows.length; i += 4) {
        points.push(...shadows.slice(i, i + 3));
        colors.push(.013, .045, .055, shadows[i + 3]);
      }
      const mesh = new BufferGeometry();
      mesh.setAttribute('position', new Float32BufferAttribute(points, 3));
      mesh.setAttribute('color', new Float32BufferAttribute(colors, 4));
      group.add(new Mesh(mesh, new MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false })));
    }
    pieces.length = shadows.length = 0;
    return group;
  }
  return { box, ball, cylinder, line, shade, relief, finish };
}
