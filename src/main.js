let timer
function notify(message){
  clearTimeout(timer)
  $('toast').textContent=message
  $('toast').hidden=false
  timer=setTimeout(()=>$('toast').hidden=true,message.startsWith('已打开')?1800:5000)
}
function activate(i){
  if(modelLab.open)closeModelLab()
  closePlayer()
  outlineRoof=false
  hidePointHover()
  resetSurvey()
  homeFocus=false
  centered=false
  land.reset()
  route=routes[i]
  const tag=$('aircraftTag'),a=route.aircraft
  tag.textContent=aircraftLabel(a)
  tag.title=a.source+' · 查看飞行器参数'
  tag.dataset.warning=String(a.conflict||!a.known)
  tag.onclick=()=>{
    if($('sidebar').hidden)setPanel('sidebar',true)
    showTab(2)
    $('aircraftInfo').open=true
    $('aircraftInfo').scrollIntoView({block:'nearest'})
  }
  // Initialise once per route. A user who switched simulation off keeps that
  // choice when changing folders or reopening the player.
  if(route.sim===undefined&&route.points.some(p=>mustStop(p)||passes(p)))
    route.sim={...simDefaults}
  selected=route.demo?3:0
  $('legendPoints').innerHTML=(usableHome()?'<span><b>H</b><span id="homeLabel">参考起飞点</span></span>':'')+'<span><b>1</b>'+(roleAt(0)||'首航点')+'</span>'+(route.points.length>1?'<span><b class="end">'+route.points.length+'</b>'+(roleAt(route.points.length-1)||'末航点')+'</span>':'')
  stats()
  showTab(0)
  if(layer)map.removeLayer(layer)
  layer=null
  mode='offline'
  setSpace(prefer3D,false)
  changeLayer(route.demo?'demo':'offline')
  chart()
}
function load(routesIn,name){
  routes=routesIn
  filename=name
  $('name').textContent=name
  $('name').title=name
  $('demo').hidden=!routes[0].demo
  $('routes').hidden=routes.length===1
  $('routes').innerHTML=routes.map((r,i)=>'<option value="'+i+'">'+(i+1)+' · '+esc(r.name||r.kind)+' ('+r.points.length+' 点)</option>').join('')
  activate(0)
}
function loadBytes(bytes,name){
  try{
    const parsed=parseFlight(bytes,name)
    load(parsed,name)
    notify('已打开 '+name+' · 共 '+routes.length+' 条航线')
  }catch(e){notify('打开失败 · '+e.message)}
}
async function openLocal(file){
  if(!file)return
  if(!/\.(kmz|kml|wpml)$/i.test(file.name))return notify('请选择 KMZ、KML 或 WPML 文件')
  if(file.size>100*1024*1024)return notify('文件过大，请选择 100 MB 以内的文件')
  try{loadBytes(new Uint8Array(await file.arrayBuffer()),file.name)}
  catch{notify('无法读取文件，请检查文件权限')}
}
function exportCSV(){
  const rows=[['航点','原始索引','名称','经度','纬度','航点高度原值(m)','高度基准','速度(m/s)','机头朝向(°)','朝向模式','云台俯仰(°)','转弯方式','累计水平距离(m)','动作','安全起飞高度·相对起飞点(m)','返航高度·相对起飞点(m)','参考点椭球高(m)']]
  rows[0].push('名称来源','航点源文件','高度原字段','高度模式原字段','高度模式原值','原参数文本','参考点海拔原值(m)',
    '模板height(m)','模板heightMode','模板ellipsoidHeight(m)','模板useGlobalHeight','globalHeight(m)','全局高度基准','安全起飞高度来源','返航高度来源','参考点来源',
    '参考·航点处N(m)',relative()&&homeMSL()==null?'参考·航点海拔（基准未注明）(m)':'参考·航点海拔EGM96(m)','参考·相对起飞点(m)',homeMSL()==null?'参考·起飞点海拔（基准未注明）(m)':'参考·起飞点海拔EGM96(m)','参考·起飞点海拔依据','参考·起飞点处N(m)','参考·地表数据','参考·地表海拔(m)','参考·与地表高差估算(m)','参考·航点海拔计算依据','参考·推算机场椭球高(m)','参考·推算点位用途')
  const {primary,template,source:aircraftSource,name:aircraftName}=route.aircraft
  rows[0].push('主文件droneEnumValue','主文件droneSubEnumValue','模板droneEnumValue','模板droneSubEnumValue','识别或默认机型','机型来源')
  const ref=referenceHeight(),source=key=>route.originals?.[key]?route.originals[key].path+' / '+key:''
  const rounded=v=>v==null?null:+v.toFixed(6)
  route.points.forEach((p,i)=>{
    const {altitude,msl,aboveHome,clearance}=heightInfo(p,ref),a=p.original
    const t=route.kind==='航线模板'?a:a?.template
    const formula=altitude==null?'':p.mode==='WGS84'?'原值 − 航点处N':absoluteMode(p.mode)?'原值':followsGround(p.mode)?'地表海拔 + 原值':'参考点海拔 + 原值'
    rows.push([i+1,p.index,p.name,p.lon,p.lat,p.h,modeLabel(p.mode),p.speed,p.yaw,label(p.heading),p.pitch,label(p.turn),fmt(p.dist),p.acts.map(a=>label(a.type)+' '+actionDesc(a)).join(' | '),route.safe,route.rth,route.home?.inferred?null:route.home?.alt,p.nameSource||'自动编号',
      route.path,a?.field,a?modeField():'',a?.rawMode,a?rawField(a.field,a.value):'',route.agl,
      num(t?.height),route.kind==='航线模板'?p.mode:route.templateMode,num(t?.ellipsoid),t?.global??t?.useGlobal,route.globalH,route.globalMode,source('takeOffSecurityHeight'),source('globalRTHHeight'),source('takeOffRefPoint'),
      p.mode==='WGS84'?rounded(geoidHeight(p)):null,rounded(altitude),rounded(aboveHome),rounded(ref),
      ref==null?'':route.home?.inferred?'按复飞规则推算（首点椭球高 − 安全起飞高度 − 首点N）':homeMSL()!=null?'参考点椭球高 − 参考点处N':'takeOffRefPointAGLHeight 海拔原值（基准未注明）',
      homeMSL()!=null?rounded(geoidHeight(route.home)):null,msl==null?'':localGrid?.sample(p)!=null?localGrid.label:route.demo?'示例':'在线 DEM',rounded(msl),rounded(clearance),formula,route.home?.inferred?rounded(route.home.alt):null,roleAt(i),primary.type,primary.sub,template.type,template.sub,aircraftName,aircraftSource])
  })
  const text=rows.map(r=>r.map(v=>{
    let s=String(v??'')
    if(typeof v==='string' && /^\s*[=+@-]/.test(s))s="'"+s
    return '"'+s.replaceAll('"','""')+'"'
  }).join(',')).join('\r\n')
  const link=document.createElement('a')
  link.download=filename.replace(/\.[^.]+$/,'')+'-航线'+(+$('routes').value+1)+'.csv'
  link.href=URL.createObjectURL(new Blob(['\uFEFF',text],{type:'text/csv;charset=utf-8'}))
  link.click()
  setTimeout(()=>URL.revokeObjectURL(link.href),60000)
}
$('open').onclick=()=>$('input').click()
$('input').onchange=e=>{openLocal(e.target.files[0]);e.target.value=''}
$('routes').onchange=e=>activate(+e.target.value)
$('help').onclick=()=>showPanel($('guide'))
$('close').onclick=()=>$('guide').close()
$('reset').onclick=()=>{$('guide').close();demo()}
$('export').onclick=exportCSV
$('entryView').onclick=showDeparture
document.addEventListener('keydown',e=>{
  if(modelLab.open||$('roofEdit').open||$('guide').open||$('survey').open||e.isComposing)return
  if(playerKeys(e))return
  if(e.ctrlKey&&e.code==='KeyG'){e.preventDefault();openFinder();return}
  if(e.ctrlKey && e.code==='KeyO'){e.preventDefault();$('open').click();return}
  if(e.target.tagName==='INPUT'||e.target.tagName==='SELECT'||e.ctrlKey||e.altKey)return
  if(e.key==='ArrowLeft')stepPoint(-1)
  if(e.key==='ArrowRight')stepPoint(1)
  if(e.code==='KeyF')$('fit').click()
  if(e.code==='KeyG')locatePoint(homeFocus?-1:selected)
  if(e.key==='Escape')$('menu').hidden=true
})
document.addEventListener('dragover',e=>{e.preventDefault();$('drop').hidden=false})
document.addEventListener('dragleave',e=>{if(!e.relatedTarget)$('drop').hidden=true})
document.addEventListener('drop',e=>{
  e.preventDefault()
  $('drop').hidden=true
  $('guide').close()
  openLocal(e.dataTransfer.files[0])
})
$('park').onclick=()=>{$('guide').close();prefer3D=true;load([sample()],'滨河公园巡检.kmz')}
function demo(){prefer3D=true;load([mountainSample()],'山谷地形示例.kmz')}
demo()
function decodeBytes(text){
  if(Uint8Array.fromBase64)return Uint8Array.fromBase64(text)
  const binary=atob(text),bytes=new Uint8Array(binary.length)
  for(let i=0;i<bytes.length;i++)bytes[i]=binary.charCodeAt(i)
  return bytes
}
window.chrome?.webview?.addEventListener('message',async e=>{
  if(e.data.airframe){
    try{
      const compressed=decodeBytes(e.data.payload)
      // Decompress off the event loop so an input can paint during CAD loading.
      const data=await new Promise((resolve,reject)=>fflate.unzlib(compressed,
        {size:12000000,consume:true},(err,bytes)=>err?reject(err):resolve(bytes)))
      flightCamera?.install(e.data.airframe,data)
      if(modelLab.open)refreshModelLab()
      else if(cameraMode!=='route')queueOrbit()
    }catch(error){console.warn('本地 CAD 机模不可用',error)}
    return
  }
  if(e.data.partId){receivePart(e.data);return}
  if(e.data.terrain&&e.data.models){parkPack=e.data;return}
  const {name,content}=e.data
  loadBytes(decodeBytes(content),name)
})
