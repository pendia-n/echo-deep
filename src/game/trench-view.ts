import * as T from 'three';
import { type Dive, hash, nearby, trench, thrust } from './simulation';

const scale = .055;
const segment = 45;
const count = 36;
const strata = [-8, -4.5, -2.2, 0, 2.8, 6, 10];
const fogColor = 0x092332;

export function createTrenchView(canvas: HTMLCanvasElement) {
  const renderer = new T.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.4));
  renderer.toneMapping = T.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.3;
  const scene = new T.Scene();
  scene.background = new T.Color(fogColor);
  scene.fog = new T.FogExp2(fogColor, .027);
  const camera = new T.PerspectiveCamera(63, 1, .07, 130);
  const focus = new T.Vector3(), target = new T.Vector3(), rig = new T.Vector3();
  scene.add(new T.HemisphereLight(0x72c6cd, 0x221f34, 2.25));
  const beam = new T.SpotLight(0xffebbe, 260, 58, .48, .64, 1.55);
  const beamSpot = new T.Object3D();
  beam.target = beamSpot;
  scene.add(beam, beamSpot);

  const vertexCount = count * strata.length;
  const rock = new T.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: .88, side: T.DoubleSide });
  const color = new T.Color();
  const cliffs = [-1, 1].map(side => {
    const geometry = new T.BufferGeometry();
    const points = new Float32Array(vertexCount * 3);
    const colors = new Float32Array(vertexCount * 3);
    geometry.setAttribute('position', new T.BufferAttribute(points, 3));
    geometry.setAttribute('color', new T.BufferAttribute(colors, 3));
    const indices = [];
    for (let row = 1; row < count; row++) for (let col = 1; col < strata.length; col++) {
      const i = row * strata.length + col;
      indices.push(i - strata.length - 1, i - 1, i, i - strata.length - 1, i, i - strata.length);
    }
    geometry.setIndex(indices);
    const mesh = new T.Mesh(geometry, rock);
    mesh.frustumCulled = false;
    scene.add(mesh);
    return { side, geometry, points, colors };
  });
  const hull = new T.MeshStandardMaterial({ color: 0xbb7840, metalness: .61, roughness: .32 });
  const trim = new T.MeshStandardMaterial({ color: 0x453747, metalness: .69, roughness: .39 });
  const windowMat = new T.MeshStandardMaterial({ color: 0x8dd3cc, emissive: 0x34615b, roughness: .22 });
  const rover = new T.Group();
  scene.add(rover);
  function sphere(parent: T.Group, mat: T.Material, x: number, y: number, z: number, a: number, b: number, c: number) {
    const part = new T.Mesh(new T.SphereGeometry(1, 14, 8), mat);
    part.position.set(x, y, z); part.scale.set(a, b, c); parent.add(part);
    return part;
  }
  sphere(rover, hull, 0, .03, 0, .8, .53, 1.4);
  sphere(rover, windowMat, 0, .17, -.88, .52, .34, .58);
  sphere(rover, trim, 0, .41, .32, .51, .25, .48);
  for (const side of [-1, 1]) {
    sphere(rover, trim, side * .75, -.15, .55, .28, .23, .79);
    sphere(rover, windowMat, side * .53, -.13, -.81, .14, .14, .22);
    const rail = new T.Mesh(new T.CapsuleGeometry(.05, 1.55, 4, 7), trim);
    rail.position.set(side * .56, -.41, 0); rail.rotation.x = Math.PI / 2; rover.add(rail);
  }

  const species = Array.from({ length: 6 }, (_, index) => {
    const swarm = new T.Group();
    const shell = new T.MeshStandardMaterial({
      color: new T.Color().setHSL([.49,.12,.76,.38,.91,.06][index], .63, .42),
      emissive: new T.Color().setHSL([.49,.12,.76,.38,.91,.06][index], .8, .18), emissiveIntensity: .7, roughness: .46,
    });
    sphere(swarm, shell, 0, .18, 0, index === 3 ? 1.4 : .71, index === 3 ? .13 : .4, index === 2 ? 1.2 : .68);
    const limbs: T.Mesh[] = [];
    for(let i=0;i<5;i++){
      const side=i%2?1:-1;
      const limb=sphere(swarm,shell,side*(.21+i*.13),-.09,(i-2)*.24,.075,index===0?.73:.13,index===0?.085:.63);
      limbs.push(limb);
    }
    for (const side of [-1,1]) sphere(swarm, windowMat, side*.24, .26, -.56, .075, .075, .08);
    return { swarm, limbs };
  });
  const school = Array.from({ length: 13 }, () => {
    const specimens = species.map(({ swarm }) => swarm.clone());
    scene.add(...specimens);
    return specimens;
  });
  const dustPositions = new Float32Array(400 * 3);
  const dustGeometry = new T.BufferGeometry();
  dustGeometry.setAttribute('position', new T.BufferAttribute(dustPositions, 3));
  const dust = new T.Points(dustGeometry, new T.PointsMaterial({color:0x9ac4b2,size:.075,transparent:true,opacity:.65,depthWrite:false}));
  dust.frustumCulled = false; scene.add(dust);
  const ring = new T.Mesh(new T.TorusGeometry(1,.018,5,72),new T.MeshBasicMaterial({ color:0x89ffe6,transparent:true,depthWrite:false }));
  ring.rotation.x=Math.PI/2;scene.add(ring);

  let stamp = '', oldRun = -1, heading = Math.PI, initialized = false;
  function fit() {
    const width = canvas.clientWidth, height = canvas.clientHeight;
    if (!width || !height) return;
    renderer.setSize(width, height, false);
    camera.aspect = width / height; camera.updateProjectionMatrix();
  }
  const resize = new ResizeObserver(fit); resize.observe(canvas); fit();
  return {
    render(dive: Dive, x: number, y: number, firstPerson: boolean, dt: number) {
      const chunk = Math.floor(y / segment);
      const next = dive.seed + ':' + chunk + ':' + dive.model;
      if (next !== stamp) {
        stamp = next;
        const start = chunk - Math.floor(count / 2);
        for (const cliff of cliffs) {
          for (let i=0;i<count;i++) {
            const depth = (start + i) * segment;
            const walls = trench(dive.seed, depth, dive.model);
            for (let j=0;j<strata.length;j++) {
              const k = (i * strata.length + j) * 3, n = hash(dive.seed, (start+i)*17+j+cliff.side*7);
              const rockX=cliff.side<0?walls.left:walls.right;
              cliff.points[k]=rockX*scale+cliff.side*(Math.abs(strata[j])*.31+(n-.45)*.55);
              cliff.points[k+1]=strata[j]+(n-.5)*.49;
              cliff.points[k+2]=-depth*scale+(j%2?.28:-.24);
              color.setHSL(.49+n*.052, .23+n*.24, .19+n*.17+j*.009);
              color.toArray(cliff.colors,k);
            }
          }
          cliff.geometry.attributes.position.needsUpdate=true;
          cliff.geometry.attributes.color.needsUpdate=true;
          cliff.geometry.computeVertexNormals();
        }
        for(let i=0;i<400;i++){
          const depth=(start+hash(dive.seed,chunk*501+i*3)*count)*segment;
          const walls=trench(dive.seed,depth,dive.model);
          dustPositions[i*3]=(walls.left+hash(dive.seed,i*3+4)*(walls.right-walls.left))*scale;
          dustPositions[i*3+1]=(hash(dive.seed,i*3+5)-.5)*15;
          dustPositions[i*3+2]=-depth*scale;
        }
        dustGeometry.attributes.position.needsUpdate=true;
      }
      const [dx,dy]=thrust[dive.heading];
      const nextHeading=Math.atan2(-dx,dy);
      const reset=!initialized||oldRun!==dive.seed;
      initialized=true;oldRun=dive.seed;
      heading=reset?nextHeading:heading+Math.atan2(Math.sin(nextHeading-heading),Math.cos(nextHeading-heading))*(1-Math.exp(-7*dt));
      focus.set(x*scale,0,-y*scale);
      rover.position.copy(focus);
      rover.rotation.y=heading;rover.rotation.z=-dive.vx*.0019;
      rover.visible=!firstPerson;
      const forwardX=-Math.sin(heading), forwardZ=-Math.cos(heading);
      const cameraX=firstPerson?focus.x+forwardX*.65:focus.x-forwardX*6.7;
      const cameraZ=firstPerson?focus.z+forwardZ*.65:focus.z-forwardZ*6.7;
      rig.set(cameraX,firstPerson?.28:4.7,cameraZ);
      if(reset||camera.position.distanceTo(rig)>40)camera.position.copy(rig);
      else camera.position.lerp(rig,1-Math.exp(-(firstPerson?20:8)*dt));
      target.set(focus.x+forwardX*(firstPerson?12:5), firstPerson?.10:-1.6, focus.z+forwardZ*(firstPerson?12:5));
      camera.lookAt(target);
      beam.position.set(focus.x,.44,focus.z);beamSpot.position.copy(target);
      const scanAge=dive.step-dive.sonar;
      ring.visible=scanAge>=0&&scanAge<13;
      ring.position.set(dive.sonarX*scale,.06,-dive.sonarY*scale); ring.scale.setScalar(1+scanAge*1.3);
      ring.material.opacity=Math.max(0, .85-scanAge*.055);
      const found=nearby(dive.seed,y-620,y+620,dive.step,dive.model);
      school.forEach((variants,i)=>{
        const fish=found[i];
        variants.forEach((model,species)=>{
          model.visible=fish?.family===species;
          if(!model.visible || !fish)return;
          model.position.set(fish.x*scale,Math.sin(dive.step*.11+fish.phase)*.24,-fish.y*scale);
          model.rotation.y=fish.facing*Math.PI*.5;
          model.scale.setScalar(fish.size*scale);
          for(let k=1;k<6;k++)model.children[k].rotation.x=Math.sin(dive.step*.26+fish.phase+k*.9)*.37;
        });
      });
      renderer.render(scene,camera);
    },
    dispose() {
      resize.disconnect();
      scene.traverse(item=>{
        if(item instanceof T.Mesh||item instanceof T.Points) {
          item.geometry.dispose();
          if(item.material instanceof T.Material)item.material.dispose();
        }
      });
      renderer.dispose();
    },
  };
}
