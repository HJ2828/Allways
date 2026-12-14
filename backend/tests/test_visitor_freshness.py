from datetime import datetime, timedelta, timezone

import pytest

from app.auth import AccessError
from app.participant_lifecycle import require_fresh_visitor


@pytest.mark.parametrize(("age", "allowed"), [
    (timedelta(0), True),
    (timedelta(minutes=15, microseconds=-1), True),
    (timedelta(minutes=15), False),
    (timedelta(minutes=15, microseconds=1), False),
    (timedelta(microseconds=-1), False),
    (timedelta(hours=-6), False),
    (timedelta(hours=168), False),
    (None, False),
])
def test_registration_freshness_with_verified_provider_timestamp(age, allowed):
    now = datetime(2026, 12, 14, tzinfo=timezone.utc)
    created_at = None if age is None else now - age
    if allowed:
        require_fresh_visitor(created_at, now)
    else:
        with pytest.raises(AccessError) as exc:
            require_fresh_visitor(created_at, now)
        assert exc.value.code == "fresh_session_required"


def test_timezone_missing_is_rejected():
    now = datetime(2026, 12, 14, tzinfo=timezone.utc)
    with pytest.raises(AccessError):
        require_fresh_visitor(now.replace(tzinfo=None), now)
