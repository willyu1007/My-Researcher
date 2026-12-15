"""Constructed format exercise. No sampled texts and no reader or selector simulation."""
from copy import deepcopy

SCENARIOS = ('extent','year','alternatives','one_Q','cut','left_only','right_only','neither')


def build(h, mode):
    if h not in (2,3,4) or mode not in SCENARIOS:
        raise ValueError('unknown exercise')
    steps, pool, base = [],{},[]
    def ref(p, text, f='body', last=False):
        src=pool[p][f]
        i=(src.rindex if last else src.index)(text)
        return [p,f,i,i+len(text),text]
    for j in range(1,h):
        p=str(j)
        start, end=f'Unit{j}',f'Unit{j+1}'
        body=f'{start} registers through {end}.'
        pool[p]=dict(title='File '+p,body=body)
        steps.append('Registry for '+(start if j==1 else f'#{j-1}')+'?')
        pins=dict(subject=[ref(p,start)],relation=[ref(p,'registers through')],scope=[],value=ref(p,end))
        base.append(dict(step=j,accepted=[dict(pins=pins,refs=[ref(p,body)])],incompatible=[]))
    p=str(h)
    steps.append(f'Rate at #{h-1} in 2002?')
    short='The rate in 2002 was 4%.'
    extra=' Registry report signed.'
    if mode=='alternatives':
        extra=' The same rate in 2002 was 4%.'
    else:
        extra+=' The rate in 2003 was 7%.'
    if mode=='year':
        extra+=' The rate in 2004 was 4%.'
    body=short+extra
    pool[p]=dict(title='Unit'+p,body=body)
    for j in range(h+1,21):
        pool[str(j)]=dict(title='Form '+str(j),body=f'Item {j} is a blank form.')
    c=dict(id=f'fixture-{h}-{mode}',pool=pool,steps=steps,question=steps[-1])
    title=ref(p,'Unit'+p,'title')
    def entry(year='2002',value='4%',last=False):
        i=body.rindex(year) if last else body.index(year)
        j=body.rindex('rate',0,i)
        k=body.index(value,i)
        anchors=dict(subject=[title],relation=[[p,'body',j,j+4,'rate']],
                     scope=[[p,'body',i,i+4,year]],value=[p,'body',k,k+2,value])
        return dict(pins=anchors,refs=[title,ref(p,body)])

    def extract(role):
        a=entry()
        if mode=='extent' and role=='left':
            a['refs']=[title,ref(p,short)]
        if mode=='cut' and role=='left':
            i=body.index('%')
            a['refs']=[title,[p,'body',0,i,body[:i]],[p,'body',i,len(body),body[i:]]]
        if mode=='year' and role=='right':
            # Deliberately point to the identical displayed value at a wrong occurrence.
            a['pins']['value']=entry('2004')['pins']['value']
        valid=[a]
        if mode=='alternatives':
            if role=='right':
                valid=[entry(last=True)]
            elif role=='common':
                valid.append(entry(last=True))
        conflict=mode!='alternatives' and not (mode=='one_Q' and role=='right')
        options=[entry('2003','7%')] if conflict else []
        t='qualified' if conflict else 'supported_only'
        if mode=='left_only' and role=='right':
            t='missing'
        if mode=='right_only' and role=='left':
            t='ambiguous'
        if mode=='neither':
            t={'left':'inapplicable_only','right':'missing','common':'unresolved'}[role]
        if mode=='right_only' and role=='common':
            t='ambiguous'
        complete=t in ('qualified','supported_only')
        groups=deepcopy(base)+[dict(step=h,accepted=valid,incompatible=options)]
        return dict(id=c['id'],tier=t,ref=dict(id=c['id'],groups=groups) if complete else None)
    return c,extract('left'),extract('right'),extract('common')
