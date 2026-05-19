import sqlite3
import os
import json
from flask import Flask, jsonify, request, send_from_directory

app = Flask(__name__, static_folder="static", static_url_path="/static")
DB_PATH = os.environ.get("DB_PATH", "data/prompts.db")


def get_db():
    os.makedirs(os.path.dirname(DB_PATH), exist_ok=True)
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL")
    conn.execute("PRAGMA foreign_keys=ON")
    return conn


def row_to_dict(row):
    d = dict(row)
    d["variables"] = json.loads(d["variables"])
    return d


def init_db():
    conn = get_db()
    conn.executescript("""
        CREATE TABLE IF NOT EXISTS categories (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL UNIQUE,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS prompts (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            title TEXT NOT NULL,
            template TEXT NOT NULL,
            variables TEXT NOT NULL DEFAULT '[]',
            category_id INTEGER,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE SET NULL
        );

        CREATE INDEX IF NOT EXISTS idx_prompts_category ON prompts(category_id);
        CREATE INDEX IF NOT EXISTS idx_prompts_title ON prompts(title);
    """)

    defaults = ["General", "Writing", "Coding", "Analysis", "Creative"]
    for name in defaults:
        conn.execute("INSERT OR IGNORE INTO categories (name) VALUES (?)", (name,))

    # Seed sample prompts
    sample = conn.execute("SELECT COUNT(*) FROM prompts").fetchone()[0]
    if sample == 0:
        seeds = [
            ("Code Review",
             "Review the following {{language}} code for bugs, performance, and best practices:\n\n{{code}}",
             ["language", "code"], 3),
            ("Email Writer",
             "Write a professional email to {{recipient}} about {{topic}}. Tone: {{tone}}.",
             ["recipient", "topic", "tone"], 2),
            ("Summarize",
             "Summarize the following text in {{style}} style:\n\n{{text}}",
             ["style", "text"], 4),
        ]
        for title, template, vars_, cat_id in seeds:
            conn.execute(
                "INSERT INTO prompts (title, template, variables, category_id) VALUES (?, ?, ?, ?)",
                (title, template, json.dumps(vars_), cat_id),
            )

    conn.commit()
    conn.close()


init_db()


# ── Categories ──────────────────────────────────────

@app.route("/api/categories", methods=["GET"])
def list_categories():
    conn = get_db()
    categories = conn.execute("SELECT * FROM categories ORDER BY name").fetchall()
    conn.close()
    return jsonify([dict(c) for c in categories])


@app.route("/api/categories", methods=["POST"])
def create_category():
    data = request.get_json()
    name = data.get("name", "").strip()
    if not name:
        return jsonify({"error": "Name is required"}), 400
    conn = get_db()
    try:
        cur = conn.execute("INSERT INTO categories (name) VALUES (?)", (name,))
        conn.commit()
        cat = conn.execute("SELECT * FROM categories WHERE id = ?", (cur.lastrowid,)).fetchone()
        return jsonify(dict(cat)), 201
    except sqlite3.IntegrityError:
        return jsonify({"error": "Category already exists"}), 409
    finally:
        conn.close()


@app.route("/api/categories/<int:cat_id>", methods=["DELETE"])
def delete_category(cat_id):
    conn = get_db()
    conn.execute("UPDATE prompts SET category_id = NULL WHERE category_id = ?", (cat_id,))
    conn.execute("DELETE FROM categories WHERE id = ?", (cat_id,))
    conn.commit()
    conn.close()
    return "", 204


# ── Prompts ────────────────────────────────────────

@app.route("/api/prompts", methods=["GET"])
def list_prompts():
    search = request.args.get("q", "").strip()
    category_id = request.args.get("category_id", type=int)
    conn = get_db()
    query = """
        SELECT p.*, c.name AS category_name
        FROM prompts p
        LEFT JOIN categories c ON p.category_id = c.id
        WHERE 1=1
    """
    params = []
    if search:
        query += " AND (p.title LIKE ? OR p.template LIKE ?)"
        params.extend([f"%{search}%", f"%{search}%"])
    if category_id:
        query += " AND p.category_id = ?"
        params.append(category_id)
    query += " ORDER BY p.updated_at DESC"
    prompts = conn.execute(query, params).fetchall()
    conn.close()
    return jsonify([row_to_dict(p) for p in prompts])


@app.route("/api/prompts/<int:prompt_id>", methods=["GET"])
def get_prompt(prompt_id):
    conn = get_db()
    prompt = conn.execute("SELECT * FROM prompts WHERE id = ?", (prompt_id,)).fetchone()
    conn.close()
    if not prompt:
        return jsonify({"error": "Not found"}), 404
    return jsonify(row_to_dict(prompt))


@app.route("/api/prompts", methods=["POST"])
def create_prompt():
    data = request.get_json()
    title = data.get("title", "").strip()
    template = data.get("template", "").strip()
    variables = data.get("variables", [])
    category_id = data.get("category_id")
    if not title or not template:
        return jsonify({"error": "Title and template are required"}), 400
    conn = get_db()
    cur = conn.execute(
        "INSERT INTO prompts (title, template, variables, category_id) VALUES (?, ?, ?, ?)",
        (title, template, json.dumps(variables), category_id),
    )
    conn.commit()
    prompt = conn.execute("SELECT * FROM prompts WHERE id = ?", (cur.lastrowid,)).fetchone()
    conn.close()
    return jsonify(row_to_dict(prompt)), 201


@app.route("/api/prompts/<int:prompt_id>", methods=["PUT"])
def update_prompt(prompt_id):
    data = request.get_json()
    conn = get_db()
    conn.execute(
        """UPDATE prompts
           SET title=?, template=?, variables=?, category_id=?,
               updated_at=CURRENT_TIMESTAMP
           WHERE id=?""",
        (
            data.get("title", "").strip(),
            data.get("template", "").strip(),
            json.dumps(data.get("variables", [])),
            data.get("category_id"),
            prompt_id,
        ),
    )
    conn.commit()
    prompt = conn.execute("SELECT * FROM prompts WHERE id = ?", (prompt_id,)).fetchone()
    conn.close()
    if not prompt:
        return jsonify({"error": "Not found"}), 404
    return jsonify(row_to_dict(prompt))


@app.route("/api/prompts/<int:prompt_id>", methods=["DELETE"])
def delete_prompt(prompt_id):
    conn = get_db()
    conn.execute("DELETE FROM prompts WHERE id = ?", (prompt_id,))
    conn.commit()
    conn.close()
    return "", 204


# ── Frontend ───────────────────────────────────────

@app.route("/")
def index():
    return send_from_directory("static", "index.html")


if __name__ == "__main__":
    app.run(host="0.0.0.0", port=5000)
