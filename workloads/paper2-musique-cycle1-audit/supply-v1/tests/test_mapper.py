from unittest import TestCase
from mapper import parse
from mapping import make_decks
import json


class MappingTest(TestCase):
    def test_accepts_decomposition_only_with_bridge(self):
        row={"steps":["The first?","Who leads #1?"],"subject":"#1","relation":"leadership",
             "output":"person","scope":"now","why":"the group is unnamed"}
        self.assertEqual(parse("propose",json.dumps([row]),1),[row])
        self.assertRaises(ValueError,parse,"propose",json.dumps([dict(row,steps=["#2?","one"])]),1)
        self.assertRaises(ValueError,parse,"review",json.dumps([{"vote":"pass","why":"a"}]),1)
        self.assertEqual(parse("review",'[{"vote":"U","why":"unknown"}]',1)[0]["vote"],"U")

    def test_proposer_does_not_expose_chooser(self):
        examples={str(i):dict(title=str(i),question='what?',raw='not-to-reader',stratum='hidden')
                  for i in range(25)}
        books,ids=make_decks(examples,"propose")
        self.assertEqual([len(b) for b in books],[12,12,1])
        self.assertNotIn('hidden',json.dumps(books))
        self.assertNotIn('not-to-reader',json.dumps(books))
        self.assertEqual(set(ids.values()),set(examples))
