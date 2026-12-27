import * as T from 'three'

// Local, versioned triangle cache. It contains geometry only, no scripts or URLs.
// Positions in 0.01 mm, signed normals, palette index, then uint32 triangle indices.
export function readCad(model,bytes){
  if(bytes.length>12000000||String.fromCharCode(...bytes.subarray(0,4))!=='CAD'+model[0])throw Error('Invalid CAD header')
  const palette=[0xbfc3c7,0xa9afb5,0x888f94,0x303339,0x565a60,0x191f25,0x10232e].map(c=>new T.Color(c))
  const parts=[],data=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength)
  let offset=4
  for(let part=0;part<4;part++){
    const count=data.getUint32(offset,true),size=data.getUint32(offset+4,true)
    offset+=8
    if(!count||!size||size%3||offset+count*10+size*4>bytes.length)throw Error('Invalid CAD geometry')
    const position=new Float32Array(count*3),color=new Uint8Array(count*3)
    for(let i=0;i<position.length;i++,offset+=2)position[i]=data.getInt16(offset,true)*.01
    const normal=new Int8Array(bytes.buffer,bytes.byteOffset+offset,count*3)
    offset+=normal.length
    for(let i=0;i<count;i++){
      const c=palette[bytes[offset++]]
      if(!c)throw Error('Invalid CAD palette')
      color[3*i]=Math.round(c.r*255);color[3*i+1]=Math.round(c.g*255);color[3*i+2]=Math.round(c.b*255)
    }
    const index=new Uint32Array(size)
    for(let i=0;i<size;i++,offset+=4){
      index[i]=data.getUint32(offset,true)
      if(index[i]>=count)throw Error('Invalid CAD index')
    }
    const geo=new T.BufferGeometry()
    geo.setIndex(new T.BufferAttribute(index,1))
    geo.setAttribute('position',new T.BufferAttribute(position,3))
    geo.setAttribute('normal',new T.BufferAttribute(normal,3,true))
    geo.setAttribute('color',new T.BufferAttribute(color,3,true))
    parts.push(geo)
  }
  if(offset!==bytes.length)throw Error('Invalid CAD length')
  return parts
}

export function fitCad(frame,parts,lens,batch,paints){
  const {root,yaw,roll,pitch,rotors,model}=frame
  const small=model==='3TD'
  const body=root.getObjectByName('Airframe')
  const pivot=small?[0,-42,-125]:[0,-66,-130.15]
  // Keep the software's propellers. DJI's rotors are swept clearance volumes.
  const material=new T.MeshStandardMaterial({vertexColors:true,metalness:.11,roughness:.56,side:T.DoubleSide})
  function replace(node,part,keep,origin){
    for(const obj of [...node.children])if(obj!==keep){
      node.remove(obj)
      obj.geometry?.dispose()
    }
    const mesh=new T.Mesh(parts[part],material)
    mesh.position.set(...origin).negate()
    return mesh
  }
  yaw.position.set(0,small?-15:-26,small?-109:-110)
  yaw.scale.setScalar(1)
  roll.position.set(...pivot).sub(yaw.position)
  pitch.position.set(0,0,0)
  const shell=replace(body,0,null,[0,0,0])
  yaw.add(replace(yaw,1,roll,yaw.position.toArray()))
  roll.add(replace(roll,2,pitch,pivot))
  const camera=replace(pitch,3,null,pivot)
  const {teal,blue,violet,black,carbon,copper,edge}=paints
  const windows=small?[[1.6,25.5,85.7,4.7,teal],[8.4,8.5,84,7.6,violet],[-13.9,8.3,85.7,6.8,teal]]:
    [[-12.8,23.9,133.3,6.8,teal],[11,23.5,132.2,7.6,blue],[16.2,2.7,140.7,7.8,violet],[-7.1,2.6,137.3,9.2,teal],[16.4,-15.8,127.4,5.3,blue]]
  for(const [x,y,z,r,paint] of windows)lens(pitch,-x,y-(small?13:6),(small?67.4:115.1)-z,r,paint)
  for(const s of [-1,1]){
    lens(body,s*31,small?3:-8,small?-135:-146,small?5.2:5.9,blue)
  }
  for(const rotor of rotors){
    const front=rotor.position.z<0
    rotor.position.y=small?(front?72:73):(front?84:96)
    rotor.scale.set(small?1.09:1.08,1,small?1.09:1.08)
    if(small)continue
    const motor=new T.Group()
    motor.position.copy(rotor.position)
    body.add(motor)
    for(const [y,r,h,mat] of [[-24,14,5,black],[-20.5,13,3,copper],[-12.5,15,14,carbon],[-5,13,2,edge],[-3,9,3,black]]){
      const bell=new T.Mesh(new T.CylinderGeometry(r,r,h,36),mat)
      bell.position.y=y;motor.add(bell)
    }
  }
  batch(body);batch(pitch)
  body.add(shell);pitch.add(camera)
  frame.cad=true
  frame.opticalCenter=small?[-8.4,-4.5,-19]:[-11,17.5,-19.8]
}
