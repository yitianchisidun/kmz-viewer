// Standalone command/timing tests, independent of map tiles, the DOM and rendering FPS.
const fs=require('node:fs'),assert=require('node:assert/strict')
const ctx={rad:Math.PI/180}
require('node:vm').runInNewContext(['aircraft','parser','datum','actions','wpml','rules','dynamics','turns','finish','timeline'].map(name=>fs.readFileSync('src/'+name+'.js','utf8')).join('\n;\n'),ctx)
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-7,a+' != '+b)
const stop='toPointAndStopWithDiscontinuityCurvature',pass='toPointAndPassWithContinuityCurvature'
const pts=[170,-170,0].map((yaw,index)=>({index,lat:30,lon:110+index/10000,h:10,mode:'WGS84',segment:index?10:0,speed:5,
  yaw,heading:'smoothTransition',path:'followBadArc',turn:stop,straight:'0',acts:[]}))
const route=ctx.route={points:pts,kind:'WPML'}
const create=()=>ctx.buildSchedule(route,{nodes:[]})
const frame=(plan,t)=>ctx.scheduleFrame(plan,t,0,plan.steps.length-1)
const action=(type,params={},trigger='reachPoint')=>({type,params:type==='gimbalRotate'?{gimbalRotateMode:'absoluteAngle',gimbalPitchRotateEnable:'1',...params}:params,trigger,order:'sequence'})
const hold=t=>action('hover',{hoverTime:String(t)})
let plan=create()
assert.equal(plan.behavior.curves,0)
assert.equal(plan.behavior.stops,3)
assert.equal(plan.time,4)
assert.equal(frame(plan,2).speed,0)
assert.equal(frame(plan,2.00001).speed,5)
near(frame(plan,1).state.yaw,-180)
near(ctx.flightAngle(170,-170,.5,'counterClockwise'),0)
near(ctx.flightAngle(170,-170,.5,'clockwise'),-180)
pts[1].turn=pass
pts[1].straight='1'
pts[1].damping=0
assert.ok(create().behavior.invalidCuts.has(1))
pts[1].damping=4
plan=create()
assert.equal(plan.behavior.invalidCuts.size,0)
assert.equal(frame(plan,2).speed,5)
pts[0].turn='coordinateTurn'
pts[0].damping=6
assert.equal(create().behavior.invalidCuts.size,2)
pts[0].turn=stop
route.previewAccel=2
plan=create()
near(plan.time,6.5)
near(frame(plan,3.25).speed,5)
pts[1].turn='toPointAndStopWithContinuityCurvature'
plan=create()
near(plan.time,4*Math.sqrt(5))
near(frame(plan,1).speed,2)
near(frame(plan,1).u,.1)
near(frame(plan,2*Math.sqrt(5)).speed,0)
near(frame(plan,Math.sqrt(5)).state.yaw,-180)
route.previewAccel=null
pts[1].turn=stop
pts[1].acts=[action('rotateYaw',{aircraftHeading:'70'}),hold(.5),action('takePhoto'),hold(.25)]
pts[1].heading='fixed'
plan=create()
near(plan.time,5.25)
near(plan.events[1][2].start,2.5)
near(frame(plan,2.25).speed,0)
near(frame(plan,2.25).state.yaw,70)
near(frame(plan,3).state.yaw,70)
near(ctx.scheduleRange(plan,1,1).length,1.25)
const total=ctx.timingBreakdown(plan,ctx.scheduleRange(plan,0,2))
near(total.hover,.75)
near(total.photoTime,.5)
assert.equal(total.photos,1)
assert.equal(total.stops,2)
pts[1].acts=[hold(0),hold(-1),{...hold(3),trigger:'unexpected'},{...hold(3),order:'parallel'}]
plan=create()
near(plan.time,4)
assert.ok(plan.events[1].every(e=>e.unresolved))
pts[1].acts=[]
pts[0].acts=[action('gimbalRotate',{gimbalPitchRotateAngle:'-10',gimbalRotateTimeEnable:'0',gimbalRotateTime:'22'}),
  {...action('gimbalEvenlyRotate',{gimbalPitchRotateAngle:'-50',gimbalRollRotateAngle:'15'},'betweenAdjacentPoints'),end:'1'}]
plan=create()
near(plan.time,4)
near(frame(plan,1).state.pitch,-30)
assert.equal(frame(plan,1).state.roll,null)
// A second exposure holds its own focal length until the zoom reset.
const shot=(yaw,pitch,focal)=>[action('rotateYaw',{aircraftHeading:String(yaw)}),
  action('gimbalRotate',{gimbalPitchRotateAngle:String(pitch)}),action('zoom',{focalLength:String(focal)})]
pts[0].yaw=-55
pts[0].acts=[...shot(-55,-19.6,24),hold(.5),action('takePhoto'),hold(.5),
  ...shot(-66.8,-29.1,168),action('takePhoto'),action('zoom',{focalLength:'24'})]
plan=create()
near(plan.time,6)
const photos=plan.events[0].filter(e=>e.a.type==='takePhoto')
near(photos[0].start,.5)
near(photos[1].start,1.5)
const live=frame(plan,1.75)
const pose=ctx.motionPose({live,plan,left:0,right:6,first:0,last:plan.steps.length-1},0)
near(pose.yaw,-66.8)
near(pose.pitch,-29.1)
near(pose.focal,168)
near(frame(plan,2).state.focal,24)
near(frame(plan,2).state.yaw,-66.8)
console.log('PASS: WPML stops, passes, turn limits, yaw paths, sequential hover, seek, acceleration, gimbal sweep, invalid triggers')
const finishRoute={...route,finish:'goHome',drone:'100',speed:5,rth:40}
const home={lat:30,lon:110}
const ctxH={home,firstZ:10,lastZ:20,origin:0,toHome:100,toFirst:100,ground:7}
const planEnd=(r=finishRoute,coords=ctxH)=>ctx.planFinish(r,coords)
const extended=planEnd()
assert.equal(extended.parts.length,3)
near(extended.parts[0].target.z,40)
near(extended.seconds,20/3+100/5+40/2)
const endPlan=ctx.buildSchedule(finishRoute,{nodes:[]},extended)
const full=ctx.scheduleRange(endPlan,0,2)
near(full.length,plan.time+extended.seconds)
near(ctx.timingBreakdown(endPlan,full).ending,extended.seconds)
near(ctx.scheduleRange(endPlan,0,2,false,false).length,plan.time)
near(ctx.scheduleRange(endPlan,0,1).length,ctx.scheduleRange(plan,0,1).length)
assert.equal(frame(endPlan,plan.time+1).step.phase,'返航爬升')
near(frame(endPlan,full.length).speed,0)
near(frame(endPlan,full.length).z,0)
for(const d of [0,4,5,50,50.1]){
  const info=planEnd(finishRoute,{...ctxH,toHome:d})
  assert.equal(info.parts[0].phase,d===0?'返航降落':d<=50?'飞向返航点':'返航爬升')
}
near(planEnd(finishRoute,{...ctxH,lastZ:60}).parts[0].target.z,60)
assert.ok(planEnd(finishRoute,{...ctxH,home:null}).reason)
assert.ok(planEnd({...finishRoute,rth:null}).reason)
assert.equal(planEnd({...finishRoute,finish:'noAction'}).parts.length,0)
assert.equal(planEnd({...finishRoute,finish:'unknown'}).parts.length,0)
const back=planEnd({...finishRoute,finish:'gotoFirstWaypoint'})
assert.equal(back.parts[0].target.p,pts[0])
near(back.seconds,20)
const landing=planEnd({...finishRoute,finish:'autoLand'})
near(landing.seconds,6.5)
assert.ok(planEnd({...finishRoute,finish:'autoLand'},{...ctxH,ground:null}).reason)
console.log('PASS: DJI finishAction, post-action timing, reverse, missing H, short and long RTH, height floor, landing, return to waypoint 1')
const sim={accel:2,jerk:4,yaw:60,gimbal:60,zoom:.4,focus:.25,takePhoto:.2}
for(const d of [.005,.2,1,5,30,350]){
  const profile=ctx.smoothProfile(d,0,0,6,sim)
  near(ctx.sampleSmooth(profile,.5).u,.5)
  const dt=profile.duration/800
  let last=ctx.sampleSmooth(profile,0)
  for(let j=1;j<=800;j++){
    const cur=ctx.sampleSmooth(profile,j/800)
    assert.ok(cur.u>=last.u-1e-7&&cur.speed>=0&&cur.speed<=6+1e-6)
    assert.ok(Math.abs(cur.accel)<=2.000001&&Math.abs(cur.accel-last.accel)<=4*dt+1e-6)
    last=cur
  }
  near(last.speed,0)
}
const cornerPts=pts.map((p,i)=>({...p,lat:30+(i===2?.0001:0),lon:110+Math.min(i,1)*.0001,
  heading:'followWayline',turn:i===1?pass:stop,straight:'1',damping:2,acts:[]}))
ctx.route={points:cornerPts,sim,kind:'WPML',drone:'100'}
const corners=ctx.buildSchedule(ctx.route,{nodes:[]})
assert.equal(corners.fitted,1)
const entry=corners.steps.find(s=>s.flight),exit=corners.steps.filter(s=>s.flight)[1]
near(ctx.curveSample(entry,1).lon,cornerPts[1].lon)
near(ctx.curveSample(entry,1).lat,cornerPts[1].lat)
near(entry.profile.end,exit.profile.start)
assert.ok(exit.profile.start>0)
cornerPts[1].turn='coordinateTurn'
cornerPts[1].damping=2
const arc=ctx.buildSchedule(ctx.route,{nodes:[]}).steps.find(s=>s.flight)
assert.ok(ctx.curveSample(arc,1).lat>cornerPts[1].lat)
// A curved stop hits the fix, visibly bends toward it, reaches zero
// on both sides, and keeps hover timing independent of the turn shape.
const middle=cornerPts[1]
middle.turn='toPointAndStopWithContinuityCurvature'
middle.straight='0'
middle.acts=[hold(1.25)]
const curved=ctx.buildSchedule(ctx.route,{nodes:[]})
const [incoming,outgoing]=curved.steps.filter(s=>s.flight)
assert.equal(curved.fitted,1)
assert.equal(incoming.profile.end,0)
assert.equal(outgoing.profile.start,0)
near(ctx.curveSample(incoming,1).lon,middle.lon)
near(ctx.curveSample(incoming,1).lat,middle.lat)
near(ctx.curveSample(outgoing,0).lat,middle.lat)
assert.ok(ctx.curveSample(incoming,.5).lat<middle.lat)
near(ctx.curveSample(incoming,1).bearing,ctx.curveSample(outgoing,0).bearing)
near(outgoing.start-incoming.start-incoming.duration,1.25)
middle.straight='1'
const tight=ctx.buildSchedule(ctx.route,{nodes:[]}).steps.find(s=>s.flight)
near(ctx.curveSample(tight,.5).lat,middle.lat)
middle.turn=pass
const conflict=ctx.buildSchedule(ctx.route,{nodes:[]})
assert.equal(conflict.fitted,0)
assert.equal(conflict.steps.find(s=>s.flight).profile.end,0)
middle.acts=[]
middle.turn='coordinateTurn'
middle.damping=0
const fallback=ctx.buildSchedule(ctx.route,{nodes:[]})
assert.equal(fallback.fitted,0)
assert.ok(fallback.behavior.invalidCuts.has(1))
middle.turn=pass
assert.equal(ctx.buildSchedule(ctx.route,{nodes:[]}).fitted,0)
// Adjacent bends share their common leg and preserve a local summit.
const zig=cornerPts.map((p,i)=>({...p,turn:i?pass:stop,straight:'0',h:[10,20,15][i]}))
zig.push({...zig[2],index:3,h:14,lon:110.0002,turn:stop})
const mixed=ctx.buildSchedule({...ctx.route,points:zig},{nodes:[]})
assert.equal(mixed.fitted,2)
const paths=mixed.steps.filter(s=>s.flight)
for(const [i,leg] of paths.entries()){
  assert.ok(leg.curve.arc.every((x,j,a)=>!j||x>a[j-1]))
  assert.ok(leg.curve.path.every(p=>p.h<=Math.max(zig[i].h,zig[i+1].h)+1e-6&&p.h>=Math.min(zig[i].h,zig[i+1].h)-1e-6))
  if(i){
    near(paths[i-1].profile.end,leg.profile.start)
    assert.ok(leg.profile.start>0)
  }
}
console.log('PASS: curved stops, hover conflicts, tangent continuity, adjacent bends, altitude bounds, invalid damping')
near(ctx.responseTime(ctx.route,{yaw:170},{yaw:-170},'rotateYaw'),.5)
near(ctx.responseTime(ctx.route,{pitch:-20},{pitch:-80},'gimbalRotate'),1.5)
near(ctx.limitVertical(ctx.route,20,20,10),6)
ctx.route=route
route.sim=sim
plan=create()
const timing=ctx.timingBreakdown(plan,ctx.scheduleRange(plan,0,2))
near(timing.hover,1)
near(timing.camera,1.6)
assert.ok(timing.turning>0&&timing.servo>0)
const oriented=action('orientedShoot',{aircraftHeading:'31.542',gimbalPitchRotateAngle:'-50.6',
  gimbalYawRotateAngle:'31.542',gimbalRollRotateAngle:'0',focalLength:'146.43',payloadLensIndex:'visable,ir'})
route.sim=null
route.drone='100'
pts[0].acts=[...shot(46.543,0,24),action('focus'),oriented,action('gimbalRotate',{gimbalPitchRotateAngle:'-90'})]
plan=create()
near(plan.time,4.5)
for(const t of [0,.25,.4999]){
  const f=frame(plan,t)
  assert.equal(f.step.capture,true)
  near(f.speed,0)
  near(f.state.yaw,31.542)
  near(f.state.pan,31.542)
  near(f.state.pitch,-50.6)
  near(f.state.focal,146.43)
}
near(frame(plan,.5).state.pitch,-90)
route.sim={...sim,takePhoto:0}
near(create().events[0].find(e=>e.capture).duration,0)
route.sim=null
pts[0].acts=[action('takePhoto')]
pts[0].turn=pass
near(create().time,4)
pts[0].turn=stop
pts[0].acts=[{...action('takePhoto',{},'multipleTiming'),param:'1',end:'2'}]
plan=create()
near(plan.time,4)
assert.equal(frame(plan,1.1).triggers[0].count,1)
assert.equal(frame(plan,1.1).triggers[0].flash,true)
console.log('PASS: directed and ordinary photos, custom zero, fly-through, interval triggers')
console.log('PASS: S-curve distance, speed, acceleration and jerk, corner continuity, yaw, pitch, vertical limits and camera response')
// Vertical revisit: a yaw reset after taking the picture matches the
// following climb. Reusing the arrival yaw adds two phantom rotations.
{
  const points=[-148.4,-148.4,0].map((yaw,index)=>({
    index,lat:30,lon:110,segment:0,h:index===1?136.749628:168.140701,mode:'WGS84',
    heading:'smoothTransition',path:'followBadArc',yaw,speed:6,turn:stop,acts:[]
  }))
  const reset=action('rotateYaw',{aircraftHeading:'0',aircraftPathMode:'clockwise'})
  const pitch=x=>action('gimbalRotate',{gimbalPitchRotateAngle:String(x),gimbalPitchRotateEnable:'1'})
  points[1].acts=[pitch(-22.9),action('takePhoto'),hold(10),pitch(0),reset]
  const revisit=ctx.route={kind:'WPML',drone:'100',points}
  const schedule=()=>ctx.buildSchedule(revisit,{nodes:[]})
  for(const settings of [null,{...sim,takePhoto:.5}]){
    revisit.sim=settings
    const plan=schedule(),steps=plan.steps.filter(s=>s.i===1)
    const turn=steps.find(s=>s.a===reset),climb=steps.find(s=>s.flight)
    assert.equal(steps.some(s=>s.align),false)
    near(turn.duration,settings?3.71:0)
    near(frame(plan,plan.events[1][2].start+9).state.yaw,-148.4)
    near(frame(plan,plan.events[1][2].start+9).state.pitch,-22.9)
    for(const f of [0,.75,.25,.999]){
      const live=frame(plan,climb.start+climb.duration*f)
      near(live.state.yaw,0)
      near(live.state.pitch,0)
    }
    near(points[1].yaw,-148.4)
  }
  points[2].yaw=-180
  reset.params.aircraftHeading='180'
  assert.ok(schedule().steps.find(s=>s.flight&&s.i===1).keepYaw)
  points[2].yaw=35
  const other=schedule().steps.find(s=>s.flight&&s.i===1)
  near(other.from.yaw,180)
  near(other.to.yaw,35)
  points[2].yaw=0
  reset.params.aircraftHeading='0'
  reset.trigger='unknown'
  near(schedule().steps.find(s=>s.flight&&s.i===1).from.yaw,-148.4)
}
console.log('PASS: post-photo yaw reset, vertical climb, seek, equivalent heading and unsupported trigger')
{
  const point=(index,acts=[])=>({index,h:5,lat:30,lon:100,segment:10,turn:stop,heading:'smoothTransition',path:'followBadArc',yaw:30,speed:5,acts,mode:'WGS84'})
  const mission=ctx.route={drone:'100',kind:'WPML',points:[point(0),point(1),point(2)],speed:7,initial:[action('zoom',{focalLength:'50'})]}
  const build=()=>ctx.buildSchedule(mission,{nodes:[]})
  const capture=action('takePhoto',{payloadLensIndex:'ir,wide',useGlobalPayloadLensIndex:'0'})
  assert.match(ctx.photoLensProblem(mission,capture),/M4TD/)
  assert.equal(ctx.photoLensProblem(mission,{...capture,type:'orientedShoot'}),'')
  capture.params.useGlobalPayloadLensIndex='1'
  assert.equal(ctx.photoLensProblem(mission,capture),'')
  const start=mission.points[0]
  start.acts=[action('takePhoto'),action('rotateYaw',{aircraftHeading:'200'}),action('zoom',{focalLength:'-3'}),
    action('gimbalRotate',{gimbalRotateMode:'relativeAngle',gimbalPitchRotateAngle:'-20'}),
    action('gimbalRotate',{gimbalPitchRotateEnable:'0',gimbalPitchRotateAngle:'-45',gimbalRotateTimeEnable:'1',gimbalRotateTime:'9'}),
    action('gimbalRotate',{gimbalPitchRotateAngle:'-10',gimbalYawRotateEnable:'1',gimbalYawRotateAngle:'70'}),
    {...hold(10),start:'',end:''},{...hold(15),trigger:''},{...hold(20),order:''}]
  const first=build()
  near(first.time,4.5)
  assert.ok(first.events[0][0].a.initial)
  near(first.events[0][1].from.focal,50)
  const departure=first.steps.find(s=>s.flight).from
  near(departure.yaw,30)
  near(departure.pitch,-10)
  assert.equal(departure.pan,null)
  near(departure.focal,50)
  assert.ok(ctx.auditWPML(mission).some(x=>x.field==='gimbalHeadingYawBase'&&x.points.has(1)))
  start.acts=[{...hold(2),start:'1',end:'1'}]
  near(build().events[1][0].duration,2)
  mission.points[2].index=1
  assert.equal(build().events[1].length,0)
  mission.points[2].index=2
  start.speed=20
  near(build().steps.find(s=>s.flight).speed,7)
  mission.speed=0
  near(build().steps.find(s=>s.flight).speed,5)
  assert.ok(ctx.actionProblem(mission,{...oriented,params:{...oriented.params,gimbalYawRotateAngle:'0'}}))
  assert.ok(ctx.planFinish({...finishRoute,rth:1},ctxH).reason)
  start.acts=[{...action('takePhoto',{},'multipleDistance'),param:'3',start:'0',end:'2'}]
  const interval=build()
  assert.equal(frame(interval,1.3).triggers[0].count,2)
  assert.equal(frame(interval,3.7).triggers[0].count,6)
  start.acts=[action('rotateYaw',{aircraftHeading:'-20',aircraftPathMode:'clockwise'})]
  assert.equal(build().events[0][1].path,undefined)
  mission.drone='60'
  assert.equal(build().events[0][1].path,'clockwise')
  start.acts=[]
  start.heading='towardPOI'
  start.poi='30.01,100,0'
  near(frame(build(),.5).state.yaw,0)
  console.log('PASS: WPML review, initial actions, disabled axes, invalid parameters, group indices, yaw applicability, POI, interval distance and speed fallback')
}
{
  const pick=(type,sub,backup={})=>ctx.resolveAircraft({type,sub},backup)
  const fallback=pick('','')
  assert.equal(fallback.aircraft.defaulted,true)
  assert.equal(fallback.aircraft.name,'M4TD')
  assert.equal(fallback.drone,'100')
  assert.equal(fallback.sub,'1')
  near(ctx.limitVertical(fallback,15,15,15),6)
  assert.equal(ctx.aircraftLimits(fallback).yaw,200)
  assert.equal(pick('91','',{type:'100',sub:'1'}).sub,'')
  assert.equal(pick('91','',{type:'91',sub:'0'}).aircraft.name,'M3D')
  assert.equal(pick('100','0',{type:'91',sub:'1'}).aircraft.name,'M4D')
  assert.equal(pick('999','1').aircraft.known,false)
  assert.equal(ctx.aircraftLimits(pick('999','1')),undefined)
  near(ctx.limitVertical(pick('60','0'),10,-10,12),4)
  near(ctx.limitVertical(pick('60','0'),10,10,12),5)
  near(ctx.limitVertical(pick('89','0'),10,-10,12),5)
  near(ctx.limitVertical(pick('99','0'),10,10,12),10)
  for(const type of ['91','100']){
    for(const sub of ['0','1']){
      const {aircraft:a}=pick(type,sub)
      assert.ok(a.known)
      near(ctx.lensAngle(a.lenses,24),sub==='1'?82:84)
      near(ctx.lensAngle(a.lenses,type==='91'?162:168),15)
      if(type==='100')near(ctx.lensAngle(a.lenses,70),35)
    }
  }
  assert.equal(ctx.aircraftLimits(pick('91','0')).yaw,250)
  assert.equal(ctx.aircraftLimits(pick('130','0')).yaw,75)
  const overPitch=sub=>ctx.auditWPML({...pick('100',sub),points:[{...pts[0],acts:[],pitchTarget:80}]}).some(x=>x.source==='D3')
  assert.equal(overPitch('0'),true)
  assert.equal(overPitch('1'),false)
  console.log('PASS: aircraft identification, family-safe fallback, M4TD defaults, vertical speed and optical presets')
}
