"""Modèles 3D du Class40 et du Mini 6.50 (coque, pont, rouf, cockpit) : python3 tools/gen_ponts.py  ->  public/models/{c40,mini}-{hi,lo}.json
Coque scow à bouchain, pont à arête franche, rouf et cockpit ouverts sur l'arrière, aux cotes des jauges 2026 (Class40 : règles 203 à 214 et 304 ; Mini : J-1 à J-9).
Repère du jeu : x tribord, y haut (flottaison = 0), z vers l'arrière (étrave à -L/2). Cotes en mètres, divisées par L/6,5 à l'export.
La quille et la table des matériaux sont reprises du modèle précédent (tools/quilles.json)."""
import sys,os,json,base64,struct,numpy as np
from scipy.interpolate import PchipInterpolator
ICI=os.path.dirname(os.path.abspath(__file__)); SORTIE=os.path.join(ICI,'..','public','models'); Q=1. # finesse : 1 = hi, 0.4 = lo
def nb(n,mini=2): return max(mini,int(round(n*Q)))
A=np.array
def sm(a,b,x): x=np.clip((x-a)/(b-a),0,1); return x*x*(3-2*x)
class Mesh:
    def __init__(s): s.p={}
    def add(s,mat,v,f,grp='static'): s.p.setdefault((mat,grp),[]).append((A(v,float),A(f,int)))
    def grid(s,mat,rows,ref=None,both=True):
        """rows : (n,m,3) ; faces orientées vers ref (direction) ; miroir en x si both"""
        R=A(rows,float); n,m=R.shape[:2]; idx=np.arange(n*m).reshape(n,m); a,b,c,d=idx[:-1,:-1].ravel(),idx[:-1,1:].ravel(),idx[1:,1:].ravel(),idx[1:,:-1].ravel()
        F=np.concatenate([np.stack([a,b,c],1),np.stack([a,c,d],1)]); V=R.reshape(-1,3)
        ar=np.linalg.norm(np.cross(V[F[:,1]]-V[F[:,0]],V[F[:,2]]-V[F[:,0]]),axis=1); F=F[ar>1e-9]
        if ref is not None and len(F):
            N=np.cross(V[F[:,1]]-V[F[:,0]],V[F[:,2]]-V[F[:,0]]).sum(0)
            if N@A(ref,float)<0: F=F[:,::-1]
        s.add(mat,V,F)
        if both: W=V*[-1,1,1]; s.add(mat,W,F[:,::-1])
    def poly(s,mat,pts,ref,both=True):
        P=A(pts,float); F=[[0,i,i+1] for i in range(1,len(P)-1)]; N=np.cross(P[1]-P[0],P[2]-P[0])
        if N@A(ref,float)<0: F=[f[::-1] for f in F]
        s.add(mat,P,F)
        if both: s.add(mat,P*[-1,1,1],[f[::-1] for f in F])
    def box(s,mat,c,d,both=True,ry=0,rx=0):
        c,d=A(c,float),A(d,float)/2; ca,sa=np.cos(ry),np.sin(ry); cx,sx=np.cos(rx),np.sin(rx); R=A([[ca,0,sa],[0,1,0],[-sa,0,ca]])@A([[1,0,0],[0,cx,-sx],[0,sx,cx]])
        for ax in range(3):
            for sg in(1,-1):
                n=np.zeros(3);n[ax]=sg;u=np.zeros(3);u[(ax+1)%3]=1;w=np.zeros(3);w[(ax+2)%3]=1
                P=[c+R@(d*(n+a*u+b*w)) for a,b in((-1,-1),(1,-1),(1,1),(-1,1))]; s.poly(mat,P,R@n,both)
    def tube(s,mat,path,r,k=7,both=True):
        k=nb(k,3)
        P=A(path,float); T=np.gradient(P,axis=0); T/=np.linalg.norm(T,axis=1)[:,None]; rows=[]
        for p,t in zip(P,T):
            a=A([0,1,0]) if abs(t[1])<.9 else A([1,0,0]); u=np.cross(t,a);u/=np.linalg.norm(u);w=np.cross(t,u); rows.append([p+r*(np.cos(q)*u+np.sin(q)*w) for q in np.linspace(0,2*np.pi,k+1)])
        R=A(rows); n,m=R.shape[:2]; idx=np.arange(n*m).reshape(n,m); a,b,c,d=idx[:-1,:-1].ravel(),idx[:-1,1:].ravel(),idx[1:,1:].ravel(),idx[1:,:-1].ravel(); F=np.concatenate([np.stack([a,b,c],1),np.stack([a,c,d],1)]); V=R.reshape(-1,3)
        s.add(mat,V,F); 
        if both: s.add(mat,V*[-1,1,1],F[:,::-1])
    def rev(s,mat,c,prof,k=14,both=True):
        k=nb(k,6)
        c=A(c,float); R=[[c+[r*np.cos(q),h,r*np.sin(q)] for q in np.linspace(0,2*np.pi,k+1)] for h,r in prof]; 
        V=A(R).reshape(-1,3); n,m=len(prof),k+1; idx=np.arange(n*m).reshape(n,m); a,b,cc,d=idx[:-1,:-1].ravel(),idx[:-1,1:].ravel(),idx[1:,1:].ravel(),idx[1:,:-1].ravel(); F=np.concatenate([np.stack([a,cc,b],1),np.stack([a,d,cc],1)]); s.add(mat,V,F)
        if both: s.add(mat,V*[-1,1,1],F[:,::-1])
    def write(s,path,scale,meta,extra=()):
        parts=[];blob=b''
        items=[(m,g,np.concatenate([v for v,_ in L])*scale,np.concatenate([f+o for (v,f),o in zip(L,np.cumsum([0]+[len(v) for v,_ in L]))])) for (m,g),L in s.p.items()]+list(extra)
        for m,g,v,f in items:
            mn,mx=v.min(0),v.max(0); mx=np.maximum(mx,mn+1e-6); q=np.round((v-mn)/(mx-mn)*65535).astype('<u2').tobytes(); q+=b'\0'*((4-len(q)%4)%4); i32=len(v)>65535; i=f.astype('<u4' if i32 else '<u2').tobytes(); i+=b'\0'*((4-len(i)%4)%4)
            parts.append(dict(name=f'p{len(parts)}',mat=m,grp=g,nv=len(v),ni=int(f.size),off=len(blob),i32=i32,min=mn.tolist(),max=mx.tolist())); blob+=q+i
        h=json.dumps(dict(v=2,meta=meta,parts=parts)).encode(); h+=b' '*((4-len(h)%4)%4)
        json.dump(dict(format='OFM1',b64=base64.b64encode(b'OFM1'+struct.pack('<I',len(h))+h+blob).decode(),mats=s.mats),open(path,'w')); return sum(len(f) for *_,f in items)
CL={
 'c40':dict(L=12.19,Bm=2.25,D=6.0,p=2.93,q=1.0,tip=.2,Bs=2.10,ys=[(0,1.40),(.3,1.27),(.65,1.13),(1,1.02)],yb=[(0,.84),(.025,.52),(.06,.27),(.13,.05),(.25,-.17),(.45,-.30),(.65,-.26),(.85,-.10),(1,.01)],yc=[(0,.92),(.1,.64),(.3,.36),(.6,.22),(1,.17)],bev=(.055,.13),wl=.05),
 'mini':dict(L=6.5,Bm=1.5,D=2.9,p=2.5,q=2.05,Bs=1.43,ys=[(0,.90),(.3,.82),(.65,.765),(1,.73)],yb=[(0,.57),(.025,.37),(.06,.20),(.13,.03),(.25,-.10),(.45,-.17),(.65,-.15),(.85,-.05),(1,.02)],yc=[(0,.63),(.1,.44),(.3,.27),(.6,.17),(1,.14)],bev=(.022,.05),wl=.04)}
def interp(tab):
    return PchipInterpolator(*zip(*tab))
class Hull:
    def __init__(s,k):
        c=s.c=CL[k]; s.L=c['L']; s.ys,s.yb,s.yc=map(interp,(c['ys'],c['yb'],c['yc']))
    def B(s,t):
        c=s.c; d=np.clip(t*s.L/c['D'],0,1); b=c['Bm']*(1-(1-d)**c['p'])**(1/c['q'])
        if c.get('tip'): e=c['tip']; be=c['Bm']*(1-(1-e/c['D'])**c['p'])**(1/c['q']); b=np.where(t*s.L<e,be*(np.maximum(t*s.L,0)/e)**.72,b)
        return b-(c['Bm']-c['Bs'])*sm(.55,1.12,t)**1.0*1.0
    def z(s,t): return -s.L/2+t*s.L
    def xe(s,t): return np.maximum(s.B(t)-s.c['bev'][0]*sm(0,.05,t),0)
def build(k,out):
    H=Hull(k); c=H.c; L=H.L; M=Mesh(); u=A; K=L/12.19 if k=='c40' else L/12.19*1.12
    v=VAR[k]; g=lambda n,d=None: v.get(n,d)
    tc=g('tc'); cw=g('cw'); cd=g('cd'); cam=g('cam'); flat=g('flat',0)
    # ---- stations : serrées à l'étrave, exactes au cockpit et au rouf
    tb=g('tb',tc); st=np.concatenate([np.linspace(0,1,nb(15,8))**2*.12,np.linspace(.12,1,nb(47,18))[1:]]); st=np.unique(np.concatenate([st[(abs(st-tc)>.006)&(abs(st-tb)>.006)],[tc,tb]]));
    n=2.5
    def sec(t):
        B,ys,yb,yc=float(H.B(t)),float(H.ys(t)),float(H.yb(t)),float(H.yc(t)); xc=B*(.90+.05*sm(.2,.9,t)); return B,ys,yb,yc,xc
    bot,topb,side,bev=[],[],[],[]
    for t in st:
        B,ys,yb,yc,xc=sec(t); z=H.z(t); wl=c['wl']; sw=0 if yb>=wl else min(1,((wl-yb)/(yc-yb))**(1/n))
        f=lambda q:[xc*q,yb+(yc-yb)*q**n,z]; bot.append([f(q) for q in np.linspace(0,sw,nb(12,5))]); topb.append([f(q) for q in np.linspace(sw,1,nb(12,5))])
        bh=c['bev'][1]*sm(0,.04,t); side.append([[xc+(B-xc)*np.sin(q*np.pi/2)**.9,yc+(ys-bh-yc)*q,z] for q in np.linspace(0,1,nb(7,4))]); bev.append([[B,ys-bh,z],[float(H.xe(t)),ys,z]])
    M.grid('Bottom_Teal',bot,(.05,-1,0)); M.grid('hull',topb,(.3,-1,0)); M.grid('hull',side,(1,.05,0)); M.grid('acc' if g('bevacc',True) else 'hull',bev,(1,.6,0))
    # ---- pont
    prof=(lambda w: np.where(np.abs(w)<flat,1,1-((np.abs(w)-flat)/(1-flat)))) if flat else (lambda w:1-np.abs(w)**2.1)
    def yd(t,x):
        e=max(float(H.xe(t)),1e-4); cc=cam*sm(0,.10,t)*(1-.25*sm(.7,1,t)); return float(H.ys(t))+cc*float(prof(A(min(abs(x)/e,1.))))
    H.yd=yd
    nu=nb(17,6)
    def deckrows(ts,xi):
        R=[]
        for t in ts:
            e=float(H.xe(t)); i=min(xi(t),e); br=flat*e
            xs=np.linspace(i,e,nu)
            if flat and i<br<e: k0=int(round((br-i)/(e-i)*(nu-1))); k0=min(max(k0,1),nu-2); xs=np.concatenate([np.linspace(i,br,k0+1),np.linspace(br,e,nu-k0)[1:]])
            R.append([[x,yd(t,x),H.z(t)] for x in xs])
        return R
    fw=st[st<=tb+1e-9]; af=st[st>=tc-1e-9]; mi=st[(st>=tb-1e-9)&(st<=tc+1e-9)]; cab=tb<tc; wbf=interp([(q[0],q[1]) for q in v['roof']['st']]); cwz=lambda t: float(wbf(min(t,v['roof']['st'][-1][0])))-.045
    if cab: M.grid('Deck_Grip',deckrows(mi,cwz),(0,1,0))
    if flat:  # facettes : panneau central et bandes latérales séparés pour garder l'arête
        for ts,xi in((fw,lambda t:0),(af,lambda t:cw)):
            C=[];S=[]
            for t in ts:
                e=float(H.xe(t)); i=min(xi(t),e); br=max(flat*e,i); C.append([[x,yd(t,x),H.z(t)] for x in np.linspace(i,br,nb(9,4))]); S.append([[x,yd(t,x),H.z(t)] for x in np.linspace(br,e,nb(7,3))])
            M.grid('Deck_Grip',C,(0,1,0)); M.grid('Deck_Grip',S,(0,1,0))
    else: M.grid('Deck_Grip',deckrows(fw,lambda t:0),(0,1,0)); M.grid('Deck_Grip',deckrows(af,lambda t:cw),(0,1,0))
    # ---- cockpit ouvert à l'arrière
    fl=lambda t: float(H.ys(tc))-cd-(.05*K)*(t-tc)/(1-tc)
    r=.05*K; W=[];F=[];lip=[]
    for t in af:
        z=H.z(t); y=yd(t,cw); W.append([[cw,y,z],[cw-r*.3,y-r*.3,z],[cw-r*.5,y-r,z],[cw-.09*K,fl(t)+r,z],[cw-.09*K-r*.4,fl(t)+r*.35,z],[cw-.09*K-r,fl(t),z]]); F.append([[0,fl(t),z],[(cw-.09*K-r)/2,fl(t),z],[cw-.09*K-r,fl(t),z]])
    M.grid('Coach_White',W,(-1,.4,0)); M.grid('Cockpit_Floor',F,(0,1,0))
    z=H.z(tc)
    if not cab: M.poly('Coach_White',[[0,fl(tc),z],[cw-.09*K,fl(tc),z],[cw,yd(tc,cw),z],[cw*.5,yd(tc,cw*.5),z],[0,yd(tc,0),z]],(0,0,1))
    # tableau arrière
    B,ys,yb,yc,xc=sec(1.0); zz=H.z(1.0); P=[[xc*q,yb+(yc-yb)*q**n,zz] for q in np.linspace(0,1,12)]; x0=cw-.09*K; low=[p for p in P if p[0]<x0-1e-6]+[[x0,yb+(yc-yb)*(x0/xc)**n,zz]]; 
    top=[[x,fl(1),zz] for x,_,_ in low]; M.grid('hull',[low,top],(0,0,1))
    x0=cw-.09*K; yl=yb+(yc-yb)*(x0/xc)**n; ed=[[x0,yl,zz]]+[p for p in P if p[0]>x0]+[[B,ys-c['bev'][1],zz],[float(H.xe(1)),ys,zz]]+[[x,yd(1,x),zz] for x in np.linspace(float(H.xe(1)),cw,5)[1:]]+[[x0,fl(1),zz]]
    ce=A(ed).mean(0); V=[ce]+ed; Fa=[[0,i,i+1] for i in range(1,len(ed))]+[[0,len(ed),1]]; V=A(V); N=np.cross(V[Fa[0][1]]-V[0],V[Fa[0][2]]-V[0]); 
    if N[2]<0: Fa=[f[::-1] for f in Fa]
    M.add('hull',V,Fa); M.add('hull',V*[-1,1,1],[f[::-1] for f in Fa])
    M.box('Carbon',[0,fl(1)+.02*K,zz-.03*K],[2*x0-.04*K,.04*K,.06*K],both=False)
    # ---- rouf
    R=v['roof']; vol=roof(M,H,R,K,tc,cw,fl,k,cab); H.vol_roof=vol
    # ---- accastillage
    gear(M,H,K,k,v,tc,cw,fl)
    # ---- volumes (jauge)
    T=np.linspace(0,1,400); a=[2*np.trapezoid([yd(t,x)-float(H.ys(t)) for x in np.linspace(0,float(H.xe(t)),40)],np.linspace(0,float(H.xe(t)),40)) for t in T]; vb=np.trapezoid(a,T*L)
    fb=np.mean([float(H.ys(t)) for t in np.linspace(2/L if k=='c40' else 0,1-2/L if k=='c40' else 1,200)])
    ql=json.load(open(os.path.join(ICI,'quilles.json'))); S=c['L']/6.5; M.mats=ql['mats']
    ex=[(p['mat'],'keel',A(p['v'],float),A(p['f'],int).reshape(-1,3)) for p in ql[k]['quille']]; meta=dict(v=3,keelPivot=ql[k]['pivot'],deckY=float(H.ys(.5))/S,L=6.5,beam=2*c['Bm']/S,safran=[round(float(q)/S,4) for q in H.saf])
    # couvercle qui cache l'eau dans la coque : demi-largeur intérieure à la hauteur du plan (0,42 unité), nulle là où l'étrave passe au-dessus
    y=.42*S; mq=[]
    for q in np.linspace(0,1,41):
        B_,ys_,yb_,yc_,xc_=sec(q); x=0 if yb_>=y else xc_*((y-yb_)/(yc_-yb_))**(1/n) if y<yc_ else xc_+(B_-xc_)*np.sin(min(1,(y-yc_)/(ys_-c['bev'][1]-yc_))*np.pi/2)**.9
        if x>.05: mq.append([round(float(H.z(q))/S,4),round(float(x)*.985/S,4)])
    meta['masque']=mq
    if cab: # habitacle : repris par le jeu pour la vue cabine (mètres)
        ts=np.linspace(tb,1,24); meta['cab']=dict(zb=round(float(H.z(tb)),3),za=round(float(H.z(tc)),3),yc=round(fl(tc),3),bord=[[round(float(H.z(t)),3),round(yd(t,cwz(t) if t<=tc else cw),3)] for t in ts],larg=[[round(float(H.z(t)),3),round(cwz(t),3)] for t in np.linspace(tb,tc,8)],front=[round(float(H.z(v['roof']['front'][0]))-.03,3),round(yd(v['roof']['front'][0],0)+float(H.roofP(v['roof']['front'][0])[2])-.03,3),round(float(H.roofP(v['roof']['front'][0])[1]),3)])
    nt=M.write(out,1/S,meta,ex); V=4.5+.6*2*float(H.B(2/L))
    if k=='c40': assert 2*c['Bm']<=4.5+1e-9 and 2*float(H.B(2/L))<=3.15 and 2*float(H.B(.2/L))<=.45 and fb>=1.08 and float(H.ys(2/L))>=1.25 and vb+vol>=V, (vb+vol,V)
    else: assert 2*c['Bm']<=3.0+1e-9 and fb>=.75 and cam>=.05*2*c['Bm']-1e-9 and vol>=2*c['Bm']/6, vol
    print(f"{os.path.basename(out)}: {nt} triangles | franc-bord moyen {fb:.2f} | bouge {cam*100:.0f} cm | bouge {vb:.2f} + rouf {vol:.2f} = {vb+vol:.2f} m3 (Class40 : {V:.2f} exigés)")
def roof(M,H,R,K,tc,cw,fl,k,cab):
    """rouf à facettes : stations (t, demi-largeur base, demi-largeur haut, hauteur au-dessus du pont) ; côtés sombres, vitrages, casquette"""
    S=R['st']; f=[interp([(q[0],q[i]) for q in S]) for i in(1,2,3)]; t0,t1=S[0][0],S[-1][0]; T=np.linspace(t0,t1,nb(34,16)); cass=[q[0] for q in S[1:-1]]+[q for w in R['win'] for q in w[:2]]+(list(R['front'][:2]) if R.get('front') else []); T=np.unique(np.concatenate([[q for q in T if min(abs(q-w) for w in cass)>.004],cass])); crown=R.get('crown',.05*K); hood=R.get('hood',.0); side=R.get('side','Hatch_Grey')
    rnd=R.get('rnd',.05*K); vol=0;top=[];sh=[];sd=[]
    def P(t):
        wb,wt,h=[float(q(t)) for q in f]; y0=H.yd(t,wb)-.01*K; yt=H.yd(t,0)+h; return wb,wt,h,y0,yt
    JX=np.array([0,.2,.4,.6,.8,.9,1.]) if Q>.7 else np.array([0,.45,.9,1.]); fj=.9; JS=np.array([0,.13,.35,.58,.8,1.]) if Q>.7 else np.array([0,.13,.8,1.])
    for t in T:
        wb,wt,h,y0,yt=P(t); z=H.z(t); ye=yt-crown*min(1,h/(.2*K)); r=min(rnd,h*.35)
        top.append([[x,yt-(yt-ye)*(x/max(wt,1e-3))**2,z] for x in (wt-r*.6)*JX]); a=top[-1][-1]; d=A([wb-wt,y0-ye]); d=d/np.linalg.norm(d); b=[wt+d[0]*r,ye+d[1]*r,z]
        sh.append([[a[0]+(b[0]-a[0])*q+.35*r*4*q*(1-q)*.5,a[1]+(b[1]-a[1])*q+.35*r*4*q*(1-q)*.6,z] for q in np.linspace(0,1,nb(5,3))]); sd.append([[b[0]+(wb-b[0])*q,b[1]+(y0-b[1])*q,z] for q in JS])
        vol+=((wt*2)*max(yt-crown/3-H.yd(t,0),0)+(wb-wt)*max(ye-H.yd(t,wb),0))*0
    for q in np.linspace(t0,t1,120): wb,wt,h,y0,yt=P(q); ye=yt-crown*min(1,h/(.2*K)); vol+=((wt*2)*max(yt-crown/3-H.yd(q,0),0)+(wb-wt)*max(ye-H.yd(q,wb),0))*(t1-t0)*H.L/120
    top=A(top);sh=A(sh);sd=A(sd); per=R.get('perce',False)
    def bande(mat,G,trous,ref,J):
        # G[i][j] : i = station, j = 0..1 en travers ; trous (ta,tb,ja,jb) laissés ouverts
        n=G.shape[1]; F=[]; V=G.reshape(-1,3)
        for i in range(len(G)-1):
            for j in range(n-1):
                tm=(T[i]+T[i+1])/2; jm=(J[j]+J[j+1])/2
                if any(ta<tm<tb_ and ja<jm<jb for ta,tb_,ja,jb in trous): continue
                o=i*n+j; F+=[[o,o+1,o+n+1],[o,o+n+1,o+n]]
        F=A(F); N=np.cross(V[F[:,1]]-V[F[:,0]],V[F[:,2]]-V[F[:,0]]).sum(0); F=F[:,::-1] if N@A(ref,float)<0 else F
        M.add(mat,V,F); M.add(mat,V*[-1,1,1],F[:,::-1])
    fr=R.get('front'); bande('Coach_White',top,[(fr[0],fr[1],0,fr[2])] if fr and per else [],(0,1,0),JX); M.grid('Coach_White',sh,(.4,1,0))
    bande(side,sd,[(w[0],w[1],w[2],w[3]) for w in R['win'] if per and w[4]],(1,.3,0),JS)
    wb,wt,h,y0,yt=P(t0); z=H.z(t0); ye=yt-crown*min(1,h/(.2*K))
    M.grid('Coach_White',[[[x,yt-(yt-ye)*(x/max(wt,1e-3))**2,z] for x in np.linspace(0,wt,5)],[[x*wb/max(wt,1e-3),H.yd(t0,x*wb/max(wt,1e-3))-.01,z-.02*K] for x in np.linspace(0,wt,5)]],(0,0,-1))
    # vitrages : bandeaux posés sur les côtés
    def q3(t,s,off=.012*K):
        wb,wt,h,y0,yt=P(t); ye=yt-crown*min(1,h/(.2*K)); r=min(rnd,h*.35); d=A([wb-wt,y0-ye]); d=d/np.linalg.norm(d); b=A([wt+d[0]*r,ye+d[1]*r]); e=A([wb,y0]); p=b+(e-b)*s; nn=A([-(e-b)[1],(e-b)[0]]); nn=nn/np.linalg.norm(nn); nn=nn if nn[0]>0 else -nn; return [p[0]+nn[0]*off,p[1]+nn[1]*off,H.z(t)]
    for a,b,s0,s1,sk in R['win']:
        if per: sk=0
        M.grid('Window_Tint',[[q3(a+(b-a)*q+sk*(1-w),s0+(s1-s0)*w) for w in np.linspace(0,1,3)] for q in np.linspace(0,1,nb(8,3))],(1,.3,0))
    if R.get('front'):  # pare-brise sur l'avant incliné
        a,b,wf=R['front']; M.grid('Window_Tint',[[[x*wf*(P(t)[1]-min(rnd,P(t)[2]*.35)*.6),0,H.z(t)] for x in np.linspace(0,1,6)] for t in np.linspace(a,b,5)],(0,1,0)); 
        L=M.p[('Window_Tint','static')]
        for vv,_ in L[-2:]:
            for p in vv: t=(p[2]+H.L/2)/H.L; wb,wt,h,y0,yt=P(t); ye=yt-crown*min(1,h/(.2*K)); p[1]=yt-(yt-ye)*(p[0]/max(wt,1e-3))**2+.012*K
    # arrière : cloison (en retrait sous la casquette) + descente
    wb,wt,h,y0,yt=P(t1); ye=yt-crown; z1=H.z(t1); zi=H.z(tc)+.002; r=rnd
    if cab:
        th=.035*K; X=np.linspace(0,wt,nb(7,3)); M.grid('Coach_White',[[[x,yt-(yt-ye)*(x/wt)**2,z1] for x in X],[[x,yt-(yt-ye)*(x/wt)**2-th,z1] for x in X]],(0,0,1)); M.poly('Coach_White',[[wt-.02*K,ye-th,z1],[wt+.01*K,ye,z1],[wb,y0,z1],[wb-.045*K,y0,z1]],(0,0,1)); H.roofP=P
        if R.get('solar'): a_,b_,w_=R['solar']; M.grid('Solar_Panel',[[[x*w_,P(t)[4]-crown*(x*w_/P(t)[1])**2+.012*K,H.z(t)] for x in np.linspace(-1,1,5)] for t in np.linspace(a_,b_,3)],(0,1,0),both=False)
        return vol
    M.poly('Coach_White',[[0,yt-.005,zi],[wt-r*.6,ye-.005,zi],[wb-.02*K,y0,zi],[0,y0,zi]],(0,0,1))
    dw,dh0=R.get('door',.33*K),fl(tc)+.18*K; M.poly('Window_Tint',[[-dw,dh0,zi+.012*K],[dw,dh0,zi+.012*K],[dw,yt-.10*K,zi+.012*K],[-dw,yt-.10*K,zi+.012*K]],(0,0,1),both=False)
    if z1>zi+.05*K: # épaisseur de casquette et joues
        th=.035*K; M.grid('Coach_White',[[[x,yt-(yt-ye)*(x/wt)**2,z1] for x in np.linspace(0,wt,7)],[[x,yt-(yt-ye)*(x/wt)**2-th,z1] for x in np.linspace(0,wt,7)]],(0,0,1))
        ts=np.linspace(tc,t1,6); un=[]
        for t in ts: wb_,wt_,h_,y0_,yt_=P(t); un.append([[x,yt_-crown*(x/wt_)**2-th,H.z(t)] for x in np.linspace(0,wt_,7)])
        M.grid('Coach_White',un,(0,-1,0)); inn=[]
        for t in ts: wb_,wt_,h_,y0_,yt_=P(t); inn.append([[wt_-.02*K,yt_-crown-th,H.z(t)],[wb_-.035*K,y0_,H.z(t)]])
        M.grid('Coach_White',inn,(-1,0,0)); M.poly('Coach_White',[[wt-.02*K,ye-th,z1],[wt+.01*K,ye,z1],[wb,y0,z1],[wb-.035*K,y0,z1]],(0,0,1))
    if R.get('solar'):
        a,b,w=R['solar']; M.grid('Solar_Panel',[[[x*w,(lambda P_:P_[4]-(crown)*(x*w/P_[1])**2)(P(t))+.012*K,H.z(t)] for x in np.linspace(-1,1,7)] for t in np.linspace(a,b,5)],(0,1,0),both=False)
    H.roofP=P; return vol
def gear(M,H,K,k,v,tc,cw,fl):
    yd=H.yd; L=H.L; z=H.z; xe=lambda t:float(H.xe(t))
    # rail de fargue avant, chandeliers, filières, balcons
    ts=np.linspace(.02,.42,nb(26,8)); M.tube('Carbon',[[xe(t)-.03*K,yd(t,xe(t))+.018*K,z(t)] for t in ts],.022*K,nb(5,4))
    ST=[.20,.34,.48,.62,.76]; hs=.60 if k=='c40' else .47; rs=.0125*(1 if k=='c40' else .8)
    top=[]; 
    for t in ST: x=xe(t)-.05*K; y=yd(t,x); M.tube('Steel',[[x,y,z(t)],[x-.02*K,y+hs,z(t)]],rs,6); top.append([x-.02*K,y+hs,z(t)])
    bow=[(.115,1),(.115,1)]; tb=.09; xb=xe(tb)-.05*K; pb=[[xb,yd(tb,xb),z(tb)],[xb*.97,yd(tb,xb)+hs*.8,z(tb-.006)],[xb*.90,yd(tb,xb)+hs,z(tb-.012)]]; ta=.028; xa=xe(ta)*.86
    M.tube('Steel',pb+[[(xb*.9+xa)/2+.06*K,yd(tb,xb)+hs+.01,z((tb+ta)/2-.012)],[xa,yd(tb,xb)+hs,z(ta-.004)],[xa*.98,yd(ta,xa)+hs*.6,z(ta)],[xa*.97,yd(ta,xa),z(ta+.004)]],.016*(1 if k=='c40' else .75),7)
    b0=pb[-1]; sa=.90; xs=xe(sa)-.05*K; bk=[[xs,yd(sa,xs),z(sa)],[xs,yd(sa,xs)+hs,z(sa+.004)],[xs,yd(sa,xs)+hs,z(.965)],[xs-.02,yd(sa,xs)+hs*.95,z(.985)],[xs-.02,yd(.985,xs),z(.985)]]; M.tube('Steel',bk,.016*(1 if k=='c40' else .75),7)
    for q in(1,.52):
        line=[[b0[0],yd(tb,xb)+hs*q,b0[2]]]+[[p[0]+(.02*K*(1-q)),p[1]-hs*(1-q),p[2]] for p in top]+[[xs,yd(sa,xs)+hs*q,z(sa)]]; M.tube('Steel',line,.0045 if k=='c40' else .0035,4)
    # panneaux de pont, rail de foc, cadènes
    for t,w,l in v.get('hatch',[]): 
        for sgn in(1,): y=yd(t,0)+.018*K; M.box('Carbon',[0,y+.003*K,z(t)],[(w-.09)*K,.035*K,(l-.09)*K],both=False); M.box('Hatch_Grey',[0,y,z(t)],[w*K,.035*K,l*K],both=False); M.box('Window_Tint',[0,y+.006*K,z(t)],[(w-.1)*K,.035*K,(l-.1)*K],both=False)
    for a,b,fx in v.get('rail',[]): M.tube('Steel_Dark',[[fx*xe(t),yd(t,fx*xe(t))+.015*K,z(t)] for t in np.linspace(a,b,6)],.016*K,4)
    # winchs sur les hiloires
    for t,x,sz in v['winch']:
        y=yd(t,x) if x>cw else fl(t); s=sz*K; M.rev('Steel_Dark',[x,y,z(t)],[(0,.105*s),(.05*s,.105*s),(.06*s,.075*s),(.16*s,.07*s),(.19*s,.09*s),(.22*s,.09*s),(.225*s,0)])
    # safrans de tableau + barres
    ztr=z(1.0); xr=(1.42 if k=='c40' else .98); yr=float(H.ys(1))-.12*K; ang=np.radians(12 if k=='c40' else 10); ax=A([np.sin(ang),-np.cos(ang),.0]); ln=(2.35 if k=='c40' else 1.70); rows=[]
    for q in np.linspace(0,1,nb(9,5)):
        ch=(.40 if k=='c40' else .26)*(1-.35*q**1.6)*(1 if q<1 else .55); th=.10*ch; o=A([xr,yr,ztr+.16*K])+ax*ln*q; nn=A([np.cos(ang),np.sin(ang),0]); rows.append([o+A([0,0,1])*ch*(.5*np.cos(w)+.18)+nn*th*np.sin(w)*(.6+.4*(-np.cos(w))) for w in np.linspace(0,2*np.pi,nb(15,9))])
    M.grid('acc',rows,(1,0,0)); H.saf=list(A([xr,yr,ztr+.16*K])+ax*(ln*.97)); M.box('Carbon',[xr,yr+.02*K,ztr+.09*K],[.16*K,.30*K,.24*K]); 
    yt=float(H.ys(1))+(.30*K); zt=z(.915); M.tube('Carbon',[[xr,yr+.14*K,ztr+.10*K],[xr*.96,yt-.06*K,ztr-.1*K],[xr*.80,yt,zt]],.022*K,7); M.tube('Carbon',[[-xr*.86,yt-.04*K,(zt+ztr)/2-.05*K],[0,yt-.04*K,(zt+ztr)/2-.05*K],[xr*.86,yt-.04*K,(zt+ztr)/2-.05*K]],.018*K,7,both=False)
    # rail d'écoute sur le plancher arrière, calepieds
    M.tube('Steel_Dark',[[-cw+.02*K,yd(.965,cw)-.02*K,z(.955)],[0,yd(.965,cw)+.0*K,z(.955)],[cw-.02*K,yd(.965,cw)-.02*K,z(.955)]],.03*K,6,both=False)
    for x in v.get('foot',[]): M.tube('Carbon',[[x,fl(.88)+.09*K,z(tc)+.5*K],[x,fl(.88)+.08*K,z(.93)]],.025*K,5)
    # collier de mât (le mât et le bout-dehors sont ceux du gréement du jeu)
    zm=-.5*L/6.5; tm=(zm+L/2)/L; ym=yd(tm,0)+(H.roofP(tm)[2] if v['roof']['st'][0][0]<tm else 0); M.rev('Carbon',[0,ym-.02*K,zm],[(0,.24*K),(.05*K,.24*K),(.055*K,.10*K)],16,both=False)
VAR={
 # Class40 : pont lisse, rouf long et bas depuis le pied de mât, cassure vitrée, habitacle ouvert sur le cockpit
 'c40':dict(tb=.5205,tc=.70,cw=1.28,cd=.42,cam=.13,roof=dict(st=[(.335,.34,.20,.03),(.42,.86,.60,.12),(.500,1.10,.84,.17),(.530,1.19,.92,.46),(.60,1.27,1.0,.50),(.70,1.31,1.06,.50)],side='Carbon',perce=True,win=[(.405,.492,.13,.80,0),(.538,.612,.13,.80,1),(.624,.692,.13,.80,1)],front=(.503,.528,.9),solar=(.565,.655,.40)),
     hatch=[(.10,.62,.62),(.255,.62,.62)],rail=[(.30,.50,.62)],winch=[(.735,1.46,1),(.795,1.46,1.15),(.855,1.5,1)]),
 # Mini : pont à facettes, rouf anguleux à pare-brise, esprit prototype
 'mini':dict(tc=.585,cw=.80,cd=.38,cam=.15,flat=.40,roof=dict(st=[(.375,.62,.46,.015),(.435,.80,.62,.23),(.52,.88,.70,.30),(.585,.91,.72,.32),(.635,.91,.72,.32)],crown=.03,side='Carbon',win=[(.45,.535,.13,.80,.014),(.546,.62,.13,.80,.010)],front=(.385,.428,.9),solar=(.50,.575,.30)),
     hatch=[(.12,.75,.75)],rail=[(.27,.36,.42)],winch=[(.67,.94,1),(.80,.96,1)])}
if __name__=='__main__':
    for lvl,Q in(('hi',1.),('lo',.4)):
        for k in VAR: build(k,os.path.join(SORTIE,f'{k}-{lvl}.json'))
