
uniform sampler2D uAfter,uBefore,uAfter2; uniform float uSplit; uniform float uClip; uniform float uOverlay; uniform float uDim; uniform float uProof;
uniform float uMixB; uniform vec4 uWipe; uniform float uAsp; uniform vec2 uDevIn; uniform float uShim; uniform vec3 uOvCol; uniform float uOvMode; uniform float uOvT;
void main(){
  vec2 uv=vUv; float dt=uDevIn.x;
  if(dt<1.){ float k=1.-dt; uv=.5+(uv-.5)*(1.-.012*k*k); }   // a slight settle of scale as the light comes up
  vec4 a=texture(uAfter,uv); vec3 c=a.rgb;
  if(uMixB>0.) c=mix(c,texture(uAfter2,uv).rgb,uMixB);
  bool isB=uv.x<uSplit;
  float wb=0., rim=0.; vec2 wn=vec2(0.);
  if(uWipe.z>0.){ vec2 d=(uv-uWipe.xy)*vec2(uAsp,1.); float r=length(d), an=atan(d.y,d.x);
    float e=uWipe.z*(1.+.055*sin(an*5.+uWipe.w*2.6)+.035*sin(an*9.-uWipe.w*3.9)+.02*sin(an*14.+uWipe.w*5.3));
    wb=1.-smoothstep(e-.003,e+.003,r); rim=exp(-pow((r-e)/.02,2.)); wn=r>0.?d/r:vec2(0.); }
  if(isB){ c=toSRGB(rd(uBefore,uv).rgb); }
  else {
    if(wb>0.||rim>.01){ vec3 bc=toSRGB(rd(uBefore,uv-wn*rim*.012/vec2(uAsp,1.)).rgb); c=mix(c,bc,wb); c*=1.-rim*.07; }   // a faint darkening at the edge of the pool, not a bright line across a face
    if(uOverlay>0.){ if(uOvMode<.5) c=mix(c,uOvCol,a.a*.6*uOverlay);
      else if(uOvMode<1.5) c=mix(c,vec3(a.a),uOverlay);
      else { float ed=clamp(length(vec2(dFdx(a.a),dFdy(a.a)))*9.,0.,1.); float d=step(.5,fract((gl_FragCoord.x+gl_FragCoord.y)/12.+uOvT)); c=mix(c,c*.55,(1.-a.a)*.4*uOverlay); c=mix(c,vec3(d),ed*uOverlay); } }
    else if(uOverlay<0.){ float ed=clamp(length(vec2(dFdx(a.a),dFdy(a.a)))*5.,0.,1.); float k=-uOverlay; c=mix(c,vec3(1.),clamp(ed*1.4+a.a*.07,0.,1.)*k); c+=ed*k*.25; }
    if(uClip>0.){
      int cm=int(uClip+.5);
      if((cm==1||cm==3)&&max(c.r,max(c.g,c.b))>=.996) c=vec3(.95,.13,.1);
      else if(cm>=2&&min(c.r,min(c.g,c.b))<=.004&&luma(c)<=.03) c=vec3(.12,.32,.98);
    }
    if(uProof>0.){   // soft proof, matte paper: paper white, lifted black, and a hatch over colours a print cannot hold
      float mx=max(c.r,max(c.g,c.b)), mn=min(c.r,min(c.g,c.b)); bool oog=mx>.4&&(mx-mn)/mx>.84;
      c=mix(vec3(.085,.08,.078),vec3(.965,.955,.925),c);
      if(oog&&mod(gl_FragCoord.x+gl_FragCoord.y,6.)<3.) c=vec3(.5);
    }
  }
  if(uShim>-1.){ float s=uv.x*.8+uv.y*.45-uShim; float k=exp(-s*s/.024); c+=k*.2*(1.-c)*vec3(1.,.9,.74); }
  if(dt<1.){ float Y=dot(c,vec3(.2126,.7152,.0722)); float e=smoothstep(0.,1.,dt*1.5-(1.-Y)*.5);   // light comes up: highlights first, the shadows last
    c*=e*(1.+.18*(1.-e)*Y); }
  o=vec4(c*uDim,1.);
}