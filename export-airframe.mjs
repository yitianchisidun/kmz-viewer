// Export the visual model independently of the flight viewer. No flight or place data included.
import {writeFile} from 'node:fs/promises'
import {GLTFExporter} from 'three/examples/jsm/exporters/GLTFExporter.js'
import {makeAircraft} from './src/airframe.mjs'
globalThis.FileReader??=class {
  async readAsArrayBuffer(blob){
    this.result=await blob.arrayBuffer()
    this.onloadend?.()
  }
}
for(const model of ['4TD','3TD']){
  const {root}=makeAircraft(model)
  const data=await new GLTFExporter().parseAsync(root,{binary:true,trs:true})
  await writeFile('Matrice-'+model+'-visual.glb',new Uint8Array(data))
}
