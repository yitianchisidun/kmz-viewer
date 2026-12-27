// Keep the file's original numbers separate from the values used in the scene.
function shortDatum(m){
  if(m==='relativeToStartPoint')return '相对起飞点'
  if(m==='WGS84')return '椭球高'
  if(absoluteMode(m))return '海拔'
  if(followsGround(m))return '离地高'
  if(m==='混合高度基准')return '混合基准'
  return modes.get(m)||'基准不明'
}
const modeField=()=>route.kind==='WPML'?'executeHeightMode':route.kind==='KML'?'altitudeMode':'heightMode'
function datumNote(p){
  if(p.mode==='WGS84')return '以 WGS84 椭球面为零点。'
  if(p.mode==='relativeToStartPoint')return '以实际起飞位置为零点，机场起飞时即机场起飞面。'
  if(followsGround(p.mode))return p.mode==='realTimeFollowSurface'?'以飞行时感知的下方表面为基准。':'以本航点下方地面为零点。'
  if(absoluteMode(p.mode))return '原值即海拔，按 EGM96 高程基准读取。'
  if(['clampToGround','clampToSeaFloor'].includes(p.mode))return '贴附表面，坐标第三项不作为飞行高度。'
  return '高度基准无法确定，不推算其他高度。'
}
function heightMeaning(p){
  const a=p.original
  if(a?.field==='executeHeight'){
    if(p.h==null)return '文件没有有效的航点目标高度，无法推算飞行高度。'
    if(p.mode==='WGS84')return '飞机到达此点时的目标椭球高。零点是 WGS84 参考椭球面，不能直接当作离地高度或从机场爬升的距离。'
    if(p.mode==='relativeToStartPoint')return '飞机到达此点时，相对起飞位置的目标高度。沿途地面有起伏，实际离地高度会变化。'
    if(followsGround(p.mode))return '飞机到达此点时，目标高度相对下方表面计算。'+datumNote(p)
    return '飞机到达此点时的目标高度。'+datumNote(p)
  }
  if(a?.field==='globalHeight')return '此点采用模板中的全局高度。'+datumNote(p)
  if(a?.field==='height'&&a.execute&&!a.height)return '模板仅另存 executeHeight，缺少标准 height。无法确认该数值采用的基准。'
  return datumNote(p)
}
function templateNotice(p){
  const t=p.original?.template
  if(!t?.execute||t.height||t.global==='1')return ''
  return '模板另存 executeHeight，未提供标准 height。'+(route.templateMode?'模板基准（'+modeLabel(route.templateMode)+'）不决定执行文件的高度基准。':'以执行文件的高度模式为准。')
}
function reflyNote(){
  if(!route.home?.inferred)return ''
  return '<div class="reflyNote"><b>复飞航线 · 按生成规则推算</b>'+
    '<div>机场 H ↑ 安全点 01 → 复拍点 02</div>'+
    '文件未写 takeOffRefPoint。按机场调度系统的复飞规则，首点在机场正上方，平台椭球高约为 '+
    fmt(route.points[0].h,6)+' − '+fmt(route.safe,6)+' = '+fmt(route.home.alt,6)+' m。该值未经实测核验。</div>'
}
function extensionInfo(){
  const e=route.extension
  if(!e||(!e.height&&!e.coords&&!e.location))return ''
  const [lon,lat]=e.coords.split(',').map(num)
  const matches=[]
  if(coordOK(lat,lon))route.points.forEach((p,i)=>{
    if(Math.abs(p.lon-lon)<1e-7&&Math.abs(p.lat-lat)<1e-7)matches.push(i)
  })
  const i=matches.length===1?matches[0]:null
  let note='扩展字段未声明高度基准，不能用作机场高程或起飞点。'
  if(i!=null)note='扩展坐标与航点 '+pad(i+1)+' 一致'+(num(e.height)!=null&&num(e.height)===route.points[i].h?'，高度数值也相同':'')+'。'+note
  if(route.home?.inferred)note='taskType = 9，符合机场调度系统的缺陷复飞格式。startCoordinates 和 startHeight 对应第二个航点的复拍位置。'
  return '<details class="heightProof"><summary>'+ico('CircleHelp')+'厂商扩展 · MaicroAutoPilot'+ico('ChevronDown')+'</summary><div>'+
    (e.location?proofLine('位置名称 · locationName',e.location):'')+
    proofLine('扩展起始位置',rawField('startCoordinates',e.coords)+'\n'+rawField('startHeight',e.height))+
    proofLine('与航点的关系',note)+'</div></details>'
}
function originalPoint(p,first=false){
  const a=p.original
  const source=route.demo?'模拟航点':route.kind==='WPML'?'WPML 执行航线':route.kind==='KML'?'KML 坐标':'航线模板'
  const value=p.h==null?'—':esc(a?.value??fmt(p.h))+' m'
  const mode=a?rawField(modeField(),a.rawMode)+(route.kind==='KML'&&!a.rawMode?'（默认贴地）':''):''
  const title=first?'首航点':route.demo?'示例高度':'原航线高度'
  return '<details class="originalPoint"><summary><div class="sourceTitle"><b>'+title+'</b><span>'+source+'</span>'+ico('ChevronDown')+'</div>'+
    '<div class="sourceValue"><strong>'+value+'</strong><span>'+esc(modeLabel(p.mode))+'</span></div></summary>'+
    (a?'<code>'+esc(a.field)+' · '+esc(a.field==='coordinates[3]'?'坐标第三项':a.field==='executeHeight'?'到达航点的目标高度':a.field==='globalHeight'?'全局高度':'航点高度')+'</code><code>'+esc(mode)+'</code>':'')+
    '<div class="meaning">'+heightMeaning(p)+'</div></details>'
}
function originalTask(){
  const r=route
  function rawRow(name,key,value,datum){
    const item=r.originals?.[key]
    const v=value==null?'—':esc(item?.value??fmt(value))+' m'
    return '<details class="sourceRow"><summary><b>'+name+'</b><span>'+esc(datum)+'</span><b>'+v+'</b>'+ico('ChevronDown')+'</summary><code>'+esc(item?key:r.demo?'模拟值':'未提供')+'</code></details>'
  }
  return '<div class="taskSource">'+originalPoint(r.points[0],true)+
    rawRow('安全起飞高度','takeOffSecurityHeight',r.safe,'相对起飞点')+
    rawRow('返航高度','globalRTHHeight',r.rth,'相对起飞点')+
    (r.home&&!r.home.inferred?'<details class="sourceRow"><summary><b>参考点椭球高</b><span>WGS84</span><b>'+esc(r.home.alt==null?'—':(r.originals?.takeOffRefPoint?.value.split(',')[2]?.trim()??fmt(r.home.alt))+' m')+'</b>'+ico('ChevronDown')+'</summary><code>'+(r.demo?'模拟值':'takeOffRefPoint 第三项')+'</code></details>':'')+
    (r.agl!=null?rawRow('参考点海拔','takeOffRefPointAGLHeight',r.agl,'基准未注明'):'')+
    (r.globalH!=null?rawRow(r.kind==='WPML'?'全局高度（规划）':'全局高度','globalHeight',r.globalH,modeLabel(r.demo?r.mode:r.globalMode)):'')+'</div>'
}
const referenceCaption='<div class="referenceCaption">高度参考 <span data-tip="换算只用于显示，不改写原航线" tabindex="0">换算值 '+ico('Info')+'</span></div>'
const proofBox=(id,title)=>'<details class="heightProof"><summary>'+ico('Calculator')+title+ico('ChevronDown')+'</summary><div id="'+id+'"></div></details>'
const proofLine=(label,value)=>'<p><b>'+esc(label)+'</b><br>'+esc(value)+'</p>'
const rawField=(k,v)=>k+' = '+(v==null||v===''?'未提供':v)
const term=v=>v<0?'('+fmt(v,6)+')':fmt(v,6)
const equation=(a,op,b,z)=>term(a)+' '+op+' '+term(b)+' ≈ '+fmt(z,3)+' m'
function rawSetting(key){
  const item=route.originals?.[key]
  return item?item.path+'\n'+rawField(key,item.value):rawField(key,null)
}
function gridProof(p,msl){
  if(msl==null)return ''
  const local=localGrid?.sample(p)!=null
  const source=local?'本地 '+localGrid.kind:route.demo?'示例地形':'在线 DEM'
  const n=geoidHeight(p)
  if(local&&localGrid.online)return proofLine('Copernicus 地表 · EGM2008 转 EGM96',
    '原始地表插值 '+fmt(localGrid.surface(p),3)+' m + N08 ('+fmt(localGrid.n08(p),3)+' m) − N96 ('+fmt(n,3)+' m) ≈ '+fmt(msl,3)+' m')
  return proofLine(source+' · 海拔',local&&localGrid.datum==='WGS84'?
    '栅格插值椭球高 − 当地 N = '+equation(msl+n,'−',n,msl):fmt(msl,3)+' m（按 EGM96 使用）')
}
function homeProof(){
  if(route.demo)return proofLine('参考起飞点 H','示例数据')
  const h=route.home,ref=referenceHeight()
  let text=proofLine('H 原值 · 纬度、经度、椭球高 (m)',rawSetting('takeOffRefPoint'))+
    proofLine('参考点海拔原值 (m)',rawSetting('takeOffRefPointAGLHeight'))
  if(h?.inferred)return text+proofLine('推算机场 H · 非文件原值','复飞任务 taskType = 9，首点经纬度作为机场位置。平台椭球高 ≈ 首点 executeHeight − takeOffSecurityHeight\n'+equation(route.points[0].h,'−',route.safe,h.alt)+'\n推算海拔 ≈ 平台椭球高 − H 处的 N\n'+equation(h.alt,'−',geoidHeight(h),ref))
  if(!usableHome())return text+proofLine('H 海拔','缺少有效参考位置，无法计算。')
  if(homeMSL()!=null){
    const z=land.mslAt(h)??localGrid?.sample(h)
    text+=proofLine('H 海拔 ≈ 椭球高 − H 处的 N',equation(h.alt,'−',geoidHeight(h),ref)+'。参考点海拔不再叠加。')
    if(z!=null)text+=proofLine('起飞点 H 与当地'+(localGrid?.kind==='DSM'?'地表':'地形')+'的高差',equation(ref,'−',z,ref-z)+'。该值受平台位置和高程数据精度影响，不能用作楼高。')
    return text
  }
  return text+proofLine('H 海拔',ref==null?'缺少参考点椭球高和海拔，无法计算。':'采用 takeOffRefPointAGLHeight 原值 '+unit(ref)+'，垂直基准未注明，换算仅供参考。')
}
function pointSource(p){
  const a=p.original
  if(!a)return proofLine('示例值',unit(p.h)+' · '+modeLabel(p.mode))
  const lines=[rawField(a.field,a.value),rawField(modeField(),a.rawMode)]
  if(a.useGlobal)lines.push(rawField('useGlobalHeight',a.useGlobal)+(a.useGlobal==='0'?'（单点高度）':a.useGlobal==='1'?'（使用全局高度）':''))
  if(a.field==='globalHeight')lines.push(a.useGlobal==='1'?'按文件指定使用全局高度。':'航点高度和全局开关缺失，采用全局高度。')
  if(a.field!=='height'&&a.height)lines.push('另存 '+rawField('height',a.height))
  if(a.execute&&a.field!=='executeHeight')lines.push('另存 '+rawField('executeHeight',a.execute)+'（基准无法确认）')
  if(a.ellipsoid)lines.push(rawField('ellipsoidHeight',a.ellipsoid)+'（椭球高）')
  if(route.kind==='KML'&&!a.rawMode)lines.push('默认贴地 clampToGround。')
  let text=proofLine('航点原值 (m) · '+route.path,lines.join('\n'))
  const t=a.template
  if(t){
    const values=[rawField('heightMode',route.templateMode),rawField('height',t.height)]
    if(t.execute)values.push(rawField('executeHeight',t.execute))
    if(t.ellipsoid)values.push(rawField('ellipsoidHeight',t.ellipsoid)+'（椭球高）')
    if(t.global)values.push(rawField('useGlobalHeight',t.global))
    if(t.global==='1')values.push(rawField('globalHeight',route.originals?.globalHeight?.value))
    text+=proofLine('匹配模板 · 仅对照 (m) · '+route.templatePath,values.join('\n')+'\n'+(templateNotice(p)||'模板参数来自原文件，航线使用执行文件的 executeHeight。'))
  }
  return text
}
function roofProof(hit,altitude){
  if(!hit)return ''
  const {inside,height,range,source,distance}=hit
  let text=proofLine((inside?'正下方楼模':'最近楼模')+' · '+source,
    (inside?'航点投影位于建筑轮廓内。':'当前已绘制的楼模中，最近轮廓水平相距约 '+fmt(distance,1)+' m，与航点不在同一位置。')+
    '楼高字段 '+(hit.building.field||'height')+' = '+fmt(hit.originalHeight,3)+' m。')
  if(hit.adjustment){
    const {datum,value,n}=hit.adjustment
    text+=proofLine('手动校准 · '+(datum==='height'?'相对楼高':datum+' 楼顶高度'),unit(value)+
      (datum==='WGS84'?' − 轮廓中心 N ('+unit(n)+') ≈ '+unit(hit.altitude):'')+'。仅本次查看有效。')
  }
  if(hit.altitude==null)return text+proofLine('楼顶海拔','缺少可用地形高程，无法计算。')
  text+=proofLine('模型楼顶海拔 ≈ 楼底海拔 + 楼高',
    equation(hit.altitude-height,'+',height,hit.altitude)+'。楼底按各外墙边长加权，取两端地形海拔的均值。轮廓顶点地形高差约 '+fmt(range,1)+' m。')
  if(inside&&altitude!=null)text+=proofLine('航点与模型楼顶高差',equation(altitude,'−',hit.altitude,altitude-hit.altitude)+'。此值没有计入设备、导线或模型误差。')
  return text
}
function pointProof(p,info,includeHome=true){
  const {altitude,aboveHome,msl,clearance}=info,ref=referenceHeight()
  let text=pointSource(p)
  if(p.h==null)return text+proofLine('高度缺失','原值缺失或无效，无法换算。')
  if(p.mode==='WGS84')text+=proofLine('航点海拔 ≈ 椭球高 − 航点处的 N',equation(p.h,'−',geoidHeight(p),altitude))
  else if(absoluteMode(p.mode))text+=proofLine('航点海拔','直接使用文件海拔 '+unit(p.h)+'，按 EGM96 比较。')
  else if(p.mode==='relativeToStartPoint')text+=proofLine('相对起飞点高度为原值',ref==null?'缺少 H 海拔，无法推算航点海拔。':'航点海拔 ≈ H 海拔 + 原值\n'+equation(ref,'+',p.h,altitude))
  else if(followsGround(p.mode))text+=proofLine('航点海拔 ≈ 当地表面海拔 + 原值',msl==null?'缺少地形或地表数据，无法换算。':equation(msl,'+',p.h,altitude))
  else return text+proofLine(modeLabel(p.mode),'该模式无法从原值推算飞行高度。')
  if(p.mode!=='relativeToStartPoint'&&aboveHome!=null)text+=proofLine('相对 H ≈ 航点海拔 − H 海拔',equation(altitude,'−',ref,aboveHome))
  text+=(includeHome?homeProof():'')+gridProof(p,msl)
  if(clearance!=null)text+=proofLine('估算高差 ≈ 航点海拔 − 表面海拔',equation(altitude,'−',msl,clearance)+(localGrid?.kind==='DSM'?'。DSM 可含建筑和树冠。':'。DEM 未扣除建筑和植被。'))
  else if(msl==null)text+=proofLine('估算高差','当前没有航点处的地形数据。')
  return text+proofLine('换算说明','N 为当地 EGM96 大地水准面起伏，按坐标插值。计算使用未舍入值，结果仅供规划参考。')
}
function taskHeights(entry){
  const ref=referenceHeight(),first=route.points[0],info=heightInfo(first,ref)
  const atHome=v=>ref!=null&&v!=null?ref+v:null
  const row=(name,v,z)=>'<tr><th>'+name+'</th><td>'+unit(v)+'</td><td>'+unit(z)+'</td></tr>'
  $('taskHeights').innerHTML=referenceCaption+'<table><thead><tr><th>高度对照</th><th>相对起飞点</th><th>'+(ref!=null&&homeMSL()==null?'参考海拔':'EGM96 海拔')+'</th></tr></thead><tbody>'+
    row(route.home?.inferred?'推算机场 H':'参考点 H',usableHome()?0:null,ref)+row('安全起飞',route.safe,atHome(route.safe))+row('首航点',info.aboveHome,info.altitude)+row('返航设置',route.rth,atHome(route.rth))+
    '</tbody></table><p>'+(ref==null?'缺少参考起飞点高程，无法在海拔和机场相对高度之间换算。':homeMSL()==null?'采用文件参考点海拔，垂直基准未注明。':route.home?.inferred?'以推算机场 H 为参考，供理解航线使用。':'按规划起飞点 H 换算海拔。')+'实际执行以机场任务和设备为准。</p>'
  function config(key,name,v){
    return proofLine(name+' · 相对起飞点 (m)',rawSetting(key)+(atHome(v)==null?'':'\n对应海拔 ≈ H 海拔 + 原值\n'+equation(ref,'+',v,atHome(v))))
  }
  $('taskMath').innerHTML=(route.demo?proofLine('示例航线','参数为模拟值。'):homeProof()+config('takeOffSecurityHeight','安全起飞高度',route.safe)+config('globalRTHHeight','返航高度',route.rth)+
    (route.originals?.globalHeight?proofLine('全局高度 (m)',rawSetting('globalHeight')+'\n'+rawField('heightMode',route.globalMode)):''))+
    '<b>首航点</b>'+pointProof(first,info,false)+
    (entry.nodes.length&&route.drone!=='60'?proofLine('起飞段示意 · '+rawField('flyToWaylineMode',route.fly),
      (route.fly==='safely'?'安全模式取安全起飞高度与首点相对高度中较大值。':'倾斜模式先升至安全起飞高度。')+'预计垂直爬升 '+unit(entry.top-entry.origin)+'。'):'')
}
