const fs=require('fs')
const read=f=>fs.readFileSync(f,'utf8')
const lucide=require('./vendor/lucide/dist/cjs/lucide.js')
const names='FileText CircleHelp Download FolderOpen Layers ChevronDown Scan Plus Minus ChartSpline X Navigation MapPin Route Clock3 PlaneTakeoff House Gauge Camera Video Rotate3d Pause RotateCw ZoomIn Focus Zap ChevronLeft ChevronRight ArrowUpFromLine ScanLine Check Building2 Search Calculator LocateFixed Maximize Minimize Play SkipBack SkipForward Info RotateCcw PanelTop PanelRight Mountain Box Eye ArrowRight TriangleAlert FileCode2 Aperture MoveVertical MoveHorizontal Compass Orbit Ruler CloudDownload Map SlidersHorizontal RefreshCcw Maximize2 Minimize2 Images Square'
const render=([tag,attrs,sub=[]])=>'<'+tag+' '+Object.entries(attrs).map(([k,v])=>k+'="'+v+'"').join(' ')+'>'+sub.map(render).join('')+'</'+tag+'>'
const icons={}
for(const name of names.split(' '))icons[name]=render(lucide[name]).replace('<svg ','<svg class="icon" aria-hidden="true" ')
const licenses=['../node_modules/three/LICENSE','../node_modules/hyparquet/LICENSE','../node_modules/fzstd/LICENSE','geotiff/LICENSE','leaflet/LICENSE','fflate/LICENSE','lucide/LICENSE','webview/LICENSE.txt','webview/NOTICE.txt','pbf/LICENSE','vector-tile/LICENSE.txt','point-geometry/LICENSE','ieee754/LICENSE','earcut/LICENSE'].map(f=>f+'\n'+read(f.startsWith('../')?f.slice(3):'vendor/'+f)).join('\n\n')
function moduleCode(name,path,dependency){
  return 'const '+name+'=((module,require)=>{\n'+read('vendor/'+path+'.js')+'\nreturn module.exports})({},()=>'+dependency+');\n'
}
const mvt=moduleCode('PointGeometry','point-geometry/index','null')+
  moduleCode('TileFeature','vector-tile/lib/vectortilefeature','PointGeometry')+
  moduleCode('TileLayer','vector-tile/lib/vectortilelayer','TileFeature')+
  moduleCode('VectorTile','vector-tile/lib/vectortile','TileLayer')
const grids=['egm96','mountain'].map(f=>fs.readFileSync('src/data/'+f+'.z').toString('base64'))
const worker=require('esbuild').buildSync({entryPoints:['src/buildings-worker.js'],bundle:true,platform:'browser',write:false,minify:true}).outputFiles[0].text
const script=['vendor/leaflet/dist/leaflet.js','vendor/fflate/umd/index.js','vendor/pbf/dist/pbf.js','vendor/earcut/dist/earcut.min.js'].map(read).join('\n;\n').replace(/^\/\/# sourceMappingURL=.*$/gm,'')+
  '\n;(()=>{\n'+mvt+'const buildingWorkerCode='+JSON.stringify(worker)+';const grids=window.kmzGrids;const icons='+JSON.stringify(icons)+'\n'+['aircraft','parser','datum','demo','mountain','actions','view','heights','map','globe','online','sources','survey','landscape','orbit','finder','wpml','rules','dynamics','turns','finish','timeline','viewtrack','player','guidance','cockpit','model-lab','layout','main'].map(f=>read('src/'+f+'.js')).join('\n;\n')+'\n})();'
const html=read('src/index.html').replace('<!--LAB-->',()=>read('src/model-lab.html')).replace('/*CSS*/',()=>read('vendor/leaflet/dist/leaflet.css')+'\n'+read('src/app.css')+'\n'+read('src/model-lab.css')).replace('/*JS*/',()=>script.replaceAll('</script','<\\/script'))
fs.mkdirSync('build',{recursive:true})
// Keep the decoder and embedded grids outside NavigateToString's size limit.
const desktop=html+'\n<!--\n'+licenses.replaceAll('-->','-- >')+'\n-->'
if(Buffer.byteLength(desktop)>1500000)throw Error('Desktop HTML is too large for NavigateToString')
fs.writeFileSync('build/desktop.html',desktop)
const decoder=read('vendor/geotiff/dist-browser/geotiff.js').replace(/^\/\/# sourceMappingURL=.*$/gm,'')
const cameraCode=require('esbuild').buildSync({entryPoints:['src/camera.mjs'],bundle:true,platform:'browser',format:'iife',globalName:'KMZCamera',write:false,minify:true}).outputFiles[0].text
const runtime=cameraCode+'\n;'+decoder+'\n;window.kmzGrids='+JSON.stringify(grids)+';\n'
fs.writeFileSync('build/runtime.js',runtime)
fs.writeFileSync('build/index.html',desktop.replace('<script>',()=>'<script>'+runtime.replaceAll('</script','<\\/script')))
