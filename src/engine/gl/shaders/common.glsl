
const vec3 LW=vec3(0.2126,0.7152,0.0722);
float luma(vec3 c){return dot(c,LW);}
#ifdef ENC8
vec3 LD(vec3 c){return c*c;}
vec3 ST(vec3 c){return sqrt(clamp(c,0.,1.));}
#else
vec3 LD(vec3 c){return c;}
vec3 ST(vec3 c){return max(c,0.);}
#endif
vec4 rd(sampler2D t,vec2 uv){vec4 v=texture(t,uv);v.rgb=LD(v.rgb);return v;}
vec3 toSRGB(vec3 c){c=clamp(c,0.,1.);return mix(c*12.92,1.055*pow(c,vec3(1./2.4))-0.055,step(0.0031308,c));}
vec3 toLin(vec3 c){c=max(c,0.);return mix(c/12.92,pow((c+0.055)/1.055,vec3(2.4)),step(0.04045,c));}
vec3 tent(sampler2D t,vec2 uv,vec2 px){
  vec3 s=rd(t,uv).rgb*4.;
  s+=(rd(t,uv+vec2(px.x,0.)).rgb+rd(t,uv-vec2(px.x,0.)).rgb+rd(t,uv+vec2(0.,px.y)).rgb+rd(t,uv-vec2(0.,px.y)).rgb)*2.;
  s+=rd(t,uv+px).rgb+rd(t,uv-px).rgb+rd(t,uv+vec2(px.x,-px.y)).rgb+rd(t,uv+vec2(-px.x,px.y)).rgb;
  return s/16.;
}
float hash12(vec2 p){vec3 p3=fract(vec3(p.xyx)*.1031);p3+=dot(p3,p3.yzx+33.33);return fract((p3.x+p3.y)*p3.z);}
