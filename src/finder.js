const normalizePointText=s=>s.normalize('NFKC').toLowerCase().trim()
function list(){
  $('content').innerHTML='<div class="pointList"><div class="searchBox">'+ico('Search')+
    '<input id="pointQuery" type="search" autocomplete="off" aria-label="查找航点" placeholder="编号、名称、拍照后缀或 H" title="Ctrl + G 搜索，↑ ↓ 选择，Enter 定位"></div>'+
    '<div id="matchCount" role="status"></div><div class="table"><div class="listHead"><span>航点</span><span title="航点原值 · '+esc(modeLabel(route.mode))+'">'+shortDatum(route.mode)+' (m)</span><span title="速度 (m/s)">'+ico('Gauge')+'</span><span title="指令数">'+ico('Zap')+'</span></div><div id="list"></div></div></div>'
  const query=$('pointQuery'),results=$('list')
  let matches=[],cursor=0
  function findPoints(){
    const text=normalizePointText(query.value)
    const number=text.match(/^(?:航点\s*|第\s*)?(\d+)\s*(?:号|个航点)?$/)
    const index=text.match(/^索引\s*(\d+)$/)
    const suffix=text.match(/^(?:拍照)?后缀\s*(.+)$/)
    const words=text.split(/\s+/)
    matches=[]
    route.points.forEach((p,i)=>{
      if(number){if(i+1===+number[1])matches.push(i);return}
      if(index){if(p.index===+index[1])matches.push(i);return}
      if(text){
        const photos=p.acts.filter(isPhoto).map(a=>a.params)
        if(suffix){
          if(photos.some(a=>normalizePointText(a.fileSuffix||'')===suffix[1]))matches.push(i)
          return
        }
        const keys=normalizePointText([pointTitle(p,i),...photos.flatMap(a=>[a.label,a.fileSuffix])].join(' '))
        if(!words.every(w=>keys.includes(w)))return
      }
      matches.push(i)
    })
    const count=matches.length
    if(usableHome()&&(!text||['h','home','机场','推算机场','起飞','起飞点','参考起飞点','参考','起点'].includes(text)))matches.unshift(-1)
    $('matchCount').textContent=(text?'匹配 '+count+' / ':'共 ')+route.points.length+' 个航点'+(matches[0]===-1?' · 另含起飞点':'')
    results.innerHTML=matches.map(i=>{
      if(i===-1)return '<button class="homeRow" data-id="-1"><b><em>H</em>'+homeTitle()+'</b><span>椭球高 '+unit(route.home.alt)+'</span>'+ico('LocateFixed')+'</button>'
      const p=route.points[i],name=p.name||roleAt(i)||shotText(p)
      const hint=esc((name||pointTitle(p,i))+' · '+modeLabel(p.mode)+' · 索引 '+(p.index??'—')+' · 累计 '+fmt(p.dist,1)+' m')
      return '<button data-id="'+i+'" title="'+hint+'"><b><em>'+pad(i+1)+'</em>'+esc(name)+'</b><span>'+fmt(p.h)+'</span><span>'+fmt(p.speed)+'</span><span>'+p.acts.length+'</span></button>'
    }).join('')||'<p>未找到航点，请更换关键词</p>'
    results.scrollTop=0
    cursor=text?0:Math.max(0,matches.indexOf(homeFocus?-1:selected))
    highlightRow(matches[cursor],!!text)
  }
  results.onclick=e=>{
    const b=e.target.closest('[data-id]')
    if(b)locatePoint(+b.dataset.id)
  }
  query.oninput=findPoints
  query.onkeydown=e=>{
    if(e.isComposing)return
    if(e.key==='Enter')locatePoint(matches[cursor])
    else if(e.key==='ArrowUp'||e.key==='ArrowDown'){
      cursor=Math.max(0,Math.min(matches.length-1,cursor+(e.key==='ArrowUp'?-1:1)))
      highlightRow(matches[cursor])
    }else if(e.key==='Escape'){
      if(query.value){query.value='';findPoints()}
      else query.blur()
    }else return
    e.preventDefault()
    e.stopPropagation()
  }
  findPoints()
}
function highlightRow(i=homeFocus?-1:selected,filtering=false){
  const results=$('list')
  results.querySelector('.active')?.classList.remove('active')
  const b=results.querySelector('[data-id="'+i+'"]')
  if(!b)return
  b.classList.add('active')
  if(!filtering)b.scrollIntoView({block:'nearest'})
}
function locatePoint(i){
  if(i===-1&&usableHome()){
    closePlayer()
    endDrag()
    land.cancelFit()
    centered=homeFocus=true
    checkingGround=false
    centerPoint(true)
    showTab(2)
    drawMap()
    return
  }
  if(!route.points[i])return
  endDrag()
  choose(i,true,true)
}
function openFinder(){
  setPanel('sidebar',true)
  $('menu').hidden=true
  if(tab!==1)showTab(1)
  $('pointQuery').focus()
  $('pointQuery').select()
}
