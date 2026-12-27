// A seekable schedule. Snapshots at action boundaries keep seeking independent
// of animation frame rate, including several instructions at the same instant.
const lerpFlight=(a,b,u)=>u<=0?a:u>=1?b:a==null||b==null?null:a+(b-a)*u
function flightAngle(a,b,u,direction){
  if(a==null||b==null||u<=0||u>=1)return lerpFlight(a,b,u)
  const cw=((b-a)%360+360)%360
  const change=direction==='clockwise'?cw:direction==='counterClockwise'?(cw?cw-360:0):cw>180?cw-360:cw
  return ((a+change*u+540)%360+360)%360-180
}
function flightBearing(a,b){
  const d=(b.lon-a.lon)*rad,x=a.lat*rad,y=b.lat*rad
  if(Math.abs(x-y)+Math.abs(d)<1e-12)return null
  return Math.atan2(Math.sin(d)*Math.cos(y),Math.cos(x)*Math.sin(y)-Math.sin(x)*Math.cos(y)*Math.cos(d))/rad
}
function afterCommand(state,a){
  const next={...state},p=a.params
  if(a.type==='rotateYaw')next.yaw=num(p.aircraftHeading)
  if(a.type==='orientedShoot'){
    next.yaw=num(p.aircraftHeading)??state.yaw
    next.pitch=num(p.gimbalPitchRotateAngle)??state.pitch
    next.roll=num(p.gimbalRollRotateAngle)??state.roll
    const pan=num(p.gimbalYawRotateAngle)
    if(pan!=null){next.pan=pan;next.panBase='north'}
    if(num(p.focalLength)>0)next.focal=num(p.focalLength)
  }
  if(a.type==='zoom')next.focal=num(p.focalLength)
  if(a.type==='startRecord'||a.type==='stopRecord')next.recording=a.type==='startRecord'
  if(a.type==='gimbalRotate'||a.type==='gimbalEvenlyRotate'){
    for(const [axis,key] of [['Pitch','pitch'],['Yaw','pan'],['Roll','roll']]){
      const k='gimbal'+axis+'Rotate',angle=num(p[k+'Angle'])
      if(!validAxis(p,k))continue
      next[key]=angle
      if(key==='pan')next.panBase='north'
    }
  }
  return next
}
function buildSchedule(r,leg,finish=null){
  const pts=r.points,steps=[],at=[],done=[],events=pts.map(()=>[]),intervals=[],notes=new Set()
  const behavior=checkBehavior(r,notes)
  if(r.sim)notes.add('按停点依次转向、执行动作、离点对正估算，不计动作重叠。未实测的角速度会显著影响总时长。')
  const ids=indexMap(pts)
  const planned=pts.map(()=>[])
  let time=0,distance=0,state={yaw:null,pitch:null,roll:null,pan:null,focal:null,recording:null}
  function add(i,seconds,props,next=state){
    const step={i,slot:steps.length,start:time,duration:seconds,from:state,to:next,distance,...props}
    steps.push(step)
    time+=seconds
    state=next
    return step
  }
  function speedFor(v){
    if(validFlightSpeed(v))return v
    notes.add('部分航段未给出有效速度，用 5 m/s 预览。')
    return 5
  }
  if(leg.nodes.length){
    const home=leg.homePoint||r.home
    const bearing=flightBearing(home,pts[0])
    state={...state,yaw:bearing}
    for(let j=1;j<leg.nodes.length;j++){
      const a=leg.nodes[j-1],b=leg.nodes[j],span=a.home===b.home?0:leg.distance
      const len=Math.hypot(span,b.z-a.z)
      if(len<1e-6)continue
      const speed=speedFor(r.transit)
      const node=n=>({...n,p:n.home?home:pts[0]})
      const part=smoothTransfer(r,{launch:true,origin:node(a),target:node(b),speed,span,estimated:!validFlightSpeed(r.transit),duration:len/speed})
      add(-1,part.duration,part)
    }
  }
  if(r.initial?.length)notes.add('初始动作先于首点动作。与进入航线的相对时机按抵达首点后估算。')
  for(const a of r.initial||[]){
    if(a.order&&a.order!=='sequence'||a.trigger&&a.trigger!=='reachPoint'){
      notes.add('初始动作组模式或触发方式未支持，仅列出。')
      continue
    }
    planned[0].push({...a,initial:true})
  }
  pts.forEach((p,i)=>{
    for(const a of p.acts){
      const range=groupRange(a,i,ids)
      if(!range){
        notes.add('动作组范围、执行模式或触发器无法确定，仅保留原始指令。')
        continue
      }
      planned[range.start].push(a)
    }
  })
  const legs=planSpeeds(r,planned,speedFor,behavior)
  if(r.sim&&behavior.curves){
    const stops=[...behavior.bends].filter(i=>mustStop(pts[i])).length
    notes.add('拟合 '+behavior.fitted+' 处弯道，其中曲线到点停 '+stops+' 处。其余按直线估算。')
    if(behavior.invalidCuts.size)notes.add('截距异常处保留原点，不拟合弯道，仅用直线示意。')
  }
  for(let i=0;i<pts.length;i++){
    const p=pts[i],q=pts[i+1]
    if(p.heading==='smoothTransition')state={...state,yaw:validYaw(p.yaw)?p.yaw:null}
    else if(p.heading==='manually')state={...state,yaw:null}
    else if(i===0&&p.heading==='followWayline'&&q)state={...state,yaw:flightBearing(p,q)}
    if(p.pitchTarget!=null&&!steps.at(-1)?.sweep)state={...state,pitch:p.pitchTarget}
    at.push(steps.length)
    add(i,0,{arrival:true,stop:mustStop(p)})
    let sweep=null,lastYawAction=null
    for(const a of planned[i]){
      const k=ids.get(num(a.end))??i,param=num(a.param)
      if(a.trigger==='multipleTiming'||a.trigger==='multipleDistance'){
        if(validTrigger(a,i,k)){
          intervals.push({a,i,k,param,byTime:a.trigger==='multipleTiming',start:time,distance})
          continue
        }
        notes.add('计时或计距触发缺少有效间隔、终点或拍照动作，仅列出。')
        events[i].push(add(i,0,{a,unresolved:true}))
        continue
      }
      const v=a.params
      if(a.trigger==='betweenAdjacentPoints'&&q&&!sweep&&validTrigger(a,i,k)){
        sweep=a
        continue
      }
      const issue=actionProblem(r,a)
      let unresolved=!!issue||!a.initial&&!validTrigger(a,i,k)
      if(unresolved)notes.add((issue||'触发方式或航段云台参数不匹配')+'，仅列出原指令。')
      const hover=a.type==='hover',timed=a.type==='gimbalRotate'&&isOn(v.gimbalRotateTimeEnable)
      const seconds=hover?num(v.hoverTime):timed?num(v.gimbalRotateTime):0
      if((hover||timed)&&!(seconds>0)){
        unresolved=true
        notes.add('存在缺失或非正的悬停或云台转动时长，未计时。')
      }
      if(!unresolved&&(hover||timed)&&passes(p))notes.add('不停点同时配置限时到点动作，模拟中按动作时长停留，需核验执行兼容性。')
      const capture=!unresolved&&isPhoto(a)
      if(!isPhoto(a)&&!['hover','gimbalRotate','rotateYaw','zoom','startRecord','stopRecord','focus'].includes(a.type))
        notes.add('含未模拟的动作，仅列出原指令。')
      if(a.type==='rotateYaw'&&v.aircraftPathMode&&!supportedYawPath(r))notes.add('到点偏航的指定转向未核实适用于此机型，仅采用目标角。')
      const next=unresolved?state:afterCommand(state,a)
      if(!unresolved&&(a.type==='rotateYaw'||a.type==='orientedShoot')&&num(v.aircraftHeading)!=null)
        lastYawAction=a.type
      const path=a.type==='rotateYaw'&&supportedYawPath(r)&&['clockwise','counterClockwise'].includes(v.aircraftPathMode)?v.aircraftPathMode:undefined
      // Camera latency is one exposure cycle per instruction, not per lens.
      // At fly-through points it overlaps travel and must not create a stop.
      let response=0
      if(capture){
        if(!passes(p))response=photoSeconds(r)
        if(a.type==='orientedShoot'&&isOn(v.accurateFrameValid))notes.add('已框选复拍目标，仅按文件姿态模拟，未估算视觉找回时间。')
      }else if(r.sim&&!unresolved&&!hover&&!timed&&(mustStop(p)||!passes(p)&&['zoom','focus'].includes(a.type))){
        response=responseTime(r,state,next,a.type,path)
      }
      if(!unresolved&&!hover&&!timed&&!response)notes.add('无有效耗时的动作按指令顺序更新，不额外计时。')
      const step=add(i,unresolved?0:seconds||response,{a,unresolved,path,capture,response:!!response},next)
      // On these aircraft the camera follows the aircraft heading after a
      // fixed-angle shot. Avoid locking it to the previous absolute azimuth.
      if(capture&&a.type==='orientedShoot'&&['77','91','99','100'].includes(r.drone)&&next.pan!=null&&next.pan===next.yaw){
        state={...next,pan:null,panBase:null}
      }
      events[i].push(step)
    }
    done.push(steps.length-1)
    if(!q)continue
    const leg=legs[i],{speed,span,comparable}=leg
    if(!comparable)notes.add('部分航段高度缺失或基准不明，仅计水平距离。')
    if(followsGround(p.mode))notes.add('仿地航段仅计算文件高度差，未模拟地表起伏。')
    let poi=null
    const departed=state
    // WPML defines the next target but no command to rewind an explicit
    // arrival action. Continuity from the final pose is a preview assumption.
    const changed=p.heading==='smoothTransition'&&lastYawAction&&validYaw(state.yaw)&&
      (!validYaw(p.yaw)||angleTravel(state.yaw,p.yaw)>1e-7)
    const keepYaw=!!changed&&validYaw(q.yaw)&&angleTravel(state.yaw,q.yaw)<1e-7
    if(changed)notes.add('偏航动作改变到达角时，从动作结束角衔接下一目标，不补转回到达角。衔接方式为模拟假设。')
    if(p.heading==='followWayline')state={...state,yaw:(leg.curve?curveSample(leg,0).bearing:null)??flightBearing(p,q)??state.yaw}
    if(p.heading==='towardPOI'){
      const [lat,lon]=(p.poi||'').split(',').map(num)
      if(coordOK(lat,lon))poi={lat,lon}
      else notes.add('兴趣点坐标缺失或无效，无法计算朝向。')
      state={...state,yaw:poi?flightBearing(p,poi):null}
    }
    if(r.sim&&mustStop(p)&&span>0){
      const seconds=responseTime(r,departed,state,'rotateYaw')
      if(seconds>1e-6){
        const aligned=state
        state=departed
        add(i,seconds,{align:true,response:true},aligned)
      }
    }
    const next={...state}
    if(leg.follow)next.yaw=curveSample(leg,1).bearing??state.yaw
    if(sweep)next.pitch=num(sweep.params.gimbalPitchRotateAngle)
    if(p.heading==='smoothTransition'&&!keepYaw)next.yaw=validYaw(q.yaw)?q.yaw:null
    if(poi)next.yaw=flightBearing(q,poi)
    if(!sweep&&q.pitchTarget!=null)next.pitch=q.pitchTarget
    const step=add(i,leg.profile?.duration??span/speed,{...leg,flight:true,stop:mustStop(p),keepYaw,poi,path:p.path,a:sweep,sweep:!!sweep},next)
    if(sweep)events[i].push(step)
    distance+=span
  }
  for(const item of intervals){
    item.end=steps[at[item.k]].start
    item.limit=steps[at[item.k]].distance
  }
  // Do not move plan.done: a range ending at a waypoint and reverse playback
  // must be able to omit the post-mission action without dropping timed holds.
  if(finish?.enabled&&!finish.reason){
    if(r.sim)finish={...finish,parts:finish.parts.map(p=>smoothTransfer(r,p))}
    for(const part of finish.parts){
      const yaw=part.span>.01?flightBearing(part.origin.p,part.target.p):null
      if(yaw!=null)state={...state,yaw}
      add(pts.length-1,part.duration,part)
    }
  }
  // Cache horizontal velocity at each timed span; short lookups work in either playback direction.
  for(const step of steps){
    if(!step.speed||!step.duration)continue
    const a=step.ending||step.launch?step.origin.p:pts[step.i],b=step.ending||step.launch?step.target.p:pts[step.i+1]
    const bearing=(flightBearing(a,b)??0)*rad
    const speed=(step.launch||step.ending?step.span:b.segment)/step.duration
    step.east=speed*Math.sin(bearing)
    step.north=speed*Math.cos(bearing)
  }
  return {steps,at,done,events,intervals,behavior,fitted:behavior.fitted,finish,entry:leg,sim:r.sim,accel:r.previewAccel,notes:[...notes],time}
}
// Both the overview and the player include the actions at both endpoints.
function scheduleRange(plan,min,max,withHome=false,withFinish=true){
  const first=withHome?0:plan.at[min],last=withFinish&&max===plan.done.length-1?plan.steps.length-1:plan.done[max]
  const left=plan.steps[first].start,right=plan.steps[last].start+plan.steps[last].duration
  return {first,last,left,right,length:right-left}
}
function timingBreakdown(plan,{first,last,length}){
  const result={length,sim:plan.sim,turning:0,servo:0,camera:0,zoom:0,focus:0,photos:0,photoTime:0,accel:plan.accel,behavior:plan.behavior,finish:plan.finish,ending:0,flight:0,distance:0,hover:0,stops:0,gimbal:0,launch:0,notes:plan.notes}
  for(let i=first;i<=last;i++){
    const s=plan.steps[i]
    if(s.ending)result.ending+=s.duration
    else if(s.launch)result.launch+=s.duration
    else if(s.flight){
      result.flight+=s.duration
      result.distance+=s.span
    }else if(s.a?.type==='hover'&&s.duration>0){
      result.hover+=s.duration
      result.stops++
    }else if(s.response){
      if(s.align||s.a?.type==='rotateYaw')result.turning+=s.duration
      else if(s.a.type==='gimbalRotate')result.servo+=s.duration
      else {
        result.camera+=s.duration
        if(s.capture){result.photos++;result.photoTime+=s.duration}
        else if(s.a.type==='zoom'||s.a.type==='focus')result[s.a.type]+=s.duration
      }
    }else if(s.a?.type==='gimbalRotate')result.gimbal+=s.duration
  }
  return result
}
function stepAtTime(steps,t,lo,hi){
  while(lo<hi){
    const mid=Math.ceil((lo+hi)/2)
    if(steps[mid].start<=t+1e-9)lo=mid
    else hi=mid-1
  }
  return steps[lo]
}
function commandState(step,u,position=u,curve=null){
  // Aim before opening the shutter. Hold that pose throughout the shot.
  if(step.capture)return {...step.to}
  const {from,to,i,flight}=step
  u=responseFraction(step,u)
  const state={...to,yaw:flightAngle(from.yaw,to.yaw,u,step.path)}
  if(step.response&&step.a?.type==='zoom'&&from.focal>0&&to.focal>0)
    state.focal=from.focal*Math.pow(to.focal/from.focal,u)
  for(const key of ['pitch','roll'])state[key]=lerpFlight(from[key],to[key],u)
  state.pan=flightAngle(from.pan,to.pan,u)
  const pt=route.points[Math.max(i,0)],q=flight?route.points[i+1]:pt
  if(step.poi)state.yaw=flightBearing(curve||{lat:lerpFlight(pt.lat,q.lat,position),lon:lerpFlight(pt.lon,q.lon,position)},step.poi)
  if(step.follow&&curve?.bearing!=null)state.yaw=curve.bearing
  return state
}
function scheduleFrame(plan,t,first,last,override){
  const step=override||stepAtTime(plan.steps,t,first,last),{i,flight,launch,duration}=step
  const fraction=override?1:duration&&Math.abs(t-step.start)<1e-9?0:duration?Math.min(1,Math.max(0,(t-step.start)/duration)):1
  const {u,speed,accel}=legProgress(step,fraction)
  const curve=step.curve?curveSample(step,u):null
  const state=commandState(step,fraction,u,curve)
  const pt=route.points[Math.max(i,0)],q=flight?route.points[i+1]:pt
  const z=launch||step.ending?lerpFlight(step.origin.z,step.target.z,u):curve?sceneHeight(curve):null
  const homeFraction=launch?lerpFlight(+step.origin.home,+step.target.home,u):0
  let h=pt.mode===q.mode?lerpFlight(pt.h,q.h,u):null
  if(curve)h=curve.h
  if(launch)h=route.mode==='WGS84'?z+lerpFlight(geoidHeight(pt),geoidHeight(plan.entry.homePoint||route.home),homeFraction):followsGround(route.mode)?null:z
  if(step.ending)h=route.mode==='WGS84'?z+lerpFlight(geoidHeight(step.origin.p),geoidHeight(step.target.p),u):followsGround(route.mode)?null:z
  const triggers=[]
  if(!launch&&!step.ending)for(const item of plan.intervals){
    if(t<item.start||t>item.end)continue
    const value=item.byTime?t-item.start:Math.min(item.limit,step.distance+(flight?step.span*u:0))-item.distance
    const count=Math.max(0,Math.floor(value/item.param+1e-9))
    const since=value-count*item.param
    const windowSeconds=photoSeconds(route)||.45
    const flash=item.a.type==='takePhoto'&&count>0&&(item.byTime?since<windowSeconds:flight&&since<speed*windowSeconds)
    triggers.push({a:item.a,count,flash})
  }
  return {step,i,u,fraction,state,time:t,override:!!override,h,z,curve,homeFraction,accel,speed:step.ending&&t>=step.start+duration-1e-9?0:speed||0,triggers}
}
function commandPose(step,state,u,heading){
  u=responseFraction(step,u)
  const pose={...state,yaw:state.yaw??heading,pitch:state.pitch??-15,roll:state.roll??0}
  const panOf=(s,yaw)=>s.pan==null?yaw:s.pan+(s.panBase==='aircraft'?yaw:0)
  let pan=panOf(state,pose.yaw)
  const rotation=step.a?.type==='gimbalRotate'||step.a?.type==='gimbalEvenlyRotate'
  if(rotation&&step.duration>0){
    for(const k of ['pitch','roll'])if(step.from[k]==null&&step.to[k]!=null)
      pose[k]=lerpFlight(k==='pitch'?-15:0,step.to[k],u)
    if(step.to.pan!=null){
      pan=flightAngle(panOf(step.from,step.from.yaw??heading),panOf(step.to,step.to.yaw??heading),u)
    }
  }
  pose.pan=pan
  pose.panBase='north'
  return pose
}
function motionPose(v,heading){
  const {step,time,state,override,u,fraction}=v.live
  const {steps}=v.plan
  const smooth=t=>t*t*(3-2*t)
  const pose=commandPose(step,state,fraction,heading)
  // A bounded velocity change and drag term approximate body tilt in a
  // multirotor. The original position, speed and absolute gimbal pose stay intact.
  const sample=t=>t<v.left||t>=v.right?null:stepAtTime(steps,t,v.first,v.last)
  const force=step.curve&&!override?curveForce(v.live):{east:0,north:0}
  // Smooth velocity across each boundary. Cap the blend at half of each
  // adjacent span so a short station hold still reaches a level attitude.
  const entrance=u<.5
  const edge=step.start+(entrance?0:step.duration)
  const a=entrance?sample(edge-1e-7):step,b=entrance?step:sample(edge)
  const width=Math.min(.48,(a?.duration??1)/2,(b?.duration??1)/2)
  const s=width?Math.max(0,Math.min(1,.5+(time-edge)/(2*width))):1
  for(const axis of ['east','north']){
    if(step.curve)continue
    if(step.profile?.phases){
      const direction=(step[axis]||0)*step.duration/step.profile.distance
      force[axis]=override?0:direction*(v.live.accel+.22*v.live.speed)
      continue
    }
    const before=a?.[axis]||0,after=b?.[axis]||0
    const drag=.22*lerpFlight(before,after,smooth(s))
    const accel=2.4*s*(1-s)*(after-before)
    force[axis]=override||!v.live.speed||time<=v.left||time>=v.right?0:drag+accel
  }
  const angle=pose.yaw*rad
  const forward=force.east*Math.sin(angle)+force.north*Math.cos(angle)
  const right=force.east*Math.cos(angle)-force.north*Math.sin(angle)
  const tilt=n=>18*Math.tanh(Math.atan2(n,9.81)/(18*rad))
  pose.bodyPitch=-tilt(forward)
  pose.bodyRoll=tilt(right)
  return pose
}
