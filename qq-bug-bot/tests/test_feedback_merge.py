import sqlite3
import gc
import sys
import unittest
from pathlib import Path
from unittest.mock import patch
import os
import uuid

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import storage


class FeedbackMergeTests(unittest.TestCase):
    def test_merge_and_status(self):
        path = Path(os.environ["GRANDUMI_TEST_TEMP_ROOT"]) / ("feedback-" + uuid.uuid4().hex + ".db")
        self.addCleanup(path.unlink, missing_ok=True)
        self.addCleanup(gc.collect)
        with patch.object(storage,"DB_PATH",str(path)):
            storage.init_db()
            a,b,c,d = [storage.add_feedback("0","测试","0",str(i)) for i in range(4)]
            storage.set_dup(c,b)
            storage.set_dup(b,a)
            storage.set_status(a,"fixed")
            storage.set_dup(d,a)
            def rows():
                with sqlite3.connect(path) as db:
                    return db.execute("SELECT dup_of,status FROM feedback ORDER BY id").fetchall()
            self.assertEqual(rows(), [(None,"fixed")]+[(a,"fixed")]*3)
            with self.assertRaises(ValueError):
                storage.set_dup(a,c)
            storage.set_dup(c,0)
            storage.set_status(a,"open")
            self.assertEqual(rows()[2],(None,"fixed"))
            self.assertEqual(rows()[3],(a,"open"))
