import pickle,json,math,numpy as np,shapely
from shapely.geometry import box,Polygon,Point
from shapely.ops import unary_union
P=pickle.load(open('poly.pkl','rb')); Z=np.load('alti.npy')
def z(x,y):
    i=int(round((x+5.45)/.0015)); j=int(round((y-47.05)/.001)); 
    w=Z[max(0,j-1):j+2,max(0,i-1):i+2]; w=w[w>-9000]; return float(np.max(w)) if w.size else None
K=111195**2*math.cos(math.radians(48)); L=[];n=[0]*5;big=max(P,key=lambda p:p[0].area)[0]
sea=max((p for p,f in P if f<.2),key=lambda p:p.area)
for p,f in P:
    a=p.area*K
    if p is sea: continue
    r=p.representative_point(); h=z(r.x,r.y)
    if f>.6: L.append(p);n[0]+=1
    elif f<.2:
        if a>3e5: print('grand hors terre',round(a/1e4),'ha',round(r.y,4),round(r.x,4),'alt',h,round(f,2))
        if h is not None and h>-1 or a<4e4: L.append(p);n[1]+=1
        else: n[2]+=1
    else:
        ok=h is not None and h>3.2; n[3 if ok else 4]+=1; 
        if a>2e5: print('mixte',round(a/1e4),'ha',round(r.y,4),round(r.x,4),h,round(f,2),ok)
        if ok: L.append(p)
print(n); U=unary_union(L); G=[g for g in U.geoms]; print(len(G),'îles, trous',sum(len(g.interiors) for g in G),sum(shapely.get_num_coordinates(g) for g in G))
A=sorted([g.area*K for g in G]); print('m²',[round(A[int(len(A)*q)]) for q in (.1,.25,.5,.75,.9)])
H=[Polygon(r) for g in G for r in g.interiors]; H=sorted(H,key=lambda g:-g.area)[:25]; print([(round(h.area*K/1e4,1),round(h.representative_point().y,4),round(h.representative_point().x,4)) for h in H])
pickle.dump(U,open('terre.pkl','wb'))
