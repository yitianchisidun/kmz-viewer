// Local layout controls. Changing panels leaves the current camera and selection intact.
function setPanel(id,visible){
  const stats=id==='stats',button=$(stats?'toggleStats':'toggleSide')
  $(id).hidden=!visible
  if(!stats&&visible&&playback?.sideDirty)refreshFlightSide()
  button.setAttribute('aria-expanded',visible)
  button.title=(visible?'收起':'显示')+(stats?'航线概览':'航点侧栏')
}
$('toggleStats').onclick=()=>setPanel('stats',$('stats').hidden)
$('toggleSide').onclick=()=>setPanel('sidebar',$('sidebar').hidden)
function setMapStatus(full,summary,level='normal'){
  $('plane').textContent=full
  const b=$('mapStatus')
  b.dataset.level=level
  $('surfaceState').textContent=space?summary:'2D 视图'
  $('surfaceState').title=full
  $('surfaceState').dataset.level=level
  b.innerHTML='<i></i>'+esc(summary)+ico('Info')
  b.setAttribute('aria-label',full+'，查看地图数据状态')
}
function mapNote(open){
  $('mapNote').hidden=!open
  $('mapStatus').setAttribute('aria-expanded',open)
  if(open)$('mapNoteBody').textContent=$('plane').title
}
$('mapStatus').onclick=()=>mapNote($('mapNote').hidden)
new MutationObserver(()=>{if(!$('mapNote').hidden)$('mapNoteBody').textContent=$('plane').title})
  .observe($('plane'),{attributes:true,attributeFilter:['title']})
document.addEventListener('click',e=>{if(!e.target.closest('#mapHealth'))mapNote(false)})
document.addEventListener('keydown',e=>{
  if(e.key!=='Escape'||$('mapNote').hidden)return
  mapNote(false)
  $('mapStatus').focus()
  e.stopImmediatePropagation()
})
// Icon actions share a short, viewport-clamped tooltip for mouse and keyboard.
const tip=$('toolTip')
let tipTarget
function hideTip(){tip.hidden=true;tipTarget=null}
function revealTip(e){
  if(e.type==='focusin'&&!e.target.matches(':focus-visible'))return
  const el=e.target.closest('[data-tip]')
  if(!el||el===tipTarget)return
  tipTarget=el
  tip.textContent=el.dataset.tip
  tip.hidden=false
  const r=el.getBoundingClientRect(),w=tip.offsetWidth,h=tip.offsetHeight
  tip.style.left=Math.max(6,Math.min(innerWidth-w-6,r.left+(r.width-w)/2))+'px'
  tip.style.top=(r.top>h+12?r.top-h-7:r.bottom+7)+'px'
}
for(const el of document.querySelectorAll('#cameraModes button,#rangeAll,#playInfo,#closePlay,#controls button')){
  el.setAttribute('aria-label',el.getAttribute('aria-label')||el.textContent.trim()||el.title)
  el.dataset.tip=el.title
  el.removeAttribute('title')
}
document.addEventListener('pointerover',revealTip)
document.addEventListener('focusin',revealTip)
document.addEventListener('pointerout',e=>{if(tipTarget&&(!(e.relatedTarget instanceof Node)||!tipTarget.contains(e.relatedTarget)))hideTip()})
for(const event of ['focusout','pointerdown','keydown','scroll'])document.addEventListener(event,hideTip,true)
window.addEventListener('blur',hideTip)
window.addEventListener('resize',hideTip)
