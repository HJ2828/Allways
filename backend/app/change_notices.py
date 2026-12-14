"""Change checkpoint evaluation and authenticated display receipts."""
import base64
import hashlib
import hmac
import json
from datetime import timedelta
from math import sqrt
from statistics import mean, stdev
from uuid import NAMESPACE_URL, UUID, uuid5
from zoneinfo import ZoneInfo

from fastapi import Response
from psycopg.types.json import Jsonb
from pydantic import Field

from . import sentences
from .auth import AccessError
from .change_decision import Usual, binomial_usual, candidates, temporary_candidates
from .config import settings
from .db import Conn
from .intake import Int, Input, Utc
from .participant_access import AuthorizedParticipant, router

PATH = "/api/participants/{participant_id}"
SEOUL = ZoneInfo("Asia/Seoul")
CHECKPOINT = 20
MIN_PER_SIDE = 40
MAX_NOTICES = 2


class Evaluate(Input):
    client_session_id: UUID
    checkpoint_step_count: Int


class Display(Input):
    notice_ref: str = Field(min_length=1, max_length=2048)
    shown_at: Utc


def key():
    secret = settings.change_notice_secret.encode()
    if len(secret) < 32:
        raise AccessError(503, "contract_pending", "Change receipt signing is unavailable.")
    return secret


def sign(payload):
    message = json.dumps(payload, sort_keys=True, separators=(",", ":")).encode()
    return base64.urlsafe_b64encode(message + hmac.digest(key(), message, "sha256")).decode()


def verify(reference):
    secret = key()
    try:
        signed = base64.b64decode(reference, altchars=b"-_", validate=True)
        message, signature = signed[:-32], signed[-32:]
        if not hmac.compare_digest(signature, hmac.digest(secret, message, "sha256")):
            raise ValueError
        return json.loads(message)
    except (ValueError, UnicodeError):
        raise AccessError(422, "invalid_notice_ref", "The display receipt is invalid.") from None


def snapshot(rows):
    result = {}
    for side in ("L", "R"):
        values = [r["stance_ms"] for r in rows if r["side"] == side and r["stance_ms"] is not None]
        if len(values) >= MIN_PER_SIDE:
            result["stance_ms",side] = mean(values)
    l, r = result.get(("stance_ms","L")), result.get(("stance_ms","R"))
    if l is not None and r is not None and l+r:
        result["stance_asym_pct","B"] = abs(200*(l-r)/(l+r))
    strides = [row["stride_ms"] for row in rows if row["stride_ms"] is not None]
    if len(strides) >= 2*MIN_PER_SIDE:
        result["cadence","B"] = mean(120000/n for n in strides)
        result["cycle_cv","B"] = 100*stdev(strides)/mean(strides)
    strikes = [row["strike_type"] for row in rows if row["strike_type"] is not None]
    if len(strikes) >= 2*MIN_PER_SIDE:
        result["heel_strike_pct","B"] = 100*strikes.count("heel")/len(strikes)
    return result


def strike_count(rows):
    return sum(row["strike_type"] is not None for row in rows)


def temporary_baseline(conn, participant):
    """Active 내 걸음 as the temporary usual (FR-AD-205/502): left-right difference and rhythm CV only."""
    rows = conn.execute(
        """SELECT b.baseline_id,m.metric,m.side,m.n,m.sum_value,m.sumsq_value
           FROM public.baselines b JOIN public.baseline_metrics m USING(baseline_id)
           WHERE b.participant_id=%s AND b.is_active AND m.metric IN ('stance_ms','stride_ms')""",
        (participant.participant_id,),
    ).fetchall()
    if not rows:
        return None, {}
    bid = rows[0]["baseline_id"]
    stance = {r["side"]: r["sum_value"]/r["n"] for r in rows if r["metric"] == "stance_ms" and r["n"]}
    values = {}
    l, r = stance.get("L"), stance.get("R")
    if l is not None and r is not None and l + r:
        values["stance_asym_pct","B"] = abs(200*(l-r)/(l+r))
    n = sum(r["n"] for r in rows if r["metric"] == "stride_ms")
    s = sum(r["sum_value"] for r in rows if r["metric"] == "stride_ms")
    q = sum(r["sumsq_value"] for r in rows if r["metric"] == "stride_ms")
    if n >= 2 and s:
        variance = max(q - s*s/n, 0.0)/(n-1)
        values["cycle_cv","B"] = 100*sqrt(variance)/(s/n)
    return bid, values


def shown_metrics(conn, participant, session_id, day):
    return conn.execute(
        """SELECT n.session_id,n.metric,n.side FROM public.change_notices n
           JOIN public.sessions s USING(session_id)
           WHERE n.participant_id=%s AND s.participant_id=n.participant_id AND s.source=%s
             AND (n.session_id=%s OR (n.shown_at AT TIME ZONE 'Asia/Seoul')::date=%s)""",
        (participant.participant_id,participant.source,session_id,day),
    ).fetchall()


@router.post(PATH + "/change/evaluate")
def evaluate(body: Evaluate, participant: AuthorizedParticipant, conn: Conn, response: Response) -> dict:
    response.headers["Cache-Control"] = "no-store"
    key()
    if participant.participant_type == "visitor":
        raise AccessError(403, "notice_unavailable", "Automatic changes are unavailable for this participant.")
    n = body.checkpoint_step_count
    if not n or n % CHECKPOINT:
        raise AccessError(422, "invalid_checkpoint", "The checkpoint is outside the evaluation interval.")
    session = conn.execute(
        """SELECT session_id FROM public.sessions
           WHERE participant_id=%s AND source=%s AND measurement_context='daily_walk' AND client_session_id=%s""",
        (participant.participant_id,participant.source,body.client_session_id),
    ).fetchone()
    if not session:
        raise AccessError(404, "session_not_found", "The walking session is unavailable.")
    sid = session["session_id"]
    if n < 2*MIN_PER_SIDE + CHECKPOINT:
        return {"status":"collecting","notices":[]}
    rows = conn.execute(
        """SELECT side,stance_ms,stride_ms,strike_type,contact_at FROM public.steps
           WHERE session_id=%s AND is_valid ORDER BY step_id LIMIT %s""",
        (sid,n),
    ).fetchall()
    if len(rows) != n:
        raise AccessError(409, "checkpoint_unavailable", "The checkpoint data has not arrived.")
    day = rows[-1]["contact_at"].astimezone(SEOUL).date()
    previous = rows[:-CHECKPOINT]
    if any(row["contact_at"].astimezone(SEOUL).date() != day for row in rows):
        raise AccessError(422, "invalid_checkpoint", "A checkpoint must stay within one Seoul date.")
    if any(sum(row["side"] == side for row in previous) < MIN_PER_SIDE for side in ("L","R")):
        return {"status":"collecting","notices":[]}
    usual = {
        (row["metric"],row["side"]):Usual(row["mean_value"],row["sd_value"],row["day_count"],row["observation_unit"])
        for row in conn.execute("SELECT * FROM public.usual_3days(%s,%s,%s)",
                                (participant.participant_id,day,participant.source))
    }
    prior, current = snapshot(previous),snapshot(rows)
    shown = shown_metrics(conn,participant,sid,day)
    existing = frozenset((entry["metric"],entry["side"]) for entry in shown)
    remaining = MAX_NOTICES-sum(entry["session_id"]==sid for entry in shown)
    full = any(history.days==3 and history.sd is not None for history in usual.values())
    baseline_id = None
    if full:
        mode = "usual"
        heel = ("heel_strike_pct","B")
        if heel in usual:
            usual[heel] = binomial_usual(usual[heel], strike_count(rows))
        picked = candidates(prior,current,usual,shown=existing,remaining=remaining)
        reference = {key:(value.mean,value.sd) for key,value in usual.items()}
    else:
        # FR-AD-502 (approved 2026-12-14): fewer than three usual days -> temporary usual.
        mode = "temporary"
        baseline_id, values = temporary_baseline(conn,participant)
        if not values:
            return {"status":"insufficient","baseline_mode":mode,"notices":[]}
        picked = temporary_candidates(prior,current,values,shown=existing,remaining=remaining)
        reference = {key:(value,None) for key,value in values.items()}
    now = conn.execute("SELECT statement_timestamp() AS now").fetchone()["now"]
    output = []
    for choice in picked:
        metric, side = choice.key
        usual_mean, usual_sd = reference[choice.key]
        receipt = {
            "p":participant.pseudonym,"source":participant.source,"sid":sid,"n":n,"day":day.isoformat(),
            "metric":metric,"side":side,"mean":usual_mean,"sd":usual_sd,"value":current[choice.key],
            "limit":choice.threshold,"version":settings.rules["version"],"issued":int(now.timestamp()),
            "mode":mode,"bid":baseline_id,
        }
        phrase = {"stance_asym_pct":"contact_asymmetry_percent","cycle_cv":"step_interval_variation_percent",
                  "cadence":"steps_per_minute","heel_strike_pct":"heel_strike_percent"}.get(metric)
        message = sentences.change_sentence(phrase,choice.direction,"\ud3c9\uc18c") if phrase and metric != "stance_asym_pct" else sentences.SAFE_FALLBACK
        output.append({"notice_ref":sign(receipt),"metric":metric,"side":side,"message":message})
    return {"status":"changed" if output else "similar","baseline_mode":mode,"notices":output}


@router.post(PATH + "/change-notices", status_code=204)
def record_display(body: Display, participant: AuthorizedParticipant, conn: Conn) -> Response:
    if participant.participant_type == "visitor":
        raise AccessError(403, "notice_unavailable", "Automatic changes are unavailable for this participant.")
    received = verify(body.notice_ref)
    if received["p"] != participant.pseudonym or received["source"] != participant.source:
        raise AccessError(404, "notice_unavailable", "The display receipt is unavailable.")
    sid, metric, side = received["sid"],received["metric"],received["side"]
    saved = conn.execute(
        "SELECT 1 FROM public.change_notices WHERE participant_id=%s AND session_id=%s AND metric=%s AND side=%s",
        (participant.participant_id,sid,metric,side),
    ).fetchone()
    if saved:
        return Response(status_code=204,headers={"Cache-Control":"no-store"})
    now = conn.execute("SELECT statement_timestamp() AS now").fetchone()["now"]
    day = body.shown_at.astimezone(SEOUL).date()
    if (day.isoformat()!=received["day"] or body.shown_at>now
            or body.shown_at.timestamp()<received["issued"]
            or now.timestamp()-received["issued"]>900):
        raise AccessError(409, "notice_receipt_expired", "The display receipt is outside its allowed interval.")
    shown = shown_metrics(conn,participant,sid,day)
    if (sum(entry["session_id"]==sid for entry in shown)>=MAX_NOTICES
            or any((entry["metric"],entry["side"])==(metric,side) for entry in shown)):
        raise AccessError(409, "notice_limit_reached", "The display limit has been reached.")
    temporary = received.get("mode") == "temporary"
    conn.execute(
        """INSERT INTO public.change_notices(participant_id,session_id,metric,side,usual_value,
             current_value,usual_sd,threshold_value,baseline_id,usual_from,usual_to,usual_day_count,
             rule_version,shown_at)
           VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)""",
        (participant.participant_id,sid,metric,side,received["mean"],received["value"],received["sd"],
         received["limit"],received.get("bid") if temporary else None,
         None if temporary else day-timedelta(days=3),None if temporary else day-timedelta(days=1),
         0 if temporary else 3,received["version"],body.shown_at),
    )
    reference = uuid5(NAMESPACE_URL,f"allways:notice:{sid}:{metric}:{side}")
    conn.execute(
        """INSERT INTO public.events(client_event_id,participant_id,session_id,event_type,occurred_at,detail)
           VALUES (%s,%s,%s,'change_notice',%s,%s)""",
        (reference,participant.participant_id,sid,body.shown_at,Jsonb({"checkpoint_step_count":received["n"]})),
    )
    return Response(status_code=204,headers={"Cache-Control":"no-store"})
