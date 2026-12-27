// Action descriptions are plain text shared by the viewer and CSV.
const lensTypes=new Map(Object.entries({ir:'红外',visable:'可见光',visible:'可见光',zoom:'变焦',wide:'广角',narrow_band:'窄带'}))
const isPhoto=a=>a?.type==='takePhoto'||a?.type==='orientedShoot'
const isOn=v=>v==='1'||v==='true'
const isOff=v=>v==='0'||v==='false'
const displayNum=v=>num(v)==null?String(v):fmt(num(v))
function lensText(s){
  return s.split(',').map(v=>lensTypes.get(v.trim())||'类型未确认（原值 '+v.trim()+'）').join(' / ')
}
function triggerText(a){
  if(a.trigger==='multipleTiming'&&a.param)return '每 '+displayNum(a.param)+' 秒触发'
  if(a.trigger==='multipleDistance'&&a.param)return '每 '+displayNum(a.param)+' 米触发'
  return a.trigger?label(a.trigger):''
}
function actionDesc(a){
  const p=a.params,parts=[]
  for(const [key,title] of [['Pitch','俯仰'],['Roll','横滚'],['Yaw','偏航']]){
    const axis='gimbal'+key+'Rotate'
    if(p[axis+'Angle']!=null&&(a.type!=='gimbalRotate'||isOn(p[axis+'Enable'])))parts.push(title+' '+displayNum(p[axis+'Angle'])+'°')
  }
  if(p.hoverTime!=null)parts.push(displayNum(p.hoverTime)+' 秒')
  if(p.aircraftHeading!=null)parts.push([p.aircraftPathMode?label(p.aircraftPathMode):'',displayNum(p.aircraftHeading)+'°'].join(' ').trim())
  if(p.focalLength!=null)parts.push('焦距 '+displayNum(p.focalLength)+' mm')
  if(a.type==='focus'){
    if(isOn(p.isInfiniteFocus))parts.push('无穷远')
    else if(isOn(p.isPointFocus))parts.push(+p.focusX===.5&&+p.focusY===.5?'画面中心点':'点对焦')
    else if(isOff(p.isPointFocus))parts.push('区域对焦')
  }
  if(p.label)parts.push('标签 '+p.label)
  if(p.fileSuffix)parts.push('文件名后缀 '+p.fileSuffix)
  if(isOn(p.useGlobalPayloadLensIndex))parts.push('使用全局镜头设置')
  else if(p.payloadLensIndex)parts.push('镜头 '+lensText(p.payloadLensIndex))
  else if(isPhoto(a))parts.push('未指定镜头类型')
  if(a.trigger && a.trigger!=='reachPoint')parts.push(triggerText(a))
  if(a.start!==a.end)parts.push('文件索引 '+a.start+'–'+a.end)
  return parts.join(' · ')
}
const descriptions=new Map(Object.entries({
  takePhoto:'配置一次拍照指令。触发次数与保存的照片张数还取决于触发方式和镜头设置。',
  orientedShoot:'按指定的机头方向、云台角度和焦距拍摄。回放只模拟指令姿态和拍照用时，不执行视觉识别或保存照片。',
  rotateYaw:'将机头转到指定方位。正北为 0°，正东为 90°，正西为 −90°。',
  gimbalRotate:'仅调整已启用的轴。俯仰 0° 表示水平，−90° 表示垂直向下。',
  gimbalEvenlyRotate:'在指定航段内匀速调整云台，至航段终点达到目标角度。',
  zoom:'设置镜头焦距，单位为毫米。仅凭焦距不能确定变焦倍数。',
  hover:'在当前位置悬停指定时长，再继续执行任务。',
  focus:'调整相机焦点。画面左上角为原点，横向向右、纵向向下。',
  startRecord:'触发后开始录像。',stopRecord:'触发后停止录像。'
}))
const paramNames=new Map(Object.entries({
  label:'拍摄标签',fileSuffix:'文件名后缀',payloadLensIndex:'镜头类型',payloadPositionIndex:'负载挂载位',
  useGlobalPayloadLensIndex:'沿用全局镜头',hoverTime:'悬停时长',aircraftHeading:'目标机头角',aircraftPathMode:'机头转向',
  gimbalHeadingYawBase:'偏航参考方向',gimbalRotateMode:'云台转动方式',gimbalRotateTime:'转动时长',gimbalRotateTimeEnable:'指定转动时长',
  gimbalYawRotateTime:'偏航时间字段',focalLength:'焦距',isUseFocalFactor:'使用焦距系数',
  orientedPhotoMode:'拍摄模式',accurateFrameValid:'复拍目标',actionUUID:'动作标识',orientedCameraType:'相机类型编码',
  imageWidth:'参考图宽度',imageHeight:'参考图高度',orientedFilePath:'参考图路径',orientedFileMD5:'参考图校验值',orientedFileSize:'参考图大小',
  isPointFocus:'对焦方式',isInfiniteFocus:'无穷远对焦',focusX:'水平位置',focusY:'垂直位置',focusRegionWidth:'区域宽度',focusRegionHeight:'区域高度'
}))
for(const [axis,title] of [['Pitch','俯仰'],['Roll','横滚'],['Yaw','偏航']]){
  paramNames.set('gimbal'+axis+'RotateEnable','启用'+title)
  paramNames.set('gimbal'+axis+'RotateAngle',title+'角')
}
function paramValue(a,k,v){
  const p=a.params,n=displayNum(v)
  if(v==='')return '未填写'
  if(k==='accurateFrameValid')return isOn(v)?'已框选目标':isOff(v)?'未框选，按姿态拍摄':v
  if(k==='orientedPhotoMode'&&v==='normalPhoto')return '普通拍照'
  if(a.type==='orientedShoot'&&/^focus(X|Y|RegionWidth|RegionHeight)$/.test(k))return isOff(p.accurateFrameValid)?'未框选':n+' px'
  if(k==='fileSuffix')return v+'（追加到媒体文件名）'
  if(k==='payloadLensIndex')return lensText(v)+(isOn(p.useGlobalPayloadLensIndex)?'，以全局设置为准':'')
  if(k==='payloadPositionIndex')return '挂载位 '+v+' 号'
  if(k==='isPointFocus')return isOn(v)?'点对焦':isOff(v)?'区域对焦':v
  if(k==='gimbalYawRotateTime')return v+(isOff(p.gimbalYawRotateEnable)?'（偏航未启用）':'（扩展字段，单位未确认）')
  if(k==='gimbalRotateTime'&&!isOn(p.gimbalRotateTimeEnable))return '未启用指定时长'
  if(k==='hoverTime'||k==='gimbalRotateTime')return n+' 秒'
  if(k==='focalLength')return n+' mm'
  if(k==='aircraftHeading'||/^gimbal(Pitch|Roll|Yaw)RotateAngle$/.test(k)){
    return n+'°'+(isOff(p[k.replace('Angle','Enable')])?'（此轴未启用）':'')
  }
  if(/^focus(X|Y|RegionWidth|RegionHeight)$/.test(k)&&a.type==='focus'&&num(v)!=null){
    if(k.startsWith('focusRegion')&&isOn(p.isPointFocus))return '点对焦时不使用'
    const prefix=k==='focusX'?'距左边 ':k==='focusY'?'距上边 ':'占画面 '
    return (!k.startsWith('focusRegion')&&isOff(p.isPointFocus)?'区域左上角':'')+prefix+fmt(+v*100)+'%'
  }
  if(k.endsWith('Enable')||k.startsWith('is')||k==='useGlobalPayloadLensIndex')return isOn(v)?'是':isOff(v)?'否':v
  return ['gimbalHeadingYawBase','gimbalRotateMode','aircraftPathMode'].includes(k)?label(v):v
}
function actionBody(a){
  const p=a.params,fields=[]
  if(a.trigger)fields.push(['触发条件',triggerText(a)])
  if(a.start&&a.end){
    const indices=[a.start,a.end].map(v=>route.points.findIndex(pt=>pt.index===num(v)))
    const range=(x,y)=>x===y?x:x+' 至 '+y
    fields.push(['作用范围',indices.includes(-1)?'文件索引 '+range(a.start,a.end):'航点 '+range(indices[0]+1,indices[1]+1)])
  }
  if(a.order)fields.push(['组内执行方式',label(a.order)])
  for(const [k,v] of Object.entries(p)){
    fields.push(paramNames.has(k)?[paramNames.get(k),paramValue(a,k,v)]:[k,v+'（未识别字段）'])
  }
  let note=''
  if(isPhoto(a)){
    if(!p.payloadLensIndex&&!isOn(p.useGlobalPayloadLensIndex))fields.push(['镜头类型','动作未填写'])
    const formats=(route.formats||[]).filter(f=>!p.payloadPositionIndex||p.payloadPositionIndex===f.slot)
    if(formats.length)fields.push(['模板全局设置',formats.map(f=>lensText(f.format)).join('；')])
    if(isOn(p.useGlobalPayloadLensIndex)&&!formats.length){
      note='useGlobalPayloadLensIndex = 1，表示沿用全局存储类型。文件未提供可匹配的全局 imageFormat，无法仅凭本动作确认实际保存的镜头类型。'
    }
    if(p.payloadLensIndex&&!isOn(p.useGlobalPayloadLensIndex)&&p.payloadLensIndex.split(',').some(v=>!lensTypes.has(v.trim()))){
      note='执行文件中的镜头编码无法确认。模板设置仅供对照，实际保存类型需要核对设备或成片。'
    }
  }
  const restriction=photoLensProblem(route,a)
  if(restriction)note=restriction+'。'+note
  const raw={actionGroupId:a.group,actionGroupMode:a.order,actionGroupStartIndex:a.start,actionGroupEndIndex:a.end,
    actionTriggerType:a.trigger,actionTriggerParam:a.param,actionId:a.id,actionActuatorFunc:a.type,...p}
  const original=Object.entries(raw).filter(([,v])=>v!=null&&v!=='').map(([k,v])=>k+' = '+v).join('\n')
  return '<div class="explain">'+(descriptions.has(a.type)?'<p>'+esc(descriptions.get(a.type))+'</p>':'')+
    fields.map(([k,v])=>'<div><label>'+esc(k)+'</label><span>'+esc(v)+'</span></div>').join('')+
    (note?'<p class="warn">'+esc(note)+'</p>':'')+
    '<details class="raw"><summary>查看原始字段'+ico('ChevronDown')+'</summary><pre>'+esc(original)+'</pre></details></div>'
}
function actionRows(acts){
  return acts.length?acts.map(a=>'<details class="action"><summary>'+ico(actionIcons.get(a.type)||'Zap')+
    '<b>'+esc(label(a.type))+'</b><span title="'+esc(actionDesc(a))+'">'+esc(actionDesc(a))+'</span>'+ico('ChevronDown')+'</summary>'+actionBody(a)+'</details>').join(''):
    '<div class="muted">未配置动作</div>'
}
