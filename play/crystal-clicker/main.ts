import * as THREE from 'three';
import { createExperience, ease, formatNumber } from '../../engine/index.js';

const UPGRADES = [
  { field: 'picks', title: 'Sharper pick', detail: '+1 shard per tap', baseCost: 10, growth: 1.5 },
  { field: 'drones', title: 'Mining drone', detail: '+1 shard per second', baseCost: 25, growth: 1.6 },
] as const;

function cost(upgrade: (typeof UPGRADES)[number], owned: number): number {
  return Math.floor(upgrade.baseCost * upgrade.growth ** owned);
}

const app = createExperience({ storageKey: 'crystal-clicker', background: 0x0d0f1a });
app.scene.add(new THREE.HemisphereLight(0xbfd4ff, 0x1a1030, 2));
const sun = new THREE.DirectionalLight(0xffffff, 2);
sun.position.set(3, 5, 2);
app.scene.add(sun);

const crystal = new THREE.Mesh(
  new THREE.OctahedronGeometry(1.4),
  new THREE.MeshStandardMaterial({ color: 0x7ad7ff, emissive: 0x103a55, flatShading: true }),
);
app.scene.add(crystal);

const controls = app.controls({ move: 'none', look: 'drag' });
const rig = app.orbitRig({
  target: crystal.position,
  distance: 7,
  pitch: 0.3,
  minDistance: 4,
  maxDistance: 12,
});
const save = app.save({ shards: 0, picks: 0, drones: 0 });

const shards = app.hud.stat('Shards');
const perTap = app.hud.stat('Per tap');
const perSecond = app.hud.stat('Per second');
const shop = app.hud.sheet('Upgrades');
const items = UPGRADES.map((upgrade) =>
  shop.item({
    title: upgrade.title,
    detail: upgrade.detail,
    action: '',
    onPress() {
      const price = cost(upgrade, save.data[upgrade.field]);
      if (save.data.shards < price) {
        app.sound('error');
        return;
      }
      save.data.shards -= price;
      save.data[upgrade.field] += 1;
      save.save();
      app.sound('powerup');
      app.burst(crystal.position, { color: 0xffe066, count: 40, speed: 6 });
    },
  }),
);

controls.onTap((tap) => {
  const hit = app.pick(tap, [crystal]);
  if (!hit) return;
  const gain = 1 + save.data.picks;
  save.data.shards += gain;
  app.sound('blip', { pitch: 0.9 + Math.random() * 0.3 });
  app.burst(hit.point, { color: 0x7ad7ff, count: 10, speed: 3, life: 0.4 });
  app.popup(`+${formatNumber(gain)}`, hit.point, { color: '#7ad7ff' });
  app.vibrate(10);
  crystal.scale.setScalar(1.15);
  app.tweens.to(crystal.scale, { x: 1, y: 1, z: 1 }, { duration: 0.3, ease: ease.backOut });
});

app.onUpdate((dt) => {
  save.data.shards += save.data.drones * dt;

  rig.yaw += dt * 0.15;
  rig.drive(controls);
  crystal.rotation.y += dt * 0.4;

  shards.set(Math.floor(save.data.shards));
  perTap.set(1 + save.data.picks);
  perSecond.set(save.data.drones);
  UPGRADES.forEach((upgrade, index) => {
    const owned = save.data[upgrade.field];
    const price = cost(upgrade, owned);
    items[index]?.update({
      title: `${upgrade.title} (${owned})`,
      action: formatNumber(price),
      enabled: save.data.shards >= price,
    });
  });
});

app.hud.toast('Tap the crystal', 3000);
app.start();

// Lets a dev-server smoke test read game state from the console.
if (import.meta.env.DEV) Object.assign(window, { demo: { app, controls, rig, crystal, save, shop } });
