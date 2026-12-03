import { creatureWarning, diveTickScale } from './simulation';
import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { type Dive, hash, nearby, trench, thrust } from './simulation';

const scale = .055;
const segment = 20;
const count = 80;
const strata = [-12,-9,-7,-5,-3,-1.5,0,1.5,3,5,7,9,12];
const fogColor = 0x061f2c;

export function createTrenchView(canvas: HTMLCanvasElement) {
  const renderer = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.4));
  renderer.toneMapping = T.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  const scene = new T.Scene();
  scene.background = new T.Color(fogColor);
  const fog = new T.FogExp2(fogColor, .016);
  scene.fog = fog;
  const shelfWater = new T.Color(0x146579);
  const midWater = new T.Color(0x0b2a38);
  const abyssWater = new T.Color(0x04111a);
  const camera = new T.PerspectiveCamera(63, 1, .07, 130);
  const focus = new T.Vector3(), target = new T.Vector3(), rig = new T.Vector3();
  scene.add(new T.HemisphereLight(0x82bbc1, 0x07121e, 1.22));
  const rim = new T.DirectionalLight(0x65b9d1, 2.3);rim.position.set(-5,12,8);scene.add(rim);
  const beam = new T.SpotLight(0xffedcd, 385, 47, .44, .54, 1.65);
  const beamSpot = new T.Object3D();
  beam.target = beamSpot;
  scene.add(beam, beamSpot);

  const vertexCount = count * strata.length;
  const rock = new T.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: .79, side: T.DoubleSide });
  rock.onBeforeCompile = shader => {
    shader.vertexShader = 'varying vec3 vRock;\n'+shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvRock=position;');
    shader.fragmentShader=`varying vec3 vRock;
float rockHash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float rockNoise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(rockHash(i),rockHash(i+vec2(1,0)),f.x),mix(rockHash(i+vec2(0,1)),rockHash(i+vec2(1,1)),f.x),f.y);}
`+shader.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
      vec2 stone=vRock.yz+vec2(sin(vRock.x*.7)*.7,vRock.x*.4);
      float grain=rockNoise(stone*1.1)*.55+rockNoise(stone*3.7)*.3+rockNoise(stone*11.)*.15;
      diffuseColor.rgb*=.78+grain*.32;
`);
  };
  const color = new T.Color();
  const silhouettes = [0x123341,0x1b4653].map(shade=>new T.MeshBasicMaterial({color:shade,side:T.DoubleSide}));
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
    silhouettes.forEach((material,index)=>{
      const silhouette=new T.Mesh(geometry,material);
      silhouette.frustumCulled=false;
      silhouette.position.set(side*(3.7+index*4),0,-15-index*16);
      silhouette.scale.z=1.28+index*.17;
      scene.add(silhouette);
    });
    return { side, geometry, points, colors };
  });
  const hull = new T.MeshStandardMaterial({ color: 0xf2bd61, metalness: .12, roughness: .37, emissive:0x7d4d11,emissiveIntensity:.23 });
  const trim = new T.MeshStandardMaterial({ color: 0x453747, metalness: .69, roughness: .39 });
  const windowMat = new T.MeshStandardMaterial({ color: 0x8dd3cc, emissive: 0x34615b, roughness: .22 });
  const rover = new T.Group();
  scene.add(rover);
  function sphere(parent: T.Group, mat: T.Material, x: number, y: number, z: number, a: number, b: number, c: number) {
    const part = new T.Mesh(new T.SphereGeometry(1, 32, 20), mat);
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

  const porthole = new T.Mesh(new T.TorusGeometry(.36,.055,10,40),trim);
  porthole.position.set(0,.19,-1.34);rover.add(porthole);
  const turbineMaterial=new T.MeshStandardMaterial({color:0x173b4c,metalness:.6,roughness:.31});
  for(const side of [-1,1]){
    const propeller=new T.Group();propeller.position.set(side*.76,-.13,1.12);
    for(let i=0;i<4;i++){
      const blade=sphere(propeller,turbineMaterial,Math.cos(i*Math.PI/2)*.10,Math.sin(i*Math.PI/2)*.10,0,.15,.045,.04);
      blade.rotation.z=i*Math.PI/2;
    }
    rover.add(propeller);propeller.name='propeller';
    const fin=new T.Shape();fin.moveTo(0,0);fin.quadraticCurveTo(.47,.16,.53,.60);fin.quadraticCurveTo(.13,.41,0,.34);
    const geometry=new T.ExtrudeGeometry(fin,{depth:.045,bevelEnabled:true,bevelSegments:2,steps:1,bevelSize:.025,bevelThickness:.025});
    const stabilizer=new T.Mesh(geometry,hull);stabilizer.position.set(side*.45,.0,.76);stabilizer.scale.x=side;stabilizer.rotation.x=Math.PI/2;rover.add(stabilizer);
  }
  // The world uses actual downward Y. X remains the simulation's lateral axis.
  const backgroundGlow=new T.PointLight(0x276d88,90,45,2);scene.add(backgroundGlow);
  const frontLight=new T.PointLight(0xffe6b7,45,19,1.3);scene.add(frontLight);
  const wallLights=[-1,1].map(side=>{const light=new T.PointLight(0x64c9c5,18,34,2);scene.add(light);return {side,light};});
  const shaftGeometry=new T.CylinderGeometry(.14,3.2,28,18,1,true);
  const shaftMaterial=new T.MeshBasicMaterial({color:0x8be9d8,transparent:true,opacity:.055,side:T.DoubleSide,depthWrite:false,blending:T.AdditiveBlending});
  const shafts=[-7,0,7].map((offset,index)=>{const shaft=new T.Mesh(shaftGeometry,shaftMaterial.clone());shaft.material.opacity=index===1?.035:.055;scene.add(shaft);return {offset,shaft};});
  const branches:T.BufferGeometry[]=[];
  for(let i=0;i<7;i++){
    const geometry=new T.CylinderGeometry(.025,.055,.6,6),axis=new T.Vector3(Math.sin(i*2.4)*.5,1,Math.cos(i*2.4)*.5).normalize();
    geometry.applyQuaternion(new T.Quaternion().setFromUnitVectors(new T.Vector3(0,1,0),axis));
    geometry.translate(axis.x*.25,axis.y*.25+(i%3)*.10,axis.z*.25);branches.push(geometry);
  }
  const coralGeometry=mergeGeometries(branches);branches.forEach(geometry=>geometry.dispose());
  const corals=new T.InstancedMesh(coralGeometry,new T.MeshStandardMaterial({color:0x82bbc1,emissive:0x164959,emissiveIntensity:.65,roughness:.6}),160);
  corals.frustumCulled=false;scene.add(corals);
  const sponges=new T.InstancedMesh(new T.LatheGeometry([new T.Vector2(.18,0),new T.Vector2(.25,.12),new T.Vector2(.20,.6),new T.Vector2(.27,.75),new T.Vector2(.20,.78),new T.Vector2(.13,.60)],24),new T.MeshStandardMaterial({color:0x579a9e,emissive:0x163f48,emissiveIntensity:.3,roughness:.72,side:T.DoubleSide}),160);
  const kelpCurve=new T.CatmullRomCurve3([new T.Vector3(),new T.Vector3(.08,.38,.03),new T.Vector3(-.12,.8,.02),new T.Vector3(.09,1.3,0)]);
  const kelpMaterial=new T.MeshStandardMaterial({color:0x4c9a83,roughness:.6,side:T.DoubleSide});
  const kelpTime={value:0};kelpMaterial.onBeforeCompile=shader=>{shader.uniforms.kelpTime=kelpTime;shader.vertexShader=shader.vertexShader.replace('#include <common>','#include <common>\nuniform float kelpTime;').replace('#include <begin_vertex>','#include <begin_vertex>\ntransformed.x+=sin(kelpTime+position.y*3.)*position.y*position.y*.06;');};
  const kelp=new T.InstancedMesh(new T.TubeGeometry(kelpCurve,24,.065,8,false),kelpMaterial,160);
  const growths=[corals,sponges,kelp],emptyGrowth=new T.Matrix4().makeScale(0,0,0);
  for(const growth of [sponges,kelp]){growth.frustumCulled=false;scene.add(growth);}

  const outcropMaterial=new T.MeshStandardMaterial({color:0xffffff,flatShading:true,roughness:.92});
  const outcrops=new T.InstancedMesh(new T.IcosahedronGeometry(1,1),outcropMaterial,160);
  outcrops.frustumCulled=false;scene.add(outcrops);
  const coralPose=new T.Object3D();
  const rockA=new T.Vector3(),rockB=new T.Vector3(),rockC=new T.Vector3();
  const coralNormal=new T.Vector3(),coralEdge=new T.Vector3(),coralUp=new T.Vector3(0,1,0);
  const species = Array.from({ length: 6 }, (_, index) => {
    const swarm = new T.Group();
    const shell = new T.MeshStandardMaterial({
      color: new T.Color().setHSL([.49,.12,.76,.38,.91,.06][index], .63, .42),
      emissive: new T.Color().setHSL([.49,.12,.76,.38,.91,.06][index], .8, .18), emissiveIntensity: .7, roughness: .46,
    });
    const limbs: T.Mesh[] = [];
    if(index===0){
      const bell=new T.Mesh(new T.LatheGeometry([new T.Vector2(0,.68),new T.Vector2(.29,.64),new T.Vector2(.62,.44),new T.Vector2(.77,.08),new T.Vector2(.72,-.03),new T.Vector2(.60,.015)],40),shell);swarm.add(bell);
      for(let j=0;j<7;j++){
        const angle=j*Math.PI*2/7;
        const curve=new T.CatmullRomCurve3(Array.from({length:8},(_,k)=>new T.Vector3(Math.cos(angle)*(.48+Math.sin(k*.7)*.12),-.02-k*.19,Math.sin(angle)*(.48+Math.sin(k*.8)*.12))));
        const tendril=new T.Mesh(new T.TubeGeometry(curve,16,.025,5,false),windowMat);swarm.add(tendril);limbs.push(tendril);
      }
    }else if(index===3){
      sphere(swarm,shell,0,.03,0,.42,.18,.79);
      const wing=new T.Shape();wing.moveTo(0,-.55);wing.bezierCurveTo(.8,-.4,1.8,.4,1.7,.58);wing.bezierCurveTo(.73,.65,.29,.31,0,.68);wing.closePath();
      for(const side of [-1,1]){
        const mesh=new T.Mesh(new T.ExtrudeGeometry(wing,{depth:.045,bevelEnabled:true,bevelSize:.04,bevelThickness:.03,bevelSegments:2,curveSegments:12}),shell);mesh.rotation.x=-Math.PI/2;mesh.scale.x=side;swarm.add(mesh);limbs.push(mesh);
      }
      const tail=new T.CatmullRomCurve3([new T.Vector3(0,0,.5),new T.Vector3(.13,0,1.2),new T.Vector3(.29,.04,1.8)]);swarm.add(new T.Mesh(new T.TubeGeometry(tail,20,.035,6,false),shell));
    }else{
      sphere(swarm,shell,0,.18,0,.46,.37,index===2?1.25:.85);
      const fin=new T.Shape();fin.moveTo(0,0);fin.quadraticCurveTo(.58,-.44,.68,0);fin.quadraticCurveTo(.58,.44,0,0);
      for(const side of [-1,1]){
        const paddle=new T.Mesh(new T.ExtrudeGeometry(fin,{depth:.035,bevelEnabled:true,bevelSize:.025,bevelThickness:.02,bevelSegments:2}),shell);paddle.position.set(side*.34,.13,.2);paddle.rotation.y=side*Math.PI/2;swarm.add(paddle);limbs.push(paddle);
      }
      const tail=sphere(swarm,shell,0,.18,.92,.44,.28,.08);limbs.push(tail);
    }
    for (const side of [-1,1]) sphere(swarm,windowMat,side*.21,.28,-.54,.065,.09,.08);
    return { swarm, limbs };
  });
  const school = Array.from({ length: 13 }, () => {
    const specimens = species.map(({ swarm }) => swarm.clone());
    scene.add(...specimens);
    return specimens;
  });
  const warningGeometry=new T.RingGeometry(.9,1,16,1,Math.PI*.09,Math.PI*1.82);
  const warningRings=school.map(()=>{
    const marker=new T.Mesh(warningGeometry,new T.MeshBasicMaterial({
      color:0xff916f,transparent:true,side:T.DoubleSide,depthWrite:false,
    }));
    scene.add(marker);
    return marker;
  });
  const dustPositions = new Float32Array(400 * 3);
  const dustGeometry = new T.BufferGeometry();
  dustGeometry.setAttribute('position', new T.BufferAttribute(dustPositions, 3));
  const dustSprite = document.createElement('canvas');
  dustSprite.width = dustSprite.height = 32;
  const dustContext = dustSprite.getContext('2d')!;
  const fade = dustContext.createRadialGradient(16, 16, 1, 16, 16, 16);
  fade.addColorStop(0, 'rgba(255,255,255,1)');
  fade.addColorStop(.42, 'rgba(255,255,255,.55)');
  fade.addColorStop(1, 'rgba(255,255,255,0)');
  dustContext.fillStyle = fade;
  dustContext.fillRect(0, 0, 32, 32);
  const dust = new T.Points(dustGeometry, new T.PointsMaterial({
    color: 0x9ac4b2, map: new T.CanvasTexture(dustSprite),
    size: .13, transparent: true, opacity: .65, depthWrite: false,
  }));
  dust.frustumCulled = false; scene.add(dust);
  const ring = new T.Mesh(new T.TorusGeometry(1,.018,5,72),new T.MeshBasicMaterial({ color:0x89ffe6,transparent:true,depthWrite:false }));
  ring.rotation.x=Math.PI/2;scene.add(ring);

  let stamp = '', oldRun = -1, initialized = false;
  function fit() {
    const width = canvas.clientWidth, height = canvas.clientHeight;
    if (!width || !height) return;
    renderer.setSize(width, height, false);
    camera.aspect = width / height; camera.updateProjectionMatrix();
  }
  const resize = new ResizeObserver(fit); resize.observe(canvas); fit();
  return {
    render(dive: Dive, x: number, y: number, firstPerson: boolean, dt: number) {
      const depthTint=Math.max(0,y-148);
      fog.color.copy(shelfWater).lerp(midWater,Math.min(1,depthTint/1500))
        .lerp(abyssWater,Math.min(1,Math.max(0,depthTint-1500)/5200));
      fog.density=.013+.008*Math.min(1,depthTint/6200);
      (scene.background as T.Color).copy(fog.color);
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
              const relief=Math.sin(depth*.017+j*.62)*.35+Math.sin(depth*.047+j*1.7)*.14+(n-.5)*.24;
              cliff.points[k]=rockX*scale+cliff.side*(Math.abs(strata[j])*.31+Math.max(-.25,relief));
              cliff.points[k+1]=-depth*scale+(j%2?.13:-.11);
              cliff.points[k+2]=strata[j]+(n-.5)*.49;
              const shelf=1-Math.min(1,Math.max(0,depth-148)/5500);
              color.setHSL(.506+n*.025,.34+n*.10,.12+shelf*.055+n*.06+j*.004);
              color.toArray(cliff.colors,k);
            }
          }
          cliff.geometry.attributes.position.needsUpdate=true;
          cliff.geometry.attributes.color.needsUpdate=true;
          cliff.geometry.computeVertexNormals();
          cliff.geometry.computeBoundingSphere();
        }
        for(let i=0;i<400;i++){
          const depth=(start+hash(dive.seed,chunk*501+i*3)*count)*segment;
          const walls=trench(dive.seed,depth,dive.model);
          dustPositions[i*3]=(walls.left+hash(dive.seed,i*3+4)*(walls.right-walls.left))*scale;
          dustPositions[i*3+1]=-depth*scale;
          dustPositions[i*3+2]=(hash(dive.seed,i*3+5)-.5)*15;
        }
        dustGeometry.attributes.position.needsUpdate=true;
        for(let i=0;i<160;i++){
          const row=start+Math.floor(i/2);
          const slot=i%2;
          const worldKey=row*97+slot;
          const side=i%2===0?-1:1;
          const depth=(row+hash(dive.seed,worldKey*809)*.8)*segment;
          const walls=trench(dive.seed,depth,dive.model);
          const centerZ=(hash(dive.seed,row*827+Math.floor(slot/2)*37)-.5)*15;
          const scaleRock=.30+hash(dive.seed,worldKey*811)*.70;
          coralPose.position.set((side<0?walls.left:walls.right)*scale+side*(.35+scaleRock*.55),-depth*scale,centerZ+(hash(dive.seed,worldKey*821)-.5)*3.2);
          coralPose.rotation.set(hash(dive.seed,worldKey*13)*.7,hash(dive.seed,worldKey*17)*6.28,hash(dive.seed,worldKey*19)*.7);
          coralPose.scale.set(scaleRock,scaleRock*(.62+hash(dive.seed,worldKey*23)*.7),scaleRock);
          coralPose.updateMatrix();outcrops.setMatrixAt(i,coralPose.matrix);
          color.setHSL(.49+hash(dive.seed,worldKey*29)*.08,.34,.30+hash(dive.seed,worldKey*31)*.17);outcrops.setColorAt(i,color);
        }
        outcrops.instanceMatrix.needsUpdate=true;
        if(outcrops.instanceColor)outcrops.instanceColor.needsUpdate=true;
        for(let i=0;i<160;i++){
          const group=Math.floor(i/2);
          const worldRow=start+group;
          const cliff=cliffs[group%2];
          const row=Math.min(count-2,worldRow-start);
          const column=2+Math.floor(hash(dive.seed,worldRow*4)*3);
          const vertex=row*strata.length+column;
          rockA.fromArray(cliff.points,vertex*3);
          rockB.fromArray(cliff.points,(vertex+strata.length)*3);
          rockC.fromArray(cliff.points,(vertex+strata.length+1)*3);
          coralNormal.subVectors(rockB,rockA).cross(coralEdge.subVectors(rockC,rockA)).normalize();
          if(coralNormal.x*cliff.side>0)coralNormal.negate();
          const along=.14+hash(dive.seed,worldRow*37+i%2)*.49;
          const across=.09+hash(dive.seed,worldRow*41+i%2)*.20;
          coralPose.position.copy(rockA).multiplyScalar(1-along-across)
            .addScaledVector(rockB,along).addScaledVector(rockC,across).addScaledVector(coralNormal,.04);
          coralPose.quaternion.setFromUnitVectors(coralUp,coralNormal);
          coralPose.scale.setScalar(.92+hash(dive.seed,worldRow*53+i%2)*1.36);
          coralPose.updateMatrix();
          const family=Math.floor(hash(dive.seed,worldRow*71+i%2)*3);
          growths.forEach((growth,index)=>growth.setMatrixAt(i,index===family?coralPose.matrix:emptyGrowth));
        }
        growths.forEach(growth=>growth.instanceMatrix.needsUpdate=true);
      }
      kelpTime.value=performance.now()/1000;
      const [dx,dy]=thrust[dive.heading];
      const reset=!initialized||oldRun!==dive.seed;
      initialized=true;oldRun=dive.seed;
      focus.set(x*scale,-y*scale,0);
      rover.position.copy(focus);
      const pitch=Math.atan2(dy,Math.max(.35,Math.abs(dx)))*.62;
      rover.rotation.set(-pitch*.38,Math.PI+.48+dx*.32,-dx*.24);rover.scale.setScalar(1.15);
      rover.visible=!firstPerson;
      for(const part of rover.children)if(part.name==='propeller')part.rotation.z+=dt*14;
      // A stable vertical frame keeps descent readable during lateral steering.
      const portrait=camera.aspect<.85;
      const corridor=trench(dive.seed,y,dive.model);
      const centerX=(corridor.left+corridor.right)*scale*.5;
      rig.set(firstPerson?focus.x:centerX+(focus.x-centerX)*.35,focus.y+(firstPerson?.35:4.8),firstPerson?1.0:portrait?19/camera.aspect:21.5);
      if(reset||camera.position.distanceTo(rig)>40)camera.position.copy(rig);
      else camera.position.lerp(rig,1-Math.exp(-12*dt));
      target.set((firstPerson?focus.x:centerX)+dx*.45,focus.y-(firstPerson?6.5:4.8),firstPerson?-2.8:0);
      camera.lookAt(target);
      beam.position.set(focus.x,focus.y+.2,1.3);beamSpot.position.set(focus.x+dx*2,focus.y-12,-1);
      backgroundGlow.position.set(focus.x,focus.y+13,-7);
      frontLight.position.set(focus.x+3,focus.y+3,5);
      wallLights.forEach(({side,light})=>light.position.set(focus.x+side*13,focus.y-2,1.5));
      shafts.forEach(({offset,shaft})=>shaft.position.set(focus.x+offset,focus.y-23,-4.5));
      const scanAge=(dive.step-dive.sonar)*diveTickScale(dive.model);
      ring.visible=scanAge>=0&&scanAge<13;
      ring.rotation.x=0;ring.position.set(dive.sonarX*scale,-dive.sonarY*scale,.06); ring.scale.setScalar(1+scanAge*1.3);
      ring.material.opacity=Math.max(0, .85-scanAge*.055);
      const found=nearby(dive.seed,y-620,y+620,dive.step,dive.model);
      school.forEach((variants,i)=>{
        const fish=found[i];
        const marker=warningRings[i];
        const warning=fish?creatureWarning(dive,fish):0;
        marker.visible=Boolean(fish&&warning>0);
        if(fish&&marker.visible){
          marker.position.set(fish.x*scale,-fish.y*scale,.45);
          marker.quaternion.copy(camera.quaternion);
          marker.scale.setScalar((fish.size+7)*scale);
          marker.material.opacity=warning*.9;
        }
        variants.forEach((model,species)=>{
          model.visible=fish?.family===species;
          if(!model.visible || !fish)return;
          model.position.set(fish.x*scale,-fish.y*scale,Math.sin(dive.step*diveTickScale(dive.model)*.11+fish.phase)*.24);
          model.rotation.set(.15*Math.sin(dive.step*diveTickScale(dive.model)*.12+fish.phase),fish.facing*Math.PI*.5,Math.sin(dive.step*diveTickScale(dive.model)*.08+fish.phase)*.16);
          model.scale.setScalar(fish.size*scale);
          for(let k=1;k<Math.min(6,model.children.length);k++)model.children[k].rotation.z=Math.sin(dive.step*diveTickScale(dive.model)*.20+fish.phase+k*.9)*.10;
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
