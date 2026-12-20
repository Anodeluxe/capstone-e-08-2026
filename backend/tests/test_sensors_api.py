"""
Unit tests for sensor history/hourly/export historical fallback windowing.
"""

from datetime import datetime, timedelta
from unittest.mock import AsyncMock, MagicMock

import pytest
from fastapi.testclient import TestClient

from app.api.v1.sensors import resolve_sensor_window_start
from app.core.database import get_db
from app.main import app
from app.models.sensor_reading import SensorReading


def _make_reading(reading_id: int, ts: datetime, ph: float = 7.0) -> SensorReading:
    return SensorReading(
        id=reading_id,
        timestamp=ts,
        ph=ph,
        turbidity=1.2,
        tds=150.0,
        temperature=27.0,
        water_level=80.0,
        score_overall=95.0,
        score_bathroom=95.0,
        score_kitchen=95.0,
        score_laundry=95.0,
        score_garden=95.0,
        is_sudden_change=False,
        anomaly_parameter=None,
    )


@pytest.mark.asyncio
async def test_resolve_window_returns_none_when_table_empty():
    db = AsyncMock()
    db.scalar = AsyncMock(return_value=None)

    now = datetime(2026, 12, 20, 10, 0, 0)
    since = await resolve_sensor_window_start(db, 24, now=now)

    assert since is None


@pytest.mark.asyncio
async def test_resolve_window_anchors_to_now_when_sensor_live():
    now = datetime(2026, 12, 20, 10, 0, 0)
    latest = now - timedelta(minutes=2)
    db = AsyncMock()
    db.scalar = AsyncMock(return_value=latest)

    since = await resolve_sensor_window_start(db, 24, now=now)

    assert since == now - timedelta(hours=24)


@pytest.mark.asyncio
async def test_resolve_window_falls_back_to_latest_when_sensor_offline():
    now = datetime(2026, 12, 20, 10, 0, 0)
    latest = datetime(2026, 11, 19, 9, 46, 17)
    db = AsyncMock()
    db.scalar = AsyncMock(return_value=latest)

    since = await resolve_sensor_window_start(db, 24, now=now)

    assert since == latest - timedelta(hours=24)


def test_history_returns_empty_when_no_readings():
    db = AsyncMock()
    db.scalar = AsyncMock(return_value=None)

    async def _override_db():
        yield db

    app.dependency_overrides[get_db] = _override_db
    try:
        client = TestClient(app)
        resp = client.get("/api/v1/sensors/history?hours=24")
        assert resp.status_code == 200
        assert resp.json() == []
        db.execute.assert_not_awaited()
    finally:
        app.dependency_overrides.clear()


def test_history_returns_historical_window_when_offline():
    latest = datetime(2026, 11, 19, 9, 46, 17)
    row = _make_reading(45670, latest)

    scalars_mock = MagicMock()
    scalars_mock.all.return_value = [row]
    result_mock = MagicMock()
    result_mock.scalars.return_value = scalars_mock

    db = AsyncMock()
    db.scalar = AsyncMock(return_value=latest)
    db.execute = AsyncMock(return_value=result_mock)

    async def _override_db():
        yield db

    app.dependency_overrides[get_db] = _override_db
    try:
        client = TestClient(app)
        resp = client.get("/api/v1/sensors/history?hours=24")
        assert resp.status_code == 200
        data = resp.json()
        assert len(data) == 1
        assert data[0]["id"] == 45670
    finally:
        app.dependency_overrides.clear()


def test_hourly_supports_all_flag_and_2160_hours():
    bucket_ts = datetime(2026, 11, 19, 9, 0, 0)
    row = MagicMock(
        hour=bucket_ts,
        ph=7.0,
        turbidity=1.0,
        tds=120.0,
        temperature=26.5,
        water_level=80.0,
        score_overall=96.0,
        score_bathroom=96.0,
        score_kitchen=96.0,
        score_laundry=96.0,
        score_garden=96.0,
        is_sudden_change=False,
        anomaly_parameter=None,
        sample_count=12,
    )
    result_mock = MagicMock()
    result_mock.all.return_value = [row]

    db = AsyncMock()
    db.scalar = AsyncMock(return_value=bucket_ts)
    db.execute = AsyncMock(return_value=result_mock)

    async def _override_db():
        yield db

    app.dependency_overrides[get_db] = _override_db
    try:
        client = TestClient(app)

        resp_all = client.get("/api/v1/sensors/hourly?all=true")
        assert resp_all.status_code == 200
        assert len(resp_all.json()) == 1
        db.scalar.assert_not_awaited()

        resp_90d = client.get("/api/v1/sensors/hourly?hours=2160")
        assert resp_90d.status_code == 200
        assert len(resp_90d.json()) == 1
    finally:
        app.dependency_overrides.clear()


def test_export_all_and_empty_csv():
    row = _make_reading(1, datetime(2026, 11, 2, 13, 41, 10))
    result_mock = MagicMock()
    result_mock.scalars.return_value = [row]

    db = AsyncMock()
    db.scalar = AsyncMock(return_value=None)
    db.execute = AsyncMock(return_value=result_mock)

    async def _override_db():
        yield db

    app.dependency_overrides[get_db] = _override_db
    try:
        client = TestClient(app)

        # Empty table with default window -> header-only CSV
        resp_empty = client.get("/api/v1/sensors/export?hours=24")
        assert resp_empty.status_code == 200
        lines_empty = resp_empty.text.strip().splitlines()
        assert len(lines_empty) == 1
        assert lines_empty[0].startswith("timestamp,ph,tds,")

        # all=true -> exports rows without checking window
        resp_all = client.get("/api/v1/sensors/export?all=true")
        assert resp_all.status_code == 200
        lines_all = resp_all.text.strip().splitlines()
        assert len(lines_all) == 2
        assert "2026-11-02T13:41:10+00:00" in lines_all[1]
    finally:
        app.dependency_overrides.clear()
