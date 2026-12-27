// A user action enables the non-commercial GBA layer. A view change cancels stale reads.
let onlineBuildings=false,buildingWorker,buildingRequest=0,onlineSector,onlinePending
function syncOnlineMenu(){
  const b=$('onlineBuildings')
  if(!b)return
  b.setAttribute('aria-pressed',onlineBuildings)
  b.disabled=!!localBuildings||localGrid?.kind==='DSM'
  b.title=localGrid?.online?'请在航点详情恢复原地形与楼模':b.disabled?'请先清除本地楼模或 DSM':'联网读取 Source Cooperative 的 GlobalBuildingAtlas 估计楼高，仅限非商用'
}
function toggleOnline(){
  $('menu').hidden=true
  onlineBuildings=!onlineBuildings
  syncOnlineMenu()
  if(onlineBuildings){
    if(!space)setSpace(true)
    if(mode==='offline'){changeLayer('aerial');return}
  }
  land.reload()
}
// Take samples along visible legs in zoom-18 WGS84 coordinates. Even a
// sparse two-point flight can span many building tiles.
function routeFocus(ctx){
  const span=Math.max(ctx.nearW,ctx.nearH)*.62
  const inView=p=>Math.abs(p.x-ctx.raw.x)<span&&Math.abs(p.y-ctx.raw.y)<span
  const points=[],step=Math.max(1000*ctx.meters,span/24)
  const add=p=>{if(inView(p)&&!points.some(q=>Math.abs(q.x-p.x)<step*.55&&Math.abs(q.y-p.y)<step*.55))points.push(p)}
  if(usableHome())add(rawScene.at(-1))
  add(rawScene[selected]);add(rawScene[0]);add(rawScene[route.points.length-1])
  let a=usableHome()?rawScene.at(-1):rawScene[0]
  for(let i=0;i<route.points.length;i++){
    const b=rawScene[i],n=Math.min(64,Math.ceil(a.distanceTo(b)/step))
    for(let j=1;j<=n;j++)add(j===n?b:L.point(a.x+(b.x-a.x)*j/n,a.y+(b.y-a.y)*j/n))
    a=b
    if(points.length>128)break
  }
  if(!points.length)points.push(ctx.raw)
  if(points.length<=24)return points
  return points.slice(0,4).concat(Array.from({length:20},(_,i)=>points[4+Math.floor((points.length-4)*i/20)]))
}
function cancelOnline(){
  onlinePending?.controller.abort()
  onlinePending=null
}
async function onlineModels(ctx){
  const {lat,lng}=map.unproject(ctx.raw,18)
  if(lng<70||lng>140||lat<1||lat>56)throw Error('超出区域')
  const radius=Math.max(600,Math.min(3600,Math.max(ctx.nearW,ctx.nearH)*.58/ctx.meters))
  const dx=radius/Math.cos(lat*Math.PI/180)/111320,dy=radius/110900
  const focus=ctx.focus.map(p=>map.unproject(p,18)).map(p=>[p.lng,p.lat])
  const area={west:lng-dx,east:lng+dx,south:lat-dy,north:lat+dy}
  if(ctx.overview){
    const x=focus.map(p=>p[0]),y=focus.map(p=>p[1])
    // A bounded corridor avoids loading an entire city on long routes.
    area.west=Math.max(lng-.65,Math.min(...x,lng)-.014)
    area.east=Math.min(lng+.65,Math.max(...x,lng)+.014)
    area.south=Math.max(lat-.55,Math.min(...y,lat)-.012)
    area.north=Math.min(lat+.55,Math.max(...y,lat)+.012)
  }
  const covers=prev=>prev&&prev.west<=area.west+dx*.1&&prev.east>=area.east-dx*.1&&prev.south<=area.south+dy*.1&&prev.north>=area.north-dy*.1
  if(onlineSector&&(!onlineSector.overview||ctx.overview)&&covers(onlineSector.area))
    return {...onlineSector,requested:0}
  // Automatic altitude fitting and tiny pans should share the same range reads.
  if(onlinePending&&onlinePending.overview===ctx.overview&&covers(onlinePending.area))return onlinePending.promise
  cancelOnline()
  const controller=new AbortController()
  const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(25000)])
  const entry=onlinePending={area,overview:ctx.overview,controller}
  entry.promise=readSector(area,focus,ctx.overview,signal).finally(()=>{
    if(onlinePending===entry)onlinePending=null
  })
  return entry.promise
}
async function readSector(area,focus,overview,signal){
  if(!buildingWorker){
    const url=URL.createObjectURL(new Blob([buildingWorkerCode],{type:'text/javascript'}))
    try{buildingWorker=new Worker(url)}finally{URL.revokeObjectURL(url)}
  }
  const id=++buildingRequest
  const data=await new Promise((resolve,reject)=>{
    const worker=buildingWorker
    const cancel=()=>{worker.postMessage(null);reject(Error('请求已取消'))}
    if(signal.aborted)return cancel()
    signal.addEventListener('abort',cancel,{once:true})
    worker.onmessage=e=>{
      if(id!==e.data.id)return
      signal.removeEventListener('abort',cancel)
      resolve(e.data)
    }
    worker.onerror=()=>{
      signal.removeEventListener('abort',cancel)
      worker.terminate();buildingWorker=null
      reject(Error('在线楼模读取失败'))
    }
    worker.postMessage({id,area,focus,overview})
  })
  if(signal.aborted)throw Error('请求已取消')
  const models=data.items.length?readModels(null,'在线 GBA',true,data.items):null
  const result={area,overview,models,requested:data.requested,limited:data.limited,failed:data.failed}
  if(!data.failed&&!data.limited)onlineSector=result
  return result
}
