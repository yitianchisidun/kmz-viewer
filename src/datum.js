function readGrid(encoded){
  const bytes=fflate.unzlibSync(Uint8Array.from(atob(encoded),c=>c.charCodeAt(0)))
  return new Int16Array(bytes.buffer,bytes.byteOffset,bytes.byteLength/2)
}
// NGA EGM96 15' geoid undulation in centimeters, north to south from -180°.
let geoid
function geoidHeight({lon,lat}){
  if(!geoid){
    geoid=readGrid(grids[0])
    for(let i=1440;i<geoid.length;i++)geoid[i]+=geoid[i-1440]
    for(let i=1;i<geoid.length;i++)if(i%1440)geoid[i]+=geoid[i-1]
  }
  const x=((lon+180)*4)%1440,y=(90-lat)*4,i=Math.floor(x),j=Math.min(719,Math.floor(y))
  const blend=row=>(1-(x-i))*geoid[row*1440+i]+(x-i)*geoid[row*1440+(i+1)%1440]
  return (blend(j)*(1-(y-j))+blend(j+1)*(y-j))/100
}
const absoluteMode=m=>['WGS84','EGM96','absolute'].includes(m)
const followsGround=m=>['aboveGroundLevel','realTimeFollowSurface','relativeToGround'].includes(m)
const absoluteAltitude=p=>p.mode==='WGS84'?p.h-geoidHeight(p):p.h
function homeMSL(){
  return usableHome() && route.home.alt!=null?route.home.alt-geoidHeight(route.home):null
}
// Return height in the same scene datum used for the vertices, before subtracting base.
function sceneHeight(p,terrain){
  if(absoluteMode(p.mode))return absoluteAltitude(p)
  if(followsGround(p.mode))return (terrain??0)+p.h
  return p.h
}
// DJI template.kml calls takeOffRefPointAGLHeight an altitude corresponding
// to the ellipsoid height. It must never be added to terrain.
function referenceHeight(){
  return usableHome()?homeMSL()??route.agl??null:null
}
function sceneZero(ground){
  if(absoluteMode(route.mode))return 0
  if(usableHome()&&(relative()||followsGround(route.mode)))return referenceHeight()
  return ground
}
function groundFrame(msl,zero){
  return msl==null||zero==null?null:msl-zero
}
function groundComparable(){
  return absoluteMode(route.mode)||followsGround(route.mode)||(relative()&&usableHome())
}
function heightInfo(p,ref=referenceHeight()){
  const msl=land.mslAt(p)??localGrid?.sample(p)??null
  let altitude=null,aboveHome=null,clearance=null
  if(p.h!=null){
    if(absoluteMode(p.mode))altitude=absoluteAltitude(p)
    if(p.mode==='relativeToStartPoint'){
      aboveHome=p.h
      if(ref!=null)altitude=ref+p.h
    }
    if(followsGround(p.mode)&&msl!=null)altitude=msl+p.h
    if(altitude!=null){
      if(ref!=null&&aboveHome==null)aboveHome=altitude-ref
      if(msl!=null)clearance=altitude-msl
    }
  }
  return {msl,altitude,aboveHome,clearance}
}
function terrainProfile(points,lead=0){
  if(!groundComparable()||followsGround(route.mode)||!land.offset()||!(route.distance+lead))return []
  const result=[]
  let move=true
  for(let i=0;i<points.length;i++){
    const b=points[i],a=points[i-1]||(lead?{...route.home,dist:-lead}:b)
    const segment=i?b.segment:lead
    const count=Math.max(1,Math.ceil(600*segment/(route.distance+lead)))
    for(let n=1;n<=count;n++){
      const t=n/count
      const p={lat:a.lat+(b.lat-a.lat)*t,lon:a.lon+(b.lon-a.lon)*t}
      const z=land.heightAt(p)
      if(z==null){move=true;continue}
      result.push({d:a.dist+t*segment,z:route.mode==='WGS84'?z+geoidHeight(p):z,move})
      move=false
    }
  }
  return result
}

// One set of vertices for the map, profile and takeoff summary. All z values
// use the same datum as sceneHeight. H and waypoint 1 have different geoid offsets.
function departure(external=null){
  const {fly,safe,drone}=route,first=route.points[0],home=external||route.home
  const missing=reason=>({reason,nodes:[]})
  if(!external&&!usableHome())return missing('文件缺少参考起飞位置，无法绘制起飞段')
  if(!['safely','pointToPoint'].includes(fly))return missing('未识别飞向首航点模式，仅标示位置')
  if(!canElevate()||!(absoluteMode(route.mode)||relative()||followsGround(route.mode)))return missing('首航点高度基准无法比较')
  const terrain=land.heightAt(first)
  if(followsGround(route.mode)&&terrain==null)return missing('仿地航线需要首点地形数据')
  const estimate=!!external||homeMSL()==null&&!relative()
  const origin=absoluteMode(route.mode)?external?external.alt-geoidHeight(external):referenceHeight():0
  if(origin==null)return missing('缺少起飞点高程，无法换算起飞段')
  const target=sceneHeight(first,terrain)
  // WPML distinguishes the legacy M300 (type 60) from the security-height rule.
  if(drone!=='60'&&!validSafeHeight(safe))return missing('缺少有效的安全起飞高度，仅标示位置')
  const minimum=origin+(drone==='60'?0:safe)
  const direct=fly==='pointToPoint'
  const top=direct?minimum:Math.max(minimum,target)
  const arrival=direct&&drone==='60'?target:Math.max(top,target)
  const nodes=[{home:true,z:origin},{home:true,z:top},{home:false,z:arrival},{home:false,z:target}]
  const distance=L.latLng(home.lat,home.lon).distanceTo([first.lat,first.lon])
  const parts=[]
  if(top>origin)parts.push('垂直爬升 '+fmt(top-origin)+' m')
  if(distance>.01)parts.push(Math.abs(arrival-top)<.005?'平飞至首点'+(arrival>target?'上方':''):'斜飞至首点')
  else if(arrival!==top)parts.push('垂直调整至首点')
  if(arrival>target)parts.push('下降 '+fmt(arrival-target)+' m')
  return {origin,target,top,arrival,estimate,distance,nodes,homePoint:home,summary:parts.join(' → ')||'起飞点与首航点重合'}
}
