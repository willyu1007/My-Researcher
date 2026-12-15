from copy import deepcopy
from unittest import TestCase
from verify_numeric import validate
from finite_rate import slates
from rate_family import collection


class TestNumericArchive(TestCase):
    def test_portable(self):
        z=slates([[[{0}],[{1}]],[[{2}],[{3}]]],range(4))
        w=slates([[[{0}],[]], [[],[]] ],range(4))
        packet=collection([dict(qualified=False,authored=(z,True),dual=(w,False))])
        n=validate(packet)
        self.assertEqual(n['jobs'],12)
        self.assertGreater(n['impossible'],0)
        for i,table in enumerate(packet['problems']):
            for k,v in table['solutions'].items():
                broken=deepcopy(packet)
                record=broken['problems'][i]['solutions'][k]
                if v['status']=='zero':
                    record['joint'][0][0]="3/2"
                if v['status']=='positive':
                    record['scale'][0]='700'
                if v['status']=='impossible':
                    record['separator']=[0,0]
                with self.assertRaises(ValueError):
                    validate(broken)

    def test_three_cycles(self):
        a=slates([[[{2*i}],[{2*i+1}]] for i in range(3)],range(6))
        packet=collection([dict(qualified=True,authored=(a,True),dual=(a,True))])
        self.assertEqual(validate(packet)['jobs'],10)
