
uniform sampler2D uDev,uBloom,uHal,uG0,uG1,uG2,uG3,uG4; uniform vec2 uPxD,uPxH; uniform vec2 uPG[5];
uniform vec4 uVig; uniform float uAspect; uniform vec3 uGrain; uniform vec2 uFull; uniform float uScale;
uniform vec2 uGlow; uniform float uOutSharp; uniform float uSeed; uniform float uDither; uniform vec4 uTile;
uniform vec4 uDust; uniform vec4 uLeak; uniform vec2 uDiff; uniform vec4 uTilt; uniform vec2 uMotion; uniform float uFxSeed;
float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
  return mix(mix(hash12(i),hash12(i+vec2(1,0)),f.x),mix(hash12(i+vec2(0,1)),hash12(i+vec2(1,1)),f.x),f.y);}
float gn(vec2 p){ // near-gaussian grain: three decorrelated value-noise taps
  return (vn(p)+vn(p*1.37+41.7)+vn(p*.83+113.1)-1.5)*1.6; }
float fb(vec2 p){return vn(p)*.55+vn(p*2.1+5.2)*.3+vn(p*4.3+9.7)*.15;}
vec3 gs(int i,vec2 uv){ if(i<=0)return tent(uG0,uv,uPG[0]); if(i==1)return tent(uG1,uv,uPG[1]); if(i==2)return tent(uG2,uv,uPG[2]); if(i==3)return tent(uG3,uv,uPG[3]); return tent(uG4,uv,uPG[4]); }
// a continuous blur: lv -1 is the sharp frame, 0..4 the pyramid levels
vec3 blurAt(float lv,vec2 uv,vec3 c){ lv=clamp(lv,-1.,4.); if(lv<=-1.)return c; float f=floor(lv); int i=int(f); vec3 a=i<0?c:gs(i,uv); vec3 b=gs(i+1,uv); return mix(a,b,lv-f); }
// light leaks and film burns, in display space; q is the frame in -1..1 with the aspect kept
vec3 leakCol(float t){ t=clamp(t,0.,1.); return mix(mix(vec3(.55,.02,0.),vec3(1.,.32,.04),smoothstep(0.,.45,t)),vec3(1.,.86,.55),smoothstep(.45,1.,t)); }
vec3 leak(vec2 uv){
  int ty=int(uLeak.y+.5); float an=uLeak.z; vec2 q=(uv-.5)*2.; q.x*=uAspect; float cs=cos(an),sn=sin(an); q=vec2(cs*q.x+sn*q.y,-sn*q.x+cs*q.y);
  float E=max(uAspect,1.)+.05; float s=uFxSeed*.137; float n=fb(q*1.6+s*7.)*2.-1., n2=fb(q*3.1-s*3.);
  vec3 L=vec3(0.);
  if(ty==0){ float d=(E-q.x)+n*.22; float g=exp(-max(d,0.)*2.2)*(.75+.5*n2); L=leakCol(g*1.1)*g*1.5; }
  else if(ty==1){ vec2 cn=vec2(E,1.05); float d=length(q-cn)+n*.25; float g=exp(-d*1.25); L=mix(vec3(.9,.05,.18),vec3(1.,.55,.25),smoothstep(.25,.75,g))*g*1.6+vec3(1.,.95,.85)*smoothstep(.62,.95,g)*1.2; }
  else if(ty==2){ float d=q.x*.7+q.y*.7+n*.12-.25; float g=exp(-d*d*6.)*(.6+.6*n2); vec3 rb=.5+.5*cos(6.2832*(d*1.3+vec3(0.,.33,.67))); L=rb*g*.9; }
  else if(ty==3){ vec2 c0=vec2(.55*E,-.55); float d=length(q-c0); float g=exp(-d*d*2.8)*1.1+.35*exp(-pow((d-.55)*7.,2.))+.2*exp(-pow((length(q+c0*.6)-.12)*14.,2.)); L=vec3(1.,.78,.5)*g; }
  else if(ty==4){ float d=(E-q.x)*.85+n*.3+n2*.12; float g=1.-smoothstep(-.05,.95,d); L=leakCol(g*1.4)*g*2.2+vec3(1.)*smoothstep(.78,1.,g); }
  else { float d1=(E-q.x)+n*.2, d2=(q.x+E)+n2*.3; float g1=exp(-max(d1,0.)*2.6), g2=exp(-max(d2,0.)*3.); L=vec3(1.,.25,.06)*g1*1.4+vec3(1.,.6,.15)*g2*1.1; }
  return L*uLeak.x;
}
void main(){
  vec2 gUv=uTile.xy+vUv*uTile.zw;   // this pixel in the whole frame (an export may be rendered in tiles)
  vec4 dv=rd(uDev,vUv); vec3 c=dv.rgb;
  if(uOutSharp>0.){
    vec3 n=rd(uDev,vUv+vec2(uPxD.x,0.)).rgb+rd(uDev,vUv-vec2(uPxD.x,0.)).rgb+rd(uDev,vUv+vec2(0.,uPxD.y)).rgb+rd(uDev,vUv-vec2(0.,uPxD.y)).rgb;
    vec3 dd=c-n*.25; c=max(c+dd*uOutSharp/(1.+abs(luma(dd))*12.),0.);
  }
  // ---- blur: tilt-shift band and motion
  if(uTilt.x>0.){ vec2 q=gUv-vec2(.5,uTilt.y); q.x*=uAspect; float a=uTilt.w; float d=abs(-sin(a)*q.x+cos(a)*q.y);
    float k=smoothstep(uTilt.z*.5,uTilt.z*.5+.32,d); c=blurAt(k*uTilt.x*4.2-1.,vUv,c); }
  if(uMotion.x>0.){ vec2 dir=vec2(cos(uMotion.y),sin(uMotion.y)*uAspect)*uMotion.x*.07/uTile.zw; vec3 acc=vec3(0.); float ws=0.;
    for(int i=0;i<15;i++){ float t=float(i)/14.-.5; float w=1.-abs(t)*1.2; acc+=tent(uG0,vUv+dir*t,uPG[0])*w; ws+=w; }
    c=mix(c,acc/ws,smoothstep(0.,.15,uMotion.x)); }
  // ---- diffusion filter and glow, from the same pyramid
  if(uDiff.x>0.||uDiff.y>0.){
    vec3 b2=gs(2,vUv), b3=gs(3,vUv), bw=(b2+b3+gs(4,vUv))/3.;
    if(uDiff.x>0.){ vec3 b=mix(b2,b3,.5); float hi=smoothstep(.25,1.,luma(b)); c=mix(c,max(c,b),uDiff.x*.55)+b*hi*uDiff.x*.38; c=mix(c,c*.92+.025,uDiff.x*.35); }
    if(uDiff.y>0.){ vec3 g=bw*bw*1.6; c=1.-(1.-c)*(1.-clamp(g*uDiff.y*.9,0.,1.)); c*=1.+uDiff.y*.04; }
  }
  if(uGlow.x>0.||uGlow.y>0.){
    vec3 bl=rd(uBloom,vUv).rgb; vec3 hl=tent(uHal,vUv,uPxH);
    // halation: red-orange scatter from the film base, tight; bloom: wide, neutral
    vec3 hal=hl*vec3(1.,.28,.07)*uGlow.x*1.9;
    vec3 blo=bl*uGlow.y*1.5;
    c=c+hal*(1.-c*.6)+blo*(1.-c*.5);
  }
  if(uVig.x!=0.){
    vec2 q=(gUv-.5)*2.; float r=uVig.z;
    if(uAspect>1.) q.x*=mix(1.,uAspect,max(r,0.)); else q.y*=mix(1.,1./uAspect,max(r,0.));
    float dist=mix(length(q),max(abs(q.x),abs(q.y))*1.2,max(-r,0.))/1.4142;
    float v=smoothstep(uVig.y-uVig.w,uVig.y+uVig.w,dist);
    c*= uVig.x<0.? exp2(uVig.x*2.6*v) : 1.+uVig.x*1.4*v;
  }
  vec3 g=toSRGB(c);
  if(uLeak.x>0.){ vec3 L=clamp(leak(gUv),0.,4.); int bm=int(uLeak.w+.5);
    if(bm==0) g=1.-(1.-g)*exp(-L*1.15);
    else if(bm==1) g=g+L*.8;
    else { vec3 s=clamp(L,0.,1.); g=mix(g-(1.-2.*s)*g*(1.-g), g+(2.*s-1.)*(sqrt(g)-g), step(.5,s)); g=mix(g,g+L*.25,.5); }
    g=clamp(g,0.,1.); }
  // ---- dust, hairs and scratches: sparse, fixed to the frame, sized against the full output
  if(uDust.x>0.||uDust.z>0.){
    vec2 P=gUv*uFull; float sh=min(uFull.x,uFull.y); float cell=sh/26.; vec2 ci=floor(P/cell); float sp=0., dk=0.;
    for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){ vec2 cc=ci+vec2(i,j); float h=hash12(cc+uFxSeed*1.37);
      if(h<uDust.x*.55){ vec2 o=(cc+vec2(hash12(cc+3.7+uFxSeed),hash12(cc+9.1+uFxSeed)))*cell; float rr=cell*(.025+.11*pow(hash12(cc+5.3),3.));
        vec2 d=P-o; float sq=length(d*vec2(1.,1.+hash12(cc+1.9)*.8))/rr+(vn(d/rr*2.3+cc)-.5)*.6; float a=1.-smoothstep(.6,1.,sq);
        if(hash12(cc+7.7)<.72) sp=max(sp,a); else dk=max(dk,a);
        if(h<uDust.x*.014){ float t=hash12(cc+2.2)*6.2832; vec2 dd=vec2(cos(t),sin(t)); float L=cell*(.18+.3*hash12(cc+4.4)); float bend=sin(dot(d,dd)/L*3.)*cell*.06; float line=1.-smoothstep(.35,1.1,abs(dot(d,vec2(-dd.y,dd.x))+bend)/max(.6,sh/2400.)); line*=step(abs(dot(d,dd)),L); sp=max(sp,line*.85); }
      } }
    if(uDust.z>0.){ for(int k=0;k<5;k++){ float hx=hash12(vec2(float(k)*7.3,uFxSeed+2.)); if(hx>uDust.z*1.1)continue; float x0=hash12(vec2(float(k),uFxSeed+11.))*uFull.x+sin(gUv.y*(3.+float(k))+float(k))*sh*.004;
      float on=smoothstep(.35,.6,vn(vec2(gUv.y*6.+float(k)*3.,float(k)))); float wv=max(.5,sh/2600.); float l=(1.-smoothstep(wv*.4,wv*1.3,abs(P.x-x0)))*on; sp=max(sp,l*.7); } }
    g=mix(g,vec3(.96,.95,.92),sp*.9); g=mix(g,g*.25,dk*.85);
  }
  if(uGrain.x>0.){
    float cell=max(uGrain.y,.9/uScale);
    vec2 gp=gUv*uFull/cell+uSeed;
    float amp=uGrain.x*(1.-.42*uGrain.x)*.17*clamp(uGrain.y*uScale*1.15,.3,1.);
    float fine=gn(gp), coarse=gn(gp*.37+7.3), clump=gn(gp*.13+3.1);
    float n=mix(fine,fine*.7+coarse*.6+clump*.16,uGrain.z);
    vec3 nc=vec3(gn(gp+19.3),n,gn(gp+71.9)); nc=mix(vec3(n),nc,.09);
    float yl=dot(g,LW); float resp=mix(.35,1.,pow(clamp(4.*yl*(1.-yl),0.,1.),.6))*(1.-.5*smoothstep(.75,1.,yl));
    g+=nc*amp*resp;
  }
  g+=(hash12(gl_FragCoord.xy+uSeed)-.5)*uDither/255.;
  o=vec4(clamp(g,0.,1.),dv.a);
}