# Bakes the marbling on the tyres: rubber picked up off the track and smeared onto the tread. Half the way round the
# tyre (u) by 0.56 m across (v), 1.09 mm a texel, repeating. Run from the repository's root; writes
# assets/tyre_marbling2.webp, read by js/r3-tyre.js loadMarb.
#   R height
#   G where across the tyre the middle of this slab lies from here: 0.5 + (mm / 80), so the whole of a slab can be
#     there or not
#   B half the pick-up at which it is there (1 never)
#   A 0 the few deep gaps, 0.5 rubber, 1 a pale stone chip
import numpy as np, sys
from PIL import Image
OUT=sys.argv[1] if len(sys.argv)>1 else 'assets/tyre_marbling2.webp'
rng=np.random.default_rng(11); SS=2; W,H=1024*SS,512*SS; MM=1.09/SS
def noise(gx,gy,seed):
    g=np.random.default_rng(seed).random((gy,gx)); x=np.arange(W)/W*gx; y=np.arange(H)/H*gy
    i=np.floor(x).astype(int); j=np.floor(y).astype(int); s=x-i; t=y-j; s=s*s*(3-2*s); t=(t*t*(3-2*t))[:,None]
    a=g[j%gy][:,i%gx]; b=g[j%gy][:,(i+1)%gx]; c=g[(j+1)%gy][:,i%gx]; d=g[(j+1)%gy][:,(i+1)%gx]
    return (a*(1-s)+b*s)*(1-t)+(c*(1-s)+d*s)*t-.5
wx=noise(70,35,1)+noise(200,100,2)*.5; wy=noise(70,35,3)+noise(200,100,4)*.5     # outlines pushed about
tx=noise(420,210,7)+noise(700,350,8)*.6; ty=noise(420,210,9)+noise(700,350,10)*.6 # and torn finely on the lip's side
lump=noise(110,55,5)*.6+noise(300,150,6)*.4; fine=noise(620,310,12)
h=np.zeros((H,W),np.float32); off=np.zeros((H,W),np.float32); lev=np.full((H,W),2.,np.float32)
items=[]
for c in range(6800):
    q=rng.random()
    if q<.42: kind=0; R=1.2+2.6*rng.random()**1.5; st=1.1+.7*rng.random(); top=.16+.2*rng.random(); lip=.03; bend=0; ramp=.8
    elif q<.66: kind=1; R=1.6+1.8*rng.random(); st=2.2+2.2*rng.random(); top=.24+.22*rng.random(); lip=.1; bend=rng.normal(0,.05); ramp=1
    else: kind=2; R=3.5+15*rng.random()**2.7; st=1.15+1.0*rng.random(); top=.22+.26*rng.random(); lip=.05+.3*rng.random()**1.5; bend=rng.normal(0,.012); ramp=2.5+.5*R
    items.append((.05+.9*rng.random()**(.6 if kind==2 else .8),R,st,top,lip,bend,ramp,kind))
items.sort(key=lambda q:-q[0])
ss=lambda a,b,x:(lambda t:t*t*(3-2*t))(np.clip((x-a)/(b-a),0,1))
for lv,R,st,top,lip,bend,ramp,kind in items:
    r=R/MM; cx,cy=rng.integers(W),rng.integers(H); an=rng.normal(np.pi/2,.45 if kind==2 else .9); m=int(np.ceil(r*st*1.6))+6
    o=np.arange(-m,m+1); X=(cx+o)%W; Y=(cy+o)%H; ix=np.ix_(Y,X); x0,y0=np.meshgrid(o,o)
    pw=min(5.5/MM,r*.8); tw=min(3.2/MM,r*.5); c,s=np.cos(an),np.sin(an); sg=1 if rng.random()<.8 else -1  # (most lips face the same way: the way the tyre rolls)
    x=x0+wx[ix]*pw; y=y0+wy[ix]*pw; v=(y*c-x*s)*sg; torn=ss(-.1,.5,v/r)
    x=x+tx[ix]*tw*torn; y=y+ty[ix]*tw*torn; u=(x*c+y*s)/st; v=(y*c-x*s)*sg; v=v+bend*MM*u*u; f=rng.random(3)*6.28; a=np.arctan2(v,u)
    d=np.hypot(u,v)/(r*(1+.16*np.sin(2*a+f[0])+.12*np.sin(3*a+f[1])+.06*np.sin(5*a+f[2]))); e=(1-d)*R; ins=e>0
    if not ins.any(): continue
    lf=ss(-.3,.6,v/r)                                                   # 0 the smooth side, 1 the torn one
    wd=ramp*(1-lf)+min(1.1,.5*R)*lf; wall=np.clip(e/wd,0,1); wall=np.sin(wall*np.pi/2)
    base=np.median(h[ix][ins])*.42; hh=h[ix]
    z=wall*(top*(.7+.3*np.sqrt(np.clip(1-d,0,1)))*(1+.5*lump[ix])+lip*lf*np.exp(-((e-1.8)/1.9)**2))+base*np.clip(e/2.5,0,1)
    k=.16; g=np.clip(k-np.abs(hh*.9-z),0,k)/k; n=np.maximum(hh*.9,z)+g*g*g*k/6   # (runs into what is already there)
    new=np.where(ins,n,hh); own=ins&(z>hh*.55)
    h[ix]=new; t=off[ix]; t[own]=(-(y0*MM))[own]; off[ix]=t; l=lev[ix]; l[own]=np.round(lv*100)/100; lev[ix]=l
def blur(a,r):
    A=np.fft.rfft2(a); fy=np.fft.fftfreq(H)[:,None]; fx=np.fft.rfftfreq(W); return np.fft.irfft2(A*np.exp(-2*(np.pi*r)**2*(fx**2+fy**2)),(H,W))
h+=fine*.035*(h>.02)
gap=np.clip((blur(h,4.5/MM)-h-.09)*4,0,1)*ss(-.12,.2,noise(60,30,21)+.5*noise(190,95,22))
dn=lambda a:a.reshape(H//SS,SS,W//SS,SS).mean((1,3))
h=blur(h,.45/MM); sub=lambda a:a[::SS,::SS]
h,gap=dn(h),dn(gap); off=sub(off); lev=np.minimum(sub(lev),2); mx=np.percentile(h,99.9); print('height top %.3f, median %.3f'%(mx,np.median(h)))
al=.5*(1-gap)
for _ in range(420):
    y,x=rng.integers(H//SS),rng.integers(W//SS); al[y,x]=1
    if rng.random()>.6: al[y,(x+1)%(W//SS)]=1
im=np.stack([np.clip(h/mx,0,1),np.clip(.5+off/80,0,1),np.clip(lev/2,0,1),al],-1)
Image.fromarray((im*255+.5).astype('uint8'),'RGBA').save(OUT,lossless=True,quality=100,exact=True)
if len(sys.argv)>2: np.save(sys.argv[2],im.astype('float32'))
