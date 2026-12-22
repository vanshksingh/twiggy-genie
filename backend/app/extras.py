from __future__ import annotations

import math
import secrets
import time
from collections import Counter
from datetime import datetime, timedelta, timezone
from typing import Any

import httpx
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.config import get_settings
from app.guardrails import (
    GuardrailError,
    calculate_eta_minutes,
    enforce_can_add_dish,
    evaluate_dish_safety,
    normalize_city_profile,
)
from app.models import (
    Dish,
    GroupMember,
    GroupOrder,
    GroupOrderItem,
    Order,
    Restaurant,
    User,
    ensure_utc,
    utcnow,
)
from app.schemas import (
    GroupItemHostOut,
    GroupItemParticipantOut,
    GroupMemberOut,
    GroupOrderHostView,
    GroupOrderParticipantView,
    GroupParticipantSummaryHost,
    GroupParticipantSummaryNoMoney,
)

IST = timezone(timedelta(hours=5, minutes=30))
_WEATHER_CACHE: dict[str, tuple[float, dict[str, Any]]] = {}
_WEATHER_TTL_SECONDS = 600.0


# ---------- G2: Preference Memory from Past Orders (Exponential Decay + Day/Slot Affinity) ----------


def _meal_slot_for_hour(hour: int) -> str:
    if 5 <= hour < 11:
        return "breakfast"
    if 11 <= hour < 16:
        return "lunch"
    if 16 <= hour < 19:
        return "evening_snack"
    if 19 <= hour < 23:
        return "dinner"
    return "late_night"


def get_preference_summary(db: Session, user: User, *, target_weekday: int | None = None, half_life_days: float = 14.0) -> dict[str, Any]:
    """Derive personalized ordering preferences with Amazon-style exponential time decay and weekday/meal affinity."""
    orders = db.scalars(
        select(Order)
        .where(Order.user_id == user.id, Order.status != "CANCELLED")
        .order_by(Order.placed_at.desc())
    ).all()

    if not orders:
        return {
            "user_id": user.id,
            "order_count": 0,
            "scoring_model": f"exp_decay(half_life_days={half_life_days})+weekday_meal_boost",
            "favorite_restaurants": [],
            "favorite_cuisines": [],
            "favorite_dishes": [],
            "avg_order_total": None,
            "typical_spice_level": None,
            "usual_prompt": None,
        }

    now_ist = datetime.now(IST)
    eff_weekday = target_weekday if target_weekday is not None else now_ist.weekday()
    eff_slot = _meal_slot_for_hour(now_ist.hour)
    decay_lambda = math.log(2.0) / max(1.0, half_life_days)

    rest_counts: Counter[str] = Counter()
    rest_scores: dict[str, float] = {}
    rest_names: dict[str, str] = {}
    cuisine_counts: Counter[str] = Counter()
    dish_counts: Counter[str] = Counter()
    dish_scores: dict[str, float] = {}
    dish_last_days: dict[str, float] = {}
    dish_day_match: dict[str, bool] = {}
    dish_meta: dict[str, dict[str, Any]] = {}
    spice_samples: list[int] = []
    totals: list[int] = []

    for o in orders:
        totals.append(o.total)
        placed = o.placed_at
        if placed.tzinfo is None:
            placed = placed.replace(tzinfo=timezone.utc)
        placed_ist = placed.astimezone(IST)
        days_ago = max(0.0, (now_ist - placed_ist).total_seconds() / 86400.0)
        base_weight = math.exp(-decay_lambda * days_ago)
        day_match = placed_ist.weekday() == eff_weekday
        slot_match = _meal_slot_for_hour(placed_ist.hour) == eff_slot
        weight = base_weight * (1.35 if day_match else 1.0) * (1.25 if slot_match else 1.0)

        rest = db.get(Restaurant, o.restaurant_id)
        if rest:
            rest_counts[rest.id] += 1
            rest_scores[rest.id] = rest_scores.get(rest.id, 0.0) + weight
            rest_names[rest.id] = rest.name
            cuisine_counts[rest.cuisine] += 1

        for item in o.items:
            did = item.get("dish_id", "")
            qty = int(item.get("quantity", 1))
            dish_counts[did] += qty
            dish_scores[did] = dish_scores.get(did, 0.0) + weight * (1.0 + 0.1 * min(qty, 5))
            if did not in dish_last_days or days_ago < dish_last_days[did]:
                dish_last_days[did] = round(days_ago, 2)
            dish_day_match[did] = dish_day_match.get(did, False) or day_match
            dish_meta[did] = {
                "dish_id": did,
                "dish_name": item.get("dish_name"),
                "restaurant_id": o.restaurant_id,
                "restaurant_name": rest.name if rest else o.restaurant_id,
                "unit_price": item.get("unit_price"),
            }
            if item.get("spice_level") is not None:
                spice_samples.append(int(item["spice_level"]))

    fav_rests = [
        {
            "restaurant_id": rid,
            "name": rest_names[rid],
            "orders": rest_counts[rid],
            "recency_score": round(score, 3),
        }
        for rid, score in sorted(rest_scores.items(), key=lambda kv: -kv[1])[:3]
    ]
    fav_cuisines = [{"cuisine": c, "orders": cnt} for c, cnt in cuisine_counts.most_common(3)]
    fav_dishes = [
        {
            **dish_meta[did],
            "times_ordered": dish_counts[did],
            "recency_score": round(score, 3),
            "last_ordered_days_ago": dish_last_days.get(did, 0.0),
            "weekday_match": dish_day_match.get(did, False),
        }
        for did, score in sorted(dish_scores.items(), key=lambda kv: -kv[1])[:5]
    ]

    usual_prompt = None
    if fav_dishes and fav_rests:
        usual_prompt = f"Your usual {fav_dishes[0]['dish_name']} from {fav_rests[0]['name']}"

    return {
        "user_id": user.id,
        "order_count": len(orders),
        "scoring_model": f"exp_decay(half_life_days={half_life_days})+weekday_meal_boost",
        "target_weekday": eff_weekday,
        "target_meal_slot": eff_slot,
        "favorite_restaurants": fav_rests,
        "favorite_cuisines": fav_cuisines,
        "favorite_dishes": fav_dishes,
        "avg_order_total": round(sum(totals) / len(totals)),
        "typical_spice_level": round(sum(spice_samples) / len(spice_samples), 1) if spice_samples else None,
        "usual_prompt": usual_prompt,
    }


# ---------- B3: Group Orders (Friend Add Mode + No Money Mode) ----------


def _load_group(db: Session, invite_code: str) -> GroupOrder:
    code = invite_code.strip().upper()
    group = db.scalar(
        select(GroupOrder)
        .options(selectinload(GroupOrder.items), selectinload(GroupOrder.members))
        .where(GroupOrder.invite_code == code)
        .execution_options(populate_existing=True)
    )
    if not group:
        raise GuardrailError("GROUP_NOT_FOUND", f"Group order '{code}' not found.", status_code=404)
    # Sync expiry state lazily (serverless-friendly)
    if group.status in ("OPEN", "LOCKED") and group.expires_at is not None:
        exp = ensure_utc(group.expires_at)
        if exp is not None and exp <= datetime.now(timezone.utc):
            group.status = "EXPIRED"
            db.commit()
            db.refresh(group)
    return group


def _require_host(group: GroupOrder, user: User) -> None:
    if group.host_user_id != user.id:
        raise GuardrailError("FORBIDDEN", "Only the group host can perform this action.", status_code=403)


def _require_active_member(group: GroupOrder, user: User) -> GroupMember:
    member = next((m for m in group.members if m.user_id == user.id), None)
    if not member or member.status != "active":
        raise GuardrailError(
            "NOT_GROUP_MEMBER",
            "You are not an active member of this group order. Join the group first.",
            status_code=403,
        )
    return member


def _serialize_group_for_user(db: Session, group: GroupOrder, viewer: User) -> dict[str, Any]:
    """Serialize group order with strict server-side No Money Mode filtering.

    - Host ALWAYS receives GroupOrderHostView (with prices).
    - Participants receive GroupOrderParticipantView (ZERO financial fields) when hide_prices=True.
    - Non-members / removed members are blocked with 403.
    """
    is_host = viewer.id == group.host_user_id
    if not is_host:
        _require_active_member(group, viewer)

    rest = db.get(Restaurant, group.restaurant_id) if group.restaurant_id else None
    rest_open = bool(rest.is_open) if rest else True
    base = get_settings().public_base_url.rstrip("/")
    share_url = f"{base}/group/{group.invite_code}"
    exp_iso = ensure_utc(group.expires_at).isoformat() if group.expires_at else None

    members_out = [
        GroupMemberOut(
            user_id=m.user_id,
            user_name=m.user_name,
            role=m.role,  # type: ignore[arg-type]
            status=m.status,  # type: ignore[arg-type]
            joined_at=(ensure_utc(m.joined_at) or utcnow()).isoformat(),
        )
        for m in group.members
        if m.status == "active" or is_host
    ]

    # Strict server-side price stripping boundary for No Money Mode!
    if group.hide_prices and not is_host:
        items_no_money: list[GroupItemParticipantOut] = []
        p_map: dict[str, GroupParticipantSummaryNoMoney] = {}
        for item in group.items:
            items_no_money.append(
                GroupItemParticipantOut(
                    id=item.id,
                    user_id=item.user_id,
                    user_name=item.user_name,
                    restaurant_id=item.restaurant_id,
                    dish_id=item.dish_id,
                    dish_name=item.dish_name,
                    quantity=item.quantity,
                    availability=rest_open,
                )
            )
            ps = p_map.setdefault(
                item.user_id,
                GroupParticipantSummaryNoMoney(user_id=item.user_id, name=item.user_name, items=0),
            )
            ps.items += item.quantity

        return GroupOrderParticipantView(
            invite_code=group.invite_code,
            share_url=share_url,
            title=group.title,
            host_user_id=group.host_user_id,
            restaurant_id=group.restaurant_id,
            restaurant_name=rest.name if rest else None,
            hide_prices=True,
            status=group.status,
            basket_version=group.basket_version or 1,
            expires_at=exp_iso,
            order_id=group.order_id,
            members=members_out,
            items=items_no_money,
            participants=list(p_map.values()),
        ).model_dump()

    items_full: list[GroupItemHostOut] = []
    p_full: dict[str, GroupParticipantSummaryHost] = {}
    subtotal = 0
    for item in group.items:
        line_total = item.unit_price * item.quantity
        subtotal += line_total
        items_full.append(
            GroupItemHostOut(
                id=item.id,
                user_id=item.user_id,
                user_name=item.user_name,
                restaurant_id=item.restaurant_id,
                dish_id=item.dish_id,
                dish_name=item.dish_name,
                quantity=item.quantity,
                availability=rest_open,
                unit_price=item.unit_price,
                line_total=line_total,
            )
        )
        ps = p_full.setdefault(
            item.user_id,
            GroupParticipantSummaryHost(user_id=item.user_id, name=item.user_name, items=0, subtotal=0),
        )
        ps.items += item.quantity
        ps.subtotal += line_total

    delivery_fee = get_settings().delivery_fee_rupees if items_full else 0
    total = subtotal + delivery_fee

    return GroupOrderHostView(
        invite_code=group.invite_code,
        share_url=share_url,
        title=group.title,
        host_user_id=group.host_user_id,
        restaurant_id=group.restaurant_id,
        restaurant_name=rest.name if rest else None,
        hide_prices=group.hide_prices,
        status=group.status,
        basket_version=group.basket_version or 1,
        expires_at=exp_iso,
        order_id=group.order_id,
        members=members_out,
        items=items_full,
        participants=list(p_full.values()),
        subtotal=subtotal,
        delivery_fee=delivery_fee,
        total=total,
        requires_high_value_confirm=total > get_settings().high_value_order_threshold,
    ).model_dump()


def create_group_order(
    db: Session,
    user: User,
    title: str = "Group Order",
    *,
    hide_prices: bool = False,
    ttl_minutes: int = 120,
) -> dict[str, Any]:
    ttl_clamped = max(5, min(int(ttl_minutes), 24 * 60))
    code = f"GRP-{secrets.token_hex(16).upper()}"
    group = GroupOrder(
        invite_code=code,
        host_user_id=user.id,
        title=(title or "Group Order").strip()[:160],
        hide_prices=bool(hide_prices),
        status="OPEN",
        basket_version=1,
        expires_at=utcnow() + timedelta(minutes=ttl_clamped),
    )
    db.add(group)
    db.flush()
    db.add(
        GroupMember(
            invite_code=code,
            user_id=user.id,
            user_name=user.name,
            role="host",
            status="active",
        )
    )
    db.commit()
    return _serialize_group_for_user(db, _load_group(db, code), user)


def join_group_order(db: Session, user: User, invite_code: str) -> dict[str, Any]:
    group = _load_group(db, invite_code)
    if group.status in ("REVOKED", "EXPIRED", "ORDERED"):
        raise GuardrailError("GROUP_UNAVAILABLE", f"Group order '{group.invite_code}' is {group.status}.", status_code=409)

    member = next((m for m in group.members if m.user_id == user.id), None)
    if member:
        if member.status == "removed":
            raise GuardrailError("MEMBER_REMOVED", "You were removed from this group order by the host.", status_code=403)
    else:
        if group.status == "LOCKED":
            raise GuardrailError(
                "GROUP_LOCKED",
                f"Group order '{group.invite_code}' is locked and not accepting new participants.",
                status_code=409,
            )
        db.add(
            GroupMember(
                invite_code=group.invite_code,
                user_id=user.id,
                user_name=user.name,
                role="host" if user.id == group.host_user_id else "participant",
                status="active",
            )
        )
        group.basket_version = (group.basket_version or 1) + 1
        db.commit()
    return _serialize_group_for_user(db, _load_group(db, invite_code), user)


def get_group_order(db: Session, viewer: User, invite_code: str) -> dict[str, Any]:
    group = _load_group(db, invite_code)
    return _serialize_group_for_user(db, group, viewer)


def add_group_order_item(db: Session, user: User, invite_code: str, dish_id: str, quantity: int = 1) -> dict[str, Any]:
    group = _load_group(db, invite_code)
    if group.status != "OPEN":
        raise GuardrailError("GROUP_CLOSED", f"Group order '{group.invite_code}' is {group.status}.", status_code=409)
    if quantity < 1 or quantity > 50:
        raise GuardrailError("INVALID_QUANTITY", "Quantity must be between 1 and 50.", status_code=400)

    # Ensure caller is host or active member (cannot be removed)
    if user.id != group.host_user_id:
        member = next((m for m in group.members if m.user_id == user.id), None)
        if member and member.status == "removed":
            raise GuardrailError("MEMBER_REMOVED", "You were removed from this group order by the host.", status_code=403)
        if not member:
            db.add(
                GroupMember(
                    invite_code=group.invite_code,
                    user_id=user.id,
                    user_name=user.name,
                    role="participant",
                    status="active",
                )
            )
            db.flush()

    did = dish_id.strip().upper()
    dish = db.get(Dish, did)
    if not dish:
        raise GuardrailError("DISH_NOT_FOUND", f"Dish '{did}' not found.", status_code=404)
    rest = db.get(Restaurant, dish.restaurant_id)
    if not rest:
        raise GuardrailError("RESTAURANT_NOT_FOUND", f"Restaurant '{dish.restaurant_id}' not found.", status_code=404)

    # Enforce hard-coded diet, allergen & open-restaurant guardrails for the user adding the item!
    enforce_can_add_dish(user, rest, dish)

    if group.restaurant_id and group.restaurant_id != rest.id:
        raise GuardrailError(
            "DIFFERENT_RESTAURANT",
            f"This group order is locked to restaurant {group.restaurant_id}.",
            status_code=409,
        )
    group.restaurant_id = rest.id
    db.add(
        GroupOrderItem(
            invite_code=group.invite_code,
            user_id=user.id,
            user_name=user.name,
            restaurant_id=rest.id,
            dish_id=dish.id,
            quantity=quantity,
            unit_price=dish.price,
            dish_name=dish.name,
        )
    )
    group.basket_version = (group.basket_version or 1) + 1
    db.commit()
    return _serialize_group_for_user(db, _load_group(db, invite_code), user)


def update_group_order_item(db: Session, user: User, invite_code: str, item_id: int, quantity: int) -> dict[str, Any]:
    group = _load_group(db, invite_code)
    is_host = user.id == group.host_user_id
    if not is_host:
        _require_active_member(group, user)
    if group.status != "OPEN" and not (is_host and group.status == "LOCKED"):
        raise GuardrailError("GROUP_CLOSED", f"Group order '{group.invite_code}' is {group.status}.", status_code=409)

    item = db.get(GroupOrderItem, item_id)
    if not item or item.invite_code != group.invite_code:
        raise GuardrailError("GROUP_ITEM_NOT_FOUND", "Item not found in this group order.", status_code=404)
    if item.user_id != user.id and not is_host:
        raise GuardrailError("FORBIDDEN", "Only the item owner or group host can edit this item.", status_code=403)

    if quantity <= 0:
        db.delete(item)
        db.flush()
        remaining = db.scalars(select(GroupOrderItem).where(GroupOrderItem.invite_code == group.invite_code)).all()
        if not remaining:
            group.restaurant_id = None
    else:
        if quantity > 50:
            raise GuardrailError("INVALID_QUANTITY", "Quantity must be between 1 and 50.", status_code=400)
        item.quantity = quantity

    group.basket_version = (group.basket_version or 1) + 1
    db.commit()
    return _serialize_group_for_user(db, _load_group(db, invite_code), user)


def remove_group_order_item(db: Session, user: User, invite_code: str, item_id: int) -> dict[str, Any]:
    return update_group_order_item(db, user, invite_code, item_id, 0)


def remove_group_member(db: Session, host: User, invite_code: str, member_user_id: str) -> dict[str, Any]:
    group = _load_group(db, invite_code)
    _require_host(group, host)
    if member_user_id == host.id:
        raise GuardrailError("CANNOT_REMOVE_HOST", "The host cannot remove themselves.", status_code=400)
    member = next((m for m in group.members if m.user_id == member_user_id), None)
    if not member:
        raise GuardrailError("MEMBER_NOT_FOUND", "Participant not found in this group order.", status_code=404)

    member.status = "removed"
    member.removed_at = utcnow()
    for item in list(group.items):
        if item.user_id == member_user_id:
            db.delete(item)
    db.flush()
    remaining = db.scalars(select(GroupOrderItem).where(GroupOrderItem.invite_code == group.invite_code)).all()
    if not remaining:
        group.restaurant_id = None
    group.basket_version = (group.basket_version or 1) + 1
    db.commit()
    return _serialize_group_for_user(db, _load_group(db, invite_code), host)


def set_group_lock(db: Session, host: User, invite_code: str, *, locked: bool) -> dict[str, Any]:
    group = _load_group(db, invite_code)
    _require_host(group, host)
    if group.status in ("ORDERED", "REVOKED", "EXPIRED"):
        raise GuardrailError("GROUP_CLOSED", f"Cannot lock/unlock a {group.status} group order.", status_code=409)
    if locked:
        group.status = "LOCKED"
        group.locked_at = utcnow()
    else:
        group.status = "OPEN"
        group.locked_at = None
    group.basket_version = (group.basket_version or 1) + 1
    db.commit()
    return _serialize_group_for_user(db, _load_group(db, invite_code), host)


def update_group_settings(
    db: Session,
    host: User,
    invite_code: str,
    *,
    hide_prices: bool | None = None,
    title: str | None = None,
) -> dict[str, Any]:
    group = _load_group(db, invite_code)
    _require_host(group, host)
    if group.status in ("ORDERED", "REVOKED", "EXPIRED"):
        raise GuardrailError("GROUP_CLOSED", f"Cannot update a {group.status} group order.", status_code=409)
    if hide_prices is not None:
        group.hide_prices = bool(hide_prices)
    if title is not None and title.strip():
        group.title = title.strip()[:120]
    group.basket_version = (group.basket_version or 1) + 1
    db.commit()
    return _serialize_group_for_user(db, _load_group(db, invite_code), host)


def revoke_group_order(db: Session, host: User, invite_code: str) -> dict[str, Any]:
    group = _load_group(db, invite_code)
    _require_host(group, host)
    if group.status == "ORDERED":
        raise GuardrailError("GROUP_ALREADY_ORDERED", "Cannot revoke a group order that is already placed.", status_code=409)
    group.status = "REVOKED"
    group.revoked_at = utcnow()
    group.basket_version = (group.basket_version or 1) + 1
    db.commit()
    return _serialize_group_for_user(db, _load_group(db, invite_code), host)


def checkout_group_order(
    db: Session,
    host: User,
    invite_code: str,
    *,
    confirm_high_value: bool = False,
) -> dict[str, Any]:
    group = _load_group(db, invite_code)
    _require_host(group, host)
    if group.status in ("ORDERED", "REVOKED", "EXPIRED"):
        raise GuardrailError("GROUP_CLOSED", f"Group order '{group.invite_code}' is {group.status}.", status_code=409)
    if not group.items or not group.restaurant_id:
        raise GuardrailError("EMPTY_GROUP", "Cannot check out an empty group order.", status_code=400)

    rest = db.get(Restaurant, group.restaurant_id)
    if not rest or not rest.is_open:
        raise GuardrailError("RESTAURANT_CLOSED", "The group's restaurant is currently closed.", status_code=400)

    snapshot: list[dict[str, Any]] = []
    subtotal = 0
    max_prep = 0
    for item in group.items:
        dish = db.get(Dish, item.dish_id)
        if not dish:
            raise GuardrailError("DISH_NOT_FOUND", f"Dish '{item.dish_id}' is no longer available.", status_code=404)
        # Revalidate each item against its owner's CURRENT diet/allergen profile at checkout
        owner = db.get(User, item.user_id)
        if owner is not None:
            enforce_can_add_dish(owner, rest, dish)
        line_total = dish.price * item.quantity
        subtotal += line_total
        max_prep = max(max_prep, dish.prep_minutes)
        snapshot.append(
            {
                "dish_id": dish.id,
                "restaurant_id": rest.id,
                "restaurant_name": rest.name,
                "dish_name": dish.name,
                "veg_type": dish.veg_type,
                "jain_friendly": dish.jain_friendly,
                "spice_level": dish.spice_level,
                "allergens": dish.allergens or [],
                "unit_price": dish.price,
                "quantity": item.quantity,
                "line_total": line_total,
                "prep_minutes": dish.prep_minutes,
                "notes": f"Added by {item.user_name}",
            }
        )

    delivery_fee = get_settings().delivery_fee_rupees
    total = subtotal + delivery_fee
    threshold = get_settings().high_value_order_threshold
    if total > threshold and not confirm_high_value:
        raise GuardrailError(
            "HIGH_VALUE_RECONFIRM_REQUIRED",
            f"Group order total Rs.{total} exceeds Rs.{threshold}. Pass confirm_high_value=true to check out.",
            status_code=400,
            details={"total": total, "threshold": threshold},
        )

    from sqlalchemy import update as sql_update

    _, eta_minutes = calculate_eta_minutes(max_prep, host.lat, host.lng, rest.lat, rest.lng)
    now = utcnow()
    order_id = f"ORD-{secrets.token_hex(5).upper()}"
    # Atomic conditional status transition prevents concurrent double-checkout of a group order.
    claim = db.execute(
        sql_update(GroupOrder)
        .where(GroupOrder.invite_code == group.invite_code, GroupOrder.status.in_(["OPEN", "LOCKED"]))
        .values(status="ORDERED", order_id=order_id, locked_at=group.locked_at or now, basket_version=(group.basket_version or 1) + 1)
    )
    if claim.rowcount != 1:
        db.rollback()
        raise GuardrailError("GROUP_CLOSED", f"Group order '{group.invite_code}' has already been checked out or closed.", status_code=409)

    order = Order(
        id=order_id,
        user_id=host.id,
        restaurant_id=rest.id,
        confirmation_id=f"GRPCONF-{group.invite_code}",
        items=snapshot,
        subtotal=subtotal,
        delivery_fee=delivery_fee,
        total=total,
        eta_minutes=eta_minutes,
        delivery_address=host.address,
        status="PLACED",
        status_updated_at=now,
        placed_at=now,
        manual_stage_offset=0,
    )
    db.add(order)
    db.commit()
    return {
        "group_invite_code": group.invite_code,
        "order_id": order_id,
        "status": "PLACED",
        "restaurant_id": rest.id,
        "restaurant_name": rest.name,
        "subtotal": subtotal,
        "delivery_fee": delivery_fee,
        "total": total,
        "eta_minutes": eta_minutes,
        "delivery_address": host.address,
    }


# ---------- B4: Time-of-Day & Weather Suggestions ----------


def _get_live_weather(city: str, lat: float, lng: float) -> dict[str, Any]:
    key = city.strip().lower()
    now_ts = time.time()
    cached = _WEATHER_CACHE.get(key)
    if cached and (now_ts - cached[0]) < _WEATHER_TTL_SECONDS:
        return cached[1]

    weather = {"temp_c": None, "precipitation_mm": 0.0, "condition": "clear", "source": "fallback"}
    try:
        r = httpx.get(
            "https://api.open-meteo.com/v1/forecast",
            params={
                "latitude": lat,
                "longitude": lng,
                "current": "temperature_2m,precipitation,weather_code",
            },
            timeout=2.5,
        )
        if r.status_code == 200:
            cur = r.json().get("current") or {}
            temp = cur.get("temperature_2m")
            precip = float(cur.get("precipitation") or 0.0)
            wcode = int(cur.get("weather_code") or 0)
            if precip > 0.2 or wcode >= 51:
                cond = "rainy"
            elif temp is not None and temp >= 32:
                cond = "hot"
            elif temp is not None and temp <= 20:
                cond = "cool"
            else:
                cond = "pleasant"
            weather = {"temp_c": temp, "precipitation_mm": precip, "condition": cond, "source": "open-meteo"}
    except Exception:
        pass

    _WEATHER_CACHE[key] = (now_ts, weather)
    return weather


def get_contextual_suggestions(db: Session, user: User, city: str | None = None, *, use_live_weather: bool = True) -> dict[str, Any]:
    display_city, lat, lng, _addr = normalize_city_profile(city or user.city)
    hour = datetime.now(IST).hour

    if 5 <= hour < 11:
        time_slot = "breakfast"
        preferred_cuisines = ["South Indian", "Healthy"]
        reason = "Fresh, energizing breakfast picks for your morning."
    elif 11 <= hour < 16:
        time_slot = "lunch"
        preferred_cuisines = ["North Indian", "Biryani", "South Indian", "Healthy"]
        reason = "Filling lunch picks tailored to your diet and allergies."
    elif 16 <= hour < 19:
        time_slot = "evening_snack"
        preferred_cuisines = ["Street Food", "Desserts", "South Indian"]
        reason = "Quick evening bites for your snack break."
    elif 19 <= hour < 23:
        time_slot = "dinner"
        preferred_cuisines = ["North Indian", "Chinese", "Biryani", "Seafood"]
        reason = "Comforting dinner picks open right now."
    else:
        time_slot = "late_night"
        preferred_cuisines = ["Biryani", "Chinese", "Street Food", "Desserts"]
        reason = "Late-night cravings from open kitchens."

    weather = _get_live_weather(display_city, lat, lng) if use_live_weather else {"temp_c": None, "precipitation_mm": 0.0, "condition": "pleasant", "source": "disabled"}
    if weather["condition"] == "rainy":
        preferred_cuisines = ["Street Food", "Chinese", "North Indian"]
        reason = f"Rainy in {display_city}: warm, comforting bites recommended."
    elif weather["condition"] == "hot":
        preferred_cuisines = ["Healthy", "Desserts", "South Indian"]
        reason = f"Warm ({weather['temp_c']}°C) in {display_city}: lighter, refreshing picks."
    elif weather["condition"] == "cool":
        preferred_cuisines = ["North Indian", "Biryani", "Chinese"]
        reason = f"Cool ({weather['temp_c']}°C) in {display_city}: cozy hot dishes recommended."

    rests = db.scalars(
        select(Restaurant)
        .options(selectinload(Restaurant.dishes))
        .where(Restaurant.city.ilike(display_city), Restaurant.is_open.is_(True))
    ).all()

    suggestions: list[dict[str, Any]] = []
    for rest in sorted(rests, key=lambda r: (r.cuisine not in preferred_cuisines, -r.rating)):
        for d in sorted(rest.dishes, key=lambda x: (-x.rating, x.price)):
            safe, _ = evaluate_dish_safety(user, d)
            if safe and d.price <= user.default_budget:
                suggestions.append(
                    {
                        "dish_id": d.id,
                        "dish_name": d.name,
                        "restaurant_id": rest.id,
                        "restaurant_name": rest.name,
                        "cuisine": rest.cuisine,
                        "price": d.price,
                        "spice_level": d.spice_level,
                        "rating": d.rating,
                        "prep_minutes": d.prep_minutes,
                    }
                )
                break
        if len(suggestions) >= 6:
            break

    return {
        "city": display_city,
        "time_slot": time_slot,
        "weather": weather,
        "reason": reason,
        "suggestions": suggestions,
    }
