"""Theoretical signal rays. Floating diagnostics, never the strict witness oracle."""
from functools import lru_cache
from math import exp,log,log1p,expm1,tanh,sqrt,isfinite,inf


def ls(z):
    if z<=0: return -inf
    return z+log(-expm1(-2*z))-log(2)


def lc(z):
    return abs(z)+log1p(exp(-2*abs(z)))-log(2)


def coth(z):
    return 1/tanh(z)


def divide(l,r,pred):
    """Last 'true' point of a bracketed monotone predicate."""
    for _ in range(68):
        x=(l+r)/2
        if x==l or x==r: break
        if pred(x): l=x
        else: r=x
    return l


class Ray:
    def __init__(self,m,q):
        if not (isfinite(m) and 1<=m and abs(q)<=m): raise ValueError("shape")
        self.m,self.q=m,q
        self.a,self.b=3-m,3+m
        self.f,self.g=(m-1)/2,(m+1)/2

    def cap(self):
        return 1/max(1+self.m-self.q,self.m+self.q-1,1-self.m+self.q)

    def law(self,d):
        if not 0<=d<=self.cap()+1e-14: raise ValueError("infeasible scale")
        return [max(0.,(1+d*(s+self.m*t+self.q*s*t))/4)
                for s in (1,-1) for t in (1,-1)]

    def score(self,s,t):
        if t==s==0: return log(self.a*self.g/(self.b*self.f))
        m=ls(self.g*t)-ls(self.f*t) if t else log(self.g/self.f)
        return ls(self.a*s-self.f*t)-ls(self.b*s+self.g*t)-2*self.q*s+m

    def diff(self,s,t):
        u=self.a*s-self.f*t
        if u<=0: return inf
        return -2*self.q+self.a*coth(u)-self.b*coth(self.b*s+self.g*t)

    def derivatives(self,s,t):
        a=self.a*s-self.f*t
        b=self.b*s+self.g*t
        return (self.diff(s,t),
                -self.f*(coth(a)+coth(self.f*t))+self.g*(coth(self.g*t)-coth(b)),
                -(self.a*exp(-ls(a)))**2+(self.b*exp(-ls(b)))**2)

    def peak(self,t):
        if not t and self.q>=0: return 0.
        left=self.f*t/self.a
        right=left+1
        while self.diff(right,t)>0: right*=2
        return divide(left,right,lambda x:self.diff(x,t)>0)

    def cut(self,s,t):
        """Return the critical d for AM/BM and the partial derivative in s."""
        if not s: return inf,-inf
        v=self.m*(s+t)
        p=3+self.q
        q=3-self.q
        x,y=v+lc(p*s),-v+lc(q*s)
        z=max(x,y)
        w,r=exp(x-z),exp(y-z)
        L=z+log(w+r)-log(2)-lc(self.m*t)
        slope=(w*(self.m+p*tanh(p*s))+r*(-self.m+q*tanh(q*s)))/(w+r)
        if L<=0: return inf,-inf
        return s/L,(L-s*slope)/L**2

    @lru_cache(maxsize=512)
    def point(self):
        if not 1<self.m<3 or self.q<=-self.m: return None
        if self.q>=0:
            if self.m>=sqrt(3): return None
        elif self.score(self.peak(0),0)<=0:
            return None
        cap=log(self.g/self.f)/(self.m-1)
        t=divide(0.,cap,lambda v:self.score(self.peak(v),v)>0)
        s=self.peak(t)
        d,r_s=self.cut(s,t)
        dx,dy,dxx=self.derivatives(s,t)
        a=sqrt(2*dy/dxx)
        return dict(s=s,t=t,d=d,cap=self.cap(),opening=a,width=1/(a*r_s)**2)

    def boundaries(self,t):
        mid=self.peak(t)
        if self.score(mid,t)<=0: raise ValueError("empty row interval")
        right=2*mid+1
        while self.score(right,t)>0: right*=2
        lo=divide(self.f*t/self.a,mid,lambda x:self.score(x,t)<=0)
        hi=divide(mid,right,lambda x:self.score(x,t)>0)
        return lo,hi

    def triple(self,d,t):
        p=self.point()
        if not (p and p["d"]<d<=self.cap() and 0<t<p["t"]):return False
        lo,_=self.boundaries(t)
        return self.cut(lo,t)[0]<d

    def window(self,d):
        if not 0<d<=self.cap(): raise ValueError("invalid scale")
        p=self.point()
        if not p or d<=p["d"]: return None
        return divide(0.,p["t"],lambda t:not self.triple(d,t)),p["t"]
