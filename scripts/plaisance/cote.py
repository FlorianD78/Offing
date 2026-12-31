import json,pickle,math,shapely,time
from shapely.geometry import LineString,box,Point
from shapely.ops import unary_union,polygonize,linemerge,snap
t0=time.time(); F=json.load(open('ltm.json')); H=[f for f in F if f['properties']['niveau']=='Plus hautes eaux']; X=[f for f in F if f['properties']['type_de_limite'] in ('Limite transversale de la mer','Limite de salure des eaux')]
B=box(-5.3,47.13,-1.5,48.95); L=[LineString([p[:2] for p in f['geometry']['coordinates']]) for f in H if len(f['geometry']['coordinates'])>1]
m=linemerge(L); G=list(m.geoms); cl=[g for g in G if g.is_ring]; op=[g for g in G if not g.is_ring]; print('fusion',len(G),'fermées',len(cl),'ouvertes',len(op),round(time.time()-t0),'s')
ends=[(Point(g.coords[k]),i,k) for i,g in enumerate(op) for k in (0,-1)]; ins=[e for e in ends if B.contains(e[0])]; print('extrémités libres dans la zone',len(ins))
T=shapely.STRtree([e[0] for e in ins]); add=[]; used=set()
for a,(p,i,k) in enumerate(ins):
    if a in used: continue
    c=[(p.distance(ins[b][0]),b) for b in T.query(p.buffer(0.03)) if b!=a and b not in used]
    if c: d,b=min(c); add.append(LineString([p,ins[b][0]])); used|={a,b}; 
    if c and d>0.002: print('  raccord',round(d*92000),'m',round(p.y,4),round(p.x,4))
lines=unary_union([g.intersection(B.buffer(0.001)) for g in G]+add+[B.exterior]); P=[p.intersection(B) for p in polygonize(lines)]; print('polygones',len(P),round(time.time()-t0),'s')
U=pickle.load(open('u.pkl','rb'))[0].buffer(0); shapely.prepare(U); land=[]
for p in P:
    if p.is_empty: continue
    r=p.representative_point(); f=p.intersection(U).area/p.area if p.area>0 else 0
    land.append((p,f))
pickle.dump(land,open('poly.pkl','wb'))
