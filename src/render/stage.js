// Renderer, lights, sky, the tabletop and post-processing. One Stage lives for
// the whole session; arenas restyle it through applyTheme().
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';

const SKY_VERT = `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`;
const SKY_FRAG = `varying vec3 vDir; uniform vec3 top; uniform vec3 mid; uniform vec3 bottom;
void main(){ float h = vDir.y; vec3 c = h > 0.0 ? mix(mid, top, pow(h, 0.6)) : mix(mid, bottom, pow(-h, 0.5)); gl_FragColor = vec4(c, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export class Stage {
  constructor(canvas) {
    this.canvas = canvas;
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer = renderer;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(42, 1, 0.3, 400);

    const pmrem = new THREE.PMREMGenerator(renderer);
    this.envTexture = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();
    this.scene.environment = this.envTexture;

    this.sky = new THREE.Mesh(
      new THREE.SphereGeometry(180, 32, 16),
      new THREE.ShaderMaterial({
        vertexShader: SKY_VERT, fragmentShader: SKY_FRAG, side: THREE.BackSide, depthWrite: false, fog: false,
        uniforms: { top: { value: new THREE.Color() }, mid: { value: new THREE.Color() }, bottom: { value: new THREE.Color() } },
      }));
    this.sky.renderOrder = -10;
    this.scene.add(this.sky);

    this.hemi = new THREE.HemisphereLight('#ffffff', '#806040', 0.6);
    this.scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight('#ffffff', 2.6);
    this.sun.castShadow = true;
    const sc = this.sun.shadow.camera;
    sc.left = -21; sc.right = 21; sc.top = 20; sc.bottom = -20; sc.near = 2; sc.far = 90;
    sc.updateProjectionMatrix();
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.03;
    this.sun.shadow.radius = 3;
    this.scene.add(this.sun, this.sun.target);
    this.fill = new THREE.DirectionalLight('#bcd7ff', 0.5);
    this.fill.position.set(-12, 9, -10);
    this.scene.add(this.fill);

    this.themeGroup = new THREE.Group();
    this.scene.add(this.themeGroup);
    this.themeDisposables = [];
    this.animated = [];

    this.quality = 'high';
    this.composer = null;
    this.frameTimes = [];
    this.autoDowngrade = true;
    this.onQualityChange = null;
    this.resize();
    addEventListener('resize', () => this.resize());
  }

  static defaultQuality() {
    const touch = matchMedia('(pointer: coarse)').matches;
    return touch ? 'medium' : 'high';
  }

  setQuality(q) {
    this.quality = q;
    const r = this.renderer;
    this.sun.shadow.mapSize.setScalar(q === 'low' ? 1024 : 2048);
    this.sun.shadow.map?.dispose();
    this.sun.shadow.map = null;
    if (this.composer) {
      this.composer.dispose();
      this.gtao?.dispose?.();
      this.composer = null;
    }
    if (q === 'high') {
      const size = r.getDrawingBufferSize(new THREE.Vector2());
      const rt = new THREE.WebGLRenderTarget(size.x, size.y, { samples: 4, type: THREE.HalfFloatType });
      const c = new EffectComposer(r, rt);
      c.addPass(new RenderPass(this.scene, this.camera));
      const gtao = new GTAOPass(this.scene, this.camera, size.x, size.y);
      gtao.updateGtaoMaterial({ radius: 0.7, distanceExponent: 1.2, thickness: 1.2, scale: 1.25, samples: 10 });
      gtao.blendIntensity = 0.85;
      c.addPass(gtao);
      this.gtao = gtao;
      this.bloom = new UnrealBloomPass(new THREE.Vector2(size.x / 2, size.y / 2), this.theme?.bloom ?? 0.22, 0.55, 1.05);
      c.addPass(this.bloom);
      c.addPass(new OutputPass());
      this.composer = c;
    }
    this.resize();
  }

  resize() {
    const w = this.canvas.clientWidth || innerWidth;
    const h = this.canvas.clientHeight || innerHeight;
    const cap = this.quality === 'low' ? 1.25 : 2;
    const pr = Math.min(devicePixelRatio || 1, cap);
    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    // Portrait phones get a wider lens; the camera rig then picks the distance
    // that fits the level between the HUD and the ball tray.
    this.camera.fov = w < h ? 52 : 36;
    this.camera.clearViewOffset();
    this.camera.updateProjectionMatrix();
    if (this.composer) {
      this.composer.setPixelRatio(pr);
      this.composer.setSize(w, h);
    }
    this.width = w;
    this.height = h;
  }

  clearTheme() {
    for (const d of this.themeDisposables) d.dispose();
    this.themeDisposables = [];
    this.animated = [];
    this.themeGroup.clear();
  }

  track(x) {
    this.themeDisposables.push(x);
    return x;
  }

  applyTheme(theme, lib) {
    this.clearTheme();
    this.theme = theme;
    const u = this.sky.material.uniforms;
    u.top.value.set(theme.sky[0]);
    u.mid.value.set(theme.sky[1]);
    u.bottom.value.set(theme.sky[2] ?? theme.sky[1]);
    this.hemi.color.set(theme.hemi?.[0] ?? '#ffffff');
    this.hemi.groundColor.set(theme.hemi?.[1] ?? '#806040');
    this.hemi.intensity = (theme.hemi?.[2] ?? 0.55) * 0.62;
    this.sun.color.set(theme.sun?.color ?? '#fff4e0');
    this.sun.intensity = (theme.sun?.intensity ?? 2.6) * 1.2;
    this.sun.position.set(...(theme.sun?.pos ?? [-10, 24, 16]));
    this.fill.color.set(theme.fill ?? '#bcd7ff');
    this.fill.intensity = theme.fillIntensity ?? 0.5;
    this.scene.environmentIntensity = theme.env ?? 0.42;
    this.renderer.toneMappingExposure = theme.exposure ?? 0.98;
    if (this.bloom) this.bloom.strength = theme.bloom ?? 0.22;

    this.sun.target.position.set(0, 2, 0);
    this.scene.fog = new THREE.Fog(theme.sky[1], 70, 190);

    // Ground: one big plane, with a lighter play area the level stands on.
    const g = theme.ground ?? {};
    let map = null;
    if (g.tex) {
      map = this.track(lib.texture(g.tex).clone());
      map.wrapS = map.wrapT = THREE.RepeatWrapping;
      map.repeat.set(60, 60);
      map.needsUpdate = true;
    }
    const ground = new THREE.Mesh(
      this.track(new THREE.PlaneGeometry(420, 420)),
      this.track(new THREE.MeshStandardMaterial({ color: g.color ?? '#8fcf6a', map, roughness: 1 })));
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    this.themeGroup.add(ground);

    const pad = new THREE.Mesh(
      this.track(new THREE.PlaneGeometry(34, 30)),
      this.track(new THREE.MeshStandardMaterial({ color: theme.pad ?? '#b9d99a', roughness: 1, transparent: true, opacity: 0.55 })));
    pad.rotation.x = -Math.PI / 2;
    pad.position.set(0, 0.012, 1);
    pad.receiveShadow = true;
    this.themeGroup.add(pad);

    // Soft hills on the horizon.
    const hills = theme.hills ?? ['#7fc266', '#69b257'];
    const hillGeo = this.track(new THREE.SphereGeometry(1, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2));
    let seed = 7;
    const r = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
    for (let i = 0; i < 9; i++) {
      const mat = this.track(new THREE.MeshStandardMaterial({ color: hills[i % hills.length], roughness: 1 }));
      const h = new THREE.Mesh(hillGeo, mat);
      const rad = 18 + r() * 22;
      h.scale.set(rad, 5 + r() * 9, rad * 0.8);
      h.position.set(-110 + i * 27 + r() * 10, -0.5, -52 - r() * 36);
      this.themeGroup.add(h);
    }
    // A few drifting clouds.
    if (theme.clouds !== false) {
      const cg = this.track(new THREE.SphereGeometry(1, 12, 8));
      const cm = this.track(new THREE.MeshBasicMaterial({ color: theme.cloud ?? '#ffffff', transparent: true, opacity: 0.85, fog: false }));
      const clouds = new THREE.Group();
      for (let i = 0; i < 7; i++) {
        const c = new THREE.Group();
        for (let k = 0; k < 4; k++) {
          const b = new THREE.Mesh(cg, cm);
          b.scale.set(4 + r() * 4, 1.6 + r() * 1.4, 2.5);
          b.position.set((k - 1.5) * 4, r() * 1.2, r() * 2);
          c.add(b);
        }
        c.position.set(-90 + i * 30 + r() * 12, 26 + r() * 16, -70 - r() * 30);
        clouds.add(c);
      }
      this.themeGroup.add(clouds);
      this.animated.push((t) => { clouds.position.x = Math.sin(t * 0.02) * 14; });
    }
  }

  render(dt, time) {
    for (const a of this.animated) a(time);
    if (this.composer) this.composer.render(dt);
    else this.renderer.render(this.scene, this.camera);

    // Step down a quality level if the device cannot hold a playable frame rate.
    if (this.autoDowngrade && this.quality !== 'low') {
      this.frameTimes.push(dt);
      if (this.frameTimes.length >= 150) {
        const avg = this.frameTimes.reduce((a, b) => a + b, 0) / this.frameTimes.length;
        this.frameTimes = [];
        if (avg > 1 / 30) {
          const next = this.quality === 'high' ? 'medium' : 'low';
          this.setQuality(next);
          this.onQualityChange?.(next, true);
        }
      }
    }
  }
}
