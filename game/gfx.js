'use strict';
// Drawing: a small WebGL2 engine. Floor, dots, fox and net surface each have their own shader; nothing is loaded from files.
const S = 10, MAXPX = 2;               // half the floor's width in world units; sharpest pixel ratio we draw at
const GFX = (() => {
  let gl, cv, P = {}, quad, inst, instBuf, grid, gridN, scale = 1, W = 1, H = 1;
  const COMMON = `#version 300 es
precision highp float; precision highp int;
uniform mat4 VP; uniform vec3 cp,cr,cu,cf; uniform float pxs;
uniform vec3 N[6],NC[6],OutW; uniform vec2 HY,Ty[3]; uniform float sk[3],Ks[4]; uniform int depth; // the net's lines and their colours, two per layer; Ty: 1 for a sigmoid; sk: sigmoid steepness; Ks: how much each floor is enlarged
const float S=${S}.;
vec3 tone(vec3 c){c=c/(1.+max(c-.9,0.));return pow(max(c,0.),vec3(.86));}
float ln(float d,float w,float px){return 1.-smoothstep(w,w+px*1.5,abs(d));}
vec2 sig(vec2 u){return 1./(1.+exp(-clamp(u,-30.,30.)));}
vec2 act(vec2 u,vec2 a,float k){return mix(max(u,0.),sig(k*u),a);}
vec2 slope(vec2 u,vec2 a,float k){vec2 s=sig(k*u);return mix(step(0.,u),k*s*(1.-s),a);}
vec2 un(vec2 x,int i){return vec2(dot(N[2*i].xy,x)-N[2*i].z,dot(N[2*i+1].xy,x)-N[2*i+1].z);}
vec2 hs(vec2 x,int n){for(int i=0;i<n;i++)x=act(un(x,i),Ty[i],sk[i]);return x;}
float netf(vec2 x){return clamp(HY.x+HY.y*(dot(OutW.xy,hs(x,depth))+OutW.z),.05,9.);}
vec3 bends(vec3 c,vec2 x,float px,float k){ // where each neuron switches on, drawn on the original floor
  vec2 a=vec2(1,0),b=vec2(0,1);for(int i=0;i<depth;i++){vec2 u=un(x,i),sl=slope(u,Ty[i],sk[i]);mat2 g=mat2(N[2*i].x*a+N[2*i].y*b,N[2*i+1].x*a+N[2*i+1].y*b);
    for(int j=0;j<2;j++){float l=length(g[j]);if(l>.05)c=mix(c,NC[2*i+j],ln(u[j]/l*S,.045,px)*k);}a=sl.x*g[0];b=sl.y*g[1];x=act(u,Ty[i],sk[i]);}return c;}
vec3 red(vec3 n,vec3 rd,float br){vec3 l=normalize(vec3(-.5,.8,-.4));float d=.45+.55*max(dot(n,l),0.),f=pow(max(1.+dot(n,rd),0.),2.5),s=pow(max(dot(reflect(rd,n),l),0.),40.);return mix(vec3(.46,.48,.54)*(d+.1)+f*.1,vec3(1.,.13,.12)*d*1.25+vec3(1.,.35,.25)*f*.6+s*.8,br);}
vec3 ball(vec3 n,vec3 rd,vec4 b){vec3 l=normalize(vec3(-.5,.8,-.4));return mix(red(n,rd,b.x),vec3(.92,.95,1.)*(.62+.5*max(dot(n,l),0.)),b.w);} // b.w: a dot picked out in white
float cap(vec3 p,vec3 a,vec3 b,float r){vec3 q=p-a,d=b-a;return length(q-d*clamp(dot(q,d)/dot(d,d),0.,1.))-r;}
float ell(vec3 p,vec3 r){float k=length(p/r);return k*(k-1.)/length(p/(r*r));}
float smn(float a,float b,float k){float h=max(k-abs(a-b),0.)/k;return min(a,b)-h*h*k*.25;}
vec2 mn(vec2 a,vec2 b){return a.x<b.x?a:b;}
uniform vec4 fox; uniform vec2 gait; // position + heading; step phase, how much it is running
// the fox faces +z. materials: 3 orange, 5 cream, 6 black, 8 teal
vec2 body(vec3 p){
  float s=sin(gait.x)*gait.y,c=cos(gait.x),up=max(0.,s*sign(p.x)); p.y-=abs(c)*.05*gait.y; vec3 q=vec3(abs(p.x),p.yz); float sd=sign(p.x);
  vec2 r=vec2(ell(p-vec3(0,.38,0),vec3(.18,.22,.16)),3.); r=mn(r,vec2(ell(p-vec3(0,.36,.06),vec3(.12,.17,.12)),5.));
  float hd=smn(ell(p-vec3(0,.8,.02),vec3(.29,.25,.25)),ell(p-vec3(0,.73,.2),vec3(.13,.09,.13)),.06); r=mn(r,vec2(hd,(p.y<.76+.12*smoothstep(.0,.25,q.x)&&p.z>.02)?5.:3.));
  vec3 e=q-vec3(.17,.95,-.02),ed=vec3(.08,.25,0.); float et=clamp(dot(e,ed)/dot(ed,ed),0.,1.); r=mn(r,vec2((length((e-ed*et)*vec3(1,1,1.25))-mix(.1,.018,et))*.8,et>.66?6.:3.));
  r=mn(r,vec2(length(q-vec3(.115,.83,.235))-.034,6.)); r=mn(r,vec2(ell(p-vec3(0,.765,.33),vec3(.035,.026,.025)),6.));
  float w=.13+sin(gait.x*.5)*.07; vec3 ta=vec3(0,.27,-.13),tb=vec3(w,.3,-.4),tc=vec3(w*1.9,.6,-.46); float tl=smn(cap(p,ta,tb,.06),cap(p,tb,tc,.05+.085*smoothstep(.2,.4,p.y)*smoothstep(.76,.5,p.y)),.12); r=mn(r,vec2(tl*.8,p.y>.56?5.:3.));
  r=mn(r,vec2(length(vec2(length(p.xz)-.14,(p.y-.585)))-.055,8.)); r=mn(r,vec2(cap(p,vec3(.1,.58,-.14),vec3(.2+.04*s,.46+.06*gait.y,-.34-.08*gait.y),.045),8.));
  r=mn(r,vec2(cap(p,vec3(sd*.15,.46,0),vec3(sd*.25,.32,.15*s*sd),.05),p.y<.37?6.:3.));
  r=mn(r,vec2(cap(p,vec3(sd*.09,.2,0),vec3(sd*.09,.06+.06*up,-.16*s*sd+.02),.06),p.y<.13?6.:3.)); return r;}
vec2 chr(vec3 p){p-=fox.xyz;float a=fox.w;p.xz=vec2(p.x*cos(a)-p.z*sin(a),p.x*sin(a)+p.z*cos(a));float b=length(p-vec3(0,.62,-.08))-.8;if(b>.25)return vec2(b,0);vec2 r=body(p);r.x*=.85;return r;}
`;
  const FULL = `void main(){vec2 p=vec2(gl_VertexID&1,gl_VertexID>>1)*4.-1.;uv=p;gl_Position=vec4(p,1.,1.);}`;
  const SRC = {
    sky: [`out vec2 uv;` + FULL, `in vec2 uv;out vec4 O;uniform vec3 lens;uniform float time;
void main(){vec2 q=uv-lens.yz;vec3 rd=normalize(cf*pxs+cr*q.x*lens.x+cu*q.y);vec3 c=mix(vec3(.012,.018,.05),vec3(0,0,.006),smoothstep(0.,.35,rd.y));vec2 u=vec2(atan(rd.x,rd.z),asin(clamp(rd.y,-1.,1.)))*42.,i=floor(u),f=fract(u)-.5;float h=fract(sin(dot(i,vec2(12.98,78.23)))*43758.5);vec2 o=vec2(fract(h*91.),fract(h*37.))-.5;
if(h>.86)c+=vec3(.7,.8,1.)*smoothstep(.06,.0,length(f-o*.7))*fract(h*17.)*(.55+.25*sin(time*(1.+3.*fract(h*7.))+h*50.));O=vec4(tone(c),1);}`],
    floor: [`layout(location=0) in vec2 A;uniform int mode,at;uniform float T;uniform vec2 Of;out vec3 w;out vec2 mx;
vec2 pos(vec2 x,int n){return n==0?x:Ks[n]*hs(x,n)+Of;}
void main(){mx=A;if(mode==1){vec2 y=pos(A,at);if(T>0.)y=mix(y,pos(A,at+1),T);w=vec3(y.x*S,0,y.y*S);gl_Position=VP*vec4(w,1);gl_Position.z-=(.0007+.0003*dot(A,vec2(.6,.37)))*gl_Position.w;}
  else{vec2 p=vec2(gl_VertexID&1,gl_VertexID>>1)*2.-1.;w=vec3(p.x*(S+.05),0,p.y*(S+.05));gl_Position=VP*vec4(w,1);}}`, `in vec3 w;in vec2 mx;out vec4 O;
uniform int mode,at,ax; // mode: 0 the original floor, 1 the folded sheet, 2 the bare floor under it. at: folds done. T: how far the next one is. ax: which layer's outputs the axes show
uniform vec3 L[2],LC[2],E[2],G,GC; uniform vec2 Of,La,LT; uniform float T,Gon,GT,showW,base; uniform int nL,nE;
float dim(float d,float t){return t>.5?sig(vec2(d/S*${SIG}.)).x:step(0.,d);}
float lit(vec2 x,int n){vec2 u=un(hs(x,n),n),v=mix(step(0.,u),sig(sk[n]*u),Ty[n]);return(.5+.5*v.x)*(.5+.5*v.y);}
void main(){vec3 rv=w-cp;float tf=length(rv);vec3 rd=rv/tf;float px=tf*pxs/max(-rd.y,.12)*.7;
  vec2 y=w.xz/S,x=mode==1?mx:y,h=(y-Of)/Ks[ax];vec2 fw=fwidth(mx*S);bool still=T<=0.;
  if(mode==0&&any(greaterThan(abs(x),vec2(1.))))discard;if(mode==2&&(base<=0.||h.x<0.||h.y<0.||max(h.x,h.y)>1.95/Ks[ax]))discard;
  float li=.62+.6*exp(-dot(w.xz-fox.xz,w.xz-fox.xz)*.035);vec3 c;
  if(mode==2){c=vec3(.02,.07,.24)*li;vec2 g=abs(fract(h*4.+.5)-.5)/4.*Ks[ax]*S;c+=vec3(.05,.12,.3)*max(ln(g.x,.006,px),ln(g.y,.006,px))*.6;}
  else{c=mix(vec3(.035,.17,.72),vec3(.06,.30,.95),.5+.5*y.y)*li;vec2 g=abs(fract(x*S+.5)-.5),gp=mode==1?fw:vec2(px),gk=mode==1?1./(1.+fw*3.):vec2(1);c+=vec3(.18,.38,.75)*max(ln(g.x,.012,gp.x)*gk.x,ln(g.y,.012,gp.y)*gk.y)*.55;
    if(mode==1){float a=at>0?lit(x,at-1):1.;c*=still?a:mix(a,lit(x,at),T);if(!still){vec2 u=un(hs(x,at),at)*S*Ks[at];float k=1.-smoothstep(.5,.85,T);for(int i=0;i<2;i++){c+=NC[2*at+i]*exp(-abs(u[i])*3.5)*.3*k;c=mix(c,NC[2*at+i],ln(u[i],.055,px)*k);}}}
    if(at==0){vec2 e=(1.-abs(x))*S;c+=vec3(.35,.65,1.)*exp(-min(e.x,e.y)*9.)*.7*(1.-T);}if(showW>0.&&mode==0)c=bends(c,x,px,showW);}
  if(mode==2||at>0||T>.66){ // the axes, each in the colour of the neuron it measures. So a dot behind a line lands on the other neuron's axis
    vec2 e=max(h,0.)*Ks[ax]*S;vec3 p=NC[2*ax-1],q=NC[2*ax-2];float k=mode==2?1.:base;c+=(p*exp(-e.x*3.)+q*exp(-e.y*3.))*.3*k;c=mix(mix(c,p,ln(e.x,.06,px)*k),q,ln(e.y,.06,px)*k);}
  if(mode==2)c=mix(vec3(.007,.011,.03),c,base);
  vec2 z=at>0?h:y;float k=at>0?Ks[at]*S:S;
  if(still){for(int i=0;i<nL;i++){float d=(dot(L[i].xy,z)-L[i].z)*k,t=dot(vec2(-L[i].y,L[i].x),z)*k,a=La[i];c*=mix(1.,.5+.5*dim(d,LT[i]),a);c+=LC[i]*exp(-abs(d)*3.5)*.3*a;c=mix(c,LC[i],ln(d,.06,px)*a);float m=mod(t,1.6)-.8;c=mix(c,LC[i],ln(d-.62+abs(m)*.9,.035,px)*step(abs(m),.3)*.85*a);}
  for(int i=0;i<nE;i++){float d=(dot(E[i].xy,z)-E[i].z)*k,t=dot(vec2(-E[i].y,E[i].x),z)*k;c+=vec3(.9)*ln(d,.03,px)*smoothstep(.0,.05,abs(fract(t*1.6)-.5)-.2)*.8;}
  if(Gon>0.){float d=(dot(G.xy,z)-G.z)*k,t=dot(vec2(-G.y,G.x),z)*k;c*=1.-.38*Gon*(1.-dim(d,GT));c+=GC*exp(-abs(d)*3.)*.24*Gon;c=mix(c,GC,ln(d,.05,px)*smoothstep(.0,.05,abs(fract(t*1.6)-.5)-.17)*Gon);float m=mod(t+.8,1.6)-.8;c=mix(c,GC,ln(d-.62+abs(m)*.9,.03,px)*step(abs(m),.3)*.75*Gon);}}
  if(fox.y<.6&&length(w.xz-fox.xz)<2.4){vec3 l=normalize(vec3(-.45,1.,-.35));float sh=1.,t=.02;for(int i=0;i<18;i++){float d=chr(w+l*t).x;sh=min(sh,9.*d/t);t+=clamp(d,.04,.3);if(sh<.01||t>2.2)break;}c*=mix(.35,1.,clamp(sh,0.,1.));}
  O=vec4(tone(c),1);}`],
    dot: [`layout(location=0) in vec4 A;layout(location=1) in vec4 B;uniform int mode;out vec2 uv;flat out vec4 b;out vec3 wp;
void main(){vec2 p=vec2(gl_VertexID&1,gl_VertexID>>1)*2.-1.;uv=p;b=B;vec3 c=A.xyz;float r=A.w;vec3 v;
  if(mode==0){v=c+(cr*p.x+cu*p.y)*r*1.08;uv*=1.08;}
  else if(mode==1){c.y=-c.y;v=c+(cr*p.x+cu*p.y)*r;}
  else if(mode==2){v=vec3(c.x,.004,c.z)+vec3(p.x,0,p.y)*.3;}
  else{float y0=mode==3?0.:B.y,y1=c.y,t=p.y*.5+.5;v=vec3(c.x,mix(y0,y1,t),c.z);float d=length(v-cp);v+=cr*p.x*d*pxs*(mode==3?1.3:2.4);}
  wp=v;gl_Position=VP*vec4(v,1);if(r<=.001)gl_Position=vec4(2,2,2,1);}`, `in vec2 uv;flat in vec4 b;in vec3 wp;uniform int mode;uniform float al;out vec4 O;
void main(){vec3 rd=normalize(wp-cp);if(mode<2){float r=length(uv);if(r>1.08)discard;vec2 q=uv/max(r,1.);vec3 n=cr*q.x+cu*q.y-cf*sqrt(max(0.,1.-dot(q,q)));if(mode==1){float f=.022+.45*pow(1.-min(1.,abs(rd.y)),4.);O=vec4(ball(n,rd,b)*f*step(r,1.),1);}else{float w=fwidth(r);O=vec4(tone(ball(n,rd,b)),(1.-smoothstep(1.-w,1.+w,r))*b.z);}}
  else if(mode==2){float d=length(uv)*.3;O=vec4(mix(vec3(.5,.02,.05)*b.x,vec3(1.),b.w),.6*smoothstep(.16,.03,d)+.12*max(b.x,b.w)*exp(-d*d*60.));}
  else if(mode==3)O=vec4(mix(mix(vec3(.45,.46,.55),vec3(1.,.4,.35),b.x),vec3(1.),b.w),mix(.3,.85,b.w)*b.z);else O=vec4(1.,.8,.25,.9*al);}`],
    fox: [`out vec3 w;void main(){vec2 p=vec2(gl_VertexID&1,gl_VertexID>>1)*2.-1.;w=fox.xyz+vec3(0,.62,0)+(cr*p.x+cu*p.y)*1.05-cf*.9;gl_Position=VP*vec4(w,1);}`, `in vec3 w;out vec4 O;
vec3 mat(float m){return m<3.5?vec3(1.,.45,.12):m<5.5?vec3(1.,.93,.82):m<6.5?vec3(.05,.04,.07):vec3(.12,.72,.72);}
void main(){vec3 rd=normalize(w-cp);float t=max(length(w-cp)-.35,0.),e=t+2.6,md=1.,mt=t,m=0.,px=t*pxs;for(int i=0;i<56;i++){vec2 d=chr(cp+rd*t);if(d.x<md&&d.y>0.){md=d.x;mt=t;m=d.y;}if(d.x<.0012||t>e)break;t+=d.x;}
  float a=1.-smoothstep(px*.3,px*1.6,md);if(a<=.02)discard;vec3 p=cp+rd*mt;vec2 q=vec2(.002,0);vec3 n=normalize(vec3(chr(p+q.xyy).x-chr(p-q.xyy).x,chr(p+q.yxy).x-chr(p-q.yxy).x,chr(p+q.yyx).x-chr(p-q.yyx).x));
  vec3 l=normalize(vec3(-.45,.9,-.5));float ao=clamp(chr(p+n*.09).x/.07,0.,1.)*.6+.4,df=.5+.5*dot(n,l);vec3 k=mat(m);k*=k*.35+.65;vec3 c=k*(df*df*1.15*vec3(1.,.97,.92)+vec3(.12,.25,.62)*(.5-.5*n.y)*.9+.1)*ao+vec3(.3,.5,1.)*pow(max(1.+dot(n,rd),0.),3.)*.5*ao;c+=pow(max(dot(reflect(rd,n),l),0.),24.)*(m>5.5&&m<6.5?.5:.18);
  vec4 z=VP*vec4(p,1);gl_FragDepth=.5+.5*z.z/z.w;O=vec4(tone(c),a);}`],
    surf: [`layout(location=0) in vec2 A;uniform float grow,T;uniform int at,sheet;uniform vec2 Of;out vec3 w;out vec2 x; // sheet: 1 for the flat fit over the whole of the last floor
vec2 pos(vec2 x,int n){return n==0?x:Ks[n]*hs(x,n)+Of;}
void main(){x=A;vec2 y;float f;if(sheet==1){float K=Ks[depth];vec2 h=(A*.5+.5)*1.95/K;y=K*h+Of;f=HY.x+HY.y*(dot(OutW.xy,h)+OutW.z);}
  else{y=pos(A,at);if(T>0.)y=mix(y,pos(A,at+1),T);f=netf(A);}w=vec3(y.x*S,mix(HY.x*.35,f,grow),y.y*S);gl_Position=VP*vec4(w,1);}`, `in vec3 w;in vec2 x;uniform float al,T;uniform int at,sheet;out vec4 O;
void main(){vec3 rd=w-cp;float t=length(rd);rd/=t;float px=t*pxs*1.4;vec2 e=vec2(.004,0);bool bent=at>0||T>0.;vec3 fn=cross(dFdx(w),dFdy(w));vec2 fw=fwidth(x*S*.5);if(sheet==1&&(w.y<.05||w.y>8.6))discard;
  vec3 n=bent||sheet==1?fn/max(length(fn),1e-9):normalize(vec3(netf(x-e.xy)-netf(x+e.xy),2.*.004*S,netf(x-e.yx)-netf(x+e.yx)));if(n.y<0.)n=-n;float df=.45+.55*max(dot(n,normalize(vec3(-.6,.7,-.35))),0.);
  vec3 c=mix(vec3(.05,.3,.75),vec3(.35,.85,1.),clamp((w.y-1.)/5.,0.,1.))*df;vec2 g=abs(fract(x*S*.5+.5)-.5)*2.,gp=bent?fw*2.:vec2(px);c+=vec3(.5,.8,1.)*max(ln(g.x,.015,gp.x)/(1.+fw.x*4.),ln(g.y,.015,gp.y)/(1.+fw.y*4.))*.22;
  if(!bent&&sheet==0)c=bends(c,x,px,1.);O=vec4(tone(c),al*(.66+.3*pow(1.-abs(dot(n,rd)),2.))*(sheet==1?.6:1.));}`],
    wall: [`uniform vec4 seg;uniform float hgt;out float v;void main(){v=float(gl_VertexID>>1);vec2 p=mix(seg.xy,seg.zw,float(gl_VertexID&1));gl_Position=VP*vec4(p.x,v*hgt,p.y,1);}`, `in float v;uniform vec3 col;uniform float al;out vec4 O;void main(){O=vec4(col*al*(1.-v)*(1.-v),1);}`],
  };
  function build() {
    const sh = (t, s) => { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS) && !gl.isContextLost()) throw Error(gl.getShaderInfoLog(o)); return o; };
    P = {}; for (const k in SRC) { const p = gl.createProgram(); gl.attachShader(p, sh(gl.VERTEX_SHADER, COMMON + SRC[k][0])); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, COMMON + SRC[k][1])); gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw Error(k + gl.getProgramInfoLog(p)); const u = {}; P[k] = { p, u: n => n in u ? u[n] : (u[n] = gl.getUniformLocation(p, n)) }; }
    quad = gl.createVertexArray();
    inst = gl.createVertexArray(); gl.bindVertexArray(inst); instBuf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, instBuf); gl.bufferData(gl.ARRAY_BUFFER, 81 * 32, gl.DYNAMIC_DRAW);
    for (const i of [0, 1]) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 4, gl.FLOAT, false, 32, i * 16); gl.vertexAttribDivisor(i, 1); }
    const N = 193, v = [], ix = []; for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) { v.push(-1 + 2 * i / (N - 1), -1 + 2 * j / (N - 1)); if (i && j) { const a = i * N + j; ix.push(a, a - 1, a - N, a - 1, a - N - 1, a - N); } }
    grid = gl.createVertexArray(); gl.bindVertexArray(grid); gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(v), gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(ix), gl.STATIC_DRAW); gridN = ix.length; gl.bindVertexArray(null);
  }
  function init(canvas) {
    cv = canvas; gl = cv.getContext('webgl2', { alpha: false, stencil: true, antialias: true, powerPreference: 'high-performance' }); if (!gl) return false;
    cv.addEventListener('webglcontextlost', e => e.preventDefault()); cv.addEventListener('webglcontextrestored', build); build(); return true;
  }
  function size(w, h) { W = w; H = h; const r = Math.min(MAXPX, devicePixelRatio || 1) * scale; cv.width = Math.round(w * r); cv.height = Math.round(h * r); }
  const n3 = v => { const l = Math.hypot(...v) || 1; return v.map(a => a / l); }, cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  // eye, look, vertical field of view in degrees, and a shift that moves the picture's centre (to leave room for panels)
  function camera(eye, look, fov, sx = 0, sy = 0) {
    const f = n3(look.map((v, i) => v - eye[i])), r = n3(cross([0, 1, 0], f)), u = cross(f, r), fl = 1 / Math.tan(fov * Math.PI / 360), as = W / H, dot = a => -(a[0] * eye[0] + a[1] * eye[1] + a[2] * eye[2]), zn = 0.3, zf = 90, A = (zf + zn) / (zf - zn), B = -2 * zf * zn / (zf - zn);
    const X = r.map((v, i) => v * fl / as + f[i] * sx), Y = u.map((v, i) => v * fl + f[i] * sy), Z = f.map(v => v * A);
    return { eye, f, r, u, fl, as, sx, sy, vp: [X[0], Y[0], Z[0], f[0], X[1], Y[1], Z[1], f[1], X[2], Y[2], Z[2], f[2], dot(X), dot(Y), dot(Z) + B, dot(f)] };
  }
  function project(c, p) { const m = c.vp, w = m[3] * p[0] + m[7] * p[1] + m[11] * p[2] + m[15]; return w < 0.1 ? null : [(1 + (m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12]) / w) * W / 2, (1 - (m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13]) / w) * H / 2]; }
  const buf = new Float32Array(81 * 8), v3 = a => a.flatMap(l => l.slice(0, 3)), kind = a => a.map(l => l[3] ? 1 : 0), floorUp = (t, n) => Math.min(1, Math.max(0, n ? 1 - 3 * t : 0, 3 * t - 2));
  function draw(s) {
    if (gl.isContextLost()) return;
    const Ls = s.net.Ls, pad = (a, n) => Array.from({ length: n }, (_, i) => a[i] ?? 1), nn = pad(v3(Ls.flat()), 18), ty = pad(kind(Ls.flat()), 6);
    const at = Math.floor(s.T), part = s.T - at, c = s.cam, use = k => { const q = P[k], u = q.u; gl.useProgram(q.p); gl.uniformMatrix4fv(u('VP'), false, c.vp); gl.uniform3fv(u('cp'), c.eye); gl.uniform3fv(u('cr'), c.r); gl.uniform3fv(u('cu'), c.u); gl.uniform3fv(u('cf'), c.f); gl.uniform1f(u('pxs'), k === 'sky' ? c.fl : 2 / (c.fl * cv.height));
      gl.uniform3fv(u('N'), nn); gl.uniform3fv(u('NC'), s.colors.flat()); gl.uniform2fv(u('Ty'), ty); gl.uniform1fv(u('sk'), pad(s.net.ks, 3)); gl.uniform1fv(u('Ks'), pad(s.net.Ks, 4)); gl.uniform1i(u('depth'), Ls.length); gl.uniform3fv(u('OutW'), s.out); gl.uniform2fv(u('HY'), s.HY); gl.uniform4fv(u('fox'), s.fox); gl.uniform2fv(u('gait'), s.gait); return u; };
    const strip = () => gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.viewport(0, 0, cv.width, cv.height); gl.depthMask(true); gl.clearDepth(1); gl.clear(gl.DEPTH_BUFFER_BIT | gl.STENCIL_BUFFER_BIT); gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST); gl.bindVertexArray(quad);
    let u = use('sky'); gl.uniform3f(u('lens'), c.as, c.sx, c.sy); gl.uniform1f(u('time'), s.time); strip();
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.enable(gl.STENCIL_TEST); gl.stencilFunc(gl.ALWAYS, 1, 255); gl.stencilOp(gl.KEEP, gl.KEEP, gl.REPLACE);
    u = use('floor'); gl.uniform1f(u('T'), part); gl.uniform1i(u('at'), at); gl.uniform1i(u('ax'), Math.max(1, part > 0.5 ? at + 1 : at)); gl.uniform2fv(u('Of'), s.Of); gl.uniform1f(u('showW'), s.showW); gl.uniform1f(u('base'), floorUp(part, at));
    gl.uniform1i(u('nL'), s.lines.length); if (s.lines.length) { gl.uniform3fv(u('L'), v3(s.lines.map(l => l.l))); gl.uniform2f(u('LT'), s.lines[0].l[3] || 0, s.lines[1] ? s.lines[1].l[3] || 0 : 0); gl.uniform3fv(u('LC'), s.lines.flatMap(l => l.c)); gl.uniform2f(u('La'), s.lines[0].a, s.lines[1] ? s.lines[1].a : 0); }
    gl.uniform1i(u('nE'), s.echo.length); if (s.echo.length) gl.uniform3fv(u('E'), v3(s.echo));
    gl.uniform1f(u('Gon'), s.ghost ? s.ghost.a : 0); if (s.ghost) { gl.uniform3fv(u('G'), s.ghost.l.slice(0, 3)); gl.uniform1f(u('GT'), s.ghost.l[3] || 0); gl.uniform3fv(u('GC'), s.ghost.c); }
    const bent = s.T > 0; gl.uniform1i(u('mode'), bent ? 2 : 0); strip();
    if (bent) { gl.uniform1i(u('mode'), 1); gl.bindVertexArray(grid); gl.drawElements(gl.TRIANGLES, gridN, gl.UNSIGNED_SHORT, 0); gl.bindVertexArray(quad); }
    s.dots.forEach((d, i) => buf.set([...(d.mark ? [d.px - c.f[0] * 0.5, d.py, d.pz - c.f[2] * 0.5] : [d.px, d.py, d.pz]), d.r, d.on, d.fy, d.al, d.mark ? 1 : 0], i * 8)); gl.bindVertexArray(inst); gl.bindBuffer(gl.ARRAY_BUFFER, instBuf); gl.bufferSubData(gl.ARRAY_BUFFER, 0, buf);
    const n = s.dots.length, dots = m => { gl.uniform1i(u('mode'), m); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n); };
    u = use('dot'); gl.uniform1f(u('al'), s.err); gl.enable(gl.BLEND); gl.depthMask(false);
    gl.stencilFunc(gl.EQUAL, 1, 255); gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP); gl.disable(gl.DEPTH_TEST); gl.blendFunc(gl.ONE, gl.ONE); dots(1); gl.enable(gl.DEPTH_TEST);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); dots(2); gl.disable(gl.STENCIL_TEST);
    gl.disable(gl.BLEND); gl.depthMask(true); gl.enable(gl.SAMPLE_ALPHA_TO_COVERAGE); dots(0); gl.bindVertexArray(quad); if (s.fox[1] > -5) { use('fox'); strip(); } gl.disable(gl.SAMPLE_ALPHA_TO_COVERAGE);
    gl.enable(gl.BLEND); gl.depthMask(false);
    if (s.surf < 0.99) { gl.bindVertexArray(inst); u = use('dot'); dots(3); }
    if (s.surf > 0) { gl.bindVertexArray(grid); u = use('surf'); gl.uniform1f(u('grow'), s.grow); gl.uniform1f(u('T'), part); gl.uniform1i(u('at'), at); gl.uniform2fv(u('Of'), s.Of);
      const whole = Ls.length ? Math.min(1, Math.max(0, (s.T - Ls.length + 1) * 3 - 2)) : 0; if (whole > 0) { gl.uniform1i(u('sheet'), 1); gl.uniform1f(u('al'), s.surf * whole); gl.drawElements(gl.TRIANGLES, gridN, gl.UNSIGNED_SHORT, 0); }
      gl.uniform1i(u('sheet'), 0); gl.uniform1f(u('al'), s.surf);
      gl.depthMask(true); gl.colorMask(false, false, false, false); gl.drawElements(gl.TRIANGLES, gridN, gl.UNSIGNED_SHORT, 0); gl.colorMask(true, true, true, true); gl.depthMask(false); gl.drawElements(gl.TRIANGLES, gridN, gl.UNSIGNED_SHORT, 0); }
    if (s.err > 0) { gl.disable(gl.DEPTH_TEST); gl.bindVertexArray(inst); u = use('dot'); gl.uniform1f(u('al'), s.err); dots(4); gl.enable(gl.DEPTH_TEST); }
    gl.blendFunc(gl.ONE, gl.ONE); gl.bindVertexArray(quad);
    for (const w of s.walls) { u = use('wall'); gl.uniform4fv(u('seg'), w.seg); gl.uniform1f(u('hgt'), w.h); gl.uniform3fv(u('col'), w.c); gl.uniform1f(u('al'), w.a); strip(); }
    gl.depthMask(true); gl.bindVertexArray(null);
  }
  return { init, size, camera, project, draw, setScale(v) { scale = v; size(W, H); }, get gl() { return gl; } };
})();
