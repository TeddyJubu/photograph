
uniform sampler2D uT; uniform vec2 uDir; uniform float uSig; uniform float uFirst;
void main(){
  float acc=0., ws=0.; int R=int(min(ceil(uSig*2.6),18.)); float k=-.5/(uSig*uSig);
  for(int i=-18;i<=18;i++){ if(i<-R||i>R) continue; float fi=float(i); float w=exp(fi*fi*k); vec4 v=rd(uT,vUv+uDir*fi); acc+=(uFirst>.5?luma(v.rgb):v.r)*w; ws+=w; }
  float y=acc/ws; o=vec4(ST(vec3(y)),1.);
}