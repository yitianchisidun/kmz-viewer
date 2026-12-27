// Perspective WebGL renderer. World positions are offsets from the mesh center
// in zoom-18 map pixels, with the vertical coordinate in meters.
function createGroundRenderer(canvas){
  const gl=canvas.getContext('webgl',{antialias:true,alpha:true})
  if(!gl)throw Error('此设备无法启用 WebGL')
  const program=gl.createProgram()
  function shader(type,src){
    const s=gl.createShader(type)
    gl.shaderSource(s,src);gl.compileShader(s)
    if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s))
    gl.attachShader(program,s)
    gl.deleteShader(s)
  }
  const derivatives=gl.getExtension('OES_standard_derivatives')
  shader(gl.VERTEX_SHADER,`
    attribute vec3 position;
    attribute vec3 color;
    attribute vec2 uv;
    uniform vec4 rotation;
    uniform vec4 offset;
    uniform vec4 projection;
    uniform mat4 pilot;
    uniform float aboard;
    varying vec2 tex;
    varying vec3 tint;
    varying highp float height;
    void main(){
      vec2 p=position.xy*offset.z+offset.xy;
      float x=p.x*rotation.x-p.y*rotation.y;
      float y=p.x*rotation.y+p.y*rotation.x;
      float z=position.z*offset.w-projection.z;
      float sy=y*rotation.z-z*rotation.w;
      float depth=y*rotation.w+z*rotation.z;
      float distance=1.-depth*projection.w;
      gl_Position=vec4(x*projection.x,-sy*projection.y,distance-.05,distance);
      if(aboard>.5)gl_Position=pilot*vec4(p.x,z,p.y,1.);
      tex=uv;tint=color; height=position.z;
    }`)
  shader(gl.FRAGMENT_SHADER,`
    ${derivatives?'#extension GL_OES_standard_derivatives : enable':''}
    precision highp float;
    varying vec2 tex;
    varying vec3 tint;
    varying highp float height;
    uniform sampler2D baseMap,farMap;
    uniform vec2 detail;
    uniform vec4 relief;
    uniform highp float aboard;
    void main(){
      vec3 rgb=tint;
      float z=height+relief.x;
      float interval=relief.w;
      float slope=${derivatives?'fwidth(z)':'0.45'};
      if(tex.x>-.5){
        vec2 uv=(tex-.5)*detail;
        vec4 close=texture2D(baseMap,uv+.5);
        vec4 far=texture2D(farMap,tex);
        float mixIn=1.-smoothstep(.34,.5,max(abs(uv.x),abs(uv.y)));
        float t=smoothstep(relief.y,relief.y+relief.z,z);
        vec3 terrain=mix(vec3(.15,.39,.34),vec3(.58,.70,.41),smoothstep(.0,.48,t));
        terrain=mix(terrain,vec3(.84,.73,.52),smoothstep(.46,.8,t));
        terrain=mix(terrain,vec3(.95,.91,.82),smoothstep(.78,1.,t));
        rgb=mix(mix(terrain,far.rgb,far.a),close.rgb,mixIn*close.a);
        if(interval>0.){
          float dist=abs(fract(z/interval+.5)-.5)*interval;
          float major=1.-step(.5,abs(mod(floor(z/interval+.5)+2.,5.)-2.));
          float width=clamp(slope,.03,interval*.28);
          float ink=smoothstep(.002,.04,slope)*(1.-smoothstep(.05,1.,dist/width))*(1.-smoothstep(interval*.3,interval*.85,slope));
          rgb=mix(rgb,terrain,.73)*(1.-ink*(.28+.22*major));
        }
        rgb*=tint;
      }
      float haze=.46*smoothstep(1.16,3.5,1./gl_FragCoord.w);
      if(aboard>.5)haze=.99*smoothstep(aboard*.32,aboard,1./gl_FragCoord.w);
      gl_FragColor=vec4(mix(rgb,vec3(.79,.87,.94),haze),1.);
    }`)
  gl.linkProgram(program)
  if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error('地图着色器初始化失败')
  gl.useProgram(program)
  gl.enable(gl.DEPTH_TEST)
  gl.depthFunc(gl.LEQUAL)
  const ground=gl.createBuffer(),indices=gl.createBuffer(),city=gl.createBuffer()
  const attrs=[['position',3,0],['color',3,3],['uv',2,6]].map(([name,size,start])=>{
    const loc=gl.getAttribLocation(program,name)
    gl.enableVertexAttribArray(loc)
    return {loc,size,start}
  })
  function bind(buffer){
    gl.bindBuffer(gl.ARRAY_BUFFER,buffer)
    for(const {loc,size,start} of attrs)gl.vertexAttribPointer(loc,size,gl.FLOAT,false,32,start*4)
  }
  for(let i=0;i<2;i++){
    gl.activeTexture(gl.TEXTURE0+i)
    gl.bindTexture(gl.TEXTURE_2D,gl.createTexture())
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR)
    for(const axis of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(gl.TEXTURE_2D,axis,gl.CLAMP_TO_EDGE)
  }
  gl.uniform1i(gl.getUniformLocation(program,'farMap'),1)
  const uniforms=['rotation','offset','projection','detail','relief','pilot','aboard'].map(n=>gl.getUniformLocation(program,n))
  let count=0,cityCount=0,indexType
  return {
    wideIndices:!!gl.getExtension('OES_element_index_uint'),
    texture(atlas,ctx){
      gl.uniform2f(uniforms[3],ctx.w/ctx.nearW,ctx.h/ctx.nearH)
      for(const [i,img] of [atlas,ctx.distant].entries()){
        gl.activeTexture(gl.TEXTURE0+i)
        gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,img)
      }
    },
    upload(model){
      gl.bindBuffer(gl.ARRAY_BUFFER,ground)
      gl.bufferData(gl.ARRAY_BUFFER,model.vertices,gl.STATIC_DRAW)
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,indices)
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,model.indices,gl.STATIC_DRAW)
      indexType=model.indices.BYTES_PER_ELEMENT===2?gl.UNSIGNED_SHORT:gl.UNSIGNED_INT
      count=model.indices.length
    },
    buildings(vertices){
      gl.bindBuffer(gl.ARRAY_BUFFER,city)
      gl.bufferData(gl.ARRAY_BUFFER,vertices,gl.STATIC_DRAW)
      cityCount=vertices.length/8
    },
    draw(w,h,cam,ox,oy,scale,meters,pivot,relief,pilot=null){
      const ratio=pilot?flightRatio(w,h):Math.min(2,devicePixelRatio)
      if(canvas.width!==Math.round(w*ratio)||canvas.height!==Math.round(h*ratio)){
        canvas.width=Math.round(w*ratio);canvas.height=Math.round(h*ratio)
      }
      gl.viewport(0,0,canvas.width,canvas.height)
      gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT)
      gl.uniform4f(uniforms[0],cam.ca,cam.sa,cam.ct,cam.st)
      gl.uniform4f(uniforms[1],ox,oy,scale,meters)
      gl.uniform4f(uniforms[2],2/w,2/h,pivot,1/cam.focal)
      gl.uniform4fv(uniforms[4],relief)
      gl.uniform1f(uniforms[6],pilot?.distance||0)
      if(pilot)gl.uniformMatrix4fv(uniforms[5],false,pilot.matrix)
      bind(ground)
      gl.drawElements(gl.TRIANGLES,count,indexType,0)
      if(cityCount){bind(city);gl.drawArrays(gl.TRIANGLES,0,cityCount)}
    }
  }
}

// Adjacent ground triangles share their vertices. Preserve the same diagonal
// for WebGL and ground-marker interpolation, including holes in local rasters.
function buildMesh(width,height,sample,meters,textureUV,spacing,wideIndices){
  const detailed=spacing<8&&width/meters<18000
  const target=detailed?352:Math.max(112,Math.min(288,2*Math.ceil(width/meters/spacing*.22)))
  const n=Math.min(wideIndices?352:254,target),stride=n+1
  const vertices=new Float32Array(stride*stride*8),grid=[],axis=new Float64Array(stride)
  const indices=stride*stride>65536?new Uint32Array(n*n*6):new Uint16Array(n*n*6)
  for(let i=0;i<=n;i++){
    const t=2*i/n-1
    axis[i]=(detailed ? .135*t+.865*t**5 : .21*t+.79*t**5)/2
  }
  for(let j=0;j<=n;j++){
    const row=new Float32Array(stride),y=axis[j]*height
    grid.push(row)
    for(let i=0;i<=n;i++){
      const x=axis[i]*width,z=sample(x,y),k=(stride*j+i)*8
      row[i]=z??NaN
      if(z==null)continue
      const uv=textureUV?.(x,y,i,j)
      vertices[k]=x;vertices[k+1]=y;vertices[k+2]=z
      vertices[k+6]=uv?uv[0]:axis[i]+.5;vertices[k+7]=uv?uv[1]:axis[j]+.5
    }
  }
  let used=0
  for(let j=0;j<=n;j++)for(let i=0;i<=n;i++){
    const row=grid[j],v=j*stride+i,k=v*8
    if(!Number.isFinite(row[i]))continue
    const a=Number.isFinite(row[i-1])?i-1:i,b=Number.isFinite(row[i+1])?i+1:i
    const c=j&&Number.isFinite(grid[j-1][i])?j-1:j,d=j<n&&Number.isFinite(grid[j+1][i])?j+1:j
    const dx=(row[b]-row[a])*meters/((axis[b]-axis[a])*width||1)
    const dy=(grid[d][i]-grid[c][i])*meters/((axis[d]-axis[c])*height||1)
    const sun=(.48+.66*dx+.58*dy)/Math.sqrt(1+dx*dx+dy*dy)
    const light=Math.max(.49,Math.min(1.48,1.03+1.55*(sun-.48)))
    vertices[k+3]=light;vertices[k+4]=light;vertices[k+5]=light+.09*(1-light)
    if(!j||!i||!Number.isFinite(grid[j-1][i-1]+grid[j-1][i]+row[i-1]))continue
    indices[used++]=v-stride-1;indices[used++]=v-1;indices[used++]=v-stride
    indices[used++]=v-stride;indices[used++]=v-1;indices[used++]=v
  }
  return {vertices,indices:indices.subarray(0,used),sample:triangleSampler(axis,grid,width,height)}
}

const roofCache=new WeakMap()
function buildCity(buildings,sample,origin,datum,lookup){
  let capacity=0
  for(const b of buildings)for(const r of b.rings)capacity+=r.length*9+6
  const data=new Float32Array(capacity*8)
  const roofs=[]
  let used=0
  function point(x,y,z,red,green,blue){
    data[used++]=x;data[used++]=y;data[used++]=z
    data[used++]=red;data[used++]=green;data[used++]=blue
    data[used++]=-1;data[used++]=0
  }
  for(const building of buildings){
    const {rings,low}=building
    // A corner on a slope is not the floor datum. Integrate ground elevation
    // along the outer ring so neither vertex order nor dense corners bias it.
    const outer=rings[0]
    const ground=outer.map(p=>sample(p.x-origin.x,p.y-origin.y))
    if(ground.some(z=>z==null))continue
    let length=0,sum=0,min=Infinity,max=-Infinity
    for(let i=0,j=outer.length-1;i<outer.length;j=i++){
      const edge=outer[i].distanceTo(outer[j])
      sum+=edge*(ground[i]+ground[j])*.5
      length+=edge
      min=Math.min(min,ground[i]);max=Math.max(max,ground[i])
    }
    if(!length)continue
    const bottom=sum/length
    let roof=roofCache.get(building)
    if(!roof){
      const outline=[],holes=[]
      for(const ring of rings){
        if(outline.length)holes.push(outline.length/2)
        for(const p of ring)outline.push(p.x,p.y)
      }
      roof={outline,indices:earcut(outline,holes)}
      roofCache.set(building,roof)
    }
    if(!roof.indices.length)continue
    const adjustment=lookup?.(building)
    const height=adjustment?(adjustment.altitude==null?adjustment.value:adjustment.altitude-datum-bottom):building.height
    if(height<=low)continue
    const top=bottom+height
    roofs.push({building,top,height,adjustment,range:max-min})
    for(const i of roof.indices)point(roof.outline[2*i]-origin.x,roof.outline[2*i+1]-origin.y,top,.95,.968,.987)
    for(const ring of rings){
      const a=ring.at(-1)
      const groundAt=i=>ring===outer?ground[i]:sample(ring[i].x-origin.x,ring[i].y-origin.y)??bottom
      let x=a.x-origin.x,y=a.y-origin.y,z=groundAt(ring.length-1)
      for(let i=0;i<ring.length;i++){
        const b=ring[i]
        const u=b.x-origin.x,v=b.y-origin.y,dx=x-u,dy=v-y
        const len=Math.sqrt(dx*dx+dy*dy)
        if(len<.001)continue
        const next=groundAt(i)
        const shade=.69+.125*(dx*.5+dy*.866)/len
        const r=shade-.046,g=shade+.018,blue=shade+.087
        const foot=low>0?bottom+low:Math.min(bottom,z,next)-.6
        point(x,y,foot,r,g,blue);point(u,v,foot,r,g,blue);point(x,y,top,r,g,blue)
        point(x,y,top,r,g,blue);point(u,v,foot,r,g,blue);point(u,v,top,r,g,blue)
        x=u;y=v;z=next
      }
    }
  }
  return {vertices:data.subarray(0,used),roofs}
}

function triangleSampler(axis,grid,width,height){
  function cell(t){
    let a=0,b=axis.length-1
    while(b-a>1){
      const i=(a+b)>>1
      if(t<axis[i])b=i
      else a=i
    }
    return [a,(t-axis[a])/(axis[b]-axis[a])]
  }
  return (x,y)=>{
    if(Math.abs(x)>width/2||Math.abs(y)>height/2)return null
    const [i,u]=cell(x/width),[j,v]=cell(y/height)
    const a=grid[j][i],b=grid[j+1][i],c=grid[j][i+1],d=grid[j+1][i+1]
    if(!Number.isFinite(a+b+c+d))return null
    return u+v<=1?a+u*(c-a)+v*(b-a):d+(1-u)*(b-d)+(1-v)*(c-d)
  }
}
