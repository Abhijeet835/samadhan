import {
  DirectionalLight, HemisphereLight, OrthographicCamera, PCFSoftShadowMap, Scene, WebGLRenderer,
} from 'three';
import { neighbourhood, pin, vehicle } from './town';

export function createStage(canvas) {
  const context = canvas.getContext('webgl2', { alpha: true, antialias: true, powerPreference: 'low-power' });
  if (!context) return null;
  const renderer = new WebGLRenderer({ canvas, context, alpha: true, antialias: true });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false;
  const scene = new Scene();
  const light = new DirectionalLight('#fff3d7', 2.42);
  light.position.set(-6, 12, 7);
  light.castShadow = true;
  Object.assign(light.shadow.camera, { left: -8, right: 8, bottom: -8, top: 8, near: 2, far: 28 });
  light.shadow.mapSize.set(1024,1024);
  light.shadow.bias = -.00035;
  light.shadow.normalBias = .024;
  const fill = new DirectionalLight('#c0ebff', .77);
  fill.position.set(5, 6, -6);
  scene.add(light, fill, new HemisphereLight('#fffdf3', '#ffddde', 1.58));
  const camera = new OrthographicCamera(-7.46, 7.46, 5.47, -5.47, 1, 60);
  const marker = pin();
  const auto = vehicle(true), car = vehicle(false);
  car.rotation.y = -Math.PI / 2;
  // Only fixed geometry participates in the shadow map, so it can be baked once.
  for (const actor of [marker, auto, car]) actor.children[0].castShadow = false;
  scene.add(neighbourhood(), marker, auto, car);
  renderer.shadowMap.needsUpdate = true;
  function resize() {
    const width = Math.min(1440, Math.max(1, canvas.clientWidth) * Math.min(2, Math.max(1.35, window.devicePixelRatio || 1)));
    renderer.setSize(Math.round(width), Math.round(width * .733), false);
  }
  function draw(t = 0, dx = 0, dy = 0) {
    const yaw = .625 + dx;
    const elevation = .495 + dy;
    const reach = Math.cos(elevation) * 23;
    camera.position.set(Math.sin(yaw) * reach, 1.41 + Math.sin(elevation) * 23, Math.cos(yaw) * reach);
    camera.lookAt(0, 1.41, 0);
    marker.position.set(1.18, 5.16 + .121 * Math.sin(t * 1.9), .46);
    marker.rotation.set(-.11, yaw - .24 + Math.sin(t * 1.4) * .115, -.085, 'YXZ');
    // One shared cycle keeps both lanes clear. The car yields to the rickshaw.
    const phase = (t + 1.5) % 14;
    const approach = Math.min(1, phase / 4.5);
    const crossing = Math.max(0, (phase - 8.25) / 5.75);
    auto.position.set(-4.7 + ((t + 3.5) % 14) * 9.4 / 14, 0, .873);
    car.position.set(.87, 0, -3.88 + 2.65 * approach * (2 - approach) + 5.11 * crossing ** 1.28);
    // Scale down at the edges so the vehicles stay on the model.
    auto.scale.setScalar(Math.min(1, (4.7 - Math.abs(auto.position.x)) * 2.3));
    car.scale.setScalar(Math.min(1, (3.88 - Math.abs(car.position.z)) * 2.3));
    renderer.render(scene, camera);
  }
  resize();
  return {
    draw, resize,
    dispose() {
      scene.traverse(o => {
        o.geometry?.dispose();
        o.material?.dispose();
      });
      light.shadow.dispose();
      renderer.dispose();
    },
  };
}
