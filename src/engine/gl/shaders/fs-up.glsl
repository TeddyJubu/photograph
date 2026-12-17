
uniform sampler2D uT; uniform sampler2D uAdd; uniform vec2 uPx; uniform float uMix;
void main(){ vec3 a=tent(uT,vUv,uPx); vec3 b=rd(uAdd,vUv).rgb; o=vec4(ST(mix(b,a,uMix)),1.); }