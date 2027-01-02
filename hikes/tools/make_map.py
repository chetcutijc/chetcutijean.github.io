"""Builds ../map.json, the map that is drawn while you follow a route: coast, roads, paths, cliffs, walls,
houses, height lines, place names and falling-rock areas near the walks in ../data.js.

  python make_map.py malta-latest.osm.pbf heights.npy

The first file is Geofabrik's OpenStreetMap extract of Malta (the one in use is from 27 March 2026). The second
holds heights in metres as a 1536 x 1536 grid: the nine 512-pixel Mapterhorn tiles at zoom 11 from x 1104 to
1106 and y 803 to 805, decoded (red * 256 + green + blue / 256 - 32768). Needs osmium, shapely, scipy and
scikit-image. It prints where each walk passes a falling-rock area: put changes in data.js, under z.
"""
import collections, json, math, re, sys
from pathlib import Path
import numpy as np, osmium
from scipy.ndimage import gaussian_filter
from shapely.geometry import LineString, Point, Polygon
from shapely.ops import linemerge, polygonize, unary_union
from shapely.prepared import prep
from skimage.measure import find_contours
sys.path.insert(0, str(Path(__file__).resolve().parent))
from notices import walks

NEAR = 700   # metres from a walk that the map covers

# Transport Malta, Local Notices to Mariners 205 and 213 of 2026: name, then corners in degrees and minutes
AREAS = """
Il-Għar Għana, Comino|36 01.106 14 19.469;36 01.100 14 19.495
Santa Maria Caves, Comino|36 01.114 14 20.432;36 01.125 14 20.510;36 01.022 14 20.531;36 01.007 14 20.426
Il-Punta ta' l-Aħrax to Daħlet ix-Xilep|35 59.601 14 22.323;35 59.346 14 22.602;35 59.330 14 22.577
Rdum il-Ħmar, Mellieħa Bay|35 58.908 14 21.846;35 58.886 14 21.869;35 59.252 14 22.675;35 59.346 14 22.602;35 59.330 14 22.577
L-Imġiebaħ|35 58.132 14 22.841;35 58.089 14 22.889
Rdum il-Bies, St Paul's Bay|35 57.708 14 23.766
Il-Veċċja, St Paul's Bay|35 56.833 14 23.492;35 56.858 14 23.495
Qala tal-Għażżelin, St Paul's Bay|35 56.967 14 24.121;35 56.964 14 24.129
Għar id-Dud, Sliema|35 54.772 14 30.425;35 54.772 14 30.475;35 54.730 14 30.475;35 54.703 14 30.427
Old Fish Market, Valletta|35 53.848 14 31.111;35 53.818 14 31.130;35 53.808 14 31.105;35 53.827 14 31.099
Fort Ricasoli i|35 53.861 14 31.688;35 53.887 14 31.617
Fort Ricasoli ii|35 53.894 14 31.408;35 53.883 14 31.393;35 53.771 14 31.528
Fort Ricasoli iii|35 53.697 14 31.610;35 53.666 14 31.621
Under ex-Bighi Hospital|35 53.645 14 31.504;35 53.652 14 31.517;35 53.600 14 31.556
Dawret ix-Xatt, Xgħajra|35 53.129 14 33.148;35 53.121 14 33.152;35 53.113 14 33.158
Golf l-Abjad, Żabbar|35 52.891 14 33.450;35 52.888 14 33.503
Il-Punta taż-Żonqor|35 52.001 14 34.291;35 52.004 14 34.334;35 52.017 14 34.368
St Thomas Bay|35 51.320 14 34.041;35 51.340 14 34.113;35 51.420 14 34.142;35 51.426 14 34.231
Il-Munxar, inner|35 50.992 14 33.922;35 50.999 14 33.916;35 51.013 14 33.943;35 51.005 14 33.950
Munxar Window|35 50.996 14 34.179;35 50.998 14 34.184;35 50.999 14 34.204;35 50.996 14 34.205
Il-Munxar|35 50.970 14 34.300;35 50.677 14 34.067
Il-Ħofriet i|35 50.527 14 33.798;35 50.509 14 33.819;35 50.481 14 33.781;35 50.506 14 33.753
Il-Ħofriet ii|35 50.298 14 33.843;35 50.323 14 33.824;35 50.344 14 33.761;35 50.248 14 33.831;35 50.267 14 33.766;35 50.313 14 33.722
Il-Ħofriet iii|35 50.124 14 33.617
Il-Ħofriet iv|35 50.043 14 33.818;35 50.043 14 33.854;35 49.991 14 33.854;35 49.991 14 33.806
Il-Punta ta' Delimara|35 49.430 14 33.381;35 49.165 14 33.539
Għar Ħasan|35 48.418 14 31.147;35 48.368 14 31.148;35 48.368 14 31.214;35 48.419 14 31.214
Blue Grotto|35 49.272 14 27.415;35 49.307 14 27.455
Għar Lapsi|35 49.639 14 25.464;35 49.640 14 25.497;35 49.615 14 25.523;35 49.614 14 25.528
Fomm ir-Riħ|35 54.395 14 20.454;35 54.412 14 20.413;35 54.444 14 20.400;35 54.478 14 20.404;35 54.488 14 20.415
Ta' Marija Caves, Mġarr|35 55.089 14 19.979
Il-Ġnejna i|35 55.310 14 20.644;35 55.325 14 20.643
Il-Ġnejna to Qarraba ii|35 55.582 14 20.609;35 55.601 14 20.570;35 55.586 14 20.509
Għajn Tuffieħa beach|35 55.845 14 20.576;35 55.832 14 20.558;35 55.807 14 20.586;35 55.802 14 20.617;35 55.819 14 20.621
Crystal Lagoon Cave, Comino|36 00.571 14 19.729;36 00.550 14 19.754;36 00.524 14 19.763;36 00.497 14 19.747
"""
Z = [(name, [(int(a) + float(b) / 60, int(c) + float(d) / 60) for a, b, c, d in (q.split() for q in corners.split(";"))]) for name, corners in (l.split("|") for l in AREAS.strip().split("\n"))]

class Read(osmium.SimpleHandler):
    def __init__(s): super().__init__(); s.nodes, s.tagged, s.ways = {}, {}, {}
    def node(s, n):
        if n.location.valid(): s.nodes[n.id] = (round(n.location.lat, 7), round(n.location.lon, 7))
        t = dict(n.tags)
        if t: s.tagged[n.id] = t
    def way(s, w): s.ways[w.id] = ([n.ref for n in w.nodes], dict(w.tags))
osm = Read(); osm.apply_file(sys.argv[1]); N, T, W = osm.nodes, osm.tagged, osm.ways
TR = walks()

def enc(points):
    """an encoded polyline, to five decimals"""
    out, was = "", [0, 0]
    for p in points:
        for i in (0, 1):
            v = round(p[i] * 1e5); d = v - was[i]; was[i] = v; d = ~(d << 1) if d < 0 else d << 1
            while d >= 32: out += chr((32 | (d & 31)) + 63); d >>= 5
            out += chr(d + 63)
    return out

def height_lines(G, zone, land, xy, parts, step=10, sigma=1.3):
    """a line every 10 m, smoothed a little because the surface model includes roofs and trees"""
    S=512*2048;Gs=gaussian_filter(G.astype(float),sigma);out={}
    def geo(r,c):
        x=(c+1104*512+.5)/S;y=(r+803*512+.5)/S
        return math.degrees(math.atan(math.sinh(math.pi*(1-2*y)))),x*360-180
    clip=zone.intersection(land.buffer(-6))
    for h in range(step,260,step):
        got=[]
        for c in find_contours(Gs,h):
            if len(c)<5: continue
            l=LineString([xy(geo(r,k)) for r,k in c])
            if l.length<260 or not l.intersects(clip): continue
            got+=[g for g in parts(l.intersection(clip)) if g.length>120]
        out[h]=[g.simplify(5) for g in got]
    return out

KX=111320*math.cos(math.radians(35.94));KY=110950
xy=lambda p:((p[1]-14.38)*KX,(p[0]-35.94)*KY)
ll=lambda q:(q[1]/KY+35.94,q[0]/KX+14.38)
tracks={k:LineString([xy(p) for p in v]) for k,v in TR.items()}
zone=unary_union([t.buffer(NEAR) for t in tracks.values()]);zp=prep(zone)
close=unary_union([t.buffer(90) for t in tracks.values()]);cp=prep(close)
line=lambda ns:[xy(N[n]) for n in ns if n in N]
parts=lambda g:[] if g.is_empty else [g] if g.geom_type in('LineString','Polygon') else [x for s in g.geoms for x in parts(s)] if hasattr(g,'geoms') else []
code=lambda c:enc([ll(q) for q in c])
out={}
# land: join the coastline ways into rings
coast=[LineString(line(ns)) for ns,t in W.values() if t.get('natural')=='coastline' and len(ns)>1]
rings=[p for p in polygonize(linemerge(coast)) if p.area>400]
land=unary_union(rings);out['land']=[code(r.simplify(2.5).exterior.coords) for r in rings if zp.intersects(r)]
# built-up ground
town=[Polygon(line(ns)).buffer(0) for ns,t in W.values() if t.get('landuse') in('residential','industrial','commercial','retail') and len(ns)>3 and ns[0]==ns[-1]]
town=unary_union([t for t in town if t.area>300]).buffer(8).buffer(-8).intersection(zone)
out['town']=[[code(r.coords) for r in [p.exterior,*[i for i in p.interiors if Polygon(i).area>1500]]] for p in parts(town.simplify(5)) if p.area>600]
# water worth drawing
wet=[Polygon(line(ns)).buffer(0) for ns,t in W.values() if (t.get('natural')=='water' or t.get('landuse')=='salt_pond') and len(ns)>3 and ns[0]==ns[-1]]
out['water']=[code(p.simplify(2).exterior.coords) for w in wet for p in parts(w) if p.area>400 and zp.intersects(p)]
sand=[Polygon(line(ns)).buffer(0) for ns,t in W.values() if t.get('natural') in('beach','sand') and len(ns)>3 and ns[0]==ns[-1]]
out['sand']=[code(p.simplify(2).exterior.coords) for w in sand for p in parts(w) if p.area>200 and zp.intersects(p)]
KIND={'trunk':'big','trunk_link':'big','primary':'big','primary_link':'big','secondary':'big','secondary_link':'big','tertiary':'mid','tertiary_link':'mid','unclassified':'road','residential':'road','living_street':'road','pedestrian':'road','road':'road','service':'lane','track':'track','path':'path','footway':'path','steps':'path','bridleway':'path'}
ways=collections.defaultdict(list)
for ns,t in W.values():
    k=KIND.get(t.get('highway'))
    if not k or t.get('area')=='yes' or len(ns)<2: continue
    if k=='lane' and (t.get('service') in('parking_aisle','driveway') or t.get('access') in('private','no')): continue
    if t.get('footway') in('crossing','sidewalk','traffic_island'): continue
    c=line(ns)
    if len(c)<2: continue
    g=LineString(c)
    if zp.intersects(g): ways[k]+=parts(g.intersection(zone) if not zp.contains(g) else g)
    if t.get('access') in('private','no') and k in('track','path') and t.get('foot') not in('yes','designated','permissive'): pass
for k in('big','mid','road','lane','track','path'):
    m=parts(linemerge(ways[k])) if ways[k] else []
    out[k]=[code(g.simplify(2).coords) for g in m if g.length>(25 if k in('lane','path') else 12)]
cl=[LineString(line(ns)) for ns,t in W.values() if t.get('natural')=='cliff' and len(line(ns))>1]
out['cliff']=[code(g.simplify(2).coords) for c in cl for g in parts(c.intersection(zone)) if g.length>10]
wall=[LineString(line(ns)) for ns,t in W.values() if t.get('barrier') in('wall','city_wall','retaining_wall') and len(line(ns))>1]
out['wall']=[code(g.simplify(2).coords) for g in parts(linemerge([p for c in wall if cp.intersects(c) for p in parts(c.intersection(close))])) if g.length>15]
stream=[LineString(line(ns)) for ns,t in W.values() if t.get('waterway') in('stream','river') and len(line(ns))>1]
out['stream']=[code(g.simplify(3).coords) for c in stream for g in parts(c.intersection(zone)) if g.length>20]
bl=[Polygon(line(ns)).buffer(0) for ns,t in W.values() if 'building' in t and len(ns)>3 and ns[0]==ns[-1] and len(line(ns))>3]
b2=[p for g in bl for p in parts(g) if p.area>25 and cp.intersects(p)]
out['house']=[code(p.simplify(1.5).exterior.coords) for p in b2]

# heights
hl=height_lines(np.load(sys.argv[2]),zone,land,xy,parts)
out['height']=[[h,[code(g.coords) for g in v]] for h,v in hl.items() if v]
# official falling-rock areas: the corners are joined up, and a little is added so a thin strip still shows
PLAIN={'Il-Punta ta\' l-Aħrax to Daħlet ix-Xilep':'L-Aħrax','Rdum il-Ħmar, Mellieħa Bay':'Rdum il-Ħmar','Rdum il-Bies, St Paul\'s Bay':'Rdum il-Bies','L-Imġiebaħ':'Mġiebaħ','Il-Ġnejna i':'Ġnejna','Il-Ġnejna to Qarraba ii':'Ġnejna','Il-Punta taż-Żonqor':'Żonqor','Golf l-Abjad, Żabbar':'Golf l-Abjad','Dawret ix-Xatt, Xgħajra':'Xgħajra','Il-Munxar, inner':'Munxar','Munxar Window':'Munxar','Il-Munxar':'Munxar'}
def area(pts):
    q=[xy(p) for p in pts]
    return Point(q[0]).buffer(45) if len(q)==1 else LineString(q).buffer(9) if len(q)==2 else Polygon(q).convex_hull.buffer(7)
RISK=[(PLAIN.get(n,n).replace("'",'’'),area(p),LineString([xy(q) for q in p]) if len(p)>1 else Point(xy(p[0])).buffer(45)) for n,p in Z]
out['risk']=[[n,code(a.simplify(1.5).exterior.coords)] for n,a,l in RISK if zp.intersects(a)]
# names
ART=re.compile(r"^(Il|L|In|Ir|Is|It|Ix|Iż|Id|Iċ|Iz)[- ]+",re.I)
TOWN={'Wied il-Għajn':'Marsaskala','Ħal Għargħur':'Għargħur',"Ta' Sannat":'Sannat','Ir-Rabat':'Rabat','L-Imdina':'Mdina','Ix-Xemxija':'Xemxija','Il-Wardija':'Wardija','Il-Qbajjar':'Qbajjar'}
def town_name(n):
    if n in TOWN: return TOWN[n]
    n=ART.sub('',n);return re.sub(r'^Im(?=[^aeiou])','M',n)
SKIP=re.compile(r'dive site|patrol boat|^MV |ballroom|ladder|klawdin|gorgun|sundial|mapserver|survey|statue|monument|billinghurst|underwater|palm beach|mosaic|memories|bastion|hunters|lovers|gaia|wild camp|scout|collapsed|imperial|dar tal-|kumpless|parish|parrokkjali|cathedral|katidral|kolleġġjata|oratory|not access|magħluq|toilet|paceville',re.I)
SKIP2=re.compile(r'^20$|abandoned|betleħem|trips$|^bow$|casa bernard|cave of wheat|coral garden|domus romana|dragonara|granary|latnija|widna$|sasuna|bidwin|^MT |view of the|mediterraneo|climbing|nativity|palazzo|pilgrim|sagra familja|catacombs$|katakombi|floor mill|^view on|viewing point|^bay view|wied diegu|bassasa|weathervane|world war|xerri|ninu|eroded|zammittello|standing stone|qassisu$|għejżu|resort|fougasse|^aqueduct|feddej|underground|cave dwelling|roman bath|cliff face|blue lagoon rock|end rock|secluded|weid |qammiegħ|xrobb l-għagin$|bronze age|carved rocks|punic tomb|neolithic tomb|qabar|windrose|annunciation church|kapella san bert',re.I)
NICE={'Cart Ruts':'Cart ruts','Phoenician Cart Ruts':'Cart ruts','Il Maqluba':'Maqluba','Il-Maqluba':'Maqluba','Il-Maqluba Sinkhole':'Maqluba','Fort Madalena':'Fort Madliena','Forti San Leonardu':'Fort San Leonardo','Il-Palazz ta’ Selmun':'Selmun Palace','It-Tempji tal-Imnajdra':'Mnajdra','It-Tempji ta’ Ħaġar Qim':'Ħaġar Qim','It-Tempji ta’ Skorba':'Skorba temple','It-Torri l-Abjad':'White Tower','It-Torri ta’ Għajn Tuffieħa':'Għajn Tuffieħa Tower','It-Torri ta’ Xrobb l-Għaġin':'Xrobb l-Għaġin Tower','Torri tal-Madliena':'Madliena Tower','Torri tal-Wardija':'Wardija Tower','Torri tal-Ħamrija':'Ħamrija Tower','Torri tas-Santi':'Santi Tower','Torri tax-Xlendi':'Xlendi Tower','Torri ta’ Lippija':'Lippija Tower','Torri ta’ San Ġorġ':'St George’s Tower','Torri ta’ Triq il-Wiesgħa':'Triq il-Wiesgħa Tower','Torri ta’ Xutu':'Xutu Tower','Torri t’ Għajn Ħadid':'Għajn Ħadid Tower','Saint Mary Tower':'Santa Marija Tower','Saint Mary’s Gun Battery':'Santa Marija Battery','Mġarr ix-Xini Coastal Tower':'Mġarr ix-Xini Tower','Tal-Mixta Cave':'Mixta Cave','Cliffs of Ta’ Cenc':'Ta’ Ċenċ cliffs','Sannat Cliffs':'Ta’ Ċenċ cliffs','Ta’ Ċenċ Cliff':'Ta’ Ċenċ cliffs','Dingli Cliffs Viewpoint':'Dingli Cliffs','Taħt il-Ħnejja':'Blue Grotto','Ta’ Ħaġrat Temple':'Ta’ Ħaġrat temple','Ta’ Ħaġrat Temples':'Ta’ Ħaġrat temple','Wied il Mielaħ Window':'Wied il-Mielaħ Window','Imgiebah Bay':'Mġiebaħ Bay','St Thomas’ Bay':'St Thomas Bay','St Paul’s Island':'St Paul’s Islands','Blata il-Bajda':'Blata l-Bajda','Fomm ir-Riħ Bay':'Fomm ir-Riħ','Santa Maria Bay':'Santa Marija Bay','kappella ta’ St. Nikola':'St Nicholas Chapel','Ġgantija Temples':'Ġgantija','Kappella tal-Lunzjata':'Lunzjata chapel','Il-Ponta ta’ San Dmitri':'San Dimitri Point','Il-Bajja tar-Ramla l-Ħamra':'Ramla Bay','Ir-Ramla l-Ħamra':'Ramla Bay','Rdum il-Bież':'Rdum il-Bies','Il-Bajja tal-Armier':'Armier Bay'}
def centre(ns):
    l=line(ns);return Polygon(l).buffer(0).representative_point().coords[0] if len(l)>3 and ns[0]==ns[-1] and Polygon(l).buffer(0).area>0 else l[len(l)//2]
items=[(xy(N[n]),t) for n,t in T.items() if n in N]+[(centre(ns),t) for ns,t in W.values() if (t.get('name') or t.get('amenity')=='drinking_water') and len(line(ns))>1]
ends=unary_union([Point(t.coords[i]).buffer(330) for t in tracks.values() for i in(0,-1)]);ep=prep(ends)
wide=unary_union([t.buffer(420) for t in tracks.values()]);wp=prep(wide)
def kind(t):
    n=t.get('name') or '';en=t.get('name:en') or ''
    if t.get('amenity')=='drinking_water': return 'tap',''
    if t.get('amenity')=='toilets' : return 'wc',''
    if not n or SKIP.search(n) or SKIP.search(en): return None
    p=t.get('place')
    if p in('town','village','hamlet','suburb'): return 'town',town_name(n)
    if t.get('highway')=='bus_stop': return 'bus',n.split(' - ')[-1]
    if p in('locality','neighbourhood'): return 'field',n
    if p in('islet',): return 'sea',en or n
    a=t.get('natural')
    if a in('bay','beach'): return 'sea',en or n
    if a=='cape': return 'sea',n
    if a=='peak': return 'top',n
    if a=='cave_entrance': return 'site',en or n
    if a=='cliff': return 'field',n
    if a=='valley': return 'field',n
    h=t.get('historic')
    if h in('tower','fort','castle','ruins','archaeological_site') or t.get('man_made') in('tower','lighthouse'):
        if n.lower()=='radar': return None
        n={'Delimara':'Lighthouse','Gordan':'Lighthouse'}.get(n,n)
        return 'site',(en or n).split(' / ')[0]
    if t.get('tourism') in('viewpoint','attraction'): return 'site',en or n
    if t.get('building') in('chapel',) or t.get('amenity')=='place_of_worship' and re.search('kappella|chapel',n+en,re.I): return 'site',en or n
    return None
names=[];seen=[]
order={'town':0,'sea':1,'site':2,'top':3,'field':4,'bus':5,'tap':6,'wc':7}
found=[]
for p,t in items:
    k=kind(t)
    if not k: continue
    q=Point(p)
    if k[0]=='bus' and not ep.contains(q): continue
    if k[0] in('tap','wc') and not wp.contains(q): continue
    if k[0] in('site','field','top') and not wp.contains(q): continue
    if not zp.contains(q): continue
    txt=re.sub(r"\s*\(.*?\)\s*",' ',k[1]).strip().replace("'",'’');txt=re.sub(r'\s+',' ',txt)
    txt=NICE.get(txt,txt);txt=re.sub(r'^(Saint|St\.) ','St ',txt).replace(' of Saint ',' of St ').replace(' of St. ',' of St ');txt=NICE.get(txt,txt)
    if k[0] not in('tap','wc') and (not txt or len(txt)>30 or k[0]!='bus' and SKIP2.search(txt)): continue
    found.append((order[k[0]],k[0],txt,p))
found.sort(key=lambda f:(f[0],f[2]))
for o,k,txt,p in found:
    gap=40 if k=='bus' else 60 if k in('tap','wc') else 400 if k=='field' else 260
    if any((n==txt and math.hypot(p[0]-q[0],p[1]-q[1])<(90 if k=='bus' else 1500)) or (kk==k and k in('tap','wc') and math.hypot(p[0]-q[0],p[1]-q[1])<gap) for kk,n,q in seen): continue
    seen.append((k,txt,p));a,b=ll(p);names.append([round(a,5),round(b,5),k,txt])
out['name']=names
OUT=Path(__file__).resolve().parent.parent/'map.json'
OUT.write_text(json.dumps(out,separators=(',',':'),ensure_ascii=False),encoding='utf-8');print(OUT.stat().st_size//1024,'KB')
# where each hike passes an official area, in km along the track
dist=lambda a,b:math.hypot((a[0]-b[0])*110.95,(a[1]-b[1])*math.cos(math.radians((a[0]+b[0])/2))*111.32)
def cum(p):
    c=[0]
    for a,b in zip(p,p[1:]): c.append(c[-1]+dist(a,b))
    return c
zs={}
for k,v in TR.items():
    c=cum(v);g=[xy(p) for p in v];L=c[-1];rows=[]
    for n,a,l in RISK:
        inn=[];step=10;tot=tracks[k].length
        for s in range(0,int(tot),step):
            if tracks[k].interpolate(s).distance(a)<=80: inn.append(s)
        if not inn: continue
        runs=[[inn[0],inn[0]]]
        for s in inn[1:]:
            if s-runs[-1][1]>150: runs.append([s,s])
            else: runs[-1][1]=s
        for x,y in runs: rows.append([round(x/tot*L,2),round(y/tot*L,2),n,round(min(tracks[k].interpolate(s).distance(a) for s in inn if x<=s<=y))])
    rows.sort();one=[]
    for r in rows:
        if one and one[-1][2]==r[2] and r[0]-one[-1][1]<.3: one[-1][1]=max(one[-1][1],r[1]);one[-1][3]=min(one[-1][3],r[3])
        else: one.append(r)
    if one: zs[k]=one
for k,r in zs.items(): print(k,r)
