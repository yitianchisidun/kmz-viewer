// Keep the native window and the map-only layout in sync. F still fits the route.
function fullMap(enable){
  document.body.classList.toggle('wide',enable)
  if(!enable&&playback?.sideDirty)refreshFlightSide()
  const b=$('fullScreen')
  b.dataset.tip=enable?'退出全屏 (Esc)':'地图全屏 (F11)'
  b.setAttribute('aria-label',enable?'退出全屏':'地图全屏')
  b.setAttribute('aria-pressed',enable)
  b.innerHTML=ico(enable?'Minimize':'Maximize')
  if(window.chrome?.webview)window.chrome.webview.postMessage('screen|'+Number(enable))
  else if(enable)document.documentElement.requestFullscreen?.().catch(()=>{})
  else if(document.fullscreenElement)document.exitFullscreen().catch(()=>{})
  b.blur()
}
$('fullScreen').onclick=()=>fullMap(!document.body.classList.contains('wide'))
document.addEventListener('fullscreenchange',()=>{
  if(!document.fullscreenElement&&document.body.classList.contains('wide'))fullMap(false)
})
const player=$('player'),bar=$('seek'),overlay=$('flightOverlay'),work=$('workspace')
let playback=null,flightProjection=null
bindFinishControls()
// Scale pixel workload independently from the animation clock. One downgrade
// per view avoids reallocating buffers each time a frame misses the deadline.
function flightRatio(w,h,cap=2){
  const native=Math.min(cap,devicePixelRatio)
  if(!playback?.running)return native
  const budget=playback.light?760000:1450000
  return Math.min(native,playback.light?1:1.35,Math.max(.72,Math.sqrt(budget/(w*h))))
}
function resetFrameBudget(v){
  v.frameStart=0;v.frameCount=0;v.light=false
}
function measureFrames(v,now){
  if(!v.frameStart){v.frameStart=now;return}
  v.frameCount++
  if(now-v.frameStart<600)return
  if(v.frameCount*1000/(now-v.frameStart)<45)v.light=true
  v.frameStart=now;v.frameCount=0
}
const timeCode=seconds=>{
  const t=Math.round(seconds*10)
  return (t>=36000?Math.floor(t/36000)+':':'')+pad(Math.floor(t/600)%60)+':'+pad(Math.floor(t/10)%60)+'.'+t%10
}
function showPlayer(){
  if(playback)return
  const plan=flightPlan()
  route.includeLaunch=true
  stats(plan)
  playback={plan,running:false,raf:0,pos:0,live:null,rate:+$('rate').value}
  const len=route.points.length
  for(const id of ['rangeA','rangeB'])$(id).max=len
  $('rangeA').value=1
  $('rangeB').value=len
  const symbols=['Gauge','MoveVertical','Navigation','ScanLine','RotateCw','Rotate3d','ZoomIn']
  $('liveData').innerHTML=['速度',shortDatum(route.mode),'机头','云台俯仰','云台偏航','云台横滚','焦距'].map((k,i)=>'<div title="'+esc(k)+'">'+ico(symbols[i])+'<label>'+esc(k)+'</label><b></b></div>').join('')
  playback.fields=Array.from($('liveData').querySelectorAll('b'))
  for(const [j,key] of ['yaw','pitch','pan','roll','focal'].entries()){
    playback.fields[j+2].parentElement.hidden=!plan.steps.some(s=>s.from[key]!=null||s.to[key]!=null)
  }
  player.hidden=overlay.hidden=$('cameraModes').hidden=false
  work.classList.add('playing')
  setRange()
  window.KMZCamera.prepareAircraft(route.aircraft.asset)
  $('toast').hidden=true
}
function closePlayer(){
  if(!playback)return
  // Closing does not need a last full-resolution playback frame. The map
  // resize observer will paint the route at its final size before display.
  playback.running=false
  cancelAnimationFrame(playback.raf)
  const restoreSide=playback.sideDirty||$('flightSummary')
  setFlightView('route',false)
  $('cameraModes').hidden=true
  $('content').querySelector('.action.current')?.classList.remove('current')
  playback=flightProjection=null
  player.hidden=overlay.hidden=true
  work.classList.remove('playing')
  if(restoreSide)refreshFlightSide()
  $('playHelp').close()
  dismissPanel($('finishDialog'))
  dismissPanel($('simDialog'))
}
function setRange(){
  const v=playback
  if(!v)return
  pausePlayer()
  configureRange(v)
  v.focusRange=!(v.min===0&&v.max===route.points.length-1)&&!$('withHome').checked
  flightProjection=null
  prepareViewTrack(v)
  seekFlight(0,null,false)
  fit()
  drawTicks()
}
function configureRange(v){
  const limit=id=>{
    const el=$(id),n=Math.min(route.points.length,Math.max(1,Math.round(el.valueAsNumber||1)))
    el.value=n
    return n-1
  }
  const a=limit('rangeA'),b=limit('rangeB'),plan=v.plan
  v.viewTrack=v.trackJob=null
  v.start=a;v.end=b;v.direction=a>b?-1:1
  v.min=Math.min(a,b);v.max=Math.max(a,b)
  const canLaunch=!!plan.steps[0].launch&&a===0&&v.direction>0
  const full=v.min===0&&v.max===route.points.length-1
  $('fromHome').hidden=!canLaunch
  $('withHome').checked=canLaunch&&(full?route.includeLaunch!==false:!!v.segmentLaunch)
  $('fromHome').title=plan.entry.homePoint?.file?'外部参考 · '+plan.entry.homePoint.file:'从参考起飞点 H 开始'
  const finish=plan.finish,button=$('finishButton')
  const eligible=v.direction>0&&b===route.points.length-1&&Object.hasOwn(finishNames,route.finish)
  Object.assign(v,scheduleRange(plan,v.min,v.max,$('withHome').checked,eligible))
  button.hidden=!eligible
  if(eligible){
    const issue=!!finish.reason&&finish.enabled
    button.classList.toggle('off',!finish.enabled)
    button.classList.toggle('issue',issue)
    button.querySelector('span').textContent=issue&&route.finish==='goHome'&&!usableHome()?'补 H':finishNames[route.finish]+(!finish.enabled?'关':issue?' !':'')
    button.title=button.dataset.tip=issue?finish.reason:'设置'+finishNames[route.finish]+'预览'
    button.setAttribute('aria-label',button.title)
  }
  $('timeScope').textContent=(full?'全线':'选段')+($('withHome').checked?'含起飞':'')+(hasFinish(v)?'+'+finishNames[route.finish]:'')
  $('total').textContent=timeCode(v.length)
  $('playNotes').innerHTML=[...plan.notes,...($('withHome').checked?['起飞段按参考路径与过渡速度估算。']:[]),eligible&&finish.enabled&&(finish.reason||finish.note)].filter(Boolean).map(n=>'<li>'+esc(n)+'</li>').join('')
  prepareSimulation()
  $('simOpen').setAttribute('aria-pressed',!!plan.sim)
  $('simOpen').querySelector('span').textContent=plan.sim?'仿真 · S 曲线':'仿真'
  $('playMode').textContent=v.direction<0?'倒放':plan.sim?'S 曲线':plan.accel?'启停估算':'模拟'
  $('playMode').toggleAttribute('data-reverse',v.direction<0)
  v.policyIndex=null
  $('playMode').toggleAttribute('data-warning',!!plan.behavior.curves)
  $('playInfo').classList.toggle('hasNotes',!!plan.notes.length)
  $('playInfo').dataset.tip='查看回放规则与限制'
  $('playMode').title=plan.fitted?'拟合 '+plan.fitted+' 处弯道，点击总时长查看核对结果':plan.behavior.curves?'全线含曲线转弯，点击总时长查看核对结果':'规划模拟'
  bar.max=v.length||1
  bar.disabled=!v.length
  v.actionKey=null
  v.lastUI=null
}
function drawTicks(){
  const v=playback
  if(!v)return
  const c=$('ticks'),w=c.clientWidth
  if(!v.length){c.width=0;return}
  if(!w)return
  c.width=w*2;c.height=24
  const g=c.getContext('2d')
  if($('withHome').checked){
    g.fillStyle='#0caa88'
    g.fillRect(0,10,(v.plan.steps[v.plan.at[0]].start-v.left)/v.length*c.width,6)
  }
  if(hasFinish(v)){
    const x=(v.plan.steps[v.plan.done.at(-1)+1].start-v.left)/v.length*c.width
    g.fillStyle='#9155e3'
    g.fillRect(x,10,c.width-x,6)
  }
  g.fillStyle='#8099bf'
  const stride=Math.max(1,Math.ceil((v.max-v.min)/Math.max(1,w/4)))
  for(let i=v.min;i<=v.max;i+=stride){
    const d=(v.plan.steps[v.plan.at[i]].start-v.left)/v.length
    const x=(v.direction===1?d:1-d)*c.width
    g.fillRect(Math.round(x),10,2,9)
  }
}
new ResizeObserver(drawTicks).observe($('seekBox'))
function playButton(){
  const v=playback,b=$('playToggle')
  b.disabled=!v.length
  b.innerHTML=ico(v.running?'Pause':v.pos>=v.length?'RotateCcw':'Play')
  b.setAttribute('aria-label',v.running?'暂停':v.pos>=v.length?'重播':'播放')
  b.setAttribute('aria-pressed',v.running)
}
// Settings use a native popover so toggling one does not re-style every
// waypoint and map element as inert. Older WebView2 keeps the modal fallback.
function panelOpen(el){return el.open||!!el.popover&&el.matches(':popover-open')}
function dismissPanel(el){
  if(el.popover){if(panelOpen(el))el.hidePopover()}
  else el.close()
}
// Mouse users see the settings on press, even before the button is released.
// Touch keeps normal click semantics so scrolling does not open a panel.
function bindSettingsButton(button,dialog,open){
  if(dialog.showPopover)dialog.popover='auto'
  button.setAttribute('aria-haspopup','dialog')
  button.setAttribute('aria-controls',dialog.id)
  button.addEventListener('pointerdown',e=>{
    if(e.pointerType!=='mouse'||e.button!==0||!e.isPrimary||panelOpen(dialog))return
    e.preventDefault()
    button.focus({preventScroll:true})
    open()
  })
  button.onclick=()=>{if(!panelOpen(dialog))open()}
}
function showPanel(dialog){
  const v=playback
  hideTip()
  if(dialog.popover)dialog.showPopover()
  else dialog.showModal()
  const closed=dialog.popover?'toggle':'close'
  if(!v?.running)return
  cancelAnimationFrame(v.raf)
  v.panel=dialog
  function resume(){
    if(panelOpen(dialog))return
    dialog.removeEventListener(closed,resume)
    if(playback!==v||v.panel!==dialog)return
    v.panel=null
    if(!v.running)return
    if(document.hidden||v.pos>=v.length){pausePlayer();return}
    v.clock=performance.now()
    v.frameStart=v.frameCount=0
    v.raf=requestAnimationFrame(v.tick)
  }
  dialog.addEventListener(closed,resume)
}
function pausePlayer(){
  if(!playback)return
  const running=playback.running
  playback.running=false
  cancelAnimationFrame(playback.raf)
  if(running){
    if(playback.live&&playback.lastUI!==playback.pos)updateTelemetry(playback,playback.live.time,null)
    if($('flightSummary'))refreshFlightSide()
    if(cameraMode!=='route')queueOrbit()
    else drawAircraft()
  }
  playButton()
}
function togglePlayer(){
  if(!playback)showPlayer()
  const v=playback
  if(v.running){pausePlayer();return}
  if(!v.length){notify('此区间没有飞行或等待时长，可点选动作逐条查看');return}
  if(v.pos>=v.length)seekFlight(0)
  v.running=true
  resetFrameBudget(v)
  v.clock=performance.now()
  playButton()
  function tick(now){
    if(v!==playback||!v.running||v.panel)return
    if(v.trackJob&&(cameraMode==='chase'||cameraMode==='fpv')){
      v.clock=now
      v.raf=requestAnimationFrame(tick)
      return
    }
    measureFrames(v,now)
    let next=v.pos+Math.max(0,now-v.clock)*v.rate/1000
    v.clock=now
    // Sample a crossed stop once at normal speed. Carry the fractional
    // frame over to the next tick so no dwell accumulates on the clock.
    if(v.direction>0&&v.rate<=1&&next<v.length){
      const s=stepAtTime(v.plan.steps,v.left+next,v.first,v.last)
      const boundary=s.start-v.left
      if(s.flight&&s.stop&&boundary>v.pos+1e-8&&next-boundary<.05){
        v.clock-=(next-boundary)*1000/v.rate
        next=boundary
      }
    }
    seekFlight(next)
    if(v.pos>=v.length)pausePlayer()
    else v.raf=requestAnimationFrame(tick)
  }
  v.tick=tick
  v.raf=requestAnimationFrame(tick)
}
function seekFlight(pos,override=null,paint=true){
  const v=playback
  const previous=v.live
  v.pos=Math.max(0,Math.min(v.length,pos))
  const t=v.pos>=v.length?(v.direction>0?v.right:v.left):v.direction>0?v.left+v.pos:v.right-v.pos
  v.live=scheduleFrame(v.plan,t,v.first,v.last,override)
  const {i,step,speed}=v.live
  const ix=Math.max(0,i)
  const changed=selected!==ix||homeFocus
  if(changed){
    selected=ix;homeFocus=false
    if(document.body.classList.contains('wide')||$('sidebar').hidden)v.sideDirty=true
    else refreshFlightSide()
  }
  // Render flight motion every RAF. Only telemetry text needs a slower cadence.
  if(!v.running||previous?.step!==step||pos>=v.length||step.stop&&(!speed||!previous?.speed)||Math.abs(v.pos-(v.lastUI??-1))>=.06*v.rate){
    v.lastUI=v.pos
    updateTelemetry(v,t,override)
  }
  if(!paint)return
  if(changed&&cameraMode==='route')drawMap()
  else drawAircraft()
}
function refreshFlightSide(){
  if(playback)playback.sideDirty=false
  if(tab===0&&playback?.running)return flightSummary()
  if(tab===0){details();$('content').scrollTop=0}
  if(tab===1)highlightRow()
}
// Keep the live sidebar small. Restore nested source fields on pause.
function flightSummary(){
  const p=route.points[selected]
  pointHeader(p)
  if(!$('flightSummary')){
    $('content').innerHTML='<div id="flightSummary" class="inner"><div class="metrics">'+
      ['原高度','航段速度','机头'].map(k=>'<div><label>'+k+'</label><strong></strong></div>').join('')+
      '</div><p class="warn" id="flightRisk">文件已标记此点为危险点</p><div id="flightSettings"></div>'+
      '<div class="group actions"><h3>航点动作</h3><div id="flightList"></div></div>'+
      '<button id="inspectFlight">'+ico('Pause')+'暂停查看详情</button></div>'
    $('inspectFlight').onclick=pausePlayer
    $('flightList').onclick=e=>{
      const btn=e.target.closest('[data-slot]')
      if(!btn)return
      const step=playback.plan.steps[+btn.dataset.slot]
      pausePlayer()
      seekFlight(playback.direction>0?step.start-playback.left:playback.right-step.start,step.duration?null:step)
    }
  }
  const values=[unit(p.h),unit(p.speed,' m/s'),esc(p.heading==='smoothTransition'&&p.yaw!=null?fmt(p.yaw)+'°':label(p.heading))]
  $('flightSummary').querySelectorAll('strong').forEach((el,i)=>el.innerHTML=values[i])
  $('flightRisk').hidden=!p.risk
  $('flightSettings').innerHTML=rows([['高度基准',esc(shortDatum(p.mode))],['转弯方式',esc(turnLabel(p))],['机头朝向模式',esc(label(p.heading))]])
  const events=playback.plan.events[selected].filter(e=>!e.flight||selected<playback.max)
  $('flightList').innerHTML=events.map(e=>'<button class="action" data-slot="'+e.slot+'">'+ico(actionIcons.get(e.a.type)||'Zap')+
    '<b>'+esc(label(e.a.type))+'</b><span>'+esc(actionDesc(e.a))+'</span></button>').join('')||'<p class="muted">无回放动作</p>'
  $('content').scrollTop=0
}
// A→B takes the departure speed and heading mode from A, but the turn
// policy at B. On reverse playback follow the displayed arrow.
function updateTurnPolicy(v,leg){
  const {step,i}=v.live,el=$('turnPolicy')
  const index=step.ending?-1:step.launch||step.flight?leg.target:i
  if(index===v.policyIndex)return
  v.policyIndex=index
  if(tipTarget===el)hideTip()
  el.hidden=index<0
  if(index<0)return
  const p=route.points[index],info=v.plan.behavior,fit=info.bends.has(index)
  const stop=mustStop(p),pass=passes(p),invalid=info.invalidCuts.has(index)
  const hold=info.holds.has(index),endpoint=index===0||index===route.points.length-1
  let text=stop?(p.turn===curvedStop?'曲线停':'到点停'):pass?(p.turn==='coordinateTurn'?'协调转弯':'过点不停'):'策略未知'
  let style=stop?'stop':pass?'pass':''
  const note=['航点 '+pad(index+1),stop||pass?turnLabel(p):'文件未指定有效转弯方式']
  if(pass&&hold){text='动作停留';style='warn';note.push('限时到点动作与不停点冲突，按动作停留')}
  else if(endpoint&&pass&&v.plan.sim){text=index===0?'起点起步':'终点停';style='stop';note.push('全线起止速度按零估算')}
  if(invalid){note.push('截距无效，此处不拟合弯道');if(!endpoint)style='warn'}
  if(!endpoint&&(pass||p.turn===curvedStop))note.push(fit?'弯道拟合':'直线示意')
  if(hold&&stop)note.push('到点动作单独计时')
  el.dataset.style=style
  el.dataset.tip=note.join(' · ')
  el.setAttribute('aria-label',el.dataset.tip)
  el.innerHTML=ico(style==='warn'?'TriangleAlert':style==='pass'?'Route':style==='stop'?'Square':'CircleHelp')+text
}
function updateTelemetry(v,t,override){
  const {i,u,state,step,h,speed,triggers}=v.live
  const leg=guideLeg(v)
  updateTurnPolicy(v,leg)
  const phase=step.ending?step.phase:step.launch?'H → 航点 01':'航点 '+pad(leg.start+1)+(step.flight&&leg.target!==leg.start?' → '+pad(leg.target+1):'')
  const which=phase+(state.recording?' · 录像中':'')
  if($('playPhase').textContent!==which)$('playPhase').textContent=which
  const elapsed=timeCode(v.pos)
  if($('elapsed').textContent!==elapsed)$('elapsed').textContent=elapsed
  bar.value=v.pos
  bar.style.setProperty('--fraction',100*v.pos/(v.length||1)+'%')
  const values=[speed,h,state.yaw,state.pitch,state.pan,state.roll,state.focal]
  const units=[' m/s',' m','°','°','°','°',' mm']
  v.fields.forEach((field,j)=>{
    const text=values[j]==null?'—':(j===0&&speed&&step.estimated?'≈ ':'')+fmt(values[j],2)+units[j]
    if(field.textContent!==text)field.textContent=text
  })
  const events=step.ending&&t>v.plan.steps[v.plan.done.at(-1)+1].start+.45?[]:(v.plan.events[i]||[]).filter(e=>!e.flight||i<v.max)
  const current=step.a?events.indexOf(step):-1
  const lastEvent=override?current:events.findLastIndex(ev=>ev.start<=t)
  const shooting=step.capture&&step.duration>0&&u<1
  const flash=shooting||triggers.some(g=>g.flash)||events.some((ev,n)=>ev.capture&&!ev.duration&&n<=lastEvent&&t-ev.start<(photoSeconds(route)||.45))
  const stopped=step.stop&&!speed
  const key=flash+'/'+lastEvent+'/'+step.slot+'/'+current+'/'+triggers.map(g=>g.count).join('/')+'/'+stopped+'/'+(v.pos>=v.length)
  if(key!==v.actionKey){
    v.actionKey=key
    let status='到达航点'
    if(step.launch)status=step.target.z>step.origin.z?step.span?'斜飞':'起飞爬升':step.target.z<step.origin.z?'下降至首点':'平飞至首点'
    else if(step.unresolved)status='触发未模拟'
    else if(step.a)status=(step.a.initial?'初始动作 · ':'')+label(step.a.type)
    else if(step.flight){
      const heading=route.points[i].heading
      status=step.keepYaw?'机头保持 '+fmt(step.from.yaw,1)+'°':heading==='smoothTransition'?'机头平滑过渡':label(heading)||'飞行中'
    }else if(stopped)status='到点停'
    $('nowAction').textContent=step.align?'离点转向':step.ending?(v.pos>=v.length?'预览结束':'结束动作 · 估算'):(v.pos>=v.length?'终点 · ':'')+(status==='—'?'飞行中':status)
    $('nowAction').title=step.a?actionDesc(step.a):step.keepYaw?'到点偏航已对准下一航点目标角，保持当前机头方向。':''
    $('shutter').hidden=!flash
    const container=$('playActions')
    container.innerHTML=events.map((e,n)=>{
      const a=e.a,title=esc([a.initial?'初始动作':'',label(a.type),actionDesc(a)].filter(Boolean).join(' · '))
      return '<button data-event="'+n+'" class="'+(n===current?'active':n<=lastEvent?'passed':'')+'" aria-label="'+title+'" data-tip="'+title+'">'+ico(actionIcons.get(a.type)||'Zap')+'</button>'
    }).join('')+triggers.map(g=>'<span title="'+esc(label(g.a.type)+' · '+triggerText(g.a))+'">'+ico(actionIcons.get(g.a.type)||'Zap')+' × '+g.count+'</span>').join('')
    if(tipTarget&&!tipTarget.isConnected)hideTip()
    updateActionHighlight()
    const active=container.querySelector('.active')||container.querySelector('button.passed:last-of-type')
    // Fixed 28px action icons with 4px gaps. Avoid a forced layout per action.
    container.scrollLeft=active?Math.max(0,(Number(active.dataset.event)-2)*32):0
  }
  const hovering=step.duration&&step.a?.type==='hover'
  $('nowAction').toggleAttribute('data-hold',!!(hovering||shooting))
  if(shooting)$('nowAction').textContent=label(step.a.type)+' '+fmt((1-u)*step.duration,1)+' s'
  if(hovering)$('nowAction').textContent=u===1?'悬停结束':'悬停 '+fmt(Math.max(0,(1-u)*step.duration),1)+' s'
  $('playPrev').disabled=!v.pos&&(step.launch||i===v.start)
  $('playNext').disabled=v.pos>=v.length&&(step.ending||i===v.end)
  if(!v.running)playButton()
}
function jumpWaypoint(i){
  const v=playback
  if(!v)return
  pausePlayer()
  i=Math.max(v.min,Math.min(v.max,i))
  const arrival=v.plan.steps[v.plan.at[i]],t=arrival.start
  const atTime=stepAtTime(v.plan.steps,t,v.first,v.last)
  // Consecutive coincident points or an immediate RTH can share one time.
  const pin=atTime.i!==i||atTime.ending
  seekFlight(v.direction===1?t-v.left:v.right-t,pin?arrival:null)
}
$('openPlay').onclick=()=>{$('openPlay').blur();showPlayer()}
$('closePlay').onclick=closePlayer
$('playToggle').onclick=()=>{$('playToggle').blur();togglePlayer()}
$('rate').onchange=()=>{playback.rate=+$('rate').value;$('rate').blur()}
function skipFlight(dir){
  const v=playback
  pausePlayer()
  const d=dir*v.direction
  if(v.live.step.ending&&dir<0){jumpWaypoint(v.max);return}
  // A zero-duration stop and its outgoing leg share a timestamp. Only
  // return to the leg origin when travel has actually started.
  const {i:origin,step,time}=v.live
  const between=step.flight&&time>step.start+1e-9
  const i=origin+(d<0&&between?0:d)
  if(i<v.min||i>v.max)seekFlight(dir<0?0:v.length)
  else jumpWaypoint(i)
}
$('playPrev').onclick=()=>skipFlight(-1)
$('playNext').onclick=()=>skipFlight(1)
$('rangeA').onchange=$('rangeB').onchange=()=>{playback.segmentLaunch=false;setRange()}
$('withHome').onchange=()=>{
  if(playback.end===route.points.length-1){
    route.includeLaunch=$('withHome').checked
    stats(playback.plan)
  }else playback.segmentLaunch=$('withHome').checked
  setRange()
}
for(const id of ['rangeA','rangeB'])$(id).onkeydown=e=>{if(e.key==='Enter')$(id).blur()}
$('rangeAll').onclick=()=>{$('rangeA').value=1;$('rangeB').value=route.points.length;route.includeLaunch=true;stats(playback.plan);setRange()}
$('playActions').onclick=e=>{
  const b=e.target.closest('[data-event]'),v=playback
  if(!b)return
  pausePlayer()
  const ev=v.plan.events[v.live.i][+b.dataset.event]
  const t=ev.start
  seekFlight(v.direction===1?t-v.left:v.right-t,ev.duration?null:ev)
}
$('playInfo').onclick=()=>showPanel($('playHelp'))
function fillSimulation(values){
  for(const [key,value] of Object.entries(values))$('simulation').elements.namedItem(key).value=value
}
let simulationEdited=false
$('simulation').oninput=()=>{simulationEdited=true}
function prepareSimulation(){
  if(!route||panelOpen($('simDialog')))return
  simulationEdited=false
  const limits=aircraftLimits(route)
  $('simLimits').textContent=aircraftLabel(route.aircraft)+' · 仿真参考上限 · '+limitsText(route)
  $('simulation').elements.yaw.max=limits?.yaw??360
  $('simulation').elements.gimbal.max=limits?.pitch??360
  $('simOff').hidden=!route.sim
  fillSimulation(route.sim||{...simDefaults,accel:route.previewAccel||simDefaults.accel})
}
// The settings and model limits are already in the layout when the player
// is opened. Discard cancelled edits ahead of the next interaction.
bindSettingsButton($('simOpen'),$('simDialog'),()=>{
  // Rapid Escape and reopen can coalesce the browser's two toggle events.
  if(simulationEdited)prepareSimulation()
  showPanel($('simDialog'))
})
$('simDialog').addEventListener($('simDialog').popover?'toggle':'close',()=>{
  if(simulationEdited)prepareSimulation()
})
$('simClose').onclick=()=>dismissPanel($('simDialog'))
$('simReset').onclick=()=>{simulationEdited=true;fillSimulation(simDefaults)}
$('simOff').onclick=()=>{route.sim=null;dismissPanel($('simDialog'));rebuildSchedule()}
$('simulation').onsubmit=e=>{
  e.preventDefault()
  const next=Object.fromEntries([...new FormData(e.currentTarget)].map(([key,value])=>[key,Number(value)]))
  dismissPanel($('simDialog'))
  if(route.sim&&Object.keys(simDefaults).every(k=>next[k]===route.sim[k]))return
  route.sim=next
  rebuildSchedule()
}
function applyAccel(value){
  $('timing').close()
  if((route.previewAccel??null)===value)return
  route.previewAccel=value
  rebuildSchedule()
}
function rebuildSchedule(finishChanged=false){
  const v=playback
  if(!v){stats();return}
  const {step,fraction,override}=v.live
  const oldHome=v.plan.entry.homePoint,hadFinish=hasFinish(v)
  v.plan=flightPlan()
  const homeChanged=oldHome!==v.plan.entry.homePoint
  if(homeChanged)route.includeLaunch=true
  stats(v.plan)
  configureRange(v)
  const extentChanged=homeChanged||finishChanged&&hadFinish!==hasFinish(v)
  if(extentChanged){
    v.focusRange=!(v.min===0&&v.max===route.points.length-1)&&!$('withHome').checked
    flightProjection=null
  }
  // Match by command identity: added yaw transitions can shift the slots.
  const revised=step.ending?v.plan.steps.find(s=>s.phase===step.phase):
    step.launch?v.plan.steps.slice(0,v.plan.at[0]).find(s=>s.origin.home===step.origin.home&&s.target.home===step.target.home):
    step.a?v.plan.events[step.i].find(s=>s.a===step.a||s.a.initial&&step.a.initial&&s.a.params===step.a.params):
    step.arrival?v.plan.steps[v.plan.at[step.i]]:
    v.plan.steps.find(s=>s.i===step.i&&(step.align?s.align:s.flight))
  const t=homeChanged&&(v.pos===0||step.launch)?v.left:
    revised?revised.start+revised.duration*fraction:
    step.align?v.plan.steps[v.plan.at[step.i]].start:v.right
  // Seek once at the corresponding command without resetting the map camera.
  seekFlight(v.direction===1?t-v.left:v.right-t,override&&revised?revised:null,false)
  if($('flightSummary')){flightSummary();updateActionHighlight()}
  if(v.running&&v.pos>=v.length)pausePlayer()
  prepareViewTrack(v)
  if(extentChanged)fit()
  else if(cameraMode==='route')drawMap()
  else if(!v.trackJob||v.live.override)drawAircraft()
  drawTicks()
}
$('accelForm').onsubmit=e=>{e.preventDefault();applyAccel($('accel').valueAsNumber||null)}
$('resetAccel').onclick=()=>applyAccel(null)
$('rangeTime').onclick=()=>{
  const v=playback
  showTiming(timingBreakdown(v.plan,v),v.start,v.end)
}
bar.oninput=()=>{if(playback){playback.clock=performance.now();seekFlight(bar.valueAsNumber)}}
bar.onpointerdown=()=>{playback.resume=playback.running;pausePlayer()}
function releaseSeek(){
  if(playback?.resume){
    playback.resume=false
    if(playback.pos<playback.length)togglePlayer()
  }
}
window.addEventListener('pointerup',releaseSeek)
window.addEventListener('pointercancel',releaseSeek)
document.addEventListener('visibilitychange',()=>{if(document.hidden)pausePlayer()})
function playerKeys(e){
  if($('playHelp').open||$('timing').open||panelOpen($('finishDialog'))||panelOpen($('simDialog')))return true
  if(e.key==='F11'||e.key==='Escape'&&document.body.classList.contains('wide')){
    e.preventDefault()
    if(!e.repeat)$('fullScreen').click()
    return true
  }
  if(e.target.matches?.('input:not([type=range]),select')||e.ctrlKey||e.altKey)return false
  if(e.code==='Space'&&!e.target.closest?.('button')){
    e.preventDefault()
    if(!e.repeat)togglePlayer()
    return true
  }
  if(!playback)return false
  if(e.key==='ArrowLeft'||e.key==='ArrowRight'){
    e.preventDefault()
    pausePlayer()
    seekFlight(playback.pos+(e.key==='ArrowLeft'?-1:1)*(e.shiftKey?5:1))
    return true
  }
  if(e.key==='Escape'){closePlayer();return true}
  return false
}
// The overlay reuses the current camera projection without rebuilding terrain per frame.
function drawAircraft(){
  const v=playback
  if(!v?.live)return
  if(cameraMode!=='route')return cockpitFrame()
  if(!flightProjection)return
  const w=view.clientWidth,h=view.clientHeight,ratio=flightRatio(w,h,devicePixelRatio)
  if(overlay.width!==Math.round(w*ratio)||overlay.height!==Math.round(h*ratio)){
    overlay.width=Math.round(w*ratio);overlay.height=Math.round(h*ratio)
  }
  const g=overlay.getContext('2d')
  g.setTransform(ratio,0,0,ratio,0,0)
  g.clearRect(0,0,w,h)
  const point=flightProjection(v.live)
  if(!point||point.clipped)return
  const state=v.live.override||!v.length||v.live.state.yaw==null?v.live.state:motionPose(v,0)
  g.save()
  g.translate(point.x,point.y)
  const tiltCos=space?camera().ct:1
  const angle=yaw=>{
    const a=(yaw+(space?azimuth:0))*rad
    return Math.atan2(Math.sin(a),Math.cos(a)*tiltCos)
  }
  if(state.pan!=null||state.yaw!=null&&state.pitch!=null){
    const yaw=state.pan==null?state.yaw:state.panBase==='aircraft'?(state.yaw??0)+state.pan:state.pan
    const az=(yaw+(space?azimuth:0))*rad,pitch=(state.pitch??0)*rad
    const forward=Math.cos(pitch)
    const x=forward*Math.sin(az),y=-forward*Math.cos(az)*tiltCos-Math.sin(pitch)*(space?camera().st:0)
    g.save()
    g.rotate(Math.atan2(y,x))
    const length=Math.hypot(x,y)*62
    g.beginPath();g.moveTo(0,0);g.lineTo(length,-length*.25);g.lineTo(length,length*.25);g.closePath()
    g.fillStyle='#ffad1980';g.fill()
    g.beginPath();g.moveTo(0,0);g.lineTo(length,0)
    g.strokeStyle='#ff9900';g.lineWidth=2;g.stroke()
    g.restore()
  }
  g.lineWidth=2;g.strokeStyle='white';g.fillStyle='#007c70'
  g.shadowColor='#002a47aa';g.shadowBlur=7
  if(state.yaw!=null)g.rotate(angle(state.yaw))
  g.beginPath()
  g.arc(0,0,14,0,Math.PI*2);g.fill();g.stroke()
  g.shadowBlur=0
  if(state.yaw!=null){
    g.beginPath();g.moveTo(0,-24);g.lineTo(6,-14);g.lineTo(-6,-14);g.closePath();g.fill();g.stroke()
  }
  g.fillStyle='white'
  for(const x of [-6,6])for(const y of [-6,6]){
    g.beginPath();g.moveTo(0,0);g.lineTo(x,y);g.stroke()
    g.beginPath();g.arc(x,y,2.8,0,Math.PI*2);g.fill()
  }
  g.beginPath();g.roundRect(-3,-5,6,10,3);g.fill()
  g.restore()
}
