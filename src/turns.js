// Geometry is a local approximation for simulation, separate from the mission.
// Work in a short east/north/up frame and sample by 3D arc length, not spline t.
const turnRad=Math.PI/180
function turnScale(p){return [111194.927*Math.cos(p.lat*turnRad),111194.927,1]}
const axes=['lon','lat','h']
function displacement(a,b,sc){
  return axes.map((k,j)=>(b[k]-a[k])*sc[j])
}
function turnPoint(p,sc,offset){
  return {lon:p.lon+offset[0]/sc[0],lat:p.lat+offset[1]/sc[1],h:p.h+offset[2],mode:p.mode}
}
function turnPreview(r,legs,invalid,holds){
  const pts=r.points,corners=[],N=12
  for(let i=1;i+1<pts.length;i++){
    const p=pts[i],a=pts[i-1],b=pts[i+1],left=legs[i-1],right=legs[i]
    const stopping=p.turn===curvedStop
    if((!passes(p)&&!stopping)||!left.comparable||!right.comparable||followsGround(p.mode)||
       Math.abs(a.lon-p.lon)>1||Math.abs(b.lon-p.lon)>1||Math.abs(p.lat)>85||
       !stopping&&holds.has(i))continue
    const bypass=p.turn==='coordinateTurn'
    if(invalid.has(i)||!bypass&&!isOn(p.straight)&&!isOff(p.straight))continue
    const sc=turnScale(p),u=displacement(a,p,sc),v=displacement(p,b,sc)
    const before=Math.hypot(...u),after=Math.hypot(...v)
    if(Math.min(before,after)<.04)continue
    const along=u.map(n=>n/before),out=v.map(n=>n/after)
    const dot=along.reduce((sum,x,j)=>sum+x*out[j],0)
    if(dot>.99995||dot<-.995)continue
    // A pass or curved stop must hit the fix. Only coordinateTurn may
    // bypass it. Missing damping never authorises cutting a corner.
    const fixed=needsCut(p)&&!invalid.has(i)
    const broad=!bypass&&isOff(p.straight)
    const blend=fixed?Math.min(p.damping,before*.999,after*.999):Math.min(before*.2,after*.2,8)
    const tangent=along.map((x,k)=>(x+out[k])*.5)
    // Bound both slopes. A steep climb into a gentle climb must not
    // produce an interpolated dip or overshoot.
    tangent[2]=along[2]*out[2]<=0?0:Math.sign(along[2])*Math.min(Math.abs(tangent[2]),2*Math.abs(along[2]),2*Math.abs(out[2]))
    if(!bypass&&Math.hypot(...tangent)<.005)continue
    corners[i]={sc,along,out,tangent,bypass,fixed,
      before:broad?before:blend,after:broad?after:blend}
  }
  // Share the segment between neighbouring blends. Reserve explicit
  // damping first and keep a small positive straight join for arc lookup.
  for(let i=1;i+1<pts.length;i++){
    const prev=corners[i-1],next=corners[i]
    if(!prev||!next)continue
    const length=Math.hypot(...displacement(pts[i-1],pts[i],next.sc))
    const total=prev.after+next.before
    if(total<length)continue
    const limit=length*.99999
    if(prev.fixed)next.before=Math.max(0,limit-prev.after)
    else if(next.fixed)prev.after=Math.max(0,limit-next.before)
    else {prev.after*=limit/total;next.before*=limit/total}
  }
  for(let i=1;i<corners.length;i++){
    const corner=corners[i]
    if(!corner)continue
    const {sc,along,out,tangent,bypass,before,after}=corner,p=pts[i]
    const samples=[]
    for(let k=-N;k<=N;k++){
      const length=k<0?before:after
      const t=(k+N)/(2*N),f=Math.abs(k)/N
      const offset=along.map((x,j)=>{
        if(bypass)return -before*x*(1-t)**2+after*out[j]*t*t
        const end=k<0?x:out[j]
        return length*(k<0?-1:1)*(end*f+(tangent[j]-end)*f*(1-f)**2)
      })
      samples.push(turnPoint(p,sc,offset))
    }
    let curvature=0
    for(let k=1;k<samples.length-1;k++){
      const da=displacement(samples[k-1],samples[k],sc),db=displacement(samples[k],samples[k+1],sc)
      const la=Math.hypot(...da),lb=Math.hypot(...db)
      if(la*lb>0)curvature=Math.max(curvature,2*Math.hypot(...da.map((n,j)=>n/la-db[j]/lb))/(la+lb))
    }
    corner.in=samples.slice(0,N+1)
    corner.out=samples.slice(N)
    corner.speed=curvature>0?Math.sqrt(r.sim.accel/curvature):Infinity
  }
  for(let i=0;i<legs.length;i++){
    const a=corners[i],b=corners[i+1]
    if(!a&&!b)continue
    const leg=legs[i],sc=turnScale(pts[i])
    const start=a?a.out:[pts[i]],end=b?b.in:[pts[i+1]]
    // A full-width curve can begin or end exactly on a neighbouring fix.
    const joined=Math.hypot(...displacement(start.at(-1),end[0],sc))<1e-6
    const path=start.concat(joined?end.slice(1):end)
    const arc=[0]
    let vertical=0
    for(let k=1;k<path.length;k++){
      const delta=displacement(path[k-1],path[k],sc),d=Math.hypot(...delta)
      arc.push(arc[k-1]+d)
      if(d>0)vertical=Math.max(vertical,Math.abs(delta[2])/d)
    }
    // Smooth the bearing across both halves of a bend without filtering
    // the aircraft's explicit yaw commands.
    const directions=path.map((p,k)=>{
      const prev=path[k-1],next=path[k+1]
      if(!prev&&a)return bendDirection(a)
      if(!next&&b)return bendDirection(b)
      if(!prev||!next)return unitDirection(displacement(prev||p,next||p,sc))
      const u=unitDirection(displacement(prev,p,sc)),v=unitDirection(displacement(p,next,sc))
      return unitDirection(u.map((x,j)=>x+v[j]))
    })
    leg.curve={path,arc,sc,directions}
    leg.span=arc.at(-1)
    leg.speed=limitVertical(r,1,vertical,leg.speed)
    leg.follow=pts[i].heading==='followWayline'
  }
  return corners
}
function unitDirection(d){
  const n=Math.hypot(...d)
  return d.map(x=>x/(n||1))
}
function bendDirection(c){
  return unitDirection(c.bypass?c.along.map((x,j)=>x*c.before+c.out[j]*c.after):c.tangent)
}
function curveSample(step,u){
  const {path,arc,sc,directions}=step.curve,d=u*step.span
  let lo=0,hi=path.length-1
  while(hi-lo>1){
    const mid=(lo+hi)>>1
    if(arc[mid]<d)lo=mid
    else hi=mid
  }
  const a=path[lo],b=path[hi],ds=arc[hi]-arc[lo],f=ds?(d-arc[lo])/ds:0
  const delta=displacement(a,b,sc)
  const dir=directions[lo].map((v,j)=>v+(directions[hi][j]-v)*f)
  return {...turnPoint(a,sc,delta.map(n=>n*f)),slope:ds?delta[2]/ds:0,
    bearing:Math.hypot(dir[0],dir[1])>.00001?Math.atan2(dir[0],dir[1])/turnRad:null,hi}
}
// Resolve the local forward and centripetal acceleration from tangents on
// either side of the current arc length. This affects body tilt only.
function curveForce(live){
  const {step,u,speed,accel}=live
  const du=Math.min(.12,Math.max(.04,speed*.12)/step.span)
  const left=Math.max(0,u-du),right=Math.min(1,u+du)
  function tangent(q){
    const {slope,bearing}=curveSample(step,q)
    const scale=Math.sqrt(Math.max(0,1-slope*slope))
    return [Math.sin(bearing*turnRad)*scale,Math.cos(bearing*turnRad)*scale]
  }
  const a=tangent(left),b=tangent(right),d=(right-left)*step.span
  const force=k=>(a[k]+b[k])*.5*(accel+.22*speed)+(b[k]-a[k])*speed*speed/d
  return {east:force(0),north:force(1)}
}
function playbackPath(project){
  const v=playback
  if(!v?.plan.fitted)return null
  const line=[]
  for(let i=v.min;i<v.max;i++){
    const step=v.plan.steps[v.plan.done[i]+1]
    const leg=step?.align?v.plan.steps[step.slot+1]:step
    if(leg?.curve)for(const p of leg.curve.path)line.push(project(p))
    else line.push(project(route.points[i]),project(route.points[i+1]))
  }
  return line
}
