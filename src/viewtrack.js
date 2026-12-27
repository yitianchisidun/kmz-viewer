// Visual tracks are indexed by mission time, never by rendered frames. Range
// changes rebuild them, but pauses, seeks and camera switches reuse the samples.
const signedTurn=angle=>((angle+180)%360+360)%360-180
function smoothTrack(values,dt,rate,window,angular=false,lead=0){
  const n=values.length-1,r=Math.min(n,Math.round(window/dt)),ahead=Math.round(lead/dt)
  const limit=rate*dt
  // Unwrap the angles while limiting angular speed. A short, untimed command
  // must not commit the camera to an extra revolution on the next leg.
  for(let i=1;i<=n;i++){
    let change=values[Math.min(n,i+ahead)]-values[i-1]
    if(angular)change=signedTurn(change)
    values[i]=values[i-1]+Math.max(-limit,Math.min(limit,change))
  }
  if(!r)return
  // Two symmetric box filters give a triangular easing kernel without a frame lag.
  const tmp=new Float64Array(n+1)
  function blur(src,dst){
    let sum=src[0]*r
    for(let j=0;j<=r;j++)sum+=src[Math.min(j,n)]
    for(let i=0;i<=n;i++){
      dst[i]=sum/(2*r+1)
      sum+=src[Math.min(n,i+r+1)]-src[Math.max(0,i-r)]
    }
  }
  blur(values,tmp)
  blur(tmp,values)
}
// Preserve the sampling density and filter order while yielding between
// chunks. Seeking and changing settings must never publish a stale track.
function* viewTrackSteps(v){
  const {steps}=v.plan
  const count=Math.min(108000,Math.max(1,Math.ceil(v.length*30))),dt=v.length/count
  const channels=['course','yaw','pan','pitch','roll','zoom']
  const track=Object.fromEntries(channels.map(k=>[k,new Float64Array(count+1)]))
  // Vertical legs have no compass bearing. Hold the last horizontal direction,
  // or look towards the first horizontal departure when starting on a climb.
  function travel(s){
    if(!s.duration||(!s.launch&&!s.flight&&!s.ending))return null
    const horizontal=s.flight?route.points[s.i+1].segment:s.span
    const rise=s.launch?s.target.z-s.origin.z:s.dh
    if(horizontal<Math.max(.1,Math.abs(rise)*.1))return null
    return Math.atan2(s.east,s.north)/rad
  }
  let course=null
  for(let i=v.first;i<=v.last&&course==null;i++)course=travel(steps[i])
  const horizontal=course!=null
  course??=steps[v.first].from.yaw??0
  let slot=v.first
  for(let j=0;j<=count;j++){
    const time=j===count?v.right:v.left+j*dt
    while(slot<v.last&&steps[slot+1].start<=time)slot++
    const s=steps[slot],u=s.duration?Math.min(1,(time-s.start)/s.duration):1
    const pos=s.curve||s.poi?legProgress(s,u).u:u,curve=s.curve?curveSample(s,pos):null
    course=curve?.bearing??travel(s)??course
    const pose=commandPose(s,commandState(s,u,pos,curve),u,course)
    track.course[j]=course+(v.direction<0&&horizontal?180:0)
    for(const k of ['yaw','pan','pitch','roll'])track[k][j]=pose[k]
    track.zoom[j]=Math.log(pose.focal>0?pose.focal:24)
    if((j&1023)===1023)yield
  }
  smoothTrack(track.course,dt,45,.34,true,.65)
  yield
  smoothTrack(track.yaw,dt,72,.18,true)
  yield
  smoothTrack(track.pan,dt,72,.18,true)
  yield
  smoothTrack(track.pitch,dt,50,.16)
  yield
  smoothTrack(track.roll,dt,40,.16)
  yield
  smoothTrack(track.zoom,dt,1.65,.2)
  yield
  return {track,count,dt}
}
function buildViewTrack(v){
  const job=viewTrackSteps(v)
  let part
  do{part=job.next()}while(!part.done)
  return part.value
}
function prepareViewTrack(v){
  if(!v.length||v.viewTrack||v.trackJob||!['chase','fpv'].includes(cameraMode))return
  if(v.length<=60){v.viewTrack=buildViewTrack(v);return}
  const job=v.trackJob=viewTrackSteps(v)
  function buildChunk(){
    if(v!==playback||v.trackJob!==job)return
    const end=performance.now()+3
    do{
      const part=job.next()
      if(part.done){
        v.viewTrack=part.value
        v.trackJob=null
        if(cameraMode==='chase'||cameraMode==='fpv'){
          if(v.running)v.clock=performance.now()
          else queueOrbit()
        }
        return
      }
    }while(performance.now()<end)
    if(window.scheduler?.yield)window.scheduler.yield().then(buildChunk)
    else setTimeout(buildChunk,0)
  }
  setTimeout(buildChunk,0)
}
function viewSample(v,time){
  const {track,count,dt}=v.viewTrack??=buildViewTrack(v)
  const pos=Math.min(count,Math.max(0,(time-v.left)/dt))
  const i=Math.min(count-1,Math.floor(pos))
  const value=a=>a[i]+(a[i+1]-a[i])*(pos-i)
  return {course:signedTurn(value(track.course)),yaw:signedTurn(value(track.yaw)),
    pan:signedTurn(value(track.pan)),pitch:value(track.pitch),roll:value(track.roll),focal:Math.exp(value(track.zoom))}
}
