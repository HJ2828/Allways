"""v5.3 calibration and baseline writes using measured values only."""
from typing import Literal
from uuid import NAMESPACE_URL, UUID, uuid5

import psycopg
from fastapi import Response
from psycopg.types.json import Jsonb
from pydantic import Field

from .auth import AccessError
from .config import settings
from .db import Conn
from .intake import Input, PositiveInt, Real, Side, Utc, conflict, insert, invalid
from .participant_access import AuthorizedParticipant, router


class Channel(Input):
    side: Side
    channel: Literal["H", "M1", "M5"]
    r_ohm: PositiveInt
    g_zero_us: Real
    g_stand_us: Real | None = None
    g_press_us: Real | None = None


class Check(Input):
    client_check_id: UUID
    check_type: Literal["tiptoe", "heel", "outer"]
    result: Literal["pass", "retry"]
    checked_at: Utc


class Calibration(Input):
    client_calibration_id: UUID
    posture: Literal["standing", "seated"]
    calibrated_at: Utc
    channels: list[Channel] = Field(min_length=6, max_length=6)
    checks: list[Check] = Field(max_length=100)


def calibration_details(conn, row):
    cid = row["calibration_id"]
    result = {key: row[key] for key in ("client_calibration_id", "posture", "calibrated_at")}
    result["channels"] = conn.execute(
        """SELECT side,channel,r_ohm,g_zero_us,g_stand_us,g_press_us
           FROM public.calibration_channels WHERE calibration_id=%s ORDER BY side,channel""", (cid,),
    ).fetchall()
    result["checks"] = conn.execute(
        """SELECT client_check_id,check_type,result,checked_at
           FROM public.calibration_checks WHERE calibration_id=%s ORDER BY client_check_id""", (cid,),
    ).fetchall()
    return result


@router.post("/api/participants/{participant_id}/calibrations", status_code=201)
def save_calibration(body: Calibration, participant: AuthorizedParticipant, conn: Conn, response: Response):
    response.headers["Cache-Control"] = "no-store"
    if participant.participant_type == "visitor" or len({(x.side,x.channel) for x in body.channels}) != 6:
        raise invalid()
    if len({x.client_check_id for x in body.checks}) != len(body.checks):
        raise invalid()
    if body.posture == "seated" and any(
        c.g_press_us is None or c.g_press_us <= c.g_zero_us for c in body.channels
    ):
        raise invalid()
    values = body.model_dump(exclude={"channels", "checks"})
    try:
        row = insert(conn,"calibrations", values | {"participant_id":participant.participant_id},
                     ("client_calibration_id",), "calibration_id")
        if not row:
            existing = conn.execute(
                """SELECT * FROM public.calibrations WHERE client_calibration_id=%s AND participant_id=%s""",
                (body.client_calibration_id, participant.participant_id),
            ).fetchone()
            if not existing:
                raise AccessError(404, "reference_not_found", "보정 기록을 찾을 수 없습니다.")
            expected = values | {
                "channels": sorted([c.model_dump() for c in body.channels], key=lambda c: (c["side"],c["channel"])),
                "checks": sorted([c.model_dump() for c in body.checks], key=lambda c: c["client_check_id"]),
            }
            if calibration_details(conn, existing) != expected:
                raise conflict()
            response.status_code = 200
            return {"id":body.client_calibration_id,"duplicate":True}
        cid = row["calibration_id"]
        for channel in body.channels:
            c = channel.model_dump()
            conn.execute(
                """INSERT INTO public.calibration_channels
                   (calibration_id,side,channel,r_ohm,g_zero_us,g_stand_us,g_press_us)
                   VALUES (%s,%s,%s,%s,%s,%s,%s)""", (cid,*c.values()),
            )
        for check in body.checks:
            c = check.model_dump()
            conn.execute(
                """INSERT INTO public.calibration_checks(calibration_id,client_check_id,check_type,result,checked_at)
                   VALUES (%s,%s,%s,%s,%s)""", (cid,*c.values()),
            )
        conn.execute(
            """INSERT INTO public.events(client_event_id,participant_id,event_type,occurred_at,detail)
               VALUES (%s,%s,'calibration',%s,%s)""",
            (uuid5(NAMESPACE_URL,f"allways:calibration:{body.client_calibration_id}"),
             participant.participant_id,body.calibrated_at,Jsonb({"client_calibration_id":str(body.client_calibration_id)})),
        )
    except psycopg.errors.UniqueViolation as error:
        raise conflict() from error
    except (psycopg.IntegrityError, psycopg.errors.RaiseException) as error:
        raise invalid() from error
    return {"id":body.client_calibration_id,"duplicate":False}


@router.get("/api/participants/{participant_id}/calibrations/latest")
def latest_calibration(participant: AuthorizedParticipant, conn: Conn, response: Response,
                       posture: Literal["standing", "seated"] = "standing") -> Calibration | None:
    response.headers["Cache-Control"] = "no-store"
    if participant.participant_type == "visitor":
        raise AccessError(403,"pressure_unavailable","체험자에게는 압력 보정이 제공되지 않습니다.")
    row = conn.execute(
        """SELECT * FROM public.calibrations WHERE participant_id=%s AND posture=%s
           ORDER BY calibrated_at DESC, calibration_id DESC LIMIT 1""",
        (participant.participant_id,posture),
    ).fetchone()
    return Calibration.model_validate(calibration_details(conn,row)) if row else None


class Baseline(Input):
    client_baseline_id: UUID
    client_session_id: UUID
    client_calibration_id: UUID
    name: str = Field(min_length=1,max_length=40)
    shoe_note: str | None = Field(None,max_length=200)


BASELINE_READ = """
    SELECT b.baseline_id,b.client_baseline_id,b.name,b.shoe_note,b.steps_left,b.steps_right,
           b.created_at,b.is_active,s.client_session_id,c.client_calibration_id
    FROM public.baselines b JOIN public.sessions s USING(session_id) JOIN public.calibrations c ON c.calibration_id=b.calibration_id
"""


def baseline_details(conn,row):
    result = {key:value for key,value in row.items() if key not in ("baseline_id","client_session_id","client_calibration_id")}
    result["metrics"] = conn.execute(
        """SELECT metric,side,observation_unit,n,mean_value,sd_value FROM public.baseline_metric_values
           WHERE baseline_id=%s ORDER BY metric,side""", (row["baseline_id"],),
    ).fetchall()
    return result


def calculate_baseline(conn,sid,cid):
    counts = conn.execute(
        "SELECT side,count(*) AS n FROM public.steps WHERE session_id=%s AND is_valid GROUP BY side",(sid,),
    ).fetchall()
    by_side = {row["side"]:row["n"] for row in counts}
    if any(not 40 <= by_side.get(side,0) <= 32767 for side in ("L","R")):
        raise invalid()
    channels = conn.execute(
        """SELECT t.side,t.channel,percentile_cont(.95) WITHIN GROUP(ORDER BY t.peak)::real AS p95
           FROM public.steps s
           CROSS JOIN LATERAL (VALUES (s.side,'H',s.peak_h_us),(s.side,'M1',s.peak_m1_us),(s.side,'M5',s.peak_m5_us)) t(side,channel,peak)
           JOIN public.calibration_channels c ON c.calibration_id=%s AND c.side=t.side AND c.channel=t.channel
           WHERE s.session_id=%s AND s.is_valid AND t.peak IS NOT NULL
           GROUP BY t.side,t.channel,c.g_zero_us
           HAVING count(*)>=40 AND percentile_cont(.95) WITHIN GROUP(ORDER BY t.peak)>c.g_zero_us""",
        (cid,sid),
    ).fetchall()
    if len(channels) != 6:
        raise invalid()
    return by_side,channels


@router.post("/api/participants/{participant_id}/my-walks", status_code=201)
def save_baseline(body: Baseline, participant: AuthorizedParticipant, conn: Conn, response: Response):
    response.headers["Cache-Control"] = "no-store"
    if participant.participant_type == "visitor":
        raise invalid()
    existing = conn.execute(
        BASELINE_READ + " WHERE b.participant_id=%s AND b.client_baseline_id=%s",
        (participant.participant_id,body.client_baseline_id),
    ).fetchone()
    if existing:
        if any(existing[k] != value for k,value in body.model_dump().items()):
            raise conflict()
        response.status_code = 200
        return {"id":body.client_baseline_id,"duplicate":True,"baseline":baseline_details(conn,existing)}
    session = conn.execute(
        """SELECT s.session_id,s.calibration_id,s.ended_at FROM public.sessions s
           JOIN public.calibrations c USING(calibration_id)
           WHERE s.participant_id=%s AND s.client_session_id=%s AND c.client_calibration_id=%s
             AND s.measurement_context='baseline' AND s.device_type='insole' AND c.posture='standing'""",
        (participant.participant_id,body.client_session_id,body.client_calibration_id),
    ).fetchone()
    if not session:
        raise AccessError(404,"reference_not_found","기준선 측정 세션을 찾을 수 없습니다.")
    if session["ended_at"] is None:
        raise conflict()
    sid,cid = session["session_id"],session["calibration_id"]
    counts,channels = calculate_baseline(conn,sid,cid)
    try:
        conn.execute("UPDATE public.baselines SET is_active=false WHERE participant_id=%s AND is_active",
                     (participant.participant_id,))
        row = conn.execute(
            """INSERT INTO public.baselines
               (client_baseline_id,participant_id,calibration_id,session_id,created_at,name,shoe_note,steps_left,steps_right)
               VALUES (%s,%s,%s,%s,clock_timestamp(),%s,%s,%s,%s) RETURNING baseline_id""",
            (body.client_baseline_id,participant.participant_id,cid,sid,body.name,body.shoe_note,counts["L"],counts["R"]),
        ).fetchone()
        bid = row["baseline_id"]
        for c in channels:
            conn.execute("INSERT INTO public.baseline_channels(baseline_id,side,channel,g_max_us) VALUES (%s,%s,%s,%s)",
                         (bid,c["side"],c["channel"],c["p95"]))
        conn.execute(
            """INSERT INTO public.baseline_metrics(baseline_id,metric,side,observation_unit,n,sum_value,sumsq_value)
               SELECT %s,m.metric,s.side,'step',count(*),sum(m.value),sum(m.value*m.value)
               FROM public.steps s CROSS JOIN LATERAL (VALUES
                 ('stance_ms',s.stance_ms::double precision),
                 ('swing_ms',s.swing_ms::double precision),
                 ('stride_ms',s.stride_ms::double precision),
                 ('cadence',120000.0::double precision/nullif(s.stride_ms,0)),
                 ('inner_ratio',s.contact_m1_sum_us/nullif(s.contact_m1_sum_us+s.contact_m5_sum_us,0)),
                 ('heel_strike',CASE WHEN s.strike_type IS NOT NULL THEN (s.strike_type='heel')::int::double precision END)
               ) m(metric,value)
               WHERE s.session_id=%s AND s.is_valid AND m.value IS NOT NULL
               GROUP BY m.metric,s.side""",(bid,sid),
        )
        conn.execute("SET CONSTRAINTS baseline_complete IMMEDIATE")
    except psycopg.errors.UniqueViolation as error:
        raise conflict() from error
    except (psycopg.IntegrityError, psycopg.errors.RaiseException) as error:
        raise invalid() from error
    saved = conn.execute(BASELINE_READ+" WHERE b.baseline_id=%s",(bid,)).fetchone()
    return {"id":body.client_baseline_id,"duplicate":False,"baseline":baseline_details(conn,saved)}


@router.get("/api/participants/{participant_id}/my-walks/current")
def current_baseline(participant: AuthorizedParticipant, conn: Conn, response: Response) -> dict | None:
    response.headers["Cache-Control"] = "no-store"
    row = conn.execute(BASELINE_READ+" WHERE b.participant_id=%s AND b.is_active",
                       (participant.participant_id,)).fetchone()
    return baseline_details(conn,row) if row else None
