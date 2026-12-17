
uniform sampler2D uT; uniform vec2 uPx;
void main(){
  vec3 s=rd(uT,vUv+uPx*.5).rgb+rd(uT,vUv-uPx*.5).rgb+rd(uT,vUv+vec2(uPx.x,-uPx.y)*.5).rgb+rd(uT,vUv+vec2(-uPx.x,uPx.y)*.5).rgb;
  s*=.25; float l=max(s.r,max(s.g,s.b));
  float k=smoothstep(0.55,1.0,l);
  o=vec4(ST(s*k*k),1.);
}