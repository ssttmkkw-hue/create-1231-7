// Ball catalogue. Every ball is a real rigid body; the special ones add one
// loud, easy-to-read effect on top. Names and hints live in i18n.js.
//
//   speed  launch speed in m/s (the shot is always fired at full power)
//   smash  multiplier on the jolt a brick feels from this ball
//   keep   share of its speed the ball keeps after smashing a brick
//   shock  radius of the punch a fast hit gives the bricks around it
//   shocks how many times one ball can do that
//   punch  how heavy a piece that punch can still send flying (kg, default 0.2)
//   blast  explosion radius
import * as THREE from 'three';

export const BALLS = {
  classic: { r: 0.4, density: 6, speed: 24, smash: 1, keep: 0.72, shock: 1.15, shocks: 1, look: 'wood', color: '#f3e1c2', accent: '#e2574c', sound: 'wood', trail: '#ffe9c4' },
  heavy: { r: 0.6, density: 7, speed: 21, smash: 1.6, keep: 0.9, shock: 1.6, shocks: 2, punch: 0.7, look: 'metal', color: '#5d6672', accent: '#c9ced6', sound: 'metal', trail: '#b8c2d0' },
  split: { r: 0.32, density: 6, speed: 24, smash: 1, keep: 0.6, shock: 0.75, shocks: 1, punch: 0.14, look: 'candy', color: '#7bd65a', accent: '#ffffff', sound: 'plastic', trail: '#b8f09f' },
  bomb: { r: 0.42, density: 4, speed: 23, smash: 1, keep: 0.4, look: 'bomb', color: '#2b2f3a', accent: '#ff5a3c', sound: 'metal', trail: '#ff9d5c', blast: 2.8 },
  cluster: { r: 0.4, density: 4, speed: 23, smash: 1, keep: 0.4, look: 'candy', color: '#ff6fae', accent: '#3a2a55', sound: 'plastic', trail: '#ffb3d4', blast: 1.6 },
  drill: { r: 0.3, density: 9, speed: 27, smash: 8, keep: 0.94, punch: 0.2, look: 'metal', color: '#f2a531', accent: '#3b3f4a', sound: 'metal', trail: '#ffd27a', pierce: 12 },
  quake: { r: 0.4, density: 5, speed: 23, smash: 1, keep: 0.5, look: 'candy', color: '#a06bff', accent: '#ffe14d', sound: 'plastic', trail: '#cdb3ff' },
  rocket: { r: 0.3, density: 4, speed: 30, smash: 1, keep: 0.4, look: 'candy', color: '#ff4d4d', accent: '#ffffff', sound: 'metal', trail: '#ffd0a0', blast: 2.4, straight: true },
  meteor: { r: 1.0, density: 4.5, speed: 20, smash: 3, keep: 0.96, shock: 2.6, shocks: 2, punch: 1.2, look: 'meteor', color: '#7a4a35', accent: '#ffb347', sound: 'stone', trail: '#ff8a3c' },
  golden: { r: 0.4, density: 6, speed: 24, smash: 1, keep: 0.72, shock: 1.15, shocks: 1, look: 'gold', color: '#ffcf40', accent: '#fff3b0', sound: 'metal', trail: '#ffe58a' },
};

export const BALL_ORDER = ['classic', 'heavy', 'split', 'bomb', 'cluster', 'drill', 'quake', 'rocket', 'golden', 'meteor'];
export const SPECIALS = BALL_ORDER.filter((b) => b !== 'classic');

// One simple pictogram per ball, used on the ball itself, on item crates and
// on the chips in the tray.
export function drawIcon(ctx, id, cx, cy, r, color = '#ffffff') {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.fillStyle = color;
  ctx.strokeStyle = color;
  ctx.lineWidth = r * 0.22;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const dot = (x, y, rr) => { ctx.beginPath(); ctx.arc(x, y, rr, 0, Math.PI * 2); ctx.fill(); };
  switch (id) {
    case 'heavy':
      dot(0, 0, r * 0.78);
      break;
    case 'split':
      dot(0, -r * 0.5, r * 0.36); dot(-r * 0.5, r * 0.4, r * 0.36); dot(r * 0.5, r * 0.4, r * 0.36);
      break;
    case 'bomb':
      dot(-r * 0.1, r * 0.15, r * 0.6);
      ctx.beginPath(); ctx.moveTo(r * 0.3, -r * 0.3); ctx.lineTo(r * 0.62, -r * 0.66); ctx.stroke();
      dot(r * 0.7, -r * 0.75, r * 0.16);
      break;
    case 'cluster':
      for (const [x, y] of [[0, 0], [-0.55, -0.5], [0.55, -0.5], [-0.55, 0.5], [0.55, 0.5]]) dot(x * r, y * r, r * 0.25);
      break;
    case 'drill':
      for (const x of [-0.5, 0.15]) {
        ctx.beginPath(); ctx.moveTo(x * r, -r * 0.6); ctx.lineTo((x + 0.55) * r, 0); ctx.lineTo(x * r, r * 0.6); ctx.stroke();
      }
      break;
    case 'quake':
      for (const y of [-0.4, 0.3]) {
        ctx.beginPath();
        for (let i = 0; i <= 4; i++) ctx.lineTo((-0.8 + i * 0.4) * r, (y + (i % 2 ? 0.3 : 0)) * r);
        ctx.stroke();
      }
      break;
    case 'rocket':
      ctx.beginPath(); ctx.moveTo(0, -r * 0.85); ctx.lineTo(r * 0.5, r * 0.3); ctx.lineTo(r * 0.5, r * 0.75); ctx.lineTo(0, r * 0.45);
      ctx.lineTo(-r * 0.5, r * 0.75); ctx.lineTo(-r * 0.5, r * 0.3); ctx.closePath(); ctx.fill();
      break;
    case 'meteor':
      dot(r * 0.2, r * 0.2, r * 0.5);
      for (const k of [-0.5, 0, 0.5]) {
        ctx.beginPath(); ctx.moveTo((-0.25 + k * 0.5) * r, (-0.25 - k * 0.5) * r); ctx.lineTo((-0.8 + k * 0.5) * r, (-0.8 - k * 0.5) * r); ctx.stroke();
      }
      break;
    case 'golden': {
      ctx.beginPath();
      for (let i = 0; i < 10; i++) {
        const a = -Math.PI / 2 + (i * Math.PI) / 5, rr = i % 2 ? r * 0.38 : r * 0.9;
        ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
      }
      ctx.closePath(); ctx.fill();
      break;
    }
    default:
      ctx.fillRect(-r, -r * 0.2, r * 2, r * 0.4);
  }
  ctx.restore();
}

function ballTexture(def, id) {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const ctx = c.getContext('2d');
  ctx.fillStyle = def.color;
  ctx.fillRect(0, 0, 256, 128);
  if (id === 'meteor') {
    for (let i = 0; i < 40; i++) {
      ctx.fillStyle = i % 3 ? '#5c3524' : def.accent;
      ctx.beginPath(); ctx.arc((i * 73) % 256, (i * 41) % 128, 4 + (i % 5) * 3, 0, 7); ctx.fill();
    }
  } else if (id === 'classic' || id === 'golden') {
    ctx.fillStyle = def.accent;
    ctx.fillRect(0, 52, 256, 24);
  } else {
    for (let i = 0; i < 4; i++) drawIcon(ctx, id, 32 + i * 64, 64, 24, def.accent);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  return t;
}

// Session-wide cache: ball looks are shared by every level.
const matCache = new Map();
export function ballMaterial(id) {
  let m = matCache.get(id);
  if (m) return m;
  const def = BALLS[id];
  const map = ballTexture(def, id);
  switch (def.look) {
    case 'metal':
      m = new THREE.MeshStandardMaterial({ map, roughness: 0.25, metalness: 0.9 });
      break;
    case 'gold':
      m = new THREE.MeshStandardMaterial({ map, roughness: 0.16, metalness: 1, emissive: new THREE.Color('#5a3d00'), emissiveIntensity: 0.6 });
      break;
    case 'bomb':
      m = new THREE.MeshPhysicalMaterial({ map, roughness: 0.35, clearcoat: 0.6, emissiveMap: map, emissive: new THREE.Color('#ff5a3c'), emissiveIntensity: 0.5 });
      break;
    case 'meteor':
      m = new THREE.MeshStandardMaterial({ map, roughness: 0.9, emissiveMap: map, emissive: new THREE.Color('#ff7a2e'), emissiveIntensity: 0.7 });
      break;
    case 'wood':
      m = new THREE.MeshPhysicalMaterial({ map, roughness: 0.4, clearcoat: 0.7, clearcoatRoughness: 0.2 });
      break;
    default:
      m = new THREE.MeshPhysicalMaterial({ map, roughness: 0.22, clearcoat: 1, clearcoatRoughness: 0.1 });
  }
  matCache.set(id, m);
  return m;
}

const geoCache = new Map();
export function ballGeometry(r) {
  const k = r.toFixed(3);
  let g = geoCache.get(k);
  if (!g) {
    g = new THREE.SphereGeometry(r, 36, 24);
    geoCache.set(k, g);
  }
  return g;
}

export function ballMesh(id, r) {
  const m = new THREE.Mesh(ballGeometry(r ?? BALLS[id].r), ballMaterial(id));
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

// Round chip picture for the tray: the ball's colour with its pictogram.
const chipCache = new Map();
export function ballChip(id) {
  let url = chipCache.get(id);
  if (url) return url;
  const d = BALLS[id];
  const c = document.createElement('canvas');
  c.width = c.height = 96;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(34, 30, 4, 48, 48, 48);
  const dark = new THREE.Color(d.color).offsetHSL(0, 0, -0.18);
  g.addColorStop(0, '#ffffff');
  g.addColorStop(0.3, d.color);
  g.addColorStop(1, `#${dark.getHexString()}`);
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(48, 48, 46, 0, 7); ctx.fill();
  if (id !== 'classic') drawIcon(ctx, id, 48, 50, 24, d.accent);
  else { ctx.fillStyle = d.accent; ctx.fillRect(4, 40, 88, 14); }
  url = c.toDataURL();
  chipCache.set(id, url);
  return url;
}

// Decal for the faces of an item crate.
export function crateTexture(id) {
  const d = BALLS[id];
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#c98f55';
  ctx.fillRect(0, 0, 128, 128);
  ctx.strokeStyle = '#8a5a2b';
  ctx.lineWidth = 12;
  ctx.strokeRect(6, 6, 116, 116);
  ctx.lineWidth = 5;
  ctx.beginPath(); ctx.moveTo(12, 12); ctx.lineTo(116, 116); ctx.moveTo(116, 12); ctx.lineTo(12, 116); ctx.stroke();
  ctx.fillStyle = d.color;
  ctx.beginPath(); ctx.arc(64, 64, 38, 0, 7); ctx.fill();
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 5;
  ctx.stroke();
  drawIcon(ctx, id, 64, 66, 22, id === 'classic' ? '#e2574c' : d.accent);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
