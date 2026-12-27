const map=L.map('map',{attributionControl:false,zoomControl:false,zoomSnap:0,zoomAnimation:false,fadeAnimation:false,keyboard:false,maxZoom:23,minZoom:1})
const surface=document.createElement('canvas')
surface.className='surface'
$('map').append(surface)
const ctx=surface.getContext('2d')
L.control.scale({imperial:false,maxWidth:85,position:'bottomright'}).addTo(map)
let layer,marks=[],mode='offline',picture,labelSet
const isAmap=key=>key==='amap'||key==='aerial'
// Only the display position changes for GCJ-02 tiles. Keep source coordinates untouched.
// The grid reuses each column and row. Split the same GCJ-02 formula into
// longitude, latitude and cross terms so the trigonometry runs once per axis.
const wave=(t,a,b)=>2*(a*Math.sin(t*Math.PI)+b*Math.sin(t*Math.PI/3))/3
function amapColumn(lon){
  const x=lon-105,root=Math.sqrt(Math.abs(x)),common=wave(6*x,20,20)
  return {lon,x,dy:2*x+.2*root+common,dx:x+.1*x*x+.1*root+common+wave(x,20,40)+2*(150*Math.sin(x*Math.PI/12)+300*Math.sin(x*Math.PI/30))/3}
}
function amapRow(lat){
  const y=lat-35,rad=lat*Math.PI/180,e=.006693421622965943,m=1-e*Math.sin(rad)**2
  const factor=180*Math.sqrt(m)/(6378245*Math.PI)
  const dy=-100+3*y+.2*y*y+wave(y,20,40)+2*(160*Math.sin(y*Math.PI/12)+320*Math.sin(y*Math.PI/30))/3
  return {lat,y,dy,dx:300+2*y,ky:factor*m/(1-e),kx:factor/Math.cos(rad)}
}
function amapOffset(col,row){
  const {lon,x}=col,{lat,y}=row
  if(lon<72.004||lon>137.8347||lat<0.8293||lat>55.8271)return [lat,lon]
  const common=.1*x*y
  return [lat+(col.dy+row.dy+common)*row.ky,lon+(col.dx+row.dx+common)*row.kx]
}
function amapPoint(lat,lon){
  return amapOffset(amapColumn(lon),amapRow(lat))
}
const converted=new WeakMap()
function ll(p){
  if(!isAmap(mode))return [p.lat,p.lon]
  if(!converted.has(p))converted.set(p,amapPoint(p.lat,p.lon))
  return converted.get(p)
}
const usableHome=()=>route.home && (route.home.lat!==0||route.home.lon!==0||L.latLng(ll(route.points[0])).distanceTo([0,0])<50000)
let homeFocus=false,centered=false,checkingGround=false
function centerPoint(detail=false){
  const z=map.getZoom()
  map.setView(ll(homeFocus?route.home:route.points[selected]),detail?Math.max(z,18):z,{animate:false})
}
function refreshView(){
  if(!centered)return fit()
  if(space)fitOrbit(false)
  else centerPoint()
}
function fit(){
  homeFocus=false
  if(tab===1)highlightRow()
  checkingGround=false
  centered=false
  if(space)return fitOrbit()
  const focus=playback?.focusRange
  const bounds=L.latLngBounds((focus?route.points.slice(playback.min,playback.max+1):route.points).map(ll))
  if(!focus&&usableHome())bounds.extend(ll(route.home))
  for(const node of previewExtent())bounds.extend(ll(node.p))
  const s=map.getSize()
  const margin=Math.min(s.y*.22,76)
  map.fitBounds(bounds,{paddingTopLeft:[Math.min(105,s.x*.16),margin+10],paddingBottomRight:[Math.min(115,s.x*.17),margin],maxZoom:19,animate:false})
  drawMap()
}
function keepVisible(){
  if(space)return revealOrbit()
  const p=ll(route.points[selected]),s=map.getSize(),v=map.latLngToContainerPoint(p)
  if(v.x<55||v.y<75||v.x>s.x-75||v.y>s.y-45)map.panTo(p,{animate:false})
}
const layers={offline:'离线网格',demo:'示意地图',amap:'高德地图',aerial:'高德卫星',street:'Esri 街道',sat:'Esri 卫星'}
let hillImage,parkImage
function changeLayer(key){
  if(key==='offline'&&comparison){
    if(localGrid?.online)localGrid=null
    clearComparison()
  }
  layers.demo=route.mountain?'地形晕渲':'示意地图'
  if(layer)map.removeLayer(layer)
  const refit=isAmap(key)!==isAmap(mode)
  mode=key
  if(refit)refreshView()
  $('layerName').textContent=layers[key]
  $('menu').hidden=true
  $('source').textContent=key==='demo'?'示例底图 · 非真实地理数据':key==='offline'?'WGS 84':isAmap(key)?'© 高德地图 · GCJ-02':key==='sat'?'Esri · Maxar · Earthstar Geographics · GIS User Community':'Esri · HERE · Garmin · OpenStreetMap contributors'
  if(key==='demo'){
    if(route.mountain)$('source').textContent='地形 © Mapzen / SRTM · 等高距 50 m · 模拟航线'
    picture=route.mountain?(hillImage??=reliefImage()):(parkImage??=illustration())
    layer=picture.addTo(map)
  }else if(key==='offline')layer=null
  else{
    let good=0,bad=0
    const service=key==='sat'?'World_Imagery':'World_Street_Map'
    const url=isAmap(key)?'https://'+(key==='amap'?'webrd':'webst')+'0{s}.is.autonavi.com/appmaptile?lang=zh_cn&size=1&scale=1&style='+(key==='amap'?7:6)+'&x={x}&y={y}&z={z}':
      'https://server.arcgisonline.com/ArcGIS/rest/services/'+service+'/MapServer/tile/{z}/{y}/{x}'
    const tiles=L.tileLayer(url,{crossOrigin:'anonymous',subdomains:'1234',maxNativeZoom:18,maxZoom:23,updateWhenIdle:true,keepBuffer:2})
    function fallback(){
      if(layer===tiles && !good){changeLayer('offline');notify('底图未响应，已切换至离线网格')}
    }
    const timeout=setTimeout(fallback,8500)
    tiles.on('tileload',()=>{good++;clearTimeout(timeout)}).on('tileerror',()=>{if(++bad>=6)fallback()}).on('remove',()=>clearTimeout(timeout))
    layer=tiles.addTo(map)
  }
  $('baseMenu').innerHTML='<div class="dataHeading">底图</div>'+Object.keys(layers).filter(k=>k!=='demo'||route.demo).map(k=>'<button data-layer="'+k+'" aria-pressed="'+(mode===k)+'" class="'+(mode===k?'on':'')+'">'+layers[k]+(k===mode?ico('Check'):'')+'</button>').join('')
  $('extraLayers').hidden=!!route.demo
  syncOnlineMenu()
  land.setLayer()
  drawMap()
}
$('baseMenu').onclick=e=>{const b=e.target.closest('[data-layer]');if(b)changeLayer(b.dataset.layer)}
$('openSurvey').onclick=()=>openSurvey()
$('onlineBuildings').onclick=()=>toggleOnline()
function toggleLayers(data){
  const close=!$('menu').hidden&&data===!$('sceneMenu').hidden
  $('sceneMenu').hidden=!data
  $('baseMenu').hidden=data
  $('menu').classList.toggle('scenePopup',data)
  $('menu').hidden=close
  if(data){
    syncOnlineMenu()
    $('surfaceState').textContent=space?$('mapStatus').textContent:'2D 视图'
  }
}
$('layers').onclick=()=>toggleLayers(false)
$('dataLayers').onclick=()=>toggleLayers(true)
new MutationObserver(()=>{
  for(const [trigger,section] of [['layers','baseMenu'],['dataLayers','sceneMenu']])
    $(trigger).setAttribute('aria-expanded',!$('menu').hidden&&!$(section).hidden)
}).observe($('menu'),{attributes:true,attributeFilter:['hidden','class']})
document.addEventListener('click',e=>{if(!e.target.closest('#layerBox'))$('menu').hidden=true})
$('fit').onclick=()=>{if(playback)playback.focusRange=false;fit()}
$('plus').onclick=()=>map.zoomIn()
$('minus').onclick=()=>map.zoomOut()
function drawMap(){
  if(!route||map.getZoom()==null)return
  if(space)return drawOrbit()
  const {x:w,y:h}=map.getSize()
  const ratio=window.devicePixelRatio
  if(surface.width!==Math.round(w*ratio)||surface.height!==Math.round(h*ratio)){
    surface.width=Math.round(w*ratio)
    surface.height=Math.round(h*ratio)
  }
  const c=ctx
  c.setTransform(ratio,0,0,ratio,0,0)
  c.clearRect(0,0,w,h)
  // Keep subpixel positions until canvas rasterization.
  const origin=map.getPixelOrigin().subtract(map.layerPointToContainerPoint(L.point(0,0)))
  const pos=p=>map.project(ll(p)).subtract(origin)
  const pts=route.points.map(pos)
  const home=playbackEntry()?pos(playbackEntry().homePoint):usableHome()?pos(route.home):null
  paintRoute(c,w,h,pts,home,null,endPath().map(n=>pos(n.p)),playbackPath(pos))
  if(playback){
    flightProjection=({step,i,u,curve})=>{
      if(curve)return pos(curve)
      if(step.ending||step.launch)return finishPosition(step,u,pos)
      const a=pts[Math.max(0,i)],b=step.flight?pts[i+1]:a
      return a.add(b.subtract(a).multiplyBy(u))
    }
    drawAircraft()
  }
}
function fade(distance,range){
  const t=Math.min(1,Math.max(0,distance/range))
  return t*t*(3-2*t)
}
function paintRoute(c,w,h,pts,home,approach=null,ending=[],fitted=null){
  c.lineJoin=c.lineCap='round'
  function line(points,color,width){
    c.strokeStyle=color;c.lineWidth=width;c.beginPath()
    let move=true
    for(const p of points){
      if(!p.clipped){
        if(move)c.moveTo(p.x,p.y)
        else c.lineTo(p.x,p.y)
      }
      move=p.clipped
    }
    c.stroke()
  }
  const blue='#2166ed'
  if(home&&approach===null){
    c.setLineDash([6,6]);line([home,pts[0]],'#13896d',3);c.setLineDash([])
  }
  if(playback?.focusRange)c.globalAlpha=.35
  line(pts,'#ffffffdf',6.5)
  line(pts,blue,3.6)
  c.globalAlpha=1
  if(playback)line(fitted??pts.slice(playback.min,playback.max+1),'#009e90',3.6)
  for(let i=1;i<pts.length;i++){
    const a=pts[i-1],b=pts[i]
    if(a.clipped||b.clipped)continue
    const opacity=fade(a.distanceTo(b)-46,32)
    if(!opacity)continue
    c.save()
    c.globalAlpha=opacity
    c.translate((a.x+b.x)/2,(a.y+b.y)/2);c.rotate(Math.atan2(b.y-a.y,b.x-a.x))
    const arrow=[{x:-4,y:-4.5},{x:2,y:0},{x:-4,y:4.5}]
    line(arrow,'white',5);line(arrow,blue,2.8);c.restore()
  }
  if(approach?.length){
    for(let i=1;i<approach.length;i++){
      const a=approach[i-1],b=approach[i]
      if(a.clipped||b.clipped||a.distanceTo(b)<.5)continue
      line([a,b],'#ffffffec',6)
      line([a,b],i===2?'#00866a':'#ed8411',3.5)
      if(a.distanceTo(b)>42){
        c.save()
        c.translate((a.x+b.x)/2,(a.y+b.y)/2)
        c.rotate(Math.atan2(b.y-a.y,b.x-a.x))
        line([{x:-4,y:-5},{x:2,y:0},{x:-4,y:5}],'white',2.4)
        c.restore()
      }
    }
    for(const p of approach.slice(1,3))if(!p.clipped){
      dot(p,5,'white');dot(p,3.4,'#e98210')
    }
  }
  if(ending.length){
    c.save()
    c.setLineDash([8,5])
    line(ending,'#ffffffec',5)
    line(ending,'#863bd6',3)
    c.restore()
    const end=ending.at(-1)
    if(!end.clipped&&!home&&playback.plan.finish.kind==='goHome'){
      dot(end,14,'white');dot(end,12,'#863bd6')
      c.save();c.fillStyle='white';c.font='bold 13px Segoe UI';c.textAlign='center';c.fillText('H',end.x,end.y+5);c.restore()
    }
  }
  function dot(p,r,color){
    c.fillStyle=color;c.beginPath();c.arc(p.x,p.y,r,0,Math.PI*2);c.fill()
  }
  c.textAlign='center';c.textBaseline='middle'
  marks=[]
  const labels=[],clearance=pts.length>60?14:5
  const topLeft=$('mapTools').offsetWidth+16
  // Cache the numbered points across camera changes. Labels stay attached to
  // their geographic anchors, with continuous opacity as the clearance changes.
  const center=map.getCenter(),zoom=map.getZoom()
  const moving=space?(drag?.moved||wheelTimer):map.dragging?.moving()
  const same=labelSet?.route===route&&labelSet.w===w&&
    labelSet.h===h&&labelSet.homeFocus===homeFocus&&labelSet.selected===selected&&labelSet.space===space
  const reuse=same&&(moving||labelSet.zoom===zoom&&center.equals(labelSet.center))
  function room(x,y,rx,ry){
    return Math.min(x-rx,w-x-rx,y-ry,h-y-ry,
      Math.max(y-ry-54,Math.min(x-rx-topLeft,w-126-x-rx)),
      Math.max(w-56-x-rx,h-211-y-ry),Math.max(h-58-y-ry,x-rx-210))
  }
  const used=new Set()
  function pin(p,i,keep=false){
    const active=homeFocus?i===-1:i===selected
    if(used.has(i)||!p||p.clipped)return
    if(playback?.focusRange&&!active&&(i<playback.min||i>playback.max))return
    const r=active?16:i<0?14:Math.max(12,String(i+1).length*4+4)
    if(p.x<-r||p.y<-r||p.x>w+r||p.y>h+r)return
    used.add(i)
    let alpha=1
    if(!active){
      alpha=fade(room(p.x,p.y,r,r)+3,12)
      for(const other of labels){
        const dx=Math.max(0,Math.abs(p.x-other.x)-other.rx)
        const dy=Math.max(0,Math.abs(p.y-other.y)-other.ry)
        const gap=other.radius?Math.hypot(p.x-other.x,p.y-other.y)-r-other.radius:Math.hypot(dx,dy)-r
        if(!keep&&gap<clearance)return
        alpha=Math.min(alpha,1-other.alpha*(1-fade(gap+4,clearance+4)))
      }
      if(alpha<=0||(!keep&&alpha<.5))return
    }
    labels.push({x:p.x,y:p.y,rx:r,ry:r,radius:r,alpha})
    if(alpha>=.45)marks.push({p,target:p,i,r:r+2})
    c.save()
    c.globalAlpha=alpha
    const color=i<0?'#0aa577':i===pts.length-1?'#ed6058':blue
    const cross=active&&checkingGround&&!space
    if(active&&!cross)dot(p,r+8,i<0?'#00a67b44':'#2872ff37')
    if(cross){
      for(const [color,width] of [['white',4],[blue,2]]){
        c.beginPath();c.arc(p.x,p.y,11,0,Math.PI*2)
        c.strokeStyle=color;c.lineWidth=width;c.stroke()
        for(const [dx,dy] of [[1,0],[-1,0],[0,1],[0,-1]])
          line([{x:p.x+dx*6,y:p.y+dy*6},{x:p.x+dx*18,y:p.y+dy*18}],color,width)
      }
      dot(p,3,'white');dot(p,1.5,blue)
    }else{
      c.shadowColor='#182f6044';c.shadowBlur=6;c.shadowOffsetY=2
      dot(p,r+2,active?'white':i<0?'white':color)
      c.shadowColor='transparent'
      dot(p,r,active||i<0?color:'white')
      c.fillStyle=active||i<0?'white':color
      c.font='bold '+(active?15:13)+'px Arial'
      c.fillText(i<0?'H':String(i+1),p.x,p.y+.6)
    }
    c.restore()
  }
  // Dots remain selectable when there is no space for a number.
  pts.forEach((p,i)=>{
    if(p.clipped||p.x<0||p.y<0||p.x>w||p.y>h)return
    marks.push({p,i,r:6})
    dot(p,3.6,'white');dot(p,2.4,blue)
  })
  if(!homeFocus)pin(pts[selected],selected)
  if(home&&!home.clipped){
    const badge=(approach?.length||route.home?.inferred)&&!homeFocus?home.add([0,approach?.length?24:39]):home
    if(badge!==home)line([home,badge],'#0a946f',2)
    dot(home,5,'white');dot(home,3.5,'#0aa577')
    pin(badge,-1,true)
  }
  if(homeFocus)pin(pts[selected],selected)
  if(same)for(const i of labelSet.ids)pin(pts[i],i,true)
  if(!reuse){
    pin(pts[0],0)
    pin(pts.at(-1),pts.length-1)
    if(pts.length>60)for(let i=9;i<pts.length;i+=10)pin(pts[i],i)
    pts.forEach((p,i)=>pin(p,i))
    labelSet={route,homeFocus,center,zoom,w,h,selected,space,ids:marks.filter(m=>m.target&&m.i>=0&&m.i!==selected).map(m=>m.i)}
  }
}
function near(p){return marks.findLast(m=>m.p.distanceTo(p)<=m.r)}
// Show hover information in the existing legend, outside the route drawing.
const hoverBox=$('pointHover')
let hoverIndex=null
function hidePointHover(){
  hoverIndex=null
  hoverBox.hidden=true
}
function hoverPoint(mark){
  if(!mark){hidePointHover();return false}
  const i=mark.i
  if(i===hoverIndex)return true
  hoverIndex=i
  const p=route.points[i],home=playbackEntry()?.homePoint||route.home,height=i<0?home?.alt:p.h
  const name=i<0?(home?.file?'外部参考 H':homeTitle()):pointTitle(p,i)
  const datum=i<0?'椭球高':shortDatum(p.mode)
  hoverBox.textContent=(name.length>16?name.slice(0,14)+'…':name)+' · '+datum+' '+(height==null?'—':fmt(height)+' m')
  hoverBox.hidden=false
  return true
}
for(const event of ['pointerleave','pointerdown','wheel'])$('viewport').addEventListener(event,hidePointHover,{capture:true,passive:true})
map.on('movestart',hidePointHover)
map.on('dragstart',()=>{centered=false})
// Leaflet fires move, resize and moveend synchronously as the viewport is
// fitted. Only the final projection is visible, including on player exit.
let fittingViewport=false
map.on('moveend',()=>{if(!space&&!fittingViewport)drawMap()})
map.on('move resize',()=>{
  if(fittingViewport)return
  if(space)queueOrbit()
  else drawMap()
})
map.on('mousemove',e=>{
  if(!space&&!e.originalEvent.buttons)$('map').style.cursor=hoverPoint(near(e.containerPoint))?'pointer':''
})
map.on('click',e=>{
  hitPoint(e.containerPoint,pt=>map.latLngToContainerPoint(ll(pt)))
})
function hitPoint(point,project){
  const m=near(point)
  if(!m)return
  if(m.i<0&&playbackEntry()){pausePlayer();seekFlight(0);return}
  if(m.i<0)return locatePoint(-1)
  if(m.i!==selected&&m.target)return choose(m.i)
  const overlaps=[]
  route.points.forEach((pt,i)=>{const p=project(pt,i);if(!p.clipped&&p.distanceTo(m.target||m.p)<10)overlaps.push(i)})
  const k=overlaps.indexOf(selected)
  choose(k<0?m.i:overlaps[(k+1)%overlaps.length])
}
let xs=[]
function chart(){
  const el=$('chart'),w=el.clientWidth,h=el.clientHeight
  const entry=departure()
  updateDeparture(entry)
  xs=[]
  if(!w||!h)return
  const pts=route.points,hs=pts.map(p=>p.h).filter(v=>v!=null)
  const leg=followsGround(route.mode)?[]:entry.nodes
  const lead=leg.length?entry.distance:0,total=lead+route.distance
  const chartZ=n=>n.z+(route.mode==='WGS84'?geoidHeight(n.home?route.home:pts[0]):0)
  const safe=relative()?route.safe:null
  const profile=terrainProfile(pts,lead)
  $('basis').textContent=modeLabel(route.mode)
  $('keys').innerHTML='<span>航点原值</span>'+(leg.length?'<span class="approach">'+(route.home?.inferred?'推算起飞段':'起飞段')+' · '+esc(label(route.fly))+'</span>':safe==null?'':'<span>安全起飞高度 '+fmt(safe)+' m</span>')+(profile.length?'<span class="earth">'+(localGrid?.kind==='DSM'?'地表':'地形')+'</span>':'')
  $('basis').title='蓝线使用航点原值。绿线按蓝线基准显示，椭球高轴使用地形海拔加当地 N，相对高度轴使用地形海拔减起飞点海拔。'
  if(!hs.length||route.mode==='混合高度基准'||!(absoluteMode(route.mode)||relative()||followsGround(route.mode))){
    el.innerHTML='<div class="empty">'+(!hs.length?'文件未提供航点高度':route.mode==='混合高度基准'?'高度基准不同，无法绘制统一剖面':['clampToGround','clampToSeaFloor'].includes(route.mode)?'贴地模式，坐标高程不代表执行高度':'无法识别高度基准，仅显示原始参数')+'</div>'
    return
  }
  const left=66,bottom=h-26,top=16
  const ground=profile.map(p=>p.z).concat(leg.map(chartZ))
  const lo=Math.min(...hs,...ground,safe??Infinity),hi=Math.max(...hs,...ground,safe??-Infinity)
  const mn=lo>=0&&lo<150?0:lo-Math.max(5,(hi-lo)*.1)
  const raw=Math.max(1,(hi-mn)/4,total*20/(w-left-25)),scale=10**Math.floor(Math.log10(raw))
  const step=Math.ceil(raw/scale*2)*scale/2
  const base=Math.floor(mn/step)*step,n=Math.max(1,Math.ceil((hi-base)/step))
  const factor=Math.min((bottom-top)/(n*step),total?(w-25-left)/total:Infinity)
  const right=left+Math.max(10,total*factor)
  const y=v=>bottom-(bottom-top-n*step*factor)/2-(v-base)*factor
  const x=i=>left+(lead+pts[i].dist)*factor
  let svg='<defs><linearGradient id="sky" x2="0" y2="1"><stop stop-color="#3485ff" stop-opacity=".24"/><stop offset="1" stop-color="#3485ff" stop-opacity=".025"/></linearGradient></defs>'
  for(let i=0;i<=n;i++){
    const v=base+step*i,py=y(v)
    svg+='<text x="49" y="'+(py+4)+'" text-anchor="end">'+fmt(v)+' m</text><path stroke="#dfe5ef" stroke-dasharray="4 4" d="M'+left+' '+py+'H'+right+'"/>'
  }
  let path='',fill='',last=-100
  const labelGap=8*String(pts.length).length+6
  pts.forEach((p,i)=>{
    const px=x(i),py=y(p.h)
    xs.push(px)
    if(p.h!=null){
      const move=pts[i-1]?.h==null
      path+=(move?'M':'L')+px+' '+py
      fill+=(move?'M'+px+' '+bottom:'')+'L'+px+' '+py+(pts[i+1]?.h==null?'L'+px+' '+bottom+'Z':'')
    }
    if(i===selected||(px-last>labelGap&&Math.abs(px-x(selected))>labelGap)){
      svg+='<text x="'+px+'" y="'+(h-5)+'" text-anchor="middle" '+(i===selected?'style="fill:#1460ed;font-weight:bold"':'')+'>'+(i+1)+'</text>'
      last=px
    }
  })
  svg+='<path fill="url(#sky)" d="'+fill+'"/><path d="'+path+'" stroke="#286ef5" stroke-linejoin="round" stroke-width="2.5" fill="none"/>'
  if(profile.length){
    const line=profile.map(q=>(q.move?'M':'L')+(left+(lead+q.d)*factor)+' '+y(q.z)).join('')
    svg+='<path d="'+line+'" fill="none" stroke="#16966e" stroke-width="2" stroke-linejoin="round"/>'
  }
  if(leg.length){
    const path=leg.map((n,i)=>(i?'L':'M')+(n.home?left:x(0))+' '+y(chartZ(n))).join('')
    svg+='<path id="entryProfile" d="'+path+'" stroke="#e98210" fill="none" stroke-width="2.7" stroke-linejoin="round"><title>'+esc(entry.summary)+'</title></path>'
    if(x(0)-left>20)svg+='<text x="'+left+'" y="'+(h-5)+'" text-anchor="middle" style="fill:#058865">H</text>'
  }
  if(safe!=null&&!leg.length)svg+='<path stroke="#f59a30" stroke-width="1.6" stroke-dasharray="6 5" d="M'+left+' '+y(safe)+'H'+right+'"/>'
  const px=x(selected)
  svg+='<path stroke="#3277f4" stroke-dasharray="4 3" d="M'+px+' '+top+'V'+bottom+'"/>'
  if(pts.length<180)pts.forEach((p,i)=>{if(p.h!=null)svg+='<circle cx="'+x(i)+'" cy="'+y(p.h)+'" r="3.7" stroke="#286ef5" stroke-width="2" fill="white"><title>航点 '+(i+1)+' · '+fmt(p.h)+' m</title></circle>'})
  const p=pts[selected]
  if(p.h!=null){
    const py=y(p.h)
    svg+='<circle cx="'+px+'" cy="'+py+'" r="10" fill="#2570ff30"/><circle cx="'+px+'" cy="'+py+'" r="6" stroke="white" stroke-width="2" fill="#2167ed"/><text x="'+(px+(px>w-85?-14:14))+'" y="'+(py-8)+'" text-anchor="'+(px>w-85?'end':'start')+'" style="font-size:12px;fill:#145de4;font-weight:bold;paint-order:stroke;stroke:white;stroke-width:3">'+fmt(p.h)+' m</text>'
  }
  let stats=''
  if(w-right>240){
    const {msl,clearance}=heightInfo(p)
    stats='<div class="chartInfo" style="left:'+Math.max(right+52,w*.51)+'px">'+
      '<b>航点 '+pad(selected+1)+'</b>'+rows([
        ['累计水平距离',unit(+p.dist.toFixed(1))],
        [localGrid?.kind==='DSM'?'地表海拔':'地面海拔',msl==null?'—':unit(+msl.toFixed(1))],
        [localGrid?.kind==='DSM'?'与地表高差':'估算离地高度',clearance==null?'—':unit(+clearance.toFixed(1))]
      ])+'</div>'
  }
  el.innerHTML='<svg width="100%" height="100%">'+svg+'</svg>'+stats
}
$('chart').onclick=e=>{
  const x=e.clientX-$('chart').getBoundingClientRect().left
  if(xs.length&&x<=xs.at(-1)+20)choose(xs.reduce((j,v,i)=>Math.abs(x-v)<Math.abs(x-xs[j])?i:j,0))
}
$('shrink').onclick=()=>$('shrink').setAttribute('aria-expanded',!$('workspace').classList.toggle('compact'))
const mapLayout=new ResizeObserver(entries=>{
  if(entries.some(e=>e.target===view)){
    fittingViewport=true
    try{
      map.invalidateSize({animate:false})
      if(route){
        refreshView()
        // A centred flat view uses setView without an explicit paint.
        if(centered&&!space)drawMap()
      }
    }finally{fittingViewport=false}
  }
  if(route&&entries.some(e=>e.target===$('chart')&&e.contentRect.height>0))chart()
})
mapLayout.observe($('viewport'))
mapLayout.observe($('chart'))
