import * as T from './vendor/three.module.min.js';

// The normal atlas follows each original stroke, including its counters. The
// broad body reflection and the narrow glaze reflection have different widths.
export const inkSurface = `
  uniform sampler2D uInkRelief;
  uniform float uDusk,uLampAngle;
  varying vec2 vInkUV;
  varying vec3 vInkAxis;
  varying float vInkCap;
  vec3 kilnGlaze(vec3 normal, vec3 viewPoint) {
    vec3 eye=normalize(-viewPoint);
    vec3 coat = texture2D(uInkRelief,vInkUV).rgb;
    vec3 tangent = vInkAxis-normal*dot(normal,vInkAxis);
    tangent /= max(.001,length(tangent));
    vec2 slope = (coat.rg*255.-128.)/115.;
    vec3 n = normalize(normal + vInkCap*(tangent*slope.x+cross(normal,tangent)*slope.y));
    vec3 r = normalize(reflect(-eye,n)+vec3(.14*viewPoint.xy,0.));
    float c=cos(uLampAngle),s=sin(uLampAngle);
    r.xz=mat2(c,-s,s,c)*r.xz;
    float grazing=pow(1.-max(0.,dot(n,eye)),3.);
    float pool = 1.-coat.b;
    vec3 ink = mix(vec3(.012,.018,.024),vec3(.072,.092,.113),uDusk);
    ink *= (1.-.44*pool*vInkCap)*(.66+.34*max(0.,dot(n,normalize(vec3(-.42,.68,.75)))));
    float sweep = exp(-pow((r.y+.54*r.x-.12)/.48,2.));
    float window = exp(-pow((r.y+.61*r.x-.28)/.20,2.)) * smoothstep(-.44,.78,r.z);
    float edge = exp(-pow((r.x-.62+.25*r.y)/.14,2.));
    float left = exp(-pow((r.x+.69+.32*r.y)/.23,2.))*smoothstep(-.08,.6,r.z);
    vec3 sky = vec3(.38,.57,.60)*left + vec3(.22,.30,.36)*sweep + vec3(.66,.76,.78)*window
             + vec3(.64,.56,.67)*edge + vec3(.20,.17,.15)*max(0.,-r.y);
    return ink + sky*(.145+.47*grazing)*(1.+.27*uDusk);
  }
`;

export function inkCoords(x,y) { return [(x+3.8)/7.6,(y+1.4)/2.8]; }

// ExtrudeGeometry duplicates vertices per triangle. Share curved shoulder normals
// while keeping the cut ends and the flat cap distinct.
function smoothGlazeEdges(geometry) {
  const {position,normal}=geometry.attributes;
  const adjacent=new Map();
  for(let i=geometry.groups[0].count;i<position.count;i++){
    const key=[position.getX(i),position.getY(i),position.getZ(i)]
      .map(v=>Math.round(v*1e5)).join('/');
    if(!adjacent.has(key)) adjacent.set(key,[]);
    adjacent.get(key).push(i);
  }
  for(const indices of adjacent.values()){
    const originals=indices.map(i=>new T.Vector3().fromBufferAttribute(normal,i));
    indices.forEach((index,i)=>{
      const sum=new T.Vector3();
      for(const direction of originals) if(direction.dot(originals[i])>.84) sum.add(direction);
      sum.normalize();
      normal.setXYZ(index,sum.x,sum.y,sum.z);
    });
  }
}

export function prepareGlazeGeometry(geometry,center) {
  smoothGlazeEdges(geometry);
  const pos=geometry.attributes.position, uv=[];
  for(let i=0;i<pos.count;i++) uv.push(...inkCoords(pos.getX(i)+center.x,pos.getY(i)+center.y));
  geometry.setAttribute('inkUV',new T.Float32BufferAttribute(uv,2));
}

export function makeInkMaterial(relief) {
  return new T.ShaderMaterial({
    uniforms:{uInkRelief:{value:relief},uDusk:{value:0},uLampAngle:{value:0}},
    vertexShader:`
      attribute vec2 inkUV;
      varying vec2 vInkUV;
      varying vec3 vInkAxis,vN,vPoint;
      varying float vInkCap;
      void main(){
        vec4 p=modelViewMatrix*vec4(position,1.);
        vInkUV=inkUV; vInkAxis=normalize(modelViewMatrix[0].xyz);
        vInkCap=smoothstep(.1,.97,normal.z);
        vN=normalMatrix*normal; vPoint=p.xyz;
        gl_Position=projectionMatrix*p;
      }`,
    fragmentShader:`varying vec3 vN,vPoint;
      ${inkSurface}
      void main(){
        gl_FragColor=vec4(kilnGlaze(normalize(vN),vPoint),1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}
