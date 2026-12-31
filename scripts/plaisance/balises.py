"""Balisage officiel (Shom, 2025) : bouées, espars, tourelles, feux et phares de Bretagne → public/plaisance/balises.json"""
JEU=__import__("os").environ.get("JEU","..") # racine du dépôt
import json,math,gzip,collections
D=lambda f:json.load(open(f'shom/bal/{f}.json'))['features']; OUT=JEU+'/public/plaisance/'
Lt={}
for f in D('lights'): Lt.setdefault(f['properties']['inspireid'],f['properties'])
pos=lambda f:f['geometry']['coordinates'][:2]
near=collections.defaultdict(list)
for f in D('lights'): x,y=pos(f); near[(round(x*500),round(y*500))].append((x,y,f['properties']))
def feu(x,y):
    B=None
    for i in (-1,0,1):
        for j in (-1,0,1):
            for a,b,p in near.get((round(x*500)+i,round(y*500)+j),[]):
                d=math.hypot((a-x)*74400,(b-y)*111195)
                if d<12 and (B is None or (p['valnmr'] or 0)>(B['valnmr'] or 0)): B=p
    return B
CH={1:'F',2:'Fl',3:'LFl',4:'Q',5:'VQ',6:'UQ',7:'Iso',8:'Oc',9:'IQ',10:'IVQ',11:'IUQ',12:'Mo',25:'Q+LFl',26:'VQ+LFl',28:'Al'}
def lum(p):
    if not p: return 0
    try: per=float(p['sigper'] or 0)
    except: per=0
    g=(p['siggrp'] or '').replace('()','').strip('()').split(')(')[0].split('+')[0]; n=int(g) if g.isdigit() else 1; c=(p['colour'] or '1').split(',')[0]
    return [CH.get(p['litchr'],'Fl'),n,round(per,1),{'1':0,'3':1,'4':2,'6':3}.get(c,0),round(p['valnmr'] or 2,1)]
O=[]; box=lambda x,y:-5.3<x<-1.5 and 47.12<y<48.94; dans=lambda x,y:-3.43<x<-3.31 and 47.60<y<47.79 # Lorient : balises déjà modélisées une à une
def add(f,t,k):
    x,y=pos(f); p=f['properties']
    if not box(x,y) or (p.get('persta') and 0): return
    n=(p.get('objnam') or '').title().replace("L'","l'").replace(' De ',' de ').replace(' Du ',' du ').replace(' La ',' la ').replace(' Des ',' des ')
    O.append([t,k,y,x,n,lum(feu(x,y)) if p.get('lights') else 0])
LAT={1:'R',2:'G',3:'RG',4:'GR'}; CAR={1:'N',2:'E',3:'S',4:'W'}
SB=lambda p:2 if p.get('boyshp')==5 else 1 # 1 bouée, 2 espar flottant, 3 perche fixe, 4 tourelle
FB=lambda p:4 if p.get('bcnshp') in (3,4) or (p.get('height') or 0)>=7 else 3
for f in D('boylat'): add(f,LAT.get(f['properties']['catlam'],'R'),SB(f['properties']))
for f in D('bcnlat'): add(f,LAT.get(f['properties']['catlam'],'R'),FB(f['properties']))
for f in D('boycar'): add(f,CAR.get(f['properties']['catcam'],'N'),SB(f['properties']))
for f in D('bcncar'): add(f,CAR.get(f['properties']['catcam'],'N'),FB(f['properties']))
for f in D('boyisd'): add(f,'DI',SB(f['properties']))
for f in D('bcnisd'): add(f,'DI',FB(f['properties']))
for f in D('boysaw'): add(f,'SAW',1)
for f in D('boyspp'):
    if (f['properties']['colour'] or '6').startswith('6'): add(f,'Y',0 if not f['properties']['lights'] and not f['properties']['objnam'] else 1)
for f in D('bcnspp'):
    c=(f['properties']['colour'] or ''); 
    if c.startswith('6') or f['properties']['objnam']: add(f,'Y' if c.startswith('6') else 'BL',FB(f['properties']))
n0=len(O); print(collections.Counter((o[0],o[1]) for o in O).most_common(40)); print('avec feu',sum(1 for o in O if o[5]),collections.Counter(o[5][0] for o in O if o[5]))
# phares et grands feux : portée d'au moins 10 milles, hors balises
LM=[(pos(g)[0],pos(g)[1],g["properties"]["objnam"] or "",g["properties"]["verlen"] or 0) for g in D("lndmrk") if box(*pos(g))]
P=[]
for f in D('lights'):
    x,y=pos(f);p=f['properties']
    if not box(x,y) or (p['valnmr'] or 0)<10 or p['orient']: continue
    if any(math.hypot((a[1]-x)*74400,(a[0]-y)*111195)<60 for a in P) or any(o[1]>2 and math.hypot((o[3]-x)*74400,(o[2]-y)*111195)<25 for o in O): 
        for a in P:
            if math.hypot((a[1]-x)*74400,(a[0]-y)*111195)<60 and (p['valnmr'] or 0)>a[3][4]: a[3]=lum(p)
        continue
    b=None
    for g in D('lndmrk') if 0 else LM: 
        d=math.hypot((g[0]-x)*74400,(g[1]-y)*111195)
        if d<45 and (b is None or d<b[0]): b=(d,g)
    P.append([y,x,p['height'] or 0,lum(p),b[1][2] if b else '',b[1][3] if b else 0])
print(len(P),'phares'); 
for q in sorted(P,key=lambda q:-q[3][4])[:14]: print(q)
import pickle; pickle.dump((O,P),open('bal.pkl','wb'))
