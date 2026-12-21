from __future__ import annotations

import json
from pathlib import Path

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.config import get_settings
from app.db import SessionLocal, init_db
from app.guardrails import normalize_city_profile
from app.models import Dish, Restaurant, User
from app.security import hash_password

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
]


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
        stats["sanitization"] = ingest_restaurant_descriptions(db, use_llm=False)  # type: ignore[assignment]
        return stats
    finally:
        if own_session:
            db.close()


if __name__ == "__main__":
    result = seed_database()
    print(f"Seed complete: {result}")
