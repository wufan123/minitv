"""Seed only the explicitly enabled demo database with original test-pattern clips."""
import os
from datetime import datetime, timezone

from sqlalchemy import select
from app.db import get_engine, make_session_factory
from app.modules.content.models import Drama, Episode, Tag, DramaTag, HomeGroup, DramaHomeGroup
from app.modules.content.service import transition_drama, transition_episode
from app.modules.billing.service import ensure_default_plans

if os.environ.get("APP_ENV") != "demo" or os.environ.get("DEMO_MODE") != "1":
    raise SystemExit("Demo seeding is disabled")

titles = ["都市奇遇 · 演示", "时光来信 · 演示", "星际旅人 · 演示"]
with make_session_factory(get_engine())() as db:
    ensure_default_plans(db)
    tag = db.scalar(select(Tag).where(Tag.name_en == "Demo"))
    if not tag:
        tag = Tag(name_en="Demo", name_zh="演示", category="genre")
        db.add(tag)
        db.flush()
    group = db.scalar(select(HomeGroup).where(HomeGroup.name == "演示剧场"))
    if not group:
        group = HomeGroup(name="演示剧场", position=0, status="active")
        db.add(group)
        db.flush()
    for index, title in enumerate(titles, 1):
        # Demo titles/covers may be edited in the admin; video IDs stay stable.
        existing_drama_id = db.scalar(select(Episode.drama_id).where(
            Episode.bunny_video_id.like(f"demo-{index}-%")).limit(1))
        drama = db.get(Drama, existing_drama_id) if existing_drama_id else db.scalar(
            select(Drama).where(Drama.title == title))
        if drama:
            continue
        drama = Drama(title=title, synopsis="用于验证播放、选集、金币解锁和后台管理的自制测试样片。不是正式短剧内容。",
                      cover_url=f"/demo/covers/{index}.svg", free_episode_count=1,
                      coin_price_per_episode=20, status="draft")
        db.add(drama)
        db.flush()
        transition_drama(db, drama, "in_review")
        for number in range(1, 4):
            episode = Episode(drama_id=drama.id, episode_number=number, title=f"第 {number} 集 · 演示",
                              duration_seconds=15, bunny_video_id=f"demo-{index}-{number}",
                              width=360, height=640, mime="video/mp4", status="not_uploaded")
            db.add(episode)
            db.flush()
            for state in ("transcoding", "in_review", "published"):
                transition_episode(db, episode, state)
        transition_drama(db, drama, "published")
        drama.published_at = datetime.now(timezone.utc)
        db.add(DramaTag(drama_id=drama.id, tag_id=tag.id))
        db.add(DramaHomeGroup(group_id=group.id, drama_id=drama.id, position_in_group=index - 1))
    db.commit()
print("Demo catalog initialized: 3 dramas, 3 episodes each; first episode free")
