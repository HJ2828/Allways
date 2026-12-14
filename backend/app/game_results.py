"""Final game results for authenticated, source-scoped measurement sessions."""
from typing import Annotated, Literal
from uuid import UUID

from fastapi import Query, Response
from pydantic import Field, model_validator

from .auth import AccessError
from .db import Conn
from .intake import Input, Int, Small, Utc
from .participant_access import AuthorizedParticipant, router

PATH = "/api/participants/{participant_id}/game-results"
Game = Literal["drum", "fishing", "bike"]


class GameResult(Input):
    client_result_id: UUID
    client_session_id: UUID
    client_calibration_id: UUID | None = None
    game: Game
    input_mode: Literal["pressure", "imu"]
    character_name: str | None = Field(None, min_length=1, max_length=30)
    latency_ms: Int | None = None
    success_count: Int
    attempt_count: Int
    max_bpm: Small | None = None
    mean_offset_ms: Annotated[int, Field(strict=True, ge=-2147483648, le=2147483647)] | None = None
    hold_ms_max: Int | None = None
    ended_at: Utc

    @model_validator(mode="after")
    def game_fields(self):
        if self.success_count > self.attempt_count:
            raise ValueError("Success count exceeds attempt count")
        if self.game != "drum" and (self.max_bpm is not None or self.mean_offset_ms is not None):
            raise ValueError("Drum metrics require a drum result")
        if self.game != "fishing" and self.hold_ms_max is not None:
            raise ValueError("Hold duration requires a fishing result")
        if self.input_mode == "pressure" and self.client_calibration_id is None:
            raise ValueError("Pressure play requires a seated calibration")
        if self.input_mode == "imu" and (self.game == "fishing" or self.client_calibration_id is not None):
            raise ValueError("Unsupported clip game or calibration")
        return self


class Saved(Input):
    id: UUID
    duplicate: bool


RESULT_QUERY = """
    SELECT g.client_result_id,s.client_session_id,c.client_calibration_id,g.game,g.input_mode,
           g.character_name,g.latency_ms,g.success_count,g.attempt_count,g.max_bpm,
           g.mean_offset_ms,g.hold_ms_max,g.ended_at
    FROM public.game_results g JOIN public.sessions s
      ON s.session_id=g.session_id AND s.participant_id=g.participant_id
    LEFT JOIN public.calibrations c
      ON c.calibration_id=g.calibration_id AND c.participant_id=g.participant_id
    WHERE g.participant_id=%s AND s.source=%s
"""


@router.post(PATH, status_code=201, responses={200: {"model": Saved}})
def save_game(body: GameResult, participant: AuthorizedParticipant, conn: Conn, response: Response) -> Saved:
    response.headers["Cache-Control"] = "no-store"
    owner = (participant.participant_id, participant.source)
    session = conn.execute(
        """SELECT session_id, device_type, started_at, ended_at, calibration_id
           FROM public.sessions WHERE participant_id=%s AND source=%s AND client_session_id=%s
             AND measurement_context='game'""",
        (*owner, body.client_session_id),
    ).fetchone()
    if session is None:
        raise AccessError(404, "game_session_unavailable", "The game session is unavailable.")
    expected_device = "insole" if body.input_mode == "pressure" else "clip"
    if (session["device_type"] != expected_device or session["ended_at"] is None
            or not session["started_at"] <= body.ended_at <= session["ended_at"]):
        raise AccessError(409, "game_session_conflict", "The game does not match the completed session.")
    calibration_id = None
    if body.client_calibration_id is not None:
        calibration = conn.execute(
            """SELECT calibration_id FROM public.calibrations WHERE participant_id=%s
               AND client_calibration_id=%s AND posture='seated'""",
            (participant.participant_id, body.client_calibration_id),
        ).fetchone()
        if not calibration or calibration["calibration_id"] != session["calibration_id"]:
            raise AccessError(409, "game_calibration_conflict", "The game requires its seated calibration.")
        calibration_id = calibration["calibration_id"]

    row = conn.execute(
        """INSERT INTO public.game_results(client_result_id,participant_id,session_id,calibration_id,
               game,input_mode,character_name,latency_ms,success_count,attempt_count,max_bpm,
               mean_offset_ms,hold_ms_max,ended_at)
           VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)
           ON CONFLICT(client_result_id) DO NOTHING RETURNING client_result_id""",
        (body.client_result_id,participant.participant_id,session["session_id"],calibration_id,
         body.game,body.input_mode,body.character_name,body.latency_ms,body.success_count,body.attempt_count,
         body.max_bpm,body.mean_offset_ms,body.hold_ms_max,body.ended_at),
    ).fetchone()
    if row:
        return Saved(id=body.client_result_id, duplicate=False)
    existing = conn.execute(RESULT_QUERY + " AND g.client_result_id=%s", (*owner, body.client_result_id)).fetchone()
    if not existing or GameResult.model_validate(existing) != body:
        raise AccessError(409, "game_result_conflict", "The game result identifier is already in use.")
    response.status_code = 200
    return Saved(id=body.client_result_id, duplicate=True)


@router.get(PATH)
def game_results(participant: AuthorizedParticipant, conn: Conn, response: Response,
                 game: Game | None = None, limit: Annotated[int, Query(ge=1, le=100)] = 10) -> list[GameResult]:
    response.headers["Cache-Control"] = "no-store"
    return conn.execute(
        RESULT_QUERY + " AND (%s::text IS NULL OR g.game=%s) ORDER BY g.ended_at DESC,g.game_result_id DESC LIMIT %s",
        (participant.participant_id, participant.source, game, game, limit),
    ).fetchall()
