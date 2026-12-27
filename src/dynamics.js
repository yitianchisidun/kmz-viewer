// Local estimate, never a firmware profile. Piecewise constant jerk with
// symmetric ramps and optional constant-acceleration and cruise phases.
// https://docs.px4.io/main/en/config_mc/mc_jerk_limited_type_trajectory
const simDefaults={accel:2,jerk:4,yaw:60,gimbal:60,zoom:.5,focus:.5,takePhoto:.5}
const photoSeconds=r=>r.sim?.takePhoto??simDefaults.takePhoto
function rampTime(delta,a,j){
  return delta*j<a*a?2*Math.sqrt(delta/j):delta/a+a/j
}
const rampLength=(v,w,a,j)=>(v+w)*.5*rampTime(Math.abs(v-w),a,j)
function bisectSpeed(low,high,fits){
  for(let k=0;k<38;k++){
    const mid=(low+high)/2
    if(fits(mid))low=mid
    else high=mid
  }
  return low
}
function reachableSpeed(v,d,cap,sim){
  if(!d)return Math.min(v,cap)
  if(cap<=v)return cap
  const fits=w=>rampLength(v,w,sim.accel,sim.jerk)<=d
  return fits(cap)?cap:bisectSpeed(v,cap,fits)
}
function smoothProfile(distance,start,end,cap,sim){
  const {accel:a,jerk:j}=sim
  const space=w=>rampLength(start,w,a,j)+rampLength(end,w,a,j)
  const peak=space(cap)<=distance?cap:bisectSpeed(Math.max(start,end),cap,w=>space(w)<=distance)
  const phases=[]
  let x=0,v=start,acc=0,t=0
  function phase(dt,j){
    if(!(dt>0))return
    phases.push({t,x,v,acc,j})
    x+=dt*(v+dt*(acc/2+dt*j/6))
    v+=dt*(acc+dt*j/2)
    acc+=j*dt
    t+=dt
  }
  function ramp(target){
    const delta=Math.abs(target-v),sign=Math.sign(target-v)
    const edge=Math.min(a/j,Math.sqrt(delta/j))
    phase(edge,sign*j)
    phase(Math.max(0,rampTime(delta,a,j)-2*edge),0)
    phase(edge,-sign*j)
    acc=0;v=target
  }
  ramp(peak)
  if(peak>0)phase((distance-space(peak))/peak,0)
  ramp(end)
  return {duration:t,phases,distance,start,end,peak}
}
function sampleSmooth(p,f){
  if(f<=0)return {u:0,speed:p.start,accel:0}
  if(f>=1)return {u:1,speed:p.end,accel:0}
  const t=p.duration*f
  let i=p.phases.length-1
  while(i>0&&p.phases[i].t>t)i--
  const s=p.phases[i],dt=t-s.t
  const x=s.x+dt*(s.v+dt*(s.acc/2+dt*s.j/6))
  return {u:Math.max(0,Math.min(1,x/p.distance)),speed:Math.max(0,s.v+dt*(s.acc+dt*s.j/2)),accel:s.acc+dt*s.j}
}
function limitVertical(r,span,dh,speed){
  const limits=aircraftLimits(r)
  return !limits||!dh?speed:Math.min(speed,(dh>0?limits.up:limits.down)*span/Math.abs(dh))
}
// Entry and return legs use their own horizontal span, unlike route segments.
function smoothTransfer(r,part){
  if(!r.sim)return part
  const dh=part.target.z-part.origin.z,span=Math.hypot(part.span,dh)
  if(span<1e-6)return part
  const speed=limitVertical(r,span,dh,part.speed)
  const profile=smoothProfile(span,0,0,speed,r.sim)
  return {...part,speed,profile,duration:profile.duration,estimated:true}
}
function angleTravel(a,b,path){
  if(a==null||b==null)return 0
  const cw=((b-a)%360+360)%360
  return path==='clockwise'?cw:path==='counterClockwise'?(cw?360-cw:0):Math.min(cw,360-cw)
}
// Smoothstep has peak slope 1.5. Keep the requested angular speed a ceiling.
// Only untimed instructions at stops may add stationary time.
function responseTime(r,from,to,kind,path){
  const s=r.sim,limits=aircraftLimits(r)
  if(kind==='rotateYaw')return 1.5*angleTravel(from.yaw,to.yaw,path)/Math.min(s.yaw,limits?.yaw??Infinity)
  if(kind==='gimbalRotate'){
    const diff=k=>from[k]==null||to[k]==null?0:Math.abs(to[k]-from[k])
    const pitch=diff('pitch')/Math.min(s.gimbal,limits?.pitch??Infinity)
    return 1.5*Math.max(pitch,diff('roll')/s.gimbal,angleTravel(from.pan,to.pan)/s.gimbal)
  }
  return ['zoom','focus'].includes(kind)?s[kind]??simDefaults[kind]:0
}
function responseFraction(step,f){
  return step.response?f*f*(3-2*f):f
}
