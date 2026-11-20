import { ArtGlass } from './glass.js?v=card-contact';
import { createPaneGuard, createLensPass, createBackDetour } from './card-pane-contact.js?v=back-outline';
import { attachOffcut } from './pane-contact.js?v=card-paddle';
import { createSwipeBody, applySwipe } from './swipe-motion.js';
import { paneProfiles } from './fracture-profile.js';

// Two tilted ellipses enclose the work carousel in depth. The nearest point
// of the rear rail and the farthest point of the front rail both clear the
// photo corners when the photos bank into their stations.
const rails = [
  {front:true, radius:[.410,.370], depth:4.75, pitch:.64, speed:1.04,
    panes:[
      {type:'fluted',size:[1.15,1.82],ribs:19,profile:paneProfiles.lance,phase:.41,roll:-.21,exitDip:1.19},
      {type:'optical',size:[1.32,.87],phase:2.03,roll:.39},
      {type:'hybrid',size:[1.42,1.76],ribs:17,profile:paneProfiles.cleft,phase:3.62,roll:-.17},
      {type:'fluted',size:[1.43,1.02],ribs:22,profile:paneProfiles.fan,phase:5.16,roll:.27}
    ]},
  {front:false, radius:[.342,.279], depth:-6.20, pitch:.92, speed:-.84,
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
      const guide=pane.type==='optical'
        ? createLensPass(mesh,mobile,(rotation,clock)=>orient(rotation,rail.speed*clock+pane.phase+.42,pane))
        : null;
      const size=(rail.front?.70:1)*(mobile?.49:1);
      const [w,h]=pane.size, radius=.5*Math.hypot(w,h)*size;
      const thickness=pane.type==='optical'?.26:.15;
      const swipe=createSwipeBody({
        mass:Math.max(.62,w*h*size*size*thickness*6.8), radius,
        maxTravel:radius*1.12, maxAngle:.94, impactGain:pane.type==='optical'?6.3:1
      });
      const offcutSwipe=contact?createSwipeBody({
        mass:.30,radius:.30*size,maxTravel:.25*size,maxAngle:.26
      }):null;
      const perturbChip=contact?chip=>applySwipe(offcutSwipe,chip):null;
      pieces.push({mesh,rail,pane,contact,guide,swipe,offcutSwipe,perturbChip,
        guard:createPaneGuard(mesh),edgePass:pane.exitDip?{card:null,side:1}:null,detour:rail.front?createBackDetour(mesh):null});
    }
  }
  return pieces;
}

export function poseGlassOrbits(pieces, clock, entry, view) {
  const {width,height,mobile,worldX,worldY,header,works}=view;
  for(const piece of pieces) {
    const {mesh,rail,pane,contact,guide,guard,swipe,offcutSwipe,perturbChip}=piece;
    const angle=rail.speed*clock+pane.phase+.42;
    const sin=Math.sin(angle),cos=Math.cos(angle);
    let depth=rail.depth+rail.pitch*(.78*cos+.42*sin);
    if(pane.exitDip){
      // The departing third card and the cut fluted shoulder pass through
      // the same patch of screen. Let their rails meet in depth here; only
      // a measured strike from an actual moving card supplies an impulse.
      const t=Math.max(0,Math.min(1,(clock-2.06)/.28));
      const u=Math.max(0,Math.min(1,(2.72-clock)/.24));
      const tall=Math.max(0,Math.min(1,(1.34-width/height)/.48));
      const dip=pane.exitDip+(mobile?.21:.17*tall*tall*(3-2*tall));
      depth-=dip*t*t*(3-2*t)*u*u*(3-2*u);
    }
    const x=.5+rail.radius[0]*sin;
    const y=.5+rail.radius[1]*cos+.048*sin+.012*Math.sin(2*angle+pane.phase);
    // The whole installation rises into frame with the scroll. Panes retain
    // identity, opacity and scale all the way around their respective rail.
    mesh.position.set(worldX(width*x,depth),worldY(header+(height-header)*y+(1-entry)*height*1.26,depth),depth);
    orient(mesh.rotation,angle,pane);
    const scale=rail.front?.70:1.0;
    mesh.scale.setScalar(scale*(mobile?.49:1));
    if(contact) contact(clock,offcutSwipe.active?perturbChip:null);
    const pass=guide && guide(works,clock,view);
    applySwipe(swipe,mesh);
    if(!piece.detour && swipe.active)piece.detour=createBackDetour(mesh);
    const detour=(rail.front||swipe.active)?piece.detour:null;
    if(view.paddle) {
      // The stock solver needs the entering contact, before it separates
      // the two solids. A pane already travelling behind an incoming card
      // must be tested in that actual depth lane, not its unbent guide.
      const x=mesh.position.x,y=mesh.position.y,z=mesh.position.z;
      if(view.paddle.moving && detour)detour(view,clock,pass);
      mesh.updateMatrixWorld();
      view.paddle.pane(piece);
      mesh.position.set(x,y,z);
    }
    // Once the third card approaches this cut shoulder, keep the exit on
    // its right edge. Choosing a new shortest side each frame can flip the
    // separation direction at the deepest point of the graze.
    let physicalPass=pass;
    if(piece.edgePass && clock>2.10 && clock<2.55 && works?.[2]?.mesh.visible){
      piece.edgePass.card=works[2].mesh;
      physicalPass=piece.edgePass;
    }
    guard(works,physicalPass);
    const retreated=detour && detour(view,clock,pass)>0;
    // The docking response can bank a pane which is already turning from a
    // strike. Recheck the finished orientation against the stock in that case.
    if(retreated || (physicalPass && swipe.active)) guard(works,null);
  }
}
