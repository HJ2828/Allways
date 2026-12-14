"""v5.3 measurement batches and immutable session snapshots."""
import hashlib
import json
import struct
from datetime import datetime, timezone
from typing import Annotated, Literal
from uuid import UUID

import psycopg
from fastapi import Response
from psycopg import sql
from psycopg.types.json import Jsonb
from pydantic import AfterValidator, AwareDatetime, BaseModel, BeforeValidator, ConfigDict, Field, StrictBool

from .auth import AccessError
from .config import settings
from .db import Conn
from .participant_access import AuthorizedParticipant, router


def require_iso_timestamp(value):
    if isinstance(value, datetime):
        return value
    if not isinstance(value, str) or "T" not in value:
        raise ValueError("An ISO 8601 timestamp is required")
    return value


Utc = Annotated[AwareDatetime, BeforeValidator(require_iso_timestamp),
                AfterValidator(lambda value: value.astimezone(timezone.utc))]
Int = Annotated[int, Field(strict=True, ge=0, le=2147483647)]
PositiveInt = Annotated[int, Field(strict=True, ge=1, le=2147483647)]
Small = Annotated[int, Field(strict=True, ge=0, le=32767)]
Real = Annotated[float, Field(strict=True, ge=0, le=3.4e38),
                 AfterValidator(lambda value: struct.unpack("!f", struct.pack("!f", value))[0])]
Nonnegative = Annotated[float, Field(strict=True, ge=0, allow_inf_nan=False)]
Side = Literal["L", "R"]


class Input(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Device(Input):
    side: Side
    firmware_version: Small | None = None
    packet_format: str | None = Field(None, min_length=1, max_length=10)
    sample_rate_hz: Annotated[int, Field(strict=True, ge=1, le=32767)] | None = None
    r_h_ohm: PositiveInt | None = None
    r_m1_ohm: PositiveInt | None = None
    r_m5_ohm: PositiveInt | None = None


class Session(Input):
    client_session_id: UUID
    client_calibration_id: UUID | None = None
    client_baseline_id: UUID | None = None
    device_type: Literal["insole", "clip"]
    measurement_context: Literal["daily_walk", "baseline", "calibration", "game"]
    demo_asset_id: str | None = Field(None, min_length=1, max_length=100)
    dashboard_version: str = Field(min_length=1, max_length=20)
    started_at: Utc
    ended_at: Utc | None = None
    devices: list[Device] = Field(default_factory=list, max_length=2)


class Step(Input):
    side: Side
    step_no: Int
    contact_at: Utc
    stance_ms: Int | None = None
    swing_ms: Int | None = None
    stride_ms: PositiveInt | None = None
    is_valid: StrictBool
    strike_type: Literal["heel", "forefoot", "unclear"] | None = None
    peak_h_us: Real | None = None
    peak_m1_us: Real | None = None
    peak_m5_us: Real | None = None
    contact_h_sum_us: Nonnegative | None = None
    contact_m1_sum_us: Nonnegative | None = None
    contact_m5_sum_us: Nonnegative | None = None


class EventDetail(Input):
    gap_ms: Int | None = None
    target_ms: Int | None = None
    contact_ms: Int | None = None
    result: Literal["hit", "miss"] | None = None


EVENT_FIELDS = {"gap": {"gap_ms"}, "reconnect": set(), "game_input": {"target_ms", "contact_ms", "result"}}


class Event(Input):
    client_event_id: UUID
    event_type: Literal["gap", "reconnect", "game_input"]
    side: Side | None = None
    occurred_at: Utc
    detail: EventDetail | None = None


class Batch(Input):
    batch_id: UUID
    trigger_type: Literal["auto", "manual"]
    session: Session
    covered_from: Utc | None = None
    covered_to: Utc | None = None
    steps: list[Step] = Field(max_length=settings.max_steps_per_batch)
    events: list[Event] = Field(max_length=settings.max_events_per_batch)


def digest(body: BaseModel) -> str:
    canonical = json.dumps(body.model_dump(mode="json"), sort_keys=True, separators=(",", ":"), allow_nan=False)
    return hashlib.sha256(canonical.encode()).hexdigest()


def conflict():
    return AccessError(409, "payload_conflict", "기존 기록과 업로드 값이 일치하지 않습니다.")


def invalid():
    return AccessError(422, "invalid_measurement", "측정 목적과 값의 범위를 확인해 주세요.")


def insert(conn, table, values, keys, returning):
    q = sql.SQL("INSERT INTO public.{} ({}) VALUES ({}) ON CONFLICT ({}) DO NOTHING RETURNING {}").format(
        sql.Identifier(table), sql.SQL(",").join(map(sql.Identifier, values)),
        sql.SQL(",").join(sql.Placeholder() for _ in values),
        sql.SQL(",").join(map(sql.Identifier, keys)), sql.Identifier(returning),
    )
    return conn.execute(q, tuple(values.values())).fetchone()


def resolve_reference(conn, table, client_key, key, reference_id, participant_id):
    if reference_id is None:
        return None
    q = sql.SQL("SELECT {} FROM public.{} WHERE {}=%s AND participant_id=%s").format(
        sql.Identifier(key), sql.Identifier(table), sql.Identifier(client_key),
    )
    row = conn.execute(q, (reference_id, participant_id)).fetchone()
    if row is None:
        raise AccessError(404, "reference_not_found", "측정 참조를 찾을 수 없습니다.")
    return row[key]


def verify_batch(body, participant):
    s = body.session
    if (participant.source == "demo") != (s.demo_asset_id is not None):
        raise invalid()
    if participant.participant_type == "visitor" and s.device_type != "clip":
        raise invalid()
    if len({d.side for d in s.devices}) != len(s.devices):
        raise invalid()
    if s.device_type == "clip" and any(
        any(value is not None for value in (d.r_h_ohm, d.r_m1_ohm, d.r_m5_ohm)) for d in s.devices
    ):
        raise invalid()
    times = [value for value in (body.covered_from, body.covered_to, s.ended_at) if value is not None]
    times += [step.contact_at for step in body.steps] + [event.occurred_at for event in body.events]
    if any(t < s.started_at or (s.ended_at and t > s.ended_at) for t in times):
        raise invalid()
    if body.covered_from and body.covered_to and body.covered_to < body.covered_from:
        raise invalid()
    records = [step.contact_at for step in body.steps] + [event.occurred_at for event in body.events]
    if any((body.covered_from and t < body.covered_from) or (body.covered_to and t > body.covered_to)
           for t in records):
        raise invalid()
    if body.steps and s.measurement_context not in ("daily_walk", "baseline"):
        raise invalid()
    for step in body.steps:
        sums = (step.contact_h_sum_us, step.contact_m1_sum_us, step.contact_m5_sum_us)
        if sum(value is not None for value in sums) not in (0, 3):
            raise invalid()
        if s.device_type == "clip" and any(value is not None for value in (
            *sums, step.peak_h_us, step.peak_m1_us, step.peak_m5_us, step.strike_type,
        )):
            raise invalid()
    for event in body.events:
        if event.detail and not event.detail.model_fields_set <= EVENT_FIELDS[event.event_type]:
            raise invalid()
        if event.event_type == "game_input" and s.measurement_context != "game":
            raise invalid()


def save_session(conn, data, participant):
    pid = participant.participant_id
    values = data.model_dump(exclude={"devices", "ended_at", "client_calibration_id", "client_baseline_id"})
    values.update(
        participant_id=pid, source=participant.source,
        calibration_id=resolve_reference(conn, "calibrations", "client_calibration_id", "calibration_id",
                                         data.client_calibration_id, pid),
        baseline_id=resolve_reference(conn, "baselines", "client_baseline_id", "baseline_id",
                                      data.client_baseline_id, pid),
    )
    row = insert(conn, "sessions", values, ("client_session_id",), "session_id")
    if row:
        sid = row["session_id"]
        for device in data.devices:
            insert(conn, "session_devices", {"session_id": sid, **device.model_dump()},
                   ("session_id", "side"), "side")
        return sid, None
    previous = conn.execute(
        "SELECT * FROM public.sessions WHERE client_session_id=%s AND participant_id=%s FOR UPDATE",
        (data.client_session_id, pid),
    ).fetchone()
    if not previous:
        raise AccessError(404, "session_not_found", "측정 세션을 찾을 수 없습니다.")
    sid = previous["session_id"]
    devices = conn.execute(
        "SELECT side,firmware_version,packet_format,sample_rate_hz,r_h_ohm,r_m1_ohm,r_m5_ohm"
        " FROM public.session_devices WHERE session_id=%s ORDER BY side", (sid,),
    ).fetchall()
    if any(previous[k] != v for k, v in values.items()) or devices != sorted(
        [d.model_dump() for d in data.devices], key=lambda d: d["side"],
    ):
        raise conflict()
    return sid, previous["ended_at"]


def save_step(conn, sid, bid, step):
    values = step.model_dump()
    if insert(conn, "steps", {"session_id": sid, "batch_id": bid, **values},
              ("session_id", "side", "step_no"), "step_id"):
        return 1
    row = conn.execute(
        "SELECT * FROM public.steps WHERE session_id=%s AND side=%s AND step_no=%s", (sid, step.side, step.step_no),
    ).fetchone()
    if not row or any(row[key] != value for key, value in values.items()):
        raise conflict()
    return 0


def save_event(conn, sid, pid, event):
    values = event.model_dump()
    values["detail"] = event.detail.model_dump(exclude_none=True) if event.detail else None
    stored = values | {"detail": Jsonb(values["detail"]) if values["detail"] is not None else None}
    if insert(conn, "events", {"session_id": sid, "participant_id": pid, **stored}, ("client_event_id",), "event_id"):
        return 1
    row = conn.execute(
        "SELECT * FROM public.events WHERE client_event_id=%s AND session_id=%s AND participant_id=%s",
        (event.client_event_id, sid, pid),
    ).fetchone()
    if not row:
        raise AccessError(404, "event_not_found", "이벤트를 찾을 수 없습니다.")
    if any(row[key] != value for key, value in values.items()):
        raise conflict()
    return 0


def close_session(conn, sid, ended_at):
    if conn.execute(
        """SELECT 1 FROM public.steps WHERE session_id=%s AND contact_at>%s
           UNION ALL SELECT 1 FROM public.events WHERE session_id=%s AND occurred_at>%s LIMIT 1""",
        (sid, ended_at, sid, ended_at),
    ).fetchone():
        raise invalid()
    conn.execute("UPDATE public.sessions SET ended_at=%s WHERE session_id=%s", (ended_at, sid))


class SyncResult(BaseModel):
    batch_id: UUID
    duplicate: bool
    steps_saved: int
    steps_skipped: int
    events_saved: int
    events_skipped: int


@router.post("/api/participants/{participant_id}/sync")
def sync(body: Batch, participant: AuthorizedParticipant, conn: Conn, response: Response) -> SyncResult:
    response.headers["Cache-Control"] = "no-store"
    verify_batch(body, participant)
    checksum = digest(body)
    try:
        sid, ended_at = save_session(conn, body.session, participant)
        inserted = insert(conn, "sync_batches", {
            "batch_id": body.batch_id, "session_id": sid, "trigger_type": body.trigger_type,
            "covered_from": body.covered_from, "covered_to": body.covered_to, "payload_sha256": checksum,
        }, ("batch_id",), "batch_id")
        if not inserted:
            row = conn.execute(
                """SELECT b.payload_sha256 FROM public.sync_batches b JOIN public.sessions s USING(session_id)
                   WHERE b.batch_id=%s AND s.participant_id=%s""", (body.batch_id, participant.participant_id),
            ).fetchone()
            if not row:
                raise AccessError(404, "batch_not_found", "배치를 찾을 수 없습니다.")
            if row["payload_sha256"] != checksum:
                raise conflict()
            return SyncResult(batch_id=body.batch_id, duplicate=True, steps_saved=0, steps_skipped=0,
                              events_saved=0, events_skipped=0)
        if ended_at is not None:
            raise conflict()
        steps = sum(save_step(conn, sid, body.batch_id, step) for step in body.steps)
        events = sum(save_event(conn, sid, participant.participant_id, event) for event in body.events)
        if body.session.ended_at:
            close_session(conn, sid, body.session.ended_at)
    except (psycopg.IntegrityError, psycopg.errors.RaiseException, psycopg.errors.NumericValueOutOfRange) as error:
        raise invalid() from error
    return SyncResult(batch_id=body.batch_id, duplicate=False, steps_saved=steps,
                      steps_skipped=len(body.steps)-steps, events_saved=events, events_skipped=len(body.events)-events)
