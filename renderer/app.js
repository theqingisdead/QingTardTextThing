import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { FontLoader } from 'three/addons/loaders/FontLoader.js';
import { TTFLoader } from 'three/addons/loaders/TTFLoader.js';
import { TextGeometry } from 'three/addons/geometries/TextGeometry.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';

const toast = (msg, ms=3000) => {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.style.display = 'block';
  clearTimeout(t._t); t._t = setTimeout(()=> t.style.display='none', ms);
};

// ---------- scene ----------
const container = document.getElementById('viewport');
const renderer = new THREE.WebGLRenderer({ 
  antialias: true, 
  alpha: true, 
  preserveDrawingBuffer: true,
  premultipliedAlpha: false 
});
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setClearColor(0x0b0c10, 0);
container.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 2000);
camera.position.set(0, 25, 140);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;

// lighting
const ambient = new THREE.AmbientLight(0xffffff, 0.7);
scene.add(ambient);
const dir = new THREE.DirectionalLight(0xffffff, 0.8);
dir.position.set(150, 200, 250);
scene.add(dir);
const rim = new THREE.DirectionalLight(0xffffff, 0.3);
rim.position.set(-120, -80, -200);
scene.add(rim);

// bloom
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(1024, 768), 1.0, 0.35, 0.0);
composer.addPass(bloom);

// ---------- UI ----------
const ui = {
  text: document.getElementById('textInput'),
  fontSelect: document.getElementById('fontSelect'),
  browse: document.getElementById('browseFontBtn'),
  recenter: document.getElementById('recenterBtn'),
  exportBtn: document.getElementById('exportBtn'),
  preset: document.getElementById('preset'),

  bgColor: document.getElementById('bgColor'),
  bgAlpha: document.getElementById('bgAlpha'),
  extLight: document.getElementById('extLight'),
  
  bgImage: document.getElementById('bgImageInput'),
  bgOpacity: document.getElementById('bgOpacity'),
  removeBg: document.getElementById('removeBgBtn'),

  size: document.getElementById('size'),
  depth: document.getElementById('depth'),
  letterSpacing: document.getElementById('letterSpacing'),
  align: document.getElementById('align'),

  bevel: document.getElementById('bevel'),
  bevelSize: document.getElementById('bevelSize'),
  bevelThick: document.getElementById('bevelThick'),
  bevelSeg: document.getElementById('bevelSeg'),
  curveSeg: document.getElementById('curveSeg'),

  face: document.getElementById('faceColor'),
  side: document.getElementById('sideColor'),
  glow: document.getElementById('glow'),
  bloom: document.getElementById('bloom'),
  bloomRad: document.getElementById('bloomRad'),

  yaw: document.getElementById('yaw'),
  pitch: document.getElementById('pitch'),
  fov: document.getElementById('fov'),
};

let currentFont = null;
let textGroup = null;
let isRebuilding = false; // prevent recursive rebuilds
let backgroundPlane = null; // Reference background image

// ---------- system fonts via preload API ----------
async function listSystemFonts() {
  try {
    const list = await window.fonts.list();
    if (!list || !list.length) throw new Error('No TTF/OTF system fonts found.');
    ui.fontSelect.innerHTML = list.map(f => `<option value="${encodeURIComponent(f.path)}">${f.name}</option>`).join('');
    await loadFontFromPath(decodeURIComponent(ui.fontSelect.value));
  } catch (e) {
    ui.fontSelect.innerHTML = '<option value="">(No system fonts)</option>';
    toast(e.message || String(e));
  }
}

async function loadFontFromPath(path) {
  try {
    const b64 = await window.fonts.read(path);
    const bin = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
    const blob = new Blob([bin], { type: 'font/ttf' });
    const url = URL.createObjectURL(blob);
    const font = await loadTTF(url);
    URL.revokeObjectURL(url);
    currentFont = font;
    rebuild();
  } catch (e) {
    toast('Font load failed: ' + (e.message || e));
  }
}

async function loadTTF(url) {
  return new Promise((resolve, reject) => {
    const ttf = new TTFLoader();
    ttf.load(url, (json) => {
      const fl = new FontLoader();
      try { resolve(fl.parse(json)); } catch (err) { reject(err); }
    }, undefined, reject);
  });
}

// ---------- build text (per-character for spacing/align) ----------
function makeMaterials() {
  const faceColor = new THREE.Color(ui.face.value);
  const sideColor = new THREE.Color(ui.side.value);
  const glow = parseFloat(ui.glow.value);

  let front, side;
  switch (ui.preset.value) {
    case 'acrylic':
      front = new THREE.MeshPhysicalMaterial({ 
        color: faceColor, 
        emissive: faceColor.clone().multiplyScalar(0.6), 
        emissiveIntensity: glow, 
        metalness: 0.5, 
        roughness: 0.35 
      });
      side = new THREE.MeshStandardMaterial({ color: sideColor, metalness: 0.65, roughness: 0.4 });
      break;
    case 'neon':
      front = new THREE.MeshBasicMaterial({ color: faceColor });
      side = new THREE.MeshStandardMaterial({ color: sideColor, metalness: 0.2, roughness: 0.6 });
      bloom.strength = Math.max(parseFloat(ui.bloom.value), 0.9);
      break;
    case 'metal':
      front = new THREE.MeshStandardMaterial({ color: faceColor, metalness: 0.9, roughness: 0.15 });
      side = new THREE.MeshStandardMaterial({ color: sideColor, metalness: 0.9, roughness: 0.2 });
      break;
    default:
      front = new THREE.MeshStandardMaterial({ color: faceColor, metalness: 0.1, roughness: 0.8 });
      side = new THREE.MeshStandardMaterial({ color: sideColor, metalness: 0.1, roughness: 0.8 });
  }
  return [front, side];
}

function buildTextGroup(font, str) {
  const size = parseFloat(ui.size.value);
  const depth = parseFloat(ui.depth.value);
  const bevel = ui.bevel.checked;
  const bSize = parseFloat(ui.bevelSize.value);
  const bThick = parseFloat(ui.bevelThick.value);
  const bSeg = parseInt(ui.bevelSeg.value, 10);
  const cSeg = parseInt(ui.curveSeg.value, 10);

  console.log('🏗️ Building text with depth:', depth, 'size:', size);

  const g = new THREE.Group();
  const spacing = parseFloat(ui.letterSpacing.value) * size;
  const spaceWidth = size * 0.3; // Space character width

  let x = 0;
  let charCount = 0;
  for (const ch of Array.from(str)) {
    // Handle space characters specially
    if (ch === ' ') {
      x += spaceWidth + spacing;
      console.log(`  [${charCount}] Space: adding ${spaceWidth.toFixed(1)} width`);
      charCount++;
      continue;
    }

    try {
      const geo = new TextGeometry(ch, {
        font, 
        size, 
        height: depth,
        curveSegments: cSeg,
        bevelEnabled: bevel,
        bevelSize: bSize,
        bevelThickness: bThick,
        bevelSegments: bSeg,
      });
      
      geo.computeBoundingBox();
      const w = geo.boundingBox.max.x - geo.boundingBox.min.x;
      
      // Create fresh materials for each character
      const [front, side] = makeMaterials();
      const m = new THREE.Mesh(geo, [front, side]);
      m.position.x = x;
      
      // WORKAROUND: Scale Z-axis to achieve desired depth
      // Since geometry always comes out at 50, scale it to match requested depth
      m.scale.z = depth / 50.0;
      
      g.add(m);
      x += w + spacing;
      charCount++;
    } catch (err) {
      console.error(`❌ Failed to create geometry for '${ch}':`, err);
    }
  }

  console.log(`✅ Created group with ${g.children.length} meshes, total width: ${x.toFixed(1)}`);
  
  // align
  const totalW = x - spacing;
  let offset = 0;
  if (ui.align.value === 'center') offset = -totalW / 2;
  if (ui.align.value === 'right') offset = -totalW;
  g.children.forEach(m => m.position.x += offset);

  return g;
}

function rebuild() {
  console.log('🔨 REBUILD CALLED - isRebuilding:', isRebuilding, 'currentFont:', !!currentFont);
  
  if (!currentFont || isRebuilding) {
    console.log('⚠️ Rebuild blocked - no font or already rebuilding');
    return;
  }
  isRebuilding = true;

  const text = (ui.text.value || ' ').trim() || ' ';
  console.log('📝 Rebuilding text:', text);

  // Store camera state BEFORE any changes
  const camPos = camera.position.clone();
  const camQuat = camera.quaternion.clone();
  const target = controls.target.clone();

  // Remove old text
  if (textGroup) {
    console.log('🗑️ Removing old textGroup, children:', textGroup.children.length);
    scene.remove(textGroup);
    textGroup.traverse(n => {
      if (n.geometry) n.geometry.dispose();
      if (n.material) {
        const mats = Array.isArray(n.material) ? n.material : [n.material];
        mats.forEach(m => m.dispose());
      }
    });
    textGroup = null; // Explicitly null it out
  }

  // Build new text
  textGroup = buildTextGroup(currentFont, text);
  console.log('➕ Adding new textGroup, children:', textGroup.children.length);
  scene.add(textGroup);
  
  // Check scene
  console.log('🎬 Scene children:', scene.children.length);
  
  // Apply view transformations
  applyView();

  // Restore camera state AFTER everything is done
  camera.position.copy(camPos);
  camera.quaternion.copy(camQuat);
  controls.target.copy(target);
  controls.update();

  isRebuilding = false;
  console.log('✅ Rebuild complete, textGroup in scene:', scene.children.includes(textGroup));
}

function applyView() {
  if (!textGroup) return;
  textGroup.rotation.y = THREE.MathUtils.degToRad(parseFloat(ui.yaw.value));
  textGroup.rotation.x = THREE.MathUtils.degToRad(parseFloat(ui.pitch.value));
  camera.fov = parseFloat(ui.fov.value);
  camera.updateProjectionMatrix();
}

// manual recenter (user-driven)
function fitCamera() {
  if (!textGroup) return;
  const box = new THREE.Box3().setFromObject(textGroup);
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  const maxDim = Math.max(size.x, size.y, size.z);
  const fov = camera.fov * (Math.PI / 180);
  const dist = Math.abs(maxDim / (2 * Math.tan(fov / 2))) * 1.35;
  camera.position.set(center.x, center.y + size.y * 0.15, dist);
  camera.lookAt(center);
  controls.target.copy(center);
  controls.update();
}

// ---------- Background reference image ----------
function loadBackgroundImage(file) {
  const reader = new FileReader();
  reader.onload = (e) => {
    const img = new Image();
    img.onload = () => {
      // Remove old background if exists
      if (backgroundPlane) {
        scene.remove(backgroundPlane);
        if (backgroundPlane.material.map) backgroundPlane.material.map.dispose();
        backgroundPlane.material.dispose();
        backgroundPlane.geometry.dispose();
      }

      // Create texture from image
      const texture = new THREE.Texture(img);
      texture.needsUpdate = true;

      // Calculate aspect ratio
      const imgAspect = img.width / img.height;
      const viewportAspect = camera.aspect;

      // Size the plane to fit viewport
      let planeWidth, planeHeight;
      if (imgAspect > viewportAspect) {
        // Image is wider - fit to viewport width
        planeWidth = 200;
        planeHeight = planeWidth / imgAspect;
      } else {
        // Image is taller - fit to viewport height
        planeHeight = 150;
        planeWidth = planeHeight * imgAspect;
      }

      const geometry = new THREE.PlaneGeometry(planeWidth, planeHeight);
      const material = new THREE.MeshBasicMaterial({
        map: texture,
        transparent: true,
        opacity: 0.5,
        depthWrite: false
      });

      backgroundPlane = new THREE.Mesh(geometry, material);
      backgroundPlane.position.z = -50; // Behind the text
      scene.add(backgroundPlane);

      toast('Background loaded! Adjust opacity with BG Opacity slider');
    };
    img.src = e.target.result;
  };
  reader.readAsDataURL(file);
}

function removeBackground() {
  if (backgroundPlane) {
    scene.remove(backgroundPlane);
    if (backgroundPlane.material.map) backgroundPlane.material.map.dispose();
    backgroundPlane.material.dispose();
    backgroundPlane.geometry.dispose();
    backgroundPlane = null;
    toast('Background removed');
  }
}

// ---------- events ----------
ui.fontSelect.addEventListener('change', async () => {
  const p = decodeURIComponent(ui.fontSelect.value);
  if (p) await loadFontFromPath(p);
});

ui.browse.addEventListener('click', async () => {
  const p = await window.fonts.openDialog();
  if (!p) return;
  await loadFontFromPath(p);
  const opt = document.createElement('option');
  opt.value = encodeURIComponent(p);
  opt.textContent = '(Local) ' + p.split(/[\\/]/).pop();
  ui.fontSelect.insertBefore(opt, ui.fontSelect.firstChild);
  ui.fontSelect.value = opt.value;
});

ui.recenter.addEventListener('click', fitCamera);

// ✨ FIXED TRANSPARENT EXPORT
ui.exportBtn.addEventListener('click', () => {
  // Render directly without composer for transparent export
  renderer.autoClear = true;
  renderer.setClearColor(0x000000, 0);
  renderer.clear(true, true, true);
  renderer.render(scene, camera);
  
  const dataURL = renderer.domElement.toDataURL('image/png');
  const a = document.createElement('a');
  const safe = (ui.text.value || 'sign').replace(/[^a-z0-9\-_.]+/gi, '_').toLowerCase();
  a.href = dataURL;
  a.download = `sign_${safe}.png`;
  a.click();
  
  // Restore composer rendering
  renderer.autoClear = false;
  toast('Exported with transparent background!');
});

// Geometry + material rebuild triggers
[ui.text, ui.preset, ui.size, ui.depth, ui.letterSpacing, ui.align,
  ui.bevel, ui.bevelSize, ui.bevelThick, ui.bevelSeg, ui.curveSeg,
  ui.face, ui.side, ui.glow
].forEach(el => {
  if (!el) {
    console.error('Missing UI element:', el);
    return;
  }
  el.addEventListener('input', (e) => {
    console.log('Input event from:', el.id, 'value:', el.value);
    rebuild();
  });
});

// View + post fx updates (no rebuild)
[ui.yaw, ui.pitch, ui.fov].forEach(el => el.addEventListener('input', applyView));

[ui.bloom, ui.bloomRad].forEach(el => el.addEventListener('input', () => {
  bloom.strength = parseFloat(ui.bloom.value);
  bloom.radius = parseFloat(ui.bloomRad.value);
}));

// Background + light toggles
function applyBG() {
  const hex = new THREE.Color(ui.bgColor.value).getHex();
  const alpha = ui.bgAlpha.checked ? 0 : 1;
  renderer.setClearColor(hex, alpha);
}
ui.bgColor.addEventListener('input', applyBG);
ui.bgAlpha.addEventListener('change', applyBG);
ui.extLight.addEventListener('change', () => {
  const on = ui.extLight.checked;
  dir.visible = on;
  rim.visible = on;
});

// Background image controls
if (ui.bgImage) {
  ui.bgImage.addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (file && file.type.startsWith('image/')) {
      loadBackgroundImage(file);
    }
  });
}

if (ui.bgOpacity) {
  ui.bgOpacity.addEventListener('input', () => {
    if (backgroundPlane) {
      backgroundPlane.material.opacity = parseFloat(ui.bgOpacity.value);
    }
  });
}

if (ui.removeBg) {
  ui.removeBg.addEventListener('click', removeBackground);
}

// Paste handler for background images
document.addEventListener('paste', (e) => {
  const items = e.clipboardData?.items;
  if (!items) return;
  
  for (const item of items) {
    if (item.type.startsWith('image/')) {
      const file = item.getAsFile();
      if (file) {
        loadBackgroundImage(file);
        e.preventDefault();
      }
    }
  }
});

// ---------- resize/render ----------
function resize() {
  const rect = container.getBoundingClientRect();
  const w = rect.width || window.innerWidth;
  const h = rect.height || (window.innerHeight - 196);
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  composer.setSize(w, h);
}
window.addEventListener('resize', resize, { passive: true });
resize();

function loop() { 
  requestAnimationFrame(loop); 
  controls.update(); 
  composer.render(); 
}
loop();

// init
applyBG();
listSystemFonts().catch(() => {});