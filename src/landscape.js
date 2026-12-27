// Keep DEM and vector tiles separate from the faster background imagery.
// Requests use WGS84 tile coordinates and never include a flight file.
const land=(()=>{
  const canvas=$('world')
  const atlas=document.createElement('canvas'),brush=atlas.getContext('2d')
  const cache=new Map(),images=new Map(),relief=$('relief')
  relief.onclick=()=>{
    relief.setAttribute('aria-pressed',relief.classList.toggle('on'))
    queueOrbit()
  }
  let renderer,active=false,job,refresh,context,mesh,credit='',planetURL='',fitPending=false
  let deferred=false,requestPending=false
  const worldAt=z=>256*2**(18-z)
  const button=$('city')
  const sampleMode=()=>mode==='demo'
  const mountain=()=>sampleMode()&&route.mountain
  function refreshHeights(){
    if(!route)return
    updateTerrainRows()
    chart()
  }
  function clear(){
    cancelOnline()
    clearTimeout(refresh)
    deferred=requestPending=false
    job?.abort()
    job=null;mesh=null;context=null
    canvas.hidden=relief.hidden=$('reliefKey').hidden=true
    $('map').style.visibility=''
    $('source').textContent=credit
    $('plane').removeAttribute('title')
    flatStatus()
    refreshHeights()
  }
  function enable(value){
    clear()
    active=value
    fitPending=value
    button.classList.toggle('on',active)
    button.setAttribute('aria-pressed',active)
    if(active&&space)schedule(10)
    queueOrbit()
  }
  function reset(){
    enable(false)
    credit=''
  }
  function reload(){
    enable((mode!=='offline'||!!localGrid) && (space||active||sampleMode()))
  }
  function setLayer(){
    credit=$('source').textContent
    if(layer)layer.on('load',()=>{
      if(!active||!space)return
      if(context)updateTexture(context)
      else schedule(30)
    })
    reload()
  }
  button.onclick=()=>{
    if(active && space){enable(false);return}
    if(!space)setSpace(true)
    if(mode==='offline'&&!localGrid){changeLayer('aerial');return}
    enable(true)
  }
  function schedule(delay=160){
    if(!active||!space)return
    clearTimeout(refresh)
    refresh=setTimeout(request,delay)
  }
  map.on('moveend',()=>schedule())
  // Keep a single terrain snapshot throughout a gesture. Several async tile
  // completions can then be applied together, without recentering the camera.
  function resume(panned){
    if(!active||!space)return
    fitPending=false
    if(panned||requestPending){
      job?.abort()
      context=null
      schedule()
    }else if(deferred){
      if(context)rebuild(context)
      else schedule(10)
    }
    deferred=requestPending=false
  }
  function toggle(){
    if(!space){clear();button.classList.remove('on');button.setAttribute('aria-pressed',false)}
    else if(mode!=='offline'||localGrid){enable(true)}
  }
  function shiftedCenter(){
    const center=map.project(map.getCenter(),18)
    if(!isAmap(mode))return {center,shift:L.point(0,0)}
    // Invert the display offset locally to find the corresponding DEM tile.
    let raw=center
    for(let i=0;i<3;i++){
      const {lat,lng}=map.unproject(raw,18)
      raw=raw.add(center.subtract(map.project(amapPoint(lat,lng),18)))
    }
    return {center,shift:center.subtract(raw)}
  }
  function tileList(z,c,w,h,cap){
    const size=worldAt(z),keys=[]
    w=Math.min(w,size*cap);h=Math.min(h,size*cap)
    for(let x=Math.floor((c.x-w/2)/size);x<=Math.floor((c.x+w/2)/size);x++){
      for(let y=Math.floor((c.y-h/2)/size);y<=Math.floor((c.y+h/2)/size);y++){
        if(x>=0&&y>=0&&x<2**z&&y<2**z)keys.push({z,x,y,d:Math.hypot(x+.5-c.x/size,y+.5-c.y/size)})
      }
    }
    return keys.sort((a,b)=>a.d-b.d).slice(0,cap)
  }
  async function get(url,signal){
    const res=await fetch(url,{signal,credentials:'omit',referrerPolicy:'no-referrer'})
    if(!res.ok)throw Error('HTTP '+res.status)
    return res
  }
  async function buildings(data,tile){
    const layer=new VectorTile(new Pbf(new Uint8Array(data))).layers.building
    const result=[]
    if(!layer)return result
    const size=worldAt(tile.z)
    for(let i=0;i<Math.min(layer.length,15000);i++){
      const f=layer.feature(i),p=f.properties
      if(f.type!==3||p.hide_3d===true||p.hide_3d===1||p.hide_3d==='true')continue
      const height=num(p.render_height)??num(p.height)
      if(!(height>0&&height<=1000))continue
      let poly=null,sign=0
      for(const path of f.loadGeometry()){
        if(path.length<4)continue
        const ring=path.slice(0,-1).map(v=>L.point((tile.x+v.x/f.extent)*size,(tile.y+v.y/f.extent)*size))
        const area=ring.reduce((s,a,i)=>{const b=ring[(i+1)%ring.length];return s+(a.x-b.x)*(a.y+b.y)},0)
        if(!area)continue
        if(!sign)sign=Math.sign(area)
        if(sign===Math.sign(area)){
          poly={rings:[],bounds:L.bounds(ring),height,field:num(p.render_height)!=null?'render_height':'height',low:Math.max(0,+p.render_min_height||0)}
          result.push(poly)
        }
        poly?.rings.push(ring)
      }
    }
    return result
  }
  async function fetchTile(kind,tile,signal){
    const {x,y,z}=tile,key=kind+'/'+z+'/'+x+'/'+y
    if(kind==='image'){
      const url=L.Util.template(layer._url,{x,y,z,s:(x+y)%4+1})
      if(images.has(url))return images.get(url)
      const bitmap=await createImageBitmap(await (await get(url,signal)).blob())
      if(images.size>=144)images.delete(images.keys().next().value)
      images.set(url,bitmap)
      return bitmap
    }
    if(cache.has(key))return cache.get(key)
    let value
    if(kind==='dem'){
      const r=await get('https://s3.amazonaws.com/elevation-tiles-prod/terrarium/'+z+'/'+x+'/'+y+'.png',signal)
      const bitmap=await createImageBitmap(await r.blob(),{colorSpaceConversion:'none'})
      const tmp=document.createElement('canvas')
      tmp.width=tmp.height=256
      const c=tmp.getContext('2d')
      c.drawImage(bitmap,0,0);bitmap.close()
      const bytes=c.getImageData(0,0,256,256).data
      value=new Float32Array(65536)
      for(let i=0;i<value.length;i++)value[i]=bytes[4*i]*256+bytes[4*i+1]+bytes[4*i+2]/256-32768
    }else{
      const url=planetURL.replace('{z}',z).replace('{x}',x).replace('{y}',y)
      value=await buildings(await (await get(url,signal)).arrayBuffer(),tile)
    }
    if(cache.size>=48)cache.delete(cache.keys().next().value)
    cache.set(key,value)
    return value
  }
  function terrainSample(ctx,absolute){
    if(ctx.grid){
      const p=map.unproject(absolute,18),z=ctx.grid.sample({lat:p.lat,lon:p.lng})
      if(z!=null||ctx.grid.kind==='DSM')return z
    }
    return sampleGrid(ctx,absolute)??(ctx.far?sampleGrid(ctx.far,absolute):null)
  }
  const tileID=(x,y)=>x*65536+y
  function sampleGrid(ctx,absolute){
    const size=worldAt(ctx.demZoom),step=size/256
    const x=absolute.x/step-.5,y=absolute.y/step-.5
    const u=Math.floor(x),v=Math.floor(y),dx=x-u,dy=y-v
    function read(a,b){
      const tile=ctx.dem.get(tileID(a>>8,b>>8))
      return tile?.[(b&255)*256+(a&255)]
    }
    const a=read(u,v)
    if(a==null)return null
    const b=read(u+1,v)??a,c=read(u,v+1)??a,d=read(u+1,v+1)??c
    return (a*(1-dx)+b*dx)*(1-dy)+(c*(1-dx)+d*dx)*dy
  }
  function paintAtlas(ctx){
    if(ctx.offline){atlas.width=atlas.height=1;return true}
    const {center,nearW:w,nearH:h}=ctx
    const k=Math.min(1,2048/Math.max(map.getSize().x,map.getSize().y))
    atlas.width=Math.round(map.getSize().x*k);atlas.height=Math.round(map.getSize().y*k)
    const distant=ctx.distant.getContext('2d')
    function drawFar(img,x,y,w,h){
      const k=ctx.distant.width/ctx.w
      distant.drawImage(img,(x-center.x+ctx.w/2)*k,(y-center.y+ctx.h/2)*k,w*k+.5,h*k+.5)
    }
    const draw=(img,p,q)=>{
      const x=(p.x-center.x)/w+.5,y=(p.y-center.y)/h+.5
      brush.drawImage(img,x*atlas.width,y*atlas.height,(q.x-p.x)/w*atlas.width+.5,(q.y-p.y)/h*atlas.height+.5)
    }
    if(sampleMode()){
      if(!picture.getElement().naturalWidth)return false
      const a=map.project(picture.getBounds().getNorthWest(),18),b=map.project(picture.getBounds().getSouthEast(),18)
      draw(picture.getElement(),a,b)
      drawFar(picture.getElement(),a.x,a.y,b.x-a.x,b.y-a.y)
      return true
    }
    for(const {img,x,y,z} of ctx.images.sort((a,b)=>a.z-b.z)){
      const size=worldAt(z)
      drawFar(img,x*size,y*size,size,size)
    }
    let count=ctx.images.length
    for(const tile of Object.values(layer._tiles)){
      if(!tile.current||!tile.el.naturalWidth||!tile.loaded)continue
      const {x,y,z}=tile.coords,size=worldAt(z)
      draw(tile.el,L.point(x*size,y*size),L.point((x+1)*size,(y+1)*size))
      count++
    }
    return count>0
  }
  function queueBuild(ctx){
    if(ctx!==context||ctx.pending)return
    ctx.pending=requestAnimationFrame(()=>{ctx.pending=0;rebuild(ctx)})
  }
  function updateTexture(ctx){
    if(ctx!==context||ctx.zoom!==map.getZoom())return
    ctx.textureDirty=true
    if(drag?.moved){deferred=true;return}
    if(mesh?.ctx!==ctx)return queueBuild(ctx)
    if(paintAtlas(ctx)){
      renderer.texture(atlas,ctx)
      ctx.textureDirty=false
      queueOrbit()
    }
  }
  function rebuild(ctx){
    if(ctx!==context||!active||!space||ctx.zoom!==map.getZoom())return
    if(drag?.moved){deferred=true;return}
    try{
      const {center,w,h,raw,anchor}=ctx
      if(ctx.elevating&&!sampleMode())return
      const fresh=mesh?.ctx!==ctx
      if(fresh||ctx.textureDirty){
        if(!paintAtlas(ctx))return
        renderer.texture(atlas,ctx)
        ctx.textureDirty=false
      }
      const refZ=ctx.elevating&&!sampleMode()?null:terrainSample(ctx,anchor)
      const demo=sampleMode(),park=demo&&!route.mountain
      const zero=sceneZero(refZ)
      const mapped=park||(zero!=null&&(ctx.dem.size>0||!!ctx.grid||refZ!=null))
      function surfaceHeight(x,y){
        if(park){
          const a=(center.x+x-anchor.x)/ctx.meters,b=(center.y+y-anchor.y)/ctx.meters
          return 32*Math.exp(-(((a-710)/355)**2+((b+304)/173)**2))+14*Math.exp(-(((a-195)/200)**2+((b+174)/120)**2))
        }
        const z=terrainSample(ctx,L.point(raw.x+x,raw.y+y))
        return groundFrame(z,zero)
      }
      let low=Infinity,high=-Infinity
      function relativeZ(x,y){
        if(!mapped)return 0
        const height=surfaceHeight(x,y)
        if(height!=null&&Math.abs(x)<ctx.nearW*.45&&Math.abs(y)<ctx.nearH*.45){
          low=Math.min(low,height);high=Math.max(high,height)
        }
        return height==null?null:height-base
      }
      // Geometry stays in WGS84. Only texture coordinates are offset for AMap.
      const columns=[],rows=[]
      function textureUV(x,y,i,j){
        const col=columns[i]??=amapColumn(map.unproject(L.point(raw.x+x,raw.y),18).lng)
        const row=rows[j]??=amapRow(map.unproject(L.point(raw.x,raw.y+y),18).lat)
        const display=map.project(amapOffset(col,row),18)
        return [(display.x-center.x)/w+.5,(display.y-center.y)/h+.5]
      }
      const spacing=worldAt(ctx.demZoom)/256/ctx.meters
      const terrainKey=[base,ctx.dem.size,ctx.far?.dem.size,refZ].join('/')
      const newTerrain=fresh||ctx.terrainKey!==terrainKey
      if(newTerrain){
        const model=buildMesh(w,h,relativeZ,ctx.meters,isAmap(mode)?textureUV:null,ctx.grid?.spacing||spacing,renderer.wideIndices)
        renderer.upload(model)
        ctx.terrainKey=terrainKey
        const offset=zero??0
        const range=Number.isFinite(high-low)?Math.max(40,high-low):100
        ctx.style=[base+offset,Number.isFinite(low)?low+offset:0,range,0]
        ctx.interval=range>650?50:range>270?20:10
        ctx.low=Number.isFinite(low)?low:base
        ctx.valid=Number.isFinite(low)
        relief.hidden=!mapped||demo
        relief.dataset.tip='地形增强 · 按海拔分层设色，等高距 '+ctx.interval+' m，纵横比例保持 1∶1'
        mesh={center,raw,zoom:ctx.zoom,ctx,surfaceHeight,zero,hasTerrain:mapped,park,sample:model.sample,datum:base}
      }
      const cityKey=[ctx.buildings.length,ctx.extra?.models?.items.length].join('/')
      if(newTerrain||ctx.cityKey!==cityKey||ctx.modelSource!==ctx.extra?.models){
        const solids=[]
        if(park){
          for(const b of blocks){
            const ring=b.ring.map(v=>map.project(v,18).subtract(center))
            if(Math.abs(ring[0].x)<w*.52&&Math.abs(ring[0].y)<h*.52)solids.push({rings:[ring],height:b.height,low:0})
          }
        }else{
          // Prefer buildings along the route, then larger footprints in wide views.
          const candidates=[]
          const bounds=ctx.routeBounds
          ctx.inRoute=0
          const extra=ctx.extra?.models?.items||[]
          const layers=extra.length?[...ctx.buildings,extra]:ctx.buildings
          const occupied=new Set()
          const key=(dx,dy)=>Math.round(dx/12)*16777216+Math.round(dy/12)
          for(const features of layers)for(const b of features){
            const box=b.bounds,dx=(box.min.x+box.max.x)*.5-raw.x,dy=(box.min.y+box.max.y)*.5-raw.y
            if(Math.abs(dx)>w*.5||Math.abs(dy)>h*.5)continue
            if(extra.length){
              const id=key(dx,dy)
              if(features===extra&&occupied.has(id))continue
              if(features!==extra)occupied.add(id)
            }
            const along=bounds.intersects(box)
            if(along)ctx.inRoute++
            const edge=Math.max(box.max.x-box.min.x,box.max.y-box.min.y,b.height*ctx.meters)
            if(!along&&edge*ctx.scale<.65)continue
            const importance=ctx.overview?Math.min(8,edge*ctx.scale):1
            let distance=dx*dx+dy*dy
            if(ctx.overview){
              distance=Infinity
              for(const p of ctx.focus)distance=Math.min(distance,(p.x-raw.x-dx)**2+(p.y-raw.y-dy)**2)
            }
            const dist=(distance/Math.max(1,ctx.meters**2)+100)/(importance+.25)+(along?0:10000)
            candidates.push({b,dist})
          }
          const cap=ctx.overview?3200:6500
          ctx.capped=candidates.length>cap
          if(ctx.capped)candidates.sort((a,b)=>a.dist-b.dist)
          for(let i=0;i<Math.min(candidates.length,cap);i++)solids.push(candidates[i].b)
        }
        const city=buildCity(solids,relativeZ,park?L.point(0,0):raw,mesh.datum+mesh.zero,
          mapped&&!park&&roofOverrides.size?b=>roofOverrides.get(roofId(b)):null)
        renderer.buildings(city.vertices)
        ctx.drawn=city.roofs.length
        mesh.roofs=city.roofs
        mesh.roofHits=new WeakMap()
        ctx.cityKey=cityKey
        ctx.modelSource=ctx.extra?.models
      }
      canvas.hidden=false
      $('map').style.visibility='hidden'
      const partial=ctx.dem.size<ctx.demCount||(ctx.far&&ctx.far.dem.size<ctx.far.count)
      const terrain=ctx.grid?(mapped&&ctx.valid?(ctx.grid.online?'Copernicus ':'本地 ')+ctx.grid.kind+' · 约 '+fmt(+ctx.grid.spacing,1)+' m 格网':'高程未覆盖当前视图'):mapped?(partial?'局部地形':'地形已加载')+' · 约 '+Math.round(spacing)+' m 格网':ctx.elevating?'地形加载中':'地形不可用'
      const incomplete=ctx.capped||ctx.buildings.length<ctx.expected
      const city=ctx.grid?.kind==='DSM'?'含地物 · 不叠加楼模':ctx.models?(ctx.drawn?'本地建筑 '+ctx.drawn+' 个':'视野内无有效楼模'):ctx.offline?'仅地形':ctx.constructing?'建筑加载中':
        incomplete?(ctx.drawn?'部分建筑示意':'建筑数据不全'):
        ctx.routeCovered&&!ctx.inRoute?'航线范围无楼模':ctx.drawn?'建筑示意':'无建筑数据'
      const extra=ctx.extra
      const status=ctx.fetching?'在线楼模加载中':!extra?city:extra.models?
        (extra.failed||extra.limited||ctx.capped?'部分在线楼模':'在线楼模')+' · 区域 '+extra.models.items.length+' 个':
        (extra.failed?'楼模请求失败':'未匹配楼模')+' · '+city
      const hint=!canElevate()?'航点贴地示意 · ':relative()&&!usableHome()?'首点代参考 · ':''
      const fullStatus=park?'示例地形 · 模拟建筑':mountain()?'DEM 地形 · 模拟航线':hint+terrain+' · '+(ctx.overview&&!ctx.offline?'概览 · ':'')+status
      const partialData=!mapped||partial||incomplete||extra?.failed||!!hint
      const brief=demo?(park?'示例地形':'示例 DEM'):!mapped?terrain:ctx.grid?ctx.grid.kind:('地形 '+Math.round(spacing)+' m')
      const models=demo||ctx.grid?.kind==='DSM'?'':ctx.fetching||ctx.constructing?' · 加载中':extra?.failed?' · 楼模异常':!ctx.inRoute&&ctx.routeCovered?' · 无楼模':incomplete?' · 部分楼模':''
      setMapStatus(fullStatus,brief+models,!demo&&(partialData||models.includes('无楼模'))?'warn':'normal')
      $('plane').title=demo?'内置示例':('当前网格绘制 '+ctx.drawn+' 个建筑体。'+(ctx.routeCovered&&!incomplete?'航点与 H 的外接矩形内匹配 '+ctx.inRoute+' 个建筑体。':'')+'楼高为数据源估值，影像中的建筑可能缺少轮廓或高度。地形格网间距不代表高程精度。')
      if(ctx.grid)$('plane').title=ctx.grid.label+'。'+(ctx.grid.kind==='DSM'||ctx.offline?'未覆盖处留空。':'未覆盖处回退至在线地形。')+$('plane').title
      if(extra)$('plane').title+=' GBA 按范围读取 '+fmt(extra.requested/1048576,2)+' MiB。'+(extra.failed?'部分区域无法读取，保留基础图层。':'')+'估算楼高仅作非商用参考。'
      const groundCredit=ctx.grid?' · '+(ctx.grid.online?'Copernicus GLO-30 © DLR / Airbus · EU / ESA':ctx.grid.label.startsWith('SRTM ·')?'SRTM':'本地 '+ctx.grid.kind)+(ctx.offline||ctx.grid.kind==='DSM'?'':' / 在线 DEM'):(mapped?' · Mapzen / SRTM':'')
      const modelCredit=ctx.models?(ctx.models.park?' · GBA © Zhu 等 / TUM · CC BY-NC 4.0':' · 本地建筑'):ctx.drawn?' · OpenFreeMap © OpenMapTiles © OpenStreetMap 贡献者':''
      $('source').textContent=credit+(demo?'':groundCredit+modelCredit+(extra?.models?' · GBA © Zhu 等 / TUM · CC BY-NC 4.0':''))

      if(fitPending&&mapped){
        fitPending=false
        if(!centered&&!route.demo)fitOrbit(false)
      }
      if(newTerrain)refreshHeights()
      else {updateTerrainRows();updateDeparture(departure())}
      queueOrbit()
    }catch(e){
      console.warn(e.message)
      enable(false);notify('立体地图渲染失败，已保留航线与普通底图')
    }
  }
  async function request(){
    if(!active||!space||(!layer&&!localGrid))return
    if(drag?.moved){requestPending=true;return}
    requestPending=false
    try{renderer??=createGroundRenderer(canvas)}
    catch(e){enable(false);notify('当前设备没有可用的 WebGL，已保留三维航线');return}
    if(wheelTimer){schedule(60);return}
    const {center,shift}=shiftedCenter(),zoom=map.getZoom(),scale=2**(18-zoom)
    const raw=center.subtract(shift),nearW=map.getSize().x*scale,nearH=map.getSize().y*scale
    if(context&&!context.extra?.failed&&context.zoom===zoom&&context.center.equals(center)&&context.nearW===nearW&&context.nearH===nearH){
      queueBuild(context)
      return
    }
    job?.abort()
    job=new AbortController()
    const signal=AbortSignal.any([job.signal,AbortSignal.timeout(25000)])
    // A full rotation must fit, including the distant corners of a tilted view.
    const w=7.5*Math.max(view.clientWidth,view.clientHeight*1.5)*scale,h=w
    const distant=document.createElement('canvas')
    distant.width=distant.height=!layer?1:sampleMode()?1024:2048
    if(mesh && (Math.abs(mesh.center.x-center.x)>w*.2 || Math.abs(mesh.center.y-center.y)>h*.2 || zoom<mesh.zoom-1.4)){
      mesh=null;canvas.hidden=relief.hidden=$('reliefKey').hidden=true;$('map').style.visibility=''
      refreshHeights()
    }
    const ref=usableHome()?route.home:route.points[0],anchor=map.project([ref.lat,ref.lon],18)
    const ctx=context={center,anchor,raw,w,h,nearW,nearH,distant,images:[],zoom,demZoom:Math.max(1,Math.min(12,Math.floor(zoom)+1)),meters:metersToPixels(map.getCenter().lat,18),buildings:[],dem:new Map(),elevating:true,constructing:true,scale,overview:zoom<13,routeBounds:L.bounds(rawScene)}
    if(mountain()){
      ctx.demZoom=12;ctx.demCount=1
      ctx.dem.set(tileID(3392,1688),ridge)
    }
    if(sampleMode()){ctx.constructing=false;queueBuild(ctx);return}
    ctx.focus=routeFocus(ctx)
    ctx.grid=localGrid
    ctx.models=localBuildings
    ctx.offline=!layer
    if(ctx.models||ctx.grid?.kind==='DSM'||ctx.offline){
      ctx.constructing=false
      if(ctx.models)ctx.buildings.push(ctx.models.items)
    }
    if(ctx.offline){
      ctx.elevating=false
      ctx.expected=ctx.buildings.length
      ctx.demCount=0
      rebuild(ctx)
      return
    }
    setMapStatus('正在加载立体地图…','加载中','loading')
    async function collect(kind,tiles){
      const queue=tiles.slice()
      await Promise.all(Array.from({length:4},async()=>{
        while(queue.length&&!signal.aborted){
          const tile=queue.shift()
          try{
            const data=await fetchTile(kind==='farDem'?'dem':kind,tile,signal)
            if(kind==='dem')ctx.dem.set(tileID(tile.x,tile.y),data)
            else if(kind==='farDem')ctx.far.dem.set(tileID(tile.x,tile.y),data)
            else if(kind==='image')ctx.images.push({...tile,img:data})
            else ctx.buildings.push(data)
          }catch{ /* Partial coverage is expected. Keep available tiles. */ }
        }
      }))
    }
    ctx.expected=ctx.constructing?1:ctx.buildings.length
    async function city(){
      if(!ctx.constructing)return
      if(!planetURL){
        const metadata=await (await get('https://tiles.openfreemap.org/planet',signal)).json()
        const url=metadata.tiles[0]
        if(!url.startsWith('https://tiles.openfreemap.org/planet/'))return
        planetURL=url
      }
      const span=Math.max(nearW,nearH),size=worldAt(14)
      const bounds=ctx.routeBounds
      const cap=ctx.overview?14:25
      const cityTiles=[],seen=new Set()
      function add(x,y){
        const id=tileID(x,y)
        if(cityTiles.length<cap&&!seen.has(id)){
          cityTiles.push({x,y,z:14})
          seen.add(id)
        }
      }
      for(const p of ctx.focus)add(Math.floor(p.x/size),Math.floor(p.y/size))
      for(const {x,y} of tileList(14,raw,span,span,cap))add(x,y)
      const nx=Math.floor(bounds.max.x/size)-Math.floor(bounds.min.x/size)+1
      const ny=Math.floor(bounds.max.y/size)-Math.floor(bounds.min.y/size)+1
      ctx.routeCovered=cityTiles.filter(({x,y})=>x>=Math.floor(bounds.min.x/size)&&x<=Math.floor(bounds.max.x/size)&&
        y>=Math.floor(bounds.min.y/size)&&y<=Math.floor(bounds.max.y/size)).length===nx*ny
      ctx.expected=cityTiles.length
      await collect('building',cityTiles)
    }
    if(onlineBuildings&&ctx.constructing){
      ctx.fetching=true
      if(onlineSector?.models){
        const {lat,lng}=map.unproject(raw,18),a=onlineSector.area
        if(lng>=a.west&&lng<=a.east&&lat>=a.south&&lat<=a.north)ctx.extra=onlineSector
      }
      onlineModels(ctx).then(result=>{ctx.extra=result})
        .catch(e=>{ctx.extra={failed:e.message,requested:0}})
        .finally(()=>{ctx.fetching=false;queueBuild(ctx)})
    }
    city().catch(()=>{}).finally(()=>{ctx.constructing=false;queueBuild(ctx)})
    // Keep a second, low-resolution texture behind the high-resolution center.
    const imageZoom=Math.min(18,Math.max(1,Math.round(Math.log2(worldAt(0)*4.5/w))))
    const background=tileList(imageZoom,center,w*1.02,h*1.02,64)
    const middleZoom=Math.min(18,Math.round(zoom)-1)
    if(middleZoom>imageZoom){
      const span=Math.min(w*.44,worldAt(middleZoom)*5)
      const middle=tileList(middleZoom,center,span,span,36)
      background.push(...middle)
    }
    if(ctx.grid?.kind==='DSM'){
      ctx.demCount=0
      ctx.elevating=false
      collect('image',background).then(()=>updateTexture(ctx))
      rebuild(ctx)
      return
    }
    if(ctx.grid){
      ctx.elevating=false
      queueBuild(ctx)
    }
    let groundZoom=ctx.demZoom
    while(groundZoom>1&&w>worldAt(groundZoom)*2.5)groundZoom--
    const tiles=tileList(ctx.demZoom,raw,groundZoom===ctx.demZoom?w:nearW,groundZoom===ctx.demZoom?h:nearH,16)
    if(groundZoom!==ctx.demZoom){
      ctx.far={demZoom:groundZoom,dem:new Map()}
      const outer=tileList(groundZoom,raw,w,h,16)
      ctx.far.count=outer.length
      collect('farDem',outer).then(()=>queueBuild(ctx))
    }
    collect('image',background).then(()=>updateTexture(ctx))
    const [anchorTile]=tileList(ctx.demZoom,anchor,0,0,1)
    if(anchorTile&&!tiles.some(t=>t.x===anchorTile.x&&t.y===anchorTile.y))tiles.unshift(anchorTile)
    ctx.demCount=tiles.length
    await collect('dem',tiles)
    if(!signal.aborted&&!ctx.far&&ctx.dem.size<tiles.length&&ctx.demZoom>1){
      const parents=new Map()
      for(const {x,y,z} of tiles)if(!ctx.dem.has(tileID(x,y))){
        parents.set((x>>1)+'/'+(y>>1),{x:x>>1,y:y>>1,z:z-1})
      }
      ctx.far={demZoom:ctx.demZoom-1,dem:new Map(),count:parents.size}
      await collect('farDem',[...parents.values()])
    }
    ctx.elevating=false;queueBuild(ctx)
  }
  function render(cam,origin,scale,px,pivot){
    if(!mesh||!active||!space)return
    const o=mesh.center.multiplyBy(scale).subtract(origin)
    const ctx=mesh.ctx,key=$('reliefKey')
    ctx.style[3]=!relief.hidden&&relief.classList.contains('on')?ctx.interval:0
    key.hidden=!ctx.style[3]
    if(!key.hidden){
      const label='海拔 '+Math.round(ctx.style[1])+' m – '+Math.round(ctx.style[1]+ctx.style[2])+' m · 等高距 '+ctx.interval+' m'
      if(key.textContent!==label)key.textContent=label
    }
    renderer.draw(view.clientWidth,view.clientHeight,cam,o.x,o.y,scale,px,pivot,ctx.style)
  }
  function pilot(camera,point,z,w,h){
    if(!mesh||!active||!space||!mesh.hasTerrain||!mesh.ctx.valid)return false
    const {ctx,raw,datum}=mesh
    const scale=1/ctx.meters,offset=raw.subtract(point).multiplyBy(scale)
    const distance=Math.max(20,Math.min(4500,ctx.w*scale*.46-Math.max(Math.abs(offset.x),Math.abs(offset.y))))
    renderer.draw(w,h,{ca:1,sa:0,ct:1,st:0,focal:1},
      offset.x,offset.y,scale,1,z-datum,[ctx.style[0],ctx.style[1],ctx.style[2],0],{matrix:camera.matrix,distance})
    return true
  }
  function offset(){
    return mesh?mesh.center.subtract(mesh.raw):null
  }
  function mslAt(p){
    if(!mesh?.hasTerrain||mesh.park)return null
    return terrainSample(mesh.ctx,map.project([p.lat,p.lon],18))
  }
  function heightAt(p){
    if(!mesh?.hasTerrain)return null
    const q=map.project([p.lat,p.lon],18).subtract(mesh.raw)
    return mesh.surfaceHeight(q.x,q.y)
  }
  function footAt(pos){
    if(!mesh?.hasTerrain)return null
    const z=mesh.sample(pos.x-mesh.raw.x,pos.y-mesh.raw.y)
    return z==null?null:z+mesh.datum
  }
  function drop(){return mesh?Math.max(0,mid-mesh.ctx.low):0}
  function covered(pos){
    if(!mesh)return true
    return Math.max(Math.abs(pos.x-mesh.raw.x),Math.abs(pos.y-mesh.raw.y))<mesh.ctx.w*.48
  }
  return {reset,reload,setLayer,toggle,render,pilot,offset,mslAt,heightAt,footAt,covered,drop,resume,surface:()=>mesh,cancelFit:()=>{fitPending=false}}
})()
