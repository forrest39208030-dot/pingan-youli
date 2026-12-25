"""Run from the project root with python -m unittest discover -s tests."""
import base64
from contextlib import closing
from datetime import date, timedelta
from pathlib import Path
import sqlite3
import tempfile
import unittest
from unittest.mock import patch

from app import ROOT, create_app


class FamilyFlow(unittest.TestCase):
    def setUp(self):
        # 每个用例单独建库并固定上海日期，避免污染实际演示，也方便模拟跨日签到。
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.data = Path(self.tmp.name)
        self.start = date(2026, 12, 13)
        self.day = self.start
        mock = patch("app.shanghai_day", side_effect=lambda: self.day)
        mock.start()
        self.addCleanup(mock.stop)
        self.app = create_app(self.data)
        self.app.config["TESTING"] = True
        # 三个客户端各自保留 Cookie，模拟老人、家属和控制台在不同浏览器操作。
        self.clients = {role: self.app.test_client() for role in ("elder", "family", "demo")}

    def call(self, endpoint, expected_status=200, **payload):
        role, action = endpoint.split("/")
        client = self.clients[role]
        path = "/api/" + endpoint
        response = client.get(path) if action == "state" else client.post(path, json=payload)
        self.assertEqual(response.status_code, expected_status, (endpoint, response.get_data(as_text=True)))
        if expected_status != 200:
            self.assertIn("error", response.json)
        return response.json

    def bind(self):
        self.call("family/login")
        code = self.call("family/code")["code"]
        return self.call("elder/bind", code=code, consent=True)

    def sample(self):
        return self.call("elder/checkin", source="sample", photo="", location="")

    def camera(self):
        # 用本地 JPEG 走实拍上传分支，只验证接口和文件存取，不调用设备摄像头。
        encoded = base64.b64encode((ROOT / "sample.jpg").read_bytes()).decode("ascii")
        return self.call("elder/checkin", source="camera",
                         photo="data:image/jpeg;base64," + encoded, location="30.1, 110.2")

    def assert_restored(self, main):
        # 返回主线后，版本和场景编号必须更新，其余业务数据应与切换前完全一致。
        restored = self.call("family/state")
        self.assertNotEqual(restored["sceneId"], main["sceneId"])
        self.assertNotEqual(restored["revision"], main["revision"])
        self.assertEqual(restored, dict(main, sceneId=restored["sceneId"], revision=restored["revision"]))

    def test_revision_and_stale_requests(self):
        client = self.clients["demo"]
        revision = self.call("demo/state")["revision"]
        self.assertEqual(client.get("/api/revision").json, {"revision": revision})
        self.call("demo/reset", 400)
        self.assertEqual(client.get("/api/revision").json["revision"], revision)
        changed = self.call("family/login")["revision"]
        self.assertNotEqual(changed, revision)
        self.assertEqual(client.get("/api/revision").json["revision"], changed)
        self.day += timedelta(days=1)
        self.assertNotEqual(client.get("/api/revision").json["revision"], changed)
        main = self.call("demo/state")
        self.call("demo/trial", day=7)
        self.call("demo/main")
        stale = client.post("/api/demo/reset", json={"confirm": True},
                            headers={"X-Pingan-Scene": "main", "X-Pingan-Scene-Id": main["sceneId"]})
        self.assertEqual(stale.status_code, 409)
        self.assertTrue(self.call("family/state")["logged"])

    def test_reconnect_expires_replaces_and_keeps_history(self):
        self.bind()
        self.call("elder/settings", name="奶奶")
        original = self.camera()["today"]["photo"]
        new = self.app.test_client()
        old = self.clients["elder"]
        self.clients["elder"] = new
        with patch("app.time.time", return_value=1000):
            message = self.call("family/code")
        self.assertEqual(message["code_expires_at"], 1600)
        self.assertEqual(self.call("family/state")["code"], "")
        self.call("elder/bind", 400, code=message["code"], consent=True)
        old_code = self.call("family/code")["code"]
        new_code = self.call("family/code")["code"]
        self.assertNotEqual(old_code, new_code)
        self.call("elder/bind", 400, code=old_code, consent=True)
        self.call("elder/bind", 400, code=new_code, consent=False)
        self.assertTrue(old.get("/api/elder/state").json["logged"])
        reconnect = self.call("elder/bind", code=new_code, consent=True)
        self.assertEqual(reconnect["name"], "奶奶")
        self.assertEqual(reconnect["today"]["source"], "camera")
        self.assertEqual(reconnect["streak"], 7)
        self.assertEqual(self.call("family/state")["code"], "")
        self.call("elder/bind", 400, code=new_code, consent=True)
        self.assertEqual(old.get(original).status_code, 403)
        self.assertEqual(old.post("/api/elder/claim", json={"day": 7}).status_code, 403)
        with new.get(original) as response:
            self.assertEqual(response.status_code, 200)

    def test_trials_prior_unlocks_and_clean_return(self):
        self.bind()
        self.camera()
        self.call("elder/claim", day=7)
        self.call("elder/settings", name="李奶奶")
        main = self.call("family/state")
        original_files = set((self.data / "photos").iterdir())
        self.assertEqual(len(original_files), 1)
        self.call("demo/trial", 400, day=10)
        for day in (7, 14, 30):
            trial = self.call("demo/trial", day=day)
            self.assertTrue(trial["bound"])
            self.assertFalse(trial["today"])
            self.assertEqual(trial["trialDay"], day)
            self.assertEqual(trial["streak"], day-1)
            self.assertEqual(trial["total"], day-1)
            elder = self.call("elder/state")
            self.assertTrue(elder["logged"])
            self.assertEqual(elder["name"], "王奶奶")
            self.assertEqual(elder["settings"]["remind"], "08:30")
            for gift in elder["gifts"]:
                self.assertEqual(gift["status"], "ready" if gift["day"] < day else "locked")
            self.call("demo/trial", 409, day=day)
            signed = self.camera()
            self.assertEqual(signed["streak"], day)
            self.assertEqual(self.sample()["total"], day)
            self.assertEqual(signed["habit"], "09:00")
            self.call("elder/claim", day=day)
            family = self.call("family/state")
            self.assertEqual([g["day"] for g in family["gifts"] if g["status"] == "waiting"], [day])
            self.assertEqual(len(list((self.data / "photos").iterdir())), 2)
            self.call("demo/main")
            self.assert_restored(main)
            self.assertEqual(set((self.data / "photos").iterdir()), original_files)
            with closing(sqlite3.connect(self.data / "pingan.sqlite3")) as db:
                for table in ("settings", "users", "checkins", "rewards", "gift_orders",
                              "notifications", "memories"):
                    self.assertEqual(db.execute(f"SELECT COUNT(*) FROM {table} WHERE elder_id=2").fetchone()[0], 0)

    def test_temporary_identity_is_one_way_and_role_scoped(self):
        self.bind()
        main_own = self.camera()["today"]["photo"]
        main_shared = self.call("family/state")["today"]["photo"]
        demo, elder, family = (self.clients[role] for role in ("demo", "elder", "family"))
        self.call("demo/trial", day=14)
        self.assertFalse(family.get("/api/elder/state").json["logged"])
        self.assertFalse(elder.get("/api/family/state").json["logged"])
        temp_own = self.camera()["today"]["photo"]
        temp_shared = self.call("family/state")["today"]["photo"]
        self.assertEqual(family.get(temp_own).status_code, 403)
        self.assertEqual(elder.get(temp_shared).status_code, 403)
        self.assertEqual(self.app.test_client().get(temp_shared).status_code, 403)
        for url in (temp_own, temp_shared):
            with demo.get(url) as response:
                self.assertEqual(response.status_code, 200)
        self.call("elder/settings", share=False)
        self.assertEqual(family.get(temp_shared).status_code, 403)
        self.assertEqual(demo.get(temp_shared).status_code, 403)
        self.assertIsNone(self.call("family/state")["today"]["photo"])
        self.assertEqual(self.call("family/state")["today"]["location"], "")
        self.call("demo/main")
        for url in (main_own, main_shared):
            self.assertEqual(demo.get(url).status_code, 403)
        self.assertTrue(self.call("elder/state")["logged"])
        self.assertTrue(self.call("family/state")["logged"])
        self.call("demo/trial", day=30)
        self.camera()
        self.assertEqual(family.get(temp_shared).status_code, 404)
        self.call("demo/reset", confirm=True)
        self.assertFalse(self.call("family/state")["logged"])
        self.assertEqual(list((self.data / "photos").iterdir()), [])
        self.assertEqual(self.call("demo/state")["scene"], "main")

    def test_unbound_trial_direct_from_console(self):
        demo = self.clients["demo"]
        self.call("demo/trial", day=30)
        self.assertTrue(demo.get("/api/family/state").json["logged"])
        self.assertTrue(demo.get("/api/elder/state").json["logged"])
        self.assertFalse(self.call("elder/state")["logged"])
        self.assertFalse(self.call("family/state")["logged"])
        self.call("demo/main")
        self.assertFalse(demo.get("/api/elder/state").json["logged"])
        self.assertFalse(demo.get("/api/family/state").json["logged"])
        self.assertFalse(self.call("demo/state")["bound"])

    def test_binding_and_permission(self):
        self.assertEqual(self.call("family/state")["checks"], [])
        self.call("family/code", 403)
        self.call("family/login")
        code = self.call("family/code")["code"]
        self.call("elder/bind", 400, code="invalid", consent=True)
        self.call("elder/bind", 400, code=code, consent=False)
        self.assertFalse(self.call("family/state")["bound"])
        self.assertEqual(self.call("elder/bind", code=code, consent=True)["streak"], 6)
        self.call("family/settings", 403, share=True)
        self.call("elder/settings", 403, cutoff="13:11")
        self.call("elder/settings", 400, remind="29:99")
        self.call("elder/settings", 400, name=" ")
        state = self.call("family/state")
        family_url = state["checks"][0]["photo"]
        with self.clients["family"].get(family_url) as response:
            self.assertEqual(response.data, (ROOT / "sample.jpg").read_bytes())
            self.assertIn("no-store", response.headers["Cache-Control"])
        self.assertEqual(self.app.test_client().get(family_url).status_code, 403)
        self.call("elder/settings", share=False)
        self.assertEqual(self.clients["family"].get(family_url).status_code, 403)
        self.assertIsNone(self.call("family/state")["checks"][0]["photo"])
        self.assertTrue(self.sample()["today"]["photo"])
        self.assertIsNone(self.call("family/state")["today"]["photo"])
        self.call("elder/settings", share=True)
        self.call("family/unbind")
        self.assertEqual(self.clients["family"].get(family_url).status_code, 403)
        self.assertEqual(self.call("family/state")["settings"], {})
        self.assertEqual(self.clients["elder"].get("/api/elder/sample").status_code, 403)
        self.call("elder/bind", 400, code=code, consent=True)
        self.bind()
        self.assertFalse(self.call("family/logout")["logged"])
        self.assertEqual(self.clients["family"].get(family_url).status_code, 403)

    def test_single_browser_and_camera(self):
        self.clients["family"] = self.clients["elder"]
        self.bind()
        self.call("elder/checkin", 400, source="camera", photo="not a photo")
        self.assertIsNone(self.call("elder/state")["today"])
        sample = (ROOT / "sample.jpg").read_bytes()
        encoded = "data:image/jpeg;base64," + base64.b64encode(sample).decode("ascii")
        self.call("elder/checkin", source="camera", photo=encoded, location="30.1, 110.2")
        record = self.call("family/state")["today"]
        self.assertEqual(record["source"], "camera")
        self.assertEqual(record["location"], "30.1, 110.2")
        with self.clients["family"].get(record["photo"]) as response:
            self.assertEqual(response.data, sample)
        self.assertEqual(self.sample()["today"]["source"], "camera")
        self.call("demo/reset", 400)
        self.assertTrue(self.call("demo/state")["today"])
        self.call("demo/reset", confirm=True)
        self.assertEqual(list((self.data / "photos").iterdir()), [])
        self.assertFalse(self.call("family/state")["logged"])

    def test_reward_boundaries_and_streak(self):
        self.bind()
        for count in range(7, 31):
            self.day = self.start + timedelta(days=count-7)
            self.assertEqual(self.sample()["streak"], count)
            repeat = self.sample()
            self.assertEqual(repeat["total"], count)
            for gift in repeat["gifts"]:
                self.assertEqual(gift["status"], "ready" if count >= gift["day"] else "locked")
        first_unlock = repeat["gifts"][0]["unlocked"]
        self.day += timedelta(days=2)
        self.assertEqual(self.call("elder/state")["streak"], 0)
        for i in range(7):
            result = self.sample()
            self.assertEqual(result["streak"], i+1)
            self.day += timedelta(days=1)
        self.assertEqual(result["total"], 37)
        self.assertEqual(result["gifts"][0]["unlocked"], first_unlock)
        self.assertTrue(all(gift["status"] == "ready" for gift in result["gifts"]))

    def test_habit_independent_of_streak(self):
        # 故意漏签一天，验证“近 14 天签了 7 次”可以触发习惯建议，却不能解锁连续 7 天奖励。
        self.bind()
        self.call("elder/settings", remind="08:30")
        self.day += timedelta(days=1)
        elder = self.sample()
        self.assertEqual(elder["streak"], 1)
        self.assertEqual(elder["gifts"][0]["status"], "locked")
        self.assertEqual(elder["habit"], "09:00")
        self.assertEqual(elder["settings"]["remind"], "08:30")
        self.assertEqual(self.call("elder/habit", accept=False)["settings"]["remind"], "08:30")
        self.day += timedelta(days=1)
        self.assertEqual(self.sample()["habit"], "")
        self.call("family/settings", suggest="10:20")
        self.assertEqual(self.call("elder/state")["habit_source"], "family")
        self.assertEqual(self.call("elder/habit", accept=True)["settings"]["remind"], "10:20")
        self.call("elder/settings", infer=False, confirmed_habit="")
        self.assertEqual(self.call("family/state")["confirmed_habit"], "")

    def test_decline_cooldown_survives_toggling_inference(self):
        self.bind()
        self.call("elder/settings", remind="08:30")
        self.assertEqual(self.sample()["habit"], "09:00")
        self.call("elder/habit", accept=False)
        self.call("elder/settings", infer=False)
        self.assertEqual(self.call("elder/settings", infer=True)["habit"], "")
        self.day += timedelta(days=6)
        self.assertEqual(self.call("elder/state")["habit"], "")
        self.day += timedelta(days=1)
        self.assertEqual(self.call("elder/state")["habit"], "09:00")
        self.assertEqual(self.call("elder/state")["settings"]["remind"], "08:30")

    def test_habit_window_moves_even_without_a_new_checkin(self):
        self.bind()
        self.call("elder/settings", remind="08:30")
        self.assertEqual(self.sample()["habit"], "09:00")
        self.day += timedelta(days=7)
        self.assertEqual(self.call("elder/state")["habit"], "09:00")
        # 再过一天，最早的签到已移出统计窗口。旧页面直接提交也必须被拒绝。
        self.day += timedelta(days=1)
        self.call("elder/habit", 409, accept=True)
        state = self.call("elder/state")
        self.assertEqual(state["habit"], "")
        self.assertEqual(state["settings"]["remind"], "08:30")

    def test_habit_rejects_stale_time_and_source(self):
        self.bind()
        self.call("elder/settings", remind="08:30")
        self.assertEqual(self.sample()["habit"], "09:00")
        self.call("family/settings", suggest="09:00")
        self.call("elder/habit", 409, accept=True, expected="09:00", expected_source="history")
        self.call("family/settings", suggest="10:15")
        self.call("elder/habit", 409, accept=False, expected="09:00", expected_source="family")
        current = self.call("elder/state")
        self.assertEqual(current["habit"], "10:15")
        self.assertEqual(current["settings"]["remind"], "08:30")
        applied = self.call("elder/habit", accept=True, expected="10:15", expected_source="family")
        self.assertEqual(applied["settings"]["remind"], "10:15")

    def test_gift_lifecycle_and_persistence(self):
        self.bind()
        self.call("elder/settings", remind="08:30")
        self.assertEqual(self.sample()["habit"], "09:00")
        self.call("elder/habit", accept=True)
        self.call("elder/claim", 409, day=14)
        self.call("elder/claim", day=7)
        self.call("elder/claim", 409, day=7)
        self.assertEqual(self.call("family/cancel", day=7)["gifts"][0]["status"], "ready")
        self.call("elder/claim", day=7)
        self.assertEqual(self.call("family/state")["gifts"][0]["status"], "waiting")
        self.call("elder/receive", 409, day=7)
        self.call("elder/rate", 409, day=7, value="很喜欢")
        ship = dict(day=7, recipient="王奶奶", address="演示街道", phone="00000000000",
                    carrier="演示快递", tracking="DEMO123", save=True)
        self.call("family/ship", 400, sent_at="2026-12-13T09:13", **ship)
        self.call("family/ship", sent_at="2026-12-13T09:12", **ship)
        self.call("family/cancel", 409, day=7)
        self.call("family/progress", day=7, status="transit")
        self.call("family/progress", 409, day=7, status="sent")
        self.call("demo/progress", day=7, status="arrived")
        self.call("elder/receive", day=7)
        self.call("elder/receive", day=7)
        self.call("elder/rate", day=7, value="很喜欢")
        restarted = create_app(self.data).test_client()
        family = restarted.post("/api/family/login", json={}).json
        self.assertEqual(family["prefs"], {"7": "很喜欢"})
        self.assertEqual(family["confirmed_habit"], "09:00")
        self.assertEqual(family["settings"]["address"], "演示街道")
        self.assertEqual(family["gifts"][0]["status"], "done")
        self.assertEqual(len(family["gifts"][0]["order"]["events"]), 4)
        self.call("elder/rate", day=7, value="")
        self.assertEqual(self.call("family/state")["prefs"], {})
        with sqlite3.connect(self.data / "pingan.sqlite3") as db:
            self.assertEqual(db.execute("SELECT count(*) FROM gift_orders").fetchone()[0], 1)
        db.close()

    def test_late_isolation_and_contact(self):
        self.bind()
        self.sample()
        self.call("elder/claim", day=7)
        main = self.call("family/state")
        self.call("demo/late")
        self.assertEqual(self.clients["family"].get(main["today"]["photo"]).status_code, 404)
        stale = self.clients["elder"].post("/api/elder/checkin", json={"source": "sample"},
                                           headers={"X-Pingan-Scene": "main"})
        self.assertEqual(stale.status_code, 409)
        late = self.call("family/state")
        self.assertEqual(late["time"], "18:01")
        self.assertEqual(self.call("family/state")["alerts"], late["alerts"])
        self.assertEqual(len(late["alerts"]), 1)
        alert = late["alerts"][0]
        self.call("family/alert", id=alert["id"], contact="已联系")
        self.assertIsNone(self.call("family/state")["today"])
        self.sample()
        self.assertTrue(self.call("family/state")["alerts"][0]["resolved"])
        self.call("family/unbind")
        self.call("demo/main")
        self.assert_restored(main)


if __name__ == "__main__":
    unittest.main()
