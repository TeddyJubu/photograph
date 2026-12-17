
uniform sampler2D uSrc; uniform mat3 uH; uniform float uCA; uniform vec4 uTile; uniform vec4 uLens; uniform float uOutAsp;
uniform int uNS; uniform vec4 uSP[48],uSS[48]; uniform float uSA;
vec2 suv(vec2 uv){vec3 p=uH*vec3(uv,1.);return p.xy/p.z;}
// heal spots: inside a spot the pixels come from a nearby patch, tone-matched, with a soft edge
vec3 src(vec2 s){ vec3 c=texture(uSrc,s).rgb;
  for(int i=0;i<48;i++){ if(i>=uNS)break; vec4 a=uSP[i]; float d=length((s-a.xy)*vec2(uSA,1.))/a.z;
    if(d<1.){ vec3 q=texture(uSrc,s+uSS[i].xy).rgb; c=uSS[i].z>.5 ? mix(c,q,smoothstep(1.,.78,d)) : mix(c,q*a.w,smoothstep(1.,.45,d)); } }   // clone copies as is, with a firm edge; heal matches tone
  return c; }
// lens: x = distortion (+ barrel correction / - pincushion), y = vignette correction, z = purple defringe, w = green defringe
vec2 lensUv(vec2 t){ if(uLens.x==0.) return t; vec2 g=uTile.xy+t*uTile.zw; vec2 d=(g-.5)*vec2(uOutAsp,1.); float r2=dot(d,d)/(.25*(uOutAsp*uOutAsp+1.));
  vec2 g2=.5+d*(1.-uLens.x*.18*r2)/(1.-uLens.x*.09)/vec2(uOutAsp,1.); return (g2-uTile.xy)/uTile.zw; }
vec3 defringe(vec3 c,vec2 s){
  if(uLens.z<=0.&&uLens.w<=0.) return c; vec2 px=vec2(1.5)/vec2(textureSize(uSrc,0));
  vec3 a=texture(uSrc,s+vec2(px.x,0.)).rgb,b=texture(uSrc,s-vec2(px.x,0.)).rgb,e=texture(uSrc,s+vec2(0.,px.y)).rgb,f=texture(uSrc,s-vec2(0.,px.y)).rgb;
  float edge=clamp((abs(luma(a)-luma(b))+abs(luma(e)-luma(f)))*4.,0.,1.); float y=luma(c);
  float pu=clamp((c.b+c.r)*.5-c.g,0.,1.)*step(c.g,min(c.r,c.b)+.02)*smoothstep(.02,.12,(c.b-c.g));   // purple / magenta fringe
  float gr=clamp(c.g-max(c.r,c.b),0.,1.)*smoothstep(.02,.1,c.g-c.r);                                 // green fringe
  float k=edge*clamp(pu*6.*uLens.z+gr*6.*uLens.w,0.,1.);
  return mix(c,vec3(y),k); }
void main(){
  vec2 t=lensUv(vUv); vec2 s=suv(t); vec3 c;
  if(uCA!=0.){vec2 d=(uTile.xy+t*uTile.zw)-.5;vec2 off=d*dot(d,d)*uCA/uTile.zw;
    c=vec3(src(suv(t+off)).r,src(s).g,src(suv(t-off)).b);
  } else c=src(s);
  c=defringe(c,s);
  if(uLens.y!=0.){ vec2 d=(s-.5)*2.; float r2=dot(d,d)*.5; c*=1.+uLens.y*(r2*.9+r2*r2*.6); }
  float inside=step(0.,s.x)*step(s.x,1.)*step(0.,s.y)*step(s.y,1.);
  o=vec4(ST(c*inside),inside);
}