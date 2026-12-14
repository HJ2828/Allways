import pytest

from app.change_decision import Candidate, Usual, candidates


ASYM = ("stance_asym_pct", "B")
CYCLE = ("cycle_cv", "B")
CADENCE = ("cadence", "B")


@pytest.mark.parametrize(("usual", "previous", "current", "result"), [
    (Usual(10, 0, 3, "day"), 15, 15, [Candidate(ASYM,"up",5)]),
    (Usual(10, 0, 3, "day"), 14.9, 17, []),
    (Usual(10, 0, 3, "day"), 15, 5, []),
    (Usual(10, 4, 3, "day"), 18, 18, [Candidate(ASYM,"up",8)]),
    (Usual(10, None, 3, "day"), 25, 25, []),
    (Usual(10, 0, 2, "day"), 25, 25, []),
    (Usual(10, 0, 3, "step"), 25, 25, []),
    (Usual(10, 0, 3, "day"), None, 25, []),
])
def test_checkpoints(usual,previous,current,result):
    assert candidates({ASYM:previous}, {ASYM:current}, {ASYM:usual}) == result


def test_priority_cap_and_already_shown():
    usual = {ASYM:Usual(10,0,3,"day"), CYCLE:Usual(10,0,3,"day"), CADENCE:Usual(100,0,3,"step")}
    values = {ASYM:15, CYCLE:12, CADENCE:108}
    assert [item.key for item in candidates(values,values,usual)] == [ASYM,CYCLE]
    assert [item.key for item in candidates(values,values,usual,shown=frozenset({ASYM}),remaining=1)] == [CYCLE]
    assert candidates(values,values,usual,remaining=0) == []
