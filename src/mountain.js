// Single Mapzen Terrarium tile. Heights and imagery are generated locally from the same grid.
const ridge=readGrid(grids[1])
const ridgeCoord=(u,v)=>L.CRS.EPSG3857.pointToLatLng(L.point(3392*256+u,1688*256+v),12)
function ridgeHeight(x,y){
  x=Math.min(255,Math.max(0,x-.5));y=Math.min(255,Math.max(0,y-.5))
  const i=Math.min(254,Math.floor(x)),j=Math.min(254,Math.floor(y))
  const at=row=>ridge[row*256+i]*(1-(x-i))+ridge[row*256+i+1]*(x-i)
  return at(j)*(1-(y-j))+at(j+1)*(y-j)
}
function mountainSample(){
  const flight=sample(),home=ridgeCoord(98.5,115.5),zero=ridgeHeight(98.5,115.5)
  const path=[[90,114],[96,104],[105,99],[113,95],[123,97],[132,97],[142,103],[151,112],[144,118],[131,120],[118,118],[104,120]]
  let distance=0
  flight.points.forEach((p,i)=>{
    const [x,y]=path[i],loc=ridgeCoord(x+.5,y+.5)
    p.lon=loc.lng;p.lat=loc.lat
    p.h=ridgeHeight(x+.5,y+.5)-zero+210
    const prev=flight.points[i-1]
    p.segment=i?loc.distanceTo([prev.lat,prev.lon]):0
    p.dist=distance+=p.segment
  })
  const start={lon:home.lng,lat:home.lat}
  start.alt=zero+geoidHeight(start)
  return {...flight,name:'山谷地形示例',mountain:true,home:start,distance,safe:90,rth:null,globalH:null,duration:null}
}
function reliefImage(){
  const c=document.createElement('canvas')
  const n=c.width=c.height=1024
  const brush=c.getContext('2d'),raster=brush.createImageData(n,n)
  const stops=[[200,59,123,104],[650,91,149,112],[920,134,169,117],[1150,175,188,132],[1340,204,193,155],[1540,197,177,151],[1830,239,232,216]]
  for(let j=0;j<n;j++)for(let i=0;i<n;i++){
    const x=(i+.5)/4,y=(j+.5)/4,z=ridgeHeight(x,y)
    const k=stops.findIndex(s=>s[0]>=z),a=stops[k-1],b=stops[k],t=(z-a[0])/(b[0]-a[0])
    const dx=ridgeHeight(x+.5,y)-ridgeHeight(x-.5,y),dy=ridgeHeight(x,y+.5)-ridgeHeight(x,y-.5)
    const slope=Math.hypot(dx,dy)
    const contour=Math.abs(z-50*Math.round(z/50))
    const shade=(.98+.26*(dx+dy)/Math.hypot(40,slope))*(1-.23*Math.max(0,1-contour/Math.max(.5,slope*.25)))
    for(let m=1;m<4;m++)raster.data[4*(j*n+i)+m-1]=(a[m]*(1-t)+b[m]*t)*shade
    raster.data[4*(j*n+i)+3]=255
  }
  brush.putImageData(raster,0,0)
  return L.imageOverlay(c.toDataURL(),[ridgeCoord(0,0),ridgeCoord(256,256)],{pane:'tilePane'})
}
