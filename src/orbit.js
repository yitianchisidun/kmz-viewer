// Terrain and route share a perspective camera with equal horizontal/vertical scale.
const orbit=$('orbit'), view=$('viewport')
const rad=Math.PI/180
let space=false,prefer3D=true,azimuth=0,tilt=0,base=0,mid=0,frame=0,projected=[]
const relative=()=>route.mode==='relativeToStartPoint'
const canElevate=()=>route.points.every(p=>p.h!=null)&&(relative()||absoluteMode(route.mode)||followsGround(route.mode))
function flatStatus(){
  setMapStatus(flatPlaneLabel(),route&&canElevate()?'无地形':'仅平面','warn')
}
function flatPlaneLabel(){
  if(!route||!canElevate())return '仅显示平面位置'
  if(relative())return '起飞点为 0 m · 无地形'
  if(followsGround(route.mode))return '假设地面为 0 m · 无地形'
  return (route.home?.inferred?'推算机场海拔 ':referenceHeight()!=null?'H 海拔 ':'最低航点海拔 ')+fmt(base)+' m · 无地形'
}
let scene=null,rawScene=null,geometry=null
let drag=null,wheelTimer=0
function routeGeometry(){
  const mesh=land.surface(),zoom=map.getZoom()
  if(geometry?.route===route&&geometry.mesh===mesh&&(wheelTimer||geometry.zoom===zoom)&&(geometry.selected===selected||cameraMode!=='route'))return geometry
  const heights=route.points.map(land.heightAt)
  const feet=heights.map((z,i)=>z==null?null:land.footAt(rawScene[i]))
  const flight=canElevate()?route.points.map((p,i)=>sceneHeight(p,heights[i])):null
  const entry=departure()
  const originHeight=entry.origin??(absoluteMode(route.mode)?referenceHeight()??base:0)
  // Sample the drop lines in ground coordinates, not projected screen space.
  const poles=[],scale=2**(zoom-18)
  let prev=rawScene[selected]
  for(let i=0;i<route.points.length;i++){
    const point=rawScene[i]
    if(point.distanceTo(prev)*scale>25&&point.distanceTo(rawScene[selected])*scale>20){
      poles.push(i)
      prev=point
    }
  }
  return geometry={route,mesh,zoom,selected,heights,feet,flight,originHeight,poles,entry}
}
function setSpace(enable,manual=true){
  if(!enable&&cameraMode!=='route')setFlightView('route')
  hidePointHover()
  endDrag()
  checkingGround=false
  if(manual)prefer3D=enable
  space=enable && (manual||canElevate())
  view.classList.toggle('space',space)
  $('space').classList.toggle('on',space)
  $('flat').classList.toggle('on',!space)
  $('heightBox').hidden=$('mapHealth').hidden=!space
  $('space').setAttribute('aria-pressed',space)
  $('flat').setAttribute('aria-pressed',!space)
  mapNote(false)
  surface.hidden=space
  $('map').style.transform=$('north').style.transform=''
  map.invalidateSize({animate:false,pan:false})
  refreshView()
  land.toggle()
  updateDeparture(departure())
}
$('space').onclick=()=>setSpace(true)
$('flat').onclick=()=>setSpace(false)
function queueOrbit(){
  if(!frame)frame=requestAnimationFrame(()=>{frame=0;if(space&&!(cameraMode!=='route'&&playback?.running))drawOrbit()})
}
function camera(){
  // Keep the upper corner within range even when looking down from high above a valley.
  const drop=land.offset()?land.drop()*metersToPixels(map.getCenter().lat,map.getZoom()):0
  const limit=76-Math.min(15,Math.max(0,drop/view.clientHeight-.18)*13)
  const angle=Math.min(limit,tilt)
  const a=azimuth*rad,t=angle*rad
  return {angle,ca:Math.cos(a),sa:Math.sin(a),ct:Math.cos(t),st:Math.sin(t),focal:Math.max(view.clientWidth*1.1,view.clientHeight*Math.max(1.55,Math.tan(t)*1.08))}
}
function metersToPixels(lat,zoom){
  return 256*2**zoom/(40075016.686*Math.cos(Math.min(85,Math.abs(lat))*rad))
}
function fitOrbit(reset=true){
  geometry=null
  if(reset){azimuth=-9;tilt=route.mountain?58:52}
  const {ca,sa,ct,st,focal}=camera(),w=view.clientWidth,h=view.clientHeight
  if(!w||!h)return
  const locations=route.points.map(ll)
  if(usableHome())locations.push(ll(route.home))
  const focus=playback?.focusRange
  const inRange=i=>!focus||i>=playback.min&&i<=playback.max
  const ending=previewExtent()
  const center=L.latLngBounds(locations.filter((_,i)=>inRange(i)).concat(ending.map(n=>ll(n.p)))).getCenter(),origin=map.project(center,18)
  const groundHeights=route.points.map(land.heightAt)
  const heights=canElevate()?route.points.map((p,i)=>sceneHeight(p,groundHeights[i])):[0]
  base=canElevate()&&absoluteMode(route.mode)?referenceHeight()??Math.min(...heights):0
  const entry=departure()
  const levels=focus&&heights.length>1?heights.slice(playback.min,playback.max+1):[...heights,base,...entry.nodes.map(n=>n.z)]
  for(const n of ending)levels.push(n.z)
  let hi=Math.max(...levels),lo=Math.min(...levels)
  for(const [i,ground] of groundHeights.entries())if(ground!=null&&inRange(i)){
    hi=Math.max(hi,ground)
    lo=Math.min(lo,ground)
  }
  mid=(hi+lo)/2
  const scale=metersToPixels(center.lat,18)*st
  let maxX=1,maxY=1
  scene=locations.map(loc=>map.project(loc,18))
  rawScene=route.points.map(p=>map.project([p.lat,p.lon],18))
  if(usableHome())rawScene.push(map.project([route.home.lat,route.home.lon],18))
  if(centered){
    centerPoint()
    drawOrbit()
    return
  }
  scene.forEach((vertex,i)=>{
    if(!inRange(i))return
    const p=vertex.subtract(origin)
    maxX=Math.max(maxX,Math.abs(p.x*ca-p.y*sa))
    maxY=Math.max(maxY,Math.abs(p.y*ca+p.x*sa)*ct)
  })
  maxY+=scale*(hi-lo)/2
  const halfX=Math.max(w*.25,(w-165)/2),halfY=Math.max(h*.225,(h-159)/2)
  let fitScale=Math.min(halfX/maxX,halfY/maxY)
  // Account for foreshortening at the near end of long routes.
  scene.forEach((vertex,i)=>{
    if(!inRange(i))return
    const p=vertex.subtract(origin),depth=p.y*ca+p.x*sa
    const levels=[heights[i]??base,groundHeights[i]??base]
    if(!focus&&(i===0||i===route.points.length))levels.push(...entry.nodes.filter(n=>n.home===(i!==0)).map(n=>n.z))
    for(const value of levels){
      const z=(value-mid)*metersToPixels(center.lat,18)
      const k=(depth*st+z*ct)/focal
      const extent=Math.max(Math.abs(p.x*ca-p.y*sa)/halfX,Math.abs(depth*ct-z*st)/halfY)+k
      if(extent>0)fitScale=Math.min(fitScale,1/extent)
    }
  })
  for(const n of ending){
    const p=map.project(ll(n.p),18).subtract(origin),depth=p.y*ca+p.x*sa
    const z=(n.z-mid)*metersToPixels(center.lat,18)
    const extent=Math.max(Math.abs(p.x*ca-p.y*sa)/halfX,Math.abs(depth*ct-z*st)/halfY)+(depth*st+z*ct)/focal
    if(extent>0)fitScale=Math.min(fitScale,1/extent)
  }
  const zoom=18+Math.log2(fitScale*.96)
  map.setView(center,Math.min(20,zoom),{animate:false})
  if(!land.offset())flatStatus()
  drawOrbit()
}
function showDeparture(){
  if(!space)setSpace(true)
  const leg=departure()
  if(!leg.nodes.length){notify(leg.reason);return}
  endDrag()
  centered=false
  labelSet=null
  land.cancelFit()
  choose(0,true)
  const a=rawScene.at(-1),b=rawScene[0],v=b.subtract(a)
  azimuth=-Math.atan2(v.y,v.x)/rad
  tilt=70
  const z=leg.nodes.map(n=>n.z)
  mid=(Math.max(...z)+Math.min(...z))/2
  const span=Math.max(...z)-Math.min(...z)
  const center=map.unproject(scene[0].add(scene.at(-1)).divideBy(2),18)
  const k=Math.min((view.clientWidth-240)/Math.max(1,v.distanceTo(L.point(0,0))),
    Math.max(60,view.clientHeight-190)/Math.max(1,span*metersToPixels(center.lat,18)))
  map.setView(center,Math.min(20,18+Math.log2(k)),{animate:false})
  labelSet=null
  drawOrbit()
}
function drawOrbit(){
  // A synchronous paint already includes any queued map moves.
  if(frame){cancelAnimationFrame(frame);frame=0}
  if(!space||!scene||!route||map.getZoom()==null)return
  if(cameraMode!=='route'&&playback?.live){cockpitFrame();return}
  const c=orbit.getContext('2d'),ratio=window.devicePixelRatio
  const w=view.clientWidth,h=view.clientHeight
  if(orbit.width!==Math.round(w*ratio)||orbit.height!==Math.round(h*ratio)){
    orbit.width=Math.round(w*ratio);orbit.height=Math.round(h*ratio)
  }
  c.setTransform(ratio,0,0,ratio,0,0);c.clearRect(0,0,w,h)
  const {heights,feet,flight,originHeight,poles,entry}=routeGeometry()
  // Aim at the waypoint's flight altitude, including any late terrain sample.
  const focus=homeFocus?scene.length-1:selected
  if(centered)mid=homeFocus?originHeight:flight?.[selected]??heights[selected]??base
  const cam=camera(),{ca,sa,ct,st,focal}=cam
  const size=map.getSize(),px=metersToPixels(map.getCenter().lat,map.getZoom())
  const pivot=(mid-base)*px
  const pan=drag?.shift
  if(!land.offset())$('map').style.transform='perspective('+focal+'px) rotateX('+cam.angle+'deg) rotateZ('+azimuth+'deg) translate3d('+(-(pan?.x||0))+'px,'+(-(pan?.y||0))+'px,'+(-pivot)+'px)'
  $('north').style.transform='rotate('+azimuth+'deg)'
  // Project x/y in the horizontal plane, then rotate the depth and vertical axes.
  const scale=2**(map.getZoom()-18)
  const offset=land.offset()
  // While a new tile set loads, the old mesh still has its previous GCJ offset.
  // Center both layers in the coordinate frame used by this exact frame.
  const origin=centered
    ? (offset?rawScene[focus].add(offset):scene[focus]).multiplyBy(scale)
    : map.getPixelOrigin().subtract(map.layerPointToContainerPoint(L.point(0,0))).add(size.divideBy(2))
  if(pan){origin.x+=pan.x;origin.y+=pan.y}
  function project(i,height,p=offset?rawScene[i]:scene[i]){
    const x=(p.x+(offset?.x??0))*scale-origin.x,y=(p.y+(offset?.y??0))*scale-origin.y
    const z=(height-base)*px-pivot,depth=x*sa+y*ca
    const weight=1/Math.max(.025,1-(depth*st+z*ct)/focal)
    const point=L.point(w/2+(x*ca-y*sa)*weight,h/2+(depth*ct-z*st)*weight)
    point.clipped=weight>=40||(!(centered&&i===focus)&&!land.covered(p))
    return point
  }
  land.render(cam,origin,scale,px,pivot)
  // Highlight the actual rendered roof, retaining the selected point's ground line.
  if(outlineRoof&&offset&&!homeFocus&&tab===0){
    const hit=buildingAt(route.points[selected])
    if(hit){
      c.save()
      c.beginPath()
      for(const ring of hit.building.rings){
        const corners=ring.map(p=>project(-1,hit.top+land.surface().datum,p))
        if(corners.some(q=>q.clipped))continue
        corners.forEach((q,i)=>i?c.lineTo(q.x,q.y):c.moveTo(q.x,q.y))
        c.closePath()
      }
      c.fillStyle='#f5a31544';c.fill('evenodd')
      c.strokeStyle='#dd7400';c.lineWidth=2;c.stroke()
      c.restore()
    }
  }
  const floor=feet.map((z,i)=>{
    const p=project(i,z??base)
    if(offset&&z==null&&(flight||!centered||i!==selected))p.clipped=true
    return p
  })
  projected=flight?flight.map((z,i)=>project(i,z)):floor
  const endPosition=offset?rawPosition:p=>map.project(ll(p),18)
  const leg=playbackEntry()||entry
  const home=leg.nodes.length?project(-1,leg.origin,endPosition(leg.homePoint)):usableHome()?project(scene.length-1,originHeight):null
  const approach=leg.nodes.map(n=>project(-1,n.z,endPosition(n.home?leg.homePoint:route.points[0])))
  c.lineJoin='round'
  c.beginPath()
  let move=true
  for(const p of floor){
    if(!p.clipped){
      if(move)c.moveTo(p.x,p.y)
      else c.lineTo(p.x,p.y)
    }
    move=p.clipped
  }
  c.strokeStyle='#31568d75';c.lineWidth=2;c.setLineDash([5,4]);c.stroke();c.setLineDash([])
  // Draw the translucent curtain between route and projected footprint.
  const wash=c.createLinearGradient(0,0,0,h)
  wash.addColorStop(0,'#0966f33b');wash.addColorStop(1,'#257bff0e')
  c.fillStyle=wash;c.beginPath()
  for(let i=1;i<floor.length;i++){
    const a=floor[i-1],b=floor[i],u=projected[i-1],v=projected[i]
    if(a.clipped||b.clipped||u.clipped||v.clipped)continue
    c.moveTo(a.x,a.y);c.lineTo(u.x,u.y);c.lineTo(v.x,v.y);c.lineTo(b.x,b.y);c.closePath()
  }
  c.fill()
  function pole(a,b,color,active){
    if(a.clipped||b.clipped)return
    c.beginPath();c.moveTo(a.x,a.y);c.lineTo(b.x,b.y)
    c.lineWidth=active?2.5:1.4;c.strokeStyle=color;c.stroke()
    c.beginPath();c.ellipse(a.x,a.y,active?7:4,active?4:2.5,0,0,Math.PI*2)
    c.fillStyle=color;c.fill()
  }
  for(const i of poles)pole(floor[i],projected[i],'#3986dbab',false)
  pole(floor[selected],projected[selected],'#145eea',true)
  // A ring marks the ground projection; the numbered pin is at flight altitude.
  const foot=floor[selected]
  if(!foot.clipped&&heights[selected]!=null&&foot.distanceTo(projected[selected])>23){
    c.beginPath();c.arc(foot.x,foot.y,6,0,2*Math.PI)
    c.fillStyle='#115edc';c.fill()
    c.strokeStyle='white';c.lineWidth=2;c.stroke()
    c.beginPath();c.arc(foot.x,foot.y,1.8,0,2*Math.PI);c.fillStyle='white';c.fill()
  }
  paintRoute(c,w,h,projected,home,approach,endPath().map(n=>project(-1,n.z,endPosition(n.p))),playbackPath(p=>project(-1,sceneHeight(p),endPosition(p))))
  if(playback){
    const vertices=offset?rawScene:scene
    flightProjection=({step,i,u,z,homeFraction,curve})=>{
      if(curve)return project(-1,z,endPosition(curve))
      if(step.ending||step.launch)return project(-1,z,finishPosition(step,u,endPosition))
      const a=Math.max(0,i),b=step.launch?vertices.length-1:step.flight?a+1:a
      const t=step.launch?homeFraction:u
      const pos=vertices[a].add(vertices[b].subtract(vertices[a]).multiplyBy(t))
      const alt=z??lerpFlight(flight?.[a]??feet[a]??base,flight?.[b]??feet[b]??base,t)
      return project(-1,alt,pos)
    }
    drawAircraft()
  }
}
function revealOrbit(){
  const p=projected[selected],w=view.clientWidth,h=view.clientHeight
  if(p && (p.clipped||p.x<60||p.y<86||p.x>w-75||p.y>h-50))map.panTo(ll(route.points[selected]),{animate:false})
}
function cursor(e){
  const rect=orbit.getBoundingClientRect()
  return L.point(e.clientX-rect.left,e.clientY-rect.top)
}
orbit.oncontextmenu=e=>e.preventDefault()
orbit.onpointerdown=e=>{
  if(drag)return
  orbit.setPointerCapture(e.pointerId)
  drag={id:e.pointerId,start:cursor(e),pan:e.button!==0||e.shiftKey,moved:false,azimuth,tilt,cam:camera()}
  orbit.style.cursor='grabbing'
}
function updateDrag(p){
  if(!drag.moved&&drag.start.distanceTo(p)<3)return
  drag.moved=true
  const {x,y}=p.subtract(drag.start)
  if(drag.pan){
    // Keep subpixel displacement and move the tile layer only once on release.
    const {ca,sa,ct}=drag.cam
    drag.shift=L.point(-x*ca-y*sa/ct,x*sa-y*ca/ct)
  }else{
    azimuth=(drag.azimuth+x*.35)%360
    tilt=Math.max(8,Math.min(76,drag.tilt-y*.3))
  }
  queueOrbit()
}
orbit.onpointermove=e=>{
  const p=cursor(e)
  if(!drag){orbit.style.cursor=hoverPoint(!wheelTimer&&!e.buttons&&near(p))?'pointer':'grab';return}
  if(e.pointerId===drag.id)updateDrag(p)
}
function endDrag(e){
  if(!drag||e&&e.pointerId!==drag.id)return
  const released=e?.type==='pointerup'
  if(released)updateDrag(cursor(e))
  const {moved,pan,shift}=drag
  drag=null
  orbit.style.cursor='grab'
  if(moved){
    const panned=shift&&(Math.abs(shift.x)>=.5||Math.abs(shift.y)>=.5)
    if(panned){
      centered=false
      map.panBy(shift.round(),{animate:false})
    }
    land.resume(panned)
    queueOrbit()
  }else if(released&&!pan)hitPoint(cursor(e),(_,i)=>projected[i])
}
orbit.onpointerup=orbit.onpointercancel=orbit.onlostpointercapture=endDrag
orbit.addEventListener('wheel',e=>{
  e.preventDefault()
  if(!e.deltaY)return
  clearTimeout(wheelTimer)
  wheelTimer=setTimeout(()=>{wheelTimer=0;queueOrbit()},130)
  map.setZoom(map.getZoom()-Math.sign(e.deltaY)*.35,{animate:false})
},{passive:false})
orbit.setAttribute('aria-label','拖动旋转与俯仰 · 右键拖动平移 · 滚轮缩放 · F 复位')
