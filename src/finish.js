// finishAction starts after all actions of the final waypoint. The aircraft's
// recorded Home Point, obstacle planner and vertical rates are not in WPML.
const finishNames={goHome:'返航',gotoFirstWaypoint:'回首点',autoLand:'原地降落'}
function finishOptions(r){
  return r.finishOptions??{enabled:true,across:validFlightSpeed(r.speed)?r.speed:5,up:3,down:2}
}
function finishContext(opt=finishOptions(route)){
  const r=route,last=r.points.at(-1),first=r.points[0]
  const home=opt.external||(usableHome()?r.home:null)
  const ref=home?.alt!=null?home.alt-geoidHeight(home):referenceHeight()
  const origin=relative()?0:absoluteMode(r.mode)?ref:home&&ref!=null?0:null
  const level=p=>{
    if(p.h==null||p.mode!==r.mode)return null
    if(absoluteMode(r.mode))return absoluteAltitude(p)
    if(relative())return p.h
    const ground=land.heightAt(p)
    return followsGround(r.mode)&&ground!=null?ground+p.h:null
  }
  const distance=p=>p?L.latLng(last.lat,last.lon).distanceTo([p.lat,p.lon]):null
  return {lastZ:level(last),firstZ:level(first),ground:land.heightAt(last),origin,home,
    toHome:distance(home),toFirst:distance(first)}
}
function planFinish(r,ctx){
  const kind=r.finish,opt=finishOptions(r),parts=[]
  const result={kind,parts,enabled:opt.enabled,seconds:0}
  const missing=reason=>({...result,reason})
  if(!Object.hasOwn(finishNames,kind))return result
  const {lastZ,firstZ,ground,origin,home,toHome,toFirst}=ctx
  if(kind==='goHome'&&!home)return missing('缺少参考起飞点 H，可从同一机场的 KMZ 补充。')
  if(lastZ==null)return missing('缺少可比较的末点高度或地形。')
  let current={p:r.points.at(-1),z:lastZ}
  function move(p,z,span,phase,targetId){
    const dh=z-current.z,length=Math.hypot(span,dh)
    if(length<1e-5)return
    const duration=Math.max(span/opt.across,Math.abs(dh)/(dh>0?opt.up:opt.down))
    const target={p,z}
    parts.push({ending:true,phase,targetId,origin:current,target,duration,speed:length/duration,
      span,dh,estimated:true})
    result.seconds+=duration
    current=target
  }
  if(kind==='autoLand'){
    if(ground==null||ground>lastZ)return missing('末点缺少可用的地表高程，不能推算原地降落。')
    move(current.p,ground,0,'原地降落','降')
    result.note='按末点地表估算，不含屋顶识别和降落保护。'
  }else if(kind==='gotoFirstWaypoint'){
    if(firstZ==null)return missing('无法换算首点高度。')
    move(r.points[0],firstZ,toFirst,'返回首航点',1)
    result.note=parts.length?'直飞首点，抵达后退出航线，不重复执行首点动作。':'末点已与首点重合。'
  }else{
    if(origin==null)return missing('缺少 H 高程，无法换算返航高度。')
    const dock=['91','100'].includes(r.drone)
    const near=toHome<.01||dock&&toHome<=50
    if(!near&&!validReturnHeight(r.rth))return missing('缺少有效的 globalRTHHeight，无法推算返航高度。')
    if(near&&lastZ<origin-.01)return missing('末点低于参考起飞点，无法确定近距返航路径。')
    const top=near?Math.max(lastZ,origin):Math.max(lastZ,origin+r.rth)
    move(current.p,top,0,'返航爬升','升')
    move(home,top,toHome,'飞向返航点','H')
    move(home,origin,0,'返航降落','H')
    result.note=toHome<.01?'末点已在 H 正上方。':near?'按机场近距返航示意，保持当前高度移至 H 上方。':'按设定高度返航示意，高于返航高度时保持当前高度。'
    result.note+=' 水平距离 '+toHome.toFixed(1)+' m。'
    if(opt.external)result.note+=' H 来自 '+opt.external.file+'，仅用于起飞和返航预览。'
    else if(home.inferred||home.alt==null)result.note+=' H 位置或高程含推算值。'
  }
  return result
}
function flightPlan(entry=departure(finishOptions(route).external)){
  return buildSchedule(route,entry,planFinish(route,finishContext()))
}
function playbackEntry(){
  return playback&&playback.plan.steps[playback.first]?.launch?playback.plan.entry:null
}
function previewExtent(){
  const entry=playbackEntry()
  return entry?[...entry.nodes.map(n=>({p:n.home?entry.homePoint:route.points[0],z:n.z})),...endPath()]:endPath()
}
function hasFinish(v){
  return !!v?.plan.steps[v.last]?.ending
}
function endPath(v=playback){
  if(!hasFinish(v))return []
  const parts=v.plan.finish.parts
  return [parts[0].origin,...parts.map(s=>s.target)]
}
function finishPosition(step,u,project){
  const start=project(step.origin.p),end=project(step.target.p)
  return start.add(end.subtract(start).multiplyBy(u))
}
const rawPosition=p=>map.project([p.lat,p.lon],18)

// Keep a borrowed reference out of the parser, source values and CSV.
function bindFinishControls(){
  let draftHome=null
  function showFinishNote(){
    const config={...finishOptions(route),external:draftHome}
    const info=planFinish(route,finishContext(config))
    $('homeName').textContent=draftHome?draftHome.file+' · H 椭球高 '+fmt(draftHome.alt,2)+' m。请核对机场，应用后用于起飞及返航。':''
    $('clearHome').hidden=!draftHome
    $('finishNote').textContent=info.reason||info.note||''
    $('finishNote').classList.toggle('warn',!!info.reason)
    $('applyFinish').disabled=!!info.reason&&$('useFinish').checked
  }
  bindSettingsButton($('finishButton'),$('finishDialog'),()=>{
    const opt=finishOptions(route)
    $('finishTitle').textContent=label(route.finish)+' · 预览设置'
    $('finishField').textContent='finishAction = '+route.finish
    $('useFinish').checked=opt.enabled
    $('endAcross').value=opt.across
    $('endUp').value=opt.up
    $('endDown').value=opt.down
    $('endAcross').parentElement.hidden=$('endUp').parentElement.hidden=route.finish==='autoLand'
    draftHome=opt.external
    $('homeImport').hidden=route.finish!=='goHome'||!!(usableHome()&&route.home.alt!=null&&!route.home.inferred)
    showFinishNote()
    showPanel($('finishDialog'))
  })
  $('closeFinish').onclick=()=>dismissPanel($('finishDialog'))
  $('pickHome').onclick=()=>$('homeFile').click()
  $('clearHome').onclick=()=>{draftHome=null;showFinishNote()}
  $('useFinish').onchange=showFinishNote
  $('homeFile').onchange=async e=>{
    const file=e.target.files[0],source=route
    e.target.value=''
    if(!file)return
    try{
      if(file.size>100*1024*1024)throw Error('请选择 100 MB 以内的文件')
      const list=parseFlight(new Uint8Array(await file.arrayBuffer()),file.name)
      if(source!==route||!panelOpen($('finishDialog')))return
      const homes=list.map(r=>r.home).filter(h=>h&&!h.inferred&&h.alt!=null&&(h.lat||h.lon))
      if(!homes.length)throw Error('所选文件没有可用的 takeOffRefPoint 和椭球高。')
      if(homes.some(h=>h.lat!==homes[0].lat||h.lon!==homes[0].lon||h.alt!==homes[0].alt))throw Error('所选文件包含多个不同的起飞点，请选择单一机场的航线。')
      draftHome={...homes[0],file:file.name}
      $('useFinish').checked=true
      showFinishNote()
    }catch(err){
      $('finishNote').textContent=err.message
      $('finishNote').classList.add('warn')
    }
  }
  $('finishForm').onsubmit=e=>{
    e.preventDefault()
    const current=finishOptions(route)
    const next={enabled:$('useFinish').checked,external:draftHome,
      across:$('endAcross').valueAsNumber,up:$('endUp').valueAsNumber,down:$('endDown').valueAsNumber}
    dismissPanel($('finishDialog'))
    if(Object.keys(next).every(key=>next[key]===current[key]))return
    route.finishOptions=next
    rebuildSchedule(true)
  }
}
