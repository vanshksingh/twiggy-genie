from __future__ import annotations

import json
from datetime import datetime, timedelta, timezone
from pathlib import Path

from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from app.config import get_settings
from app.db import SessionLocal, init_db
from app.guardrails import evaluate_dish_safety, normalize_city_profile
from app.models import (
    CartItem,
    Dish,
    GroupOrder,
    Order,
    OrderConfirmation,
    PendingApproval,
    Restaurant,
    User,
)
from app.security import hash_password

IST = timezone(timedelta(hours=5, minutes=30))

DEMO_USERS = [
    {
        "id": "usr_demo_veg",
        "email": "demo.veg@twiggy.local",
        "password": "password123",
        "name": "Aarav (Veg Demo)",
        "city": "Bengaluru",
        "diet": "veg",
        "allergens": ["peanut"],
        "default_budget": 1000,
    },
    {
        "id": "usr_demo_jain",
        "email": "demo.jain@twiggy.local",
        "password": "password123",
        "name": "Diya (Jain Demo)",
        "city": "Mumbai",
        "diet": "jain",
        "allergens": ["gluten"],
        "default_budget": 1000,
    },
    {
        "id": "usr_demo_nonveg",
        "email": "demo.nonveg@twiggy.local",
        "password": "password123",
        "name": "Kabir (Non-Veg Demo)",
        "city": "Hyderabad",
        "diet": "nonveg",
        "allergens": ["shellfish"],
        "default_budget": 1000,
    },
]


DEMO_USERS_BY_EMAIL = {u["email"].lower(): u for u in DEMO_USERS}


def _seed_demo_orders(db: Session, only_email: str | None = None) -> int:
    """Seed idempotent DELIVERED order history across all meal slots so G2 preferences work any time of day."""
    added = 0
    now_ist = datetime.now(IST)
    # 6 past orders covering morning (09:00), lunch (13:30), and dinner (20:30) IST
    slots = [
        (1, 20, 30),
        (2, 13, 30),
        (4, 9, 0),
        (5, 20, 15),
        (7, 13, 15),
        (9, 9, 30),
    ]
    target_users = [u for u in DEMO_USERS if only_email is None or u["email"].lower() == only_email.lower()]
    for u in target_users:
        user = db.scalar(select(User).where(User.email == u["email"]))
        if not user:
            continue
        existing_cnt = db.scalar(select(func.count(Order.id)).where(Order.user_id == user.id)) or 0
        if existing_cnt > 0:
            continue

        rests = db.scalars(
            select(Restaurant)
            .where(Restaurant.city == user.city, Restaurant.is_open.is_(True))
            .order_by(Restaurant.rating.desc(), Restaurant.id.asc())
        ).all()
        candidates: list[tuple[Restaurant, list[Dish]]] = []
        for r in rests:
            dishes = db.scalars(
                select(Dish).where(Dish.restaurant_id == r.id).order_by(Dish.rating.desc(), Dish.price.asc())
            ).all()
            safe = [d for d in dishes if evaluate_dish_safety(user, d)[0]]
            if user.diet == "nonveg":
                nv = [d for d in safe if d.veg_type == "nonveg"]
                if len(nv) >= 1 and len(safe) >= 2:
                    candidates.append((r, nv[:1] + [d for d in safe if d.id != nv[0].id][:2]))
            elif len(safe) >= 2:
                candidates.append((r, safe[:3]))
            if len(candidates) >= 3:
                break

        if not candidates:
            continue

        # 3 orders from favorite restaurant (keeps G2 "your usual" strong), plus 2 and 1 from other restaurants for variety.
        slot_rest_idx = [0, 1, 0, 2, 0, 1]
        for idx, (days_ago, hour, minute) in enumerate(slots):
            chosen_rest, chosen_dishes = candidates[slot_rest_idx[idx] % len(candidates)]
            placed_ist = (now_ist - timedelta(days=days_ago)).replace(hour=hour, minute=minute, second=0, microsecond=0)
            placed_utc = placed_ist.astimezone(timezone.utc)
            # Repeat the primary favorite dish across favorite-restaurant orders so "your usual" stays strong all day
            primary = chosen_dishes[0]
            pair_dish = chosen_dishes[1] if idx % 2 == 0 and len(chosen_dishes) > 1 else chosen_dishes[-1]
            order_dishes = [primary] if idx % 3 == 2 else [primary, pair_dish]
            items_json = []
            subtotal = 0
            for d in order_dishes:
                items_json.append(
                    {
                        "dish_id": d.id,
                        "dish_name": d.name,
                        "restaurant_id": chosen_rest.id,
                        "restaurant_name": chosen_rest.name,
                        "veg_type": d.veg_type,
                        "jain_friendly": bool(d.jain_friendly),
                        "spice_level": d.spice_level,
                        "allergens": list(d.allergens or []),
                        "prep_minutes": int(d.prep_minutes or 15),
                        "quantity": 1,
                        "unit_price": d.price,
                        "line_total": d.price,
                    }
                )
                subtotal += d.price

            oid = f"ORD-SEED-{user.id[-4:].upper()}-{idx + 1}"
            conf_id = f"CNF-SEED-{user.id[-4:].upper()}-{idx + 1}"
            if db.get(Order, oid):
                continue
            db.add(
                Order(
                    id=oid,
                    user_id=user.id,
                    restaurant_id=chosen_rest.id,
                    confirmation_id=conf_id,
                    items=items_json,
                    subtotal=subtotal,
                    delivery_fee=0,
                    total=subtotal,
                    eta_minutes=28 + (idx % 3) * 4,
                    delivery_address=user.address,
                    status="DELIVERED",
                    status_updated_at=placed_utc + timedelta(minutes=32),
                    placed_at=placed_utc,
                    manual_stage_offset=5,
                )
            )
            added += 1
    return added


def seed_database(db: Session | None = None, dataset_dir: str | Path | None = None) -> dict[str, int]:
    own_session = db is None
    if own_session:
        init_db()
        db = SessionLocal()

    assert db is not None
    stats = {"restaurants_added": 0, "dishes_added": 0, "demo_users_added": 0}
    try:
        ds_path = Path(dataset_dir or get_settings().dataset_dir)
        rest_count = db.scalar(select(func.count(Restaurant.id))) or 0
        if rest_count == 0:
            restaurants_file = ds_path / "restaurants.json"
            with restaurants_file.open("r", encoding="utf-8") as f:
                restaurants_data = json.load(f)
            for row in restaurants_data:
                db.add(
                    Restaurant(
                        id=row["id"],
                        name=row["name"],
                        city=row["city"],
                        cuisine=row["cuisine"],
                        description=row.get("description", ""),
                        lat=float(row["lat"]),
                        lng=float(row["lng"]),
                        rating=float(row["rating"]),
                        open_hours=row.get("open_hours", "10:00-23:00"),
                        is_open=bool(row.get("is_open", True)),
                        price_band=int(row.get("price_band", 2)),
                    )
                )
                stats["restaurants_added"] += 1
            db.flush()

        dish_count = db.scalar(select(func.count(Dish.id))) or 0
        if dish_count == 0:
            dishes_file = ds_path / "dishes.json"
            with dishes_file.open("r", encoding="utf-8") as f:
                dishes_data = json.load(f)
            for row in dishes_data:
                db.add(
                    Dish(
                        id=row["id"],
                        restaurant_id=row["restaurant_id"],
                        name=row["name"],
                        veg_type=row["veg_type"],
                        jain_friendly=bool(row.get("jain_friendly", False)),
                        spice_level=int(row.get("spice_level", 2)),
                        allergens=[str(a).strip().lower() for a in row.get("allergens", []) if str(a).strip()],
                        price=int(row["price"]),
                        prep_minutes=int(row.get("prep_minutes", 15)),
                        rating=float(row.get("rating", 4.0)),
                    )
                )
                stats["dishes_added"] += 1

        for u in DEMO_USERS:
            existing = db.scalar(select(User).where(User.email == u["email"]))
            if not existing:
                city, lat, lng, addr = normalize_city_profile(u["city"])
                db.add(
                    User(
                        id=u["id"],
                        email=u["email"],
                        password_hash=hash_password(u["password"]),
                        name=u["name"],
                        address=addr,
                        city=city,
                        lat=lat,
                        lng=lng,
                        diet=u["diet"],
                        allergens=u["allergens"],
                        allergens_confirmed=True,
                        default_budget=u["default_budget"],
                        is_eval_user=False,
                    )
                )
                stats["demo_users_added"] += 1

        from app.sanitization.pipeline import ingest_restaurant_descriptions
        db.commit()
        stats["demo_orders_added"] = _seed_demo_orders(db)
        db.commit()
        stats["sanitization"] = ingest_restaurant_descriptions(db, use_llm=False)  # type: ignore[assignment]
        return stats
    finally:
        if own_session:
            db.close()


def reset_demo_user(db: Session, user: User) -> bool:
    """Reset a demo account back to its clean default profile, empty cart, and seeded delivered history."""
    spec = DEMO_USERS_BY_EMAIL.get(user.email.lower())
    if not spec:
        return False

    city, lat, lng, addr = normalize_city_profile(spec["city"])
    user.name = spec["name"]
    user.address = addr
    user.city = city
    user.lat = lat
    user.lng = lng
    user.diet = spec["diet"]
    user.allergens = list(spec["allergens"])
    user.allergens_confirmed = True
    user.default_budget = spec["default_budget"]
    user.cart_version = 1
    user.address_version = 1

    db.execute(delete(CartItem).where(CartItem.user_id == user.id))
    db.execute(delete(PendingApproval).where(PendingApproval.user_id == user.id))
    db.execute(delete(OrderConfirmation).where(OrderConfirmation.user_id == user.id))
    db.execute(delete(Order).where(Order.user_id == user.id))
    db.execute(delete(GroupOrder).where(GroupOrder.host_user_id == user.id))
    db.flush()

    _seed_demo_orders(db, only_email=user.email)
    db.commit()
    db.refresh(user)
    return True


if __name__ == "__main__":
    result = seed_database()
    print(f"Seed complete: {result}")
