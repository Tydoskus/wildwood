import { COLS, MAX_PATHS, ROWS, SHOT_POWER } from "./cloudspire-field";

export const vertex = `
attribute vec2 point;
varying highp vec2 uv;
uniform float flip;
void main(){
  uv=point;
  gl_Position=vec4(point.x*2.-1.,(point.y*2.-1.)*flip,0.,1.);
}`;

const header = `
precision highp float;
varying highp vec2 uv;
uniform vec4 fog[${MAX_PATHS + 4}];
uniform sampler2D noiseMap, flow, medium;
#define camera fog[0]
#define grid fog[1]
#define old fog[2]
#define t fog[3].x
#define dt fog[3].y
const vec2 size=vec2(${COLS}.,${ROWS}.);
const vec2 wind=vec2(-7.,13.);
const float mid=128./255.;
vec4 field(vec2 p){return texture2D(noiseMap,p)*2.-1.;}
vec2 mist(vec2 p){
  vec4 a=texture2D(medium,p);
  return a.xy*8.+a.zw*(8./255.);
}
vec4 packMist(vec2 value){
  vec2 v=clamp(value/8.,0.,1.)*255.;
  return vec4(floor(v)/255.,fract(v));
}
vec2 turn(vec2 p){return vec2(.8*p.x-.6*p.y,.6*p.x+.8*p.y);}
vec2 tilt(vec2 p){return vec2(.9171*p.x+.3987*p.y,-.3987*p.x+.9171*p.y);}
`;

// Store velocity and circulation at cell corners. Every segment deposits the
// same impulse per unit distance, regardless of the speed of the source.
export const motion = header + `
void main(){
  if(dt<=0.){gl_FragColor=vec4(mid);return;}
  vec2 p=grid.xy+(uv-.5/size)*grid.zw;
  vec2 q=p-wind*t;
  vec4 broad=field(q/vec2(1350.,1220.)+vec2(.317,.652)+vec2(.004,-.005)*t);
  vec4 curl=field(turn(q)/644.+vec2(.15,-.24)+vec2(.004,.008)*t);
  vec4 grain=field(tilt(q)/342.+vec2(.86,.35)+vec2(-.003,.016)*t);
  float air=412.*broad.x+245.*curl.y+139.*grain.w;
  vec2 u=(p-old.xy)/old.zw+.5/size;
  vec2 v=(texture2D(flow,u).xy-mid)*300.;
  vec3 history=(texture2D(flow,u-(wind+v*.18+curl.zx*9.)*dt/old.zw).xyz-mid)*vec3(300.,300.,2400.);
  if(any(greaterThan(abs(u-.5),vec2(.495))))history=vec3(0.);
  vec2 jet=history.xy*exp(-dt*5.8);
  float spin=history.z*exp(-dt*.57);
  for(int i=0;i<${MAX_PATHS};i++){
    if(float(i)>=fog[3].z)break;
    vec4 line=fog[i+4];
    vec2 r=p-(line.xy+line.zw)*.5;
    if(dot(r,r)>4900.)continue;
    vec2 f=line.zw-line.xy;
    float stride=length(f);
    vec2 tangent=f/max(stride,.001),normal=vec2(-tangent.y,tangent.x);
    float side=dot(r,normal),along=dot(r,tangent);
    float power=i==0?fog[3].w:${SHOT_POWER};
    float footprint=power*min(35.,stride)*.03989423*exp(-.005*along*along);
    float radius=16.+3.5*curl.z+3.*grain.x;
    float z=side/radius;
    float strength=footprint*exp(-.5*z*z);
    float exhaust=(2./(1.+exp(-side/1.75))-1.)*(106.+20.*grain.y);
    jet+=strength*(normal*exhaust+tangent*16.);
    float s=(side-5.*curl.x-5.*grain.z)/(radius*1.08);
    float roll=s*(.8+.86*curl.z+1.36*grain.g)+.85*grain.x+.27*curl.y;
    spin+=footprint*exp(-.5*s*s)*roll*650.;
  }
  jet=sign(jet)*max(vec2(0.),abs(jet)-.56);
  spin=sign(spin)*max(0.,abs(spin)-4.56);
  gl_FragColor=clamp(mid+vec4(jet/300.,spin/2400.,(air+spin)/3630.),0.,1.);
}`;

export const transport = header + `
uniform float axis;
vec2 bend(vec2 v,float a){
  float s=sin(a),c=cos(a);
  return vec2(c*v.x-s*v.y,s*v.x+c*v.y);
}
// Only new ground entering the grid receives fresh fog.
vec4 incoming(vec2 p){
  vec4 big=field(p/vec2(1974.,1723.)+vec2(.513,.337)+t*vec2(.002,-.004));
  vec2 q=p+big.yz*68.;
  vec4 a=field(q/1387.+vec2(.43,.76)+vec2(.005,-.007)*t);
  q+=bend(a.zw,1.3+a.y*1.84)*71.;
  vec4 b=field(turn(q)/vec2(893.,750.)+vec2(.8,.42)+t*vec2(-.008,.007));
  q+=bend(b.xy,.6+b.w*1.57)*35.;
  vec4 d=field(tilt(q)/vec2(697.,429.)+vec2(.45,.94)+vec2(.002,.016)*t);
  vec4 f=field((q+d.wz*10.)/vec2(461.,216.)-vec2(.018,.006)*t);
  float ink=.45*big.r+.34*a.g+.27*b.a+.22*d.x+.05*f.x;
  float strand=.86*d.y-.45*b.x+.14*f.z;
  float lace=pow(max(0.,1.-sqrt(.026+strand*strand)),3.);
  float body=smoothstep(-.53,.48,ink);
  float depth=-log(1.-(.07+.56*body+.23*lace*(.61+.29*d.b+.22*body)));
  float light=clamp(.45+.37*body+.26*lace+.15*f.z,0.,1.);
  return packMist(vec2(depth,depth*light));
}
vec2 limited(vec2 a,vec2 b){return (sign(a)+sign(b))*min(abs(a),abs(b))*.5;}
vec2 transfer(vec2 a,vec2 b,vec2 sa,vec2 sb,float speed){
  float downstream=speed>0.?b.x:a.x;
  float v=speed*(1.-.87*smoothstep(1.65,5.2,downstream));
  float exchange=.014+.11*smoothstep(1.6,3.7,max(a.x,b.x))*(1.-abs(v));
  vec2 reconstructed=v>0.?a+.5*(1.-v)*sa:b-.5*(1.+v)*sb;
  return v*reconstructed+(a-b)*exchange;
}
float face(vec2 p,vec2 offset){
  vec4 a=texture2D(flow,p),b=texture2D(flow,p+offset);
  vec2 drift=((a.xy+b.xy)*.5-mid)*300.+wind;
  vec2 cell=grid.zw/size;
  float shear=(b.w-a.w)*3630.;
  float rate=axis==0.?(drift.x+shear/cell.y)/cell.x:(drift.y-shear/cell.x)/cell.y;
  return clamp(rate*dt,-.85,.85);
}
void main(){
  vec2 p=grid.xy+uv*grid.zw;
  vec2 u=axis==0.?(p-old.xy)/old.zw:uv;
  if(dt<=0.||any(greaterThan(abs(u-.5),.5-2./size))){
    gl_FragColor=incoming(p-wind*t);
    return;
  }
  vec2 e=(axis==0.?vec2(1.,0.):vec2(0.,1.))/size;
  float v0=face(uv,e.yx),v1=face(uv+e,e.yx);
  vec2 a=mist(u-2.*e),b=mist(u-e),q=mist(u),d=mist(u+e),f=mist(u+2.*e);
  vec2 slope=limited(q-b,d-q);
  vec2 enter=transfer(b,q,limited(b-a,q-b),slope,v0);
  vec2 leave=transfer(q,d,slope,limited(d-q,f-d),v1);
  gl_FragColor=packMist(q+enter-leave);
}`;

// One bilinear read per display pixel. Light and optical depth travel together.
export const display = header + `
void main(){
  vec2 u=(camera.xy+camera.zw*uv-grid.xy)/grid.zw;
  vec2 value=mist(u);
  float opacity=min(.96,1.-exp(-value.x));
  float light=clamp(value.y/max(.0001,value.x)+.1*smoothstep(.78,1.81,value.x),0.,1.);
  vec3 color=mix(vec3(.433,.696,.815),vec3(.898,.999,.995),light);
  gl_FragColor=vec4(color*opacity,opacity);
}`;
