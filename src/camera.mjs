export {createPracticeScene} from './practice.mjs'
import {readCad} from './cad.mjs'
import * as T from 'three'
import {airframeSteps} from './airframe.mjs'
// Start CPU geometry in small idle slices. Do not allocate a WebGL context,
// upload buffers or request the CAD file until a flight camera is actually used.
const staged=new Map()
export function prepareAircraft(model){
  if(staged.has(model)||!window.requestIdleCallback)return
  const slot={job:airframeSteps(model)}
  staged.set(model,slot)
  function prepare(deadline){
    if(!slot.job)return
    const end=performance.now()+5
    while(deadline.timeRemaining()>1&&performance.now()<end){
      const part=slot.job.next()
      if(part.done){slot.frame=part.value;slot.job=null;return}
    }
    requestIdleCallback(prepare)
  }
  requestIdleCallback(prepare)
}
function takeAircraft(model){
  const slot=staged.get(model)
  staged.set(model,null)
  if(slot?.frame)return slot.frame
  const job=slot?.job||airframeSteps(model)
  if(slot)slot.job=null
  let part
  do{part=job.next()}while(!part.done)
  return part.value
}
const rad=Math.PI/180
export function createFlightCamera(canvas){
  const renderer=new T.WebGLRenderer({canvas,alpha:true,antialias:true})
  renderer.setPixelRatio(Math.min(1.65,devicePixelRatio))
  const camera=new T.PerspectiveCamera(45,1,.018,22000)
  const matrix=new T.Matrix4(),direction=new T.Vector3()
  const scene=new T.Scene()
  const fleet=new Map()
  let aircraft
  scene.add(new T.HemisphereLight(0xe0eeff,0xbec5ce,1.51))
  for(const [pos,power,tint] of [[[-3,5,-3],2.08,0xfff7ed],[[2,2,4],1.71,0xd8eaff],[[2,-1,-1],.55,0x7f94ab]]){
    const lamp=new T.DirectionalLight(tint,power)
    lamp.position.set(...pos)
    if(pos[0]<0){
      lamp.castShadow=true
      lamp.shadow.mapSize.set(1024,1024)
      Object.assign(lamp.shadow.camera,{left:-.39,right:.39,bottom:-.39,top:.39,near:5,far:8})
      lamp.shadow.camera.updateProjectionMatrix()
      lamp.shadow.normalBias=.0009
      lamp.shadow.bias=-.00018
      renderer.shadowMap.type=T.PCFSoftShadowMap
    }
    scene.add(lamp)
  }
  const pending=new Set()
  function install(model,data){
    if(!pending.has(model)||!data||fleet.get(model)?.cad)return
    const parts=readCad(model,data)
    const frame=fleet.get(model)
    frame.installCad(parts)
    frame.root.traverse(enableShadow)
  }
  function enableShadow(part){
    if(part.isMesh)part.castShadow=part.receiveShadow=true
  }
  function cache(model,frame){
    frame.root.traverse(enableShadow)
    const blur=new T.RingGeometry(12,frame.radius,64)
    const haze=new T.MeshBasicMaterial({color:0x657185,transparent:true,opacity:.16,side:T.DoubleSide,depthWrite:false})
    frame.disks=frame.rotors.map(o=>{
      const disk=new T.Mesh(blur,haze)
      disk.rotation.x=-Math.PI/2;o.add(disk)
      return disk
    })
    fleet.set(model,frame)
  }
  function select(model,request){
    if(request&&!pending.has(model)&&window.chrome?.webview){
      pending.add(model)
      window.chrome.webview.postMessage('airframe|'+model)
    }
    if(aircraft?.model===model)return
    if(aircraft)scene.remove(aircraft.root)
    if(!fleet.has(model))cache(model,takeAircraft(model))
    aircraft=fleet.get(model)
    scene.add(aircraft.root)
  }
  const stabilised=new T.Quaternion(),joints=new T.Euler(),axis=new T.Euler(),pivot=new T.Vector3()
  let size=''
  function render(w,h,opt){
    select(opt.model??'4TD',opt.model&&opt.mode!=='fpv')
    const ratio=opt.ratio??Math.min(1.65,devicePixelRatio)
    const key=w+'/'+h+'/'+ratio
    if(size!==key&&opt.mode!=='fpv'){renderer.setDrawingBufferSize(w,h,ratio);size=key}
    const {mode,state,spinning,time,az,el,distance,detail}=opt
    const pose=opt.pose
    const yaw=(state.yaw??opt.heading)*rad
    const pan=state.pan==null?yaw:state.pan*rad+(state.panBase==='aircraft'?yaw:0)
    const pitch=(state.pitch??-15)*rad,roll=(state.roll??0)*rad
    const lens=state.focal>0?Math.min(2400,state.focal):(opt.wide??24)
    const studio=mode==='model',first=mode==='fpv'
    // Convert the earth-referenced camera orientation into the mechanical
    // yaw → roll → pitch joint chain under the already tilted fuselage.
    aircraft.root.rotation.set(pose.bodyPitch*rad,-pose.yaw*rad,-pose.bodyRoll*rad,'YXZ')
    stabilised.setFromEuler(axis.set(pose.pitch*rad,-pose.pan*rad,-pose.roll*rad,'YXZ'))
    stabilised.premultiply(aircraft.root.quaternion.clone().invert())
    joints.setFromQuaternion(stabilised,'YZX')
    aircraft.yaw.rotation.y=joints.y
    aircraft.roll.rotation.z=joints.z
    aircraft.pitch.rotation.x=joints.x
    aircraft.rotors.forEach((o,i)=>{
      o.rotation.y=o.userData.phase+o.userData.direction*time*37
      aircraft.disks[i].visible=spinning
    })
    camera.aspect=w/h
    let camYaw,camPitch,camRoll=0
    if(first){
      // WGS84-local space: +X east, +Y up, -Z north.
      if(aircraft.opticalCenter)camera.position.set(...aircraft.opticalCenter)
      else if(aircraft.model==='3TD')camera.position.set(13,-9,-36)
      else camera.position.set(-12,14,-38)
      aircraft.pitch.localToWorld(camera.position)
      camYaw=pan;camPitch=pitch;camRoll=roll
      camera.fov=2*Math.atan(Math.tan((opt.diagonalFov??82)*rad/2)/Math.hypot(1,camera.aspect))/rad
    }else{
      camYaw=(studio?(detail?pose.yaw:opt.studioYaw)*rad:opt.chaseYaw*rad)+az*rad
      const slope=el*rad
      camera.position.set(-Math.sin(camYaw)*Math.cos(slope),Math.sin(slope),Math.cos(camYaw)*Math.cos(slope)).multiplyScalar(studio?distance*Math.max(1,1.58/camera.aspect)*(aircraft.model==='3TD' ? .91 : 1):distance)
      if(detail)camera.position.add(aircraft.pitch.getWorldPosition(pivot))
      camPitch=-slope+(studio&&!detail?-.024:detail?0:.082)
      camera.fov=studio?38:48
    }
    camera.rotation.set(camPitch,-camYaw,-camRoll,'YXZ')
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld()
    matrix.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse)
    renderer.shadowMap.enabled=studio
    if(!first)renderer.render(scene,camera)
    return {cad:aircraft.cad,matrix:matrix.elements,joints:[-joints.y/rad,joints.x/rad,-joints.z/rad],yaw:camYaw/rad,pitch:camPitch/rad,roll:camRoll/rad,focal:h/(2*Math.tan(camera.fov*rad/2)),lens,
      project(x,y,z){
        direction.set(x,y,z).applyMatrix4(matrix)
        if(direction.z< -1||direction.z>1)return null
        return {x:(direction.x+1)*w/2,y:(1-direction.y)*h/2}
      }}
  }
  return {render,install}
}
