"""No floating-point solver. Every site, cost, inequality and incidence is checked with rationals."""
from fractions import Fraction as Q
from itertools import product


def verify_example():
    a,b=Q(3,2),Q(1,2)
    I=range(4)
    sites=[Q(3+2*i,2) for i in I]
    def check(s,q,d,W):
        assert q[0]==0 and min(s)==2 and max(s)+2==W
        assert all(d[i][i]==0 for i in I)
        for i,j,k in product(I,repeat=3):
            assert d[i][j]>=0 and d[i][j]+d[j][i]<=3
            assert d[i][j]<=d[i][k]+d[k][j]
            assert q[j]-q[i]-s[i]*(j-i)+d[i][j]>=2*abs(j-i)
        def bad(i,t):
            return q[i]+s[i]*(t-sites[i])
        def good(i,t,sign):
            return bad(i,t)+2*sign*(t-sites[i])
        n,J=4,6
        r=n*J+1
        B=[set(range(i*r,(i+1)*r)) for i in I]
        G={}
        for i,sign in product(I,(-1,1)):
            row=set()
            for j in I:
                count=J-int(2*d[i][j])
                assert 0<=count<=J
                row.update(sorted(B[j])[:count])
            start=(n+2*i+int(sign>0))*r
            row.update(range(start,start+r-len(row)))
            G[i,sign]=row
        actions=B+list(G.values())
        assert all(len(t)==r and t-set().union(*(b for b in actions if t is not b)) for t in actions)
        for (i,sign),g in G.items():
            for j in I:
                assert Q(len(g^B[j]),4)==d[i][j]+b*(r-J)
        def gap(t):
            return min(max(good(i,t,sign)+b*(r-J)-bad(j,t)-Q(len(g^B[j]),4)
                           for (i,sign),g in G.items()) for j in I)
        assert [gap(i) for i in range(1,6)]==[1]*5
        assert [gap(t) for t in sites]==[0]*4
    check([2,3,Q(9,2),Q(11,2)],[0,4,Q(13,2),11],
          [[0,0,a,1],[3,0,Q(5,2),3],[a,0,0,2],[b,0,1,0]],Q(15,2))
    check([2,Q(19,6),Q(9,2),Q(17,3)],[0,Q(8,3),Q(13,2),Q(23,2)],
          [[a if i!=j else 0 for j in I] for i in I],Q(23,3))
    return {"budget":25,"eta":"1/4","asymmetric":"15/2","symmetric":"23/3",
            "good_count":8,"bad_count":4}


if __name__=="__main__":
    print(verify_example())
