uniform sampler2D uT; uniform float uEnc;
void main(){ vec4 c=texture(uT,vUv); if(uEnc>.5) c.rgb=toSRGB(c.rgb); else if(uEnc<-.5) c.rgb=toSRGB(LD(c.rgb)); o=vec4(c.rgb,1.); }
