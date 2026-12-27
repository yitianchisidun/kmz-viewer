import * as T from 'three'

// Self-contained optical test scene. The camera remains above H at 32 m.
// It never requests map imagery or uses a user's coordinates.
export function createPracticeScene(canvas){
  const gl=new T.WebGLRenderer({canvas,antialias:true,preserveDrawingBuffer:true})
  gl.setSize(800,450,false)
  const scene=new T.Scene(),camera=new T.PerspectiveCamera(50,16/9,.3,1400)
  camera.position.y=32
  scene.background=new T.Color(0x91cafa)
  scene.fog=new T.FogExp2(0xb5d4e7,.0026)
  scene.add(new T.HemisphereLight(0xfffaff,0x8b9bab,1.75))
  const sun=new T.DirectionalLight(0xffedd3,2.06)
  sun.position.set(5,9,4);scene.add(sun)
  const box=new T.BoxGeometry(),taper=new T.CylinderGeometry(.78,1,1,16)
  const cone=new T.ConeGeometry(1,1,7),pyramid=new T.ConeGeometry(1,1,10)
  const groups=new Map(),tmp=new T.Object3D()
  function solid(color,x,y,z,w,h,d,geo=box,ry=0,rz=0,rx=0){
    tmp.position.set(x,y,z);tmp.scale.set(w,h,d);tmp.rotation.set(rx,ry,rz,'YXZ')
    tmp.updateMatrix()
    if(!groups.has(geo))groups.set(geo,[])
    groups.get(geo).push([tmp.matrix.clone(),new T.Color(color)])
  }
  let seed=37
  function rand(){seed=seed*16807%2147483647;return seed/2147483647}
  const red=0xed492e,white=0xf6fbff,steel=0x576d7e,orange=0xffae2f
  solid(0x789667,0,-1,0,1500,2,1500)
  for(let i=0;i<94;i++){
    const a=i*2.4,r=395+rand()*170,h=38+rand()*117
    solid(i%2?0x537b73:0x4e717b,Math.sin(a)*r,h/2-4,Math.cos(a)*r,150,h,160,pyramid,a)
  }
  for(let i=0;i<1250;i++){
    const x=rand()*620-310,z=rand()*620-310
    if(Math.abs(x)<18||Math.abs(z)<17||Math.abs(x%80)<10||Math.abs(z%80)<10)continue
    const h=rand()*6+5
    solid(i%3?0x306747:0x4c8147,x,h*.47,z,h*.32,h,h*.32,cone)
  }
  for(let k=-3;k<=3;k++){
    for(const sign of [-1,1]){
      const x=k*80,z=sign*120
      solid(0x657784,x,.01,z,11,.12,240)
      solid(0x657784,z,.02,x,240,.1,11)
      for(let j=1;j<24;j++){
        solid(white,x,.1,sign*j*10,.22,.03,4)
        solid(white,sign*j*10,.1,x,4,.03,.22)
      }
      for(let j=-2;j<=2;j++){
        const bx=x+sign*24,bz=j*80+26,h=6+rand()*14
        solid(0xe0e3df,bx,h/2,bz,24,h,17)
        solid(0x3c6f92,bx,h,bz,25,1,18)
        for(let level=3;level<h-1;level+=3.3){
          solid(0x345872,bx,level,bz,24.2,1.6,17.2)
        }
        solid(0xc1cfd0,bx+4,h+1,bz,5,2.2,6)
      }
    }
  }
  // Landing target. The inner H remains visible at the long lens setting.
  solid(0x404f5b,0,.13,0,23,.2,23)
  const ring=new T.TorusGeometry(8,.25,6,64)
  solid(orange,0,.28,0,1,1,1,ring,0,0,Math.PI/2)
  for(const s of [-1,1])solid(white,1.48*s,.29,0,.78,.04,3.8)
  solid(white,0,.29,0,3,.05,.76)
  for(let k=0;k<4;k++){
    const a=k*Math.PI/2
    function unit(c,x,y,z,w,h,d,rz=0,geo=box){
      z-=100
      solid(c,x*Math.cos(a)+z*Math.sin(a),y,z*Math.cos(a)-x*Math.sin(a),w,h,d,geo,a,rz)
    }
    unit(0x93a197,0,.12,0,24,.15,24)
    for(let i=0;i<9;i++){
      const y=1.5+i*3,r=2.8-i*.17,c=i%2?white:red
      for(const s of [-1,1]){
        for(const t of [-1,1])unit(c,s*r,y,t*r,.28,3.1,.28,.056*s)
        unit(c,0,y+1.48,s*r,r*2,.18,.18)
        for(const j of [-1,1])unit(c,0,y,s*r,.13,Math.hypot(2*r,3),.14,j*Math.atan2(2*r,3))
      }
    }
    unit(steel,0,24,0,6,.4,5)
    for(let j=-1;j<=1;j++){
      unit(white,j*2.5,26.4,1.5,.8,4,.65)
      unit(steel,j*2.5,26,1.2,.32,5,.45)
    }
    unit(red,0,30,0,.24,7,.24)
    unit(orange,0,33.6,0,.6,.7,.6)
    unit(0x1c374d,0,18,2.6,6,4,.18)
    unit(white,0,18,2.75,3.35,3.35,.15,Math.PI/4)
    unit(red,0,18,2.9,2.3,2.3,.13,Math.PI/4)
    unit(white,0,18,3,1,1,.13,Math.PI/4)
    unit(0x182b3b,0,18,3.1,.32,.32,.15)
    for(let s of [-1,1]){
      unit(steel,s*6,8,0,.8,16,.8,0,taper)
      unit(steel,s*5,15.9,0,3,.32,.32)
      unit(orange,s*4,15.5,0,.5,.6,.5)
    }
  }
  // Overhead reference for upward inspection.
  solid(0x344e60,0,82,0,17,.4,17)
  for(let i=-3;i<=3;i++)solid(white,i*2,81.6,0,.14,.25,16)
  for(let i=0;i<3;i++)solid([orange,white,red][i],0,81-i*.25,0,6-i*2,.3,6-i*2,box,Math.PI/4)
  const paint=new T.MeshStandardMaterial({roughness:.88})
  for(const [geometry,items] of groups){
    const mesh=new T.InstancedMesh(geometry,paint,items.length)
    items.forEach(([matrix,color],i)=>{mesh.setMatrixAt(i,matrix);mesh.setColorAt(i,color)})
    scene.add(mesh)
  }
  let last=''
  return (yaw,pitch,fov,blocked)=>{
    const key=[yaw,pitch,fov,blocked].join('/')
    if(key===last)return
    camera.rotation.set(pitch*Math.PI/180,-yaw*Math.PI/180,0,'YXZ')
    camera.fov=360/Math.PI*Math.atan(Math.tan(fov*Math.PI/360)/Math.hypot(1,camera.aspect))
    camera.updateProjectionMatrix()
    gl.render(scene,camera)
    if(blocked){
      gl.setScissorTest(true);gl.setScissor(0,245,800,205)
      gl.setClearColor(0x243346);gl.clear();gl.setScissorTest(false)
    }
    last=key
  }
}
