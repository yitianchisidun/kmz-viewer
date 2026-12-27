// The validators are shared by the schedule and the read-only WPML review.
// Source keys map directly to the DJI pages exposed by rulesPanel.
const validFlightSpeed=v=>v>=1&&v<=15
const validSafeHeight=v=>v>=1.2&&v<=1500 // absolute lower bound; dock limits require deployment context
const validReturnHeight=v=>v>=2&&v<=1500
const validYaw=v=>v!=null&&Math.abs(v)<=180
const validId=v=>Number.isInteger(num(v))&&num(v)>=0&&num(v)<=65535
const supportedYawPath=r=>['60','89'].includes(r.drone)
const validAxis=(v,k)=>isOn(v[k+'Enable'])&&num(v[k+'Angle'])!=null&&(k!=='gimbalYawRotate'||v.gimbalHeadingYawBase==='north')
function indexMap(points){
  const map=new Map()
  points.forEach((p,i)=>{
    const key=p.index
    if(validId(key))map.set(key,map.has(key)?null:i)
  })
  return map
}
function groupRange(a,i,ids){
  // Parsed groups always carry start/end, even when empty. Internal demo
  // events without a WPML group are already attached to a known point.
  const start=a.start===undefined?i:ids.get(num(a.start))
  const end=a.end===undefined?start:ids.get(num(a.end))
  if(start==null||end==null||end<start||a.order!=='sequence'||!a.trigger)return null
  if(a.trigger==='reachPoint'&&start!==end)return null
  return {start,end}
}
// takePhoto has narrower per-model storage enums than orientedShoot.
function photoLensProblem(r,a){
  const v=a.params
  if(a.type!=='takePhoto'||isOn(v.useGlobalPayloadLensIndex)||!v.payloadLensIndex)return ''
  const keys=v.payloadLensIndex.split(',').map(k=>k.trim())
  if(r.drone==='100'&&keys.some(k=>!['visable','ir'].includes(k)))return 'M4D / M4TD 单拍仅列明 visable 和 ir，实际存储需核实'
  if(r.drone==='130'&&keys.some(k=>!['zoom','wide','ir'].includes(k)))return 'M5TD 单拍仅列明 zoom、wide 和 ir，实际存储需核实'
  return ''
}
function actionProblem(r,a){
  const v=a.params
  switch(a.type){
    case 'rotateYaw':
      if(!validYaw(num(v.aircraftHeading)))return '偏航目标缺失或超出 ±180°'
      break
    case 'hover':
      if(!(num(v.hoverTime)>0))return '悬停时间应大于 0 秒'
      break
    case 'zoom':
      if(!(num(v.focalLength)>0))return '焦距应大于 0 mm'
      break
    case 'orientedShoot': {
      const yaw=num(v.aircraftHeading),pan=num(v.gimbalYawRotateAngle)
      if(!validYaw(yaw)||!validYaw(pan)||num(v.gimbalPitchRotateAngle)==null||!(num(v.focalLength)>0))return '定向拍照缺少有效姿态或焦距'
      if(['77','91','99','100'].includes(r.drone)&&angleTravel(yaw,pan)>1e-7)return '本机型定向拍照要求机头与云台偏航一致'
      break
    }
    case 'gimbalRotate':
      if(v.gimbalRotateMode!=='absoluteAngle')return '未指定或不支持的云台转动模式'
      if(!['Pitch','Yaw','Roll'].some(k=>validAxis(v,'gimbal'+k+'Rotate')))return '无可确定的已启用云台轴'
      if(isOn(v.gimbalRotateTimeEnable)&&!(num(v.gimbalRotateTime)>0))return '启用了转动计时但时长无效'
      break
    case 'focus': {
      if(isOn(v.isInfiniteFocus))break
      if(!isOn(v.isPointFocus)&&!isOff(v.isPointFocus))return '无法确定点对焦或区域对焦'
      const fields=isOn(v.isPointFocus)?['focusX','focusY']:['focusX','focusY','focusRegionWidth','focusRegionHeight']
      if(fields.some(k=>num(v[k])==null||num(v[k])<0||num(v[k])>1))return '对焦坐标或区域比例无效'
      break
    }
    case 'takePhoto': case 'startRecord': case 'stopRecord': break
    default:return '未模拟该动作'
  }
  return ''
}
function validTrigger(a,start,end){
  if(a.trigger==='betweenAdjacentPoints')return end===start+1&&a.type==='gimbalEvenlyRotate'&&num(a.params.gimbalPitchRotateAngle)!=null
  if(['multipleDistance','multipleTiming'].includes(a.trigger))return end>start&&num(a.param)>0&&a.type==='takePhoto'
  return a.trigger==='reachPoint'&&a.type!=='gimbalEvenlyRotate'
}
const wpSources={
  W:['执行航线','waylines-wpml'],C:['共用元素','common-element'],T:['航线模板','template-kml']
}
function auditWPML(r){
  const result=new Map(),ids=indexMap(r.points),cuts=checkBehavior(r,new Set()).invalidCuts
  function flag(source,field,message,i){
    const key=field+'|'+message
    if(!result.has(key))result.set(key,{source,field,message,points:new Set()})
    if(i!=null)result.get(key).points.add(i+1)
  }
  if(r.aircraft?.defaulted)flag('C','droneInfo','未设置机型。以下机型核对和回放默认按 M4TD 处理')
  else if(r.aircraft){
    if(!r.aircraft.known)flag('C','droneInfo','编号不完整或未收录，仅应用可匹配的系列参数')
    if(r.aircraft.conflict)flag('C','droneInfo','模板与执行文件机型冲突，采用执行文件')
    if(r.aircraft.supplement||!r.aircraft.primary.type)flag('C','droneInfo','执行文件机型不完整，已从模板补充')
  }
  for(const key of r.configMissing||[])flag('W',key,'执行文件缺项，模板补充值仅供参考')
  if(!validFlightSpeed(r.speed))flag('W','autoFlightSpeed','全局速度应为 1–15 m/s')
  if(!validFlightSpeed(r.transit))flag('W','globalTransitionalSpeed','过渡速度应为 1–15 m/s')
  if(!validSafeHeight(r.safe))flag('W','takeOffSecurityHeight','安全起飞高度缺失或越界')
  else if(r.safe<(r.drone==='130'?2:8))flag('W','takeOffSecurityHeight','请核实使用场景。机场通常至少 8 m，机场 4 至少 2 m')
  if(!validReturnHeight(r.rth))flag('W','globalRTHHeight','返航高度应为 2–1500 m')
  if(!['safely','pointToPoint'].includes(r.fly))flag('W','flyToWaylineMode','飞向首航点的模式未知')
  if(!['goHome','autoLand','gotoFirstWaypoint','noAction'].includes(r.finish))flag('W','finishAction','结束动作未知')
  if(!['goContinue','executeLostAction'].includes(r.exitRC)||r.exitRC==='executeLostAction'&&!['goBack','landing','hover'].includes(r.lostAction))flag('W','exitOnRCLost / executeRCLostAction','失联策略缺少有效指令')
  if(!r.home||r.home.inferred||!(r.home.lat||r.home.lon))flag('T','takeOffRefPoint',r.home?.inferred?'仅有平台扩展推算的 H':'无可用规划起飞点，无法从文件还原实际机场位置')
  else if(r.home.alt==null)flag('T','takeOffRefPoint','缺少参考点椭球高')
  if(!['WGS84','relativeToStartPoint','realTimeFollowSurface'].includes(r.mode))flag('W','executeHeightMode','未识别为执行航线高度基准')
  if(r.mode==='realTimeFollowSurface'&&r.drone!=='77')flag('W','executeHeightMode','实时仿地仅列明 M3E/T/M，地形显示仅供参考')
  if(isOn(r.reroute)||isOn(r.approachReroute))flag('W','autoRerouteInfo','自动绕行需要实时感知，预览不生成避障路径')
  const checkPitch=(angle,i)=>{
    const model=r.aircraft?.lab
    if(!model||angle==null)return
    const max=dockModels[model].pitch
    if(angle< -90||angle>max)flag(r.drone==='91'?'D2':'D3','gimbalPitchRotateAngle / gimbalPitchAngle','超出 M'+model+' 可控俯仰范围（−90° 至 +'+max+'°），预览保留指令值',i)
  }
  const checkAction=(a,i)=>{
    const v=a.params,issue=actionProblem(r,a)
    if(a.type==='orientedShoot'||a.type==='gimbalRotate'&&isOn(v.gimbalPitchRotateEnable))checkPitch(num(v.gimbalPitchRotateAngle),i)
    if(issue)flag('C',a.type||'actionActuatorFunc',issue+'，仅展示原指令',i)
    if(a.type==='rotateYaw'&&v.aircraftPathMode&&!supportedYawPath(r))flag('C','aircraftPathMode','仅 M300 / M350 列明指定转向，本机型按短弧示意',i)
    if(a.type==='rotateYaw'&&supportedYawPath(r)&&!['clockwise','counterClockwise'].includes(v.aircraftPathMode))flag('C','aircraftPathMode','缺少有效偏航转向，按短弧示意',i)
    if(['takePhoto','startRecord','stopRecord','focus','zoom','gimbalRotate','orientedShoot'].includes(a.type)&&!validId(v.payloadPositionIndex))
      flag('C','payloadPositionIndex','挂载位置缺失或无效，无法确定实际负载',i)
    if(isPhoto(a)||a.type==='startRecord'){
      const incompatible=photoLensProblem(r,a)
      if(incompatible)flag('C','payloadLensIndex',incompatible,i)
      if(!isOn(v.useGlobalPayloadLensIndex)&&!isOff(v.useGlobalPayloadLensIndex))flag('C','useGlobalPayloadLensIndex','存储类型开关缺失或无效，无法确认采用全局还是局部设置',i)
      if(isOn(v.useGlobalPayloadLensIndex)){
        if(!r.formats?.some(f=>f.slot===v.payloadPositionIndex))flag('T','imageFormat','找不到匹配的全局存储设置',i)
      }else if(!v.payloadLensIndex||v.payloadLensIndex.split(',').some(k=>!lensTypes.has(k.trim()))){
        flag('C','payloadLensIndex','镜头参数未指定或编码未知，保留拍照或录像指令',i)
      }
    }
    if(a.type==='gimbalRotate'){
      if(v.gimbalHeadingYawBase!=='north')flag('C','gimbalHeadingYawBase','缺少有效北向基准，云台偏航轴不更新',i)
      for(const axis of ['Pitch','Roll','Yaw']){
        const k='gimbal'+axis+'Rotate'
        if(!isOn(v[k+'Enable'])&&!isOff(v[k+'Enable']))flag('C',k+'Enable','轴开关缺失或无效，该轴不更新',i)
        else if(isOn(v[k+'Enable'])&&num(v[k+'Angle'])==null)flag('C',k+'Angle','启用轴缺少角度，该轴不更新',i)
      }
      if(!isOn(v.gimbalRotateTimeEnable)&&!isOff(v.gimbalRotateTimeEnable))flag('C','gimbalRotateTimeEnable','未明确启用转动时长，不计入文件指定用时',i)
    }
    if(a.type==='orientedShoot'&&isOn(v.accurateFrameValid))flag('C','accurateFrameValid','只预览文件姿态，无法模拟视觉找回',i)
  }
  for(const a of r.initial||[]){
    if(a.order&&a.order!=='sequence'||a.trigger&&a.trigger!=='reachPoint')flag('W','startActionGroup','未支持的初始动作组模式，仅展示原指令')
    else checkAction(a)
  }
  const sweeps=new Set()
  r.points.forEach((p,i)=>{
    const q=r.points[i+1]
    if(p.index!==i||ids.get(p.index)!==i||p.sourceOrder!=null&&p.sourceOrder!==i)flag('W','index','索引应从 0 起连续递增且唯一',i)
    if(i&&p.segment<=2)flag('W','coordinates',legLength(r.points[i-1],p).span<=2?'与前点间距不超过 2 m，存在跳点风险':'与前点水平距离不超过 2 m，需核对垂直航段。预览保留两点',i)
    checkPitch(p.pitchTarget,i)
    if(p.h==null)flag('W','executeHeight','缺少有效执行高度',i)
    if(!validFlightSpeed(p.speed))flag('W','waypointSpeed','局部速度应为 1–15 m/s，飞行段改用有效巡航速度或 5 m/s 示意',i)
    if(!mustStop(p)&&!passes(p))flag('C','waypointTurnMode','无法判断是否到点停',i)
    if([curvedStop,curvedPass].includes(p.turn)&&!isOn(p.straight)&&!isOff(p.straight))flag('W','useStraightLine','未指定有效曲线设置，不拟合该弯道',i)
    if(cuts.has(i))flag('C','waypointTurnDampingDist','截距缺失、非正或与段长冲突，不拟合该弯道',i)
    if(!['followWayline','manually','fixed','smoothTransition','towardPOI'].includes(p.heading))flag('C','waypointHeadingMode','未知机头模式',i)
    if(p.heading==='smoothTransition'){
      if(!validYaw(p.yaw)||q&&!validYaw(q.yaw))flag('C','waypointHeadingAngle','平滑过渡缺少有效目标角',i)
      if(!headingPaths.includes(p.path))flag('C','waypointHeadingPathMode','未指定有效转向，按短弧示意',i)
    }
    if(p.heading==='towardPOI'&&!coordOK(...(p.poi||'').split(',').map(num)))flag('C','waypointPoiPoint','兴趣点坐标无效',i)
    if(p.heading==='smoothTransition'&&q&&p.acts.some(a=>a.trigger==='reachPoint'&&['rotateYaw','orientedShoot'].includes(a.type)&&validYaw(num(a.params.aircraftHeading))&&angleTravel(p.yaw,num(a.params.aircraftHeading))>1e-7))
      flag('C','aircraftHeading / waypointHeadingAngle','到点动作另设机头角。离点按最后有效动作角衔接，属于模拟假设',i)
    if(p.extraGimbal)flag('W','waypointGimbalHeadingParam','未找到对应公开执行规则，保留参数，不据此插值',i)
    if(p.pitchMode==='usePointSetting'&&p.pitchTarget==null)flag('T','gimbalPitchAngle','按点设置俯仰时缺少有效目标角',i)
    for(const a of p.acts){
      if(!validId(a.group)||a.duplicateGroup)flag('C','actionGroupId','组编号缺失、重复或越界',i)
      if(!validId(a.id)||a.duplicateId)flag('C','actionId','组内动作编号缺失、重复或越界',i)
      const span=groupRange(a,i,ids)
      if(!span){flag('C','actionGroup','索引范围、触发器或串行模式无法确定，仅列原指令',i);continue}
      const {start,end}=span
      if(!validTrigger(a,start,end)){flag('C','actionTrigger','触发类型、动作或间隔不匹配，未模拟',i);continue}
      if(a.trigger==='betweenAdjacentPoints'){
        checkPitch(num(a.params.gimbalPitchRotateAngle),start)
        if(sweeps.has(start))flag('C','gimbalEvenlyRotate','同段多个俯仰目标，仅示意第一个',i)
        sweeps.add(start)
      }else checkAction(a,start)
      if(passes(r.points[start])&&a.trigger==='reachPoint'&&(a.type==='hover'||a.type==='gimbalRotate'&&isOn(a.params.gimbalRotateTimeEnable)))flag('C','actionTrigger / waypointTurnMode','不停点含定时动作，预览采用停留示意，需核实机型行为',start)
    }
  })
  return [...result.values()]
}
// The review covers imported fields only. Preview settings do not change them.
const sourceReviews=new WeakMap()
function rulesPanel(r){
  if(r.kind!=='WPML')return ''
  if(!sourceReviews.has(r))sourceReviews.set(r,sourceReviewHTML(r))
  return sourceReviews.get(r)
}
function sourceReviewHTML(r){
  const issues=auditWPML(r)
  const link=key=>{
    if(key==='D2'||key==='D3')return '<a target="_blank" rel="noopener noreferrer" href="https://enterprise.dji.com/dock-'+key[1]+'/specs">机场 '+key[1]+' 规格 ↗</a>'
    const [name,page]=wpSources[key]
    return '<a target="_blank" rel="noopener noreferrer" href="https://developer.dji.com/doc/cloud-api-tutorial/cn/api-reference/dji-wpml/'+page+'.html">'+name+' ↗</a>'
  }
  const affected=points=>{
    if(!points.size)return ''
    const numbers=[...points].sort((a,b)=>a-b)
    if(numbers.length<=12)return '<small>航点 '+numbers.join('、')+'</small>'
    return '<details><summary>涉及 '+numbers.length+' 个航点 · 查看编号</summary><small>'+numbers.join('、')+'</small></details>'
  }
  return '<details class="ruleReview"><summary>'+ico('FileCode2')+'WPML 核对<span>'+(issues.length?issues.length+' 项需核对':'未发现已检查项异常')+'</span>'+ico('ChevronDown')+'</summary>'+
    '<p>全线核对 · 使用界面航点号。包含缺项、适用范围和模拟限制，不能据此判定可飞。</p>'+
    issues.map(x=>'<section><code>'+esc(x.field)+'</code>'+link(x.source)+'<div>'+esc(x.message)+'</div>'+
      affected(x.points)+'</section>').join('')+
    '<p>模拟估算包括动作结束角到下一目标的衔接、转弯曲线、加减速、相机响应和返航路径。间隔拍照从首个完整间隔计数，失联及人工操作未模拟。</p>'+
    '<footer>'+Object.keys(wpSources).map(link).join(' ')+'</footer></details>'
}
