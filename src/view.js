const $=id=>document.getElementById(id)
const esc=s=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const ico=name=>icons[name]||''
for(const i of document.querySelectorAll('[data-icon]'))i.outerHTML=ico(i.dataset.icon)
$('logo').innerHTML=ico('Navigation')
const fmt=(v,d=2)=>v==null?'—':typeof v==='number'?String(+v.toFixed(d)):String(v)
const unit=(v,u=' m')=>v==null?'—':esc(fmt(v))+u
const pad=n=>String(n).padStart(2,'0')
const photoHint=p=>p.acts.find(a=>isPhoto(a)&&(a.params.label||/[^\d.\s-]/.test(a.params.fileSuffix||'')))?.params
const roleAt=i=>route.home?.inferred?(i===0?'机场上方安全点':'复拍点'):''
const homeTitle=()=>route.home?.inferred?'推算机场':'参考起飞点'
const pointTitle=(p,i)=>p.name||roleAt(i)||'航点 '+pad(i+1)
function shotText(p){
  const hint=photoHint(p)
  return hint?.label?'拍摄标签 '+hint.label:hint?.fileSuffix?'拍照后缀 '+hint.fileSuffix:''
}
const labels=new Map(Object.entries({
  coordinateTurn:'协调转弯',toPointAndStopWithDiscontinuityCurvature:'直线飞行，航点停',toPointAndStopWithContinuityCurvature:'曲线飞行，航点停',
  toPointAndPassWithContinuityCurvature:'曲线飞行，航点不停', followWayline:'沿航线方向', manually:'手动控制',fixed:'保持离点朝向',smoothTransition:'平滑过渡',towardPOI:'朝向兴趣点',followBadArc:'最短路径',clockwise:'顺时针',counterClockwise:'逆时针',north:'正北',absoluteAngle:'绝对角度',relativeAngle:'相对角度',sequence:'依次执行',
  goHome:'自动返航',goBack:'返航',noAction:'无动作',autoLand:'自动降落',gotoFirstWaypoint:'返回首航点',goContinue:'继续飞行',landing:'降落',safely:'安全模式',pointToPoint:'倾斜飞行',
  takePhoto:'拍照',startRecord:'开始录像',stopRecord:'停止录像',focus:'对焦',zoom:'变焦',gimbalRotate:'云台旋转',gimbalEvenlyRotate:'云台匀速旋转',rotateYaw:'飞行器偏航',hover:'悬停',orientedShoot:'定向拍照',panoShot:'全景拍照',createDir:'新建目录',reachPoint:'到达航点',betweenAdjacentPoints:'航段内',multipleTiming:'定时触发',multipleDistance:'定距触发',visable:'可见光',visible:'可见光',ir:'红外',wide:'广角',zoomLens:'变焦镜头'
}))
const label=s=>labels.get(s)||s||'—'
const actionIcons=new Map(Object.entries({takePhoto:'Camera',orientedShoot:'Camera',startRecord:'Video',stopRecord:'Video',gimbalRotate:'Rotate3d',hover:'Pause',rotateYaw:'RotateCw',zoom:'ZoomIn',focus:'Focus'}))
let routes,route,selected,filename,tab=0
function stats(plan=flightPlan()){
  $('timing').close()
  const timing=timingBreakdown(plan,scheduleRange(plan,0,route.points.length-1,route.includeLaunch!==false))
  const km=route.distance>=1000
  $('stats').innerHTML=[
    ['MapPin','航点数量',route.points.length,'个','blue'],
    ['Route','水平距离',km?(route.distance/1000).toFixed(2):fmt(route.distance,1),km?'km':'m','teal','相邻航点间的水平距离之和，不计升降'],
    ['Clock3',route.sim?'全线用时 · 仿真':route.previewAccel?'全线用时 · 启停估算':'全线预计用时',timeCode(timing.length),'','violet',(timing.launch?'从 H 起飞':'从首点开始')+(timing.ending?'，含'+finishNames[route.finish]+'估算':'，不含结束飞行')+' · 点击查看用时明细'],
    ['PlaneTakeoff','安全起飞高度',route.safe,'m','blue','相对起飞点 · takeOffSecurityHeight'],
    ['House','返航高度',route.rth,'m','orange','相对起飞点的返航配置高度 · globalRTHHeight'],
    ['Gauge','巡航速度',route.speed,'m/s','teal','默认巡航速度，单个航段可另设速度 · autoFlightSpeed']
  ].map(([icon,key,v,u,color,hint])=>{
    if(icon==='Clock3')return '<button id="fullTime" class="stat" title="'+hint+'"><span class="tile violet">'+ico(icon)+'</span><span><span class="muted">'+key+' '+ico('Info')+'</span><strong>'+v+'</strong></span></button>'
    return '<div class="stat" title="'+(hint||key)+'"><div class="tile '+color+'">'+ico(icon)+'</div><div><label>'+key+(['PlaneTakeoff','House'].includes(icon)?' <span class="relativeTag" title="相对起飞点">相对起飞点</span>':'')+'</label><strong>'+fmt(v)+(v!=null?' <em>'+u+'</em>':'')+'</strong></div></div>'
  }).join('')
  $('fullTime').onclick=()=>showTiming(timing,0,route.points.length-1)
}
function showTiming(t,a,b){
  const full=Math.min(a,b)===0&&Math.max(a,b)===route.points.length-1
  const scope=(full?'全线':'选段')+(t.launch?'含起飞':'')
  const info=t.behavior
  const counts=[['到点停',info.stops],['过点不停',info.pass],['协调转弯',info.coordinated],['机头平滑过渡',info.smooth]]
  const summary=counts.filter(([,n])=>n).map(([k,n])=>k+' '+n).join(' · ')
  const report=route.kind==='WPML'||t.notes.length?'<details class="behaviorRows"'+(info.invalidCuts.size?' open':'')+'><summary>'+ico('FileCode2')+'全线行为核对'+ico('ChevronDown')+'</summary>'+esc(summary||'未提供明确的转弯模式')+
    '<ul>'+t.notes.map(n=>'<li>'+esc(n)+'</li>').join('')+'</ul></details>':''
  $('accel').value=route.previewAccel??''
  $('motionSettings').hidden=!!t.sim
  $('motionSettings').open=!!route.previewAccel
  const data=[
    ['航段飞行 · 计时距离 '+fmt(t.distance,1)+' m',fmt(t.flight,2)+' 秒'],
    ['悬停 · '+t.stops+' 次',fmt(t.hover,2)+' 秒'],
    ['单独计时的云台转动',fmt(t.gimbal,2)+' 秒']
  ]
  if(t.turning)data.push(['机头转向 · 估算',fmt(t.turning,2)+' 秒'])
  if(t.servo)data.push(['云台转动 · 估算',fmt(t.servo,2)+' 秒'])
  if(t.zoom)data.push(['变焦 · 估算',fmt(t.zoom,2)+' 秒'])
  if(t.focus)data.push(['独立对焦 · 估算',fmt(t.focus,2)+' 秒'])
  if(t.photos)data.push(['拍照 · '+t.photos+' 次（含对焦、曝光）',fmt(t.photoTime,2)+' 秒'])
  if(t.launch)data.unshift(['起飞至首航点',fmt(t.launch,2)+' 秒'])
  if(t.launch&&route.finishOptions?.external)data.unshift(['外部参考 H',esc(route.finishOptions.external.file)])
  const ending=b===route.points.length-1&&a<=b&&t.finish
  if(t.ending)for(const s of ending.parts)data.push([s.phase+' · 估算',fmt(s.duration,2)+' 秒'])
  const endInfo=ending&&Object.hasOwn(finishNames,ending.kind)?'<p>'+esc(!ending.enabled?'结束动作预览已关闭。':ending.reason||ending.note||'')+(t.ending?' 速度为模拟设置。':'')+'</p>':''
  $('timingTitle').textContent=scope+'预计用时　'+timeCode(t.length)
  $('timingBody').innerHTML='<p>航点 '+(a+1)+' → '+(b+1)+'，含两端动作。'+(t.launch?'含起飞段':'不含起飞段')+(t.ending?'，含'+finishNames[ending.kind]+'估算。':'，不含结束飞行。')+'</p>'+
    rows(data)+endInfo+'<p>'+(t.sim?'S 曲线 · 加速度 '+t.sim.accel+' m/s²，加加速度 '+t.sim.jerk+' m/s³。':t.accel?'已计入启停估算 · '+t.accel+' m/s²。':'按相邻点三维直线距离和设定速度计时，未计加减速。')+'到点停不额外增加等待，悬停按指令秒数单独累计。</p>'+
    (full?rows([['文件标注时长 · duration',route.duration==null?'未提供':esc(route.duration)+' 秒']]):'')+
    report+rulesPanel(route)+(t.sim?'<p>仿真按填写的参数估算，不含未设置的设备延迟。</p>':'<p>到点拍照按每次 0.5 秒估算，其他未标注时长的操作不加时。</p>')
  showPanel($('timing'))
}
const rows=data=>data.map(([k,v])=>'<div class="row"><label>'+k+'</label><span>'+v+'</span></div>').join('')
const heading=t=>'<h3>'+t+'</h3>'
function updateDeparture(entry){
  const detail=$('departureInfo'),legend=$('homeLabel')
  const mode=label(route.fly)
  if(legend)legend.textContent=route.home?.inferred?'推算机场':entry.nodes.length?mode+' · 起飞示意':'参考起飞点'
  $('entryView').hidden=!space||!entry.nodes.length
  if(!detail)return
  taskHeights(entry)
  const model=aircraftLabel(route.aircraft)
  const title=[model,mode].filter(Boolean).join(' · ')
  let note=entry.reason||'以文件参考点为起点估算，实际轨迹以设备执行为准。'
  if(route.home?.inferred)note='按复飞规则推算起飞段，实际机场高程未核验。'
  if(entry.estimate)note='参考点海拔的垂直基准未注明，轨迹仅供预览。'
  const ground=usableHome()?land.mslAt(route.home)??localGrid?.sample(route.home):null
  const diff=ground!=null&&homeMSL()!=null?homeMSL()-ground:null
  const roof=buildingAt(route.home)
  const raster=localGrid?.kind==='DSM'?'DSM 地表':'DEM'
  const diffRoof=roof?.inside&&roof.altitude!=null&&homeMSL()!=null?homeMSL()-roof.altitude:null
  const modelNote=!roof?.inside?'':'<p>H 位于建筑轮廓内，楼高估值 '+fmt(roof.height,1)+' m。'+(diffRoof==null?'':'H 相对模型楼顶 '+(diffRoof>=0?'+':'')+fmt(diffRoof,1)+' m。')+'请用机场实测高程核对。</p>'
  const check=diff==null?'':'<p>H 换算海拔 '+fmt(homeMSL())+' m，'+raster+' '+fmt(ground,1)+' m，相差 '+fmt(Math.abs(diff),1)+' m。该差值不能用作楼高。</p>'
  detail.innerHTML='<b>'+esc(title)+'</b>'+(entry.nodes.length?'<div>'+esc(entry.summary)+'</div>':'')+
    '<p>'+esc(note)+'</p>'+check+modelNote+(entry.nodes.length?'<button id="entrySide">查看起飞段</button>':'')
  if($('entrySide'))$('entrySide').onclick=showDeparture
}
let outlineRoof=false
function roofComparison(hit,altitude){
  if(!hit)return ''
  const {inside,height,distance,source,range}=hit
  const delta=inside&&hit.altitude!=null&&altitude!=null?altitude-hit.altitude:null
  const location=inside?'航点投影在楼模内':'航点下方未匹配楼模'
  let note=inside?'':('最近楼模水平相距约 '+fmt(distance,1)+' m。')
  note+=(inside?'该楼':'邻楼')+(hit.adjustment?'校准后楼高 ':'估高 ')+fmt(height,1)+' m。'
  if(delta!=null)note+='航点'+(Math.abs(delta)<.05?'与模型楼顶近似等高':(delta>0?'高于':'低于')+'模型楼顶约 '+fmt(Math.abs(delta),1)+' m')+'。'
  if(range>=height)note+='楼底地形高差约 '+fmt(range,1)+' m，楼顶估算误差可能较大。'
  return '<div class="roofInfo"><div><b>'+location+'</b><span class="roofButtons">'+(hit.altitude==null?'':'<button id="roofAdjust">校准</button>')+'<button id="showRoof" aria-pressed="'+outlineRoof+'">'+(outlineRoof?'取消标出' :'标出楼顶')+'</button></span></div>'+
    note+(hit.adjustment?'原楼高 '+unit(hit.originalHeight)+'。':'')+'<div class="roofSource">'+source+' · 仅作模型对照，不能据此判断净空</div></div>'
}
function updateTerrainRows(){
  const el=$('terrainRows')
  if(!el)return
  const p=route.points[selected],info=heightInfo(p),{msl,clearance,altitude,aboveHome}=info
  const dsm=localGrid?.kind==='DSM',roof=buildingAt(p)
  $('pointMath').innerHTML=pointProof(p,info)+roofProof(roof,altitude)
  const data=[]
  if(altitude!=null&&p.mode!=='EGM96'&&p.mode!=='absolute')data.push([p.mode==='relativeToStartPoint'&&homeMSL()==null?'换算海拔 · 基准未注明':'换算海拔 · EGM96',unit(altitude)])
  if(aboveHome!=null&&p.mode!=='relativeToStartPoint')data.push([route.home?.inferred?'相对推算机场 H':'相对参考起飞点 H',unit(aboveHome)])
  if(homeMSL()==null&&referenceHeight()!=null)data.push(['起飞点海拔依据','文件海拔 · 基准未注明'])
  if(msl!=null)data.push([dsm?'地表高程 (DSM)':'地面高程 (DEM)',unit(+msl.toFixed(1))])
  if(clearance!=null)data.push([dsm?'与 DSM 地表高差':'估算离地高度',unit(+clearance.toFixed(1))])
  const comparison=roofComparison(roof,altitude)+comparePanel(p,altitude)
  const other=[]
  const previous=route.points[selected-1]
  if(previous?.h!=null&&p.h!=null&&p.mode===previous.mode&&(absoluteMode(p.mode)||p.mode==='relativeToStartPoint')){
    const delta=p.h-previous.h
    data.push(['较上一航点',Math.abs(delta)<.0000005?'相同':(delta>0?'高 ':'低 ')+fmt(Math.abs(delta),6)+' m'])
  }
  if(isAmap(mode)){
    const [lat,lon]=ll(p)
    other.push(['高德显示坐标',lon.toFixed(7)+'°, '+lat.toFixed(7)+'°<br>GCJ-02'])
  }
  if(localGrid?.online)other.push(['在线地表来源','Copernicus GLO-30'])
  else if(localGrid)other.push(['本地高程来源',localGrid.sample(p)==null?(msl==null?'无覆盖':'在线 DEM 回退'):'本地 '+localGrid.kind])
  const missing=absoluteMode(p.mode)&&altitude!=null&&aboveHome==null
  const message=!usableHome()?'未提供有效的参考起飞点 takeOffRefPoint':'缺少可用的参考起飞点高程'
  const expand=el.querySelector('.heightNotice')?.open
  el.innerHTML=(data.length||comparison?referenceCaption+rows(data):'')+reflyNote()+
    (missing?'<details class="heightNotice"'+(expand?' open':'')+'><summary>'+ico('TriangleAlert')+'缺少起飞基准，无法换算相对高度'+ico('ChevronDown')+'</summary>'+message+'。'+(selected===0&&route.safe!=null?'航点原值与安全起飞高度 '+fmt(route.safe)+' m 的零点不同，不能直接相减。':'')+'</details>':'')+comparison
  $('mapCoordinates').innerHTML=rows(other)
  if($('compare'))$('compare').onclick=compareSources
  if($('switchDSM'))$('switchDSM').onclick=switchSurface
  if($('roofAdjust'))$('roofAdjust').onclick=()=>editRoof(roof)
  const button=$('showRoof')
  if(button)button.onclick=()=>{
    outlineRoof=!outlineRoof
    button.setAttribute('aria-pressed',outlineRoof)
    button.textContent=outlineRoof?'取消标出':'标出楼顶'
    queueOrbit()
  }
}
function fieldHelp(p){
  const text=p?[
    ...(p.original?.field==='executeHeight'?[
      ['executeHeight 管什么？','指定飞机到达当前航点时的目标高度，单位是米。它不表示从上个航点还要爬升多少，也不代表实飞记录。'],
      ['executeHeightMode 从哪里量？','它是整条执行航线的高度基准。'+datumNote(p)+(p.mode==='WGS84'?'椭球面是描述地球形状的数学曲面。海拔以大地水准面为参考，两者在不同地点的差值会变化。':'')],
      ...(p.original.template?[['模板为什么还有高度？',templateNotice(p)||'模板用于规划和编辑，heightMode 解释模板的 height。查看执行目标时读取 waylines.wpml 的 executeHeight 和 executeHeightMode。']]:[])
    ]:[['高度基准',modeLabel(p.mode)+'。'+heightMeaning(p)]]),
    ...(p.original?.useGlobal?[['useGlobalHeight 是什么？','0 表示使用单点高度，1 表示使用全局高度。'+(route.kind==='WPML'?'查看执行航线时仍以各点的 executeHeight 为准。':'')]]:[]),
    ['怎样看相对机场高度？','把航点和起飞点分别换算到海拔基准，再用航点海拔减起飞点海拔。相对起飞点模式可直接看原值。'],
    ['地面与离地高度','DEM 是地形高程数据。基准可比较时，估算离地高度等于航点高程减地面高程，未扣除树木和建筑。'],
    ['飞行速度怎么选？',!validFlightSpeed(p.speed)?'本点速度缺失或超出范围。预览按有效巡航速度或 5 m/s 估算。':(p.globalSpeed?'沿用全局巡航速度 autoFlightSpeed。':'采用本点 waypointSpeed。')+'用于飞往下一点，单位为米每秒。'],
    ...(p.turn?[['转弯方式','本点设置为“'+turnLabel(p)+'”。'+(mustStop(p)?'到点速度归零，等待时间由悬停动作单独指定。':passes(p)?'按不停点处理。仿真时仅协调转弯且截距有效才绕过原点，异常截距保留原点。':'')]]:[]),
    ...(p.acts.length?[['到点后做什么？','展开下方每个动作可核对触发条件和参数。动作编号用来区分指令，拍照的 fileSuffix 会追加到文件名。']]:[]),
    ...(p.heading==='smoothTransition'?[['机头平滑过渡','飞向下一点时，机头按设定方向均匀转到下一点的目标角。到点是否停车由转弯方式单独控制。']]:[]),
    ['机头与云台','机头可与飞行方向不同。到点偏航动作可以另设方向。云台俯仰为镜头上下角度，负值向下，箭头表示动作顺序。'],
    ['编号与距离','界面从 1 开始编号，文件索引按原文显示，通常从 0 开始。累计距离为沿线相邻点水平距离之和。'],
    ['名称来源','Maicro 为文件扩展字段。模板按索引和位置匹配。无名称时显示自动编号，拍照后缀另行标记。']
  ]:[
    ['takeOffSecurityHeight 管什么？','安全起飞高度用于进入航线的起飞阶段，以实际起飞位置为零。首航点另有目标高度，两者要在同一基准下比较。'],
    ['flyToWaylineMode 怎样飞向首点？',route.fly==='safely'?'安全模式先在起飞位置爬升，再向首点飞行。需要结合首航点相对高度和机型判断爬升量。':route.fly==='pointToPoint'?'倾斜模式可在飞向首点的过程中调整高度，起飞阶段仍受机型和安全高度限制。':'缺少可识别的飞向首点模式。'],
    ['globalRTHHeight 管什么？','返航高度是相对起飞点的返航配置值。即使与安全起飞高度数值相同，两个参数控制的阶段也不同。'],
    ['参考起飞点','文件规划的位置，按经度、纬度显示。参考点椭球高以 WGS84 椭球面为零点，离地高以当地地面为零点。'],
    ['结束与失联','finishAction 决定任务完成后的动作。失联策略只在遥控链路中断时使用。实际返航还受任务下发参数、返航策略和环境影响。'],
    ['速度与高度','过渡速度用于进入航线等过渡阶段。巡航速度和全局高度是默认值，航点可单独设置。'],
    ['文件与计算值','航线 ID 标识执行航线，模板 ID 用于关联规划模板。标注距离和时长直接来自文件，可能为 0。水平总距离按坐标计算。']
  ]
  return '<details class="fieldHelp"><summary>'+ico('CircleHelp')+'参数释义'+ico('ChevronDown')+'</summary><div>'+text.map(([k,v])=>'<p><b>'+k+'</b>'+esc(v)+'</p>').join('')+'<p>“—”表示缺失或不适用，0 表示有明确的零值。</p></div></details>'
}
function updateActionHighlight(){
  if(!playback||tab!==0)return
  const current=playback.live?.step.a,actions=route.points[selected].acts
  $('content').querySelectorAll('.actions .action').forEach((el,i)=>el.classList.toggle('current',el.dataset.slot!=null?+el.dataset.slot===playback.live?.step.slot:actions[i]===current))
}
function pointHeader(p){
  $('pointNumber').textContent=selected+1
  $('pointName').title=$('pointName').textContent=pointTitle(p,selected)
  $('pointCount').textContent='/ '+pad(route.points.length)
  $('pointHeight').textContent=shortDatum(p.mode)+' · '+(p.h==null?'未提供高度':fmt(p.h)+' m')
  $('content').onscroll=()=>$('pointBar').classList.toggle('scrolled',$('content').scrollTop>74)
  $('content').onscroll()
  $('prev').disabled=selected===0
  $('next').disabled=selected===route.points.length-1
}
function details(){
  const p=route.points[selected]
  const metric=(key,v,ic)=>'<div><label>'+ico(ic)+key+'</label><strong>'+v+'</strong></div>'
  const angle=p.yaw!=null && (!p.heading||p.heading==='smoothTransition')?unit(p.yaw,'°'):esc(label(p.heading))
  pointHeader(p)
  $('content').innerHTML='<div class="inner">'+
    (!p.name&&shotText(p)?'<div class="shotHint">'+ico('Camera')+esc(shotText(p))+'</div>':'')+
    (p.risk?'<p class="warn">文件已标记此点为危险点</p>':'')+
    '<div class="metrics">'+originalPoint(p)+metric('飞行速度',unit(p.speed,' m/s'),'Gauge')+metric('机头朝向',angle,'Navigation')+metric('云台俯仰',unit(p.pitch,'°'),'ScanLine')+'</div>'+
    '<div id="terrainRows"></div><div class="group actions">'+heading('航点动作 <small>'+p.acts.length+'</small>')+actionRows(p.acts)+'</div>'+
    proofBox('pointMath','原始字段与换算')+fieldHelp(p)+
    '<div class="group">'+heading('点位信息 <button id="groundView" title="从正上方核对航点坐标" aria-label="2D 核对落点">'+ico('LocateFixed')+'2D 核对落点</button>')+rows([
      ...(p.name?[['航点原名',esc(p.name)]]:[]),['名称来源',esc(p.nameSource||(roleAt(selected)?'按复飞规则推断':'自动编号'))],...(p.media?[['扩展文件名',esc(p.media)]]:[]),['经度 (WGS84)',p.lon.toFixed(7)+'°'],['纬度 (WGS84)',p.lat.toFixed(7)+'°'],['高度基准',esc(modeLabel(p.mode))],
      ['距上一航点',selected?unit(+p.segment.toFixed(1)):'—'],['累计距离',unit(+p.dist.toFixed(1))],
      ...(p.ellipsoid!=null?[['椭球高字段原值',unit(p.ellipsoid)+(p.mode==='WGS84'&&p.h!=null&&Math.abs(p.h-p.ellipsoid)>.01?'（采用上方原航线高度）':'')]]:[])
    ])+'<div id="mapCoordinates"></div></div>'+
    '<div class="group">'+heading('飞行设置')+rows([['文件索引',fmt(p.index)],['机头朝向模式',esc(label(p.heading))],...(p.path&&p.heading==='smoothTransition'?[['机头转向设置',esc(label(p.path))]]:[]),['转弯方式',esc(turnLabel(p))],...([curvedStop,curvedPass].includes(p.turn)?[['航段轨迹',isOn(p.straight)?'尽量贴合直线':isOff(p.straight)?'全段曲线':'未指定']]:[]),...(needsCut(p)?[['转弯截距',p.damping==null?'未提供':unit(p.damping)+(p.damping<=0?'（无效）':'')]]:[])])+'</div></div>'
  updateTerrainRows()
  const action=$('content').querySelector('.actions')
  if(!p.acts.length)action.remove()
  else updateActionHighlight()
  $('groundView').onclick=()=>{if(space)setSpace(false);checkingGround=true;locatePoint(selected)}
}
function stepPoint(delta){
  const content=$('content'),top=tab===0?content.scrollTop:0
  const bottom=top>0&&content.scrollHeight-content.clientHeight-top<2
  choose(homeFocus&&delta>0?0:selected+delta)
  if(tab===0&&top>0)content.scrollTop=bottom?content.scrollHeight:top
}
$('prev').onclick=()=>stepPoint(-1)
$('next').onclick=()=>stepPoint(1)
function settings(){
  const r=route
  const coord=r.home?r.home.lon.toFixed(7)+'°, '+r.home.lat.toFixed(7)+'°':'—'
  $('content').innerHTML='<div class="inner">'+aircraftPanel(r)+rulesPanel(r)+heading(r.demo?'示例航线参数':'原航线高度参数')+originalTask()+reflyNote()+'<div id="taskHeights"></div>'+proofBox('taskMath','原始字段与换算')+fieldHelp()+extensionInfo()+heading('起飞与返航')+'<div id="departureInfo"></div>'+rows([
    [homeTitle(),coord],
    ['飞向首航点',esc(label(r.fly))],['过渡速度',unit(r.transit,' m/s')],['结束动作',esc(label(r.finish))],['失联策略',esc(label(r.lost))],
    ...[['航线自动绕行',r.reroute],['过渡段自动绕行',r.approachReroute]].filter(([,v])=>v).map(([k,v])=>[k,isOn(v)?'开启':isOff(v)?'关闭':'未知'])
  ])+'<div class="group">'+heading('航线信息')+rows([['数据来源',r.kind],['航线 ID',esc(r.id||'—')],['模板 ID',esc(r.tplID||'—')],['高度基准',esc(modeLabel(r.mode))],['巡航速度',unit(r.speed,' m/s')],['文件标注距离',unit(r.reported)],['文件标注时长',unit(r.duration,' s')],['水平总距离',unit(r.distance)]])+'</div>'+
    (r.initial.length?'<div class="group">'+heading('航线初始动作')+actionRows(r.initial)+'</div>':'')+'<p class="muted">参考起飞点 H 是规划位置，实际起飞位置可能不同。“水平总距离”为按坐标计算的结果。</p></div>'
  updateDeparture(departure())
}
function showTab(i){
  if(i===0&&homeFocus)return choose(selected,true,true)
  if(outlineRoof&&i!==0){outlineRoof=false;if(space)queueOrbit()}
  tab=i
  $('pointBar').hidden=i!==0
  document.querySelectorAll('nav button').forEach((b,j)=>b.classList.toggle('on',i===j))
  $('content').scrollTop=0
  ;[details,list,settings][i]()
}
function choose(i,open=false,locate=false){
  if(i<0||i>=route.points.length)return
  if(playback){
    if(i>=playback.min&&i<=playback.max)jumpWaypoint(i)
    else closePlayer()
  }
  homeFocus=false
  selected=i
  if(locate)centered=true
  if(open||tab===2)showTab(0)
  else if(tab===1)highlightRow()
  else {details();$('content').scrollTop=0}
  if(centered)centerPoint(locate)
  else keepVisible()
  drawMap()
  chart()
}
document.querySelectorAll('nav button').forEach(b=>b.onclick=()=>showTab(+b.dataset.tab))
