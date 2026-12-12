import sqlite3
from sqlalchemy import create_engine, inspect
from app.database import run_migrations


def test_fresh_database(tmp_path):
    url = f"sqlite:///{(tmp_path / 'fresh.db').as_posix()}"
    run_migrations(url)
    tables = set(inspect(create_engine(url)).get_table_names())
    assert {"user", "project", "task", "project_member", "task_assignee", "app_setting", "audit_log"} <= tables


def test_upgrade_legacy_database(tmp_path):
    db = tmp_path / "legacy.db"
    con = sqlite3.connect(db)
    con.executescript("""
    CREATE TABLE user (id INTEGER PRIMARY KEY, email VARCHAR NOT NULL, username VARCHAR NOT NULL,
      hashed_password VARCHAR NOT NULL, avatar_color VARCHAR NOT NULL, avatar_emoji VARCHAR NOT NULL,
      created_at DATETIME NOT NULL);
    CREATE TABLE project (id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, name VARCHAR NOT NULL,
      color VARCHAR NOT NULL, icon VARCHAR NOT NULL, description VARCHAR, created_at DATETIME NOT NULL,
      updated_at DATETIME NOT NULL);
    CREATE TABLE task (id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, project_id INTEGER, title VARCHAR NOT NULL,
      description VARCHAR, priority VARCHAR NOT NULL, status VARCHAR NOT NULL, is_completed BOOLEAN NOT NULL,
      due_date VARCHAR, due_time VARCHAR, reminder_at VARCHAR, tags VARCHAR, subtasks_json VARCHAR,
      comments_json VARCHAR, assignee_id INTEGER, assignee_name VARCHAR, order_index INTEGER NOT NULL,
      created_at DATETIME NOT NULL, updated_at DATETIME NOT NULL, completed_at DATETIME);
    INSERT INTO user VALUES (1,'a@x.com','a','h','#fff','🦊','2025-01-01');
    INSERT INTO user VALUES (2,'b@x.com','b','h','#fff','🐼','2025-01-02');
    INSERT INTO project VALUES (1,1,'Inbox','#fff','inbox',NULL,'2025-01-01','2025-01-01');
    INSERT INTO task VALUES (1,1,1,'t','',  'medium','todo',0,NULL,NULL,NULL,'','[]','[]',2,'b',0,'2025-01-01','2025-01-01',NULL);
    """)
    con.commit()
    con.close()
    run_migrations(f"sqlite:///{db.as_posix()}")
    con = sqlite3.connect(db)
    assert con.execute("SELECT role FROM user WHERE id=1").fetchone()[0] == "admin"
    assert con.execute("SELECT role FROM user WHERE id=2").fetchone()[0] == "member"
    assert con.execute("SELECT visibility FROM project WHERE id=1").fetchone()[0] == "private"
    assert con.execute("SELECT task_id, user_id FROM task_assignee").fetchall() == [(1, 2)]
    assert con.execute("SELECT title FROM task").fetchone()[0] == "t"
