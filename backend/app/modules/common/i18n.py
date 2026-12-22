"""Translation lookup, persistence, and fallback helpers.

Backed by the polymorphic ``translations`` table so operator-configured text
fields can be localized without altering existing entity schemas.
"""

from __future__ import annotations

from collections.abc import Iterable

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.modules.ops.config_models import Translation

SUPPORTED_LOCALES: tuple[str, ...] = ("en", "zh", "hi", "bn")
EXTRA_LOCALES: tuple[str, ...] = ("hi", "bn")
ALL_TRANSLATION_LOCALES: tuple[str, ...] = ("zh", "hi", "bn")

# Registry of translatable entity types and their supported fields.
TRANSLATABLE_FIELDS: dict[str, tuple[str, ...]] = {
    "drama": ("title", "synopsis"),
    "episode": ("title",),
    "tag": ("name",),
    "home_group": ("name",),
    "channel_tab": ("title",),
    "banner": ("kicker", "headline"),
    "hot_search": ("term",),
    "copy_entry": ("value",),
    "plan": ("name",),
    "legal_page": ("title", "body"),
    "marketing_stat": ("label",),
    "testimonial": ("body",),
    "push": ("title", "body"),
}


def normalize_locale(locale: str | None) -> str:
    """Normalize an incoming locale string to one of SUPPORTED_LOCALES."""
    if not locale:
        return "en"
    primary = locale.strip().lower().replace("_", "-").split("-")[0]
    return primary if primary in SUPPORTED_LOCALES else "en"


def load_translations(
    db: Session,
    entity_type: str,
    entity_ids: Iterable[int | str],
    *,
    fields: Iterable[str] | None = None,
    locale: str,
) -> dict[tuple[str, str], str]:
    """Batch-load translations for one locale: (str(entity_id), field) -> value."""
    loc = normalize_locale(locale)
    if loc == "en":
        return {}
    ids = list({str(eid) for eid in entity_ids if eid is not None})
    if not ids:
        return {}
    stmt = select(Translation).where(
        Translation.entity_type == entity_type,
        Translation.entity_id.in_(ids),
        Translation.locale == loc,
    )
    if fields is not None:
        field_list = list(fields)
        if not field_list:
            return {}
        stmt = stmt.where(Translation.entity_field.in_(field_list))
    rows = db.scalars(stmt).all()
    return {(row.entity_id, row.entity_field): row.value for row in rows if row.value}


def load_all_translations(
    db: Session,
    entity_type: str,
    entity_ids: Iterable[int | str],
    *,
    fields: Iterable[str] | None = None,
) -> dict[tuple[str, str], dict[str, str]]:
    """Batch-load translations for all locales: (str(entity_id), field) -> {locale: value}."""
    ids = list({str(eid) for eid in entity_ids if eid is not None})
    if not ids:
        return {}
    stmt = select(Translation).where(
        Translation.entity_type == entity_type,
        Translation.entity_id.in_(ids),
    )
    if fields is not None:
        field_list = list(fields)
        if not field_list:
            return {}
        stmt = stmt.where(Translation.entity_field.in_(field_list))
    result: dict[tuple[str, str], dict[str, str]] = {}
    for row in db.scalars(stmt).all():
        if not row.value:
            continue
        result.setdefault((row.entity_id, row.entity_field), {})[row.locale] = row.value
    return result


def localized(
    translations: dict[tuple[str, str], str],
    entity_id: int | str,
    field: str,
    locale: str,
    *,
    fallback: str = "",
    zh_fallback: str = "",
) -> str:
    """Resolve one localized value with safe fallback chain.

    Order: translations[(entity_id, field)] -> zh_fallback (when locale == 'zh') -> fallback -> "".
    """
    loc = normalize_locale(locale)
    if loc == "en":
        return fallback or ""
    hit = translations.get((str(entity_id), field), "")
    if hit:
        return hit
    if loc == "zh" and zh_fallback:
        return zh_fallback
    return fallback or ""


def localized_ad_title(item: dict, locale: str) -> str:
    """Resolve HomeAds JSONB item title for the requested locale."""
    loc = normalize_locale(locale)
    base = str(item.get("title") or "")
    if loc == "en":
        return base
    return str(item.get(f"title_{loc}") or "").strip() or base


def set_translations(
    db: Session,
    entity_type: str,
    entity_id: int | str,
    field: str,
    values: dict[str, str | None],
) -> None:
    """Upsert or clear translations for one (entity_type, entity_id, field) inside the active transaction.

    - ``None`` value: leave untouched.
    - Empty/whitespace string: delete existing translation row.
    - Non-empty string: insert or update row.
    """
    eid = str(entity_id)
    for raw_loc, raw_val in values.items():
        if raw_val is None:
            continue
        loc = normalize_locale(raw_loc)
        if loc == "en":
            continue
        val = raw_val.strip()
        existing = db.scalar(
            select(Translation).where(
                Translation.entity_type == entity_type,
                Translation.entity_id == eid,
                Translation.entity_field == field,
                Translation.locale == loc,
            )
        )
        if not val:
            if existing is not None:
                db.delete(existing)
        elif existing is not None:
            existing.value = val
        else:
            db.add(
                Translation(
                    entity_type=entity_type,
                    entity_id=eid,
                    entity_field=field,
                    locale=loc,
                    value=val,
                )
            )


def delete_translations(db: Session, entity_type: str, entity_id: int | str) -> None:
    """Remove all translations attached to a deleted entity."""
    db.execute(
        delete(Translation).where(
            Translation.entity_type == entity_type,
            Translation.entity_id == str(entity_id),
        )
    )


def translation_fields(
    all_trans: dict[tuple[str, str], dict[str, str]],
    entity_id: int | str,
    field: str,
    *,
    locales: Iterable[str] = ALL_TRANSLATION_LOCALES,
    prefix: str | None = None,
) -> dict[str, str]:
    """Build admin serialization dict like ``{"title_zh": "...", "title_hi": "...", "title_bn": "..."}``."""
    bucket = all_trans.get((str(entity_id), field), {})
    key_prefix = field if prefix is None else prefix
    return {f"{key_prefix}_{loc}": bucket.get(loc, "") for loc in locales}


def find_translated_entity_ids(
    db: Session,
    entity_type: str,
    field: str,
    query: str,
) -> set[int]:
    """Find integer entity IDs whose translation matches ``query`` (case-insensitive substring)."""
    term = query.strip()
    if not term:
        return set()
    rows = db.scalars(
        select(Translation.entity_id).where(
            Translation.entity_type == entity_type,
            Translation.entity_field == field,
            Translation.value.ilike(f"%{term}%"),
        )
    ).all()
    out: set[int] = set()
    for raw in rows:
        try:
            out.add(int(raw))
        except ValueError:
            continue
    return out
