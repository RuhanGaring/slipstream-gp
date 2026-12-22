# Bakes the marbling texture: slabs of picked-up rubber smeared over one another. Half the way round the tyre (u) by
# 0.56 m across (v), 1.09 mm a texel, repeating. R height, G tone (cracks 0, slabs .45 to .7, stone chips 1),
# (run from the repository's root; writes assets/tyre_marbling.webp, read by js/r3-tyre.js loadMarb)
# B half the level of pick-up at which the spot is covered.
import numpy as np, sys
from PIL import Image
rng=np.random.default_rng(7); SS=2; W,H=1024*SS,512*SS; MM=1.09/SS
def noise(gx,gy,seed):
    g=np.random.default_rng(seed).random((gy,gx)); x=np.arange(W)/W*gx; y=np.arange(H)/H*gy
    i=np.floor(x).astype(int); j=np.floor(y).astype(int); s=x-i; t=y-j; s=s*s*(3-2*s); t=(t*t*(3-2*t))[:,None]
    a=g[j%gy][:,i%gx]; b=g[j%gy][:,(i+1)%gx]; c=g[(j+1)%gy][:,i%gx]; d=g[(j+1)%gy][:,(i+1)%gx]
    return (a*(1-s)+b*s)*(1-t)+(c*(1-s)+d*s)*t-.5
wx=noise(90,45,1)*1.0+noise(260,130,2)*.45; wy=noise(90,45,3)*1.0+noise(260,130,4)*.45   # outlines pushed about
lump=noise(120,60,5)*.6+noise(330,165,6)*.4
h=np.zeros((H,W),np.float32); tone=np.full((H,W),.5,np.float32); lev=np.full((H,W),2.,np.float32)
N=5200; items=[]
for c in range(N):
    k=c%5
    if k<2: R=1.6+3.2*rng.random(); st=1.2+1.3*rng.random(); top=.22+.2*rng.random(); lip=.1
    else: R=4.5+15*rng.random()**2.3; st=1+.45*rng.random(); top=.3+.22*rng.random(); lip=.08+.42*rng.random()**2
    lv=.05+.9*rng.random()**(.75 if k<2 else .62)
    items.append((lv,R,st,top,lip))
items.sort(key=lambda q:-q[0])
for lv,R,st,top,lip in items:
    r=R/MM; cx,cy=rng.integers(W),rng.integers(H); an=rng.normal(np.pi/2,.7); m=int(np.ceil(r*st*1.7))+3
    o=np.arange(-m,m+1); X=(cx+o)%W; Y=(cy+o)%H; ix=np.ix_(Y,X); x,y=np.meshgrid(o,o)
    pw=min(5.0/MM,r*.75); x=x+wx[ix]*pw; y=y+wy[ix]*pw
    c,s=np.cos(an),np.sin(an); u=(x*c+y*s)/st; v=(y*c-x*s)*st**.5; f=rng.random(3)*6.28; a=np.arctan2(v,u)
    d=np.hypot(u,v)/(r*(1+.17*np.sin(2*a+f[0])+.12*np.sin(3*a+f[1])+.07*np.sin(5*a+f[2])))
    e=(1-d)*R; ins=e>0
    if not ins.any(): continue
    la=rng.random()*6.28; side=(u*np.cos(la)+v*np.sin(la))/r
    wall=np.clip(e/min(2.8,.5*R+.6),0,1); wall=np.sqrt(np.clip(wall*(2-wall),0,1)); dome=.6+.4*np.sqrt(np.clip(1-d,0,1))
    base=np.median(h[ix][ins])*.5
    z=base*wall+wall*(top*dome*(1+.35*lump[ix])+1.25*lip*np.clip(side+.2,0,1)*np.exp(-((e-1.7)/1.5)**2)-.1*np.clip(-side,0,1)*np.exp(-((e-4)/2.5)**2))
    put=ins; z=np.maximum(z,h[ix]*.72*wall)
    hh=h[ix]; hh[put]=z[put]; h[ix]=hh; t=tone[ix]; t[put]=.45+.25*rng.random()*.9; tone[ix]=t; l=lev[ix]; l[put]=np.round(lv*100)/100; lev[ix]=l
def blur(a,r):
    k=np.exp(-.5*(np.arange(-3*r,3*r+1)/r)**2); k/=k.sum()
    A=np.fft.rfft2(a); fy=np.fft.fftfreq(H)[:,None]; fx=np.fft.rfftfreq(W); return np.fft.irfft2(A*np.exp(-2*(np.pi*r)**2*(fx**2+fy**2)),(H,W))
cav=np.clip((blur(h,4/MM)-h-.02)*5.5,0,1); cav=np.maximum(cav,np.clip((blur(h,1.3/MM)-h-.012)*9,0,1))
g=np.where(lev<1.5,tone+.1*lump,.45)*(1-cav)
dn=lambda a:a.reshape(H//SS,SS,W//SS,SS).mean((1,3))
h,g,lev=dn(h),dn(g),dn(np.minimum(lev,2)); mx=np.percentile(h,99.8); print('height top',mx,h.max())
for _ in range(380):
    y,x=rng.integers(H//SS),rng.integers(W//SS); g[y,x]=1
    if rng.random()>.5: g[y,(x+1)%(W//SS)]=1
im=np.stack([np.clip(h/mx,0,1),np.clip(g,0,1),np.clip(lev/2,0,1)],-1); Image.fromarray((im*255+.5).astype('uint8')).save('assets/tyre_marbling.webp',lossless=True,quality=100)
