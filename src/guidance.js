// Clip in homogeneous coordinates. An endpoint behind the lens must not flip the
// entire route across the display, even when zoomed in or facing straight down.
function clipGuide(a,b,near=0){
  let from=0,to=1
  if(a.w<near&&b.w<near)return null
  if(a.w<near)from=(near-a.w)/(b.w-a.w)
  if(b.w<near)to=(a.w-near)/(a.w-b.w)
  for(const k of ['x','y','z'])for(const sign of [1,-1]){
    const p=a.w+sign*a[k],q=b.w+sign*b[k]
    if(p<0&&q<0)return null
    if(p<0)from=Math.max(from,p/(p-q))
    if(q<0)to=Math.min(to,p/(p-q))
  }
  if(from>to)return null
  function endpoint(t){
    const w=a.w+(b.w-a.w)*t
    return [(a.x+(b.x-a.x)*t)/w,(a.y+(b.y-a.y)*t)/w]
  }
  return [endpoint(from),endpoint(to)]
}
function guideLeg(v){
  const {i,step,u}=v.live
  if(step.launch)return {start:-1,target:0,dir:1}
  const dir=v.direction
  const start=dir<0&&step.flight&&u>0?i+1:i
  return {start,target:start===v.end?start:start+dir,dir}
}
function guidePath(v,point,z,meters){
  const {start,target,dir}=guideLeg(v)
  const {flight}=routeGeometry()
  const {step}=v.live
  const path=[]
  const vertex=(p,y,id,order)=>({x:(p.x-point.x)/meters,y:y-z,d:(p.y-point.y)/meters,id,order})
  if(step.ending){
    path.push(vertex(rawPosition(step.origin.p),step.origin.z,null,-1),vertex(point,z,null,0))
    for(let j=step.slot;j<=v.last;j++){
      const leg=v.plan.steps[j]
      path.push(vertex(rawPosition(leg.target.p),leg.target.z,j===step.slot?step.targetId:null,j-step.slot+1))
    }
    return {path,next:path[2],start,target,dir,arrived:v.pos>=v.length,radius:Math.max(12,step.span*1.25),ending:step.phase}
  }
  if(step.launch){
    const atHome=rawPosition(v.plan.entry.homePoint)
    path.push(vertex(atHome,v.plan.steps[0].origin.z,'H',-1))
    path.push(vertex(point,z,null,0))
    for(let j=step.slot;j<v.plan.at[0];j++){
      const n=v.plan.steps[j].target
      if(j+1<v.plan.at[0])path.push(vertex(n.home?atHome:rawScene[0],n.z,null,.5))
    }
  }
  for(let k=step.launch?1:-4;k<=10;k++){
    const i=start+k*dir
    if(!step.launch&&k===1){
      path.push(vertex(point,z,null,0))
      if(step.curve&&v.live.curve){
        const pts=step.curve.path,hi=v.live.curve.hi
        for(let j=dir>0?hi:hi-1;j>0&&j<pts.length-1;j+=dir)
          path.push(vertex(rawPosition(pts[j]),sceneHeight(pts[j]),null,.5))
        const end=dir>0?pts.at(-1):pts[0]
        path.push(vertex(rawPosition(end),sceneHeight(end),i+1,1))
        continue
      }
    }
    if(i<v.min||i>v.max||flight?.[i]==null)continue
    path.push(vertex(rawScene[i],flight[i],i+1,k))
  }
  const next=path.find(p=>p.id===target+1)
  const span=route.points[v.max].dist-route.points[v.min].dist
  const radius=Math.max(10,span*2/Math.max(1,v.max-v.min))
  return {path,next,start,target,dir,arrived:start===target,launch:step.launch,radius}
}
function targetDirection(next,bearing){
  if(Math.hypot(next.x,next.d)<.15)return Math.abs(next.y)<.15?'已到达':next.y>0?'正上方':'正下方'
  const delta=signedTurn(Math.atan2(next.x,-next.d)/rad-bearing)
  const d=Math.round(Math.abs(delta))
  if(d<6)return '正前方'
  if(d>174)return '正后方'
  return (delta<0?'左':'右')+(d<80?'前方':d>100?'后方':'侧')+' '+d+'°'
}
function paintGuidance(hud,w,h,cam,guide,inset){
  const layer=$('guideLines')
  if(layer.width!==hud.canvas.width||layer.height!==hud.canvas.height){
    layer.width=hud.canvas.width;layer.height=hud.canvas.height
  }
  let g=layer.getContext('2d')
  g.setTransform(hud.getTransform())
  g.clearRect(0,0,w,h)
  const {path,next,start,target,arrived}=guide
  if(!next)return
  // The aircraft centre and the camera lens are offset by centimetres. Drawing
  // through that gap sends an otherwise short line across the entire viewport.
  const near=cameraMode==='fpv' ? .65 : 0
  const m=cam.matrix
  const toPixel=([x,y])=>[(1+x)*w/2,(1-y)*h/2]
  for(const p of path){
    const dot=j=>m[j]*p.x+m[j+4]*p.y+m[j+8]*p.d+m[j+12]
    p.clip={x:dot(0),y:dot(1),z:dot(2),w:dot(3)}
    if(p.clip.w>(p===next ? .1 : near)&&Math.abs(p.clip.z)<=p.clip.w)p.pixel=toPixel([p.clip.x/p.clip.w,p.clip.y/p.clip.w])
  }
  g.save()
  g.lineJoin='round';g.lineCap='round'
  const gold='#ffcd43',blue='#51bcff',dark='#10273e'
  const stroke=(color,width)=>{g.strokeStyle=color;g.lineWidth=width;g.stroke()}
  const dot=(x,y,r,color)=>{g.fillStyle=color;g.beginPath();g.arc(x,y,r,0,Math.PI*2);g.fill()}
  const traffic=(x,y,angle,color)=>{
    g.save();g.translate(x,y);g.rotate(angle)
    g.beginPath();g.moveTo(-5,-6);g.lineTo(3,0);g.lineTo(-5,6)
    stroke(dark,5);stroke(color,2.8);g.restore()
  }
  // Context legs sit behind the active leg. Never connect unrelated range ends.
  let activeLength=0
  g.beginPath();g.rect(0,0,w,h)
  if(h>=350&&w>=680)g.roundRect(w/2-145,0,290,94,6)
  g.clip('evenodd')
  for(const active of [false,true])for(let j=1;j<path.length;j++){
    const a=path[j-1],b=path[j]
    if((b.order>0&&b.order<=1)!==active)continue
    const clipped=clipGuide(a.clip,b.clip,near)
    if(!clipped)continue
    const [x,y]=toPixel(clipped[0]),[x2,y2]=toPixel(clipped[1])
    const dx=x2-x,dy=y2-y,length=Math.hypot(dx,dy)
    if(length<1)continue
    if(active)activeLength+=length
    const past=b.order<=0
    g.globalAlpha=active?1:past ? .62 : .86
    g.setLineDash(past?[5,6]:[])
    g.beginPath();g.moveTo(x,y);g.lineTo(x2,y2)
    stroke('#0b2439dc',active?7:5);stroke(active?gold:past?'#e1edfb':blue,active?4:2.6)
    g.setLineDash([])
    if(!past&&length>52){
      const n=Math.ceil(length/155)
      for(let k=0;k<n;k++)traffic(x+dx*(k+.5)/n,y+dy*(k+.5)/n,Math.atan2(dy,dx),active?gold:'white')
    }
  }
  g.restore()
  g=hud
  g.save()
  g.lineJoin='round';g.lineCap='round'
  const big=h>=350&&w>=680
  const top=big?132:Math.min(85,h*.33),bottom=h-(w<790&&h>380?109:78)
  const right=inset?w-inset-38:w-20
  const blocked=(x,y,r)=>x<r+7||x>w-r-7||y<r+8||y>h-55-r||
    (y<top&&Math.abs(x-w/2)<155+r)||(x<155+r&&y<94+r)||(x>w-64-r&&y<59+r)||
    (big&&x<116+r&&Math.abs(y-h/2)<75+r)||(inset&&x>right-r&&y<76+inset+r)
  const used=[]
  const aircraft=cameraMode==='chase'?cam.project(0,0,0):null
  if(cameraMode==='chase'&&aircraft)used.push([aircraft.x,aircraft.y,35])
  const badge=(x,y,id,active,past)=>{
    const radius=(active?14:11)+Math.max(0,String(id).length-2)*3
    dot(x,y,radius+2,'#0c273edb');dot(x,y,radius,active?gold:past?'#d4e2ef':'#0675cc')
    g.fillStyle=active||past?dark:'white'
    g.font='bold '+(active?13:12)+'px Segoe UI';g.textAlign='center';g.textBaseline='middle'
    g.fillText(String(id),x,y)
    used.push([x,y,radius])
  }
  const distance=Math.hypot(next.x,next.y,next.d)
  const label=arrived?'区间终点':fmt(distance,1)+' m'
  const screen=next.pixel
  let visible=screen&&!blocked(...screen,18)
  if(visible&&aircraft&&cameraMode==='chase'&&Math.hypot(screen[0]-aircraft.x,screen[1]-aircraft.y)<40)visible=false
  let x,y
  if(visible){
    ;[x,y]=screen
  }else{
    // An offscreen pointer is directional only, never a fabricated map position.
    const c=next.clip
    let dx=c.x*w,dy=-c.y*h
    if(Math.hypot(next.x,next.d)<.15&&Math.abs(next.y)>.15){dx=0;dy=-Math.sign(next.y)}
    if(c.w<0&&Math.abs(dx)<1e-4&&Math.abs(dy)<1e-4)dy=1
    const angle=Math.atan2(dy,dx)
    const centerX=w/2,centerY=h/2
    const rx=dx<0?(big?160:57):inset&&dy<=0?inset+72:61
    const k=Math.min(Math.max(25,centerX-rx)/Math.max(.001,Math.abs(dx)),
      Math.max(25,dy<0?centerY-top:bottom-centerY)/Math.max(.001,Math.abs(dy)))
    x=centerX+dx*k;y=centerY+dy*k
    if(inset&&x>right-46&&y<inset+108)x=right-46
    if(arrived||distance<.15){x=centerX;y=bottom}
    else{
      const ox=aircraft?.x??centerX,oy=aircraft?.y??centerY
      const ax=x-ox,ay=y-oy,len=Math.hypot(ax,ay)
      if(len>70&&activeLength<32){
        const gap=cameraMode==='chase'?Math.min(58,len*.38):27
        g.beginPath();g.moveTo(ox+gap*ax/len,oy+gap*ay/len);g.lineTo(x,y)
        g.setLineDash([7,6]);stroke('#143044c9',4.5);stroke(gold,2.3);g.setLineDash([])
      }
      if(distance>.15)traffic(x+23*Math.cos(angle),y+23*Math.sin(angle),angle,gold)
    }
  }
  const direction=targetDirection(next,cam.yaw)
  const caption=(!visible&&!arrived?direction+' · ':'')+label
  g.font='600 12px Segoe UI'
  const width=g.measureText(caption).width+15
  const cx=Math.max(width/2+5,Math.min(w-width/2-5,x))
  const cy=y>bottom-18||(!visible&&y>h/2)?y-34:y+34
  g.fillStyle='#10243ae8';g.beginPath();g.roundRect(cx-width/2,cy-11,width,22,6);g.fill()
  g.fillStyle=gold;g.textAlign='center';g.textBaseline='middle';g.fillText(caption,cx,cy)
  used.push([cx,cy,width/2])
  badge(x,y,next.id,true,false)
  for(const p of path.filter(q=>q.id!=null&&q!==next&&q.pixel).sort((a,b)=>Math.abs(a.order)-Math.abs(b.order))){
    const [u,v]=p.pixel
    if(blocked(u,v,15)||used.some(([a,b,r])=>Math.hypot(a-u,b-v)<r+18))continue
    badge(u,v,p.id,false,p.order<=0)
  }
  g.restore()
}
function paintGuideInset(g,w,size,guide,bearing,yaw){
  const {path,start,target,next,arrived}=guide
  if(!size||!next)return
  g.save()
  const cx=w-size/2-15,cy=63+size/2
  g.translate(cx,cy)
  const r=size/2
  g.beginPath();g.roundRect(-r,-r,size,size,10);g.clip()
  g.fillStyle='#0b2439e6';g.fillRect(-r,-r,size,size)
  g.strokeStyle='#a3bddd30';g.lineWidth=1
  g.beginPath()
  for(let i=-3;i<=3;i++){
    g.moveTo(i*22,-r);g.lineTo(i*22,r);g.moveTo(-r,i*22);g.lineTo(r,i*22)
  }
  g.stroke()
  // Keep scale constant across short inspection legs. Screen up is the view,
  // with north and the aircraft drawn independently in this same frame.
  const scale=(r-17)/guide.radius,cos=Math.cos(bearing*rad),sin=Math.sin(bearing*rad)
  const xy=p=>[(p.x*cos+p.d*sin)*scale,(p.d*cos-p.x*sin)*scale]
  g.translate(0,-9)
  g.fillStyle='#ffd78154'
  g.beginPath();g.moveTo(0,0);g.lineTo(-r*.42,10-r);g.lineTo(r*.42,10-r);g.fill()
  for(let j=1;j<path.length;j++){
    const a=path[j-1],b=path[j]
    g.beginPath();g.moveTo(...xy(a));g.lineTo(...xy(b))
    g.lineWidth=b.order===1?3:2
    g.strokeStyle=b.order<=0?'#b9cadd':b.order<=1?'#ffce50':'#68bdff';g.stroke()
  }
  g.textAlign='center';g.textBaseline='middle';g.font='bold 11px Segoe UI'
  const nx=-(r-21)*sin,ny=-(r-21)*cos
  g.fillStyle='#e95552';g.beginPath();g.arc(nx,ny,9,0,Math.PI*2);g.fill()
  g.fillStyle='#fff';g.fillText('北',nx,ny)
  const occupied=[[0,0],[nx,ny]]
  for(const p of [next,...path]){
    if(p.id==null)continue
    const [x,y]=xy(p)
    if(Math.abs(x)>r-12||Math.abs(y)>r-22||occupied.some(([u,v])=>Math.hypot(x-u,y-v)<22))continue
    occupied.push([x,y])
    g.fillStyle=p===next?'#ffce50':'#1463ae';g.beginPath();g.arc(x,y,String(p.id).length>2?12:10,0,Math.PI*2);g.fill()
    g.fillStyle=p===next?'#112b40':'white';g.fillText(String(p.id),x,y)
  }
  g.save()
  g.rotate((yaw-bearing)*rad)
  g.fillStyle='#3df1c4';g.beginPath();g.moveTo(0,-11);g.lineTo(7,7);g.lineTo(0,4);g.lineTo(-7,7);g.closePath();g.fill()
  g.restore()
  g.translate(0,9)
  g.fillStyle='#0d2239e6';g.fillRect(-r,r-20,size,20)
  g.fillStyle='#ffda72'
  const title=guide.ending||(start<0?'H':start+1)+' → '+(target+1)
  g.fillText(arrived?'终点 '+next.id:title+'   '+(Math.abs(next.y)<.05?'平飞':(next.y>0?'↑':'↓')+fmt(Math.abs(next.y),1)+' m'),0,r-10)
  g.restore()
}
