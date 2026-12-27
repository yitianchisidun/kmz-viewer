// Read only the GeoTIFF index and intersecting compressed tiles. Never send a KMZ or point list.
let partId=0,comparison=null
const pendingParts=new Map()
function receivePart({partId,part}){
  const finish=pendingParts.get(partId)
  if(!finish)return
  if(!part){finish(null);return}
  const raw=atob(part),out=new Uint8Array(raw.length)
  for(let i=0;i<raw.length;i++)out[i]=raw.charCodeAt(i)
  finish(out.buffer)
}
async function readPart(url,tile,start,size,signal){
  signal.throwIfAborted()
  if(!Number.isSafeInteger(start)||start<0||!Number.isSafeInteger(size)||size<1||size>5242880)throw Error('数据块超限')
  if(tile&&window.chrome?.webview){
    return new Promise((resolve,reject)=>{
      const id=++partId
      const cancel=()=>finish(null)
      function finish(bytes){
        pendingParts.delete(id)
        signal.removeEventListener('abort',cancel)
        if(bytes?.byteLength===size)resolve(bytes)
        else reject(Error('地表分块不可用'))
      }
      pendingParts.set(id,finish)
      signal.addEventListener('abort',cancel,{once:true})
      window.chrome.webview.postMessage(['cop',id,tile,start,size].join('|'))
    })
  }
  const range='bytes='+start+'-'+(start+size-1)
  const response=await fetch(url,{headers:{Range:range},signal,credentials:'omit'})
  if(response.status!==206||Number(response.headers.get('Content-Length'))!==size){
    response.body?.cancel()
    throw Error('不支持分块或无数据')
  }
  const data=await response.arrayBuffer()
  if(data.byteLength!==size)throw Error('数据不完整')
  return data
}
async function remoteImage(url,signal,tile=null){
  const header=await readPart(url,tile,0,65536,signal)
  const source={fetch:slices=>Promise.all(slices.map(({offset,length})=>offset+length<=header.byteLength?
    header.slice(offset,offset+length):readPart(url,tile,offset,length,signal)))}
  const tiff=await GeoTIFF.GeoTIFF.fromSource(source)
  return tiff.getImage()
}
// The same interpolation convention is used for both point-sampled grids.
// CNBH represents a cell estimate. Never interpolate it across roof edges.
async function rasterPatch(im,center,radius,project,cell=false){
  const [ox,oy]=im.getOrigin(),[dx,dy]=im.getResolution()
  if(!(dx>0&&dy<0)||im.getSamplesPerPixel()!==1)throw Error('格网格式异常')
  const shift=im.pixelIsArea()&&!cell ? .5 : 0
  const pixel=p=>{
    const [x,y]=project(p)
    return [(x-ox)/dx-shift,(y-oy)/dy-shift]
  }
  const [cx,cy]=pixel(center),x0=Math.max(0,Math.floor(cx)-radius),y0=Math.max(0,Math.floor(cy)-radius)
  const x1=Math.min(im.getWidth(),Math.floor(cx)+radius+2),y1=Math.min(im.getHeight(),Math.floor(cy)+radius+2)
  const w=x1-x0,h=y1-y0
  if(w<2||h<2)throw Error('格网范围未匹配')
  const [z]=await im.readRasters({window:[x0,y0,x1,y1]})
  const missing=im.getGDALNoData()
  const valid=v=>Number.isFinite(v)&&v!==missing&&Math.abs(v)<12000
  return p=>{
    const [a,b]=pixel(p),x=a-x0,y=b-y0
    if(x<0||y<0||x>=w||y>=h)return null
    const i=Math.floor(x),j=Math.floor(y),k=i+j*w
    if(cell)return valid(z[k])&&z[k]>0&&z[k]<=1000?z[k]:null
    if(i+1>=w||j+1>=h)return null
    const tl=z[k],tr=z[k+1],bl=z[k+w],br=z[k+w+1]
    if(!valid(tl)||!valid(tr)||!valid(bl)||!valid(br))return null
    const u=x-i,v=y-j
    return (tl*(1-u)+tr*u)*(1-v)+(bl*(1-u)+br*u)*v
  }
}
async function readSurface(p,signal){
  const x=Math.floor(p.lon),y=Math.floor(p.lat)
  const tile=(y<0?'S':'N')+pad(Math.abs(y))+'_00_'+(x<0?'W':'E')+String(Math.abs(x)).padStart(3,'0')+'_00'
  const key='Copernicus_DSM_COG_10_'+tile+'_DEM'
  const geo=q=>[q.lon,q.lat]
  const [surface,n08]=await Promise.all([
    remoteImage('https://copernicus-dem-30m.s3.amazonaws.com/'+key+'/'+key+'.tif',signal,tile).then(im=>rasterPatch(im,p,160,geo)),
    remoteImage('https://cdn.proj.org/us_nga_egm08_25.tif',signal).then(im=>rasterPatch(im,p,4,geo))
  ])
  const sample=q=>{
    const z=surface(q),n=n08(q)
    return z==null||n==null?null:z+n-geoidHeight(q)
  }
  if(sample(p)==null)throw Error('无有效地表')
  return {kind:'DSM',online:true,datum:'EGM2008',spacing:30,sample,surface,n08,label:'Copernicus GLO-30 · EGM2008 转 EGM96 · 航点周边局部地表'}
}
// WGS84 to the northern UTM zone in the file's EPSG code, not the display basemap.
function utmNorth(p,zone){
  const rad=Math.PI/180,phi=p.lat*rad,s=Math.sin(phi),c=Math.cos(phi),t=Math.tan(phi)
  const a=6378137,e=.0066943799901413165,ep=e/(1-e),n=a/Math.sqrt(1-e*s*s)
  const A=c*(p.lon-(6*zone-183))*rad,T=t*t,C=ep*c*c
  const M=a*((1-e/4-3*e**2/64-5*e**3/256)*phi-(3*e/8+3*e**2/32+45*e**3/1024)*Math.sin(2*phi)+
    (15*e**2/256+45*e**3/1024)*Math.sin(4*phi)-35*e**3/3072*Math.sin(6*phi))
  return [500000+.9996*n*(A+(1-T+C)*A**3/6+(5-18*T+T*T+72*C-58*ep)*A**5/120),
    .9996*(M+n*t*(A*A/2+(5-T+9*C+4*C*C)*A**4/24+(61-58*T+T*T+600*C-330*ep)*A**6/720))]
}
async function readCNBH(p,signal){
  const center=v=>Math.floor(v/2)*2+1
  const key='CNBH10m_X'+center(p.lon)+'Y'+center(p.lat)
  const im=await remoteImage('https://zenodo.org/api/records/7923866/files/'+key+'.tif/content',signal)
  const zone=im.getGeoKeys()?.ProjectedCSTypeGeoKey-32600
  if(!(zone>=1&&zone<=60)||!im.pixelIsArea())throw Error('楼高坐标系未匹配')
  return rasterPatch(im,p,60,q=>utmNorth(q,zone),true)
}
function clearComparison(){
  comparison?.job.abort()
  comparison=null
}
async function compareSources(){
  if(route.demo||localGrid?.online)return
  clearComparison()
  const p=route.points[selected],job=new AbortController()
  const check=comparison={job,p,loading:true,cnLoading:true}
  if(!space)setSpace(true)
  if(mode==='offline'&&!localGrid)changeLayer('aerial')
  updateTerrainRows()
  const signal=AbortSignal.any([job.signal,AbortSignal.timeout(25000)])
  async function read(key,flag,load){
    try{check[key]=await load(p,signal)}
    catch(e){if(!job.signal.aborted)console.warn('高程对照',key,e.message)}
    if(comparison!==check)return
    check[flag]=false
    if(key==='grid'&&check.grid){
      const pts=usableHome()?[route.home,...route.points]:route.points
      check.full=pts.every(q=>check.grid.sample(q)!=null)
    }
    updateTerrainRows()
  }
  await Promise.all([read('grid','loading',readSurface),read('cn','cnLoading',readCNBH)])
}
function switchSurface(){
  const c=comparison
  if(!c?.grid||!c.full||!absoluteMode(route.mode)||localBuildings||localGrid&&!localGrid.online)return
  if(localGrid?.online){
    localGrid=null
    onlineBuildings=c.buildings&&mode!=='offline'
  }else{
    c.buildings=onlineBuildings
    c.previous=new Map(route.points.map(p=>[p,land.mslAt(p)]))
    if(usableHome())c.previous.set(route.home,land.mslAt(route.home))
    onlineBuildings=false
    localGrid=c.grid
  }
  outlineRoof=false
  syncOnlineMenu()
  if(!space)setSpace(true)
  land.reload()
  updateDeparture(departure())
  updateTerrainRows()
}
function comparePanel(p,altitude){
  if(route.demo)return ''
  const c=comparison,active=localGrid?.online
  const loading=c?.loading||c?.cnLoading
  const button=active?'':'<button id="compare" '+(loading?'disabled':'')+'>'+(loading?'读取中…':c?'重新核对':'联网核对')+'</button>'
  const start='<div class="surfaceInfo" id="compareResult"'+(c&&!loading?' data-ready="1"':'')+'><div><b>地表与楼高对照</b>'+button+'</div>'
  if(!c)return '<div class="surfaceLink">'+ico('Building2')+'地表与楼高'+button.replace('id="compare"','id="compare" title="按航点周边读取 Copernicus 地表和中国 10 米楼高格网。'+(mode==='offline'&&!localGrid?'同时打开高德卫星。':'')+'"')+'</div>'
  const h=usableHome()?route.home:null,grid=c.grid,z=grid?.sample(p),hz=h&&grid?.sample(h)
  const prev=q=>active?c.previous.get(q):land.mslAt(q)
  const signed=v=>(v>0?'+':'')+unit(v)
  const gap=(q,value)=>value==null||q==null?'—':signed(value-q)
  let text=start
  if(grid){
    const before=prev(p),ref=homeMSL(),home=h&&prev(h)
    const old=active||!localGrid?'Mapzen':'本地 '+localGrid.kind
    const row=(name,a,b)=>'<span>'+name+'</span><span>'+a+'</span><span>'+b+'</span>'
    text+='<div class="surfaceTable">'+row('海拔 · EGM96',old,'Copernicus')+row('航点下方',unit(before),unit(z))
    if(absoluteMode(p.mode))text+=row('航点高差',gap(before,altitude),gap(z,altitude))
    if(ref!=null)text+=row('起飞点高差',gap(home,ref),gap(hz,ref))
    text+='</div>'
    if(z==null)text+='当前航点超出已读地表范围，请重新核对。'
    else if(!absoluteMode(route.mode))text+='相对或仿地航线仅对照地表。'
    else if(!c.full)text+='当前分块未覆盖全线，仅对照数值。'
    else if(localBuildings||localGrid&&!active)text+='正在使用本地数据，仅对照数值。'
    else text+='<button id="switchDSM" aria-pressed="'+!!active+'">'+(active?'恢复原地形与楼模':'用 Copernicus 显示三维地表')+'</button>'
    text+='<div class="roofSource">高差为航线高度减去同位置的格网高程。约 30 米地表格网可能含树冠和屋顶，切换后不叠加楼模。'+(active?'原地形列为切换前的读数。':'')+'</div>'
  }else text+=c.loading?'正在读取 Copernicus 与 EGM2008…':'Copernicus 或高程基准读取失败，保留原地形。'
  const building=q=>c.cn(q)==null?'无有效值':unit(c.cn(q))
  text+='<div class="cnCheck">'+(c.cn?'CNBH 楼高估值 · 航点 '+building(p)+(h?'，H '+building(h):'')+
    '<div class="roofSource">Wu 等 · 2020 年 · 10 米格网。楼高从地面量起，不能当作楼顶海拔或净空。'+(p!==c.p?'超出范围可重新核对。':'')+'</div>':
    c.cnLoading?'正在读取中国建筑高度…':'CNBH 楼高读取失败或当地无覆盖。')+'</div>'
  return text+'</div>'
}
