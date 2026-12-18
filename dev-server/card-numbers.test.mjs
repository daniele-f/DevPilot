import { seedBoard } from './fixtures/connected-board.mjs';
import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFile, readdir } from "node:fs/promises";
import { Workspace } from "./workspace.mjs";

test("numeric card IDs backfill existing cards, preserve links and allocate immutable eight-digit numbers", async () => {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys=ON");
  try {
    for (const name of (await readdir(new URL("./migrations/", import.meta.url))).filter(name => name.endsWith(".sql") && name < "011_").sort())
      db.exec(await readFile(new URL(`./migrations/${name}`, import.meta.url), "utf8"));
    db.prepare("insert into users values(?,?,?,?)").run("owner", "dev", "salt", "hash");
    const workspace = new Workspace(db);
    const project = seedBoard(workspace, "owner", "Project");
    const draft = { title: "Existing", description: "Keep details", type: "idea", priority: "medium", status: "ideas" };
    // Populate the historical schema before using the current Workspace API.
    const insert = db.prepare(`insert into items(id,project_id,title,description,type,priority,status,archived_at,created_at,updated_at)
      values(?,?,?,?,'idea','medium','ideas',?,'2026-01-01','2026-01-01')`);
    insert.run("first", project.id, draft.title, draft.description, null);
    insert.run("archive", project.id, "Archived", draft.description, "2026-01-01");
    db.prepare(`insert into notes(id,item_id,body,created_at,author)
      values('old-note','first','Keep my note','2026-01-01','codex')`).run();
    const before = db.prepare("select * from items order by id").all();
    const notes = db.prepare("select * from notes order by id").all();
    db.exec(await readFile(new URL("./migrations/011_numeric_card_numbers.sql", import.meta.url), "utf8"));
    const numbered = db.prepare("select * from items order by id").all();
    assert.deepEqual(numbered.map(({ card_number, ...row }) => row), before.map(row => ({ ...row })));
    assert.deepEqual(db.prepare("select * from notes order by id").all(), notes);
    assert.deepEqual(numbered.map(row => row.card_number).sort(), [10000000,10000001]);
    for (const name of (await readdir(new URL("./migrations/", import.meta.url))).filter(name => name.endsWith(".sql") && name >= "012_").sort())
      db.exec(await readFile(new URL(`./migrations/${name}`, import.meta.url), "utf8"));
    const created = workspace.saveItem("owner", project.id, { ...draft, title: "New" });
    assert.equal(created.card_number, 10000002);
    const edited = workspace.saveItem("owner", project.id, { ...draft, title: "Edited", status: "testing" }, created.id);
    assert.equal(edited.card_number, created.card_number);
    assert.throws(() => db.prepare("update items set card_number=? where id=?").run(20000000, created.id));
    assert.throws(() => db.prepare("update items set card_number=null where id=?").run(created.id));
    db.prepare("delete from items where id=?").run(created.id);
    assert.equal(workspace.saveItem("owner", project.id, draft).card_number, 10000003);
    db.prepare("update card_number_counter set value=99999999").run();
    const count = db.prepare("select count(*) as value from items").get().value;
    assert.throws(() => workspace.saveItem("owner", project.id, draft));
    assert.equal(db.prepare("select count(*) as value from items").get().value, count);
  } finally { db.close(); }
});
