# BCS CLUSTER's icon: BCS TUBE's tile in blue; a rev arc with the BCS stripes as its needle marks, drawn here
import numpy as np, cairocffi as c
from PIL import Image, ImageFilter
import math, os
S=4;N=140*S
def surf(f):
    s=c.ImageSurface(c.FORMAT_ARGB32,N,N);x=c.Context(s);x.scale(S,S);f(x);a=np.frombuffer(bytes(s.get_data()),np.uint8).reshape(N,N,4)[:,:,[2,1,0,3]].astype(float)
    al=a[:,:,3:]/255;a[:,:,:3]=np.where(al>0,a[:,:,:3]/np.maximum(al,1e-6),0);return Image.fromarray(a.clip(0,255).astype(np.uint8),'RGBA')
def rr(x,a,b,w,h,r):
    x.new_sub_path();x.arc(a+w-r,b+r,r,-math.pi/2,0);x.arc(a+w-r,b+h-r,r,0,math.pi/2);x.arc(a+r,b+h-r,r,math.pi/2,math.pi);x.arc(a+r,b+r,r,math.pi,1.5*math.pi);x.close_path()
def tile(x):
    rr(x,3,4,133,131,34);g=c.LinearGradient(0,4,0,135);g.add_color_stop_rgb(0,.03,.22,.36);g.add_color_stop_rgb(.45,.015,.085,.15);g.add_color_stop_rgb(1,.005,.03,.06);x.set_source(g);x.fill_preserve()
    x.set_source_rgba(.42,.78,1,.95);x.set_line_width(2);x.stroke()
def art(x):
    x.set_line_width(9);x.set_line_cap(c.LINE_CAP_BUTT);x.set_source_rgb(1,1,1);x.arc(69.5,76,42,math.radians(150),math.radians(318));x.stroke()
    x.set_source_rgb(.835,.27,.153);x.arc(69.5,76,42,math.radians(324),math.radians(390));x.stroke()
    for i,k in enumerate([(.31,.71,.92),(.075,.42,.68),(.835,.27,.153)]):
        a=47+i*16;x.move_to(a+10,60);x.line_to(a+20,60);x.line_to(a+10,94);x.line_to(a,94);x.close_path();x.set_source_rgb(*k);x.fill()
t=surf(tile);g=surf(art)
o=Image.new('RGBA',(N,N));gl=Image.new('RGBA',(N,N),(70,170,240,0));gl.putalpha(t.getchannel('A').filter(ImageFilter.GaussianBlur(3*S)).point(lambda v:int(v*.5)))
h=Image.new('RGBA',(N,N),(120,200,255,0));h.putalpha(g.getchannel('A').filter(ImageFilter.GaussianBlur(4*S)).point(lambda v:int(v*.55)))
for l in (gl,t,h,g):o.alpha_composite(l)
o.resize((140,140),Image.LANCZOS).save(os.path.join(os.path.dirname(os.path.abspath(__file__)),'..','apps','bcs_cluster_theme','icon.png'))
