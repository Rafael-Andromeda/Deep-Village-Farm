import pathlib
import sqlite3
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[2]
MIGRATION = ROOT / 'server' / 'src' / 'persistence' / 'migrations' / '001_init.sql'


class InitialMigrationTests(unittest.TestCase):
    def setUp(self):
        self.db = sqlite3.connect(':memory:')
        self.db.executescript(MIGRATION.read_text(encoding='utf-8'))

    def tearDown(self):
        self.db.close()

    def test_creates_all_required_tables(self):
        tables = {row[0] for row in self.db.execute("SELECT name FROM sqlite_master WHERE type='table'")}
        self.assertTrue({'users', 'player_progress', 'inventory_items', 'farm_plots', 'quest_progress', 'unlocked_seeds', 'npc_relationship', 'sessions'} <= tables)

    def test_user_role_and_foreign_key_constraints(self):
        self.db.execute("INSERT INTO users(username,password_hash,created_at) VALUES('farmer','hash',1)")
        with self.assertRaises(sqlite3.IntegrityError):
            self.db.execute("INSERT INTO users(username,password_hash,role,created_at) VALUES('bad','hash','superadmin',1)")
        with self.assertRaises(sqlite3.IntegrityError):
            self.db.execute("INSERT INTO inventory_items(user_id,item_id,quantity) VALUES(999,'turnip',1)")

    def test_persisted_exp_threshold_and_unique_inventory(self):
        self.db.execute("INSERT INTO users(username,password_hash,created_at) VALUES('farmer','hash',1)")
        self.db.execute("INSERT INTO player_progress(user_id,last_saved_real_at,updated_at) VALUES(1,1,1)")
        self.assertEqual(self.db.execute('SELECT exp_to_next_level FROM player_progress WHERE user_id=1').fetchone()[0], 100)
        self.db.execute("INSERT INTO inventory_items(user_id,item_id,quantity) VALUES(1,'turnip',2)")
        with self.assertRaises(sqlite3.IntegrityError):
            self.db.execute("INSERT INTO inventory_items(user_id,item_id,quantity) VALUES(1,'turnip',3)")


if __name__ == '__main__':
    unittest.main()
