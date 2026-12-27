// GeoParquet is read by byte range. Never accept a full-file response.
import {parquetMetadataAsync,parquetReadObjects} from 'hyparquet'
import {decompress} from 'fzstd'
const cache=new Map(),sizes=new Map(),indexes=new Map()
let cachedBytes=0,job
const MB=1024*1024
async function part(url,start,end,task){
  const key=url+':'+start+'-'+end
  if(cache.has(key))return cache.get(key)
  const size=end-start
  if(!(size>0&&size<=6*MB)||task.requested+size>20*MB)throw Error('范围过大，请放大')
  task.requested+=size
  const signal=task.controller.signal
  const request=()=>fetch(url,{signal,credentials:'omit',referrerPolicy:'no-referrer',headers:{Range:'bytes='+start+'-'+(end-1)}})
  let r
  try{r=await request()}
  catch(error){
    if(signal.aborted)throw error
    await new Promise(resolve=>setTimeout(resolve,350))
    r=await request()
  }
  const range=r.headers.get('Content-Range')?.match(/^bytes (\d+)-(\d+)\/(\d+)$/)
  if(r.status!==206||!range||+range[1]!==start||+range[2]!==end-1||+r.headers.get('Content-Length')!==size){
    await r.body?.cancel()
    throw Error('分段读取不可用')
  }
  const data=await r.arrayBuffer()
  if(data.byteLength!==size)throw Error('数据不完整')
  sizes.set(url,+range[3])
  while(cachedBytes+size>32*MB){
    const k=cache.keys().next().value
    cachedBytes-=cache.get(k).byteLength
    cache.delete(k)
  }
  cache.set(key,data);cachedBytes+=size
  return data
}
async function readTile(url,task){
  if(!sizes.has(url))await part(url,0,4,task)
  const file={byteLength:sizes.get(url),slice:(a,b)=>part(url,a,b,task)}
  let metadata=indexes.get(url)
  if(!metadata){
    metadata=await parquetMetadataAsync(file,{initialFetchSize:8})
    if(indexes.size>=2)indexes.delete(indexes.keys().next().value)
    indexes.set(url,metadata)
  }
  const {west,south,east,north}=task.area
  let start=0
  const matches=[]
  for(const group of metadata.row_groups){
    const stop=start+Number(group.num_rows)
    const bounds={}
    for(const {meta_data:c} of group.columns){
      if(c.path_in_schema[0]!=='bbox')continue
      const k=c.path_in_schema[1],s=c.statistics
      bounds[k]=k.endsWith('min')?s?.min_value:s?.max_value
    }
    const {xmin,ymin,xmax,ymax}=bounds
    if(![xmin,ymin,xmax,ymax].every(Number.isFinite))throw Error('缺少空间索引')
    if(xmin<=east&&ymin<=north&&xmax>=west&&ymax>=south){
      const priority=task.focus.findIndex(([x,y])=>x>=xmin-.01&&x<=xmax+.01&&y>=ymin-.01&&y<=ymax+.01)
      if(!task.overview||priority>=0)matches.push([start,stop,priority<0?99:priority])
    }
    start=stop
  }
  const compressors={ZSTD:(buf,n)=>{
    if(n>32*MB)throw Error('数据块过大')
    return decompress(buf,new Uint8Array(n))
  }}
  const limit=8-task.groups
  if(matches.length>limit)task.limited=true
  matches.sort((a,b)=>a[2]-b[2]).splice(limit)
  task.groups+=matches.length
  async function readGroup([rowStart,rowEnd]){
    if(task.controller.signal.aborted)return
    const rows=await parquetReadObjects({file,metadata,rowStart,rowEnd,columns:['geometry','height','source'],compressors})
    for(const {source,height,geometry} of rows){
      if(source!=='ours2'||!(height>0&&height<=1000)||geometry?.type!=='Polygon')continue
      const ring=geometry.coordinates[0]
      let x1=Infinity,x2=-Infinity,y1=Infinity,y2=-Infinity
      for(const [x,y] of ring){
        x1=Math.min(x,x1);x2=Math.max(x,x2);y1=Math.min(y,y1);y2=Math.max(y,y2)
      }
      if(x1>east||x2<west||y1>north||y2<south)continue
      let d=((x1+x2-west-east)*.8)**2+(y1+y2-south-north)**2
      if(task.overview){
        d=Infinity
        for(const [x,y] of task.focus)d=Math.min(d,((x1+x2-2*x)*.8)**2+(y1+y2-2*y)**2)
        if(d>.0016)continue
      }
      task.items.push({geometry,properties:{height},d})
    }
  }
  // At most two row groups (six column ranges) in flight.
  for(let i=0;i<matches.length;i+=2){
    if(task.controller.signal.aborted)return
    const results=await Promise.allSettled(matches.slice(i,i+2).map(readGroup))
    for(const r of results)if(r.status==='rejected')task.failed=r.reason.message
  }
}
onmessage=async({data})=>{
  job?.controller.abort()
  if(!data)return
  const {id,area}=data
  const task=job={controller:new AbortController(),requested:0,items:[],area,focus:data.focus,overview:data.overview,groups:0}
  const pad=(n,k)=>String(n).padStart(k,'0')
  let failed=''
  for(let x=5*Math.floor(area.west/5);x<=area.east;x+=5){
    for(let y=5*Math.floor(area.south/5);y<=area.north;y+=5){
      if(job!==task||task.controller.signal.aborted)return
      const name='e'+pad(x,3)+'_n'+pad(y+5,2)+'_e'+pad(x+5,3)+'_n'+pad(y,2)
      try{await readTile('https://data.source.coop/tge-labs/globalbuildingatlas-lod1/'+name+'.parquet',task)}
      catch(e){failed=e.message}
    }
  }
  if(job!==task||task.controller.signal.aborted)return
  const {items,requested}=task
  if(items.length>6000)items.sort((a,b)=>a.d-b.d)
  postMessage({id,items:items.slice(0,6000),limited:!!task.limited||items.length>6000,failed:failed||task.failed,requested})
}
