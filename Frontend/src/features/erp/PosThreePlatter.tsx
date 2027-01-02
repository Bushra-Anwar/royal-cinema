import React, { useEffect, useRef } from 'react';

export interface PlatterItem {
  id: string;
  name: string;
  category?: string;
  image?: string;
}

interface PosThreePlatterProps {
  items: PlatterItem[];
  activeIdx: number;
  paused: boolean;
  onSelectIdx: (idx: number) => void;
}

declare global {
  interface Window {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    THREE?: any;
  }
}

export const PosThreePlatter: React.FC<PosThreePlatterProps> = ({
  items,
  activeIdx,
  paused,
  onSelectIdx
}) => {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const activeIdxRef = useRef(activeIdx);
  const pausedRef = useRef(paused);
  const onSelectRef = useRef(onSelectIdx);
  const targetAngleRef = useRef<number | null>(null);
  const platterAngleRef = useRef(0);

  activeIdxRef.current = activeIdx;
  pausedRef.current = paused;
  onSelectRef.current = onSelectIdx;

  useEffect(() => {
    if (!items.length) return;
    const step = (Math.PI * 2) / items.length;
    const desired = -activeIdx * step;
    let diff = desired - platterAngleRef.current;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    targetAngleRef.current = platterAngleRef.current + diff;
  }, [activeIdx, items.length]);

  useEffect(() => {
    let cancelled = false;
    let rafId = 0;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let renderer: any = null;

    const loadThreeAndInit = async () => {
      if (!window.THREE) {
        await new Promise<void>((resolve, reject) => {
          const existing = document.getElementById('rc-three-cdn') as HTMLScriptElement | null;
          if (existing) {
            if (window.THREE) return resolve();
            existing.addEventListener('load', () => resolve(), { once: true });
            existing.addEventListener('error', () => reject(new Error('Three.js load failed')), { once: true });
            return;
          }
          const script = document.createElement('script');
          script.id = 'rc-three-cdn';
          script.src = 'https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js';
          script.onload = () => resolve();
          script.onerror = () => reject(new Error('Three.js load failed'));
          document.head.appendChild(script);
        }).catch(() => {});
      }

      if (cancelled || !window.THREE || !canvasRef.current || !wrapRef.current) return;
      const THREE = window.THREE;
      const canvas = canvasRef.current;
      const wrap = wrapRef.current;
      const w = wrap.clientWidth || 460;
      const h = wrap.clientHeight || 280;

      const scene = new THREE.Scene();
      const camera = new THREE.PerspectiveCamera(38, w / h, 0.1, 100);
      camera.position.set(0, 4.1, 6.4);
      camera.lookAt(0, 0.2, 0);

      renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.setSize(w, h, false);
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;

      scene.add(new THREE.AmbientLight(0xfff4e6, 0.85));
      const keyLight = new THREE.DirectionalLight(0xffffff, 1.15);
      keyLight.position.set(4, 8, 5);
      keyLight.castShadow = true;
      scene.add(keyLight);
      const rimLight = new THREE.PointLight(0xf59e0b, 0.9, 18);
      rimLight.position.set(-4, 3, -3);
      scene.add(rimLight);

      const baseGroup = new THREE.Group();
      const pillar = new THREE.Mesh(
        new THREE.CylinderGeometry(0.42, 0.62, 1.2, 32),
        new THREE.MeshStandardMaterial({ color: 0xf5efe6, roughness: 0.35, metalness: 0.1 })
      );
      pillar.position.y = -0.75;
      baseGroup.add(pillar);
      const brassRing = new THREE.Mesh(
        new THREE.CylinderGeometry(0.95, 1.05, 0.16, 32),
        new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.25, metalness: 0.78 })
      );
      brassRing.position.y = -1.3;
      baseGroup.add(brassRing);
      scene.add(baseGroup);

      const platterGroup = new THREE.Group();
      const mainPlatter = new THREE.Mesh(
        new THREE.CylinderGeometry(3.05, 2.85, 0.22, 64),
        new THREE.MeshStandardMaterial({ color: 0xfffaf3, roughness: 0.22, metalness: 0.08 })
      );
      mainPlatter.receiveShadow = true;
      mainPlatter.castShadow = true;
      platterGroup.add(mainPlatter);

      const outerGoldRim = new THREE.Mesh(
        new THREE.TorusGeometry(3.02, 0.055, 16, 64),
        new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.25, metalness: 0.7 })
      );
      outerGoldRim.rotation.x = Math.PI / 2;
      outerGoldRim.position.y = 0.11;
      platterGroup.add(outerGoldRim);

      const centerDisc = new THREE.Mesh(
        new THREE.CylinderGeometry(0.92, 0.92, 0.04, 48),
        new THREE.MeshStandardMaterial({ color: 0xf6ede2, roughness: 0.4 })
      );
      centerDisc.position.y = 0.12;
      platterGroup.add(centerDisc);
      scene.add(platterGroup);

      const makeFallbackTexture = (label: string) => {
        const c = document.createElement('canvas');
        c.width = 256;
        c.height = 256;
        const ctx = c.getContext('2d');
        if (ctx) {
          const g = ctx.createRadialGradient(128, 128, 20, 128, 128, 128);
          g.addColorStop(0, '#F59E0B');
          g.addColorStop(1, '#EA580C');
          ctx.fillStyle = g;
          ctx.fillRect(0, 0, 256, 256);
          ctx.fillStyle = '#FFFFFF';
          ctx.font = 'bold 22px sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText(String(label || 'F&B').slice(0, 14), 128, 134);
        }
        return new THREE.CanvasTexture(c);
      };

      const loader = new THREE.TextureLoader();
      loader.setCrossOrigin('anonymous');
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const dishGroups: any[] = [];
      const count = items.length || 1;
      const orbitR = 2.05;

      items.forEach((item, i) => {
        const ang = (i / count) * Math.PI * 2;
        const grp = new THREE.Group();
        grp.position.set(Math.sin(ang) * orbitR, 0.24, Math.cos(ang) * orbitR);
        grp.userData = { dishIndex: i, baseY: 0.24 };

        const plate = new THREE.Mesh(
          new THREE.CylinderGeometry(0.68, 0.56, 0.1, 32),
          new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.25, metalness: 0.05 })
        );
        plate.castShadow = true;
        plate.receiveShadow = true;
        plate.userData = { dishIndex: i };
        grp.add(plate);

        const rim = new THREE.Mesh(
          new THREE.TorusGeometry(0.66, 0.025, 12, 32),
          new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.3, metalness: 0.65 })
        );
        rim.rotation.x = Math.PI / 2;
        rim.position.y = 0.05;
        rim.userData = { dishIndex: i };
        grp.add(rim);

        const cat = String(item.category || '').toUpperCase();
        const nm = String(item.name || '').toLowerCase();
        const itemMat = new THREE.MeshStandardMaterial({ map: makeFallbackTexture(item.name), roughness: 0.35, metalness: 0.08 });
        let wrapUrl = item.image || '';
        if (nm.includes('coca') || nm.includes('coke')) wrapUrl = '/assets/food-cans/coca-cola-uv.jpg';
        else if (nm.includes('thums')) wrapUrl = '/assets/food-cans/thums-up-uv.jpg';
        else if (nm.includes('sprite')) wrapUrl = '/assets/food-cans/sprite-uv.jpg';
        else if (nm.includes('fanta')) wrapUrl = '/assets/food-cans/fanta-uv.jpg';

        if (wrapUrl) {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          loader.load(wrapUrl, (tex: any) => {
            tex.wrapS = THREE.RepeatWrapping;
            itemMat.map = tex;
            itemMat.needsUpdate = true;
          }, undefined, () => {});
        }

        if (cat.includes('DRINK') || cat.includes('BEVERAGE')) {
          const metalMat = new THREE.MeshStandardMaterial({ color: 0xe5e7eb, roughness: 0.2, metalness: 0.85 });
          const can = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.30, 1.05, 36), [itemMat, metalMat, metalMat]);
          can.position.y = 0.58;
          can.castShadow = true;
          can.userData = { dishIndex: i };
          grp.add(can);
          const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.32, 0.12, 36), metalMat);
          neck.position.y = 1.15;
          neck.userData = { dishIndex: i };
          grp.add(neck);
        } else if (cat.includes('POPCORN')) {
          const tub = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.29, 0.72, 24), [itemMat, itemMat, itemMat]);
          tub.position.y = 0.41;
          tub.castShadow = true;
          tub.userData = { dishIndex: i };
          grp.add(tub);
          const kernelMat = new THREE.MeshStandardMaterial({ color: nm.includes('cheese') ? 0xf59e0b : 0xfde68a, roughness: 0.6 });
          [[0, 0.82, 0, 0.17], [-0.16, 0.79, 0.12, 0.13], [0.16, 0.79, 0.1, 0.14], [0.05, 0.8, -0.15, 0.13], [-0.12, 0.78, -0.12, 0.12]].forEach(([x, y, z, r]) => {
            const k = new THREE.Mesh(new THREE.SphereGeometry(r, 12, 10), kernelMat);
            k.position.set(x, y, z);
            k.castShadow = true;
            k.userData = { dishIndex: i };
            grp.add(k);
          });
        } else if (cat.includes('COMBO') || cat.includes('OFFER')) {
          const tub = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.22, 0.62, 24), [itemMat, itemMat, itemMat]);
          tub.position.set(-0.18, 0.36, 0.04);
          tub.castShadow = true;
          tub.userData = { dishIndex: i };
          grp.add(tub);
          const mound = new THREE.Mesh(new THREE.SphereGeometry(0.24, 14, 10), new THREE.MeshStandardMaterial({ color: 0xfde68a, roughness: 0.6 }));
          mound.position.set(-0.18, 0.70, 0.04);
          mound.userData = { dishIndex: i };
          grp.add(mound);
          const colaMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.25, metalness: 0.3 });
          const metalMat = new THREE.MeshStandardMaterial({ color: 0xe5e7eb, roughness: 0.2, metalness: 0.85 });
          const miniCan = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.17, 0.56, 24), [colaMat, metalMat, metalMat]);
          miniCan.position.set(0.25, 0.33, -0.05);
          miniCan.castShadow = true;
          miniCan.userData = { dishIndex: i };
          grp.add(miniCan);
        } else if (cat.includes('NACHO')) {
          const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.52, 0.34, 0.28, 24), new THREE.MeshStandardMaterial({ color: 0x1f2937, roughness: 0.4 }));
          bowl.position.y = 0.19;
          bowl.castShadow = true;
          bowl.userData = { dishIndex: i };
          grp.add(bowl);
          const chipMat = new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.5 });
          [[-0.18, 0.36, 0.1, 0.4], [0.15, 0.38, 0.05, -0.5], [0, 0.42, -0.12, 0.2], [0.05, 0.35, 0.2, -0.25]].forEach(([x, y, z, rz]) => {
            const chip = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.32, 3), chipMat);
            chip.position.set(x, y, z);
            chip.rotation.z = rz;
            chip.castShadow = true;
            chip.userData = { dishIndex: i };
            grp.add(chip);
          });
        } else {
          const pastry = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.34, 0.58), itemMat);
          pastry.position.y = 0.24;
          pastry.castShadow = true;
          pastry.userData = { dishIndex: i };
          grp.add(pastry);
          const glaze = new THREE.Mesh(new THREE.BoxGeometry(0.70, 0.08, 0.52), new THREE.MeshStandardMaterial({ color: nm.includes('brownie') ? 0x451a03 : 0xd97706, roughness: 0.35 }));
          glaze.position.y = 0.44;
          glaze.userData = { dishIndex: i };
          grp.add(glaze);
        }

        platterGroup.add(grp);
        dishGroups.push(grp);
      });

      const raycaster = new THREE.Raycaster();
      const pointerVec = new THREE.Vector2();
      let isDragging = false;
      let dragMoved = false;
      let dragStartX = 0;
      let dragVelocity = 0;

      const onDown = (e: PointerEvent) => {
        isDragging = true;
        dragMoved = false;
        dragStartX = e.clientX;
        targetAngleRef.current = null;
      };
      const onMove = (e: PointerEvent) => {
        if (!isDragging) return;
        const dx = e.clientX - dragStartX;
        if (Math.abs(dx) > 10) dragMoved = true;
        dragStartX = e.clientX;
        const delta = dx * 0.0085;
        platterAngleRef.current += delta;
        dragVelocity = delta;
      };
      const onUp = (e: PointerEvent) => {
        if (!isDragging) return;
        isDragging = false;
        if (!dragMoved && e.target === canvas) {
          const rect = canvas.getBoundingClientRect();
          pointerVec.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
          pointerVec.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
          raycaster.setFromCamera(pointerVec, camera);
          const hits = raycaster.intersectObjects(dishGroups, true);
          if (hits.length > 0) {
            const hitIdx = hits[0].object.userData?.dishIndex;
            if (typeof hitIdx === 'number') onSelectRef.current(hitIdx);
          }
        }
      };
      const onResize = () => {
        if (!renderer || !wrap) return;
        const nw = wrap.clientWidth || 460;
        const nh = wrap.clientHeight || 280;
        camera.aspect = nw / nh;
        camera.updateProjectionMatrix();
        renderer.setSize(nw, nh, false);
      };

      canvas.addEventListener('pointerdown', onDown);
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('resize', onResize);

      let lastT = performance.now();
      const animate = (now: number) => {
        if (cancelled) return;
        rafId = window.requestAnimationFrame(animate);
        const dt = Math.min(0.05, (now - lastT) / 1000);
        lastT = now;

        if (targetAngleRef.current !== null) {
          const diff = targetAngleRef.current - platterAngleRef.current;
          platterAngleRef.current += diff * Math.min(1, dt * 6.5);
          if (Math.abs(diff) < 0.004) {
            platterAngleRef.current = targetAngleRef.current;
            targetAngleRef.current = null;
          }
        } else if (!isDragging) {
          if (Math.abs(dragVelocity) > 0.0005) {
            platterAngleRef.current += dragVelocity;
            dragVelocity *= 0.92;
          } else if (!pausedRef.current) {
            platterAngleRef.current += dt * 0.38;
          }
        }

        platterGroup.rotation.y = platterAngleRef.current;
        const t = now * 0.0022;
        const curIdx = activeIdxRef.current;
        dishGroups.forEach((grp, idx) => {
          const isSelected = idx === curIdx;
          const targetScale = isSelected ? 1.32 : 0.94;
          const targetY = grp.userData.baseY + (isSelected ? 0.24 : 0) + Math.sin(t + idx * 1.1) * 0.04;
          grp.scale.x += (targetScale - grp.scale.x) * 0.14;
          grp.scale.y += (targetScale - grp.scale.y) * 0.14;
          grp.scale.z += (targetScale - grp.scale.z) * 0.14;
          grp.position.y += (targetY - grp.position.y) * 0.14;
        });

        renderer.render(scene, camera);
      };
      rafId = window.requestAnimationFrame(animate);

      return () => {
        canvas.removeEventListener('pointerdown', onDown);
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('resize', onResize);
      };
    };

    let cleanupEvents: (() => void) | undefined;
    loadThreeAndInit().then((fn) => { cleanupEvents = fn; });

    return () => {
      cancelled = true;
      window.cancelAnimationFrame(rafId);
      if (cleanupEvents) cleanupEvents();
      if (renderer) renderer.dispose();
    };
  }, [items]);

  return (
    <div ref={wrapRef} className="w-full h-[260px] sm:h-[290px] relative cursor-grab active:cursor-grabbing">
      <canvas ref={canvasRef} id="posThreePlatterCanvas" className="w-full h-full block" />
    </div>
  );
};
