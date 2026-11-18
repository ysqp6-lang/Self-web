import * as T from '../../js/glass/vendor/three.module.min.js';
import { glyphOutlines } from '../../js/glass/glyph-cuts.js';

// All distances are in the original Blanquotey outline units.
function glyphShape(loops) {
  function trace(points, path) {
    path.moveTo(...points[0]);
    for (const point of points.slice(1)) path.lineTo(...point);
    path.closePath();
    return path;
  }
  const shape = trace(loops[0], new T.Shape());
  shape.holes = loops.slice(1).map(points => trace(points, new T.Path()));
  return shape;
}

// The extrusion is unindexed. Blend normals where bevel rings meet along a
// curve, retaining the sharp changes of direction at cut stroke terminals.
function polishShoulders(geometry) {
  const { position, normal } = geometry.attributes;
  const buckets = new Map();
  const capEnd = geometry.groups[0].count;
  for (let i = capEnd; i < position.count; i++) {
    const key = [position.getX(i), position.getY(i), position.getZ(i)]
      .map(v => Math.round(v * 1e5)).join('/');
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(i);
  }
  for (const indices of buckets.values()) {
    const normals = indices.map(i => new T.Vector3().fromBufferAttribute(normal, i));
    indices.forEach((i, j) => {
      const average = new T.Vector3();
      for (const n of normals) if (n.dot(normals[j]) > .80) average.add(n);
      average.normalize();
      normal.setXYZ(i, average.x, average.y, average.z);
    });
  }
}

export function specimenGeometry(glyph, machined = true) {
  const { loops } = glyphOutlines.find(item => item.glyph === glyph);
  const box = new T.Box2().setFromPoints(loops[0].map(([x,y]) => new T.Vector2(x,y)));
  const center = box.getCenter(new T.Vector2());
  const options = machined
    ? { depth: .205, bevelThickness: .029, bevelSize: .020, bevelSegments: 5 }
    : { depth: .14, bevelThickness: .018, bevelSize: .009, bevelSegments: 2 };
  const geometry = new T.ExtrudeGeometry(glyphShape(loops), options);
  geometry.translate(-center.x, -center.y, -options.depth / 2);
  if (machined) polishShoulders(geometry);
  return { geometry, center };
}

// A repeatable microfinish. Filterable mipmaps remove tooling marks gradually
// as the letters recede. No per-frame noise or screen-locked grain.
function satinTexture() {
  const size = 512, data = new Uint8Array(size * size * 4);
  let seed = 823103;
  function random() {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  const counts = [7, 23, 63];
  for (let y = 0; y < size; y++) {
    const bands = counts.map(n => Array.from({ length: n }, random));
    const filament = random();
    for (let x = 0; x < size; x++) {
      let grain = .38 * filament;
      for (let j = 0; j < bands.length; j++) {
        const band = bands[j], u = x * band.length / size, i = Math.floor(u);
        const f = u-i, t = f*f*(3-2*f);
        grain += (.31 - .072*j) * T.MathUtils.lerp(band[i],band[(i+1)%band.length],t);
      }
      const i = 4 * (y*size+x);
      data[i] = grain * 252;
      data[i+1] = random()*255;
      data[i+2] = filament*255;
      data[i+3] = 255;
    }
  }
  const texture = new T.DataTexture(data, size, size);
  texture.wrapS = texture.wrapT = T.RepeatWrapping;
  texture.minFilter = T.LinearMipmapLinearFilter;
  texture.magFilter = T.LinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

const vertexShader = `
  varying vec3 vLocal, vLocalNormal, vView, vN, vStudio, vBrush;
  void main() {
    vLocal = position;
    vLocalNormal = normal;
    vec4 viewPoint = modelViewMatrix * vec4(position, 1.);
    vView = -viewPoint.xyz;
    vN = normalMatrix * normal;
    vBrush = mat3(modelViewMatrix) * vec3(.979,-.204,0.);
    // Keep the reflection rig at a consistent scale during the scroll approach.
    vStudio = mat3(modelViewMatrix) * position / length(modelViewMatrix[0].xyz);
    gl_Position = projectionMatrix * viewPoint;
  }
`;

const fragmentShader = `
  uniform sampler2D satin;
  uniform float rigAngle, dusk;
  varying vec3 vLocal, vLocalNormal, vView, vN, vStudio, vBrush;

  // Directional working surfaces of a finite photographic studio. The narrow
  // strip and black flags only appear where a facet reflects their directions.
  vec3 studio(vec3 ray, vec3 origin, float blur) {
    float b = dot(ray, origin);
    vec3 r = normalize(origin + ray * (-b + sqrt(max(.01,b*b + 9. - dot(origin,origin)))));
    float c=cos(rigAngle), s=sin(rigAngle);
    r.xz=mat2(c,-s,s,c)*r.xz;
    vec3 light=mix(vec3(.025,.031,.044),vec3(.19,.23,.30), smoothstep(-.6,.75,r.y));
    // Broad diagonal diffusion silk, with a feathered edge and a dark flag.
    float axis = .74*r.x + .74*r.y;
    float silk = smoothstep(-.92-blur,-.52+blur,axis)*(1.-smoothstep(-.22-blur,.26+blur,axis));
    float front = smoothstep(-.15,.66,r.z);
    light += vec3(.95,.99,1.10)*silk*front;
    float flag = smoothstep(.12-blur,.23+blur,axis)*(1.-smoothstep(.42-blur,.57+blur,axis));
    light *= 1.-.78*flag*front;
    // Grazing edges pick up long cards on opposite sides of the studio.
    float strip = exp(-pow((r.x+.75+.13*r.y)/(.051+blur),2.));
    light += vec3(2.9,2.8,2.57)*strip*smoothstep(-.42,.16,r.z);
    float top = exp(-pow((r.y-.83+.16*r.x)/(.075+blur),2.));
    light += vec3(2.7,2.85,3.05)*top;
    float ribbon = exp(-pow((r.x-.75+.22*r.y)/(.092+blur),2.));
    light += vec3(1.28,1.20,1.50)*ribbon*smoothstep(-.9,.15,r.z);
    light += vec3(.28,.21,.15)*smoothstep(.2,.88,-r.y);
    return light * mix(vec3(1.),vec3(.73,.76,.89),dusk);
  }

  void main() {
    vec3 V=normalize(vView), N=normalize(vN);
    float z=abs(normalize(vLocalNormal).z);
    float face=smoothstep(.975,.9998,z);
    float side=1.-smoothstep(.025,.27,z);
    float facet=1.-side-face;
    vec2 brush=mat2(.979,.204,-.204,.979)*vLocal.xy;
    vec3 faceGrain=texture2D(satin,brush*vec2(.82,1.83)).rgb;
    vec3 wallGrain=texture2D(satin,vec2((vLocal.x+vLocal.y)*.75,vLocal.z*2.1)).rgb;
    vec3 grain=mix(wallGrain,faceGrain,face);
    float striation=grain.r-.50;

    // Slight workshop bow, well below the width of the perimeter bevel.
    N=normalize(N+face*vec3(.055*vStudio.x+.019*vStudio.y,
                                .085*vStudio.y-.016*vStudio.x,0.));
    vec3 R=reflect(-V,N);
    float rough=.105*face+.026*facet+.062*side;
    // Across the tool marks the specular lobe is wider. Convolve the
    // reflected strip along that axis, leaving the polished chamfer sharp.
    vec3 crossBrush=cross(N, normalize(vBrush));
    vec3 spread=crossBrush*(.138+.09*striation)*face;
    vec3 env=studio(R,vStudio,rough)*.50
            +studio(normalize(R+spread),vStudio,rough)*.25
            +studio(normalize(R-spread),vStudio,rough)*.25;
    float fresnel=pow(1.-max(0.,dot(N,V)),5.);
    vec3 metal=face*vec3(.120,.130,.145)+facet*vec3(.56,.59,.62)+side*vec3(.11,.105,.129);
    metal=mix(metal,vec3(.85,.88,.92),fresnel*.85);
    vec3 result=metal*env;
    float skylight=.5+.5*N.y;
    result+=vec3(.008,.009,.012)*(.5+skylight)*(.75+.25*face);
    // Grain modulates reflected light and fades with pixel coverage.
    result*=1.+(.59*face+.46*side+.21*facet)*striation+.048*(grain.g-.5);
    gl_FragColor=vec4(result,1.);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export function titaniumFinish() {
  const texture = satinTexture();
  const material = new T.ShaderMaterial({
    vertexShader, fragmentShader,
    uniforms: { satin: { value: texture }, rigAngle: { value: 0 }, dusk: { value: 0 } }
  });
  return { material, dispose() { texture.dispose(); material.dispose(); } };
}
