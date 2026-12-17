
uniform sampler2D uRaw; uniform sampler2D uCurve; uniform vec2 uCR; uniform vec2 uRPx; uniform float uTaps; uniform int uOri;
vec2 ori(vec2 u){ float x=u.x,y=u.y;   // EXIF orientation: where the displayed pixel sits in the sensor's frame
  if(uOri==2) return vec2(1.-x,y); if(uOri==3) return vec2(1.-x,1.-y); if(uOri==4) return vec2(x,1.-y);
  if(uOri==5) return vec2(y,x); if(uOri==6) return vec2(y,1.-x); if(uOri==7) return vec2(1.-y,1.-x); if(uOri==8) return vec2(1.-y,x); return u; }
vec3 rawAt(vec2 uv){ if(uTaps<.5) return texture(uRaw,uv).rgb;
  return .25*(texture(uRaw,uv+uRPx*vec2(-.5,-.5)).rgb+texture(uRaw,uv+uRPx*vec2(.5,-.5)).rgb+texture(uRaw,uv+uRPx*vec2(-.5,.5)).rgb+texture(uRaw,uv+uRPx*vec2(.5,.5)).rgb); }
float bc(float v){ float t=clamp((log2(max(v,1e-7))-uCR.x)/(uCR.y-uCR.x),0.,1.); return exp2(texture(uCurve,vec2(t*255./256.+.5/256.,.5)).r); }
void main(){ vec3 c=max(rawAt(ori(vUv)),0.); o=vec4(ST(vec3(bc(c.r),bc(c.g),bc(c.b))),1.); }