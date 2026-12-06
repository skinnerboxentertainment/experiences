import * as THREE from 'three';

/**
 * Gem clicker's shaders and scene dressing. Everything here is driven by shared uniforms
 * (see `Look`): `uIntensity` runs from 0 (playing badly) to 1 (Overdrive), so the world
 * comes alive as the player does well. All of it is generated in code; nothing is downloaded.
 */
export interface Look {
  uIntensity: { value: number };
  uOverdrive: { value: number };
  uPulse: { value: number };
  uTime: { value: number };
}

const additive = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending } as const;

// --- The gem --------------------------------------------------------------------------

/** A dark jewel-box sky with a few hot lights that circle slowly: what the facets reflect. */
const GEM_ENV = /* glsl */ `
vec3 gemEnv(vec3 d, float t) {
  vec3 col = mix(vec3(0.01, 0.01, 0.03), vec3(0.10, 0.07, 0.20), smoothstep(-0.2, 0.7, d.y));
  vec3 k1 = normalize(vec3(cos(t), 0.55, sin(t)));
  vec3 k2 = normalize(vec3(cos(t + 2.4), -0.2, sin(t + 2.4)));
  vec3 k3 = normalize(vec3(cos(t + 4.2), 0.9, sin(t + 4.2)));
  col += vec3(1.0, 0.95, 0.85) * smoothstep(0.93, 0.985, dot(d, k1)) * 3.0;
  col += vec3(0.7, 0.85, 1.0) * smoothstep(0.90, 0.98, dot(d, k2)) * 2.0;
  col += vec3(1.0) * smoothstep(0.96, 0.995, dot(d, k3)) * 4.0;
  return col;
}
vec3 gemInner(vec3 V, vec3 N, vec3 Nw, float ior, float t) {
  vec3 inside = inverseTransformDirection(refract(-V, N, 1.0 / ior), viewMatrix);
  return gemEnv(reflect(inside, Nw), t + 1.7);
}
`;

/**
 * Turns a flat-shaded, vertex-coloured MeshStandardMaterial into the gem. Cold, it is dull
 * grey glass. As intensity rises its colour returns, its facets reflect moving lights and
 * show deep colour inside, single faces sparkle and veins of energy flow through it. In
 * Overdrive the inside splits into rainbow fire.
 */
export function gemShader(material: THREE.MeshStandardMaterial, look: Look): void {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, look);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vObjPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvObjPos = transformed;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uIntensity;
        uniform float uOverdrive;
        uniform float uPulse;
        uniform float uTime;
        varying vec3 vObjPos;
        ${GEM_ENV}`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float grey = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
        diffuseColor.rgb = mix(vec3(grey) * 0.7, diffuseColor.rgb, 0.25 + 0.75 * uIntensity);
        // The glow below is tinted by this; the lit surface itself fades as the stone heats,
        // so a hot gem shows its depth and colour rather than a white, lamp-lit face.
        vec3 gemTint = diffuseColor.rgb;
        diffuseColor.rgb *= 1.0 - 0.65 * smoothstep(0.1, 0.7, uIntensity);`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        vec3 V = normalize(vViewPosition);
        vec3 N = normal;
        vec3 Nw = inverseTransformDirection(N, viewMatrix);
        float facing = abs(dot(N, V));
        float shine = smoothstep(0.08, 0.6, uIntensity);
        float lightT = uTime * (0.15 + 0.6 * uOverdrive);

        // Reflections of the circling lights, strongest at grazing angles.
        vec3 rW = inverseTransformDirection(reflect(-V, N), viewMatrix);
        float F = 0.08 + 0.92 * pow(1.0 - facing, 5.0);
        vec3 refl = gemEnv(rW, lightT) * F;

        // Light bent into the stone and back out, tinted by the facet's colour; in
        // Overdrive each colour bends by a different amount, splitting into fire.
        vec3 inner = gemInner(V, N, Nw, 2.42, lightT) * gemTint * 1.6;
        vec3 fire = vec3(
          gemInner(V, N, Nw, 2.30, lightT).r,
          gemInner(V, N, Nw, 2.42, lightT).g,
          gemInner(V, N, Nw, 2.56, lightT).b) * mix(gemTint, vec3(1.0), 0.6) * 1.5;
        inner = mix(inner, fire, uOverdrive * 0.85) * (1.0 - F);
        totalEmissiveRadiance += (refl + inner) * shine;

        // A hard, bright rim on each facet.
        float rim = pow(1.0 - facing, 2.0);
        totalEmissiveRadiance += mix(gemTint, vec3(1.0), 0.3) * smoothstep(0.35, 0.8, rim) * (0.1 + 0.5 * uIntensity);
        totalEmissiveRadiance += gemTint * (0.15 * uIntensity + uPulse);

        // Sparkle: single faces flash, more of them the better the play. A face is known by
        // its normal in the gem's own space, so the choice holds steady as it turns.
        vec3 objN = normalize(cross(dFdx(vObjPos), dFdy(vObjPos)));
        float faceId = fract(sin(dot(floor(objN * 3.0 + 0.5), vec3(12.9898, 78.233, 37.719))) * 43758.5453);
        float twinkle = pow(0.5 + 0.5 * sin(uTime * (2.0 + faceId * 3.0) + faceId * 40.0), 16.0);
        float glint = pow(max(dot(rW, normalize(vec3(cos(lightT * 2.0), 0.7, sin(lightT * 2.0)))), 0.0), 24.0);
        float lit = step(1.0 - (0.1 + 0.75 * uIntensity), faceId);
        totalEmissiveRadiance += vec3(twinkle * 0.8 + glint * 1.5) * lit * shine + vec3(uPulse * twinkle);

        // Veins of energy flowing through the stone once it is resonating.
        vec3 p = vObjPos * 2.2;
        float n = sin(dot(p, vec3(1.7, 0.9, -1.3)) * 3.0 + uTime * 1.1) * sin(dot(p, vec3(-0.8, 1.6, 1.1)) * 3.4 - uTime * 0.8)
          + 0.5 * sin(dot(p, vec3(1.1, -1.4, 0.7)) * 5.0 + uTime * 1.7);
        float veins = pow(1.0 - min(1.0, abs(n)), 10.0);
        totalEmissiveRadiance += gemTint * veins * smoothstep(0.5, 0.9, uIntensity) * (0.9 + 3.0 * uPulse + uOverdrive);

        // Soft limit: squeeze highlights rather than clip them, so colour survives in Overdrive.
        float peak = max(max(totalEmissiveRadiance.r, totalEmissiveRadiance.g), totalEmissiveRadiance.b);
        totalEmissiveRadiance *= 1.1 / (1.0 + peak);`,
      );
  };
}

// --- Beams ----------------------------------------------------------------------------

export interface Beams {
  readonly mesh: THREE.Mesh;
  /** Sets where beam `index` runs, in world space. */
  setEnds(index: number, from: THREE.Vector3, to: THREE.Vector3): void;
  /** Brightness of beam `index`, 0 to 1. */
  setStrength(index: number, strength: number): void;
  /** How strongly energy pulses run along the beams, 0 to 1. */
  readonly flow: { value: number };
}

/**
 * Thick, glowing beams: flat ribbons that always face the camera, with a hot core, soft
 * edges, tapered ends and pulses of energy running from `from` to `to`. One draw call for
 * all of them, and no per-frame geometry: the ends live in uniforms.
 */
export function createBeams(colors: readonly number[], width: number, look: Look, segments = 8): Beams {
  const count = colors.length;
  const t: number[] = [];
  const side: number[] = [];
  const beam: number[] = [];
  const index: number[] = [];
  for (let b = 0; b < count; b++) {
    const base = b * (segments + 1) * 2;
    for (let s = 0; s <= segments; s++) {
      for (const edge of [-1, 1]) {
        t.push(s / segments);
        side.push(edge);
        beam.push(b);
      }
      if (s < segments) {
        const i = base + s * 2;
        index.push(i, i + 1, i + 2, i + 1, i + 3, i + 2);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  // Positions are computed in the vertex shader; this attribute only sets the vertex count.
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(t.length * 3), 3));
  geometry.setAttribute('aT', new THREE.Float32BufferAttribute(t, 1));
  geometry.setAttribute('aSide', new THREE.Float32BufferAttribute(side, 1));
  geometry.setAttribute('aBeam', new THREE.Float32BufferAttribute(beam, 1));
  geometry.setIndex(index);

  const uniforms = {
    uTime: look.uTime,
    uIntensity: look.uIntensity,
    uFlow: { value: 0 },
    uWidth: { value: width },
    uFrom: { value: colors.map(() => new THREE.Vector3()) },
    uTo: { value: colors.map(() => new THREE.Vector3()) },
    uColor: { value: colors.map((color) => new THREE.Color(color)) },
    uStrength: { value: colors.map(() => 0) },
  };
  const material = new THREE.ShaderMaterial({
    ...additive,
    side: THREE.DoubleSide,
    uniforms,
    defines: { BEAMS: count },
    vertexShader: /* glsl */ `
      attribute float aT;
      attribute float aSide;
      attribute float aBeam;
      uniform vec3 uFrom[BEAMS];
      uniform vec3 uTo[BEAMS];
      uniform vec3 uColor[BEAMS];
      uniform float uStrength[BEAMS];
      uniform float uWidth;
      varying float vT;
      varying float vSide;
      varying vec3 vColor;
      varying float vStrength;
      void main() {
        int b = int(aBeam + 0.5);
        vec3 a = uFrom[b];
        vec3 z = uTo[b];
        vec3 p = mix(a, z, aT);
        vec3 across = normalize(cross(z - a + vec3(1e-5), cameraPosition - p));
        float taper = 0.35 + 0.65 * sin(3.14159 * aT);
        p += across * aSide * uWidth * taper * (0.6 + 0.4 * uStrength[b]);
        vT = aT;
        vSide = aSide;
        vColor = uColor[b];
        vStrength = uStrength[b];
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uFlow;
      uniform float uIntensity;
      varying float vT;
      varying float vSide;
      varying vec3 vColor;
      varying float vStrength;
      void main() {
        float core = pow(1.0 - abs(vSide), 2.0);
        float hot = pow(1.0 - abs(vSide), 8.0);
        float pulse = pow(0.5 + 0.5 * sin((vT * 3.0 - uTime * (1.5 + 2.0 * uIntensity)) * 6.2832), 6.0) * uFlow;
        vec3 col = vColor * core * (0.55 + 1.5 * pulse) + vec3(hot * (0.25 + pulse));
        gl_FragColor = vec4(col * vStrength, 1.0);
      }`,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  return {
    mesh,
    flow: uniforms.uFlow,
    setEnds(i, from, to) {
      uniforms.uFrom.value[i]?.copy(from);
      uniforms.uTo.value[i]?.copy(to);
    },
    setStrength(i, strength) {
      uniforms.uStrength.value[i] = strength;
    },
  };
}

// --- Force field ----------------------------------------------------------------------

export interface ForceField {
  readonly mesh: THREE.Mesh;
  /** Sets off a ripple from a point on (or toward) the shell. */
  ripple(at: THREE.Vector3): void;
  update(dt: number): void;
}

const RIPPLES = 3;

/**
 * The cage's faces as a faint force field: a glowing rim and a fine lattice that fade in with
 * intensity, and ripples that run out across the shell from where the player taps.
 */
export function createForceField(radius: number, look: Look): ForceField {
  const ripples = Array.from({ length: RIPPLES }, () => new THREE.Vector4(0, 0, 0, 1));
  const uniforms = { uIntensity: look.uIntensity, uOverdrive: look.uOverdrive, uTime: look.uTime, uRipples: { value: ripples } };
  let next = 0;
  const mesh = new THREE.Mesh(
    new THREE.OctahedronGeometry(radius),
    new THREE.ShaderMaterial({
      ...additive,
      uniforms,
      defines: { RIPPLES },
      vertexShader: /* glsl */ `
        varying vec3 vWorld;
        void main() {
          vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
          gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform float uIntensity;
        uniform float uOverdrive;
        uniform float uTime;
        uniform vec4 uRipples[RIPPLES];
        varying vec3 vWorld;
        void main() {
          vec3 N = normalize(cross(dFdx(vWorld), dFdy(vWorld)));
          vec3 V = normalize(cameraPosition - vWorld);
          float fres = pow(1.0 - abs(dot(N, V)), 3.0);
          vec3 q = abs(fract(vWorld * 3.0 + uTime * 0.05) - 0.5);
          float lattice = smoothstep(0.44, 0.5, max(q.x, max(q.y, q.z)));
          float ring = 0.0;
          for (int i = 0; i < RIPPLES; i++) {
            float age = uRipples[i].w;
            float d = distance(vWorld, uRipples[i].xyz);
            ring += exp(-pow((d - age * 4.0) * 5.0, 2.0)) * (1.0 - age);
          }
          vec3 cool = vec3(0.35, 0.5, 1.0);
          vec3 warm = vec3(0.8, 0.5, 1.0);
          vec3 col = mix(cool, warm, uIntensity) + uOverdrive * vec3(0.4, 0.3, 0.0);
          float field = uIntensity * uIntensity;
          gl_FragColor = vec4(col * ((fres * 0.3 + lattice * fres * 0.7) * field + ring * 0.6), 1.0);
        }`,
    }),
  );
  return {
    mesh,
    ripple(at) {
      const slot = ripples[next];
      next = (next + 1) % RIPPLES;
      if (!slot) return;
      const onShell = at.clone().normalize().multiplyScalar(radius);
      slot.set(onShell.x, onShell.y, onShell.z, 0);
    },
    update(dt) {
      let rippling = false;
      for (const slot of ripples) {
        slot.w = Math.min(1, slot.w + dt * 1.4);
        if (slot.w < 1) rippling = true;
      }
      // Cold and still it draws nothing, so skip drawing it at all.
      mesh.visible = rippling || look.uIntensity.value > 0.03;
    },
  };
}

// --- Background -----------------------------------------------------------------------

/** Tileable value noise with a few octaves, in two channels, made once at startup. */
function noiseTexture(size = 128): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4);
  const hash = (x: number, y: number, period: number, seed: number): number => {
    const h = Math.sin(((x % period) + period) % period * 127.1 + (((y % period) + period) % period) * 311.7 + seed) * 43758.5453;
    return h - Math.floor(h);
  };
  const smooth = (v: number): number => v * v * (3 - 2 * v);
  const valueNoise = (u: number, v: number, period: number, seed: number): number => {
    const x = u * period;
    const y = v * period;
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    const fx = smooth(x - x0);
    const fy = smooth(y - y0);
    const a = hash(x0, y0, period, seed);
    const b = hash(x0 + 1, y0, period, seed);
    const c = hash(x0, y0 + 1, period, seed);
    const d = hash(x0 + 1, y0 + 1, period, seed);
    return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
  };
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      for (let channel = 0; channel < 2; channel++) {
        let sum = 0;
        let amp = 0.5;
        for (const period of [4, 8, 16, 32]) {
          sum += valueNoise(u, v, period, channel * 17.3) * amp;
          amp *= 0.5;
        }
        data[(y * size + x) * 4 + channel] = Math.round(sum * 255);
      }
      data[(y * size + x) * 4 + 3] = 255;
    }
  }
  const texture = new THREE.DataTexture(data, size, size);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = texture.minFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

/** A slowly drifting nebula on a sphere around the scene, waking up with intensity. */
export function createNebula(look: Look, radius = 60): THREE.Mesh {
  const mesh = new THREE.Mesh(
    new THREE.SphereGeometry(radius, 32, 16),
    new THREE.ShaderMaterial({
      ...additive,
      side: THREE.BackSide,
      depthTest: false,
      uniforms: { uNoise: { value: noiseTexture() }, uIntensity: look.uIntensity, uOverdrive: look.uOverdrive, uTime: look.uTime },
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = position;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D uNoise;
        uniform float uIntensity;
        uniform float uOverdrive;
        uniform float uTime;
        varying vec3 vDir;
        void main() {
          vec3 d = normalize(vDir);
          vec2 uv = vec2(atan(d.z, d.x) / 6.2832 + 0.5, asin(d.y) / 3.14159 + 0.5);
          float speed = 1.0 + 6.0 * uOverdrive;
          float a = texture2D(uNoise, uv * vec2(2.0, 1.0) + vec2(uTime * 0.004 * speed, 0.0)).r;
          float b = texture2D(uNoise, uv * vec2(3.0, 1.5) - vec2(uTime * 0.006 * speed, uTime * 0.002)).g;
          float cloud = smoothstep(0.35, 0.85, a * 0.6 + b * 0.6);
          vec3 violet = vec3(0.35, 0.15, 0.6);
          vec3 teal = vec3(0.05, 0.35, 0.45);
          vec3 col = mix(teal, violet, b) * cloud;
          // Overdrive turns it to dim gold rather than brightening it: the gem stays the
          // brightest thing on screen.
          col = mix(col, vec3(0.55, 0.36, 0.1) * cloud, uOverdrive * 0.8);
          gl_FragColor = vec4(col * min(0.35, 0.12 + 0.45 * uIntensity), 1.0);
        }`,
    }),
  );
  mesh.renderOrder = -1;
  return mesh;
}

/** Streaks that rush in toward the gem in Overdrive, as if at warp speed. */
export function createWarp(look: Look, count = 300): THREE.LineSegments {
  const positions: number[] = [];
  const seeds: number[] = [];
  const tails: number[] = [];
  const direction = new THREE.Vector3();
  for (let i = 0; i < count; i++) {
    direction.randomDirection();
    const seed = Math.random();
    for (const tail of [0, 1]) {
      positions.push(direction.x, direction.y, direction.z);
      seeds.push(seed);
      tails.push(tail);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('aSeed', new THREE.Float32BufferAttribute(seeds, 1));
  geometry.setAttribute('aTail', new THREE.Float32BufferAttribute(tails, 1));
  const lines = new THREE.LineSegments(
    geometry,
    new THREE.ShaderMaterial({
      ...additive,
      uniforms: { uOverdrive: look.uOverdrive, uTime: look.uTime },
      vertexShader: /* glsl */ `
        attribute float aSeed;
        attribute float aTail;
        uniform float uOverdrive;
        uniform float uTime;
        varying float vFade;
        void main() {
          float travel = fract(aSeed + uTime * 0.6);
          float r = mix(40.0, 6.0, travel) * (1.0 + aTail * 0.18 * uOverdrive);
          vFade = (1.0 - aTail) * smoothstep(0.0, 0.2, travel) * smoothstep(1.0, 0.8, travel);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position * r, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform float uOverdrive;
        varying float vFade;
        void main() {
          gl_FragColor = vec4(vec3(0.75, 0.85, 1.0) * vFade * uOverdrive, 1.0);
        }`,
    }),
  );
  lines.frustumCulled = false;
  return lines;
}

// --- Shockwave ------------------------------------------------------------------------

export interface Shockwave {
  readonly mesh: THREE.Mesh;
  /** 0 to 1 over the ring's life; tween this. */
  readonly progress: { value: number };
  readonly color: { value: THREE.Color };
}

/** A soft double ring that expands and fades: for perfect taps, locks and Overdrive. */
export function createShockwave(): Shockwave {
  const uniforms = { uProgress: { value: 1 }, uColor: { value: new THREE.Color() } };
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(2, 2),
    new THREE.ShaderMaterial({
      ...additive,
      side: THREE.DoubleSide,
      uniforms,
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform float uProgress;
        uniform vec3 uColor;
        varying vec2 vUv;
        void main() {
          float d = length(vUv - 0.5) * 2.0;
          float r = uProgress;
          float a = smoothstep(0.08, 0.0, abs(d - r)) + 0.5 * smoothstep(0.05, 0.0, abs(d - r * 0.7));
          gl_FragColor = vec4((uColor + 0.3) * a * (1.0 - r), 1.0);
        }`,
    }),
  );
  return { mesh, progress: uniforms.uProgress, color: uniforms.uColor };
}

// --- Vignette -------------------------------------------------------------------------

/**
 * Darkens the screen's edges, drawn over the scene. `strength` 0 to 1. Pulls the eye to
 * the gem in Overdrive, when everything else is busiest.
 */
export function createVignette(): { readonly mesh: THREE.Mesh; readonly strength: { value: number } } {
  const strength = { value: 0 };
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(2, 2),
    new THREE.ShaderMaterial({
      transparent: true,
      depthTest: false,
      depthWrite: false,
      uniforms: { uStrength: strength },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = vec4(position.xy, 0.0, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform float uStrength;
        varying vec2 vUv;
        void main() {
          float d = length((vUv - 0.5) * vec2(1.0, 1.15)) * 2.0;
          gl_FragColor = vec4(0.0, 0.0, 0.0, smoothstep(0.45, 1.25, d) * uStrength);
        }`,
    }),
  );
  mesh.frustumCulled = false;
  mesh.renderOrder = 20;
  return { mesh, strength };
}

// --- Approach ring --------------------------------------------------------------------

export interface ApproachRing {
  readonly mesh: THREE.Mesh;
  /** World radius of the ring; the line keeps a constant world width as it shrinks. */
  setRadius(radius: number): void;
  readonly color: { value: THREE.Color };
  readonly opacity: { value: number };
}

/**
 * The beat, seen coming: a thin ring that closes on its target and meets it exactly on
 * the beat, so a thumb can land with it rather than react after it. Turn it to face the
 * camera each frame.
 */
export function createApproachRing(): ApproachRing {
  const uniforms = { uColor: { value: new THREE.Color() }, uOpacity: { value: 0 }, uWidth: { value: 0.05 } };
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(2, 2),
    new THREE.ShaderMaterial({
      ...additive,
      depthTest: false,
      side: THREE.DoubleSide,
      uniforms,
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        uniform float uOpacity;
        uniform float uWidth;
        varying vec2 vUv;
        void main() {
          float d = length(vUv - 0.5) * 2.0;
          float line = smoothstep(uWidth, 0.0, abs(d - 0.9));
          gl_FragColor = vec4((uColor + 0.25) * line * uOpacity, 1.0);
        }`,
    }),
  );
  mesh.renderOrder = 9;
  mesh.frustumCulled = false;
  return {
    mesh,
    color: uniforms.uColor,
    opacity: uniforms.uOpacity,
    setRadius(radius) {
      const scale = Math.max(0.01, radius / 0.9);
      mesh.scale.setScalar(scale);
      uniforms.uWidth.value = 0.045 / scale;
    },
  };
}
