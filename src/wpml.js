// DJI WPML common elements: turn mode is independent of heading and actions.
// https://developer.dji.com/doc/cloud-api-tutorial/cn/api-reference/dji-wpml/common-element.html
const straightStop='toPointAndStopWithDiscontinuityCurvature'
const curvedStop='toPointAndStopWithContinuityCurvature'
const curvedPass='toPointAndPassWithContinuityCurvature'
const mustStop=p=>p.turn===straightStop||p.turn===curvedStop
const passes=p=>p.turn===curvedPass||p.turn==='coordinateTurn'
const needsCut=p=>p.turn==='coordinateTurn'||p.turn===curvedPass&&isOn(p.straight)
const headingPaths=['clockwise','counterClockwise','followBadArc']
function turnLabel(p){
  if(p.turn===curvedPass&&isOn(p.straight))return '平滑过点，提前转弯'
  return label(p.turn)
}
function checkBehavior(r,notes){
  const pts=r.points,invalidCuts=new Set()
  const info={stops:0,pass:0,coordinated:0,smooth:0,curves:0,fitted:0,bends:new Set(),holds:new Set()}
  if(isOn(r.reroute)||isOn(r.approachReroute))notes.add('文件启用'+[isOn(r.reroute)?'航线':'',isOn(r.approachReroute)?'过渡段':''].filter(Boolean).join('和')+'自动绕行。无机载感知数据，未模拟避障改道。')
  if(r.kind==='WPML'&&!['goHome','autoLand','gotoFirstWaypoint','noAction'].includes(r.finish))notes.add('结束动作缺失或未知，预览到末点结束。')
  pts.forEach((p,i)=>{
    if(mustStop(p))info.stops++
    if(p.turn===curvedPass)info.pass++
    if(p.turn==='coordinateTurn')info.coordinated++
    if(p.turn===curvedStop||passes(p))info.curves++
    if(p.missingGlobal)notes.add('缺少引用的全局设置，已尝试使用航点自身字段。')
    if(r.kind==='WPML'&&!mustStop(p)&&!passes(p))notes.add('部分航点缺失有效转弯模式，无法判定是否到点停。')
    if(r.kind==='WPML'&&!['followWayline','manually','fixed','smoothTransition','towardPOI'].includes(p.heading))
      notes.add('部分航点缺失有效机头朝向模式，不能确定实际朝向。')
    if(p.heading==='smoothTransition'){
      info.smooth++
      if(p.yaw==null||Math.abs(p.yaw)>180||i+1<pts.length&&pts[i+1].yaw==null)
        notes.add('平滑过渡缺少有效目标角，无法确定完整机头轨迹。')
      if(!headingPaths.includes(p.path))notes.add('平滑过渡缺少有效转向设置，按短弧预览。')
    }
    if(p.heading==='manually')notes.add('手动机头方向未知，仅示意。')
    if(p.pitchMode==='manual')notes.add('手动云台按离点俯仰保持，无法预知人工操作。')
    if((p.turn===curvedStop||p.turn===curvedPass)&&!isOn(p.straight)&&!isOff(p.straight))
      notes.add('部分曲线航点未提供有效 useStraightLine。')
    if(needsCut(p)&&!(p.damping>0))invalidCuts.add(i)
    if(i){
      const prev=pts[i-1],left=needsCut(prev)&&prev.damping>0?prev.damping:0
      const right=needsCut(p)&&p.damping>0?p.damping:0
      if(left+right>0&&left+right>=legLength(prev,p).span){
        if(left)invalidCuts.add(i-1)
        if(right)invalidCuts.add(i)
      }
    }
  })
  if(invalidCuts.size){
    const ids=[...invalidCuts].sort((a,b)=>a-b).map(i=>i+1)
    const zero=ids.every(id=>pts[id-1].damping===0)
    notes.add(ids.length+' 个航点转弯截距'+(zero?'为 0，要求大于 0':'缺失、非正或与段长冲突')+'（'+ids.slice(0,5).join('、')+(ids.length>5?'…':'')+'）。')
  }
  if(info.curves&&!r.sim)notes.add('含曲线转弯，连线仅作位置与计时参考，未还原飞控曲线。')
  info.invalidCuts=invalidCuts
  return info
}
function legLength(p,q){
  const comparable=p.h!=null&&q.h!=null&&p.mode===q.mode&&(absoluteMode(p.mode)||p.mode==='relativeToStartPoint'||followsGround(p.mode))
  const dh=comparable?q.h-p.h:0
  return {span:Math.hypot(q.segment,dh),dh,comparable}
}
// Optional user-supplied constant acceleration for estimation only. No
// firmware-specific acceleration or extra dwell is inferred from a stop.
function planSpeeds(r,planned,speedFor,behavior){
  const pts=r.points,sim=r.sim,a=sim?.accel??r.previewAccel
  const legs=pts.slice(1).map((q,i)=>{
    const p=pts[i],requested=validFlightSpeed(p.speed)?p.speed:r.speed
    const length=legLength(p,q),speed=speedFor(requested)
    return {...length,speed:sim?limitVertical(r,length.span,length.dh,speed):speed,estimated:!!sim||!validFlightSpeed(p.speed)}
  })
  planned.forEach((group,i)=>{
    if(group.some(x=>!actionProblem(r,x)&&(!x.trigger||x.trigger==='reachPoint')&&(
      x.type==='hover'&&num(x.params.hoverTime)>0||
      x.type==='gimbalRotate'&&isOn(x.params.gimbalRotateTimeEnable)&&num(x.params.gimbalRotateTime)>0||
      isPhoto(x)&&!passes(pts[i])&&photoSeconds(r)>0||
      r.sim&&!passes(pts[i])&&['zoom','focus'].includes(x.type)&&(r.sim[x.type]??simDefaults[x.type])>0)))behavior.holds.add(i)
  })
  if(!(a>0))return legs
  const corners=sim?turnPreview(r,legs,behavior.invalidCuts,behavior.holds):[]
  corners.forEach((c,i)=>{if(c)behavior.bends.add(i)})
  behavior.fitted=behavior.bends.size
  const velocities=pts.map((p,i)=>{
    const hold=behavior.holds.has(i)
    return mustStop(p)||hold||sim&&(i===0||i===pts.length-1)?0:Math.min(legs[i-1]?.speed??Infinity,legs[i]?.speed??Infinity,corners[i]?.speed??Infinity)
  })
  const allowed=(v,d,cap)=>sim?reachableSpeed(v,d,cap,sim):Math.min(cap,Math.sqrt(v*v+2*a*d))
  for(let i=0;i<legs.length;i++)velocities[i+1]=allowed(velocities[i],legs[i].span,velocities[i+1])
  for(let i=legs.length-1;i>=0;i--)velocities[i]=allowed(velocities[i+1],legs[i].span,velocities[i])
  legs.forEach((leg,i)=>{
    if(!leg.span)return
    const start=velocities[i],end=velocities[i+1]
    if(sim){
      leg.profile=smoothProfile(leg.span,start,end,leg.speed,sim)
      return
    }
    const peak=Math.min(leg.speed,Math.sqrt(a*leg.span+(start*start+end*end)/2))
    const up=(peak-start)/a,down=(peak-end)/a
    const coast=Math.max(0,(leg.span-(start+peak)*up/2-(peak+end)*down/2)/peak)
    leg.profile={a,start,end,peak,up,down,duration:up+coast+down}
  })
  return legs
}
function legProgress(step,f){
  const p=step.profile
  if(p?.phases)return sampleSmooth(p,f)
  if(!p)return {u:f,speed:f===0&&step.stop?0:step.speed||0}
  const t=f*p.duration,left=p.duration-t
  if(t<p.up)return {speed:p.start+p.a*t,u:t*(p.start+p.a*t/2)/step.span}
  if(left<p.down)return {speed:p.end+p.a*left,u:1-left*(p.end+p.a*left/2)/step.span}
  return {speed:p.peak,u:(p.up*(p.start+p.peak)/2+(t-p.up)*p.peak)/step.span}
}
