// A separate simulation clock, pose and gallery. The mission schedule stays paused.
const modelLab=$('modelLab')
const {closeModelLab,refreshModelLab}=(()=>{
  const dialog=modelLab,stage=$('labStage'),orbit=$('labOrbit'),monitor=$('labMonitor'),scene=$('labScene')
  const gallery=$('labGallery'),movie=$('labMovie'),photos=[]
  const data=[...$('labTelemetry').querySelectorAll('b')]
  // DJI Dock 2 / Dock 3 specifications, normal flight mode. Values here are
  // manual control limits, independent of the narrower WPML action limits.
  const specs=dockModels
  const basePose={yaw:0,bodyPitch:0,bodyRoll:0,pitch:-8,focal:24}
  const controls={yaw:'labYaw',bodyPitch:'labBodyPitch',bodyRoll:'labBodyRoll',pitch:'labPitch',focal:'labFocal'}
  const clamp=(n,a,b)=>Math.min(b,Math.max(a,n))
  const setText=(el,value)=>{if(el.textContent!==value)el.textContent=value}
  const press=(el,on)=>el.setAttribute('aria-pressed',String(on))
  const button=(icon,text)=>ico(icon)+text
  let model,spec,pose,target,viewOptions,closeup,drag,motors,spin
  let sceneView,frame=0,last=0,run=null,stages=[],seconds=0,exposure=null,rec=null,page=0
  let flashUntil=0,notice='',noticeUntil=0
  function refreshModelLab(){
    if(dialog.open&&!frame)frame=requestAnimationFrame(tick)
  }
  function status(text,duration=1700){
    notice=text;noticeUntil=performance.now()+duration
    refreshModelLab()
  }
  function selectModel(name){
    model=name;spec=specs[model]
    for(const b of $('labModel').children)press(b,b.dataset.model===model)
    $('labPitch').max=spec.pitch
    $('labUp').dataset.pitch=spec.pitch
    $('labUp').title='上仰至 +'+spec.pitch+'°'
    $('labFocal').max=spec.lenses.at(-1)[0]
    $('labLenses').innerHTML=spec.lenses.map(([f])=>'<button data-focal="'+f+'">'+f+' mm</button>').join('')
    reset()
  }
  function look(detail){
    closeup=detail
    viewOptions={...cameraDefaults[detail?'detail':'model']}
    if(!detail)viewOptions.distance=1.03
    press($('labWhole'),!detail);press($('labCloseup'),detail)
    refreshModelLab()
  }
  function spinOn(on){
    motors=on;press($('labMotor'),on);refreshModelLab()
  }
  function reset(){
    run=null;exposure=null;spin=0;last=0;noticeUntil=flashUntil=0
    pose={...basePose};target={...basePose}
    spinOn(false);look(false)
    const tele=spec.lenses.at(-1)[0]
    stages=[
      ['机身转向',2.1,{yaw:38,bodyRoll:14,bodyPitch:-10}],
      ['云台增稳',2.3,{yaw:0,bodyRoll:-16,bodyPitch:12}],
      ['长焦拍照',2.6,{...basePose,focal:tele},true],
      ['垂直俯拍',2.7,{...basePose,pitch:-90},true],
      ['回正',1.8,{...basePose}]
    ]
    seconds=stages.reduce((n,s)=>n+s[1],0)
    $('labSequence').innerHTML=stages.map(s=>'<li>'+s[0]+'</li>').join('')
    updateDemo();syncControls()
  }
  function syncControls(){
    for(const [key,id] of Object.entries(controls)){
      const el=$(id)
      el.value=Math.round(target[key])
      setText($(id+'Value'),Math.round(target[key])+(key==='focal'?' mm':'°'))
    }
    for(const el of $('labAngles').children)press(el,+el.dataset.pitch===target.pitch)
    for(const el of $('labLenses').children)press(el,+el.dataset.focal===target.focal)
    refreshModelLab()
  }
  function adjust(change){
    if(run){run=null;exposure=null;target={...pose};updateDemo()}
    Object.assign(target,change)
    syncControls()
  }
  for(const [key,id] of Object.entries(controls)){
    $(id).oninput=e=>adjust({[key]:e.target.valueAsNumber})
  }
  $('labAngles').onclick=e=>{if(e.target.dataset.pitch)adjust({pitch:+e.target.dataset.pitch})}
  $('labLenses').onclick=e=>{if(e.target.dataset.focal)adjust({focal:+e.target.dataset.focal})}
  $('labModel').onclick=e=>{if(e.target.dataset.model&&e.target.dataset.model!==model)selectModel(e.target.dataset.model)}
  $('labLevel').onclick=()=>adjust({bodyPitch:0,bodyRoll:0})
  $('labMotor').onclick=()=>spinOn(!motors)
  $('labWhole').onclick=()=>look(false)
  $('labCloseup').onclick=()=>look(true)
  $('labReset').onclick=reset
  function updateDemo(){
    const active=run&&!run.done
    $('labDemo').innerHTML=active&&!run.paused?button('Pause','暂停演示'):button('Play',active?'继续演示':run?'再次演示':'一键演示')
    $('labStop').hidden=!active
    $('labStep').textContent=active?stages[run.index][0]:run?'演示完成':'手动控制'
    $('labShoot').disabled=!!active||!!exposure||!!rec
    $('labRecord').disabled=!!active||!!exposure
    $('labDemo').disabled=!!rec||!!exposure&&!active
    for(const b of $('labModel').children)b.disabled=!!rec
    $('labMedia').disabled=!photos.length||!!rec||!!exposure
    $('labReset').disabled=!!rec
    updateProgress()
  }
  function updateProgress(){
    let t=0
    stages.forEach((s,i)=>{
      const li=$('labSequence').children[i]
      const amount=clamp(((run?.time||0)-t)/s[1],0,1)
      li.style.setProperty('--part',amount*100+'%')
      li.classList.toggle('active',!!run&&!run.done&&i===run.index)
      t+=s[1]
    })
    setText($('labTime'),(run?run.time.toFixed(1)+' / ':'')+seconds.toFixed(1)+' s')
  }
  function advance(dt){
    const s=stages[run.index]
    run.time=Math.min(run.end,run.time+dt)
    const u=clamp(1-(run.end-run.time)/s[1],0,1)
    const blend=Math.min(1,u/.66)
    for(const key in target)pose[key]=lerpFlight(run.from[key],target[key],blend*blend*(3-2*blend))
    if(s[3]&&!run.captured&&run.end-run.time<=.68){
      run.captured=true
      exposure={left:.5}
    }
    if(run.time>=run.end){
      if(run.index===stages.length-1){
        run.done=true;run.time=seconds;spinOn(false);updateDemo();return
      }
      run.index++;run.from={...pose};run.captured=false
      const next=stages[run.index]
      run.end+=next[1];Object.assign(target,next[2]);syncControls();updateDemo()
    }
    updateProgress()
  }
  $('labDemo').onclick=()=>{
    if(!run||run.done){
      reset();spinOn(true)
      run={index:0,time:0,end:stages[0][1],from:{...pose}}
      Object.assign(target,stages[0][2]);syncControls()
    }else run.paused=!run.paused
    last=0;updateDemo();refreshModelLab()
  }
  $('labStop').onclick=()=>{
    run=null;exposure=null;target={...pose};spinOn(false);syncControls();updateDemo()
  }
  function fov(f){return lensAngle(spec.lenses,f)}
  function effectivePitch(){
    const [lo,hi]=spec.mechanical
    return pose.bodyPitch+clamp(pose.pitch-pose.bodyPitch,lo,hi)
  }
  function tick(now){
    frame=0
    if(!dialog.open||gallery.open||!stage.clientWidth||!stage.clientHeight)return
    const dt=last?clamp((now-last)/1000,0,.1):0
    last=now
    const demo=run&&!run.done,stepping=demo&&!run.paused
    let moving=false
    if(stepping)advance(dt)
    if(!demo){
      for(const [key,rate] of Object.entries({yaw:flightSpecs.get(spec.asset==='3TD'?'91':'100').yaw,bodyPitch:60,bodyRoll:60,pitch:100,focal:130})){
        const gap=target[key]-pose[key]
        pose[key]=Math.abs(gap)<=rate*dt?target[key]:pose[key]+Math.sign(gap)*rate*dt
        moving||=pose[key]!==target[key]
      }
    }
    const rotating=motors&&!run?.paused
    if(rotating)spin+=dt
    const pitch=effectivePitch()
    const state={...pose,pan:pose.yaw,roll:0,pitch}
    const cam=flightCamera.render(stage.clientWidth,stage.clientHeight,{mode:'model',state,pose:state,model:spec.asset,studioYaw:0,
      detail:closeup,spinning:motors,time:spin,ratio:Math.min(devicePixelRatio,1.35),...viewOptions})
    const source=cam.cad?(spec.asset==='3TD'?'3TD CAD':'4D 系列 CAD'):'示意机模'
    setText($('labSource'),(!route.aircraft.lab?'替代测试 · ':model!==spec.asset?'同系列外观 · ':'')+source)
    ;[pose.yaw,pose.bodyPitch,pose.bodyRoll,cam.joints[1],cam.joints[2]].forEach((angle,i)=>setText(data[i],fmt(angle,1)+'°'))
    const blocked=model==='4TD'&&pitch>=70&&pose.focal<=70
    sceneView(pose.yaw,pitch,fov(pose.focal),blocked)
    setText($('labOptics'),Math.round(pose.focal)+' mm  ·  '+fmt(pitch,1)+'°')
    if(exposure&&!run?.paused){
      exposure.left-=dt
      if(exposure.left<=0){
        addMedia(scene.toDataURL('image/jpeg',.94),caption())
        exposure=null;flashUntil=now+300
        status('已拍摄',850);updateDemo()
      }
    }
    monitor.classList.toggle('flash',now<flashUntil)
    monitor.classList.toggle('focusing',!!exposure)
    const msg=exposure?'对焦 / 曝光':now<noticeUntil?notice:blocked?'机身遮挡示意':Math.abs(pitch-pose.pitch)>.01?'云台限位':''
    $('labEvent').hidden=!msg
    setText($('labEvent'),msg)
    if(rec){
      const elapsed=clamp((now-rec.start)/1000,0,60)
      const frames=rec.frames
      if(!frames.length||elapsed-frames.at(-1).t>=1/60){
        frames.push({t:frames.length?elapsed:0,view:[pose.yaw,pitch,fov(pose.focal),blocked]})
      }
      setText($('labRecTime'),'● '+timeCode(elapsed))
      if(elapsed>=60)stopRecord()
    }
    if(stepping||moving||rotating||rec||exposure&&!run?.paused||now<noticeUntil||now<flashUntil)refreshModelLab()
    else last=0
  }

  function caption(){
    return 'Matrice '+model+' · 机头 '+fmt(pose.yaw,1)+'° · 镜头 '+fmt(effectivePitch(),1)+'° · '+Math.round(pose.focal)+' mm'
  }
  function addMedia(src,label,video=false){
    photos.unshift({src,label,video})
    if(photos.length>12)photos.pop()
    $('labMedia').querySelector('span').textContent=photos.length
  }
  $('labShoot').onclick=()=>{
    exposure={left:.5};last=0;updateDemo();refreshModelLab()
  }
  // Record view parameters, not encoded frames. The practice scene is static
  // and deterministic, so even very short clips can be replayed and scrubbed.
  function stopRecord(){
    if(!rec)return
    clearTimeout(rec.timer)
    const duration=clamp((performance.now()-rec.start)/1000,.01,60)
    if(rec.frames.length){
      addMedia({duration,frames:rec.frames},'Matrice '+model+' · 模拟录像',true)
      status('已保存到相册')
    }
    rec=null
    $('labRecord').innerHTML=button('Video','录像');press($('labRecord'),false)
    $('labRecTime').hidden=true
    updateDemo()
  }
  $('labRecord').onclick=()=>{
    if(rec){stopRecord();return}
    rec={frames:[],start:performance.now(),timer:setTimeout(stopRecord,60000)}
    $('labRecord').innerHTML=button('Square','停止');press($('labRecord'),true)
    $('labRecTime').hidden=false
    updateDemo();refreshModelLab()
  }
  const clipSeek=$('labSeek'),clipPlay=$('labPlay'),clipCtx=movie.getContext('2d')
  let clipFrame=0,clipStart=0,clipIndex=-1
  function pauseClip(){
    cancelAnimationFrame(clipFrame);clipFrame=0
    clipPlay.innerHTML=ico('Play')
    clipPlay.setAttribute('aria-label','播放录像')
  }
  function drawClip(time){
    const {frames,duration}=photos[page].src
    time=clamp(time,0,duration)
    clipSeek.value=time
    setText($('labElapsed'),timeCode(time)+' / '+timeCode(duration))
    let i=Math.max(0,clipIndex)
    while(i>0&&frames[i].t>time)i--
    while(i+1<frames.length&&frames[i+1].t<=time)i++
    if(i!==clipIndex){
      sceneView(...frames[i].view)
      clipCtx.drawImage(scene,0,0)
      clipIndex=i
    }
    if(time>=duration)pauseClip()
  }
  function replay(now){
    drawClip((now-clipStart)/1000)
    if(clipFrame)clipFrame=requestAnimationFrame(replay)
  }
  clipPlay.onclick=()=>{
    if(clipFrame){pauseClip();return}
    const offset=+clipSeek.value>=+clipSeek.max?0:+clipSeek.value
    clipStart=performance.now()-offset*1000
    clipPlay.innerHTML=ico('Pause')
    clipPlay.setAttribute('aria-label','暂停录像')
    clipFrame=requestAnimationFrame(replay)
  }
  clipSeek.oninput=()=>{pauseClip();drawClip(+clipSeek.value)}
  function showMedia(index){
    pauseClip()
    page=index
    const item=photos[index]
    $('labImage').hidden=item.video
    movie.hidden=$('labTransport').hidden=!item.video
    if(item.video){
      clipIndex=-1
      clipSeek.max=item.src.duration
      drawClip(0)
    }else $('labImage').src=item.src
    $('labPage').textContent=(index+1)+' / '+photos.length
    $('labCaption').textContent=item.label
    $('labEarlier').disabled=index===0
    $('labLater').disabled=index===photos.length-1
  }
  $('labEarlier').onclick=()=>showMedia(page-1)
  $('labLater').onclick=()=>showMedia(page+1)
  $('labMedia').onclick=()=>{showMedia(0);gallery.showModal()}
  gallery.oncancel=pauseClip
  $('labDismiss').onclick=()=>{pauseClip();gallery.close()}
  gallery.onclose=()=>{
    pauseClip()
    last=0;refreshModelLab()
  }
  function enlarge(value){
    monitor.classList.toggle('large',value)
    const b=$('labExpand')
    b.innerHTML=ico(value?'Minimize2':'Maximize2')
    b.title=value?'缩小取景':'放大取景'
    b.setAttribute('aria-label',b.title)
  }
  $('labExpand').onclick=()=>enlarge(!monitor.classList.contains('large'))
  orbit.onpointerdown=e=>{
    if(!e.isPrimary||e.button!==0)return
    orbit.setPointerCapture(e.pointerId)
    drag={x:e.clientX,y:e.clientY,id:e.pointerId,...viewOptions}
  }
  orbit.onlostpointercapture=()=>{drag=null}
  orbit.onpointermove=e=>{
    if(!drag||e.pointerId!==drag.id)return
    viewOptions.az=drag.az+(e.clientX-drag.x)*.42
    viewOptions.el=clamp(drag.el+(e.clientY-drag.y)*.36,-72,82)
    refreshModelLab()
  }
  function zoom(factor){
    viewOptions.distance=clamp(viewOptions.distance*factor,closeup ? .11 : .38,closeup ? .6 : 2.4)
    refreshModelLab()
  }
  orbit.addEventListener('wheel',e=>{
    e.preventDefault();zoom(Math.exp(clamp(e.deltaY,-200,200)*.0014))
  },{passive:false})
  $('labPlus').onclick=()=>zoom(.83)
  $('labMinus').onclick=()=>zoom(1/.83)
  $('labHome').onclick=orbit.ondblclick=()=>look(closeup)
  new ResizeObserver(refreshModelLab).observe(stage)
  document.addEventListener('visibilitychange',()=>{last=0;refreshModelLab()})
  let wasHidden
  function openModelLab(){
    if(dialog.open)return
    try{
      flightCamera??=window.KMZCamera.createFlightCamera(modelCanvas)
      sceneView??=window.KMZCamera.createPracticeScene(scene)
    }catch(e){console.warn(e);notify('机模测试需要 WebGL 2 支持');return}
    wasHidden=modelCanvas.hidden
    stage.append(modelCanvas);modelCanvas.hidden=false
    showPanel(dialog)
    selectModel(route.aircraft.lab||route.aircraft.asset)
    refreshModelLab()
  }
  function closeModelLab(){
    if(!dialog.open)return
    if(gallery.open){pauseClip();gallery.close()}
    stopRecord()
    enlarge(false)
    cancelAnimationFrame(frame);frame=0;drag=null;run=null;exposure=null
    overlay.before(modelCanvas);modelCanvas.hidden=wasHidden
    dialog.close()
    if(cameraMode!=='route')queueOrbit()
  }
  dialog.oncancel=e=>{
    e.preventDefault()
    if(monitor.classList.contains('large'))enlarge(false)
    else closeModelLab()
  }
  $('labExit').onclick=closeModelLab
  $('openLab').onclick=$('studioLab').onclick=openModelLab
  return {closeModelLab,refreshModelLab}
})()
