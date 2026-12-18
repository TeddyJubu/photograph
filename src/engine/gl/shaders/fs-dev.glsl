
uniform sampler2D uBase,uBf,uBm,uBc,uLut,uSharpB,uTrans; uniform sampler2DArray uMaskTex; uniform vec2 uSharpD; uniform float uHasT;
uniform vec2 uPxF,uPxM,uPxC;
uniform mat3 uH; uniform float uSrcAspect; uniform float uHi;
uniform vec4 uLight; uniform vec3 uWB; uniform vec4 uDetail; uniform float uSharpMask; uniform vec3 uAir;
uniform vec2 uSatVib; uniform vec3 uHsl[8];
uniform vec3 uGrS,uGrM,uGrH; uniform vec2 uGrBB;
uniform mat3 uLookM; uniform float uLookAmt; uniform vec4 uLookMono; uniform float uLookSat; uniform vec3 uLookTS,uLookTH,uLookTM;
uniform int uNM; uniform int uSel; uniform vec4 uMA[10],uMB[10],uMC[10],uM1[10],uM2[10],uM3[10],uM4[10];
const float W2=25.0; const float PIV=0.21716;
vec3 film(vec3 s){return s*(1.+s/W2)/(1.+s);}
vec3 invFilm(vec3 d){vec3 b=1.-d;return .5*W2*(-b+sqrt(b*b+4.*d/W2));}
vec3 oklab(vec3 c){
  float l=0.4122214708*c.r+0.5363325363*c.g+0.0514459929*c.b;
  float m=0.2119034982*c.r+0.6806995451*c.g+0.1073969566*c.b;
  float s=0.0883024619*c.r+0.2817188376*c.g+0.6299787005*c.b;
  l=pow(max(l,0.),1./3.);m=pow(max(m,0.),1./3.);s=pow(max(s,0.),1./3.);
  return vec3(0.2104542553*l+0.7936177850*m-0.0040720468*s,1.9779984951*l-2.4285922050*m+0.4505937099*s,0.0259040371*l+0.7827717662*m-0.8086757660*s);
}
vec3 unoklab(vec3 c){
  float l=c.x+0.3963377774*c.y+0.2158037573*c.z;
  float m=c.x-0.1055613458*c.y-0.0638541728*c.z;
  float s=c.x-0.0894841775*c.y-1.2914855480*c.z;
  l=l*l*l;m=m*m*m;s=s*s*s;
  return vec3(4.0767416621*l-3.3077115913*m+0.2309699292*s,-1.2684380046*l+2.6097574011*m-0.3413193965*s,-0.0041960863*l-0.7034186147*m+1.7076147010*s);
}
vec3 wbGain(float t,float ti){vec3 g=vec3(exp2(.5*t),exp2(-.5*ti),exp2(-.7*t));return g/dot(g,LW);}
vec2 suv(vec2 uv){vec3 p=uH*vec3(uv,1.);return p.xy/p.z;}
float maskW(int i,vec2 s,vec3 lab,float lg){
  vec4 a=uMA[i],b=uMB[i],c=uMC[i]; int ty=int(a.x+.5); float w=0.; vec2 asp=vec2(uSrcAspect,1.); vec2 p=s*asp;
  if(ty==1){ w=texture(uMaskTex,vec3(s,a.y)).r; w*=step(0.,s.x)*step(s.x,1.)*step(0.,s.y)*step(s.y,1.); }
  else if(ty==2){ vec2 p0=b.xy*asp,p1=b.zw*asp; vec2 d=p1-p0; float t=dot(p-p0,d)/max(dot(d,d),1e-7); w=1.-smoothstep(0.,1.,t); }
  else if(ty==3){ vec2 q=p-b.xy*asp; float cs=cos(c.x),sn=sin(c.x); q=vec2(cs*q.x+sn*q.y,-sn*q.x+cs*q.y)/max(b.zw,vec2(1e-4)); w=1.-smoothstep(1.-clamp(c.y,0.01,1.),1.,length(q)); }
  else if(ty==4){ w=smoothstep(b.x-b.z-1e-4,b.x,lg)*(1.-smoothstep(b.y,b.y+b.z+1e-4,lg)); }
  else if(ty==5){ float d=length((lab-b.xyz)*vec3(.6,1.,1.)); w=1.-smoothstep(c.x*.55,c.x,d); }
  else if(ty==6){ w=1.; }
  if(a.z>.5) w=1.-w;
  return w*a.w;
}
const float HC[8]=float[8](28.,58.,100.,142.,196.,256.,304.,340.);
void main(){
  vec4 base=rd(uBase,vUv); vec3 c=base.rgb;
  if(base.a<.5){o=vec4(0.);return;}
  vec3 bf=tent(uBf,vUv,uPxF),bm=tent(uBm,vUv,uPxM),bc=tent(uBc,vUv,uPxC);
  vec2 s=suv(vUv);
  // ---- local masks: every mask adds its own deltas to the per-pixel parameters
  vec4 l1=uLight; vec4 l2=vec4(0.); vec4 l3=vec4(0.); vec4 l4=vec4(0.); float selW=0.;
  if(uNM>0){
    vec3 labm=oklab(bf); float lg=pow(max(luma(bf),0.),1./2.2);
    // masks come in groups: a mask, then components that add to it (1), subtract from it (2) or intersect it (3);
    // the group's combined weight carries the first mask's adjustments
    float gw=0.; int head=-1; bool hasSel=false;
    for(int i=0;i<10;i++){ if(i>=uNM)break; float w=maskW(i,s,labm,lg); int op=int(uMC[i].w+.5);
      if(op==0||head<0){ if(head>=0){ if(uMA[head].x<0.5) gw=0.; else if(uMC[head].z>0.5) gw=1.-gw; l1+=gw*uM1[head]; l2+=gw*uM2[head]; l3+=gw*uM3[head]; l4+=gw*uM4[head]; if(hasSel)selW=gw; } head=i; gw=w; hasSel=false; }
      else if(uMA[i].x>=0.5){ if(op==1) gw=max(gw,w); else if(op==2) gw*=1.-w; else gw*=w; }
      if(i==uSel)hasSel=true; }
    if(head>=0){ if(uMA[head].x<0.5) gw=0.; else if(uMC[head].z>0.5) gw=1.-gw; l1+=gw*uM1[head]; l2+=gw*uM2[head]; l3+=gw*uM3[head]; l4+=gw*uM4[head]; if(hasSel)selW=gw; }
  }
  if(l4.w>0.){ float ed=abs(log2(luma(c)+.0025)-log2(luma(bf)+.0025)); c=mix(c,bf,clamp(l4.w,0.,1.)*.8*(1.-smoothstep(.04,.22,ed))); }   // local noise reduction
  float lb=clamp(l3.z,0.,1.);                         // lens blur painted in by a mask: fall back through the blur pyramid
  if(lb>0.){ vec3 bl=lb<.5?mix(bf,bm,lb*2.):mix(bm,bc,(lb-.5)*.7); c=mix(c,bl,smoothstep(0.,.12,lb)); }
  float clarity=uDetail.y+l2.w, dehaze=uDetail.z+l3.x, sharp=max(uDetail.w+l3.y,-1.), tex=uDetail.x+l3.w;
  // ---- detail, in log luminance, split into three bands
  const float E=0.0025;
  float Y=luma(c), lY=log2(Y+E), lf=log2(luma(bf)+E), lm=log2(luma(bm)+E), lc=log2(luma(bc)+E);
  float dF=lY-lf, dM=lf-lm, dC=lm-lc;
  float sm=1.;
  if(uSharpMask>0.){ float edge=abs(dM)*1.6+abs(dF); sm=smoothstep(uSharpMask*.35,uSharpMask*1.2,edge); }
  float gmid=sqrt(clamp(Y,0.,1.)); float midw=mix(.45,1.,4.*gmid*(1.-gmid));
  float dS=dF; if(uSharpD.y>.5){ float yb=rd(uSharpB,vUv).r; dS=lY-log2(yb+E); }
  // Detail: low values sharpen only real edges and hold halos down; high values bring out fine texture too
  float gate=mix(smoothstep(.03,.12,abs(dS)),1.,uSharpD.x);
  float add=sharp*dS*sm*gate/(1.+abs(dS)*mix(4.,.9,uSharpD.x)) + tex*(dM*.9+dF*.4)/(1.+abs(dM)*3.);
  add+=clarity*(dC*.95+dM*.55)*midw/(1.+dC*dC*5.);
  c*=exp2(add*(1.-lb));
  // ---- dehaze: dark-channel transmission estimate against the airlight
  if(dehaze!=0.){
    vec3 A=uAir;
    float t;
    if(uHasT>.5) t=texture(uTrans,s).r;                // edge-aware transmission, guided-filtered on the CPU
    else { float dkB=min(min(bc.r/A.r,bc.g/A.g),bc.b/A.b), dkP=min(min(c.r/A.r,c.g/A.g),c.b/A.b); t=1.-.92*clamp(min(dkB,mix(dkB,dkP,.6)),0.,1.); }
    if(dehaze>0.){ float te=mix(1.,max(t,.35),dehaze*.85); vec3 hz=A*(1.-te);
      float toe=smoothstep(0.,1.6,luma(c)/max(luma(hz),1e-4));   // dark ground under a hazy sky is not pushed to black
      c=max((c-hz*toe)/mix(1.,te,toe),0.); }
    else { c=mix(c,A*.92,-dehaze*.55*(1.-.5*t)); }
  }
  // ---- scene-referred: undo the display curve, grade in linear light
  vec3 wb=uWB*wbGain(l2.x,l2.y);
  vec3 sc=invFilm(clamp(c,0.,uHi))*wb*exp2(l1.x);
  float Lp=log2(luma(sc)+1e-3)-log2(PIV);
  float Lbc=log2(luma(invFilm(clamp(bc,0.,uHi))*wb)*exp2(l1.x)+1e-3)-log2(PIV);
  float Lbm=log2(luma(invFilm(clamp(bm,0.,uHi))*wb)*exp2(l1.x)+1e-3)-log2(PIV);
  // edge-aware base: a blur level only counts where it is close to the pixel itself, so a bright sky
  // never bleeds into the dark ridge beside it (no halo), and flat areas get the smooth local base
  float dm=Lbm-Lp, wmb=exp(-dm*dm/1.3); float Lb=mix(Lp,Lbm,wmb*.85);
  float dc=Lbc-Lb, wcb=exp(-dc*dc/1.3); Lb=mix(Lb,Lbc,wcb*.8);
  const float LWH=4.52;
  float wS=(1.-smoothstep(-5.,.6,Lb))*smoothstep(-12.,-7.5,Lb);
  float wH=smoothstep(-.4,3.6,Lb);
  float st=l1.w*2.4*wS + l1.z*wH*(.72+.28*clamp((LWH-Lb)/2.5,0.,1.)) + min(l1.z,0.)*.9*max(Lb-LWH,0.);
  sc*=exp2(st);
  sc=PIV*pow(max(sc,0.)/PIV,vec3(exp2(l1.y*.72)));
  vec3 s0=max(sc,0.);
  sc=mix(sc,max(uLookM*sc,0.),uLookAmt);
  // ---- filmic shoulder back to display, then the display-space curves
  vec3 g=toSRGB(clamp(film(sc),0.,1.));
  const float LN=1024.;
  vec3 gi=g*(LN-1.)/LN+.5/LN;
  g=vec3(texture(uLut,vec2(gi.r,.25)).r,texture(uLut,vec2(gi.g,.25)).g,texture(uLut,vec2(gi.b,.25)).b);
  gi=clamp(g,0.,1.)*(LN-1.)/LN+.5/LN;
  vec3 gl=vec3(texture(uLut,vec2(gi.r,.75)).r,texture(uLut,vec2(gi.g,.75)).g,texture(uLut,vec2(gi.b,.75)).b);
  g=mix(g,gl,uLookAmt);
  if(l4.x!=0.||l4.y!=0.) g=clamp(g+.25*l4.x*g*g+.25*l4.y*(1.-g)*(1.-g),0.,1.);   // local whites and blacks
  vec3 d=toLin(clamp(g,0.,1.));
  if(uLookMono.w>0.){ float ym=dot(d,uLookMono.rgb); d=mix(d,vec3(ym),uLookMono.w*smoothstep(0.,.06,uLookAmt)); }   // a mono look is mono at any strength; the strength blends its tone only
  // ---- colour, in OKLab
  vec3 lab=oklab(d); float C=length(lab.yz); float h=atan(lab.z,lab.y);
  float hd=degrees(h); if(hd<0.)hd+=360.;
  float hs=0.,ss=0.,ls=0.;
  for(int i=0;i<8;i++){
    float dd=mod(hd-HC[i]+540.,360.)-180.;
    float span=dd>=0.? mod(HC[(i+1)%8]-HC[i]+360.,360.) : mod(HC[i]-HC[(i+7)%8]+360.,360.);
    float w=clamp(1.-abs(dd)/span,0.,1.); w=w*w*(3.-2.*w);
    hs+=w*uHsl[i].x; ss+=w*uHsl[i].y; ls+=w*uHsl[i].z;
  }
  float cg=smoothstep(0.012,0.07,C);
  h+=radians(hs*36.+l4.z*30.)*cg;
  float skin=1.-.55*exp(-pow((hd-55.)/26.,2.));
  float satm=max(0.,1.+uSatVib.x+l2.z)*(1.+uSatVib.y*(1.-smoothstep(0.,.24,C))*skin*(uSatVib.y<0.?1.:1.))*(1.+uLookSat*uLookAmt)*max(0.,1.+ss*cg);
  C*=max(satm,0.);
  if(C>.14){ float x=C-.14; C=.14+x/(1.+x/.10); }              // saturation rolls off instead of clipping a channel
  float cl=smoothstep(.015,.11,length(lab.yz));
  float lr=1.+ls*.26*cl, L=lab.x*lr;
  if(lr<1.) C*=mix(1.,lr,.9);                                  // darkening a band takes its chroma down with it, so the colour stays inside the gamut instead of clipping a channel
  vec2 ab=C*vec2(cos(h),sin(h));
  // three-way grade
  float bw=.18+.5*uGrBB.x, bal=uGrBB.y*.3;
  float zs=1.-smoothstep(.5-bw-bal*1.,.5+bw*.2-bal,L), zh=smoothstep(.5-bw*.2-bal,.5+bw-bal,L), zm=clamp(1.-zs-zh,0.,1.);
  ab+=uGrS.xy*zs+uGrM.xy*zm+uGrH.xy*zh;
  L+=(uGrS.z*zs+uGrM.z*zm+uGrH.z*zh)*.12*smoothstep(0.,.08,L);
  ab+=(uLookTS.xy*(1.-L)*(1.-L)+uLookTH.xy*L*L)*uLookAmt*smoothstep(0.,.1,L);
  ab+=uLookTM.xy*4.*L*(1.-L)*(1.-smoothstep(.84,.97,L))*(1.-.6*smoothstep(.07,.16,length(ab)))*uLookAmt*smoothstep(0.,.1,L);   // the family's own colour, in the midtones: near-whites and saturated colours keep theirs
  // skin keeps its own hue under every look: the look may change its tone and depth, not turn it orange or green
  if(uLookAmt>0.){ vec3 l0=oklab(toLin(toSRGB(clamp(film(s0),0.,1.)))); float C0=length(l0.yz), r0=C0/max(l0.x,1e-3); float h0=degrees(atan(l0.z,l0.y)); if(h0<0.)h0+=360.;
    // skin likelihood, measured on the pre-look display colour: hue about 52 deg (sigma 12), chroma 0.035-0.17; saturated fruit and sauces are left to the look
    float sw=exp(-pow((h0-52.)/12.,2.))*smoothstep(.025,.05,C0)*(1.-smoothstep(.15,.2,C0))*smoothstep(.2,.35,l0.x)*uLookAmt*.8;
    if(sw>.002){ float ca=length(ab); vec2 dir0=l0.yz/max(C0,1e-5); float hr=radians(hs*36.)*cg; dir0=vec2(dir0.x*cos(hr)-dir0.y*sin(hr),dir0.x*sin(hr)+dir0.y*cos(hr));
      float cT=min(ca,max(r0*L*1.15,r0*L+.004)); ab=mix(ab,dir0*cT,sw); } }
  d=unoklab(vec3(L,ab));
  // soft gamut fit: pull out-of-range colours toward their own grey
  float yg=clamp(luma(d),0.,1.); float mn=min(d.r,min(d.g,d.b)), mx=max(d.r,max(d.g,d.b));
  float k=1., lo=yg*.06; if(mn<lo&&yg>1e-4){ float mt=lo*exp((mn-lo)/max(lo,1e-5)); k=min(k,(yg-mt)/(yg-mn+1e-5)); } if(mx>1.)k=min(k,(1.-yg)/(mx-yg+1e-5));   // a soft knee: saturated colours approach the gamut edge without flattening a channel to zero
  d=yg+(d-yg)*clamp(k,0.,1.);
  o=vec4(ST(clamp(d,0.,1.)),selW);
}