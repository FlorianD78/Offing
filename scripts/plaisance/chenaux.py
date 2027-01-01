"""Chenaux d'accès : la grille de 100 m ne voit pas les passes étroites des ports ; on y garantit 5 m d'eau, du ponton au large."""
import numpy as np,pickle,json,math,heapq,shapely
from shapely.geometry import box
from PIL import Image,ImageDraw
from sol import ecrit,OUT
W=pickle.load(open('cote_fine.pkl','rb')); P=json.load(open('ports2.json')); M=np.load('M.npy'); La0,Lo0=47.05,-5.45
K=511/np.log(101); PAS=20; R=350; D0=-5.0
def lire(nom):
    a=np.array(Image.open(OUT+nom+'.webp').convert('RGB'))[::-1].astype(int); v=a[...,0]*4+np.round(a[...,1]/85)-512; return np.sign(v)*4*(np.exp(np.abs(v)/K)-1)
def bi(la,lo):
    y=(la-La0)/.001; x=(lo-Lo0)/.0015; j=np.floor(y).astype(int); i=np.floor(x).astype(int); v=y-j; u=x-i
    return (M[j,i]*(1-u)+M[j,i+1]*u)*(1-v)+(M[j+1,i]*(1-u)+M[j+1,i+1]*u)*v
lignes={}
for p in P[1:]:
    la0,lo0=p[2],p[3]; c=math.cos(math.radians(la0)); dA=PAS/111120; dO=dA/c; N=2*R+1; b=box(lo0-R*dO,la0-R*dA,lo0+R*dO,la0+R*dA)
    im=Image.new('1',(N,N)); d=ImageDraw.Draw(im); g=W.intersection(b)
    for q in (g.geoms if hasattr(g,'geoms') else [g]):
        if q.geom_type=='Polygon': d.polygon([((x-lo0)/dO+R,(y-la0)/dA+R) for x,y in q.exterior.coords],fill=1)
    from scipy import ndimage
    mer=ndimage.distance_transform_edt(~np.array(im))*PAS; LA=la0+(np.arange(N)-R)*dA; LO=lo0+(np.arange(N)-R)*dO; F=-bi(LA[:,None]+0*LO[None],0*LA[:,None]+LO[None])
    cout=np.where(mer<22,np.inf,1+3*np.clip(6-F,0,8)+np.clip(60-mer,0,60)/20); cout[R-2:R+3,R-2:R+3]=np.minimum(cout[R-2:R+3,R-2:R+3],5)
    B=np.full((N,N),np.inf); av={}; B[R,R]=0; h=[(0,R,R)]; fin=None
    while h:
        v,y,x=heapq.heappop(h)
        if v>B[y,x]: continue
        if (F[y,x]>9 and math.hypot(y-R,x-R)*PAS>900) or max(abs(y-R),abs(x-R))>=R-1: fin=(y,x); break
        for a,o in ((1,0),(-1,0),(0,1),(0,-1),(1,1),(1,-1),(-1,1),(-1,-1)):
            Y,X=y+a,x+o
            if not(0<=Y<N and 0<=X<N): continue
            w=v+cout[Y,X]*math.hypot(a,o)
            if w<B[Y,X]: B[Y,X]=w; av[(Y,X)]=(y,x); heapq.heappush(h,(w,Y,X))
    if not fin: print(p[0],'PAS DE SORTIE'); continue
    L=[fin]
    while L[-1] in av: L.append(av[L[-1]])
    L=L[::-1]; pr=[F[y,x] for y,x in L]; lignes[p[0]]=[[round(la0+(y-R)*dA,5),round(lo0+(x-R)*dO,5)] for y,x in L[::3]+[L[-1]]]
    print(p[0],len(L)*PAS,'m, fond mini avant',round(min(pr),1),', passe la plus étroite',round(2*min(mer[y,x] for y,x in L)),'m')
def creuse(a,la,lo,dA,dO,ray):
    n=0
    for L in lignes.values():
        for y,x in L:
            if not(la-.005<y<la+dA*a.shape[0]+.005 and lo-.005<x<lo+dO*a.shape[1]+.005): continue
            c=math.cos(math.radians(y)); j0=(y-la)/dA; i0=(x-lo)/dO; q=ray/111120/dA+1; r=q*dA/dO/c+1
            for j in range(max(0,int(j0-q)),min(a.shape[0],int(j0+q)+2)):
                for i in range(max(0,int(i0-r)),min(a.shape[1],int(i0+r)+2)):
                    if math.hypot((j-j0)*dA*111120,(i-i0)*dO*111120*c)<ray and a[j,i]>D0: a[j,i]=D0; n+=1
    return n
for j in range(4):
    for k in range(8):
        a=lire(f'{j}_{k}'); n=creuse(a,La0+j*.5,Lo0+k*.5025,.001,.0015,165)
        if n: ecrit(a,f'{j}_{k}'); print(j,k,n)
import os
for j in range(5):
    for k in range(6):
        nom=f'm{j}_{k}'
        if os.path.exists(OUT+nom+'.webp'):
            a=lire(nom); n=creuse(a,47.2+j*.1,-3.33+k*.15,.0004,.0006,95)
            if n: ecrit(a,nom); print(nom,n)
json.dump(lignes,open('chenaux.json','w'),separators=(',',':'))
