
uniform sampler2D uT; uniform vec2 uPx;
void main(){
  vec3 s=rd(uT,vUv).rgb*4.;
  s+=rd(uT,vUv+uPx).rgb+rd(uT,vUv-uPx).rgb+rd(uT,vUv+vec2(uPx.x,-uPx.y)).rgb+rd(uT,vUv+vec2(-uPx.x,uPx.y)).rgb;
  o=vec4(ST(s/8.),1.);
}