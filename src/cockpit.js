// Local camera frame: east, up, south in metres, centred on the aircraft.
let cameraMode='route',flightCamera=null,orbitGesture=null,studioYaw=null,detail=false
const modelCanvas=$('aircraft'),cameraStatus=$('cameraStatus')
const cameraOptions={detail:{az:159,el:-18,distance:.207},model:{az:162,el:17,distance:.86},chase:{az:0,el:18,distance:1.85}}
const cameraDefaults=structuredClone(cameraOptions)
function setFlightView(next,redraw=true){
  if(!playback||next===cameraMode)return
  if(next!=='route'){
    if(next!=='model'&&!canElevate()){
      notify('航线缺少可比较的高度，可切至机模查看外形')
      return
    }
    try{flightCamera??=window.KMZCamera.createFlightCamera(modelCanvas)}
    catch(e){console.warn(e);notify('无法启动三维相机，请检查 WebGL 2 支持');return}
    if(!space)setSpace(true)
  }
  cameraMode=next
  resetFrameBudget(playback)
  const aboard=next!=='route',studio=next==='model'
  orbitGesture=null
  detail=false
  if(studio)studioYaw=null
  $('studioLab').hidden=$('gimbalView').hidden=$('poseReadout').hidden=!studio
  updateDetail()
  work.classList.toggle('aboard',aboard)
  work.classList.toggle('studio',studio)
  modelCanvas.hidden=!aboard||next==='fpv'
  $('guideLines').hidden=!aboard||studio
  $('pilotLens').hidden=next!=='fpv'
  $('chaseLens').hidden=next!=='chase'
  cameraStatus.hidden=!aboard
  for(const b of $('cameraModes').children){
    const active=b.dataset.camera===next
    b.classList.toggle('on',active)
    b.setAttribute('aria-pressed',active)
  }
  if(aboard&&!studio){
    prepareViewTrack(playback)
    if(mode==='offline'&&!localGrid)changeLayer('aerial')
    else if(!$('city').classList.contains('on'))land.reload()
  }
  if(!aboard)$('world').style.opacity=''
  if(redraw)drawMap()
}
function updateDetail(){
  $('gimbalView').setAttribute('aria-pressed',detail)
  $('gimbalView').textContent=detail?'返回整机':'云台特写'
}
$('gimbalView').onclick=()=>{
  detail=!detail
  updateDetail()
  $('gimbalView').blur()
  queueOrbit()
}
$('pilotLens').onchange=()=>{$('pilotLens').blur();queueOrbit()}
$('chaseLens').onchange=()=>{
  cameraOptions.chase.az=0
  $('chaseLens').blur()
  queueOrbit()
}
$('cameraModes').onclick=e=>{
  const button=e.target.closest('button')
  if(button){button.blur();setFlightView(button.dataset.camera)}
}
overlay.onpointerdown=e=>{
  const opt=cameraOptions[detail?'detail':cameraMode]
  if(!opt)return
  overlay.setPointerCapture(e.pointerId)
  orbitGesture={id:e.pointerId,x:e.clientX,y:e.clientY,az:opt.az,el:opt.el}
}
overlay.onpointermove=e=>{
  const opt=cameraOptions[detail?'detail':cameraMode],start=orbitGesture
  if(!opt||start?.id!==e.pointerId)return
  opt.az=start.az+(e.clientX-start.x)*.42
  opt.el=Math.max(-72,Math.min(82,start.el+(e.clientY-start.y)*.33))
  queueOrbit()
}
overlay.onpointerup=overlay.onpointercancel=overlay.onlostpointercapture=()=>{orbitGesture=null}
overlay.ondblclick=()=>{
  if(cameraOptions[detail?'detail':cameraMode])Object.assign(cameraOptions[detail?'detail':cameraMode],cameraDefaults[detail?'detail':cameraMode])
  queueOrbit()
}
overlay.onwheel=e=>{
  e.preventDefault()
  const opt=cameraOptions[detail?'detail':cameraMode]
  if(opt){
    opt.distance=Math.max(detail ? .135 : .42,Math.min(detail ? .65 : cameraMode==='model'?2.5:25,opt.distance*Math.exp(Math.sign(e.deltaY)*.12)))
    queueOrbit()
  }
}
function flightHUD(g,w,h,cam,point,z,meters,index,pose){
  const v=playback,{state,speed,step}=v.live
  const sky=h/2+Math.tan(Math.max(-89,Math.min(89,cam.pitch))*rad)*cam.focal
  const horizon=Math.min(100,Math.max(0,sky/h*100))
  const skyKey=Math.round(horizon*4)/4+'%'
  if(view.style.getPropertyValue('--sky')!==skyKey)view.style.setProperty('--sky',skyKey)
  const guide=guidePath(v,point,z,meters)
  const size=h>315&&w>640?Math.min(158,h*.35,w*.22):h>255?Math.min(113,h*.37):0
  paintGuidance(g,w,h,cam,guide,size)
  g.save()
  g.strokeStyle='#ffffffed';g.lineWidth=1.5;g.fillStyle='white'
  const line=(x,y,a,b)=>{g.beginPath();g.moveTo(x,y);g.lineTo(a,b);g.stroke()}
  if(cameraMode==='fpv'){
    for(const d of [-1,1]){
      line(w/2+d*6,h/2,w/2+d*22,h/2)
      line(w/2,h/2+d*6,w/2,h/2+d*22)
    }
    g.fillRect(w/2-1,h/2-1,2,2)
  }
  // Guidance is an overlay. Do not infer visibility through obstacles.
  const bearing=((cam.yaw%360)+360)%360
  const hud=(x,y,width,height)=>{
    g.fillStyle='#0a2036aa';g.beginPath();g.roundRect(x,y,width,height,6);g.fill()
    g.fillStyle='white'
  }
  const ref=v.plan.entry?.homePoint?.file?v.plan.entry.origin:referenceHeight()
  const relativeZ=relative()?z:absoluteMode(route.mode)&&ref!=null?z-ref:null
  g.textAlign='center'
  if(h>=350&&w>=680){
    // Heading ribbon, with N/E/S/W as fixed geographic directions.
    hud(w/2-142,56,284,36)
    g.font='bold 11px Segoe UI'
    for(let tick=Math.ceil((bearing-43)/5)*5;tick<bearing+44;tick+=5){
      const x=w/2+(tick-bearing)*3.1,d=(tick+360)%360
      g.strokeStyle='#e2efff';g.lineWidth=1
      line(x,88,x,d%15===0?78:83)
      if(d%15===0)g.fillText(['N','E','S','W'][d/90]||d+'°',x,72)
    }
    g.fillStyle='#ffc963';g.beginPath();g.moveTo(w/2,82);g.lineTo(w/2-6,92);g.lineTo(w/2+6,92);g.fill()
    const climb=step.launch?step.target.z-step.origin.z:step.dh??0
    const vertical=v.live.curve?speed*v.live.curve.slope:step.profile?.phases?speed*climb/step.profile.distance:step.flight&&step.span?speed*climb/step.span:(step.launch||step.ending)&&step.duration&&speed?climb/step.duration:0
    const horizontal=Math.sqrt(Math.max(0,speed*speed-vertical*vertical))
    const values=[['水平速度',fmt(horizontal,1)+' m/s'],['垂直速度',fmt(vertical,1)+' m/s'],
      [relativeZ!=null?'相对 H':shortDatum(route.mode),relativeZ!=null?fmt(relativeZ,1)+' m':v.live.h==null?'—':fmt(v.live.h,1)+' m']]
    hud(15,h/2-58,92,127)
    values.forEach(([name,value],k)=>{
      g.font='11px Segoe UI';g.fillStyle='#c5d9e9';g.fillText(name,61,h/2-41+k*40)
      g.font='bold 15px Segoe UI';g.fillStyle='white';g.fillText(value,61,h/2-23+k*40)
    })
  }
  if(w>790||h>380){
    const bottom=w<790?h-71:h-42
    g.font='600 12px Segoe UI';g.textAlign='center'
    const compass=a=>['北','东北','东','东南','南','西南','西','西北'][Math.round(a/45)%8]
    const head=(Math.round(pose.yaw)%360+360)%360
    hud(w/2-103,bottom,206,25)
    g.fillText('视野 '+compass(bearing)+' '+Math.round(bearing)%360+'°',w/2-50,bottom+17)
    g.fillStyle='#64f9cb'
    g.fillText('机头 '+compass(head)+' '+head+'°',w/2+50,bottom+17)
  }
  g.restore()
  paintGuideInset(g,w,size,guide,bearing,pose.yaw)
}
function cockpitFrame(){
  const v=playback
  if(!v?.live||!flightCamera||!rawScene||!space||modelLab.open)return
  if(v.trackJob&&cameraMode!=='model'&&!v.live.override)return
  const {state,step,i,u,homeFraction}=v.live
  const a=Math.max(0,i),b=step.launch?rawScene.length-1:step.flight?a+1:a,t=step.launch?homeFraction:u
  const point=v.live.curve?rawPosition(v.live.curve):step.ending||step.launch?finishPosition(step,u,rawPosition):rawScene[a].add(rawScene[b].subtract(rawScene[a]).multiplyBy(t))
  const {flight}=routeGeometry()
  const z=v.live.z??lerpFlight(flight?.[a],flight?.[b],t)??base
  const ref=route.points[a],next=route.points[a+1]
  const heading=next?flightBearing(ref,next):a?flightBearing(route.points[a-1],ref):0
  const w=view.clientWidth,h=view.clientHeight
  if(!w||!h)return
  const ratio=flightRatio(w,h)
  if(overlay.width!==Math.round(w*ratio)||overlay.height!==Math.round(h*ratio)){
    overlay.width=Math.round(w*ratio);overlay.height=Math.round(h*ratio)
  }
  const g=overlay.getContext('2d')
  g.setTransform(ratio,0,0,ratio,0,0);g.clearRect(0,0,w,h)
  const studio=cameraMode==='model'
  const lens=$('pilotLens').value,chase=$('chaseLens').value
  const pose=motionPose(v,heading??0)
  // The observer's filtered lens must never overwrite the aircraft or gimbal commands.
  const watch=!studio&&v.length&&!v.live.override?{...pose,...viewSample(v,v.live.time)}:pose
  const course=watch.course??pose.yaw
  const chaseYaw=chase==='course'?course:chase==='north'?0:watch.yaw
  const aircraft=route.aircraft,model=aircraft.asset
  const lenses=aircraft.lenses||dockModels['4TD'].lenses,wide=lenses[0][0]
  let preview=pose
  if(cameraMode==='fpv'){
    if(lens==='course')preview={...pose,pan:course,pitch:-10,roll:0,focal:wide}
    else if(lens==='nose')preview={...watch,pan:null,pitch:0,roll:0,focal:wide}
    else if(lens==='wide')preview={...watch,focal:wide}
    else if(lens!=='raw')preview=watch
  }
  if(studio&&studioYaw==null)studioYaw=pose.yaw
  const focal=preview.focal>0?preview.focal:wide
  const cam=flightCamera.render(w,h,{model,diagonalFov:lensAngle(lenses,focal),wide,mode:cameraMode,state:preview,pose,chaseYaw,studioYaw,detail,heading:heading??0,spinning:v.running,
    ratio:flightRatio(w,h,1.65),time:v.live.time,...cameraOptions[detail?'detail':cameraMode]})
  let message
  if(studio){
    const shape=aircraft.lab===model?'DJI Matrice '+model:aircraft.name+' · M'+model+(aircraft.lab?' 同系列外观':' 替代机模')
    message=detail?'三轴云台':shape+(cam.cad?(model==='4TD'?' · 4D 系列 CAD':' · CAD'):' · 示意')+(aircraft.defaulted?' · 默认':'')
    const panel=$('poseReadout')
    if(!panel.children.length)panel.innerHTML=['机身 · 模拟姿态','云台 · 关节角'].map(title=>'<b>'+title+'</b>偏航<span></span>俯仰<span></span>横滚<span></span>').join('')
    const fields=panel.querySelectorAll('span')
    ;[pose.yaw,pose.bodyPitch,pose.bodyRoll,...cam.joints].forEach((n,i)=>{
      const text=fmt(n,1)+'°'
      if(fields[i].textContent!==text)fields[i].textContent=text
    })
    g.fillStyle='#c2d7ee';g.font='12px Segoe UI';g.textAlign='right'
    if(w>640&&!detail&&aircraft.lab)g.fillText(model==='3TD'?'左右轴距 359.9 mm　前后轴距 291.4 mm':'前轴 383 mm　后轴 343 mm　前后间距 341.6 mm',w-16,h-25)
  }else{
    const hasMap=land.pilot(cam,point,z,w,h)
    $('world').style.opacity=hasMap?'1':'0'
    const meters=metersToPixels(ref.lat,18)
    const ground=land.footAt(point)
    const lensInfo=cameraMode==='fpv'&&(lens==='auto'||lens==='raw')?fmt(cam.lens,1)+' mm  ·  ':''
    cameraStatus.classList.toggle('below',hasMap&&ground!=null&&z<ground)
    message=lensInfo+(!hasMap?$('city').classList.contains('on')?'等待地形数据':'无地形 · 请选择在线底图':ground==null?'当前点无地形':z<ground?'航线低于模型表面':'距模型表面 '+fmt(z-ground,1)+' m')
    flightHUD(g,w,h,cam,point,z,meters,a,pose)
  }
  const selector=cameraMode==='fpv'?'pilotLens':'chaseLens'
  if(!studio&&cameraStatus.dataset.view!==$(selector).selectedOptions[0].text)cameraStatus.dataset.view=$(selector).selectedOptions[0].text
  if(cameraStatus.textContent!==message)cameraStatus.textContent=message
}
