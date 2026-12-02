/* Imagine stills and clips, placed as textured planes in the journey.
 *
 * A project may include assets.json at its root:
 *   { "schema": "arkhe.lyric_journey.assets/v1",
 *     "assets": [{ "id", "path", "kind": "video"|"still", "t0", "t1",
 *                  "mode": "backdrop"|"plane", "dx", "dy", "dist", "fill",
 *                  "opacity", "offset" }] }
 * Paths are relative to the project root. The bot's Imagine tools produce the
 * files; this module only places them. Legibility of the words is still
 * enforced by check_journey.mjs.
 */
import * as THREE from 'three';
import { poseBasis } from './zones/kit.js';
import { W, H } from './engine.js';

export function assetUrl(p) {
  if (!p) return p;
  if (/^https?:/i.test(p) || p.startsWith('/')) return p;
  return '../' + p.replace(/^\.\//, '');
}

function kindOf(a) {
  if (a.kind) return a.kind;
  const ext = (a.path || '').split('.').pop().toLowerCase();
  return ['mp4', 'webm', 'mov'].includes(ext) ? 'video' : 'still';
}


// Soft edge fade for vertical backdrop plates (15–20% of plate height).
function featherAlphaMap(aspect, fade = 0.18) {
  const w = 256, h = 256;
  const data = new Uint8Array(w * h * 4);
  const fadeV = fade, fadeU = fade / Math.max(0.25, aspect);
  for (let y = 0; y < h; y++) {
    const v = (y + 0.5) / h;
    let ev = Math.min(v, 1 - v) / fadeV;
    ev = ev <= 0 ? 0 : ev >= 1 ? 1 : ev * ev * (3 - 2 * ev);
    for (let x = 0; x < w; x++) {
      const u = (x + 0.5) / w;
      let eu = Math.min(u, 1 - u) / fadeU;
      eu = eu <= 0 ? 0 : eu >= 1 ? 1 : eu * eu * (3 - 2 * eu);
      const a = Math.round(Math.min(ev, eu) * 255);
      const i = (y * w + x) * 4;
      data[i] = data[i + 1] = data[i + 2] = data[i + 3] = a;
    }
  }
  const tex = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
  tex.needsUpdate = true;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.colorSpace = THREE.NoColorSpace;
  return tex;
}

export async function loadAssets(spec) {
  // role "plate" is the stage renderer's hero photo (style plate); the 3D journey does not use it
  const items = ((spec && spec.assets) || []).filter((a) => a.role !== 'plate');
  const out = [];
  for (const a of items) {
    const kind = kindOf(a);
    const url = assetUrl(a.path);
    let texture, video = null, aspect = a.aspect || (16 / 9);
    if (kind === 'video') {
      video = document.createElement('video');
      video.src = url;
      video.muted = true;
      video.playsInline = true;
      video.preload = 'auto';
      video.loop = false;
      await new Promise((res, rej) => {
        const ok = () => { video.removeEventListener('loadeddata', ok); res(); };
        video.addEventListener('loadeddata', ok);
        video.addEventListener('error', () => rej(new Error('failed to load asset video: ' + a.path)));
      });
      texture = new THREE.VideoTexture(video);
      texture.minFilter = THREE.LinearFilter;
      texture.magFilter = THREE.LinearFilter;
      texture.colorSpace = THREE.SRGBColorSpace;
      const w = video.videoWidth || 16, h = video.videoHeight || 9;
      aspect = w / Math.max(1, h);
    } else {
      texture = await new THREE.TextureLoader().loadAsync(url);
      texture.colorSpace = THREE.SRGBColorSpace;
      const img = texture.image;
      if (img && img.width && img.height) aspect = img.width / img.height;
    }
    const geom = new THREE.PlaneGeometry(1, 1 / aspect);
    const tint = new THREE.Color(a.tint || 0xffffff);
    const mode = a.mode || 'backdrop';
    const opacity0 = a.opacity ?? (mode === 'backdrop' ? 0.6 : 0.88);
    const mat = new THREE.MeshBasicMaterial({
      map: texture, color: tint, transparent: true, opacity: opacity0,
      depthWrite: false, side: THREE.DoubleSide, toneMapped: true,
    });
    if (mode === 'backdrop' && H > W * 1.15) {
      mat.alphaMap = featherAlphaMap(aspect, 0.18);
    }
    const mesh = new THREE.Mesh(geom, mat);
    mesh.visible = false;
    mesh.userData.ljAsset = true;
    mesh.userData.cacheKey = 'imagine:' + (a.id || a.path);
    if (mode === 'card') {
      const bezel = 0.05;
      // Per-style lip: journey 0xc9b79a, neon 0x22e6ff, zine 0xd8cbb3, dreamy 0xffd8ea;
      // kinetic / minimal: none or 0x111111. Default no gold bezel unless asked.
      const lipCol = a.lip === undefined || a.lip === null || a.lip === 'none' || a.lip === false
        ? 0x111111 : a.lip;
      const frame = new THREE.Mesh(
        new THREE.PlaneGeometry(1 + 2 * bezel, 1 / aspect + 2 * bezel),
        new THREE.MeshBasicMaterial({ color: 0x1a1512, toneMapped: true, depthWrite: true }),
      );
      frame.position.z = -0.015;
      mesh.add(frame);
      if (lipCol !== 'none' && lipCol !== false) {
        const lip = new THREE.Mesh(
          new THREE.PlaneGeometry(1 + 2 * bezel + 0.025, 1 / aspect + 2 * bezel + 0.025),
          new THREE.MeshBasicMaterial({ color: lipCol, toneMapped: true, depthWrite: true }),
        );
        lip.position.z = -0.03;
        mesh.add(lip);
      }
    }
    out.push({ ...a, kind, mesh, video, texture, aspect });
  }
  return out;
}

export async function seekAssets(assets, t) {
  const waits = [];
  for (const a of assets) {
    const on = t >= (a.t0 ?? 0) && t < (a.t1 ?? 1e9);
    a.mesh.visible = on;
    a.mesh.material.opacity = on ? (a.opacity ?? ((a.mode || 'backdrop') === 'backdrop' ? 0.6 : 0.88)) : 0;
    if (on && a.video) {
      const dur = Number.isFinite(a.video.duration) ? a.video.duration : 1e9;
      const local = Math.min(Math.max(0, t - (a.t0 ?? 0) + (a.offset || 0)), Math.max(0, dur - 0.04));
      waits.push((async () => {
        if (a.video.readyState < 2) {
          try { await a.video.play(); a.video.pause(); } catch { /* headless may refuse play */ }
        }
        if (Math.abs((a.video.currentTime || 0) - local) > 1 / 40) {
          await new Promise((res) => {
            let settled = false;
            const done = () => { if (settled) return; settled = true; a.video.removeEventListener('seeked', done); res(); };
            a.video.addEventListener('seeked', done);
            try { a.video.currentTime = local; } catch { done(); }
            setTimeout(done, 400);
          });
        }
        if (a.texture) a.texture.needsUpdate = true;
      })());
    }
  }
  if (waits.length) await Promise.all(waits);
}

export function placeAssets(assets, track, t) {
  for (const a of assets) {
    if (!a.mesh.visible || !track) continue;
    const B = poseBasis(track, t);
    const mode = a.mode || 'backdrop';
    const dist = a.dist ?? (mode === 'card' ? 130 : mode === 'backdrop' ? 240 : 90);
    const ray = B.f.clone()
      .addScaledVector(B.r, (a.dx || 0) * B.halfW)
      .addScaledVector(B.u, (a.dy || 0) * B.halfH)
      .normalize();
    const c = B.pose.pos.clone().addScaledVector(ray, dist);
    a.mesh.position.copy(c);
    a.mesh.quaternion.copy(B.q);
    if (a.yaw) a.mesh.rotateY(THREE.MathUtils.degToRad(a.yaw));
    if (a.pitch) a.mesh.rotateX(THREE.MathUtils.degToRad(a.pitch));
    const halfH = B.halfH * dist;
    const fill = a.fill ?? (mode === 'card' ? 0.42 : mode === 'backdrop' ? 0.92 : 0.55);
    const height = 2 * halfH * fill;
    a.mesh.scale.set(height * a.aspect, height, 1);
  }
}
