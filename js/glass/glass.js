import * as THREE from './vendor/three.module.min.js';

import { cutLens, crownSlope } from './cut-lens.js';

import { hammerRelief } from './hammered.js';
import { fracturePoint } from './fracture-profile.js';

const surfaceTypes = { optical: 0, fluted: 1, wave: 2, hybrid: 3, hammered: 4 };

export const QUALITY = {
  low: { segments: 96, rows: 36, pixelRatio: 1, maxPixels: 850000, samples: 0 },
  medium: { segments: 192, rows: 64, pixelRatio: 1.5, maxPixels: 1700000, samples: 2 },
  high: { segments: 288, rows: 96, pixelRatio: 2, maxPixels: 2800000, samples: 4 },
};

const defaults = {
  type: 'fluted', width: 3, height: 4, thickness: .18, bevel: .065,
  hammerDepth: .061, fluteDensity: 24, fluteDepth: .017, waveAmplitude: .16, waveFrequency: 2.1,
  ior: 1.5, refractionStrength: 1, roughness: .035, opacity: 1,
  edgeColor: '#aeb9c8', quality: 'medium', position: [0, 0, 0], rotation: [0, 0, 0],
};

// Closed, beveled solids. Corrugations are vertices, not a stripe texture.
export function createGlassGeometry(options = {}) {
  const p = { ...defaults, ...options }, q = QUALITY[p.quality] || QUALITY.medium;
  const { width: w, height: h, thickness: t } = p;
  if (p.type === 'optical') return cutLens(p);
  const wavy = p.type === 'wave' || p.type === 'hybrid';
  const hammer = p.type === 'hammered' ? hammerRelief(w,h) : null;
  const ribbed = p.type === 'fluted' || p.type === 'hybrid';
  const r = Math.min(p.bevel, t * .46, w * .1, h * .1);
  const g = new THREE.BoxGeometry(w, h, t, q.segments,
    (wavy || hammer) ? q.rows : 24, 6);
  const pos = g.attributes.position, v = new THREE.Vector3(), inner = new THREE.Vector3();
  const normals = g.attributes.normal;
  const shape = new Float32Array(pos.count * 3);
  const surfaceVertices = [];
  function height(x, y, z) {
    const front = THREE.MathUtils.smoothstep(z / t + .5, 0, 1);
    const edge = THREE.MathUtils.smoothstep((w / 2 - Math.abs(x)) / .12, 0, 1) *
      THREE.MathUtils.smoothstep((h / 2 - Math.abs(y)) / .12, 0, 1);
    if (wavy) {
      const phase = x / w * p.waveFrequency * Math.PI * 2 + .36 * Math.sin(y * 1.15);
      z += p.waveAmplitude * (Math.sin(phase) + .22 * Math.sin(phase * 1.8 + y * .8)) + .055 * y * y;
    }
    if (ribbed) {
      const sweep = wavy ? .42 * Math.sin(y * 1.06 + .52 * x) + .17 * y : 0;
      const phase = ((x+sweep) / w + .5) * Math.PI * 2 * p.fluteDensity + .13 * Math.sin(y * 1.4 + x * 2.1);
      z += p.fluteDepth * (Math.cos(phase) + .12 * Math.cos(phase * 2 + .3)) * edge * front;
    }
    if (hammer && front>0) z+=Math.min(t*.40,p.hammerDepth)*hammer(x,y)*front*edge;
    return z;
  }
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const onFace = Math.abs(normals.getZ(i))>.99 && Math.abs(v.x)<w/2-r && Math.abs(v.y)<h/2-r;
    inner.set(THREE.MathUtils.clamp(v.x, -w / 2 + r, w / 2 - r),
      THREE.MathUtils.clamp(v.y, -h / 2 + r, h / 2 - r),
      THREE.MathUtils.clamp(v.z, -t / 2 + r, t / 2 - r));
    v.sub(inner).normalize().multiplyScalar(r).add(inner);
    if (p.profile) fracturePoint(v,p.profile,w,h,t);
    if (onFace) surfaceVertices.push([i,v.x,v.y,v.z]);
    shape.set([v.x,v.y,v.z],i*3);
    v.z = height(v.x, v.y, v.z);
    if (wavy) v.x += .055 * Math.sin(v.y * 1.7);
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  // Derivatives of the actual shape remove triangulation bias from fine specular lines.
  const epsilon = .0002;
  for (const [i, x, y, z] of surfaceVertices) {
    const dx = (height(x + epsilon,y,z) - height(x - epsilon,y,z)) / (2 * epsilon);
    const dy = (height(x,y + epsilon,z) - height(x,y - epsilon,z)) / (2 * epsilon);
    const shear = wavy ? .055 * 1.7 * Math.cos(y * 1.7) : 0;
    v.set(-dx, dx * shear - dy, 1).normalize().multiplyScalar(Math.sign(z));
    g.attributes.normal.setXYZ(i,v.x,v.y,v.z);
  }
  g.computeBoundingSphere();
  g.setAttribute('shapePosition',new THREE.BufferAttribute(shape,3));
  return g;
}

const vertexShader = /* glsl */`
  attribute vec3 shapePosition;
  #ifdef ORBIT_PIECES
    attribute float piece, chip;
    uniform float uPieceGlass[PIECE_COUNT];
    varying float vBlackSide,vGlassMix;
    uniform mat4 uPiecePose[PIECE_COUNT];
    varying vec3 vShardBack;
    varying float vChip, vPieceThickness;
  #endif
  #ifdef LETTER_GLASS
    varying vec3 vPieceBack;
    varying float vAnchor;
  #endif
  varying vec3 vShape;
  varying vec3 vViewPosition;
  varying vec3 vNormal;
  #ifdef LETTER_GLASS
    attribute vec3 pivot, flight, spin;
    attribute float spread;
    uniform float uSpread, uBurst;
    vec3 tilt(vec3 v, vec3 axis, float c, float s) {
      return v*c+cross(axis,v)*s+axis*dot(axis,v)*(1.-c);
    }
    attribute float anchor;
  #endif
  void main() {
    vec3 point=position, localNormal=normal;
    #ifdef LETTER_GLASS
      float angle=length(spin)*uBurst;
      vec3 axis=spin/max(length(spin),.0001);
      float c=cos(angle), s=sin(angle);
      point=pivot+tilt(point-pivot,axis,c,s)+uBurst*flight;
      point.x+=spread*uSpread;
      localNormal=tilt(normal,axis,c,s);
      vPieceBack=normalMatrix*tilt(vec3(0.,0.,1.),axis,c,s);
      vAnchor=anchor;
    #endif
    #ifdef ORBIT_PIECES
      int id=int(piece);
      vGlassMix=uPieceGlass[id];
      if(vGlassMix<0.) { gl_Position=vec4(2.,2.,2.,1.); return; }
      mat4 pose=uPiecePose[id];
      vBlackSide=1.-abs(normal.z);
      point=(pose*vec4(point,1.)).xyz;
      vec3 squaredScale=vec3(dot(pose[0].xyz,pose[0].xyz),dot(pose[1].xyz,pose[1].xyz),dot(pose[2].xyz,pose[2].xyz));
      localNormal=mat3(pose)*(normal/max(squaredScale,vec3(.000001)));
      vec3 localBack=mat3(pose)*vec3(0.,0.,1.);
      vShardBack=normalMatrix*localBack;
      vPieceThickness=length(localBack);
      vChip=chip;
    #endif
    vec4 mv = modelViewMatrix * vec4(point, 1.0);
    vViewPosition = mv.xyz;
    vShape = shapePosition;
    vNormal = normalize(normalMatrix * localNormal);
    gl_Position = projectionMatrix * mv;
  }
`;

const fragmentShader = /* glsl */`
  uniform float uLetterGlass;
  #ifdef ORBIT_PIECES
    varying float vBlackSide,vGlassMix;
    uniform vec3 uLetterSide;
    varying vec3 vShardBack;
    varying float vChip, vPieceThickness;
  #endif
  uniform sampler2D uColor, uDepth, uFilteredDepth;
  uniform bool uHasFilteredDepth;
  uniform vec2 uResolution;
  uniform mat4 uProjection, uInverseView;
  uniform vec3 uBackNormal, uEdgeColor;
  uniform vec3 uDimensions;
  uniform vec3 uBackground;
  uniform int uSteps;
  uniform float uTraceDistance, uThicknessScale;
  uniform mat3 uNormalMatrix;
  uniform float uFluteDepth, uDensity, uWaveAmp, uWaveFrequency;
  uniform int uType;
  uniform int uDebug;
  uniform float uNear, uFar, uThickness, uIor, uStrength, uRoughness, uOpacity, uDark, uBackCurvature;
  varying vec3 vViewPosition;
  varying vec3 vNormal;
  #ifdef LETTER_GLASS
    varying vec3 vPieceBack;
    varying float vAnchor;
  #endif
  varying vec3 vShape;
  float reedPhase(vec2 p) {
    float sweep=uType==3 ? .42*sin(p.y*1.06+.52*p.x)+.17*p.y : 0.;
    return ((p.x+sweep)/uDimensions.x+.5)*6.2831853*uDensity+.13*sin(p.y*1.4+p.x*2.1);
  }
  float surfaceHeight(vec2 p, vec2 reedFilter) {
    float x=p.x, y=p.y;
    float height=0.;
    if(uType>=2) {
      float phase=x/uDimensions.x*uWaveFrequency*6.2831853+.36*sin(y*1.15);
      height=uWaveAmp*(sin(phase)+.22*sin(phase*1.8+y*.8))+.055*y*y;
    }
    if((uType==1 || uType==3) && vShape.z>0.) {
      vec2 edge=smoothstep(vec2(0.),vec2(.12),uDimensions.xy*.5-abs(p));
      float phase=reedPhase(p);
      height+=uFluteDepth*(reedFilter.x*cos(phase)+.12*reedFilter.y*cos(phase*2.+.3))*edge.x*edge.y;
    }
    return height;
  }
  #ifdef CUT_LENS
    uniform vec4 uExitPlanes[25];
    void traceLensExit(vec3 entry, vec3 inside, inout float path, inout vec3 normalOut) {
      // Inverse model-view linear transform. The ray parameter stays in view-space units.
      vec3 ray=vec3(dot(uNormalMatrix[0],inside),dot(uNormalMatrix[1],inside),dot(uNormalMatrix[2],inside));
      float nearest=1e5;
      vec3 planeNormal=vec3(0.,0.,1.);
      for(int j=0;j<25;j++) {
        vec4 plane=uExitPlanes[j];
        float facing=dot(plane.xyz,ray);
        if(facing>.00001) {
          float t=(plane.w-dot(plane.xyz,entry))/facing;
          if(t>.0002 && t<nearest) { nearest=t; planeNormal=plane.xyz; }
        }
      }
      // Solve for the shallow parabolic crown when a ray enters via a side or the back.
      vec2 origin=entry.xy/uDimensions.xy, dir=ray.xy/uDimensions.xy;
      float q=.96*uThickness;
      float a=q*dot(dir,dir), b=ray.z-${crownSlope}*uThickness*dir.x+2.*q*dot(origin,dir);
      float c=entry.z-(.62+${crownSlope}*origin.x)*uThickness+q*dot(origin,origin);
      float t=-1.;
      if(a>.000001) {
        float det=b*b-4.*a*c;
        if(det>=0.) t=(-b+sqrt(det))/(2.*a);
      } else if(b>.00001) t=-c/b;
      if(t>.0002 && t<nearest) {
        nearest=t;
        planeNormal=vec3((2.*q*(origin+t*dir)-vec2(${crownSlope}*uThickness,0.))/uDimensions.xy,1.);
      }
      if(nearest<1e4) {
        path=nearest;
        normalOut=-normalize(uNormalMatrix*planeNormal);
      }
    }
  #endif
  const float depthBias=.001;
  float viewDepth(float d) { return (uNear * uFar) / (uFar - d * (uFar - uNear)); }
  vec2 projectUV(vec3 p) { vec4 c = uProjection * vec4(p, 1.0); return c.xy / c.w * .5 + .5; }
  float softbox(vec3 r, vec3 axis, vec3 tangent, vec2 size, float softness) {
    vec3 bitangent = normalize(cross(axis, tangent));
    float facing = dot(r, axis);
    vec2 uv = vec2(dot(r, tangent), dot(r, bitangent)) / max(.01, facing);
    vec2 d = uv / (size + softness);
    return exp(-dot(d*d,d*d)) * smoothstep(.0, .25, facing);
  }
  vec3 studio(vec3 r, vec3 worldPoint) {
    // Intersect a finite studio dome. A long rib sees different parts of the
    // window from top to bottom even when its normal is nearly constant.
    const float radius=6.8;
    float projection=dot(worldPoint,r);
    float travel=-projection+sqrt(max(.01,projection*projection+radius*radius-dot(worldPoint,worldPoint)));
    r=normalize(worldPoint+r*travel);
    vec3 base = mix(vec3(.17,.18,.19),vec3(.055,.058,.067),uDark);
    base += mix(vec3(.17,.16,.14),vec3(.20,.21,.235),uDark)*smoothstep(-.3,.95,r.y);
    float key = softbox(r, normalize(vec3(-.8,.65,1.1)), vec3(.81,0.,.59), vec2(.15,.65), .09 + uRoughness);
    float top = softbox(r, normalize(vec3(.0,1.2,.45)), vec3(1.,0.,0.), vec2(.72,.075), .045+uRoughness);
    float rim = softbox(r, normalize(vec3(1.,.15,.5)), vec3(.45,0.,-.89), vec2(.065,.58), .065+uRoughness);
    // A negative fill card breaks up the broad midtone around the side faces.
    base *= 1.-.68*softbox(r,normalize(vec3(.25,.10,-1.)),vec3(.97,0.,.24),vec2(.37,.9),.1);
    float sweep = exp(-pow(abs(r.y+.28*r.x-.09)/(.17+uRoughness),2.))*smoothstep(-.78,.82,-r.z);
    base += sweep * mix(vec3(.52,.54,.56),vec3(.35,.39,.46),uDark);
    return base + key*mix(vec3(1.52,1.46,1.35),vec3(.72,.75,.79),uDark)
      + top*mix(vec3(1.55),vec3(.78,.81,.89),uDark)
      + rim*mix(vec3(.95),vec3(.46,.44,.61),uDark);
  }
  // Linear filtering of the colour target can pull a foreground card across a
  // depth edge. Filter its four texels together with their opaque-scene depth.
  vec4 transmissionTap(vec2 pixel, float entryDepth, float weight) {
    vec2 center=(clamp(pixel,vec2(0.),uResolution-1.)+.5)/uResolution;
    float sourceDepth;
    if(uHasFilteredDepth) {
      vec2 tile=(floor(clamp(pixel,vec2(0.),uResolution-1.)*.5)+.5)/ceil(uResolution*.5);
      sourceDepth=texture2D(uFilteredDepth,tile).r;
    } else {
      sourceDepth=viewDepth(texture2D(uDepth,center).r);
    }
    if(sourceDepth<=entryDepth+depthBias) return vec4(0.);
    return vec4(texture2D(uColor,center).rgb,1.)*weight;
  }
  vec4 filteredTransmission(vec2 uv, float entryDepth) {
    vec2 pixel=uv*uResolution-.5, base=floor(pixel), t=fract(pixel);
    return transmissionTap(base,entryDepth,(1.-t.x)*(1.-t.y))+
      transmissionTap(base+vec2(1.,0.),entryDepth,t.x*(1.-t.y))+
      transmissionTap(base+vec2(0.,1.),entryDepth,(1.-t.x)*t.y)+
      transmissionTap(base+vec2(1.),entryDepth,t.x*t.y);
  }
  vec3 sampleTransmission(vec2 uv, float radius, float entryDepth) {
    vec4 samples=filteredTransmission(uv,entryDepth);
    // Very smooth glass is covered by the bilinear footprint itself.
    float surround=.15*smoothstep(.22,.65,radius);
    if(surround>0.) {
      vec2 d=radius/uResolution;
      samples=(1.-4.*surround)*samples+surround*(
        filteredTransmission(uv+vec2(d.x,0.),entryDepth)+filteredTransmission(uv-vec2(d.x,0.),entryDepth)+
        filteredTransmission(uv+vec2(0.,d.y),entryDepth)+filteredTransmission(uv-vec2(0.,d.y),entryDepth));
    }
    return samples.a>0. ? samples.rgb/samples.a : uBackground;
  }
  void main() {
    vec2 uv = gl_FragCoord.xy / uResolution;
    float z = -vViewPosition.z;
    vec2 reedFilter=vec2(1.);
    if(uType==1 || uType==3) {
      // At grazing angles a pixel may span multiple grooves. Integrate the two
      // Fourier components of the relief over that footprint before refraction.
      float phase=reedPhase(vShape.xy);
      vec2 bandwidth=vec2(1.,2.)*length(vec2(dFdx(phase),dFdy(phase)));
      reedFilter=exp(-bandwidth*bandwidth/24.);
    }
    if (viewDepth(texture2D(uDepth, uv).r) < z - depthBias) discard;
    vec3 N = normalize(vNormal), I = normalize(vViewPosition);
    if(uType>0 && uType<=3 && abs(vShape.z)>uDimensions.z*.5-.00001) {
      float e=.0005;
      float dx=(surfaceHeight(vShape.xy+vec2(e,0.),reedFilter)-surfaceHeight(vShape.xy-vec2(e,0.),reedFilter))/(2.*e);
      float dy=(surfaceHeight(vShape.xy+vec2(0.,e),reedFilter)-surfaceHeight(vShape.xy-vec2(0.,e),reedFilter))/(2.*e);
      float shear=uType>=2 ? .0935*cos(vShape.y*1.7) : 0.;
      N=normalize(uNormalMatrix*(normalize(vec3(-dx,dx*shear-dy,1.))*sign(vShape.z)));
    }
    vec3 back = normalize(uBackNormal);
    float thickness=uThickness*uThicknessScale;
    #ifdef ORBIT_PIECES
      back=normalize(vShardBack);
      thickness*=vPieceThickness;
    #endif
    #ifdef LETTER_GLASS
      back=normalize(vPieceBack);
    #endif
    if(dot(back,-I)<0.) back=-back;
    if (dot(N, -I) < 0.) N = -N;
    vec3 inside = refract(I, N, 1. / uIor);
    float path = thickness / max(.22, abs(dot(inside, back)));
    // Approximate reverse interface. Wavy sheets retain some local curvature on the back.
    vec3 exitNormal = normalize(mix(back, N, uBackCurvature));
    #ifdef CUT_LENS
      traceLensExit(vShape,inside,path,exitNormal);
    #endif
    vec3 exitPoint=vViewPosition+inside*path;
    if(dot(inside,exitNormal)>0.) exitNormal=-exitNormal;
    // Approach the critical angle continuously. Once the outgoing ray turns
    // inward, its environment comes from the internal bounce, not the front lamp.
    float cosExit = clamp(-dot(inside,exitNormal),0.,1.);
    float k = 1.-uIor*uIor*(1.-cosExit*cosExit);
    float internal = 1.-smoothstep(-.025,.045,k);
    vec3 outgoing = normalize(uIor*inside+(uIor*cosExit-sqrt(max(.0001,k)))*exitNormal);
    #ifdef CUT_LENS
      // A ray that reflects internally at the pavilion can still leave through
      // a neighbouring cut. Trace one more interface for these pixels only.
      if(k<0. && uSteps>12) {
        vec3 ray=reflect(inside,exitNormal);
        vec3 localStep=vec3(dot(uNormalMatrix[0],inside),dot(uNormalMatrix[1],inside),dot(uNormalMatrix[2],inside));
        float leg=0.;
        vec3 nextNormal=-ray;
        traceLensExit(vShape+localStep*path,ray,leg,nextNormal);
        vec3 transmitted=refract(ray,nextNormal,uIor);
        if(leg>.0002 && dot(transmitted,transmitted)>.5) {
          exitPoint+=leg*ray; path+=leg; outgoing=transmitted;
          inside=ray; exitNormal=nextNormal; internal=0.;
          cosExit=max(0.,-dot(ray,nextNormal)); k=dot(transmitted,nextNormal)*dot(transmitted,nextNormal);
        }
      }
    #endif
    // March against the captured depth, rather than using the depth of the unbent ray.
    // This matters for alpha-cut text: its silhouette must not select two travel lengths.
    vec3 direction=normalize(mix(I,outgoing,uStrength));
    vec2 hit=uv;
    float found=0., previous=0.;
    float stepLength=uTraceDistance/float(uSteps);
    for(int i=1;i<=28;i++) {
      if(i>uSteps) break;
      float distance=float(i)*stepLength;
      vec3 point=exitPoint+direction*distance;
      vec2 candidate=projectUV(point);
      if(any(lessThan(candidate,vec2(.002))) || any(greaterThan(candidate,vec2(.998)))) break;
      float targetDepth=viewDepth(texture2D(uDepth,candidate).r);
      if(-point.z>=targetDepth && targetDepth>z+depthBias) {
        float lo=previous,hi=distance;
        for(int j=0;j<4;j++) {
          float mid=(lo+hi)*.5;
          vec3 probe=exitPoint+direction*mid;
          vec2 probeUV=projectUV(probe);
          float probeDepth=viewDepth(texture2D(uDepth,probeUV).r);
          // The bracket must stay on a surface behind the glass. A foreground
          // card can enter this interval when the ray crosses its silhouette.
          if(probeDepth>z+depthBias && -probe.z>=probeDepth) hi=mid; else lo=mid;
        }
        hit=projectUV(exitPoint+direction*hi); found=1.; break;
      }
      previous=distance;
    }
    vec3 through = found>.5 ? sampleTransmission(hit,uRoughness*32.*min(path+.3,2.),z) : uBackground;
    #ifdef CUT_LENS
      if(found<.5 && direction.z>0.) {
        vec3 remote=normalize((uInverseView*vec4(direction,0.)).xyz);
        through=studio(remote,(uInverseView*vec4(exitPoint,1.)).xyz);
      }
    #endif
    vec3 absorption = exp(-(vec3(1.) - uEdgeColor) * path * .65);
    through *= absorption;
    float f0 = pow((uIor - 1.) / (uIor + 1.), 2.);
    float fresnel = f0 + (1. - f0) * pow(1. - max(0., dot(-I, N)), 5.);
    vec3 reflected = normalize((uInverseView*vec4(reflect(I,N),0.)).xyz);
    vec3 worldPoint=(uInverseView*vec4(vViewPosition,1.)).xyz;
    vec3 reflection = studio(reflected,worldPoint);
    vec3 bounce = normalize((uInverseView*vec4(reflect(inside,exitNormal),0.)).xyz);
    float cosTransmitted=sqrt(max(0.,k));
    float exitReflectance=f0+(1.-f0)*pow(1.-min(cosExit,cosTransmitted),5.);
    through = mix(through,studio(bounce,worldPoint)*absorption,mix(exitReflectance,1.,internal));
    vec3 color = mix(through, reflection, fresnel);
    #ifdef LETTER_GLASS
      color = mix(mix(vec3(.025,.024,.019),vec3(.86,.83,.79),uDark),color,uLetterGlass*(1.-vAnchor));
    #endif
    #ifdef ORBIT_PIECES
      color=mix(color,reflection*absorption,.18*vChip);
      color=mix(uLetterSide*vBlackSide,color,vGlassMix);
    #endif
    if (uDebug == 1) color = N * .5 + .5;
    if (uDebug == 2) color = reflection;
    if (uDebug == 3) color = vec3(hit, 0.);
    vec4 original=texture2D(uColor,uv);
    color=mix(mix(uBackground,original.rgb,original.a),color,uOpacity);
    gl_FragColor = vec4(color, 1.);
  }
`;

export class ArtGlass extends THREE.Mesh {
  constructor(options = {}) {
    const p = { ...defaults, ...options };
    const material = new THREE.ShaderMaterial({ vertexShader, fragmentShader, defines:p.type==='optical'?{CUT_LENS:1}:{}, uniforms: {
      uExitPlanes: { value: null }, uColor: { value: null }, uDepth: { value: null }, uFilteredDepth: {value:null}, uHasFilteredDepth:{value:false}, uDebug: { value: 0 }, uResolution: { value: new THREE.Vector2() },
      uProjection: { value: new THREE.Matrix4() }, uInverseView: { value: new THREE.Matrix4() },
      uBackNormal: { value: new THREE.Vector3(0, 0, 1) }, uEdgeColor: { value: new THREE.Color(p.edgeColor) },
      uDimensions: {value:new THREE.Vector3(p.width,p.height,p.thickness)}, uNormalMatrix:{value:new THREE.Matrix3()},
      uBackground:{value:new THREE.Color()},uTraceDistance:{value:p.traceDistance ?? 5.5},uThicknessScale:{value:1},uSteps:{value:p.quality==='low'?12:p.quality==='high'?28:20},
      uFluteDepth:{value:p.fluteDepth},uDensity:{value:p.fluteDensity},uWaveAmp:{value:p.waveAmplitude},uWaveFrequency:{value:p.waveFrequency},
      uType:{value:surfaceTypes[p.type] ?? 0},
      uNear: { value: .1 }, uFar: { value: 50 }, uThickness: { value: p.thickness }, uIor: { value: p.ior },
      uStrength: { value: p.refractionStrength }, uRoughness: { value: p.roughness },
      uOpacity: { value: p.opacity }, uDark: { value: 0 }, uBackCurvature: { value: p.type === 'wave' ? .65 : p.type === 'hybrid' ? .30 : 0 },
    }, side: THREE.FrontSide, depthTest: true, depthWrite: true, toneMapped: false });
    super(p.geometry || createGlassGeometry(p), material);
    material.uniforms.uExitPlanes.value=this.geometry.userData.exitPlanes || null;
    this.options = p;
    this.position.fromArray(p.position); this.rotation.fromArray(p.rotation);
  }
  update(options) {
    const type=options.type || this.options.type;
    const geometryKeys=['type','width','height','thickness','bevel','profile'];
    if (type==='hammered') geometryKeys.push('hammerDepth');
    if (type!=='optical') geometryKeys.push('quality');
    if (type==='fluted' || type==='hybrid') geometryKeys.push('fluteDepth','fluteDensity');
    if (type==='wave' || type==='hybrid') geometryKeys.push('waveAmplitude','waveFrequency');
    const rebuild = geometryKeys.some(k => k in options && options[k] !== this.options[k]);
    if (options.type && options.type !== this.options.type) {
      this.material.defines=options.type==='optical'?{CUT_LENS:1}:{};
      this.material.needsUpdate=true;
    }
    Object.assign(this.options, options);
    if (rebuild && !this.options.geometry) { this.geometry.dispose(); this.geometry = createGlassGeometry(this.options); }
    const u = this.material.uniforms, p = this.options;
    u.uExitPlanes.value=this.geometry.userData.exitPlanes || null;
    u.uThickness.value = p.thickness; u.uIor.value = p.ior; u.uRoughness.value = p.roughness;
    u.uStrength.value = p.refractionStrength; u.uOpacity.value = p.opacity; u.uEdgeColor.value.set(p.edgeColor);
    u.uDimensions.value.set(p.width,p.height,p.thickness); u.uFluteDepth.value=p.fluteDepth;u.uDensity.value=p.fluteDensity;
    u.uWaveAmp.value=p.waveAmplitude;u.uWaveFrequency.value=p.waveFrequency;
    u.uSteps.value=p.quality==='low'?12:p.quality==='high'?28:20;
    u.uType.value=surfaceTypes[p.type] ?? 0;u.uBackCurvature.value=p.type==='wave'?.65:p.type==='hybrid'?.30:0;
    if (options.position) this.position.fromArray(options.position);
    if (options.rotation) this.rotation.fromArray(options.rotation);
  }
  dispose() { this.geometry.dispose(); this.material.dispose(); }
}

// One opaque scene capture, then only one solid draw + a color copy per glass.
// Ping-pong targets never read from the currently bound framebuffer.
export class GlassRenderer {
  constructor(renderer, quality = 'medium', filmic = true) {
    this.renderer = renderer; this.quality = quality;
    this.opaque = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: QUALITY[quality].samples });
    this.opaque.depthTexture = new THREE.DepthTexture(1, 1, THREE.UnsignedIntType);
    // MSAA resolves colours as a coverage average, but resolves depth to a single
    // sample. A small conservative-depth texture identifies mixed silhouette
    // texels before glass filters them. It is shared by every glass layer.
    this.filteredDepth = this.opaque.samples ? new THREE.WebGLRenderTarget(1,1,{
      format:THREE.RedFormat,type:THREE.HalfFloatType,minFilter:THREE.NearestFilter,
      magFilter:THREE.NearestFilter,depthBuffer:false
    }) : null;
    this.targets = [0, 1].map(() => new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: true }));
    this.copyScene = new THREE.Scene(); this.camera = new THREE.Camera();
    this.copyMaterial = new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, toneMapped: false,
      uniforms: { uMap: { value: null }, uDisplay: { value: false }, uFilmic: {value:filmic} },
      vertexShader: 'varying vec2 vUv; void main(){vUv=uv; gl_Position=vec4(position.xy,0.,1.);}',
      fragmentShader: `uniform sampler2D uMap; uniform bool uDisplay,uFilmic; varying vec2 vUv;
        #include <tonemapping_pars_fragment>
        void main(){
          vec4 c=texture2D(uMap,vUv);
          if(uDisplay){
            // Scene edges are premultiplied by coverage. Encode straight colour,
            // then premultiply again, or partly covered texels come out too bright.
            float a=c.a;
            if(a>0.) c.rgb/=a;
            if(uFilmic) c.rgb=ACESFilmicToneMapping(c.rgb);
            c=sRGBTransferOETF(c);
            c.rgb*=a;
          }
          gl_FragColor=c;
        }`,
    });
    if(this.filteredDepth) this.depthMaterial=new THREE.ShaderMaterial({
      depthTest:false,depthWrite:false,toneMapped:false,
      uniforms:{source:{value:this.opaque.depthTexture},bounds:{value:new THREE.Vector2()},clip:{value:new THREE.Vector2()}},
      vertexShader:this.copyMaterial.vertexShader,
      fragmentShader:`uniform sampler2D source;
        uniform vec2 bounds,clip;
        void main(){
          ivec2 origin=2*ivec2(gl_FragCoord.xy), last=ivec2(bounds)-ivec2(1);
          float d=1.;
          for(int y=-1;y<=2;y++) for(int x=-1;x<=2;x++)
            d=min(d,texelFetch(source,clamp(origin+ivec2(x,y),ivec2(0),last),0).r);
          float z=clip.x*clip.y/(clip.y-d*(clip.y-clip.x));
          gl_FragColor=vec4(z,0.,0.,1.);
        }`
    });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.copyMaterial); this.copyScene.add(this.quad);
    this.glassScene = new THREE.Scene();
    this.layerOrder=[];
    this.depths=new WeakMap();
    this.frustum=new THREE.Frustum();
    this.viewMatrix=new THREE.Matrix4();
    this.center=new THREE.Vector3();
    this.width = 1; this.height = 1;
  }
  setSize(w, h) {
    const q = QUALITY[this.quality];
    const ratio = Math.min(devicePixelRatio || 1, q.pixelRatio, Math.sqrt(q.maxPixels / (w * h)));
    this.renderer.setPixelRatio(ratio); this.renderer.setSize(w, h, false);
    const actual = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    this.width = actual.x; this.height = actual.y;
    this.opaque.setSize(this.width, this.height);
    this.filteredDepth?.setSize(Math.ceil(this.width/2),Math.ceil(this.height/2));
    if(this.depthMaterial) this.depthMaterial.uniforms.bounds.value.set(this.width,this.height);
    this.targets.forEach(t => t.setSize(this.width, this.height));
  }
  copy(texture, target, display = false) {
    this.copyMaterial.uniforms.uMap.value = texture;
    this.copyMaterial.uniforms.uDisplay.value = display;
    // Each ping-pong target is a new layer: discard its previous glass depth.
    // Otherwise autoClear=false from the preceding mesh leaves stale depth that
    // can reject a whole glass after the camera moves or the sort order changes.
    this.renderer.autoClear = true;
    this.renderer.setRenderTarget(target); this.renderer.render(this.copyScene, this.camera);
  }
  render(scene, camera, glasses, dark = false, enabled = true, background = scene.background) {
    const r = this.renderer;
    r.info.reset();
    r.autoClear = true; r.setRenderTarget(this.opaque); r.render(scene, camera);
    let current = this.opaque.texture;
    camera.updateMatrixWorld();
    const sorted=this.layerOrder;
    sorted.length=0;
    if(enabled){
      this.frustum.setFromProjectionMatrix(this.viewMatrix.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
      for(const g of glasses){
        if(!g.visible) continue;
        g.updateMatrixWorld();
        // A pane travels into view geometrically. While it is fully outside the
        // frustum it needs neither a glass draw nor a full-screen colour copy.
        if(g.frustumCulled && !this.frustum.intersectsObject(g)) continue;
        this.depths.set(g,this.center.setFromMatrixPosition(g.matrixWorld).applyMatrix4(camera.matrixWorldInverse).z);
        sorted.push(g);
      }
      sorted.sort((a,b)=>this.depths.get(a)-this.depths.get(b));
    }
    if(sorted.length && this.filteredDepth) {
      this.depthMaterial.uniforms.clip.value.set(camera.near,camera.far);
      this.quad.material=this.depthMaterial;
      r.setRenderTarget(this.filteredDepth); r.render(this.copyScene,this.camera);
      this.quad.material=this.copyMaterial;
    }
    sorted.forEach((g, i) => {
      const target = this.targets[i % 2]; this.copy(current, target);
      const u = g.material.uniforms;
      u.uColor.value = current; u.uDepth.value = this.opaque.depthTexture;
      u.uHasFilteredDepth.value=!!this.filteredDepth;
      u.uFilteredDepth.value=this.filteredDepth?.texture || this.opaque.depthTexture;
      u.uResolution.value.set(this.width, this.height);
      u.uProjection.value.copy(camera.projectionMatrix); u.uInverseView.value.copy(camera.matrixWorld);
      u.uNear.value = camera.near; u.uFar.value = camera.far; u.uDark.value = Number(dark);
      u.uBackground.value.copy(background);
      const m = this.viewMatrix.multiplyMatrices(camera.matrixWorldInverse, g.matrixWorld);
      u.uNormalMatrix.value.getNormalMatrix(m);
      u.uThicknessScale.value=Math.hypot(m.elements[8],m.elements[9],m.elements[10]);
      u.uBackNormal.value.set(0, 0, 1).transformDirection(m);
      this.glassScene.add(g); r.autoClear = false; r.setRenderTarget(target); r.render(this.glassScene, camera);
      this.glassScene.remove(g); current = target.texture;
    });
    r.autoClear = true; this.copy(current, null, true);
  }
  dispose() {
    this.opaque.dispose(); this.targets.forEach(t => t.dispose());
    this.filteredDepth?.dispose(); this.depthMaterial?.dispose();
    this.quad.geometry.dispose(); this.copyMaterial.dispose();
  }
}
