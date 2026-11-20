import { ArtGlass } from './glass.js?v=card-contact';
import { createPaneGuard } from './card-pane-contact.js?v=free-glass';
import { attachOffcut } from './pane-contact.js?v=free-glass';
import { createSwipeBody, applySwipe } from './swipe-motion.js?v=free-glass';
import { paneProfiles } from './fracture-profile.js';

// The near and far rings occupy tilted planes in world space. They share
// an installation axis, but each pane has its own height, depth and bank.
const rails = [
  {front:true, radius:[.410,.370], depth:3.84, pitch:1.04, plane:3.0, speed:1.04, drift:.105,
    panes:[
      {type:'fluted',size:[1.15,1.82],ribs:19,profile:paneProfiles.lance,phase:.41,roll:-.21},
      {type:'optical',size:[1.32,.87],phase:2.03,roll:.39, depth:-1.25, tilt:-1.30},
      {type:'hybrid',size:[1.42,1.76],ribs:17,profile:paneProfiles.cleft,phase:3.62,roll:-.17,tilt:-1.40},
      {type:'fluted',size:[1.43,1.02],ribs:22,profile:paneProfiles.fan,phase:5.16,roll:.27}
    ]},
  {front:false, radius:[.342,.279], depth:-4.65, pitch:1.30, plane:-4.6, speed:-.84, drift:-.091,
    panes:[
      {type:'wave',size:[1.61,2.04],profile:paneProfiles.shoulder,phase:.21,roll:.13,desktop:true},
      {type:'fluted',size:[1.34,1.61],ribs:15,profile:paneProfiles.spur,phase:1.52,roll:-.26},
      {type:'hammered',size:[1.50,1.22],profile:paneProfiles.flake,phase:2.81,roll:.20},
      {type:'fluted',size:[1.14,1.94],ribs:18,profile:paneProfiles.splinter,phase:4.04,roll:.18},
      {type:'fluted',size:[1.55,1.10],ribs:23,phase:5.36,roll:-.12,desktop:true}
    ]}
];

function orient(rotation,angle,pane) {
  rotation.set(.10+.19*Math.cos(angle),.18+.48*Math.sin(angle)+.10*Math.sin(angle+pane.phase),pane.roll+.19*Math.cos(angle));
}

export function createGlassOrbits(quality, mobile) {
  const pieces=[];
  for(const rail of rails) {
    for(const pane of rail.panes) {
      if(mobile && pane.desktop) continue;
      const mesh = new ArtGlass({
        type:pane.type, profile:pane.profile, quality, width:pane.size[0], height:pane.size[1],
        fluteDensity:pane.ribs ?? 18, fluteDepth:pane.type==='hybrid'?.012:.011,
        waveFrequency:1.16, waveAmplitude:pane.type==='hybrid'?.183:.14,
        hammerDepth:.038, thickness:pane.type==='optical'?.26:.15,
        refractionStrength:pane.type==='hammered'?.46:.63,
        roughness:.045, bevel:pane.profile ? .005 : (pane.type==='optical' ? .09 : .035),
        opacity:pane.type==='optical'?.90:.83
      });
      const contact = pane.profile===paneProfiles.lance ? attachOffcut(mesh,mobile) : null;
      const size=(rail.front?.70:1)*(mobile?.49:1);
      const [w,h]=pane.size, radius=.5*Math.hypot(w,h)*size;
      const thickness=pane.type==='optical'?.26:.15;
      const swipe=createSwipeBody({
        mass:Math.max(.62,w*h*size*size*thickness*6.8), radius,
        maxTravel:radius*(pane.type==='hybrid'?1.72:1.20), maxAngle:pane.type==='hybrid'?1.48:1.04,
        impactGain:pane.type==='optical'?6.3:1
      });
      const offcutSwipe=contact?createSwipeBody({
        mass:.30,radius:.30*size,maxTravel:.25*size,maxAngle:.26
      }):null;
      const perturbChip=contact?chip=>applySwipe(offcutSwipe,chip):null;
      pieces.push({mesh,rail,pane,contact,swipe,offcutSwipe,perturbChip,guard:createPaneGuard(mesh)});
    }
  }
  return pieces;
}

export function poseGlassOrbits(pieces, clock, entry, view) {
  const {width,height,mobile,worldX,worldY,header,works,orbitTime=0,dt=1/60}=view;
  for(const piece of pieces) {
    const {mesh,rail,pane,contact,swipe,offcutSwipe,perturbChip,guard}=piece;
    // Gentle differences in instantaneous speed keep the sheets spaced
    // around each ring even if the viewer stays in the room for minutes.
    const free=rail.drift*orbitTime+.14*(Math.sin(.16*orbitTime+pane.phase)-Math.sin(pane.phase));
    const angle=rail.speed*clock+pane.phase+.42+free;
    const sn=Math.sin(angle), cs=Math.cos(angle);
    const depth=rail.depth+(pane.depth??0)+(pane.tilt??rail.pitch)*cs+.28*sn;
    const x=.5+rail.radius[0]*sn, y=.5+rail.radius[1]*cs+.048*sn+.012*Math.sin(2*angle+pane.phase);
    // XY are measured on a fixed plane. Orbiting towards the visitor now
    // changes the apparent size and position through ordinary perspective.
    mesh.position.set(worldX(width*x,rail.plane),worldY(header+(height-header)*y+(1-entry)*height*1.26,rail.plane),depth);
    orient(mesh.rotation,angle,pane);
    mesh.scale.setScalar((rail.front?.70:1)*(mobile?.49:1));
    if(contact)contact(clock+free/rail.speed,offcutSwipe.active?perturbChip:null);
    applySwipe(swipe,mesh);
    if(view.paddle)view.paddle.pane(piece);
    guard(works,dt,clock);
  }
}
