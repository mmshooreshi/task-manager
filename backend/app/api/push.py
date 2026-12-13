"""Web Push subscription & preference endpoints."""
from typing import Any, Dict, List, Optional
from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel
from sqlmodel import Session, select

from app.api.deps import get_current_user
from app.core.push_service import (
    dispatch_push_sync,
    get_or_create_vapid_keys,
    next_test_layer_number,
)
from app.database import get_session
from app.models import PushSubscription, User, utcnow

router = APIRouter(prefix="/push", tags=["push"])


class PushKeysIn(BaseModel):
    p256dh: str
    auth: str


class SubscribeIn(BaseModel):
    endpoint: str
    keys: PushKeysIn
    notify_print_events: bool = True
    notify_every_layer: bool = False
    notify_tasks: bool = True


class PreferencesIn(BaseModel):
    endpoint: Optional[str] = None
    notify_print_events: Optional[bool] = None
    notify_every_layer: Optional[bool] = None
    notify_tasks: Optional[bool] = None


class UnsubscribeIn(BaseModel):
    endpoint: str


@router.get("/vapid-key")
def get_vapid_public_key(
    current_user: User = Depends(get_current_user),
    session: Session = Depends(get_session),
):
    public_key, _ = get_or_create_vapid_keys(session)
    return {"public_key": public_key}


@router.get("/subscriptions")
def list_my_subscriptions(
    current_user: User = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> List[Dict[str, Any]]:
    rows = session.exec(
        select(PushSubscription)
        .where(PushSubscription.user_id == current_user.id)
        .order_by(PushSubscription.updated_at.desc())
    ).all()
    return [
        {
            "id": r.id,
            "endpoint": r.endpoint,
            "user_agent": r.user_agent,
            "notify_print_events": r.notify_print_events,
            "notify_every_layer": r.notify_every_layer,
            "notify_tasks": r.notify_tasks,
            "updated_at": r.updated_at,
        }
        for r in rows
    ]


@router.post("/subscribe")
def subscribe_push(
    body: SubscribeIn,
    request: Request,
    current_user: User = Depends(get_current_user),
    session: Session = Depends(get_session),
):
    ep = body.endpoint.strip()
    if not ep:
        raise HTTPException(status_code=400, detail="Push endpoint required")
    ua = (request.headers.get("user-agent") or "")[:180] or None
    now = utcnow()
    existing = session.exec(select(PushSubscription).where(PushSubscription.endpoint == ep)).first()
    if existing:
        existing.user_id = current_user.id
        existing.p256dh = body.keys.p256dh
        existing.auth = body.keys.auth
        existing.user_agent = ua or existing.user_agent
        existing.notify_print_events = body.notify_print_events
        existing.notify_every_layer = body.notify_every_layer
        existing.notify_tasks = body.notify_tasks
        existing.updated_at = now
        session.add(existing)
        session.commit()
        session.refresh(existing)
        return existing

    row = PushSubscription(
        user_id=current_user.id,
        endpoint=ep,
        p256dh=body.keys.p256dh,
        auth=body.keys.auth,
        user_agent=ua,
        notify_print_events=body.notify_print_events,
        notify_every_layer=body.notify_every_layer,
        notify_tasks=body.notify_tasks,
        created_at=now,
        updated_at=now,
    )
    session.add(row)
    session.commit()
    session.refresh(row)
    return row


@router.patch("/preferences")
def update_push_preferences(
    body: PreferencesIn,
    current_user: User = Depends(get_current_user),
    session: Session = Depends(get_session),
):
    stmt = select(PushSubscription).where(PushSubscription.user_id == current_user.id)
    if body.endpoint:
        stmt = stmt.where(PushSubscription.endpoint == body.endpoint.strip())
    rows = session.exec(stmt).all()
    if not rows:
        return {"updated": 0}
    now = utcnow()
    for r in rows:
        if body.notify_print_events is not None:
            r.notify_print_events = body.notify_print_events
        if body.notify_every_layer is not None:
            r.notify_every_layer = body.notify_every_layer
        if body.notify_tasks is not None:
            r.notify_tasks = body.notify_tasks
        r.updated_at = now
        session.add(r)
    session.commit()
    return {"updated": len(rows)}


@router.post("/unsubscribe")
def unsubscribe_push(
    body: UnsubscribeIn,
    current_user: User = Depends(get_current_user),
    session: Session = Depends(get_session),
):
    row = session.exec(
        select(PushSubscription).where(
            PushSubscription.endpoint == body.endpoint.strip(),
            PushSubscription.user_id == current_user.id,
        )
    ).first()
    if row:
        session.delete(row)
        session.commit()
    return {"ok": True}


@router.post("/test")
def send_test_push(
    current_user: User = Depends(get_current_user),
    session: Session = Depends(get_session),
):
    payload = {
        "title": "🔔 WANDOS Push Notifications",
        "body": "Push notifications are active on this device.",
        "tag": "wandos-test-push",
        "url": "/",
        "renotify": True,
    }
    sent, failed = dispatch_push_sync(session, payload, user_id=current_user.id)
    return {"ok": True, "sent": sent, "failed": failed}


@router.post("/test-layer")
def send_test_layer_push(
    current_user: User = Depends(get_current_user),
    session: Session = Depends(get_session),
):
    n = next_test_layer_number()
    payload = {
        "title": f"🧱 Layer {n}/120 · Test Printer",
        "body": f"Test calibration cube · {min(100, round(n / 120 * 100))}% · 220°C",
        "tag": f"wandos-layer-test-{n}",
        "url": "/prints?tab=printers",
        "renotify": True,
    }
    sent, failed = dispatch_push_sync(session, payload, user_id=current_user.id)
    return {"ok": True, "layer": n, "sent": sent, "failed": failed}
