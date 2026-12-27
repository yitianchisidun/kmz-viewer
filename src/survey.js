// Local files are read only for this route. All sample values returned here are EGM96 metres.
let parkPack,localGrid,localBuildings,importKind,surveyRevision=0
const survey=$('survey'),surveyInput=$('surveyInput')
function resetSurvey(){
  clearComparison()
  roofOverrides.clear()
  $('roofEdit').close()
  onlineBuildings=false
  onlineSector=null
  surveyRevision++
  survey.close()
  localGrid=localBuildings=null
  $('zDatum').value=''
}
function openSurvey(){
  $('menu').hidden=true
  $('surveyError').textContent=''
  $('parkData').hidden=!parkPack||![...route.points,route.home].some(p=>p&&p.lon>118.909&&p.lon<118.929&&p.lat>32.022&&p.lat<32.041)
  $('surveyState').textContent=[localGrid?.label,localBuildings?.label].filter(Boolean).join(' · ')||'当前未加载本地数据。文件仅在本机读取。'
  $('removeSurvey').disabled=!localGrid&&!localBuildings
  showPanel(survey)
}
async function readElevation(buffer,kind,datum,name){
  if(!datum)throw Error('请先选择高程基准')
  if(kind==='DSM'&&!absoluteMode(route.mode))throw Error('地表不能代替起飞机场或仿地参考面。DSM 仅支持绝对高度航线。')
  const tiff=await GeoTIFF.fromArrayBuffer(buffer),im=await tiff.getImage()
  const keys=im.getGeoKeys(),dir=im.getFileDirectory()
  if(keys?.GeographicTypeGeoKey!==4326||keys.ProjectedCSTypeGeoKey||dir.getValue('ModelTransformation'))
    throw Error('只支持北向 EPSG:4326 栅格。请先重投影，切勿仅修改坐标系标签。')
  const vertical=keys.VerticalCSTypeGeoKey
  if((vertical&&vertical!==(datum==='EGM96'?5773:4979))||(keys.VerticalUnitsGeoKey&&keys.VerticalUnitsGeoKey!==9001))
    throw Error('文件垂直基准或单位不符，请先转换高程。')
  const [ox,oy]=im.getOrigin(),[dx,dy]=im.getResolution(),w=im.getWidth(),h=im.getHeight()
  const tie=dir.getValue('ModelTiepoint')
  if(!(dx>0&&dy<0)||tie[0]||tie[1]||im.getSamplesPerPixel()!==1||w<2||h<2||w*h>25000000)
    throw Error('需要正北向单波段高程，最多 2500 万像元。大文件请先裁剪到航线附近。')
  if(![1,2].includes(keys.GTRasterTypeGeoKey))throw Error('缺少栅格像元定位方式，无法核对像元中心')
  const shift=im.pixelIsArea() ? .5 : 0
  const x0=ox+shift*dx,y0=oy+shift*dy
  const nodata=im.getGDALNoData(),[z]=await im.readRasters()
  function sample(p){
    const x=(p.lon-x0)/dx,y=(p.lat-y0)/dy
    if(x<0||y<0||x>w-1||y>h-1)return null
    const i=Math.min(w-2,Math.floor(x)),j=Math.min(h-2,Math.floor(y)),k=i+j*w
    const a=z[k],b=z[k+1],c=z[k+w],d=z[k+w+1]
    if(a===nodata||b===nodata||c===nodata||d===nodata||!Number.isFinite(a+b+c+d))return null
    const u=x-i,v=y-j,value=(a*(1-u)+b*u)*(1-v)+(c*(1-u)+d*u)*v
    if(value< -12000||value>12000)return null
    return datum==='WGS84'?value-geoidHeight(p):value
  }
  const pts=usableHome()?[route.home,...route.points]:route.points
  const covered=pts.filter(p=>sample(p)!=null).length
  if(!covered)throw Error('栅格在航点及起飞点处均无有效值，请检查范围与坐标。')
  const spacing=fmt(Math.max(dx*111320*Math.cos(pts[0].lat*Math.PI/180),-dy*111320),2)
  return {kind,datum,spacing,sample,label:name+' · '+datum+' · '+covered+'/'+pts.length+' 点覆盖'}
}
function readModels(input,name,park=false,online=null){
  const json=online?{features:online}:JSON.parse(new TextDecoder().decode(input))
  if(!Array.isArray(json.features)||json.features.length>30000)throw Error('请选择最多 3 万条要素的 GeoJSON FeatureCollection')
  park=park||String(json.credit||'').includes('GlobalBuildingAtlas')
  const items=[]
  let vertices=0
  for(const f of json.features){
    const g=f.geometry,height=num(f.properties?.height)
    if(!g||!(height>0&&height<=1000))continue
    for(const poly of g.type==='Polygon'?[g.coordinates]:g.type==='MultiPolygon'?g.coordinates:[]){
      const rings=poly.map(r=>r.slice(0,-1).map(([lon,lat])=>{
        if(++vertices>400000||r.length>12000||!Number.isFinite(lon)||!Number.isFinite(lat)||!coordOK(lat,lon))throw Error('请检查经纬度或简化建筑轮廓')
        return map.project([lat,lon],18)
      }))
      if(rings.length&&rings.every(r=>r.length>=3))items.push({rings,height,low:0,source:park?'GBA':'本地 GeoJSON',bounds:L.bounds(rings[0])})
    }
  }
  if(!items.length)throw Error('未找到带有效 height 米值的建筑面')
  const area=L.latLngBounds(route.points.map(p=>[p.lat,p.lon]))
  if(usableHome())area.extend([route.home.lat,route.home.lon])
  const bounds=L.bounds(map.project(area.getNorthWest(),18),map.project(area.getSouthEast(),18))
  const margin=L.point(1200,1200)
  if(!online&&!items.some(b=>b.bounds.intersects(L.bounds(bounds.min.subtract(margin),bounds.max.add(margin)))))throw Error('航线附近未匹配到建筑')
  return {items,park,label:name+' · '+items.length+' 个建筑体'}
}
// Use only roofs present in the rendered mesh. Holes are courtyards.
function footprintDistance(q,rings){
  let inside=false,nearest=Infinity
  for(const ring of rings){
    for(let i=0,j=ring.length-1;i<ring.length;j=i++){
      const a=ring[j],b=ring[i],dx=b.x-a.x,dy=b.y-a.y
      if((a.y>q.y)!==(b.y>q.y)&&q.x<a.x+dx*(q.y-a.y)/dy)inside=!inside
      const u=q.x-a.x,v=q.y-a.y
      const t=Math.max(0,Math.min(1,(u*dx+v*dy)/(dx*dx+dy*dy||1)))
      nearest=Math.min(nearest,(u-t*dx)**2+(v-t*dy)**2)
    }
  }
  return inside?0:Math.sqrt(nearest)
}
function buildingAt(p){
  const mesh=land.surface()
  if(!p||!mesh?.roofs?.length||mesh.park)return null
  if(mesh.roofHits.has(p))return mesh.roofHits.get(p)
  const q=map.project([p.lat,p.lon],18),ppm=metersToPixels(p.lat,18)
  let hit=null,radius=100*ppm
  for(const roof of mesh.roofs){
    const {bounds,rings,height,source}=roof.building
    const {min,max}=bounds
    if(q.x<min.x-radius||q.x>max.x+radius||q.y<min.y-radius||q.y>max.y+radius)continue
    const d=footprintDistance(q,rings)
    if(d>radius||d===radius&&hit&&hit.top>=roof.top)continue
    radius=d
    hit={...roof,originalHeight:height,source:source||'OpenFreeMap',distance:d/ppm,inside:d===0,
      altitude:mesh.hasTerrain?mesh.datum+mesh.zero+roof.top:null}
  }
  mesh.roofHits.set(p,hit)
  return hit
}
async function applySurvey(read){
  const run=++surveyRevision
  $('surveyError').textContent='正在读取…'
  try{
    const [grid,buildings]=await read()
    if(run!==surveyRevision||!survey.open)return
    if(localGrid?.online)clearComparison()
    localGrid=grid
    localBuildings=buildings
    if(buildings||grid?.kind==='DSM')onlineBuildings=false
    syncOnlineMenu()
    $('surveyError').textContent=''
    survey.close()
    if(!space)setSpace(true)
    if(mode==='offline'&&!grid&&buildings)notify('已载入建筑。请选择在线底图或导入本地 DEM 作为地形基底。')
    else if(grid||buildings)notify([grid?.label,buildings?.label].filter(Boolean).join(' · '))
    land.reload()
    updateDeparture(departure())
    updateTerrainRows()
  }catch(e){if(run===surveyRevision)$('surveyError').textContent='加载失败 · '+e.message}
}
$('surveyClose').onclick=()=>survey.close()
$('removeSurvey').onclick=()=>applySurvey(()=>[null,null])
$('loadPark').onclick=()=>applySurvey(async()=>{
  const bytes=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0))
  return [await readElevation(bytes(parkPack.terrain).buffer,'DEM','EGM96','SRTM'),readModels(bytes(parkPack.models),'GBA 非商用',true)]
})
for(const b of survey.querySelectorAll('[data-kind]'))b.onclick=()=>{
  importKind=b.dataset.kind
  if(importKind!=='geo'&&!$('zDatum').value){$('surveyError').textContent='请先选择栅格高度基准';return}
  surveyInput.accept=importKind==='geo'?'.geojson,.json':'.tif,.tiff'
  surveyInput.click()
}
surveyInput.onchange=()=>{
  const f=surveyInput.files[0],kind=importKind,datum=$('zDatum').value
  if(!f)return
  surveyInput.value=''
  applySurvey(async()=>{
    if(f.size>(kind==='geo'?32:150)*1024*1024)throw Error('文件过大，请裁剪到航线附近')
    const buffer=await f.arrayBuffer()
    if(kind==='geo'){
      if(localGrid?.kind==='DSM')throw Error('请先清除 DSM，避免楼高重复叠加')
      return [localGrid,readModels(buffer,f.name)]
    }
    return [await readElevation(buffer,kind,datum,f.name),kind==='DSM'?null:localBuildings]
  })
}
// Persist the correction across mesh rebuilds, never across flights or unrelated polygons.
const roofOverrides=new Map(),roofIds=new WeakMap()
function roofId(b){
  if(!roofIds.has(b))roofIds.set(b,JSON.stringify([b.source,b.height,b.low,b.rings.map(r=>r.map(q=>[q.x,q.y]))]))
  return roofIds.get(b)
}
function editRoof(hit){
  const dialog=$('roofEdit'),input=$('roofValue'),datum=$('roofMode')
  const id=roofId(hit.building),old=roofOverrides.get(id)
  const xy=map.unproject(hit.building.bounds.getCenter(),18)
  const n=geoidHeight({lat:xy.lat,lon:xy.lng})
  const floor=hit.altitude-hit.height
  const wasOutlined=outlineRoof
  outlineRoof=true
  queueOrbit()
  dialog.onclose=()=>{outlineRoof=wasOutlined;queueOrbit()}
  $('roofTarget').textContent=(hit.inside?'航点下方楼模':'邻楼，水平相距 '+unit(hit.distance))+' · '+hit.source+
    ' 原楼高 '+unit(hit.originalHeight)+'，模型楼底海拔 '+unit(floor)+'。轮廓中心 '+fmt(xy.lng,6)+'°, '+fmt(xy.lat,6)+'°。'
  $('roofError').textContent=''
  datum.value=old?.datum||'height'
  input.value=old?.value??''
  datum.onchange=()=>{input.value='';input.focus()}
  $('roofUndo').disabled=!old
  function refresh(){
    dialog.close()
    land.reload()
  }
  $('roofCancel').onclick=()=>dialog.close()
  $('roofUndo').onclick=()=>{roofOverrides.delete(id);refresh()}
  $('roofForm').onsubmit=e=>{
    e.preventDefault()
    const value=input.valueAsNumber
    const altitude=datum.value==='height'?null:datum.value==='WGS84'?value-n:value
    const height=altitude==null?value:altitude-floor
    if(!(height>hit.building.low&&height<=1000)){
      $('roofError').textContent='请核对高度基准。楼顶须高于模型底部，楼高不能超过 1000 米。'
      return
    }
    roofOverrides.set(id,{datum:datum.value,value,altitude,n})
    refresh()
  }
  showPanel(dialog)
  input.focus()
}
