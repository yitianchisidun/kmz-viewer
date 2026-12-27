// DJI Cloud API product-support.html and common-element.html / droneInfo.
// Keep file identity separate from the selected simulator and render asset.
// Flight and optical data sources are indexed by model in WPML-审查.md.
const aircraftNames=new Map(Object.entries({
  '60-0':'M300 RTK','89-0':'M350 RTK','67-0':'M30','67-1':'M30T',
  '77-0':'M3E','77-1':'M3T','77-3':'M3TA','91-0':'M3D','91-1':'M3TD',
  '99-0':'M4E','99-1':'M4T','100-0':'M4D','100-1':'M4TD',
  '103-0':'M400','130-0':'M5TD','139-0':'M5T'
}))
const aircraftSeries=new Map(Object.entries({'67':'M30 系列','77':'Mavic 3 行业系列','91':'M3D 系列','99':'Matrice 4 系列','100':'M4D 系列'}))
const flightSpecs=new Map(Object.entries({
  '60':{up:5,down:4,yaw:100},'89':{up:6,down:5,yaw:100},'67':{up:6,down:5,yaw:100},
  '77':{up:6,down:6,yaw:200,pitch:100},'91':{up:6,down:6,yaw:250,pitch:100},
  '99':{up:10,down:8,pitch:100},'100':{up:6,down:6,yaw:200,pitch:100},
  '103':{up:10,down:8,yaw:100},'130':{up:6,down:6,yaw:75,pitch:100},'139':{up:10,down:8,pitch:100}
}))
const dockModels={
  '3D':{asset:'3TD',pitch:35,mechanical:[-135,45],lenses:[[24,84],[162,15]]},
  '3TD':{asset:'3TD',pitch:35,mechanical:[-135,45],lenses:[[24,82],[162,15]]},
  '4D':{asset:'4TD',pitch:35,mechanical:[-140,50],lenses:[[24,84],[70,35],[168,15]]},
  '4TD':{asset:'4TD',pitch:90,mechanical:[-140,113],lenses:[[24,82],[70,35],[168,15]]}
}
const otherOptics=new Map([
  ['M3E',dockModels['3D'].lenses],['M3T',dockModels['3D'].lenses],
  ['M4E',dockModels['4D'].lenses],['M4T',dockModels['4TD'].lenses],
  ['M30',[[24,84]]],['M30T',[[24,84]]],
  ['M5TD',[[23.5,85.7],[70,35],[252,9.7]]],['M5T',[[23.5,85.7],[70,35],[252,9.7]]]
])
function aircraftLimits(r){
  return flightSpecs.get(r.drone)
}
function modelId(raw){
  return /^\d+$/.test(raw)?String(Number(raw)):raw
}
function resolveAircraft(primary={},template={}){
  const main=modelId(primary.type||''),backup=modelId(template.type||'')
  const sub1=modelId(primary.sub||''),sub2=modelId(template.sub||'')
  const defaulted=!main&&!backup
  const drone=main||backup||'100'
  // Never pair a subtype with an unmatched aircraft family.
  const supplement=!!(main&&!sub1&&main===backup&&sub2)
  const sub=defaulted?'1':main?sub1||(supplement?sub2:''):sub2
  const conflict=!!(main&&backup&&(main!==backup||sub1&&sub2&&sub1!==sub2))
  const exact=aircraftNames.get(drone+'-'+sub)
  const family=aircraftSeries.get(drone)
  const name=exact||(!sub?(family||aircraftNames.get(drone+'-0')):null)||'未知机型'
  const source=defaulted?'文件未设机型，默认 M4TD':supplement?'执行文件主型号，模板补充子型号':main?'文件读取':'模板补充'
  const lab=exact&&Object.hasOwn(dockModels,exact.slice(1))?exact.slice(1):null
  const asset=dockModels[lab]?.asset||(drone==='91'?'3TD':'4TD')
  const lenses=dockModels[lab]?.lenses||otherOptics.get(name)
  const aircraft={primary,template,defaulted,conflict,supplement,source,name,lab,asset,lenses,known:!!exact}
  return {drone,sub,aircraft}
}
// Use published diagonal fields of view at fixed lens positions. The zoom
// between them and beyond the published positions is only an approximation.
function lensAngle(lenses,focal){
  const [wide,angle]=lenses[0]
  const f=focal>0?focal:wide
  const idx=lenses.findIndex(([mm])=>mm>=f)
  if(idx>0){
    const [a,x]=lenses[idx-1],[b,y]=lenses[idx]
    return x*Math.pow(y/x,Math.log(f/a)/Math.log(b/a))
  }
  const [mm,deg]=idx<0?lenses.at(-1):[wide,angle]
  return 360/Math.PI*Math.atan(Math.tan(deg*Math.PI/360)*mm/f)
}
function limitsText(r){
  const spec=aircraftLimits(r)
  if(!spec)return '机型未匹配，按输入的转速上限估算'
  const fields=[spec.up===spec.down?'升降 '+spec.up+' m/s':'上升 '+spec.up+'、下降 '+spec.down+' m/s']
  if(spec.yaw)fields.push('机体角速度 '+spec.yaw+'°/s')
  if(spec.pitch)fields.push('云台俯仰 '+spec.pitch+'°/s')
  return fields.join(' · ')
}
function aircraftLabel(a){
  return a.defaulted?'默认 M4TD':a.name
}
function aircraftPanel(r){
  const a=r.aircraft
  const original=x=>[x.type||'缺失',x.sub||'缺失'].map(esc).join(' / ')
  const info=[['机型来源',a.source]]
  for(const x of [a.primary,a.template]){
    if(x.path&&(x.type||x.sub))info.push([esc(x.path.split('/').pop()),original(x)])
  }
  if(a.defaulted)info.push(['模拟编号','100 / 1'])
  if(a.conflict)info.push(['编号冲突','采用执行文件'])
  if(!a.known&&!a.defaulted)info.push(['型号不完整或未收录','保留文件编号'])
  info.push(['三维外观',a.lab===a.asset?'M'+a.asset:a.lab?'M'+a.asset+' 同系列示意':'M'+a.asset+' 替代机模'])
  if(a.lab)info.push(['可控俯仰','−90° 至 +'+dockModels[a.lab].pitch+'°'])
  if(a.lenses)info.push(['镜头参考',a.lenses.map(([f])=>f+' mm').join(' / ')])
  else info.push(['视场参考','M4TD 示意'])
  return '<details id="aircraftInfo"><summary>'+ico('Box')+'飞行器<span>'+aircraftLabel(a)+'</span>'+ico('ChevronDown')+'</summary>'+
    rows(info)+'<p>droneEnumValue / droneSubEnumValue<br>仿真参考上限 · '+limitsText(r)+'</p></details>'
}
