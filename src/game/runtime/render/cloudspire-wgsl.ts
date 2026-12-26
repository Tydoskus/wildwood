import { COLS, MAX_PATHS, ROWS, SHOT_POWER } from "./cloudspire-field";

// These three entry points mirror the field passes in cloudspire-glsl.ts.
// Explicit level zero keeps samples valid along divergent edges.
export const fogShader = `
struct Input {
  camera: vec4f,
  grid: vec4f,
  old: vec4f,
  clock: vec4f,
  lines: array<vec4f,${MAX_PATHS}>,
}
@group(0) @binding(0) var<uniform> data: Input;
@group(0) @binding(1) var noiseMap: texture_2d<f32>;
@group(0) @binding(2) var repeatWind: sampler;
@group(0) @binding(3) var flow: texture_2d<f32>;
@group(0) @binding(4) var linearSampler: sampler;
@group(0) @binding(5) var medium: texture_2d<f32>;
const size=vec2f(${COLS}.,${ROWS}.);
const wind=vec2f(-7.,13.);
const mid=128./255.;
struct Vertex {
  @builtin(position) pos:vec4f,
  @location(0) uv:vec2f,
}
@vertex fn vs(@builtin(vertex_index) n: u32) -> Vertex {
  let uv=vec2f(f32((n<<1u)&2u),f32(n&2u));
  return Vertex(vec4f(uv*vec2f(2.,-2.)+vec2f(-1.,1.),0.,1.),uv);
}
fn field(p:vec2f)->vec4f{return textureSampleLevel(noiseMap,repeatWind,p,0.)*2.-1.;}
fn readFlow(p:vec2f)->vec4f{return textureSampleLevel(flow,linearSampler,p,0.);}
fn mist(p:vec2f)->vec2f{
  let a=textureSampleLevel(medium,linearSampler,p,0.);
  return a.xy*8.+a.zw*(8./255.);
}
fn packMist(value:vec2f)->vec4f{
  let v=saturate(value/8.)*255.;
  return vec4f(floor(v)/255.,fract(v));
}
fn turn(p:vec2f)->vec2f{return vec2f(.8*p.x-.6*p.y,.6*p.x+.8*p.y);}
fn tilt(p:vec2f)->vec2f{return vec2f(.9171*p.x+.3987*p.y,-.3987*p.x+.9171*p.y);}
@fragment fn motion(input:Vertex)->@location(0) vec4f{
  let t=data.clock.x;
  let dt=data.clock.y;
  if(dt<=0.){return vec4f(mid);}
  let p=data.grid.xy+(input.uv-.5/size)*data.grid.zw;
  let q=p-wind*t;
  let broad=field(q/vec2f(1350.,1220.)+vec2f(.317,.652)+vec2f(.004,-.005)*t);
  let curl=field(turn(q)/644.+vec2f(.15,-.24)+vec2f(.004,.008)*t);
  let grain=field(tilt(q)/342.+vec2f(.86,.35)+vec2f(-.003,.016)*t);
  let air=412.*broad.x+245.*curl.y+139.*grain.w;
  let u=(p-data.old.xy)/data.old.zw+.5/size;
  let v=(readFlow(u).xy-mid)*300.;
  var history=(readFlow(u-(wind+v*.18+curl.zx*9.)*dt/data.old.zw).xyz-mid)*vec3f(300.,300.,2400.);
  if(any(abs(u-.5)>vec2f(.495))){history=vec3f(0.);}
  var jet=history.xy*exp(-dt*5.8);
  var spin=history.z*exp(-dt*.57);
  for(var i=0;i<${MAX_PATHS};i++){
    if(f32(i)>=data.clock.z){break;}
    let line=data.lines[i];
    let r=p-(line.xy+line.zw)*.5;
    if(dot(r,r)>4900.){continue;}
    let f=line.zw-line.xy;
    let stride=length(f);
    let tangent=f/max(stride,.001);
    let normal=vec2f(-tangent.y,tangent.x);
    let side=dot(r,normal);
    let along=dot(r,tangent);
    let power=select(${SHOT_POWER},data.clock.w,i==0);
    let footprint=power*min(35.,stride)*.03989423*exp(-.005*along*along);
    let radius=16.+3.5*curl.z+3.*grain.x;
    let z=side/radius;
    let strength=footprint*exp(-.5*z*z);
    let exhaust=tanh(side/3.5)*(106.+20.*grain.y);
    jet+=strength*(normal*exhaust+tangent*16.);
    let s=(side-5.*curl.x-5.*grain.z)/(radius*1.08);
    let roll=s*(.8+.86*curl.z+1.36*grain.g)+.85*grain.x+.27*curl.y;
    spin+=footprint*exp(-.5*s*s)*roll*650.;
  }
  jet=sign(jet)*max(vec2f(0.),abs(jet)-.56);
  spin=sign(spin)*max(0.,abs(spin)-4.56);
  return saturate(mid+vec4f(jet/300.,spin/2400.,(air+spin)/3630.));
}
fn bend(v:vec2f,a:f32)->vec2f{
  let s=sin(a);
  let c=cos(a);
  return vec2f(c*v.x-s*v.y,s*v.x+c*v.y);
}
fn incoming(p:vec2f)->vec4f{
  let t=data.clock.x;
  let big=field(p/vec2f(1974.,1723.)+vec2f(.513,.337)+t*vec2f(.002,-.004));
  var q=p+big.yz*68.;
  let a=field(q/1387.+vec2f(.43,.76)+vec2f(.005,-.007)*t);
  q+=bend(a.zw,1.3+a.y*1.84)*71.;
  let b=field(turn(q)/vec2f(893.,750.)+vec2f(.8,.42)+t*vec2f(-.008,.007));
  q+=bend(b.xy,.6+b.w*1.57)*35.;
  let d=field(tilt(q)/vec2f(697.,429.)+vec2f(.45,.94)+vec2f(.002,.016)*t);
  let f=field((q+d.wz*10.)/vec2f(461.,216.)-vec2f(.018,.006)*t);
  let ink=.45*big.r+.34*a.g+.27*b.a+.22*d.x+.05*f.x;
  let strand=.86*d.y-.45*b.x+.14*f.z;
  let lace=pow(max(0.,1.-sqrt(.026+strand*strand)),3.);
  let body=smoothstep(-.53,.48,ink);
  let depth=-log(1.-(.07+.56*body+.23*lace*(.61+.29*d.b+.22*body)));
  let light=saturate(.45+.37*body+.26*lace+.15*f.z);
  return packMist(vec2f(depth,depth*light));
}
fn limited(a:vec2f,b:vec2f)->vec2f{return (sign(a)+sign(b))*min(abs(a),abs(b))*.5;}
fn transfer(a:vec2f,b:vec2f,sa:vec2f,sb:vec2f,speed:f32)->vec2f{
  let downstream=select(a.x,b.x,speed>0.);
  let v=speed*(1.-.87*smoothstep(1.65,5.2,downstream));
  let exchange=.014+.11*smoothstep(1.6,3.7,max(a.x,b.x))*(1.-abs(v));
  let reconstructed=select(b-.5*(1.+v)*sb,a+.5*(1.-v)*sa,v>0.);
  return v*reconstructed+(a-b)*exchange;
}
fn face(p:vec2f,offset:vec2f,horizontal:bool)->f32{
  let a=readFlow(p);
  let b=readFlow(p+offset);
  let drift=((a.xy+b.xy)*.5-mid)*300.+wind;
  let cell=data.grid.zw/size;
  let shear=(b.w-a.w)*3630.;
  let rate=select((drift.y-shear/cell.x)/cell.y,(drift.x+shear/cell.y)/cell.x,horizontal);
  return clamp(rate*data.clock.y,-.85,.85);
}
fn sweep(uv:vec2f,horizontal:bool)->vec4f{
  let p=data.grid.xy+uv*data.grid.zw;
  let u=select(uv,(p-data.old.xy)/data.old.zw,horizontal);
  if(data.clock.y<=0.||any(abs(u-.5)>.5-2./size)){
    return incoming(p-wind*data.clock.x);
  }
  let e=select(vec2f(0.,1.),vec2f(1.,0.),horizontal)/size;
  let v0=face(uv,e.yx,horizontal);
  let v1=face(uv+e,e.yx,horizontal);
  let a=mist(u-2.*e);
  let b=mist(u-e);
  let q=mist(u);
  let d=mist(u+e);
  let f=mist(u+2.*e);
  let slope=limited(q-b,d-q);
  let enter=transfer(b,q,limited(b-a,q-b),slope,v0);
  let leave=transfer(q,d,slope,limited(d-q,f-d),v1);
  return packMist(q+enter-leave);
}
@fragment fn sweepX(v:Vertex)->@location(0) vec4f{return sweep(v.uv,true);}
@fragment fn sweepY(v:Vertex)->@location(0) vec4f{return sweep(v.uv,false);}
@fragment fn display(v:Vertex)->@location(0) vec4f{
  let u=(data.camera.xy+data.camera.zw*v.uv-data.grid.xy)/data.grid.zw;
  let value=mist(u);
  let opacity=min(.96,1.-exp(-value.x));
  let light=saturate(value.y/max(.0001,value.x)+.1*smoothstep(.78,1.81,value.x));
  let color=mix(vec3f(.433,.696,.815),vec3f(.898,.999,.995),light);
  return vec4f(color*opacity,opacity);
}`;
