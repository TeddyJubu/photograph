#version 300 es
layout(location=0) in vec2 aPos; out vec2 vUv;
void main(){vec2 q=aPos*.5+.5;vUv=vec2(q.x,1.-q.y);gl_Position=vec4(aPos,0.,1.);}