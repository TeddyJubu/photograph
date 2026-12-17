
uniform sampler2D uT; uniform vec2 uPx; uniform vec2 uNR;
void main(){
  vec4 c0=rd(uT,vUv); vec3 c=c0.rgb; float y0=sqrt(luma(c)+1e-5);
  float sig=0.012+uNR.x*0.10; float is2=1./(2.*sig*sig);
  vec3 acc=vec3(0.); float wsum=0.; vec3 cacc=vec3(0.); float cw=0.;
  for(int j=-3;j<=3;j++)for(int i=-3;i<=3;i++){
    vec2 d=vec2(float(i),float(j));
    vec3 s=rd(uT,vUv+d*uPx*1.25).rgb; float ys=sqrt(luma(s)+1e-5);
    float dy=ys-y0; float sp=exp(-dot(d,d)*0.09);
    float w=sp*exp(-dy*dy*is2);
    acc+=s*w; wsum+=w;
    float w2=sp*exp(-dy*dy*is2*0.12); cacc+=s*w2; cw+=w2;
  }
  vec3 dn=acc/wsum; vec3 cs=cacc/cw;
  // luma from the tight bilateral, chroma from the loose one
  float yd=luma(dn); float yc=luma(cs);
  vec3 chroma=mix(c-luma(c), cs-yc, uNR.y);
  vec3 r=mix(luma(c),yd,uNR.x)+chroma;
  // keep a little fine structure so it does not go plastic
  o=vec4(ST(max(r,0.)),c0.a);
}