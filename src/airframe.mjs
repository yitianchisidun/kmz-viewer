import {fitCad} from './cad.mjs'
import * as T from 'three'
import {RoundedBoxGeometry} from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import {mergeGeometries} from 'three/examples/jsm/utils/BufferGeometryUtils.js'

// Original visual reconstruction in millimetres. Forward is -Z and up is +Y.
// Motor centres use the published DJI Matrice 4D and 3D series wheelbases.
export function makeAircraft(model='4TD',cad=null){
  const job=airframeSteps(model,cad)
  let part
  do{part=job.next()}while(!part.done)
  return part.value
}
export function* airframeSteps(model,cad=null){
  const small=model==='3TD'
  const group=(parent,name,x=0,y=0,z=0)=>{
    const obj=new T.Group()
    obj.name=name;obj.position.set(x,y,z);parent?.add(obj)
    return obj
  }
  const root=group(null,'Matrice '+model+' • visual reconstruction')
  root.scale.setScalar(.001)
  const body=group(root,'Airframe'),rotors=[]
  const paint=(color,metalness=.18,roughness=.48,emissive=0)=>new T.MeshStandardMaterial({color,metalness,roughness,emissive})
  const shell=paint(0xb5b9bf,.08,.58),top=paint(0xc7cace),edge=paint(0x777d84),slate=paint(0x383e45)
  const rubber=paint(0x161d22,.02,.75),carbon=paint(0x25272b,.14,.58),black=paint(0x080d11)
  const silver=paint(0xa8b3ba,.62,.22),copper=paint(0xbc7442,.36,.32),blue=paint(0x212f4a,.35,.12,0x0b1634)
  const teal=paint(0x1b4943,.44,.14,0x051b28),amber=paint(0xef8333),red=paint(0xff2b24,.08,.3,0xc10806),green=paint(0x44ff9f,.1,.18,0x19b96a)
  const white=paint(0xddedff,.22,.15,0x8b9ead)
  function part(o,geo,m,x,y,z){
    const obj=new T.Mesh(geo,m)
    obj.position.set(x,y,z);o.add(obj)
    return obj
  }
  const box=(o,m,x,y,z,w,h,d,r=0)=>part(o,r?new RoundedBoxGeometry(w,h,d,1,r):new T.BoxGeometry(w,h,d),m,x,y,z)
  function cyl(o,m,x,y,z,r,h,axis='y',r2=r,n=24){
    const mesh=part(o,new T.CylinderGeometry(r,r2,h,n),m,x,y,z)
    if(axis==='z')mesh.rotation.x=-Math.PI/2
    if(axis==='x')mesh.rotation.z=Math.PI/2
    return mesh
  }
  // Cross-sections are rounded rectangles in XY, ordered along local Z.
  // Their changing profiles form the waist, the shoulders and the blade twist.
  function loft(o,m,stations,corners=4){
    const points=[],indices=[],count=4*(corners+1)
    for(const [z,w,h,y=0,r=1,x=0,angle=0] of stations){
      const radius=Math.min(w*.49,h*.49,r)
      for(let q=0;q<4;q++)for(let j=0;j<=corners;j++){
        const a=(q+j/corners)*Math.PI/2
        const u=(q===0||q===3?1:-1)*(w/2-radius)+radius*Math.cos(a)
        const v=(q<2?1:-1)*(h/2-radius)+radius*Math.sin(a)
        points.push(x+Math.cos(angle)*u-Math.sin(angle)*v,y+Math.sin(angle)*u+Math.cos(angle)*v,z)
      }
    }
    const last=(stations.length-1)*count
    for(let i=0;i<last;i++){
      const j=(i+1)%count?i+1:i+1-count
      indices.push(i,j,i+count,j,j+count,i+count)
    }
    for(let j=1;j<count-1;j++)indices.push(0,j+1,j,last,last+j,last+j+1)
    const geo=new T.BufferGeometry()
    geo.setAttribute('position',new T.Float32BufferAttribute(points,3))
    geo.setIndex(indices);geo.computeVertexNormals()
    return part(o,geo,m,0,0,0)
  }
  const graphite=paint(0x41454b,.22,.38),ceramic=paint(0xd4d6d8,.07,.4)
  const glass=paint(0x08151e,.38,.18),violet=paint(0x303151,.35,.12)
  function lens(o,x,y,z,r,material=teal){
    const rim=group(o,'Optics',x,y,z)
    for(const [scale,d,mat] of [[1,0,graphite],[.93,.55,black],[.84,1,slate],[.80,1.3,glass],[.68,1.55,material],[.56,1.75,black],[.4,1.9,glass]]){
      cyl(rim,mat,0,0,-d,r*scale,1.4,'z',r*scale,32)
    }
    const flare=part(rim,new T.TorusGeometry(.61*r,.052*r,5,18,1.2),silver,0,0,-2.7)
    flare.rotation.z=1.46
    cyl(rim,white,-.27*r,.3*r,-2.68,r*.088,.28,'z',r*.088,12)
    cyl(rim,material,.27*r,-.24*r,-2.68,r*.15,.25,'z',r*.15,12)
  }
  function screw(o,x,y,z,axis='y'){
    cyl(o,edge,x,y,z,1.8,1.1,axis,1.8,12)
    cyl(o,rubber,x,y,z,1.03,1.25,axis,1.03,6)
  }
  const ground=small?-90:-116,shoulder=small?-107:-135
  const hull=group(body,'Weather sealed fuselage')
  if(small)hull.scale.set(.91,.8,.84)
  // Continuous shell, recessed battery, underbody skids and contact rails.
  const profile=[[-160,67,18,4],[-156,87,27,6],[-139,103,33,7],[-97,110,41,5],[-56,114,44,4],[35,115,45,3],[100,108,41,3],[136,98,35,2],[151,80,26,1],[154,72,19,0]]
  loft(hull,shell,profile.map(([z,w,h,y])=>[z,w,h,y,14]))
  loft(hull,edge,profile.map(([z,w,h,y])=>[z,w-.7,4,y-h/2+1,2]))
  loft(hull,shell,[[-89,90,46,-26,14],[-81,105,86,-48,14],[-62,109,99,-53,16],[50,110,99,-53,15],[99,102,93,-50,16],[133,94,76,-41,14],[147,74,47,-29,11]])
  box(hull,slate,0,-73,20,95,62,179,11)
  box(hull,edge,0,-77,24,90,58,171,10)
  box(hull,graphite,0,-105,27,71,4,116,2)
  for(const s of [-1,1]){
    yield
    box(hull,shell,47*s,-76,15,13,60,187,6)
    box(hull,edge,s*47,-106,15,12,5,180,2)
    box(body,graphite,s*(small?42:47),ground+5,12,12,10,small?143:178,4)
    box(body,rubber,s*(small?42:47),ground+1.5,12,10,3,small?140:173,1)
    for(let n=-1;n<=1;n++)box(body,copper,s*(small?42:47),ground+1,14+25*n,8,2,17)
    box(hull,slate,s*54.8,-49,-16,3,28,46,1)
    box(hull,edge,s*55,-71,22,1.6,1,121)
    box(hull,edge,s*55,-54,44,2,34,1)
    box(hull,slate,s*55,-48,65,2,19,29,1)
    box(hull,shell,s*56,-48,65,2.5,14,24,1)
    for(let j=0;j<4;j++)box(hull,edge,s*57.4,-48,60+j*3,1,8,1)
    cyl(hull,rubber,s*55,-45,-57,4,3,'x')
    cyl(hull,silver,s*57,-45,-57,2.6,1,'x')
    box(hull,edge,s*56.5,-48,-16,2,20,38,1)
    for(let j=0;j<7;j++)box(hull,rubber,s*57.8,-48,-29+j*4.3,1,14,1.6).rotation.x=.25
    for(const z of [-56,48,68])screw(hull,s*55.7,-34,z,'x')
    cyl(hull,slate,s*31,-104,69,9,6)
    cyl(hull,glass,s*31,-107,69,7,2)
  }
  cyl(hull,black,0,-107,9,13,5)
  cyl(hull,white,0,-110,9,10,2)
  // Upper service hatch, beacon and RTK dome.
  box(hull,edge,0,25,0,46,3,92,1)
  box(hull,top,0,26.5,0,44,3,90,1)
  box(hull,edge,0,28,-12,19,1,7)
  box(hull,slate,0,29,-12,14,1,4)
  for(const s of [-1,1])for(const z of [-37,0,37])screw(hull,s*29,25.8,z)
  cyl(hull,edge,0,24,-93,11,4)
  cyl(hull,ceramic,0,27,-93,8.8,5,'y',10)
  cyl(hull,top,0,22,89,29,7,'y',27)
  cyl(hull,shell,0,38,89,22,31,'y',27,48)
  cyl(hull,top,0,54,89,20,2,'y',22,48)
  for(const end of [-1,1]){
    yield
    const visor=group(hull,'Binocular vision',0,1,end*(end<0?145:137))
    if(end>0)visor.rotation.y=Math.PI
    for(const s of [-1,1]){
      const eye=group(visor,'Fisheye',s*35,1,0)
      eye.rotation.y=-s*.24
      box(eye,shell,0,0,-2,31,36,43,14)
      lens(eye,0,0,-23,10,blue)
      screw(eye,0,13,-20,'z')
    }
    box(visor,slate,0,-11,2,46,16,24,6)
    for(let i=-4;i<=4;i++)box(visor,black,4*i,-13,-10,2,8,2)
  }
  box(hull,slate,0,-42,137,58,36,9,4)
  for(let i=0;i<7;i++)box(hull,black,0,-54+i*4,142,49,2,2)
  for(let i=0;i<4;i++)box(hull,green,-10.5+i*7,-18,147,4.5,2,2)
  // Each boom is swept into the shoulder and rises to a separate motor bell.
  const radius=small?119:137
  for(const s of [-1,1])for(const end of [-1,1]){
    yield
    const front=end<0,x=s*(small?179.95:front?191.5:171.5),z=end*(small?145.7:170.8)
    const y=(small?32:65.5)-(front?7:0)
    const boom=group(body,'Fixed boom',s*(small?39:43),-2,end*(small?63:79))
    const dx=x-boom.position.x,dz=z-boom.position.z,length=Math.hypot(dx,dz)
    boom.rotation.y=Math.atan2(dx,dz)
    const dy=y+2
    const sections=[[0,63,38,0],[13,48,31,3],[29,33,24,dy*.13],[49,26,22,dy*.25],[length-36,21,20,dy*.80],[length-19,24,20,dy*.92],[length-8,30,21,dy],[length+1,31,20,dy]]
    loft(boom,shell,sections.map(([z,w,h,y])=>[z,w,h,y,7]))
    loft(boom,edge,sections.map(([z,w,h,y])=>[z,w+.32,1.25,y-2,.4]),1)
    if(front){
      const badge=group(boom,'Position lamp',0,dy*.19,38)
      badge.rotation.x=-Math.atan2(dy,length)
      box(badge,edge,-s*14,0,0,3,8,20,1.5)
      box(badge,amber,-s*15,0,0,3,6,18,1.5)
    }
    const fin=group(boom,'Propeller stop',0,dy*.60+9,length*.60)
    box(fin,top,0,6,0,6,24,12,3).rotation.x=.23
    box(fin,edge,0,18,2.8,5,2,8,1)
    const motor=group(body,'Brushless motor',x,y,z)
    const hub=small?19.05:16.6
    cyl(motor,shell,0,-1,0,hub,18,'y',hub-1.5,36).scale.z=(small?21.8:18.05)/hub
    cyl(motor,edge,0,-10,0,hub-1.5,3,'y',10)
    cyl(motor,front?red:green,0,-12,0,8,2)
    cyl(motor,rubber,0,9,0,hub-.6,3)
    cyl(motor,copper,0,12,0,13,4)
    cyl(motor,carbon,0,19,0,hub-1,14,'y',hub-.5,40)
    cyl(motor,slate,0,26,0,11,3,'y',hub-1)
    cyl(motor,black,0,29,0,6.5,4)
    for(let i=0;i<12;i++){
      const a=i*Math.PI/6
      const slot=group(motor,'Winding')
      slot.rotation.y=a
      box(slot,black,0,18,hub-.8,3.6,9,1).rotation.z=.18
      box(slot,copper,0,12,13,2.5,3,1)
      box(slot,black,0,27.5,8,2.3,1,5).rotation.y=.27
    }
    yield
    const rotor=group(root,'Rotor '+(rotors.length+1),x,y+31,z)
    rotor.userData.phase=s*end*(front ? .26 : .54)
    rotor.userData.direction=-s*end
    rotors.push(rotor)
    cyl(rotor,carbon,0,0,0,10,4)
    cyl(rotor,graphite,0,1.4,0,6,1)
    for(const sign of [1,-1]){
      const blade=group(rotor,'Swept blade')
      blade.rotation.y=sign*Math.PI/2
      const hand=s*end
      const stripe=small ? .92 : .16
      const vane=t=>[radius*t,9+16*Math.sin(t*Math.PI)**.65,3.9-2.9*t,
        1.2*Math.sin(t*3)-Math.max(t-.81,0)**2*155,.85,hand*(17*t*t-11*t),hand*(.46-.42*t)]
      const steps=[.05,.09,.16,.20,.32,.5,.68,.81,.89,.92,.97,1]
      for(const [from,to,paint] of [[.05,stripe,carbon],[stripe,small?1:.20,amber],[small?1:.20,1,carbon]]){
        if(from!==to)loft(blade,paint,steps.filter(t=>t>=from&&t<=to).map(vane),2)
      }
      screw(rotor,sign*7,2.15,0)
    }
  }
  // Damped mount and independently articulated axes. Camera layout is model specific.
  yield
  const cy=small?-48:-66,cz=shoulder+7
  const scale=small ? .82 : 1
  const mount=group(body,'Damping plate',0,small?-14:-17,cz)
  mount.scale.setScalar(scale)
  box(mount,graphite,0,0,4,75,10,49,4)
  for(const s of [-1,1])for(const d of [-1,1])cyl(mount,rubber,28*s,-5,4+14*d,6,9)
  const yaw=group(root,'Gimbal yaw',0,cy+scale*44,cz)
  yaw.scale.setScalar(scale)
  cyl(yaw,carbon,0,0,0,26,8)
  cyl(yaw,edge,0,-4,0,24,3)
  box(yaw,graphite,0,-9,24,36,14,42,6)
  box(yaw,graphite,0,-26,38,30,44,18,7)
  cyl(yaw,carbon,0,-44,38,17,13,'z')
  const roll=group(yaw,'Gimbal roll',0,-44,0)
  box(roll,slate,0,0,31,82,20,10,4)
  for(const side of [-1,1]){
    box(roll,edge,side*38,0,13,10,23,45,5)
    cyl(roll,graphite,side*38,0,0,16,12,'x')
    cyl(roll,edge,side*44,0,0,13,2,'x')
    cyl(roll,slate,side*45,0,0,11,1,'x')
    screw(roll,side*46,0,0,'x')
  }
  yield
  const pitch=group(roll,'Gimbal pitch')
  const height=small?52:65
  box(pitch,graphite,0,0,-1,66,height,54,12)
  box(pitch,black,0,0,-22,66.5,height+.3,8,4)
  box(pitch,edge,0,0,-26,66,height,9,4.4)
  box(pitch,slate,0,0,-30,61,height-5,4,2)
  for(const sign of [-1,1]){
    for(let j=0;j<7;j++)box(pitch,rubber,-18+6*j,sign*height/2,-5,3,1,15).rotation.y=.17
    for(const d of [-1,1])screw(pitch,sign*26,(height/2-7)*d,-32,'z')
  }
  function windowLens(x,y,r,glassColor){
    box(pitch,edge,x,y,-32.5,r*2.44,r*2.44,3,1.5)
    box(pitch,black,x,y,-34,r*2.2,r*2.2,2,1)
    lens(pitch,x,y,-35,r,glassColor)
  }
  if(small){
    windowLens(0,12,8,teal)
    lens(pitch,-13,-9,-33,12,violet)
    lens(pitch,13,-9,-33,11,teal)
  }else{
    lens(pitch,13.5,14.5,-33,11.65,teal)
    windowLens(-12.5,14,9.7,violet)
    windowLens(11.5,-10.5,10.25,teal)
    lens(pitch,-15,-8.5,-33,8.9,blue)
    lens(pitch,-15,-23,-33,4.6,teal)
    box(pitch,black,10,-26,-33,20,4,2,1)
    box(pitch,silver,10,-26,-34.2,16,1.7,1)
  }
  // Merge static surfaces by material. Keep just the seven animated joints separate.
  function* batchSteps(node,skip=[]){
    const byMaterial=new Map()
    node.updateWorldMatrix(true,true)
    const inverse=node.matrixWorld.clone().invert()
    const stack=[node]
    let count=0
    while(stack.length){
      const obj=stack.pop()
      if(skip.includes(obj))continue
      if(obj.isMesh){
        const geo=obj.geometry.index?obj.geometry.toNonIndexed():obj.geometry
        geo.deleteAttribute('uv')
        geo.applyMatrix4(new T.Matrix4().multiplyMatrices(inverse,obj.matrixWorld))
        if(!byMaterial.has(obj.material))byMaterial.set(obj.material,[])
        byMaterial.get(obj.material).push(geo)
        if(++count%24===0)yield
      }else for(let i=obj.children.length-1;i>=0;i--)stack.push(obj.children[i])
    }
    for(const obj of [...node.children])if(!skip.includes(obj))node.remove(obj)
    for(const [material,geos] of byMaterial)node.add(new T.Mesh(mergeGeometries(geos),material))
  }
  function batch(node){for(const _ of batchSteps(node)){}}
  yield
  yield* batchSteps(body)
  yield* batchSteps(pitch)
  yield* batchSteps(roll,[pitch])
  yield* batchSteps(yaw,[roll])
  rotors.forEach(o=>{batch(o);o.rotation.y=o.userData.phase})
  const frame={root,yaw,pitch,roll,rotors,radius,model}
  // Upgrade the existing joints in place. Rebuilding the temporary airframe
  // here would allocate and immediately discard a second full set of meshes.
  frame.installCad=parts=>{
    fitCad(frame,parts,lens,batch,{teal,blue,violet,black,carbon,copper,edge})
    delete frame.installCad
  }
  if(cad)frame.installCad(cad)
  return frame
}
