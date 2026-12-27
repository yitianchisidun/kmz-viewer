// KML & WPML share local names across versions and namespace prefixes.
const children = (el,name) => el ? Array.from(el.children).filter(c=>c.localName===name) : []
const all = (el,name) => el ? Array.from(el.getElementsByTagNameNS('*',name)) : []
const child = (el,name) => children(el,name)[0]
const val = (el,name) => child(el,name)?.textContent.trim() || ''
const num = s => s!=null && String(s).trim() && Number.isFinite(+s) ? +s : null
const coordOK = (lat,lon) => lat!=null && lon!=null && Math.abs(lat)<=90 && Math.abs(lon)<=180
const modes = new Map(Object.entries({
  relativeToStartPoint:'相对起飞点', WGS84:'WGS84 椭球高', EGM96:'EGM96 海拔',
  aboveGroundLevel:'相对地面', realTimeFollowSurface:'实时仿地', absolute:'海拔高度',
  relativeToGround:'相对地面',clampToGround:'贴地',relativeToSeaFloor:'相对海床',clampToSeaFloor:'贴海床'
}))
function modeLabel(mode){return modes.get(mode) || mode || '基准未提供'}

function xml(data){
  const encoding=data[0]===255?'utf-16le':data[0]===254?'utf-16be':'utf-8'
  const str=new TextDecoder(encoding).decode(data)
  if(/<!DOCTYPE/i.test(str)) throw Error('不支持含有 DTD 的 XML 文件')
  const doc=new DOMParser().parseFromString(str,'application/xml')
  if(all(doc,'parsererror').length) throw Error('XML 格式错误，请检查文件是否完整')
  return doc
}
function actions(el,tag='actionGroup'){
  return children(el,tag).flatMap((group,slot)=>children(group,'action').map(a=>{
    const fields=all(child(a,'actionActuatorFuncParam'),'*').filter(f=>!f.children.length)
    return {
      type:val(a,'actionActuatorFunc'),params:Object.fromEntries(fields.map(f=>[f.localName,f.textContent.trim()])),
      trigger:val(child(group,'actionTrigger'),'actionTriggerType'),param:val(child(group,'actionTrigger'),'actionTriggerParam'),
      start:val(group,'actionGroupStartIndex'),end:val(group,'actionGroupEndIndex'),
      slot,id:val(a,'actionId'),group:val(group,'actionGroupId'),order:val(group,'actionGroupMode')
    }
  }))
}
function position(raw){
  const [lon,lat,alt]=raw.split(',').map(num)
  if(!coordOK(lat,lon)) throw Error('存在缺失或超出范围的航点经纬度，请核对源文件')
  return {lat,lon,alt:alt??null}
}
function pointName(pm){
  for(const key of ['name','waypointName','pointName']){
    if(val(pm,key))return {name:val(pm,key),source:key}
  }
  const ext=child(pm,'ExtendedData')
  for(const item of [...all(ext,'Data'),...all(ext,'SimpleData')]){
    const key=item.getAttribute('name')
    if(!/^(name|waypointName|pointName|航点名称)$/i.test(key))continue
    const name=item.localName==='Data'?val(item,'value'):item.textContent.trim()
    if(name)return {name,source:'ExtendedData / '+key}
  }
  // Maicro is a vendor extension. Reject zero placeholders and unrelated layouts.
  const fields=val(pm,'Maicro').split(',').map(v=>v.trim())
  const xy=val(child(pm,'Point'),'coordinates').split(',').map(num)
  if(fields.length===7 && fields[5] && fields[5]!=='0' &&
     fields.slice(0,5).every(v=>num(v)!=null) &&
     xy.length>=2 && xy.slice(0,2).every((v,i)=>v!=null&&Math.abs(v-num(fields[i]))<1e-6)){
    return {name:fields[5],source:'Maicro',media:fields[6]}
  }
  return {name:'',source:''}
}
// airport_dispatch BuildReflyKMZ places the transition point over the dock.
// Never infer H from an ordinary two-point mission or a vendor start position alone.
function reflyHome(points,ext,safe){
  if(ext?.taskType!=='9'||ext.enabled!=='1'||points.length!==2||!(safe>0))return null
  const [first,photo]=points
  if(first.index!==0||photo.index!==1||first.acts.length||!photo.acts.some(a=>a.type==='takePhoto'))return null
  if(points.some(p=>p.mode!=='WGS84'||p.h==null)||num(ext.height)!==photo.h)return null
  const [lon,lat]=ext.coords.split(',').map(num)
  if(!coordOK(lat,lon)||Math.abs(lon-photo.lon)>1e-7||Math.abs(lat-photo.lat)>1e-7)return null
  if(first.lat===photo.lat&&first.lon===photo.lon)return null
  const alt=first.h-safe
  if(!Number.isFinite(alt))return null
  return {lat:first.lat,lon:first.lon,alt,inferred:true}
}
function makeRoute(primary,template,folder,marks,kind,line,path,templatePath){
  const config=all(primary,'missionConfig')[0], fallback=all(template,'missionConfig')[0]
  const setting=k=>val(config,k)||val(fallback,k)
  const originals={}
  for(const key of ['takeOffRefPoint','takeOffRefPointAGLHeight','takeOffSecurityHeight','globalRTHHeight']){
    if(setting(key))originals[key]={path:val(config,key)?path:templatePath,value:setting(key)}
  }
  const readAircraft=(cfg,path)=>{
    const element=child(cfg,'droneInfo')
    return {path,type:val(element,'droneEnumValue'),sub:val(element,'droneSubEnumValue')}
  }
  const identity=resolveAircraft(readAircraft(config,path),readAircraft(fallback,templatePath))
  const reroute=key=>val(child(config,'autoRerouteInfo'),key)||val(child(fallback,'autoRerouteInfo'),key)
  const [lat,lon,alt]=setting('takeOffRefPoint').split(',').map(num)
  const tplID=val(folder,'templateId')
  const matching=all(template,'Folder').filter(f=>val(f,'templateId')===tplID)
  const tpl=matching.length===1?matching[0]:null
  const named=new Map()
  for(const pm of children(tpl,'Placemark')){
    const idx=num(val(pm,'index')),raw=val(child(pm,'Point'),'coordinates')
    if(idx==null)continue
    const [lon,lat]=raw.split(',').map(num)
    named.set(idx,named.has(idx)?null:{lon,lat,...pointName(pm),height:val(pm,'height'),execute:val(pm,'executeHeight'),ellipsoid:val(pm,'ellipsoidHeight'),global:val(pm,'useGlobalHeight')})
  }
  const field=k=>val(folder,k)||val(tpl,k)
  const speed=num(kind==='WPML'?val(folder,'autoFlightSpeed'):field('autoFlightSpeed'))
  const globalH=num(field('globalHeight'))
  const exec=kind==='WPML', plain=kind==='KML'
  const mode=exec?val(folder,'executeHeightMode'):val(child(folder,'waylineCoordinateSysParam'),'heightMode')
  const globalFolder=val(folder,'globalHeight')?folder:tpl
  const globalMode=val(child(globalFolder,'waylineCoordinateSysParam'),'heightMode')
  if(globalH!=null)originals.globalHeight={path:globalFolder===folder?path:templatePath,value:field('globalHeight')}
  const templateMode=val(child(tpl,'waylineCoordinateSysParam'),'heightMode')
  const points=[]
  function point(pm,raw,geom){
    const pos=position(raw)
    const basis=plain?(val(geom,'altitudeMode')||'clampToGround'):mode
    const useGlobal=val(pm,'useGlobalHeight')
    const useDefault=useGlobal==='1'||(!useGlobal&&!val(pm,'height')&&globalH!=null)
    const fieldName=plain?'coordinates[3]':exec?'executeHeight':useDefault?'globalHeight':'height'
    const rawHeight=plain?raw.split(',')[2]?.trim()||'':useDefault&&!exec?field('globalHeight'):val(pm,fieldName)
    const altitude=num(rawHeight)
    const localHeading=child(pm,'waypointHeadingParam'),localTurn=child(pm,'waypointTurnParam')
    const globalHeading=child(folder,'globalWaypointHeadingParam')||child(tpl,'globalWaypointHeadingParam')
    // useGlobal* switches belong to the template. Never override compiled instructions.
    const inheritHeading=!exec&&isOn(val(pm,'useGlobalHeadingParam')),inheritTurn=!exec&&isOn(val(pm,'useGlobalTurnParam'))
    const heading=inheritHeading&&globalHeading?globalHeading:localHeading
    const turn=inheritTurn&&field('globalWaypointTurnMode')||val(localTurn,'waypointTurnMode')
    const pitchMode=field('gimbalPitchMode')
    const globalSpeed=!exec&&(isOn(val(pm,'useGlobalSpeed'))||num(val(pm,'waypointSpeed'))==null)
    const acts=actions(pm)
    const pitch=acts.filter(a=>a.type==='gimbalRotate' && isOn(a.params.gimbalPitchRotateEnable))
      .map(a=>num(a.params.gimbalPitchRotateAngle)).filter(v=>v!=null)
    const idx=num(val(pm,'index'))
    let {name,source,media}=pointName(pm)
    let nameSource=name?kind+' / '+source:''
    const fallback=named.get(idx)
    const paired=fallback&&coordOK(fallback.lat,fallback.lon)&&Math.abs(fallback.lon-pos.lon)<1e-6&&Math.abs(fallback.lat-pos.lat)<1e-6
    if((!name||source==='Maicro'&&fallback?.source!=='Maicro') && fallback?.name && paired){
      name=fallback.name
      media=fallback.media
      nameSource='template.kml / '+fallback.source
    }
    const original={speed:val(pm,'waypointSpeed'),field:fieldName,value:rawHeight,useGlobal,rawMode:plain?val(geom,'altitudeMode'):mode,
      height:val(pm,'height'),execute:val(pm,'executeHeight'),ellipsoid:val(pm,'ellipsoidHeight'),
      template:paired?{height:fallback.height,execute:fallback.execute,ellipsoid:fallback.ellipsoid,global:fallback.global}:null}
    points.push({...pos,sourceOrder:points.length,h:altitude,original,mode:basis,index:idx,name,nameSource,media,
      speed:globalSpeed?speed:num(val(pm,'waypointSpeed')),
      poi:val(heading,'waypointPoiPoint'),straight:val(pm,'useStraightLine')||(exec?'':field('useStraightLine')),
      damping:num(val(localTurn,'waypointTurnDampingDist')),inheritTurn,inheritHeading,
      missingGlobal:inheritTurn&&!field('globalWaypointTurnMode')||inheritHeading&&!globalHeading,
      heading:val(heading,'waypointHeadingMode'),path:val(heading,'waypointHeadingPathMode'),yaw:num(val(heading,'waypointHeadingAngle')),
      pitchMode,pitchTarget:pitchMode==='usePointSetting'?num(val(pm,'gimbalPitchAngle')):null,
      extraGimbal:!!child(pm,'waypointGimbalHeadingParam'),
      pitch:pitch.length?pitch.join('° → '):num(val(pm,'gimbalPitchAngle')||val(child(pm,'waypointGimbalHeadingParam'),'waypointGimbalPitchAngle')),
      turn,acts,risk:val(pm,'isRisky')==='1',ellipsoid:num(val(pm,'ellipsoidHeight')),
      globalSpeed
    })
  }
  if(line){
    const raw=val(line,'coordinates').replace(/\s*,\s*/g,',')
    if(raw) for(const xyz of raw.split(/\s+/)) point(null,xyz,line)
  }else for(const pm of marks){
    const geom=all(pm,'Point')[0]
    point(pm,val(geom,'coordinates'),geom)
  }
  if(!points.length) throw Error('航线没有坐标')
  if(points.length>50000) throw Error('单条航线最多支持 50000 个点')
  if(!plain && points.every(p=>p.index!=null)) points.sort((a,b)=>a.index-b.index)
  let distance=0
  points.forEach((p,i)=>{
    const prev=points[i-1]
    p.segment=i?L.latLng(prev.lat,prev.lon).distanceTo([p.lat,p.lon]):0
    distance+=p.segment
    p.dist=distance
  })
  const id=val(folder,'waylineId')
  // A vendor start position can identify a task location, not the launch site.
  const ext=all(primary,'MaicroAutoPilot')[0]
  const extension=ext?{taskType:val(ext,'taskType'),enabled:val(ext,'isAutoPilot'),coords:val(ext,'startCoordinates'),height:val(ext,'startHeight'),location:val(ext,'locationName')}:null
  const safe=num(setting('takeOffSecurityHeight'))
  const inferred=exec&&!setting('takeOffRefPoint')&&setting('flyToWaylineMode')==='safely'&&all(primary,'Folder').length===1?
    reflyHome(points,extension,safe):null
  return {kind,id,tplID,path,templatePath,extension,originals,globalMode,templateMode,name:val(line?.parentElement,'name')||val(folder,'name')||(id?'航线 ID '+id:''),
    points,mode:points.every(p=>p.mode===points[0].mode)?points[0].mode:'混合高度基准',
    distance,duration:num(val(folder,'duration')),reported:num(val(folder,'distance')),
    home:coordOK(lat,lon)?{lat,lon,alt}:inferred,agl:num(setting('takeOffRefPointAGLHeight')),
    safe,rth:num(setting('globalRTHHeight')),speed,globalH,
    ...identity,
    transit:num(setting('globalTransitionalSpeed')), finish:setting('finishAction'),fly:setting('flyToWaylineMode'),
    reroute:reroute('missionAutoRerouteMode'),approachReroute:reroute('transitionalAutoRerouteMode'),
    configMissing:kind==='WPML'?['flyToWaylineMode','finishAction','exitOnRCLost','takeOffSecurityHeight','globalTransitionalSpeed','globalRTHHeight'].filter(k=>!val(config,k)):[],
    exitRC:setting('exitOnRCLost'),lostAction:setting('executeRCLostAction'),
    lost:setting('exitOnRCLost')==='goContinue'?'goContinue':setting('exitOnRCLost')==='executeLostAction'?setting('executeRCLostAction'):'',
    formats:children(tpl,'payloadParam').map(p=>({slot:val(p,'payloadPositionIndex'),format:val(p,'imageFormat')})).filter(p=>p.format),
    initial:actions(folder,'startActionGroup')}
}
function parseFlight(bytes,name){
  if(bytes.length>100*1024*1024) throw Error('请选择 100 MB 以内的航线文件')
  let docs
  if(bytes[0]===80 && bytes[1]===75){
    let total=0,count=0
    try{
      docs=Object.entries(fflate.unzipSync(bytes,{filter:f=>{
        if(!/\.(wpml|kml)$/i.test(f.name)||/(^|\/)(__MACOSX|\.{1,2}\/|\._)/.test(f.name)) return false
        total+=f.originalSize
        if(++count>100||total>32*1024*1024) throw Error('limit')
        return true
      }}))
    }catch(e){throw Error(e.message==='limit'?'航线数据超过解压限制':'无法解压 KMZ，请检查是否损坏或加密')}
  }else docs=[[name,bytes]]
  const executable=docs.filter(([n])=>/\.wpml$/i.test(n))
  const kml=docs.filter(([n])=>/\.kml$/i.test(n))
  const routes=[]
  for(const [path,data] of executable.length?executable:kml){
    const doc=xml(data)
    const paired=path.replace(/[^/]+$/,'template.kml').toLowerCase()
    const template=executable.length && kml.find(([n])=>n.toLowerCase()===paired)
    const tpl=template?xml(template[1]):null
    const isDJI=all(doc,'missionConfig').length||all(doc,'templateType').length||all(doc,'heightMode').length
    const planning=all(doc,'heightMode').length&&!all(doc,'executeHeightMode').length
    const kind=executable.length||(!planning&&all(doc,'executeHeight').length)?'WPML':isDJI?'航线模板':'KML'
    const groups=new Map()
    for(const mark of all(doc,'Placemark')){
      if(!all(mark,'Point').length) continue
      const f=mark.parentElement
      if(!groups.has(f)) groups.set(f,[])
      groups.get(f).push(mark)
    }
    for(const [f,marks] of groups) routes.push(makeRoute(doc,tpl,f,marks,kind,null,path,template?.[0]))
    if(kind==='KML') for(const line of all(doc,'LineString')) routes.push(makeRoute(doc,tpl,line.parentElement,[],kind,line,path))
  }
  if(!routes.length) throw Error('未找到航点或折线，请选择包含执行航线的 KMZ、WPML 或 KML 文件')
  // Group identifiers are scoped to the entire execution file set.
  const groups=new Map()
  for(const r of routes)if(r.kind==='WPML')for(const p of r.points){
    const local=new Map()
    for(const a of p.acts){
      if(!local.has(a.slot)){
        const actions=[],id=num(a.group)
        local.set(a.slot,{actions,seen:new Map()})
        if(id!=null){
          if(!groups.has(id))groups.set(id,[])
          groups.get(id).push(actions)
        }
      }
      const {actions,seen}=local.get(a.slot),id=num(a.id)
      actions.push(a)
      if(id!=null&&seen.has(id))a.duplicateId=seen.get(id).duplicateId=true
      seen.set(id,a)
    }
  }
  for(const list of groups.values())if(list.length>1)for(const group of list)for(const a of group)a.duplicateGroup=true
  return routes
}
