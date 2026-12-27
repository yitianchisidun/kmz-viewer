// Synthetic fixture. The illustration and its locations are only used for the example.
const plan=[[190,304,55],[261,215,65],[371,187,80],[470,124,95],[623,111,95],[758,150,85],[820,236,75],[756,314,75],[643,355,90],[538,312,85],[423,359,70],[298,378,55]]
function demoCoord(x,y){return [31.825-(y-250)*.000014,117.238+(x-500)*.00001648]}
function sample(){
  const points=plan.map(([x,y,h],index)=>{
    const [lat,lon]=demoCoord(x,y)
    const yaw=[30,60,75,90,100,135,160,-145,-90,-45,0,25][index]
    const pitch=index===3?-60:-45
    const acts=[{type:'gimbalRotate',params:{gimbalRotateMode:'absoluteAngle',gimbalPitchRotateEnable:'1',gimbalPitchRotateAngle:pitch}},{type:'takePhoto',params:{payloadLensIndex:'visable'}}]
    if(index===3||index===8) acts.push({type:'hover',params:{hoverTime:3}})
    for(const a of acts){a.trigger="reachPoint";a.order="sequence"}
    return {straight:"0",lat,lon,index,h,mode:'relativeToStartPoint',pitch,yaw,heading:'smoothTransition',speed:8,turn:'toPointAndStopWithContinuityCurvature',acts}
  })
  let distance=0
  points.forEach((p,i)=>{
    p.segment=i?L.latLng(points[i-1].lat,points[i-1].lon).distanceTo([p.lat,p.lon]):0
    p.dist=distance+=p.segment
  })
  const [lat,lon]=demoCoord(133,365)
  return {...resolveAircraft(),demo:true,name:'滨河公园巡检',kind:'演示数据',mode:'relativeToStartPoint',safe:30,rth:100,speed:8,globalH:80,
    transit:10,fly:'safely',finish:'goHome',lost:'goBack',home:{lat,lon,alt:26.4},points,distance,duration:396,initial:[]}
}
const blocks=[]
function illustration(){
  let seed=12
  const rand=()=> (seed=seed*16807%2147483647)/2147483647
  let svg='<svg xmlns="http://www.w3.org/2000/svg" width="4800" height="3200" viewBox="-700 -550 2400 1600"><rect x="-700" y="-550" width="2400" height="1600" fill="#eaeef1"/>'
  function path(d,fill,stroke='none',w=1){svg+='<path d="'+d+'" fill="'+fill+'" stroke="'+stroke+'" stroke-width="'+w+'"/>'}
  function road(d,w=8,col='#fff',edge='#dbe1e5'){path(d,'none',edge,w+2);path(d,'none',col,w)}
  function label(x,y,txt,angle=0,color='#8795a5',fs=12){
    svg+='<text transform="translate('+x+' '+y+') rotate('+angle+')" text-anchor="middle" style="font: '+fs+'px Microsoft YaHei,sans-serif;paint-order:stroke;stroke:#ffffffaa;stroke-width:3px;stroke-linejoin:round;fill:'+color+'">'+txt+'</text>'
  }
  svg+='<g transform="rotate(-16 240 230)">'
  for(let x=-800;x<1900;x+=144) for(let y=-900;y<1300;y+=97){
    let c=rand()
    svg+='<rect x="'+x+'" y="'+y+'" width="138" height="91" rx="5" fill="'+(c<.15?'#cbe6cc':c<.27?'#f3f0e8':'#e8ebef')+'" stroke="#fff" stroke-width="4"/>'
    if(c<.15)continue
    for(let a=0;a<4;a++)for(let b=0;b<4;b++){
      if(rand()<.14)continue
      const bx=x+7+a*32+rand()*4,by=y+7+b*20,bw=14+rand()*14,bh=7+rand()*7
      svg+='<rect x="'+bx+'" y="'+by+'" rx="1" width="'+bw+'" height="'+bh+'" fill="#dce1e6"/>'
      // Use the same footprints as the illustrated blocks, outside the park and river.
      const co=Math.cos(-16*Math.PI/180),si=Math.sin(-16*Math.PI/180)
      const corners=[[0,0],[bw,0],[bw,bh],[0,bh]].map(([dx,dy])=>{
        const u=bx+dx-240,v=by+dy-230
        return [240+u*co-v*si,230+u*si+v*co]
      })
      const [cx,cy]=corners[0]
      const edge=110-61*Math.tanh((cx-356)/130)+34*Math.exp(-(((cx-865)/156)**2))
      if(cx>-400&&cx<1450&&cy>-490&&cy<edge-28&&Math.abs(cx-858+.34*(cy-120))>27&&Math.abs(cx-195+.23*(cy-180))>20)
        blocks.push({ring:corners.map(([i,j])=>L.latLng(demoCoord(i,j))),height:8+(Math.abs(Math.sin(cx*37+cy*12))**4)*32})
    }
  }
  for(let x=-576;x<1800;x+=432)road('M'+(x-3)+' -800v2400',11)
  for(let y=-582;y<1200;y+=291)road('M-900 '+(y-3)+'h2800',11)
  svg+='</g>'
  const park='M-750 460 Q-170 125 165 182 C415 208 447 11 697 63 S1074 167 1750 -300 L1780 242 Q1383 311 977 402 T394 590 Q-123 582 -730 779Z'
  path(park,'#d3ebcd')
  svg+='<clipPath id="park"><path d="'+park+'"/></clipPath><g clip-path="url(#park)">'
  for(let i=0;i<440;i++){
    const x=Math.round(rand()*1800-380), y=Math.round(rand()*650)
    svg+='<ellipse cx="'+x+'" cy="'+y+'" rx="'+(15+rand()*86)+'" ry="'+(10+rand()*40)+'" fill="'+['#b8dfbe','#c7e6c0','#a7d7b5','#e3f1ce'][i%4]+'" fill-opacity=".48" transform="rotate(-25 '+x+' '+y+')"/>'
  }
  for(let i=0;i<9;i++)path('M'+(i*135-160)+' 0q160 130 8 256t56 220t0 230','none','#f6f8eb',3)
  path('M-400 402 Q40 186 192 225 T451 166 Q595 92 710 139 T1250 57 M-260 340 Q17 228 211 318 T440 270 Q550 35 930 344 M230 136 Q356 290 510 200 T760 252 T1330 97','none','#f9fbf1',4)
  path('M334 295C294 251 383 276 420 236S536 155 588 200 559 277 514 257 466 308 432 300 384 348 334 295Z M620 295Q605 267 667 262T707 302Q646 340 620 295',' #aad9f7'.trim(),'#a3d3ee',2)
  path('M473 234 q40 -30 48 -11 t-48 11','#c6e6bf')
  svg+='</g>'
  const bank='M-740 437Q-340 258 -83 269C191 280 222 469 446 409S722 459 949 264 1433 88 1750 -221'
  const south='M-740 612Q-320 436 -119 438C160 440 193 637 460 565S772 613 1040 384 1498 224 1750 -15'
  path(bank+'L1750 1150H-740Z','#a9d8fa')
  path(south+'L1750 1150H-740Z','#e8ebed')
  road('M-740 420Q-340 241 -83 252C191 263 222 452 446 392S722 442 949 247 1433 71 1750 -238',4,'#fafff5','#c1deb8')
  road('M-750 460 Q-170 125 165 182 C415 208 447 11 697 63 S1074 167 1750 -300',12,'#fff8de','#e8d9ad')
  road('M-270 950 Q-160 644 82 370 T228 -137L329 -750',13)
  road('M1198 889L849 250Q826 206 868 100L1080 -600',15,'#fff6d6','#ecdbab')
  label(307,144,'滨 河 北 路',-23)
  label(923,397,'新 城 大 道',61)
  label(124,312,'锦 绣 路',-52)
  label(182,116,'锦绣花园',0,'#7c899b',13)
  label(403,52,'清溪路',-16)
  label(739,40,'翡翠名苑',0,'#7c899b',13)
  label(964,185,'东 湖 路',-16)
  label(385,242,'滨河公园',0,'#47905b',15)
  label(565,285,'观景台',0,'#47905b')
  label(686,211,'湿地花园',0,'#47905b')
  label(86,226,'绿荫广场',0,'#47905b')
  label(477,466,'清     溪     河',-9,'#559fce',16)
  label(97,401,'清   溪   河',22,'#559fce',14)
  const bounds=[demoCoord(-700,-550),demoCoord(1700,1050)]
  return L.imageOverlay('data:image/svg+xml;charset=UTF-8,'+encodeURIComponent(svg+'</svg>'),bounds,{pane:'tilePane'})
}
