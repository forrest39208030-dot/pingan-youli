"""平安有礼 • 仅在回环地址运行的双端课堂演示。"""

import base64
import binascii
import hmac
import json
import os
import re
import secrets
import sqlite3
import time
from collections import Counter
from contextlib import closing
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import urlsplit

from flask import Flask, g, jsonify, request, send_file
from werkzeug.exceptions import HTTPException

ROOT = Path(__file__).resolve().parent
GIFTS = {7: "鸡蛋礼盒", 14: "牛奶礼盒", 30: "生活暖心礼"}
PROGRESS = ("sent", "transit", "delivery", "arrived")
LABELS = dict(sent="已寄出", transit="运输中", delivery="派送中", arrived="已送达，请老人确认收货", done="已确认收货")
ADDRESS = ("recipient", "phone", "address", "carrier")
SHANGHAI = timezone(timedelta(hours=8))

# 七张表用 elder_id 隔离主线和临时体验，切回主线时只清理临时家庭的数据。
# 复合主键保证每天只签到一次，每个里程碑只解锁一次、只建一张订单。
SCHEMA = """
CREATE TABLE IF NOT EXISTS users (
  elder_id INTEGER, role TEXT, name TEXT, phone TEXT, token TEXT, allow_main INTEGER DEFAULT 0,
  PRIMARY KEY(elder_id,role)
);
CREATE TABLE IF NOT EXISTS settings (
  elder_id INTEGER PRIMARY KEY, scene TEXT UNIQUE, active INTEGER, bound INTEGER,
  code TEXT, since TEXT, clock TEXT, remind TEXT DEFAULT '09:00',
  cutoff TEXT DEFAULT '18:00', share INTEGER DEFAULT 0, infer INTEGER DEFAULT 1,
  scene_id TEXT, revision TEXT, trial_day INTEGER, code_until INTEGER DEFAULT 0
);
CREATE UNIQUE INDEX IF NOT EXISTS current_scene ON settings(active) WHERE active=1;
CREATE TABLE IF NOT EXISTS checkins (
  elder_id INTEGER, date TEXT, time TEXT, source TEXT, photo TEXT, location TEXT,
  PRIMARY KEY(elder_id,date)
);
CREATE TABLE IF NOT EXISTS rewards (
  elder_id INTEGER, day INTEGER, unlocked TEXT,
  PRIMARY KEY(elder_id,day)
);
CREATE TABLE IF NOT EXISTS gift_orders (
  elder_id INTEGER, day INTEGER, status TEXT, recipient TEXT, phone TEXT, address TEXT,
  carrier TEXT DEFAULT '', tracking TEXT DEFAULT '', sent_at TEXT DEFAULT '',
  events TEXT DEFAULT '[]', received_at TEXT DEFAULT '',
  PRIMARY KEY(elder_id,day),
  FOREIGN KEY(elder_id,day) REFERENCES rewards(elder_id,day)
);
CREATE TABLE IF NOT EXISTS memories (
  elder_id INTEGER, kind TEXT, content TEXT, source TEXT, updated TEXT, status TEXT,
  PRIMARY KEY(elder_id,kind)
);
CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT, elder_id INTEGER, date TEXT, type TEXT,
  text TEXT, time TEXT, day INTEGER, read INTEGER DEFAULT 0,
  resolved INTEGER DEFAULT 0, contact TEXT DEFAULT ''
);
CREATE UNIQUE INDEX IF NOT EXISTS daily_notice ON notifications(elder_id,date,type)
  WHERE type IN ('miss','remind');
"""


class Invalid(Exception):
    def __init__(self, message, status=400):
        self.message, self.status = message, status


def require(condition, message, status=400):
    if not condition:
        raise Invalid(message, status)


def string(payload, key, length=100):
    value = payload.get(key, "")
    require(isinstance(value, str) and len(value) <= length and "\x00" not in value,
            "请检查输入内容和长度")
    return value.strip()


def clock(text):
    require(re.fullmatch(r"(?:[01][0-9]|2[0-3]):[0-5][0-9]", text), "请检查时间")
    return text


def phone(number):
    if number:
        require(re.fullmatch(r"[0-9 ()+-]+", number) and 7 <= len(re.sub(r"\D", "", number)) <= 15,
                "请填写正确的联系电话")
    return number


# 日期跟随上海自然日，时分由当前场景指定。这样更换电脑时区也不会改变签到日界线。
def shanghai_day():
    return datetime.now(SHANGHAI).date()


def sql(query, *args):
    return g.db.execute(query, args)


def one(query, *args):
    return sql(query, *args).fetchone()


def connect(filename):
    db = sqlite3.connect(filename, timeout=8)
    db.row_factory = sqlite3.Row
    db.execute("PRAGMA foreign_keys=ON")
    return db


def upgrade():
    """旧版仅有主线和超时场景，扩展列时保留原有签到、奖励、订单与设置。"""
    columns = {r["name"] for r in sql("PRAGMA table_info(settings)")}
    for field, kind in (("scene_id", "TEXT"), ("revision", "TEXT"), ("trial_day", "INTEGER"),
                        ("code_until", "INTEGER DEFAULT 0")):
        if field not in columns:
            sql(f"ALTER TABLE settings ADD COLUMN {field} {kind}")
    if "allow_main" not in {r["name"] for r in sql("PRAGMA table_info(users)")}:
        sql("ALTER TABLE users ADD COLUMN allow_main INTEGER DEFAULT 0")
        # 旧版曾将主线令牌复用于超时场景。升级时使旧身份失效，重新登录即可恢复。
        sql("UPDATE users SET token=lower(hex(randomblob(32)))")
        sql("UPDATE settings SET code=''")
    sql("UPDATE settings SET scene_id=lower(hex(randomblob(16))) WHERE scene_id IS NULL")
    sql("UPDATE settings SET revision=lower(hex(randomblob(16))) WHERE revision IS NULL")


def seed(scene="main", trial_day=None):
    """两个临时场景共用独立的家庭位置，返回主线时完整移除该位置的数据。"""
    branch = scene != "main"
    eid = 2 if branch else 1
    today = shanghai_day()
    # 体验第 N 天时只预置 N−1 条历史记录，留给老人现场签到。更早的里程碑按达成日期补齐。
    count = (trial_day or 7) - 1
    since = (today - timedelta(days=count)).isoformat()
    simulated = "18:01" if scene == "late" else "09:12"
    sql("UPDATE settings SET active=0")
    sql("""INSERT INTO settings(elder_id,scene,active,bound,code,since,clock,share,
           scene_id,revision,trial_day,remind) VALUES (?,?,1,?,'',?,?,?,?,?,?,?)""",
        eid, scene, branch, since, simulated, branch, secrets.token_hex(16),
        secrets.token_hex(16), trial_day, "08:30" if trial_day else "09:00")
    for role, name, tel in (("elder", "王奶奶", "00000005678"), ("family", "女儿", "00000001234")):
        sql("""INSERT INTO users(elder_id,role,name,phone,token,allow_main) VALUES (?,?,?,?,?,?)""",
            eid, role, name, tel, secrets.token_urlsafe(32), branch)
    times = ["09:12"] * (count - 6) + ["09:05", "09:12", "09:08", "09:20", "09:11", "09:06"]
    for n, t in enumerate(times):
        day = today - timedelta(days=count-n)
        sql("INSERT INTO checkins VALUES (?,?,?,'sample','','')", eid, day.isoformat(), t)
    for day in GIFTS:
        if day <= count:
            unlocked = (today - timedelta(days=count+1-day)).isoformat()
            sql("INSERT INTO rewards VALUES (?,?,?)", eid, day, unlocked)
    for key, value in zip(ADDRESS, ("王奶奶", "00000005678", "上海市 浦东新区 幸福路 12 号（演示）", "")):
        sql("INSERT INTO memories VALUES (?,?,?,?,?,'confirmed')", eid, key, value, "sample", since)


def remove_scene(eid):
    for row in sql("SELECT photo FROM checkins WHERE elder_id=? AND source='camera'", eid):
        if re.fullmatch("[a-f0-9]{32}\\.jpg", row["photo"]):
            g.obsolete.append(g.photos / row["photo"])
    for table in ("gift_orders", "rewards", "checkins", "notifications", "memories", "users", "settings"):
        sql(f"DELETE FROM {table} WHERE elder_id=?", eid)


def load():
    g.cfg = one("SELECT * FROM settings WHERE active=1")
    g.eid = g.cfg["elder_id"]
    g.date = shanghai_day().isoformat()
    g.stamp = f'{g.date} {g.cfg["clock"]}'
    g.users = {r["role"]: r for r in sql("SELECT * FROM users WHERE elder_id=?", g.eid)}


def revision(day, row):
    return day + "." + row["revision"]


# 同一浏览器可以并排展示两端。角色与场景共同决定 Cookie 名，避免互相覆盖。
def cookie_name(role, scene):
    return f"pingan_{scene}_{role}"


def authorized(role):
    def matches(scene, token):
        key = cookie_name(role, scene)
        value = g.cookies.get(key, request.cookies.get(key)) or ""
        return hmac.compare_digest(token.encode(), value.encode())

    user = g.users[role]
    if matches(g.cfg["scene"], user["token"]):
        return True
    # 只允许主线同一角色进入临时场景。绝不将主线令牌发给临时窗口。
    if g.eid == 2 and user["allow_main"]:
        primary = one("""SELECT token,bound FROM users JOIN settings USING(elder_id)
                         WHERE elder_id=1 AND role=?""", role)
        return bool(primary and (role == "family" or primary["bound"]) and matches("main", primary["token"]))
    return False


def active_code():
    return g.cfg["code"] if g.cfg["code_until"] > time.time() else ""


def remember(key, value, source, status="confirmed"):
    if not value:
        sql("DELETE FROM memories WHERE elder_id=? AND kind=?", g.eid, key)
        return
    sql("INSERT OR REPLACE INTO memories VALUES (?,?,?,?,?,?)",
        g.eid, key, value, source, g.stamp, status)


def memories():
    return {r["kind"]: r["content"] for r in
            sql("SELECT * FROM memories WHERE elder_id=? AND status='confirmed'", g.eid)}


# 近 14 天至少签到 7 次、同一小时占比达到 70% 才提出建议。允许缺签，老人确认后才改提醒。
def update_candidate():
    if not g.cfg["infer"]:
        return
    potential = one("SELECT * FROM memories WHERE elder_id=? AND kind='proposal'", g.eid)
    # 不覆盖家属主动提出的建议。老人拒绝后留出 7 天冷却期，避免每天反复询问。
    if potential and potential["source"] == "family":
        return
    if potential and potential["status"] == "declined":
        if date.fromisoformat(potential["updated"][:10]) + timedelta(days=7) > date.fromisoformat(g.date):
            return
    since = (date.fromisoformat(g.date) - timedelta(days=13)).isoformat()
    hours = Counter(r[0][:2] for r in sql(
        "SELECT time FROM checkins WHERE elder_id=? AND date BETWEEN ? AND ?", g.eid, since, g.date))
    n = sum(hours.values())
    suggestion = ""
    if n >= 7:
        hour, hits = hours.most_common(1)[0]
        if hits * 10 >= n * 7:
            suggestion = hour + ":00"
    if suggestion in (memories().get("habit"), g.cfg["remind"]):
        suggestion = ""
    # 轮询只在候选发生变化或失效时写库，保留原来的更新时间和拒绝冷却期。
    if potential and potential["status"] == "candidate" and potential["content"] == suggestion:
        return
    if suggestion or potential:
        remember("proposal", suggestion, "history", "candidate")


def current_candidate():
    # 即使今天没有签到，旧记录也会移出 14 天窗口。展示和确认时都按当天日期核对。
    update_candidate()
    return one("SELECT * FROM memories WHERE elder_id=? AND kind='proposal' AND status='candidate'", g.eid)


# 今天待签时从昨天倒数，保留昨天的连续进度。遇到缺签即停止，累计天数不受影响。
def streak():
    days = {r[0] for r in sql("SELECT date FROM checkins WHERE elder_id=? AND date<=?", g.eid, g.date)}
    current = date.fromisoformat(g.date)
    if g.date not in days:
        current -= timedelta(days=1)
    count = 0
    while current.isoformat() in days:
        current -= timedelta(days=1)
        count += 1
    return count, len(days)


# 每日签到提醒由数据库按家庭、日期和类型去重。同日可有多条独立的物流通知。
def notify(kind, text, day=None):
    sql("INSERT OR IGNORE INTO notifications(elder_id,date,type,text,time,day) VALUES (?,?,?,?,?,?)",
        g.eid, g.date, kind, text, g.stamp, day)


def check_reminders(role):
    if one("SELECT 1 FROM checkins WHERE elder_id=? AND date=?", g.eid, g.date):
        return
    if role == "elder" and g.cfg["clock"] >= g.cfg["remind"]:
        notify("remind", "今天还没有签到，记得向家人报平安")
    if role == "family" and g.cfg["clock"] >= g.cfg["cutoff"]:
        notify("miss", "今天还没有收到签到记录，可以联系确认一下")


def gift_list(demo=False):
    gifts = []
    for day, name in GIFTS.items():
        reward = one("SELECT unlocked FROM rewards WHERE elder_id=? AND day=?", g.eid, day)
        order = one("SELECT * FROM gift_orders WHERE elder_id=? AND day=?", g.eid, day)
        active = order and order["status"] != "cancelled"
        status = order["status"] if active else ("ready" if reward else "locked")
        gift = dict(day=day, name=name, status=status)
        if not demo:
            gift.update(unlocked=reward[0] if reward else "", order=None)
            if active:
                data = {key: order[key] for key in (*ADDRESS, "tracking", "sent_at")}
                data["events"] = json.loads(order["events"])
                gift["order"] = data
        gifts.append(gift)
    return gifts


def state(role):
    cfg = g.cfg
    logged = role != "demo" and authorized(role)
    bound = bool(cfg["bound"])
    result = dict(date=g.date, time=cfg["clock"], scene=cfg["scene"],
                  sceneId=cfg["scene_id"], revision=revision(g.date, cfg), trialDay=cfg["trial_day"])
    if role == "demo":
        count, total = streak()
        signed = bool(one("SELECT 1 FROM checkins WHERE elder_id=? AND date=?", g.eid, g.date))
        return dict(result, bound=bound, streak=count, total=total, today=signed, gifts=gift_list(True))
    if role == "elder":
        logged = logged and bound
    result.update(bound=bound and logged, logged=logged, name="", since="", streak=0, total=0,
                  today=None, checks=[], gifts=[], settings={}, prefs={}, alerts=[],
                  habit="", habit_source="", confirmed_habit="")
    if role == "family":
        result["code"] = active_code() if logged else ""
        result["code_expires_at"] = cfg["code_until"] if result["code"] else 0
    if not (logged and bound):
        return result
    check_reminders(role)
    count, total = streak()
    visible = role == "elder" or bool(cfg["share"])
    checks = []
    for row in sql("SELECT * FROM checkins WHERE elder_id=? AND date<=? ORDER BY date DESC", g.eid, g.date):
        day = row["date"]
        url = f'/api/{role}/photo/{cfg["scene"]}/{day}' if visible else None
        if url and g.eid != 1:
            url += f'?sceneId={cfg["scene_id"]}'
        checks.append(dict(date=day, time=row["time"], source=row["source"], photo=url,
                           location=row["location"] if visible else ""))
    saved = memories()
    options = {key: saved.get(key, "") for key in ADDRESS}
    options.update(remind=cfg["remind"], cutoff=cfg["cutoff"], infer=bool(cfg["infer"]),
                   share=bool(cfg["share"]), elder_phone=g.users["elder"]["phone"],
                   family_phone=g.users["family"]["phone"])
    proposal = current_candidate() if role == "elder" else None
    if proposal:
        result.update(habit=proposal["content"], habit_source=proposal["source"])
    alerts = []
    for a in sql("SELECT * FROM notifications WHERE elder_id=? ORDER BY id DESC", g.eid):
        if (a["type"] == "remind") != (role == "elder"):
            continue
        alert = {key: a[key] for key in ["id", "type", "text", "time", "contact", "day"]}
        alerts.append(dict(alert, read=bool(a["read"]), resolved=bool(a["resolved"])))
    return dict(result, checks=checks, today=checks[0] if checks and checks[0]["date"] == g.date else None,
                name=g.users["elder"]["name"], streak=count, total=total, since=cfg["since"],
                settings=options, gifts=gift_list(), alerts=alerts, confirmed_habit=saved.get("habit", ""),
                prefs={k[5:]: v for k, v in saved.items() if k.startswith("pref_")})


def save_settings(role, data):
    allowed = set(ADDRESS).union(
        ("share", "infer", "remind", "name", "confirmed_habit") if role == "elder"
        else ("cutoff", "suggest"))
    require(data and data.keys() <= allowed, "无权修改此设置", 403)
    for key in ADDRESS:
        if key in data:
            value = string(data, key, 240 if key == "address" else 50)
            remember(key, phone(value) if key == "phone" else value, role)
    for key in ("share", "infer", "remind", "cutoff"):
        if key not in data:
            continue
        if key in ("share", "infer"):
            require(type(data[key]) is bool, "请确认开关状态")
            value = data[key]
        else:
            value = clock(string(data, key))
        sql(f"UPDATE settings SET {key}=? WHERE elder_id=?", value, g.eid)
    if "name" in data:
        name = string(data, "name", 20)
        require(name, "称呼不能为空")
        sql("UPDATE users SET name=? WHERE elder_id=? AND role='elder'", name, g.eid)
        remember("name", name, role)
    if "confirmed_habit" in data:
        require(data["confirmed_habit"] == "", "请先确认习惯建议")
        remember("habit", "", role)
        remember("proposal", "cleared", "history", "declined")
    if "suggest" in data:
        remember("proposal", clock(string(data, "suggest")), "family", "candidate")
    if data.get("infer") is False:
        # 关闭推断时移除待确认的建议，保留拒绝记录，重新开启也要遵守冷却期。
        sql("""DELETE FROM memories WHERE elder_id=? AND kind='proposal'
               AND source='history' AND status='candidate'""", g.eid)
    load()
    if "remind" in data or "infer" in data:
        update_candidate()


def habit(data):
    row = current_candidate()
    # 家属可能刚在另一个窗口换了建议，老人只能确认或拒绝自己看到的那一条。
    if "expected" in data or "expected_source" in data:
        require(row and data.get("expected", row["content"]) == row["content"]
                and data.get("expected_source", row["source"]) == row["source"],
                "建议已更新，请重新确认", 409)
    require(row, "暂无需要确认的习惯建议", 409)
    require(type(data.get("accept")) is bool, "请选择是否接受")
    if data["accept"]:
        sql("UPDATE settings SET remind=? WHERE elder_id=?", row["content"], g.eid)
        remember("habit", row["content"], row["source"])
        remember("proposal", "", "elder")
    else:
        remember("proposal", row["content"], "history", "declined")


# 在写文件之前检查当天记录。重复提交直接返回已有结果，避免覆盖首张照片或重复发奖。
def checkin(data):
    if one("SELECT 1 FROM checkins WHERE elder_id=? AND date=?", g.eid, g.date):
        return
    source = string(data, "source")
    require(source in ("sample", "camera"), "请选择拍照或样例模式")
    location = string(data, "location", 120)
    filename = ""
    if source == "camera":
        raw = data.get("photo")
        prefix = "data:image/jpeg;base64,"
        require(isinstance(raw, str) and raw.startswith(prefix), "需要 JPEG 照片")
        try:
            image = base64.b64decode(raw[len(prefix):], validate=True)
        except (ValueError, binascii.Error):
            raise Invalid("照片数据不完整，请重新拍摄")
        require(image.startswith(b"\xff\xd8\xff") and image.endswith(b"\xff\xd9")
                and 100 < len(image) <= 5 * 1024 * 1024, "请重新拍摄小于 5 MB 的照片")
        filename = secrets.token_hex(16) + ".jpg"
        # 实拍保存在静态资源目录之外，数据库仅存随机文件名。样例共用随应用提供的图片。
        path = g.photos / filename
        with path.open("xb") as fh:
            g.created.append(path)
            fh.write(image)
    sql("INSERT INTO checkins VALUES (?,?,?,?,?,?)", g.eid, g.date, g.cfg["clock"],
        source, filename, location)
    # 迟签到只解除当天的提醒，历史缺签不会被改写。里程碑即使再次达到也保留首次解锁日期。
    sql("""UPDATE notifications SET resolved=1 WHERE elder_id=? AND date=?
           AND type IN ('miss','remind')""", g.eid, g.date)
    count, _ = streak()
    for day in GIFTS:
        if count >= day:
            sql("INSERT OR IGNORE INTO rewards VALUES (?,?,?)", g.eid, day, g.date)
    update_candidate()


def order_action(action, data):
    day = data.get("day")
    require(type(day) is int and day in GIFTS, "请选择有效礼物")
    require(one("SELECT 1 FROM rewards WHERE elder_id=? AND day=?", g.eid, day),
            "还未达到领取条件", 409)
    order = one("SELECT * FROM gift_orders WHERE elder_id=? AND day=?", g.eid, day)
    status = order["status"] if order else ""
    events = json.loads(order["events"]) if order else []
    if action == "claim":
        # 取消后重新申请时复用原记录，收货信息取本次核对的值。
        require(status in ("", "cancelled"), "此礼物已经申请过了", 409)
        recipient, tel, address = (string(data, "recipient", 50), phone(string(data, "phone", 50)),
                                   string(data, "address", 240))
        sql("""INSERT INTO gift_orders(elder_id,day,status,recipient,phone,address)
               VALUES (?,?,'waiting',?,?,?)
               ON CONFLICT(elder_id,day) DO UPDATE SET status='waiting',recipient=excluded.recipient,
               phone=excluded.phone,address=excluded.address""", g.eid, day, recipient, tel, address)
        notify("gift", GIFTS[day] + "待寄送，请核对收件信息", day)
        return
    if action == "rate":
        require(status == "done", "确认收货后才可以评价", 409)
        require(data.get("value") in ("很喜欢", "一般般", ""), "请选择评价")
        remember(f"pref_{day}", data["value"], "elder")
        return
    if action in ("cancel", "ship"):
        require(status == "waiting", "只有待寄送的礼物才能进行此操作", 409)
        sql("UPDATE notifications SET resolved=1 WHERE elder_id=? AND day=? AND type='gift'", g.eid, day)
        if action == "cancel":
            sql("UPDATE gift_orders SET status='cancelled' WHERE elder_id=? AND day=?", g.eid, day)
            return
        fields = {key: string(data, key, 240 if key == "address" else 50) for key in ADDRESS}
        require(all(fields.values()), "请填写收件人、电话、地址和快递公司")
        phone(fields["phone"])
        tracking, sent_at = string(data, "tracking"), string(data, "sent_at")
        require(re.fullmatch(r"[a-zA-Z0-9-]{3,40}", tracking), "单号应为 3 至 40 位字母、数字或短横线")
        try:
            sent = datetime.strptime(sent_at, "%Y-%m-%dT%H:%M")
        except ValueError:
            raise Invalid("请填写有效寄件时间")
        require(sent.isoformat(timespec="minutes") == sent_at, "请检查寄件时间")
        require(sent <= datetime.fromisoformat(g.stamp), "寄件时间不能晚于演示时钟")
        sql("""UPDATE gift_orders SET recipient=?,phone=?,address=?,carrier=?,tracking=?,sent_at=?
               WHERE elder_id=? AND day=?""", *fields.values(), tracking, sent_at, g.eid, day)
        if data.get("save") is True:
            for key, value in fields.items():
                remember(key, value, "family")
        next_status, stamp = "sent", sent_at.replace("T", " ")
    elif action == "progress":
        # 允许从已寄出直接演示送达，但禁止倒退，也不能跳过老人亲自确认收货。
        next_status, stamp = string(data, "status"), g.stamp
        require(status in PROGRESS and next_status in PROGRESS
                and PROGRESS.index(next_status) > PROGRESS.index(status), "物流状态只能向前更新", 409)
    elif action == "receive":
        if status == "done":
            return
        require(status == "arrived", "请等待礼物送达", 409)
        sql("UPDATE gift_orders SET received_at=? WHERE elder_id=? AND day=?", g.stamp, g.eid, day)
        next_status, stamp = "done", g.stamp
    else:
        raise Invalid("操作不存在", 404)
    events.append({"status": next_status, "time": stamp})
    sql("UPDATE gift_orders SET status=?,events=? WHERE elder_id=? AND day=?",
        next_status, json.dumps(events), g.eid, day)
    sql("UPDATE notifications SET resolved=1 WHERE elder_id=? AND day=? AND type='logistics'", g.eid, day)
    notify("logistics", GIFTS[day] + " · " + LABELS[next_status], day)


def alert(data):
    key = data.get("id")
    contact = string(data, "contact")
    require(contact in ("", "已联系", "未接通"), "请选择联系结果")
    if key is None and contact:
        notify("contact", "联系记录 · " + contact)
        key = one("SELECT last_insert_rowid()")[0]
    require(type(key) is int, "请选择提醒")
    notice = one("SELECT * FROM notifications WHERE id=? AND elder_id=? AND type!='remind'", key, g.eid)
    require(notice, "没有找到这条提醒", 404)
    require(not contact or notice["type"] in ("miss", "contact"), "请选择未签到提醒")
    label = "联系记录 · " + contact if contact and notice["type"] == "contact" else notice["text"]
    sql("UPDATE notifications SET read=1,contact=?,text=? WHERE id=?", contact or notice["contact"], label, key)


def demo_action(action, data):
    if action == "reset":
        require(data.get("confirm") is True, "请先确认初始化")
        remove_scene(2)
        remove_scene(1)
        seed()
        for scene in ("main", "late", "trial"):
            for role in ("elder", "family"):
                g.cookies[cookie_name(role, scene)] = None
    elif action in ("late", "trial"):
        require(g.eid == 1, "请先回到主线，再切换场景", 409)
        day = data.get("day") if action == "trial" else None
        require(action != "trial" or (type(day) is int and day in GIFTS), "请选择 7、14 或 30 天")
        remove_scene(2)
        seed(action, day)
        load()
        for role in ("elder", "family"):
            g.cookies[cookie_name(role, action)] = g.users[role]["token"]
    elif action == "main":
        if g.eid != 1:
            for role in ("elder", "family"):
                g.cookies[cookie_name(role, g.cfg["scene"])] = None
            remove_scene(2)
            sql("UPDATE settings SET active=1,scene_id=? WHERE elder_id=1", secrets.token_hex(16))
    elif action == "progress":
        order_action(action, data)
    else:
        raise Invalid("演示操作不存在", 404)


def act(role, action, data):
    if role == "demo":
        return demo_action(action, data)
    cookie = cookie_name(role, g.cfg["scene"])
    if role == "family" and action == "login":
        g.cookies[cookie] = g.users[role]["token"]
        return
    if role == "elder" and action == "bind":
        code = string(data, "code")
        require(re.fullmatch("[0-9]{6}", code) and hmac.compare_digest(code, active_code()),
                "绑定码无效或已过期，请核对家属端的六位数字")
        require(data.get("consent") is True, "请先确认关系和照片分享授权")
        # 先完成核对和授权再接替旧设备，令牌轮换不改变任何签到或订单。
        token = secrets.token_urlsafe(32)
        sql("UPDATE settings SET bound=1,code='',code_until=0,share=1 WHERE elder_id=?", g.eid)
        sql("UPDATE users SET token=?,allow_main=0 WHERE elder_id=? AND role='elder'", token, g.eid)
        g.cookies[cookie] = token
        return
    require(authorized(role), "请先登录或绑定", 403)
    if role == "family" and action == "logout":
        g.cookies[cookie] = None
        sql("UPDATE settings SET code='',code_until=0 WHERE elder_id=?", g.eid)
        sql("UPDATE users SET token=?,allow_main=0 WHERE elder_id=? AND role='family'",
            secrets.token_urlsafe(32), g.eid)
        return
    if role == "family" and action == "code":
        # 已绑定时也允许家属生成重连码，方便老人更换浏览器。新码取代旧码，10 分钟内可用。
        new_code = f"{secrets.randbelow(1000000):06d}"
        while new_code == g.cfg["code"]:
            new_code = f"{secrets.randbelow(1000000):06d}"
        sql("UPDATE settings SET code=?,code_until=? WHERE elder_id=?",
            new_code, int(time.time()) + 600, g.eid)
        return
    require(g.cfg["bound"], "请先完成家庭绑定", 403)
    if action == "settings":
        save_settings(role, data)
    elif role == "family" and action == "unbind":
        sql("UPDATE settings SET bound=0,share=0,code='',code_until=0 WHERE elder_id=?", g.eid)
        sql("UPDATE users SET token=?,allow_main=0 WHERE elder_id=? AND role='elder'",
            secrets.token_urlsafe(32), g.eid)
        g.cookies[cookie_name("elder", g.cfg["scene"])] = None
    elif role == "elder" and action == "checkin":
        checkin(data)
    elif role == "elder" and action == "habit":
        habit(data)
    elif role == "family" and action == "alert":
        alert(data)
    elif action in (("claim", "receive", "rate") if role == "elder" else ("cancel", "ship", "progress")):
        order_action(action, data)
    else:
        raise Invalid("当前身份不能执行此操作", 403)


def create_app(data_root=None):
    app = Flask(__name__)
    app.config.update(MAX_CONTENT_LENGTH=8 * 1024 * 1024, TRUSTED_HOSTS=["localhost", "127.0.0.1", "[::1]"])
    directory = Path(data_root or os.getenv("PINGAN_DATA") or ROOT / "instance").resolve()
    db_file = directory / "pingan.sqlite3"
    photos = directory / "photos"
    photos.mkdir(parents=True, exist_ok=True)
    with app.app_context(), closing(connect(db_file)) as db, db:
        g.db = db
        db.executescript(SCHEMA)
        db.execute("BEGIN IMMEDIATE")
        upgrade()
        if not one("SELECT 1 FROM settings"):
            seed()

    @app.before_request
    def local_only():
        require(request.remote_addr in ("127.0.0.1", "::1"), "仅支持本机课堂演示", 403)
        if request.method == "POST":
            origin = request.headers.get("Origin")
            require(not origin or urlsplit(origin).netloc == request.host, "请使用本机演示页面", 403)
            require(request.is_json, "需要 JSON 数据", 415)

    @app.after_request
    def private(response):
        response.headers["Cache-Control"] = "private, no-store"
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["X-Frame-Options"] = "SAMEORIGIN"
        response.headers["Cross-Origin-Resource-Policy"] = "same-origin"
        return response

    @app.errorhandler(Invalid)
    def invalid(error):
        return jsonify(error=error.message), error.status

    @app.errorhandler(HTTPException)
    def http_error(error):
        msg = {400: "请检查提交的内容", 404: "页面不存在", 413: "照片过大，请重新拍摄"}
        return jsonify(error=msg.get(error.code, "暂时无法处理，请重试")), error.code

    @app.get("/")
    @app.get("/family")
    @app.get("/elder")
    @app.get("/demo")
    def index():
        return app.send_static_file("index.html")

    # 轻量轮询只返回版本标识。发现变化后，浏览器才需要重新获取完整的数据。
    @app.get("/api/revision")
    def read_revision():
        with closing(connect(db_file)) as db:
            row = db.execute("SELECT revision FROM settings WHERE active=1").fetchone()
            return jsonify(revision=revision(shanghai_day().isoformat(), row))

    @app.get("/api/<role>/state", defaults={"action": None})
    @app.post("/api/<role>/<action>")
    def api(role, action):
        require(role in ("elder", "family", "demo"), "无效的身份", 404)
        g.cookies, g.created, g.obsolete, g.photos = {}, [], [], photos
        committed = False
        try:
            with closing(connect(db_file)) as db, db:
                g.db = db
                # 状态查询也可能首次生成提醒。先取得写锁，让并发请求按顺序检查和更新数据。
                db.execute("BEGIN IMMEDIATE")
                load()
                if action is not None:
                    # 场景名可能重复，例如连续两次体验第 14 天。编号还能区分不同批次的体验。
                    require(request.headers.get("X-Pingan-Scene", g.cfg["scene"]) == g.cfg["scene"] and
                            request.headers.get("X-Pingan-Scene-Id", g.cfg["scene_id"]) == g.cfg["scene_id"],
                            "演示场景已切换，请刷新后再试", 409)
                    data = request.get_json()
                    require(isinstance(data, dict), "请检查提交的内容")
                    act(role, action, data)
                    sql("UPDATE settings SET revision=? WHERE active=1", secrets.token_hex(16))
                    load()
                result = jsonify(state(role))
            committed = True
        finally:
            # SQLite 的回滚只覆盖表数据。提交成功才删除废弃照片，失败时只清理本次新文件。
            for path in g.obsolete if committed else g.created:
                try:
                    path.unlink(missing_ok=True)
                except OSError:
                    app.logger.warning("本机图片暂时被占用，未能清理。")
        for key, value in g.cookies.items():
            if value is None:
                result.delete_cookie(key)
            else:
                result.set_cookie(key, value, httponly=True, samesite="Strict")
        return result

    # 照片入口。每次读取都重查角色、绑定和授权，所以撤销分享后旧链接也会失效。
    @app.get("/api/elder/sample", defaults={"role": "elder", "scene": None, "day": None})
    @app.get("/api/<role>/photo/<scene>/<day>")
    def photo(role, scene, day):
        with closing(connect(db_file)) as db, db:
            g.db, g.cookies = db, {}
            db.execute("BEGIN")
            load()
            require(role in ("elder", "family") and authorized(role) and g.cfg["bound"]
                    and (role == "elder" or g.cfg["share"]), "照片未授权", 403)
            path = ROOT / "sample.jpg"
            if day is not None:
                row = one("SELECT * FROM checkins WHERE elder_id=? AND date=?", g.eid, day)
                require(scene == g.cfg["scene"] and row and
                        (g.eid == 1 or request.args.get("sceneId") == g.cfg["scene_id"]),
                        "未找到这张照片", 404)
                if row["source"] == "camera":
                    require(re.fullmatch(r"[a-f0-9]{32}\.jpg", row["photo"]), "照片不可用", 404)
                    path = photos / row["photo"]
            require(path.is_file(), "未找到这张照片", 404)
            return send_file(path, mimetype="image/jpeg", conditional=False, etag=False)

    return app


if __name__ == "__main__":
    create_app().run(host="127.0.0.1", port=int(os.getenv("PORT", "5731")), debug=False)
